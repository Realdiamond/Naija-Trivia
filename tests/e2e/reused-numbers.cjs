// End-to-end: an order number that comes back after an order is deleted must still get its email and calendar job.
// The database hands out the top order number again once the newest order is deleted. The email and Google
// Calendar jobs used to be named after that number, so the second order's jobs were skipped as "already done".
// They are now named after the order's own code, which never comes back.
// Run against the local test server:  node tests/e2e/reused-numbers.cjs
const { chromium, devices } = require('playwright');
const { createHmac } = require('node:crypto');
const { checkoutApi, pageOrder, cleanupSql } = require('./ck-helpers.cjs');
const { sql, BASE: B } = require('./db.cjs');
const KEY = process.env.WEBHOOK_KEY || 'local-test-signing-key';
const ok = (c, m, n = '') => { console.log(`${c ? 'PASS' : 'FAIL'} | ${m}${n ? ' | ' + n : ''}`); if (!c) process.exitCode = 1; };
const T = String(Date.now() % 1000000);
const who = (tag) => `email LIKE 'reuse${tag}-${T}@example.com'`;

async function payFor(made, tag) {
  const body = JSON.stringify({ event_id: `ru${tag}-${T}`, type: 'payment.updated', data: { object: { payment: { id: `rupay${tag}-${T}`, status: 'COMPLETED', reference_id: made.order, amount_money: { amount: Math.round(made.charge), currency: 'CAD' } } } } });
  const sig = createHmac('sha256', KEY).update(B + '/api/square/webhook' + body).digest('base64');
  return (await fetch(B + '/api/square/webhook', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-square-hmacsha256-signature': sig }, body })).status;
}
const jobs = (code) => sql(`SELECT kind, payload FROM outbox WHERE dedupe_key IN ('order-confirmed:${code}', 'gcal:${code}') ORDER BY kind`);

(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ ...devices['iPhone 13'], extraHTTPHeaders: { 'cf-connecting-ip': '10.78.1.' + (Number(T) % 250) } })).newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(String(e))); p.on('response', (r) => { if (r.status() >= 500) errs.push(r.status() + ' ' + r.url()); });
  const book = async (tag) => {
    await p.goto(B + '/classes/wheel-throwing');
    await Promise.all([p.waitForURL(/\/book\/cohort\//), p.locator('[data-booking] a.bk-cta[data-f="cta"]').click()]);
    return checkoutApi(p, { ...(await pageOrder(p)), seats: 1, name: 'Reused Number', email: `reuse${tag}-${T}@example.com`, phone: '+1 204 555 0101' }, B);
  };
  const codes = [];
  try {
    // 1. first order, paid: both jobs are queued
    const a = await book('a'); codes.push(a.order);
    const aId = sql(`SELECT id FROM orders WHERE public_id = '${a.order}'`)[0]?.id;
    ok(a.status === 200 && aId > 0, 'first order made', `number ${aId}`);
    ok((await payFor(a, 'a')) === 200, 'first order paid');
    ok(jobs(a.order).map((j) => j.kind).join(',') === 'email,gcal_upsert', 'first order: confirmation email and calendar job queued');

    // 2. the first order is deleted (as in a clean-up of practice orders); its jobs stay in the outbox
    for (const s of cleanupSql(who('a'))) sql(s);
    ok(sql(`SELECT COUNT(*) n FROM orders WHERE id = ${aId}`)[0].n === 0, 'first order deleted');

    // 3. second order: the database gives it the same number again
    const c = await book('c'); codes.push(c.order);
    const cId = sql(`SELECT id FROM orders WHERE public_id = '${c.order}'`)[0]?.id;
    // SQLite (Cloudflare) gives the number out again; MariaDB (Hostinger) never does. Either way the jobs must be queued.
    ok(c.status === 200 && cId > 0 && c.order !== a.order, 'second order has its own code', cId === aId ? `number ${cId} reused` : `number not reused on this database (${aId} then ${cId})`);
    ok((await payFor(c, 'c')) === 200, 'second order paid');
    const cj = jobs(c.order);
    ok(cj.map((j) => j.kind).join(',') === 'email,gcal_upsert', 'second order: confirmation email and calendar job still queued');
    ok(cj.every((j) => JSON.parse(j.payload).orderId === cId), 'both jobs point at the second order');

    // 4. a repeat of the same payment notice does not queue the jobs twice
    ok((await payFor(c, 'c')) === 200 && jobs(c.order).length === 2, 'a repeated payment notice adds no extra jobs');
  } finally {
    for (const k of codes) sql(`DELETE FROM outbox WHERE dedupe_key IN ('order-confirmed:${k}', 'gcal:${k}')`);
    for (const s of cleanupSql(`${who('a')} OR ${who('c')}`)) sql(s);
    ok(errs.length === 0, 'no errors', errs.join(' | '));
    await b.close();
  }
})();
