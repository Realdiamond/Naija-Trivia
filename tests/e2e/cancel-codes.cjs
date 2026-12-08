// End-to-end: a paid 6-week class booking is cancelled by the admin. Its unused free open-studio codes must stop working,
// the customer's page must stop showing them, and the cancellation email and Google Calendar removal must be queued.
// Free Open Studio sessions already booked with those codes: the Cancel button goes to a page that lists them, with a box
// (ticked) to cancel them too; unticked, the customer keeps them. The refund page shows the same box under "Also cancel
// the booking" (the refund itself needs Square sandbox, so the refund POST is checked on the preview).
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
  // a customer books a 6-week class and pays (Square's notification is signed like the real one)
  const book = async (n) => {
    await p.goto(B + '/classes/wheel-throwing');
    await p.locator('[data-booking] a.bk-pill').first().click();
    await Promise.all([p.waitForURL(/\/book\/cohort\//), p.locator('[data-booking] a.bk-cta[data-f="cta"]').click()]);
    await p.fill('[name=name]', 'Cancel Codes'); await p.fill('[name=email]', `cancel-${T}-${n}@example.com`); await p.fill('[name=phone]', '+1 204 555 0102'); await p.check('[name=agree]');
    await Promise.all([p.waitForURL(/\/order\//), p.click('form.co-form button.bk-cta')]);
    const pub = p.url().split('/').pop();
    const due = Number((await p.locator('.co-lines .is-total').last().innerText()).replace(/[^\d.]/g, '')) * 100;
    const body = JSON.stringify({ event_id: `cc-${T}-${n}`, type: 'payment.updated', data: { object: { payment: { id: `ccpay-${T}-${n}`, status: 'COMPLETED', reference_id: pub, amount_money: { amount: Math.round(due), currency: 'CAD' } } } } });
    const sig = createHmac('sha256', KEY).update(B + '/api/square/webhook' + body).digest('base64');
    await fetch(B + '/api/square/webhook', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-square-hmacsha256-signature': sig }, body });
    await p.reload();
    const r = sql(`SELECT b.id, b.customer_id, o.id order_id FROM bookings b JOIN orders o ON o.id = b.order_id WHERE o.public_id = '${pub}'`)[0];
    return { ...r, pub, codes: sql(`SELECT id, code, status FROM gift_cards WHERE kind = 'reward' AND reward_source_booking_id = ${r.id} ORDER BY id`), shown: await p.locator('text=/PBT-OS-/').count() };
  };
  // the customer uses one code to book a free Open Studio session (set up directly: the checkout is tested elsewhere)
  const studio = sql("SELECT id FROM services WHERE name LIKE '%Open Studio%' ORDER BY id LIMIT 1")[0].id;
  const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  const freeSession = (cls, code, date, tag) => {
    sql(`UPDATE gift_cards SET status = 'used' WHERE id = ${code.id}`);
    const o = sql(`INSERT INTO orders (public_id, customer_id, status, idempotency_key, kind, gift_card_id, code_redeemed) VALUES ('cc-o-${T}-${tag}', ${cls.customer_id}, 'paid', 'cc-${T}-${tag}', 'service', ${code.id}, 1) RETURNING id`)[0].id;
    return sql(`INSERT INTO bookings (public_id, customer_id, order_id, service_id, date, start_time, end_time) VALUES ('cc-b-${T}-${tag}', ${cls.customer_id}, ${o}, ${studio}, '${date}', '18:00', '20:00') RETURNING id`)[0].id;
  };
  const status = (id) => sql(`SELECT status FROM bookings WHERE id = ${id}`)[0].status;
  const jobs = (id) => sql(`SELECT kind FROM outbox WHERE dedupe_key IN ('cancel:${id}', 'gcal-del:${id}') ORDER BY kind`).map((x) => x.kind).join(',');

  const A = await book('a');
  ok(A.codes.length > 0 && A.codes.every((x) => x.status === 'active') && A.shown === A.codes.length, 'paid booking gets free studio codes, shown to the customer', `${A.codes.length} codes`);
  const sA = freeSession(A, A.codes[0], day(10), 'a');
  const B2 = await book('b');
  const sB = freeSession(B2, B2.codes[0], day(12), 'b');
  const past = B2.codes.length > 1 ? freeSession(B2, B2.codes[1], day(-3), 'b-past') : null;

  const a = await (await b.newContext({ extraHTTPHeaders: { 'cf-connecting-ip': '10.78.2.' + (Number(T) % 250) } })).newPage();
  a.on('pageerror', (e) => errs.push(String(e))); a.on('response', (r) => { if (r.status() >= 500) errs.push(r.status() + ' ' + r.url()); });
  await a.goto(B + '/admin/login'); await a.fill('input[name=email]', EMAIL); await a.fill('input[name=password]', PASS);
  await Promise.all([a.waitForNavigation(), a.click('form.wpa-login-form button')]);

  // 1. the bookings list and the booking page send a class with codes to the cancel page (no quick popup)
  await a.goto(`${B}/admin/bookings?s=cancel-${T}-a`);
  ok(await a.locator(`a[href="/admin/bookings/${A.id}/cancel"]`).count() === 1 && await a.locator(`form[action="/admin/bookings/${A.id}/cancel"]`).count() === 0, 'list: Cancel opens the cancel page for a 6-week class');
  ok(await a.locator(`form[action="/admin/bookings/${sA}/cancel"][data-confirm]`).count() === 1, 'list: the free session itself keeps the quick popup');
  await a.goto(`${B}/admin/bookings/${A.id}`);
  await Promise.all([a.waitForNavigation(), a.locator(`a[href="/admin/bookings/${A.id}/cancel"]`).click()]);
  const pageA = await a.locator('#wpbody, body').first().innerText();
  const unusedA = A.codes.length - 1;
  ok(/Cancel booking #/.test(pageA) && (unusedA === 0 || pageA.includes(`${unusedA} code`)) && /used to book this session/.test(pageA), 'cancel page: says which codes stop working and lists the free session');
  ok(await a.locator('input[name=cancel_sessions]').isChecked(), 'cancel page: "Also cancel this free session" is ticked by default');

  // 2. a form without the page's answer (old tab, or a direct post) is sent to the page; nothing is cancelled
  const direct = await a.request.post(`${B}/admin/bookings/${B2.id}/cancel`, { form: { x: '1' }, headers: { Origin: B }, maxRedirects: 0 });
  ok(direct.status() === 302 && /\/admin\/bookings\/\d+\/cancel$/.test(direct.headers().location || '') && status(B2.id) === 'confirmed', 'a post without the cancel page is sent to the page; nothing cancelled', `${direct.status()} ${direct.headers().location}`);

  // 3. box left ticked: the class and the free session are both cancelled
  await Promise.all([a.waitForNavigation(), a.locator('button.wpa-btn-danger').click()]);
  const afterA = sql(`SELECT id, status FROM gift_cards WHERE kind = 'reward' AND reward_source_booking_id = ${A.id} ORDER BY id`);
  ok(status(A.id) === 'cancelled', 'class booking is cancelled');
  ok(afterA.filter((x) => x.id !== A.codes[0].id).every((x) => x.status === 'void'), 'its unused free codes are switched off');
  ok(afterA.find((x) => x.id === A.codes[0].id).status === 'used', 'a code already used stays used');
  ok(jobs(A.id) === 'email,gcal_delete', 'class: cancellation email and calendar removal are queued', jobs(A.id));
  ok(status(sA) === 'cancelled' && jobs(sA) === 'email,gcal_delete', 'ticked: the free session is cancelled too, with its email and calendar removal', `${status(sA)} ${jobs(sA)}`);
  await p.goto(`${B}/order/${A.pub}`);
  ok(await p.locator('text=/PBT-OS-/').count() === 1, 'the customer page no longer shows the switched-off codes (only the used one)');

  // 4. the refund page shows the same box, only while "Also cancel the booking" is ticked
  const pay = sql(`SELECT id FROM payments WHERE order_id = ${B2.order_id} AND provider = 'square' LIMIT 1`)[0];
  if (pay) {
    await a.goto(`${B}/admin/payments/${pay.id}/refund`);
    const box = a.locator('.wpa-free-sessions');
    const hidden = !(await box.isVisible());
    await a.check('input[name=cancel]');
    ok(hidden && await box.isVisible() && await a.locator('.wpa-free-sessions input[name=cancel_sessions]').isChecked() && (await box.innerText()).includes('free session'), 'refund page: free-session box appears (ticked) when "Also cancel the booking" is ticked');
  } else ok(false, 'refund page: payment row found');

  // 5. box unticked: the class is cancelled, the customer keeps the free session; past sessions are never listed
  await a.goto(`${B}/admin/bookings/${B2.id}/cancel`);
  ok(await a.locator('.wpa-sessions li').count() === 1, 'cancel page: only the upcoming free session is listed (not one already in the past)');
  await a.uncheck('input[name=cancel_sessions]');
  await Promise.all([a.waitForNavigation(), a.locator('button.wpa-btn-danger').click()]);
  ok(status(B2.id) === 'cancelled' && status(sB) === 'confirmed' && jobs(sB) === '', 'unticked: class cancelled, the customer keeps the free session', `${status(B2.id)} ${status(sB)}`);
  if (past) ok(status(past) === 'confirmed', 'a past free session is left alone');
  ok(errs.length === 0, 'no errors', errs.join(' | '));
  await b.close();
})();
