// End-to-end: book a 6-week class in a real browser and check the week-by-week dates on every step.
// The class page shows the dates on a month calendar (with the week list underneath it); the checkout
// and the confirmation still list them week by week, and all three must agree.
// Run against the local test server (npm run dev, with .dev.vars holding test Square keys):  node tests/e2e/class-dates.cjs
const { chromium, devices } = require('playwright');
const { createHmac } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { checkoutApi, pageOrder } = require('./ck-helpers.cjs');
const B = require('./db.cjs').BASE;
const KEY = process.env.WEBHOOK_KEY || 'local-test-signing-key';
const ok = (c, m, n = '') => { console.log(`${c ? 'PASS' : 'FAIL'} | ${m}${n ? ' | ' + n : ''}`); if (!c) process.exitCode = 1; };
const { sql } = require('./db.cjs');
const T = String(Date.now() % 1000000);
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ ...devices['iPhone 13'], extraHTTPHeaders: { 'cf-connecting-ip': '10.77.1.' + (Number(T) % 250) } })).newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(String(e))); p.on('response', (r) => { if (r.status() >= 500) errs.push(r.status() + ' ' + r.url()); });
  await p.goto(B + '/classes/wheel-throwing');
  await p.locator('[data-booking] a.bk-pill').nth(2).click(); // Wednesday
  // the class page now shows the dates on a month calendar (the booking calendar's style), with the
  // full list of weeks underneath it; the dates must still agree with the checkout and the confirmation
  const cal = p.locator('[data-booking] [data-cohort-cal]:not([hidden])');
  const card = await cal.locator('.bk-cal-sessions li:not(.is-off) b').allInnerTexts();
  ok((await cal.locator('button.mc-d.is-yes').count()) === 6, 'the calendar marks the 6 class days', String(await cal.locator('button.mc-d.is-yes').count()));
  ok((await cal.locator('.mc-month').first().innerText()).includes('2027'), 'the calendar shows the course months');
  await Promise.all([p.waitForURL(/\/book\/cohort\//), p.locator('[data-booking] a.bk-cta[data-f="cta"]').click()]);
  const md = (t) => (t.match(/([A-Z][a-z]{2} \d{1,2})\s*$/) || [])[1];
  const sum = (await p.locator('.ck-weeks li').evaluateAll((li) => li.map((x) => x.textContent))).map(md);
  ok(card.length === 6 && JSON.stringify(card.map(md)) === JSON.stringify(sum), 'class page and checkout show the same 6 dates', sum.join(' / '));
  // Pay pressed on the checkout (the order is made); Square's signed notification then confirms the payment
  const made = await checkoutApi(p, { ...(await pageOrder(p)), seats: 1, name: 'Week Dates', email: `weeks-${T}@example.com`, phone: '+1 204 555 0101' }, B);
  const id = made.order;
  await p.goto(`${B}/order/${id}`);
  const due = made.charge;
  const body = JSON.stringify({ event_id: `wk-${T}`, type: 'payment.updated', data: { object: { payment: { id: `wkpay-${T}`, status: 'COMPLETED', reference_id: id, amount_money: { amount: Math.round(due), currency: 'CAD' } } } } });
  const sig = createHmac('sha256', KEY).update(B + '/api/square/webhook' + body).digest('base64');
  const r = await fetch(B + '/api/square/webhook', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-square-hmacsha256-signature': sig }, body });
  await p.reload();
  const done = await p.locator('.co-done').innerText();
  const conf = await p.locator('.co-done .co-weeks li').allInnerTexts();
  ok(r.status === 200 && /You’re booked/.test(done) && conf.length === 6 && JSON.stringify(conf.map(md)) === JSON.stringify(sum), 'confirmation page lists “Your class dates”');
  const mail = sql(`SELECT COUNT(*) n FROM outbox WHERE dedupe_key = 'order-confirmed:${id}'`)[0].n;
  ok(mail === 1, 'confirmation email queued (it lists the 6 dates when sent)');
  ok(errs.length === 0, 'no errors', errs.join(' | '));
  await b.close();
})();
