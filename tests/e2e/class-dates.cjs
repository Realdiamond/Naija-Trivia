// End-to-end: book a 6-week class in a real browser and check the week-by-week dates on every step.
// Run against the local test server (npm run dev, with .dev.vars holding test Square keys):  node tests/e2e/class-dates.cjs
const { chromium, devices } = require('playwright');
const { createHmac } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const B = process.env.BASE || 'http://localhost:8787';
const KEY = process.env.WEBHOOK_KEY || 'local-test-signing-key';
const ok = (c, m, n = '') => { console.log(`${c ? 'PASS' : 'FAIL'} | ${m}${n ? ' | ' + n : ''}`); if (!c) process.exitCode = 1; };
const sql = (q) => JSON.parse(execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--json', '--command', q], { stdio: ['ignore', 'pipe', 'ignore'] }).toString())[0].results;
const T = String(Date.now() % 1000000);
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ ...devices['iPhone 13'], extraHTTPHeaders: { 'cf-connecting-ip': '10.77.1.' + (Number(T) % 250) } })).newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(String(e))); p.on('response', (r) => { if (r.status() >= 500) errs.push(r.status() + ' ' + r.url()); });
  await p.goto(B + '/classes/wheel-throwing');
  await p.locator('[data-booking] a.bk-pill').nth(2).click(); // Wednesday
  const card = await p.locator('[data-booking] .bk-weeks li').allInnerTexts();
  await Promise.all([p.waitForURL(/\/book\/cohort\//), p.locator('[data-booking] a.bk-cta[data-f="cta"]').click()]);
  const sum = await p.locator('.co-sum .co-weeks li').allInnerTexts();
  ok(card.length === 6 && JSON.stringify(card) === JSON.stringify(sum), 'class page and checkout show the same 6 dates', sum.map((s) => s.replace(/\s+/g, ' ')).join(' / '));
  await p.fill('[name=name]', 'Week Dates'); await p.fill('[name=email]', `weeks-${T}@example.com`); await p.fill('[name=phone]', '+1 204 555 0101'); await p.check('[name=agree]');
  await Promise.all([p.waitForURL(/\/order\//), p.click('form.co-form button.bk-cta')]);
  const id = p.url().split('/').pop();
  const due = Number((await p.locator('.co-lines .is-total').last().innerText()).replace(/[^\d.]/g, '')) * 100;
  const body = JSON.stringify({ event_id: `wk-${T}`, type: 'payment.updated', data: { object: { payment: { id: `wkpay-${T}`, status: 'COMPLETED', reference_id: id, amount_money: { amount: Math.round(due), currency: 'CAD' } } } } });
  const sig = createHmac('sha256', KEY).update(B + '/api/square/webhook' + body).digest('base64');
  const r = await fetch(B + '/api/square/webhook', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-square-hmacsha256-signature': sig }, body });
  await p.reload();
  const done = await p.locator('.co-done').innerText();
  const conf = await p.locator('.co-done .co-weeks li').allInnerTexts();
  ok(r.status === 200 && /You’re booked/.test(done) && conf.length === 6 && JSON.stringify(conf) === JSON.stringify(sum), 'confirmation page lists “Your class dates”');
  const mail = sql(`SELECT COUNT(*) n FROM outbox WHERE dedupe_key = 'order-confirmed:' || (SELECT id FROM orders WHERE public_id = '${id}')`)[0].n;
  ok(mail === 1, 'confirmation email queued (it lists the 6 dates when sent)');
  ok(errs.length === 0, 'no errors', errs.join(' | '));
  await b.close();
})();
