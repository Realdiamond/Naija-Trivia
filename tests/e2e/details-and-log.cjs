// End-to-end: the customer's details on the checkout and the site log.
//  1. The phone box: a flag with +1 (Canada) to start, the number spaced out as it is typed, letters refused, a wrong
//     number pointed out before anything is held, another country from the list, and the number saved as +12045550101.
//  2. First and last name side by side, on a phone too.
//  3. The same email with another name: the order keeps the name typed, the saved customer does not change, the
//     guest list and booking page show the order's name, the customer page offers "Use these details".
//  4. The site log: what the browser reports (only known kinds, only from this site, limited), what the server writes
//     (booking started, paid, declined, emails), searching it by email and booking number, owner only, 90 days kept,
//     and the bell.
// Run against the local test server:  node tests/e2e/details-and-log.cjs   (Hostinger version: BASE=… SQL_CMD=…)
const { chromium, devices } = require('playwright');
const crypto = require('node:crypto');
const { fillDetails, payByCard, checkoutApi, pageOrder, cleanupSql, clickPay } = require('./ck-helpers.cjs');
const { sql, BASE: B } = require('./db.cjs');
const KEY = process.env.WEBHOOK_KEY || 'local-test-signing-key';
const SHOTS = process.env.SHOTS || '';
let failures = 0;
const ok = (c, m, n = '') => { console.log(`${c ? 'PASS' : 'FAIL'} | ${m}${n ? ' | ' + n : ''}`); if (!c) { failures++; process.exitCode = 1; } };
const T = String(Date.now() % 1000000);
const EMAIL = `details-${T}@example.com`, LATER = `details-later-${T}@example.com`;
const mine = `email LIKE 'details-%${T}@example.com'`;
const PHONE_BAD = 'Please check the phone number. For a number outside Canada and the US, start with + and the country code.';
const FAKE = !/^https:/.test(B);
const DECLINE = FAKE ? 'declined-card' : '4000 0000 0000 0002';
const tick = async () => { await fetch(`${B}/__scheduled?cron=*/5+*+*+*+*`).catch(() => {}); await new Promise((r) => setTimeout(r, 1500)); };
const logRows = (where) => sql(`SELECT level, source, area, event, message, order_code, email, path, device, detail FROM site_log WHERE ${where} ORDER BY id`);

