// End-to-end: a paid 6-week class booking is cancelled by the admin. Its unused free open-studio codes must stop working,
// the customer's page must stop showing them, and the cancellation email and Google Calendar removal must be queued.
// (The refund page's "Also cancel the booking" box uses the same step; it needs Square sandbox, so it is checked on the preview.)
// Run against the local test server (npm run dev):  node tests/e2e/cancel-codes.cjs
const { chromium, devices } = require('playwright');
const { createHmac } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const B = process.env.BASE || 'http://localhost:8787';
const sql = (q) => JSON.parse(execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--json', '--command', q], { stdio: ['ignore', 'pipe', 'ignore'] }).toString())[0].results;
const KEY = process.env.WEBHOOK_KEY || 'local-test-signing-key';
const EMAIL = process.env.ADMIN_EMAIL || 'owner@example.com', PASS = process.env.ADMIN_PASSWORD || 'clay-and-glaze-2027';
const ok = (c, m, n = '') => { console.log(`${c ? 'PASS' : 'FAIL'} | ${m}${n ? ' | ' + n : ''}`); if (!c) process.exitCode = 1; };
const T = String(Date.now() % 1000000);
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ ...devices['iPhone 13'], extraHTTPHeaders: { 'cf-connecting-ip': '10.78.1.' + (Number(T) % 250) } })).newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(String(e))); p.on('response', (r) => { if (r.status() >= 500) errs.push(r.status() + ' ' + r.url()); });
  // 1. a customer books and pays (Square's notification is signed like the real one)
  await p.goto(B + '/classes/wheel-throwing');
  await p.locator('[data-booking] a.bk-pill').first().click();
  await Promise.all([p.waitForURL(/\/book\/cohort\//), p.locator('[data-booking] a.bk-cta[data-f="cta"]').click()]);
  await p.fill('[name=name]', 'Cancel Codes'); await p.fill('[name=email]', `cancel-${T}@example.com`); await p.fill('[name=phone]', '+1 204 555 0102'); await p.check('[name=agree]');
  await Promise.all([p.waitForURL(/\/order\//), p.click('form.co-form button.bk-cta')]);
  const pub = p.url().split('/').pop();
  const due = Number((await p.locator('.co-lines .is-total').last().innerText()).replace(/[^\d.]/g, '')) * 100;
  const body = JSON.stringify({ event_id: `cc-${T}`, type: 'payment.updated', data: { object: { payment: { id: `ccpay-${T}`, status: 'COMPLETED', reference_id: pub, amount_money: { amount: Math.round(due), currency: 'CAD' } } } } });
  const sig = createHmac('sha256', KEY).update(B + '/api/square/webhook' + body).digest('base64');
  await fetch(B + '/api/square/webhook', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-square-hmacsha256-signature': sig }, body });
  await p.reload();
  const shownBefore = await p.locator('text=/PBT-OS-/').count();
  const bk = sql(`SELECT b.id FROM bookings b JOIN orders o ON o.id = b.order_id WHERE o.public_id = '${pub}'`)[0].id;
  const codes = sql(`SELECT code, status FROM gift_cards WHERE kind = 'reward' AND reward_source_booking_id = ${bk}`);
  ok(codes.length > 0 && codes.every((x) => x.status === 'active') && shownBefore === codes.length, 'paid booking gets free studio codes, shown to the customer', `${codes.length} codes`);
  // one code is used before the cancellation: it must stay used
  sql(`UPDATE gift_cards SET status = 'used' WHERE code = '${codes[0].code}'`);

  // 2. the admin cancels it with the Cancel button
  const a = await (await b.newContext({ extraHTTPHeaders: { 'cf-connecting-ip': '10.78.2.' + (Number(T) % 250) } })).newPage();
  await a.goto(B + '/admin/login'); await a.fill('input[name=email]', EMAIL); await a.fill('input[name=password]', PASS);
  await Promise.all([a.waitForNavigation(), a.click('form.wpa-login-form button')]);
  await a.goto(`${B}/admin/bookings/${bk}`);
  a.on('dialog', (d) => d.accept());
  await Promise.all([a.waitForNavigation(), a.locator(`form[action="/admin/bookings/${bk}/cancel"] button`).click()]);

  const after = sql(`SELECT code, status FROM gift_cards WHERE kind = 'reward' AND reward_source_booking_id = ${bk} ORDER BY id`);
  ok(sql(`SELECT status FROM bookings WHERE id = ${bk}`)[0].status === 'cancelled', 'booking is cancelled');
  ok(after.filter((x) => x.code !== codes[0].code).every((x) => x.status === 'void'), 'its unused free codes are switched off');
  ok(after.find((x) => x.code === codes[0].code).status === 'used', 'a code already used stays used');
  const jobs = sql(`SELECT kind FROM outbox WHERE dedupe_key IN ('cancel:${bk}', 'gcal-del:${bk}') ORDER BY kind`).map((x) => x.kind).join(',');
  ok(jobs === 'email,gcal_delete', 'cancellation email and calendar removal are queued', jobs);
  await p.reload();
  ok(await p.locator('text=/PBT-OS-/').count() === 1, 'the customer page no longer shows the switched-off codes (only the used one)');
  // (a code is only accepted at checkout while its status is 'active', see redeemCode in src/booking/orders.ts)
  ok(errs.length === 0, 'no errors', errs.join(' | '));
  await b.close();
})();
