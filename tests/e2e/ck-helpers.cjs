// Shared by the e2e suites: the two-step booking (booking page → checkout page), done the way a customer does it.
//  - toCheckout(page): press Continue on a booking page and wait for the checkout page
//  - fillDetails(page, {name, email, phone}): the customer's details and the agree box (on the checkout page); the name
//    goes in the First name and Last name boxes, the phone in the phone box (Canada, +1, unless it starts with +)
//  - checkoutApi(page, body): make the order exactly as the checkout page does when Pay is pressed (POST /api/checkout),
//    with the "I'm human" token where that check is on. The places are held, nothing is charged. Used where a suite
//    checks what is held; the paying itself is covered by checkout.cjs.
//  - payByCard(page, card): type a card (the local stand-in Square, or Square's sandbox frame on preview) and press Pay
const HUMAN = () => !document.querySelector('.cf-turnstile') || !!document.querySelector('[name="cf-turnstile-response"]')?.value;

async function toCheckout(page) {
  await Promise.all([page.waitForURL(/\/checkout(\?|$)/, { timeout: 20000 }), page.click('form.ck-continue button[type=submit]')]);
  await page.waitForSelector('form#ck');
}

async function fillDetails(page, d) {
  const [first, ...rest] = (d.name ?? 'Checkout Test').split(' ');
  await page.fill('[name=firstName]', first);
  await page.fill('[name=lastName]', rest.join(' ') || 'Test');
  await page.fill('[name=email]', d.email);
  if (d.phone !== undefined || await page.locator('[name=phone]').count()) await page.fill('[name=phone]', d.phone ?? '+1 204 555 0177');
  if (d.agree !== false) await page.check('[name=agree]');
}

/** What the checkout page on screen is selling (kind, ref, picks), as checkout.js sends it. */
const pageOrder = (page) => page.evaluate(() => { const c = JSON.parse(document.getElementById('ck').dataset.checkout); return { kind: c.kind, ref: c.ref, ...c.picks }; });

async function checkoutApi(page, body, base) {
  if (!(await page.$('form#ck[data-checkout]'))) await page.goto(`${base}/book/gift-card/checkout?amount=50`);
  await page.waitForFunction(HUMAN, null, { timeout: 20000 });
  return page.evaluate(async (b) => {
    const t = document.querySelector('[name="cf-turnstile-response"]');
    const r = await fetch('/api/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ agree: true, ...b, turnstile: t ? t.value : '' }) });
    const j = await r.json().catch(() => ({}));
    if (t && window.turnstile) { t.value = ''; try { window.turnstile.reset(); } catch { /* ignore */ } } // a token works once
    return { status: r.status, ...j };
  }, body);
}

async function typeCard(page, card = '4111 1111 1111 1111') {
  if (await page.locator('input[data-fake-card]').count()) { await page.fill('input[data-fake-card]', card); return; }
  // Square's sandbox card field (preview): one frame with number, expiry, CVV and postal code
  const f = page.frameLocator('iframe.sq-card-component');
  await f.locator('#cardNumber').fill(card);
  await f.locator('#expirationDate').fill('12/30');
  await f.locator('#cvv').fill('111');
  // the test cards are US cards, so Square asks for a US ZIP
  const zip = f.locator('#postalCode');
  if (await zip.count()) await zip.fill(/zip/i.test((await zip.getAttribute('placeholder')) || '') ? '12345' : 'R3T 2N2');
}

/** Press Pay the way a person does: the button is on screen first (the page scrolls smoothly, so a robot click
 *  during the scroll can land beside it). */
async function clickPay(page) {
  const btn = page.locator('[data-pay]');
  await btn.evaluate((b) => b.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await page.waitForTimeout(150);
  await btn.click();
}

async function payByCard(page, card) {
  await page.waitForSelector('input[data-fake-card], iframe.sq-card-component', { timeout: 20000 });
  await typeCard(page, card);
  await page.waitForFunction(HUMAN, null, { timeout: 20000 });
  await clickPay(page);
}

/** SQL that removes test customers (`where` picks them, e.g. "email LIKE 'x-%'") and everything their held or paid
 *  orders made, in a safe order. No statement reads the table it deletes from (MySQL refuses that). */
function cleanupSql(where) {
  const cust = `SELECT id FROM customers WHERE ${where}`;
  const ord = `SELECT id FROM orders WHERE customer_id IN (${cust})`, bk = `SELECT id FROM bookings WHERE customer_id IN (${cust})`;
  const cardWhere = `order_id IN (${ord}) OR reward_source_booking_id IN (${bk})`;
  return [
    `UPDATE orders SET gift_card_id = NULL, collected_card_id = NULL WHERE customer_id IN (${cust})`,
    `DELETE FROM gift_card_ledger WHERE gift_card_id IN (SELECT id FROM gift_cards WHERE ${cardWhere}) OR order_id IN (${ord})`,
    `DELETE FROM gift_cards WHERE ${cardWhere}`,
    `DELETE FROM calendar_events WHERE booking_id IN (${bk})`,
    `DELETE FROM payments WHERE order_id IN (${ord})`,
    `DELETE FROM bookings WHERE customer_id IN (${cust})`,
    `DELETE FROM customer_packages WHERE customer_id IN (${cust})`,
    `DELETE FROM orders WHERE customer_id IN (${cust})`,
    `DELETE FROM customers WHERE ${where}`,
  ];
}

module.exports = { cleanupSql, toCheckout, fillDetails, pageOrder, checkoutApi, typeCard, payByCard, clickPay, HUMAN };