async function payFor(made, tag) {
  const body = JSON.stringify({ event_id: `dl${tag}-${T}`, type: 'payment.updated', data: { object: { payment: { id: `dlpay${tag}-${T}`, status: 'COMPLETED', reference_id: made.order, amount_money: { amount: Math.round(made.charge), currency: 'CAD' } } } } });
  const sig = crypto.createHmac('sha256', KEY).update(B + '/api/square/webhook' + body).digest('base64');
  return (await fetch(B + '/api/square/webhook', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-square-hmacsha256-signature': sig }, body })).status;
}

(async () => {
  const STAFF = `details-staff-${T}@example.com`;
  const codesMade = [];
  let addedMailPw = false;
  const salt = crypto.randomBytes(16);
  const hash = `pbkdf2$100000$${salt.toString('base64')}$${crypto.pbkdf2Sync('staff-password-123', salt, 100000, 32, 'sha256').toString('base64')}`;
  sql(`INSERT INTO admin_users (email, name, password_hash, role) VALUES ('${STAFF}', 'Details Staff', '${hash}', 'staff')`);
  sql("DELETE FROM rate_limits");
  const b = await chromium.launch();
  const errs = [];
  const watch = (p) => { p.on('pageerror', (e) => errs.push(String(e))); p.on('response', (r) => { if (r.status() >= 500) errs.push(r.status() + ' ' + r.url()); }); return p; };
  // a pretend visitor address: Cloudflare reads the first header, the Hostinger version the second (from its proxy)
  const ip = (n) => { const a = `10.79.${n}.${Number(T) % 250}`; return { 'cf-connecting-ip': a, 'x-forwarded-for': a }; };
  const login = async (email, pw, opts = { viewport: { width: 1440, height: 900 } }) => {
    const p = watch(await (await b.newContext(opts)).newPage());
    await p.goto(B + '/admin/login'); await p.fill('input[name=email]', email); await p.fill('input[name=password]', pw);
    await Promise.all([p.waitForNavigation(), p.click('form.wpa-login-form button')]);
    return p;
  };
  const toClass = async (p) => {
    await p.goto(B + '/classes/wheel-throwing');
    await Promise.all([p.waitForURL(/\/book\/cohort\//), p.locator('[data-booking] a.bk-cta[data-f="cta"]').click()]);
    // a class has no time to pick: its page goes straight on to the checkout
    if (!/\/checkout/.test(p.url())) await p.goto(p.url().replace(/[?#].*$/, '').replace(/\/?$/, '/checkout'));
    await p.waitForSelector('form#ck');
  };
  try {
    // ---------------------------------------------------------------- 1 + 2. the checkout on a phone
    const p = watch(await (await b.newContext({ ...devices['iPhone 13'], extraHTTPHeaders: ip(1) })).newPage());
    await toClass(p);
    await p.waitForSelector('.iti .iti__selected-country');
    ok(await p.locator('.ck-phone .iti__flag.iti__ca').count() === 1, 'the phone box shows the Canadian flag to start');
    ok((await p.locator('.ck-phone .iti__selected-dial-code').innerText()).trim() === '+1', 'with +1 in front of the number', await p.locator('.ck-phone .iti__selected-dial-code').innerText());
    await p.waitForFunction(() => !!(window.intlTelInput && window.intlTelInput.utils), null, { timeout: 10000 });
    ok(true, 'the number checker loads from this website');
    await p.locator('#ck-phone').pressSequentially('2045550101', { delay: 20 });
    const typed = await p.inputValue('#ck-phone');
    ok(typed !== '2045550101' && typed.replace(/\D/g, '') === '2045550101', 'the number is spaced out as it is typed', typed);
    await p.locator('#ck-phone').pressSequentially('abc', { delay: 20 });
    ok((await p.inputValue('#ck-phone')).replace(/\D/g, '') === '2045550101' && !/[a-z]/i.test(await p.inputValue('#ck-phone')), 'letters cannot be typed in the phone box');
    const [fn, ln] = await p.evaluate(() => ['firstName', 'lastName'].map((n) => { const r = document.querySelector(`[name=${n}]`).getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width }; }));
    ok(fn && ln && Math.abs(fn.y - ln.y) < 2 && ln.x > fn.x + fn.width - 1 && fn.width > 100, 'first and last name sit side by side on a phone', `${Math.round(fn.x)},${Math.round(fn.y)} / ${Math.round(ln.x)},${Math.round(ln.y)} w ${Math.round(fn.width)}`);
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no sideways scrolling on the phone');
    const cohortId = (p.url().match(/\/book\/cohort\/(\d+)/) || [])[1];
    const gapAbovePay = await p.evaluate(() => document.querySelector('[data-pay]').getBoundingClientRect().top - document.querySelector('.ck-agree').getBoundingClientRect().bottom);
    ok(gapAbovePay < 40, 'no empty space between “I agree” and Pay (the “I’m human” check takes no room unless it needs a tap)', Math.round(gapAbovePay) + 'px');
    const cardGap = await p.evaluate(() => { const box = document.querySelector('[data-card]'), m = box && box.querySelector('.sq-card-message'); return m && !m.textContent ? m.getBoundingClientRect().height : 0; });
    ok(cardGap === 0, 'no empty line under the card box until Square has something to say', String(cardGap));
    ok(await p.getAttribute('[name=firstName]', 'autocomplete') === 'given-name' && await p.getAttribute('[name=lastName]', 'autocomplete') === 'family-name' && await p.getAttribute('#ck-phone', 'autocomplete') === 'tel', 'the boxes tell the phone what to fill in (autofill)');
    // a number that is too short: pointed out, nothing held
    await p.fill('#ck-phone', '204 555');
    await fillDetails(p, { name: 'Ada Lovelace', email: EMAIL, phone: '204 555' });
    await clickPay(p);
    await p.waitForSelector('[data-err="phone"]:not([hidden])');
    ok((await p.locator('[data-err="phone"]').innerText()).trim() === PHONE_BAD && sql(`SELECT COUNT(*) n FROM orders o JOIN customers c ON c.id = o.customer_id WHERE c.${mine}`)[0].n === 0, 'a number that is too short is pointed out, nothing is held');
    ok(await p.getAttribute('#ck-phone', 'aria-invalid') === 'true', 'the phone box is marked as wrong for screen readers');
    // another country from the list
    await p.click('.ck-phone .iti__selected-country');
    await p.waitForSelector('.iti__search-input', { state: 'visible' });
    const firstTwo = await p.$$eval('.iti__country-list .iti__country', (a) => a.slice(0, 2).map((x) => x.dataset.iso2));
    ok(firstTwo.join(',') === 'ca,us', 'the country list starts with Canada and the United States', firstTwo.join(','));
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/phone-countries.png` });
    await p.fill('.iti__search-input', 'United Kingdom');
    await p.locator('.iti__country[data-iso2="gb"]').first().click();
    ok((await p.locator('.ck-phone .iti__selected-dial-code').innerText()).trim() === '+44', 'picking the United Kingdom changes the code to +44');
    await p.fill('#ck-phone', '');
    await p.locator('#ck-phone').pressSequentially('7400 123456', { delay: 10 });
    ok(await p.evaluate(() => document.querySelector('#ck-phone').iti.isValidNumber()) === true && await p.evaluate(() => document.querySelector('#ck-phone').iti.getNumber()) === '+447400123456', 'a UK mobile is accepted and sent as +447400123456');
    // typing "+" opens the country list (the code is shown in front, so it is never typed); back to Canada from it
    await p.fill('#ck-phone', '');
    await p.locator('#ck-phone').pressSequentially('+', { delay: 10 });
    ok(await p.locator('.iti__search-input').isVisible(), 'typing + opens the country list to pick from');
    await p.fill('.iti__search-input', 'Canada');
    await p.locator('.iti__country[data-iso2="ca"]').first().click();
    await p.locator('#ck-phone').pressSequentially('204 555 0101', { delay: 10 });
    ok((await p.locator('.ck-phone .iti__selected-dial-code').innerText()).trim() === '+1' && await p.evaluate(() => document.querySelector('#ck-phone').iti.getNumber()) === '+12045550101', 'back to Canada from the list, the number is sent as +12045550101', await p.inputValue('#ck-phone'));
    ok(!(await p.locator('.iti--fullscreen-popup').count()) || !(await p.locator('.iti__search-input').isVisible()), 'the country list closes after picking');
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/checkout-details-phone.png`, fullPage: false });
    // pay
    await payByCard(p);
    await p.waitForURL(/\/order\//, { timeout: 30000 });
    const o1 = sql(`SELECT o.id, o.public_id, o.contact_name, o.contact_first, o.contact_phone, c.id cid, c.name, c.phone FROM orders o JOIN customers c ON c.id = o.customer_id WHERE c.email = '${EMAIL}'`)[0] || {};
    ok(o1.contact_name === 'Ada Lovelace' && o1.contact_first === 'Ada', 'the order keeps the name typed (first name for “Hi Ada”)', `${o1.contact_name} / ${o1.contact_first}`);
    ok(o1.contact_phone === '+12045550101' && o1.phone === '+12045550101' && o1.name === 'Ada Lovelace', 'the phone is saved as +12045550101 on the order and the new customer', `${o1.contact_phone} / ${o1.phone}`);
    codesMade.push(o1.public_id);
    const started = logRows(`order_code = '${o1.public_id}'`).map((r) => r.event);
    ok(started.includes('order_started') && started.includes('paid'), 'the site log has the booking being made and paid, under its booking number', started.join(','));

    // a declined card: in the log with the customer's email
    const dp = watch(await (await b.newContext({ ...devices['iPhone 13'], extraHTTPHeaders: ip(2) })).newPage());
    await toClass(dp);
    await fillDetails(dp, { name: 'Dee Cline', email: `details-dec-${T}@example.com`, phone: '204 555 0103' });
    await payByCard(dp, DECLINE);
    await dp.waitForFunction(() => !document.querySelector('[data-pay-error]')?.hidden, null, { timeout: 30000 });
    const dec = logRows(`email = 'details-dec-${T}@example.com' AND event = 'card_declined'`);
    ok(dec.length === 1 && dec[0].area === 'payment' && dec[0].level === 'warn' && !!dec[0].order_code, 'a declined card is in the site log with the email and booking number', dec[0] ? dec[0].message : 'none');
    ok(!/4000|0002|declined-card/.test(JSON.stringify(dec)), 'no card number in the log');

    // ---------------------------------------------------------------- 3. the same email, another name and phone
    const made = await checkoutApi(dp, { ...(await pageOrder(dp)), seats: 1, firstName: 'Bea', lastName: 'Lovelace', email: EMAIL.toUpperCase(), phone: '(431) 555-0102' }, B);
    codesMade.push(made.order);
    ok(made.status === 200 && made.ok, 'the same email books again under another name (email in capitals)', String(made.status));
    ok((await payFor(made, 'b')) === 200, 'second booking paid');
    const o2 = sql(`SELECT o.id, o.contact_name, o.contact_first, o.contact_phone, o.customer_id FROM orders o WHERE o.public_id = '${made.order}'`)[0] || {};
    const cu = sql(`SELECT id, name, phone FROM customers WHERE email = '${EMAIL}'`);
    ok(cu.length === 1 && o2.customer_id === cu[0].id, 'it is the same customer, not a second one', `${cu.length} customers`);
    ok(o2.contact_name === 'Bea Lovelace' && o2.contact_first === 'Bea' && o2.contact_phone === '+14315550102', 'the second order keeps Bea and her number', `${o2.contact_name} ${o2.contact_phone}`);
    ok(cu[0].name === 'Ada Lovelace' && cu[0].phone === '+12045550101', 'the saved customer is not changed by it', `${cu[0].name} ${cu[0].phone}`);
    const bk2 = sql(`SELECT id, cohort_id FROM bookings WHERE order_id = ${o2.id}`)[0];
    // a customer with no phone gets the first one typed
    const g1 = await checkoutApi(dp, { kind: 'gift-card', ref: 'gift', amount: 50, giftFor: 'me', firstName: 'Lee', lastName: 'Later', email: LATER, phone: '' }, B);
    const g2 = await checkoutApi(dp, { kind: 'gift-card', ref: 'gift', amount: 50, giftFor: 'me', firstName: 'Lee', lastName: 'Later', email: LATER, phone: '204-555-0104' }, B);
    ok(g1.ok && g2.ok && sql(`SELECT phone FROM customers WHERE email = '${LATER}'`)[0].phone === '+12045550104', 'a saved customer with no phone gets the number typed next time');
    const bad = await checkoutApi(dp, { kind: 'gift-card', ref: 'gift', amount: 50, giftFor: 'me', firstName: 'Lee', lastName: 'Later', email: LATER, phone: '555' }, B);
    ok(bad.status === 400 && bad.errors && bad.errors.phone === PHONE_BAD, 'the server also refuses a phone number that cannot be right', JSON.stringify(bad.errors || {}));
    const noLast = await checkoutApi(dp, { kind: 'gift-card', ref: 'gift', amount: 50, giftFor: 'me', firstName: 'Lee', lastName: '', email: LATER }, B);
    ok(noLast.status === 400 && noLast.errors && /last name/.test(noLast.errors.lastName || ''), 'and a missing last name', JSON.stringify(noLast.errors || {}));
    const oldForm = await checkoutApi(dp, { kind: 'gift-card', ref: 'gift', amount: 50, giftFor: 'me', name: 'Old Form Person', email: LATER, phone: '+1 204 555 0104' }, B);
    ok(oldForm.ok && sql(`SELECT contact_name, contact_first FROM orders WHERE public_id = '${oldForm.order}'`)[0].contact_first === 'Old', 'a single name box (waiting list, older pages) still works');

    // the studio's side
    const own = await login('owner@example.com', 'clay-and-glaze-2027');
    await own.goto(`${B}/admin/guests?class=${bk2.cohort_id}`);
    const guestText = await own.locator('.kg-list').innerText();
    ok(/Bea Lovelace/.test(guestText) && /Ada Lovelace/.test(guestText), 'the guest list shows each booking under the name it was made with');
    await own.goto(`${B}/admin/bookings/${bk2.id}`);
    const bkText = await own.locator('#wpbody-content, main, body').first().innerText();
    ok(/Bea Lovelace/.test(bkText) && /\+1 \(431\) 555-0102/.test(bkText) && /Ada Lovelace/.test(bkText), 'the booking page shows Bea and her number, and says the saved customer is Ada');
    await own.goto(`${B}/admin/customers/${cu[0].id}`);
    const also = own.locator('.wpa-also');
    ok(await also.count() === 1 && /Bea Lovelace/.test(await also.innerText()) && /\+1 \(431\) 555-0102/.test(await also.innerText()), 'the customer page lists “Also booked as” Bea with her number');
    ok(await own.locator(`a[href="/admin/site-log?q=${encodeURIComponent(EMAIL)}"]`).count() === 1, 'the customer page links to this customer’s site log');
    if (SHOTS) await own.screenshot({ path: `${SHOTS}/customer-also-booked-pc.png`, fullPage: true });
    // a made-up name is refused (only details really typed on one of this customer's orders can be used)
    const fake = await own.request.post(`${B}/admin/customers/${cu[0].id}/use-details`, { form: { name: 'Mallory', phone: '' }, headers: { Origin: B }, maxRedirects: 0 });
    ok(fake.status() === 302 && sql(`SELECT name FROM customers WHERE id = ${cu[0].id}`)[0].name === 'Ada Lovelace', 'a name that was never typed on an order cannot be saved this way');
    const cross = await own.request.post(`${B}/admin/customers/${cu[0].id}/use-details`, { form: { name: 'Bea Lovelace', phone: '+14315550102' }, headers: { Origin: 'https://evil.example' }, maxRedirects: 0 });
    ok(cross.status() === 403 && sql(`SELECT name FROM customers WHERE id = ${cu[0].id}`)[0].name === 'Ada Lovelace', 'and not from another website', String(cross.status()));
    await Promise.all([own.waitForURL(/done=saved/), also.locator('form', { hasText: 'Use these details' }).first().locator('button').click()]);
    const after = sql(`SELECT name, phone FROM customers WHERE id = ${cu[0].id}`)[0];
    ok(after.name === 'Bea Lovelace' && after.phone === '+14315550102', 'pressing “Use these details” saves Bea and her number on the customer', `${after.name} ${after.phone}`);
    ok(/Ada Lovelace/.test(await own.locator('.wpa-also').innerText()), 'Ada now shows under “Also booked as” instead');
    ok(sql(`SELECT COUNT(*) n FROM audit_log WHERE entity = 'customers' AND entity_id = '${cu[0].id}'`)[0].n >= 1, 'the change is in the activity log');

    // ---------------------------------------------------------------- 4. the site log: browser reports
    const rep = (page, body) => page.evaluate(async (bd) => { const r = await fetch('/api/log', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(bd) }); return r.status; }, body);
    const lp = watch(await (await b.newContext({ viewport: { width: 1280, height: 800 }, extraHTTPHeaders: ip(3) })).newPage());
    await lp.goto(B + '/');
    const s1 = await rep(lp, { event: 'card_form_failed', message: `Card box test ${T}: card 4111 1111 1111 1111`, page: '/book/x/checkout?token=secret', order: made.order, email: EMAIL, detail: { step: 'attach', nested: { x: 1 }, n: 3 } });
    const row = logRows(`message LIKE '%Card box test ${T}%'`)[0] || {};
    ok(s1 < 300 && row.source === 'browser' && row.level === 'error' && row.area === 'payment' && row.order_code === made.order && row.email === EMAIL, 'a report from the customer’s browser is kept with the booking and email', `${s1} ${row.level} ${row.area}`);
    ok(!/4111|1111/.test(row.message) && row.path === '/book/x/checkout' && !/nested/.test(row.detail || '') && /attach/.test(row.detail || '') && /Chrome|Mac|Linux|Windows|desktop/i.test(row.device || ''), 'card numbers are blanked, the address has no ?query, only plain details kept, the device noted', `${row.message} | ${row.path} | ${row.detail} | ${row.device}`);
    ok(await rep(lp, { event: 'made_up_kind', message: 'x' }) === 400 && logRows("event = 'made_up_kind'").length === 0, 'an unknown kind of report is refused');
    ok(await rep(lp, { event: 'js_error', message: 'x'.repeat(5000) }) >= 400, 'an oversized report is refused');
    const foreign = await fetch(B + '/api/log', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' }, body: JSON.stringify({ event: 'js_error', message: 'from elsewhere ' + T }) });
    ok(foreign.status === 403 && logRows(`message = 'from elsewhere ${T}'`).length === 0, 'reports from another website are refused', String(foreign.status));
    const flood = [];
    for (let i = 0; i < 24; i++) flood.push((await fetch(B + '/api/log', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: B, ...ip(4) }, body: JSON.stringify({ event: 'slow_page', message: `flood ${T} ${i}` }) })).status);
    ok(flood.filter((s) => s < 300).length === 20 && flood.slice(20).every((s) => s === 429), 'one visitor can send at most 20 reports in 10 minutes', flood.join(','));
    // a script error on a page is reported by the page itself
    await lp.evaluate((t) => setTimeout(() => { throw new Error('boom ' + t); }, 0), T);
    await lp.waitForTimeout(800);
    ok(logRows(`event = 'js_error' AND message LIKE '%boom ${T}%'`).length === 1, 'a script error on a page is reported by itself');
    await lp.evaluate((t) => { for (let i = 0; i < 9; i++) window.pbtLog('slow_page', 'page cap ' + t + ' ' + i); window.pbtLog('slow_page', 'page cap ' + t + ' 0'); }, T);
    await lp.waitForTimeout(800);
    ok(logRows(`message LIKE 'page cap ${T}%'`).length <= 4, 'a page sends at most 5 reports in all, each once', String(logRows(`message LIKE 'page cap ${T}%'`).length));

    // the server side: emails for the second booking are in the log under its booking number (the email password is
    // added for this, as the owner does in Connections, and taken out again at the end if it was not there before)
    if (sql('SELECT COUNT(*) n FROM site_secrets')[0].n === 0) {
      await own.goto(B + '/admin/connections');
      await own.fill('#mp', 'right-mailbox-password'); await own.fill('#ap', 'clay-and-glaze-2027');
      await Promise.all([own.waitForNavigation(), own.click('button:has-text("Check with Hostinger and save")')]);
      addedMailPw = sql('SELECT COUNT(*) n FROM site_secrets')[0].n > 0;
      ok(addedMailPw, 'email password added for this check');
    }
    // the email job sends 15 at a time, oldest first: emails left waiting by earlier tests (no password) go first
    for (let i = 0; i < 60 && !logRows(`order_code = '${made.order}' AND area = 'email'`).length; i++) await tick();
    const mailEv = logRows(`order_code = '${made.order}' AND area = 'email'`).map((r) => r.event);
    ok(mailEv.some((e) => /^email_(sent|retry|skipped)$/.test(e)), 'the confirmation email (sent, or waiting to retry) is in the log under the booking number', mailEv.join(','));
    if (mailEv.includes('email_sent')) {
      const st = await (await fetch('http://localhost:8797/__state').catch(() => null))?.json().catch(() => null);
      // the text part of each email is base64: decode it to read the greeting
      const text = (m) => (m.data.match(/Content-Transfer-Encoding: base64\r?\n\r?\n([A-Za-z0-9+/=\r\n]+)/g) || []).map((b) => Buffer.from(b.split(/\r?\n\r?\n/)[1].replace(/\s+/g, ''), 'base64').toString('utf8')).join('\n');
      const toHer = st ? st.messages.filter((m) => (m.to || []).join(',').toLowerCase().includes(EMAIL)).map(text) : [];
      ok(!!st && toHer.some((t) => /Dear Bea Lovelace|Hi Bea\b/.test(t)), 'the confirmation email for the second booking greets Bea (the name on that booking)', String(toHer.length) + ' emails');
    }

    // ---------------------------------------------------------------- the owner's Site log page
    await own.goto(`${B}/admin/site-log?q=${encodeURIComponent(EMAIL)}`);
    const byEmail = await own.locator('.sl-list').innerText();
    ok(/Card box test/.test(byEmail) && /Pay pressed|places held/i.test(byEmail), 'searching by email shows that customer’s lines', byEmail.slice(0, 120).replace(/\n/g, ' '));
    await own.goto(`${B}/admin/site-log?q=${made.order}`);
    ok(await own.locator('.sl-list > *').count() >= 2 && !/Dee Cline|details-dec/.test(await own.locator('.sl-list').innerText()), 'searching by booking number shows only that booking');
    await own.goto(`${B}/admin/site-log?level=error`);
    const errText = await own.locator('.sl-list').innerText();
    ok(/Card box test/.test(errText) && !/flood/.test(errText), 'the “Errors” filter shows only errors');
    await own.locator('.sl-list details').first().locator('summary').click();
    ok(await own.locator('.sl-list details[open]').count() === 1, 'a line opens to show its details');
    if (SHOTS) await own.screenshot({ path: `${SHOTS}/site-log-pc.png`, fullPage: true });
    const xss = await rep(lp, { event: 'js_error', message: `<img src=x onerror=alert(1)> ${T}` });
    await own.goto(`${B}/admin/site-log?q=${encodeURIComponent('onerror')}`);
    ok(xss < 300 && await own.locator('.sl-list img').count() === 0, 'a report with HTML in it is shown as text, never run');
    await own.goto(`${B}/admin`);
    const bellLog = await own.locator('a[href="/admin/site-log?level=error"]').count(), bellHealth = await own.locator('.wpa-alerts-list li strong', { hasText: 'The website needs attention' }).count();
    ok(bellLog >= 1 || bellHealth >= 1, 'the bell says there are problems in the site log today (or the bigger “website needs attention” alert, which takes its place)', bellLog ? 'site log alert' : 'health alert');
    ok(await own.locator('a[href="/admin/site-log"]').count() >= 1, 'the owner’s menu has Site log');
    const ph = await login('owner@example.com', 'clay-and-glaze-2027', { ...devices['iPhone 13'] });
    await ph.goto(`${B}/admin/site-log?q=${encodeURIComponent(EMAIL)}`);
    ok(await ph.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'the site log fits a phone with no sideways scrolling');
    if (SHOTS) await ph.screenshot({ path: `${SHOTS}/site-log-phone.png`, fullPage: true });

    // staff and visitors cannot read it
    const sf = await login(STAFF, 'staff-password-123');
    const sr = await sf.goto(`${B}/admin/site-log`);
    ok(sr.status() === 403 && await sf.locator('a[href="/admin/site-log"]').count() === 0, 'staff cannot open the site log and have no link to it', String(sr.status()));
    await sf.goto(`${B}/admin/customers/${cu[0].id}`);
    ok(await sf.locator('a[href^="/admin/site-log"]').count() === 0, 'staff see no site log link on a customer');
    const anon = await fetch(`${B}/admin/site-log`, { redirect: 'manual' });
    ok(anon.status === 302 && /login/.test(anon.headers.get('location') || ''), 'visitors are sent to log in');

    // ---------------------------------------------------------------- the waiting list: two name boxes too
    const wl = watch(await (await b.newContext({ ...devices['iPhone 13'], extraHTTPHeaders: ip(5) })).newPage());
    await wl.goto(`${B}/book/cohort/${cohortId}?waitlist=1`);
    const [wf, wlb] = await wl.evaluate(() => ['firstName', 'lastName'].map((n) => { const r = document.querySelector(`form.co-form [name=${n}]`).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width }; }));
    ok(Math.abs(wf.y - wlb.y) < 2 && wlb.x > wf.x + wf.w - 1 && await wl.locator('form.co-form [name=name]').count() === 0, 'the waiting list asks for first and last name side by side on a phone');
    await wl.fill('form.co-form [name=firstName]', 'Wai'); await wl.fill('form.co-form [name=email]', `details-wait-${T}@example.com`); await wl.fill('form.co-form [name=phone]', '204 555 0105');
    await Promise.all([wl.waitForLoadState(), wl.click('form.co-form button[type=submit]')]);
    ok(/last name/i.test(await wl.locator('form.co-form').innerText()) && await wl.inputValue('form.co-form [name=firstName]') === 'Wai', 'a missing last name is pointed out, and what was typed stays');
    await wl.fill('form.co-form [name=lastName]', 'Ting');
    await Promise.all([wl.waitForLoadState(), wl.click('form.co-form button[type=submit]')]);
    const wrow = sql(`SELECT c.name, c.phone, b.status FROM customers c JOIN bookings b ON b.customer_id = c.id WHERE c.email = 'details-wait-${T}@example.com'`)[0] || {};
    ok(/waiting list/i.test(await wl.locator('h1').innerText()) && wrow.name === 'Wai Ting' && wrow.phone === '+12045550105' && wrow.status === 'waitlist', 'joining the waiting list saves “Wai Ting” and +12045550105', JSON.stringify(wrow));

    // ---------------------------------------------------------------- 90 days
    sql(`INSERT INTO site_log (at, level, source, area, event, message) VALUES ('2020-01-01T00:00:00Z', 'info', 'server', 'site', 'old_line', 'old ${T}'), ('${new Date(Date.now() - 89 * 864e5).toISOString().slice(0, 19)}Z', 'info', 'server', 'site', 'recent_line', 'recent ${T}')`);
    await tick();
    ok(logRows(`message = 'old ${T}'`).length === 0 && logRows(`message = 'recent ${T}'`).length === 1, 'lines older than 90 days are removed by the 5-minute job; newer ones stay');

    ok(errs.filter((e) => !/boom/.test(e)).length === 0, 'no server errors or page errors', errs.join(' | ').slice(0, 300));
  } catch (e) {
    ok(false, 'the test ran to the end', String(e && e.stack || e).slice(0, 600));
  } finally {
    if (addedMailPw) sql('DELETE FROM site_secrets');
    await b.close();
    for (const s of cleanupSql(mine)) sql(s);
    sql(`DELETE FROM admin_users WHERE email = '${STAFF}'`);
    const codes = codesMade.map((c) => `'${c}'`).join(',') || "''";
    sql(`DELETE FROM site_log WHERE email LIKE 'details-%${T}@example.com' OR message LIKE '%${T}%' OR order_code IN (${codes})`);
    console.log(`\n${failures ? failures + ' FAILED' : 'all passed'}`);
  }
})();
