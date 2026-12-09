// End-to-end: the checkout page (step 2 of booking) — details, live total, codes, Apple Pay / Google Pay / card.
//  1. booking page → Continue → checkout: the summary, people stepper and a wrong code update the total live
//  2. Pay with empty details: clear messages, nothing held; then a card payment → paid, the right amount, booked
//  3. a double tap on Pay: one order, one payment
//  4. a declined card: the spot stays held; trying again with the same details reuses that order;
//     changing the details after a decline makes a new order and frees the old one straight away
//  5. a gift card that covers everything: "Confirm booking", no card needed, nothing charged;
//     a small gift card plus a card: the card pays the rest, and the done page shows the card amount
//  6. the time is taken while the customer types: "Pick another time", nothing charged, nothing held
//  7. Apple Pay and Google Pay (local stand-in): buttons show, the details are checked before the sheet opens,
//     the amount follows the total, and a wallet payment books the place; no Apple Pay button where it isn't set up
//  8. buying a gift card for oneself; paying an order the studio made (/order/<id>)
//  9. odd or hostile requests: a polite answer, never a server error; other websites can't post
// 10. Apple Pay file: only the owner with their password can upload it, a wrong file is refused, it is served as text
// 11. phones: no sideways scrolling on the checkout pages
// 12. safety locks: an order can't be dropped or confirmed twice while a payment runs; code guessing is limited even
//     when sent all at once; one email can't hold many places; junk card tokens don't pause card payments
// Run:  Cloudflare local:  node tests/e2e/checkout.cjs   (with tests/e2e/fake-square.cjs running and SQUARE_TEST_BASE set)
//       Hostinger local:   BASE=http://localhost:8788 SQL_CMD="node hostinger/.test-build/sql-cli.mjs" node tests/e2e/checkout.cjs
//       Preview:           BASE=https://…workers.dev D1_REMOTE=<database id> node tests/e2e/checkout.cjs  (Square sandbox cards)
const { chromium, devices } = require('playwright');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { cleanupSql, toCheckout, fillDetails, checkoutApi, typeCard, payByCard, clickPay, HUMAN } = require('./ck-helpers.cjs');

const B = process.env.BASE || 'http://localhost:8787';
const REMOTE = process.env.D1_REMOTE || '';
const FAKE = REMOTE ? '' : process.env.FAKE_SQUARE || 'http://localhost:8796';
const ACCOUNT = process.env.CF_ACCOUNT || '651137e43fdf40dc1c0c2d695be1b8de';
const EMAIL = process.env.ADMIN_EMAIL || 'owner@example.com', PASS = process.env.ADMIN_PASSWORD || 'clay-and-glaze-2027';
const ADMIN = !REMOTE || !!process.env.ADMIN_PASSWORD;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ck-'));
const sql = (q) => {
  if (REMOTE) {
    fs.writeFileSync(path.join(tmp, 'q.json'), JSON.stringify({ sql: q }));
    let out;
    for (let i = 0; ; i++) { // the Cloudflare API asks callers to slow down (code 971): wait and try again
      out = JSON.parse(execFileSync('curl', ['-s', '-H', 'Authorization: Bearer placeholder', '-H', 'Content-Type: application/json', '--data', '@' + path.join(tmp, 'q.json'),
        `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/d1/database/${REMOTE}/query`]).toString());
      execFileSync('sleep', ['1.2']);
      if (out.success || i >= 6 || !(out.errors || []).some((e) => e.code === 971)) break;
      execFileSync('sleep', [String(10 * (i + 1))]);
    }
    if (!out.success) throw new Error('SQL failed: ' + JSON.stringify(out.errors) + ' | ' + q);
    return out.result[0].results;
  }
  if (process.env.SQL_CMD) return JSON.parse(execFileSync('sh', ['-c', process.env.SQL_CMD], { input: q, stdio: ['pipe', 'pipe', 'inherit'] }).toString() || '[]');
  return JSON.parse(execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--json', '--command', q], { stdio: ['ignore', 'pipe', 'ignore'] }).toString())[0].results;
};
const ok = (c, m, n = '') => { console.log(`${c ? 'PASS' : 'FAIL'} | ${m}${n ? ' | ' + n : ''}`); if (!c) process.exitCode = 1; };
const T = String(Date.now() % 100000000);
const TAG = `ckt-${T}`;
const SLUG = 'paint-your-own-pottery';
const DECLINE = FAKE ? 'declined-card' : '4000 0000 0000 0002';
let ipN = 0;
const nextIp = () => `10.94.${Number(T) % 200}.${++ipN}`;
const fake = async (p, body) => (FAKE ? (await fetch(`${FAKE}${p}`, body ? { method: 'POST', body: JSON.stringify(body) } : undefined)).json() : null);
const orders = (n) => sql(`SELECT o.id, o.public_id, o.status, o.total_cents, o.paid_cents, o.gift_applied_cents FROM orders o JOIN customers c ON c.id = o.customer_id WHERE c.email = '${TAG}-${n}@example.com' ORDER BY o.id`);
const pays = (orderId) => sql(`SELECT provider, amount_cents, status FROM payments WHERE order_id = ${orderId}`);
const bookingsOf = (orderId) => sql(`SELECT status, seats FROM bookings WHERE order_id = ${orderId}`);
const fakePaysFor = async (pub) => ((await fake('/__state'))?.payments ?? []).filter((x) => x.ref === pub);

(async () => {
  const b = await chromium.launch();
  const errs = [];
  const newPage = async (opts = {}) => {
    const ip = nextIp();
    const ctx = await b.newContext({ ...(opts.pc ? { viewport: { width: 1280, height: 900 } } : devices['iPhone 13']), extraHTTPHeaders: REMOTE ? {} : { 'cf-connecting-ip': ip, 'x-forwarded-for': ip } });
    if (opts.init) await ctx.addInitScript(opts.init);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(String(e)));
    p.on('response', (r) => { if (r.status() >= 500) errs.push(r.status() + ' ' + r.url()); });
    return p;
  };
  const errorText = async (p) => ((await p.locator('[data-pay-error]').isVisible()) ? await p.locator('[data-pay-error]').innerText() : '');
  const waitResult = (p) => p.waitForFunction(() => /\/order\//.test(location.pathname) || (!document.querySelector('[data-pay-error]')?.hidden && !document.getElementById('ck')?.getAttribute('aria-busy')?.includes('true')), null, { timeout: 30000 });
  // on /order/<id> the address is already an order page: wait for the done step (or an error) instead
  const waitDone = (p) => p.waitForFunction(() => /Done/.test(document.querySelector('.ck-steps .is-now')?.textContent || '') || (!document.querySelector('[data-pay-error]')?.hidden && !document.getElementById('ck')?.getAttribute('aria-busy')?.includes('true')), null, { timeout: 30000 });
  const customer = sql(`INSERT INTO customers (name, email) VALUES ('Checkout Filler', '${TAG}-filler@example.com') RETURNING id`)[0].id;
  const fillers = [];
  const giftCode = `CKT-${T}`, giftCode2 = `CKU-${T}`, giftCode3 = `CKV-${T}`;
  let appleSet = false;

  try {
    if (FAKE) await fake('/__set', { declineAll: false, delayMs: 0 });
    const svc = sql(`SELECT id FROM services WHERE slug = '${SLUG}'`)[0].id;
    const p0 = await newPage();
    const now = new Date().toISOString().slice(0, 7);
    const months = [now, new Date(Date.parse(now + '-15') + 31 * 86400000).toISOString().slice(0, 7)];
    const free = [];
    for (const m of months) {
      const d = await (await p0.request.get(`${B}/book/service/${SLUG}/month?m=${m}`)).json();
      for (const [day, times] of Object.entries(d.days || {})) for (const t of times) if (t[2] >= 3) free.push({ date: day, time: t[0], end: t[1], left: t[2] });
    }
    ok(free.length >= 6, 'enough open times to test with', String(free.length));
    const slot = (i) => free[i];
    const ckUrl = (s, extra = '') => `${B}/book/service/${SLUG}/checkout?date=${s.date}&time=${encodeURIComponent(s.time)}${extra}`;

    // ---- 1. booking page → checkout; live total
    const p = await newPage({ pc: true });
    await p.goto(`${B}/book/service/${SLUG}?date=${slot(0).date}&time=${encodeURIComponent(slot(0).time)}`);
    await toCheckout(p);
    ok(/\/checkout\?/.test(p.url()) && (await p.locator('.ck-steps .is-now').innerText()).includes('Checkout'), 'Continue opens the checkout page (step 2)', p.url());
    const total1 = Number(await p.locator('#ck').getAttribute('data-total'));
    await p.click('[data-step="1"]');
    await p.waitForFunction((t) => document.querySelector('[data-lines] .is-total dd')?.textContent !== t, await p.locator('[data-lines] .is-total dd').innerText());
    const lines2 = await p.locator('[data-lines]').innerText();
    ok(/× 2/.test(lines2) && p.url().includes('seats=2'), 'one more person: the total updates straight away and the address keeps it', lines2.replace(/\n/g, ' '));
    await p.fill('#ck-code', 'NOT-A-CODE-' + T); await p.click('[data-apply]');
    await p.waitForFunction(() => document.querySelector('[data-code-msg]')?.textContent.length > 0 && !/Checking/.test(document.querySelector('[data-code-msg]').textContent));
    ok(/isn.t valid|not valid/i.test(await p.locator('[data-code-msg]').innerText()), 'a wrong code: a clear message, the total stays', await p.locator('[data-code-msg]').innerText());

    // ---- 2. empty details, then a card payment
    await clickPay(p);
    const shown = await p.$$eval('[data-err]:not([hidden])', (a) => a.map((x) => x.dataset.err));
    ok(['firstName', 'lastName', 'email', 'phone', 'agree'].every((k) => shown.includes(k)) && orders('a').length === 0, 'Pay with nothing filled in: each missing detail is pointed out, nothing is held', shown.join(','));
    await fillDetails(p, { email: `${TAG}-a@example.com` });
    await payByCard(p);
    await waitResult(p);
    const oa = orders('a');
    ok(/\/order\//.test(p.url()) && oa.length === 1 && oa[0].status === 'paid', 'a card payment: paid and shown the done page', `${p.url()} ${JSON.stringify(oa)}`);
    if (oa[0]) {
      ok(oa[0].total_cents === total1 * 2 && oa[0].paid_cents === oa[0].total_cents, 'the amount paid is the total shown for 2 people', `${oa[0].paid_cents} vs ${total1 * 2}`);
      const bk = bookingsOf(oa[0].id);
      ok(bk.length === 1 && bk[0].seats === 2 && bk[0].status === 'confirmed', 'the booking is confirmed for 2 people', JSON.stringify(bk));
      if (FAKE) { const fp = await fakePaysFor(oa[0].public_id); ok(fp.length === 1 && fp[0].amount === oa[0].total_cents && fp[0].verification, 'Square received one payment, for that amount, with the buyer check', JSON.stringify(fp)); }
      ok((await p.locator('.ck-steps .is-now').innerText()).includes('Done'), 'the done page shows step 3');
    }

    // ---- 3. double tap
    if (FAKE) await fake('/__set', { delayMs: 1500 });
    const d = await newPage();
    await d.goto(ckUrl(slot(1)));
    await fillDetails(d, { email: `${TAG}-dbl@example.com` });
    await d.waitForSelector('input[data-fake-card], iframe.sq-card-component', { timeout: 20000 });
    await typeCard(d);
    await d.waitForFunction(HUMAN, null, { timeout: 20000 });
    await d.evaluate(() => { const btn = document.querySelector('[data-pay]'); btn.click(); btn.click(); document.getElementById('ck').requestSubmit(); });
    await waitResult(d);
    if (FAKE) await fake('/__set', { delayMs: 0 });
    const od = orders('dbl');
    const pd = od[0] ? pays(od[0].id) : [];
    ok(od.length === 1 && od[0].status === 'paid' && pd.length === 1, 'three quick taps on Pay: one order and one payment', `${JSON.stringify(od)} ${JSON.stringify(pd)}`);
    if (FAKE && od[0]) ok((await fakePaysFor(od[0].public_id)).length === 1, 'Square was asked to charge once');

    // ---- 4. declined card
    const x = await newPage();
    await x.goto(ckUrl(slot(2)));
    await fillDetails(x, { email: `${TAG}-dec@example.com` });
    await payByCard(x, DECLINE);
    await waitResult(x);
    const msgX = await errorText(x);
    let ox = orders('dec');
    ok(/declin|card/i.test(msgX) && !/\/order\//.test(x.url()) && ox.length === 1 && ox[0].status === 'pending', 'a declined card: a clear message, the spot stays held, the customer stays on the page', msgX);
    await typeCard(x);
    await x.waitForFunction(HUMAN, null, { timeout: 20000 });
    await clickPay(x);
    await waitResult(x);
    ox = orders('dec');
    ok(/\/order\//.test(x.url()) && ox.length === 1 && ox[0].status === 'paid', 'trying again with another card (same details): the same order is paid, no second hold', JSON.stringify(ox));

    const y = await newPage();
    await y.goto(ckUrl(slot(3)));
    await fillDetails(y, { email: `${TAG}-dec2@example.com` });
    await payByCard(y, DECLINE);
    await waitResult(y);
    await y.fill('[name=phone]', '+1 204 555 0123'); // a change after the decline
    await typeCard(y);
    await y.waitForFunction(HUMAN, null, { timeout: 20000 });
    await clickPay(y);
    await waitResult(y);
    const oy = orders('dec2');
    const freed = oy[0] ? bookingsOf(oy[0].id) : [];
    ok(oy.length === 2 && oy[0].status === 'expired' && oy[1].status === 'paid' && freed.every((r) => r.status === 'cancelled'), 'details changed after a decline: a new order is paid and the old hold is freed at once', JSON.stringify(oy) + ' ' + JSON.stringify(freed));

    // ---- 5. a gift card that covers everything
    sql(`INSERT INTO gift_cards (code, kind, initial_cents, balance_cents, status) VALUES ('${giftCode}', 'manual', 50000, 50000, 'active')`);
    const g = await newPage();
    await g.goto(ckUrl(slot(4)));
    await g.fill('#ck-code', giftCode.toLowerCase()); await g.click('[data-apply]');
    await g.waitForFunction(() => document.querySelector('[data-code-box]')?.classList.contains('is-applied'), null, { timeout: 10000 });
    const label = await g.locator('[data-pay-label]').innerText();
    ok(/Confirm booking/.test(label) && await g.locator('[data-card]').isHidden() && /left on it/.test(await g.locator('[data-code-msg]').innerText()), 'a gift card covering it all: “Confirm booking”, no card field, the balance left is shown', label);
    await fillDetails(g, { email: `${TAG}-gift@example.com` });
    await g.waitForFunction(HUMAN, null, { timeout: 20000 });
    await Promise.all([g.waitForURL(/\/order\//, { timeout: 20000 }), clickPay(g)]);
    const og = orders('gift');
    const gp = og[0] ? pays(og[0].id) : [];
    const bal = sql(`SELECT balance_cents FROM gift_cards WHERE code = '${giftCode}'`)[0].balance_cents;
    ok(og.length === 1 && og[0].status === 'paid' && gp.every((r) => r.provider === 'gift_card') && bal === 50000 - og[0].total_cents, 'confirmed with the gift card only; its balance goes down by the total', `${JSON.stringify(og)} ${JSON.stringify(gp)} balance ${bal}`);
    if (FAKE && og[0]) ok((await fakePaysFor(og[0].public_id)).length === 0, 'no card payment was asked for');

    // ---- 5b. a gift card that pays part, the card pays the rest
    sql(`INSERT INTO gift_cards (code, kind, initial_cents, balance_cents, status) VALUES ('${giftCode3}', 'manual', 1000, 1000, 'active')`);
    const h = await newPage();
    await h.goto(ckUrl(slot(1)));
    await h.fill('#ck-code', giftCode3); await h.click('[data-apply]');
    await h.waitForFunction(() => document.querySelector('[data-code-box]')?.classList.contains('is-applied'), null, { timeout: 10000 });
    ok(/Pay/.test(await h.locator('[data-pay-label]').innerText()) && /CA\$10 used, CA\$0 left/.test(await h.locator('[data-code-msg]').innerText()), 'a small gift card: all of it is used and the card pays the rest', await h.locator('[data-code-msg]').innerText());
    await fillDetails(h, { email: `${TAG}-split@example.com` });
    await payByCard(h);
    await waitResult(h);
    const os = orders('split');
    const ps = os[0] ? pays(os[0].id) : [];
    const sq = ps.find((r) => r.provider === 'square'), gcp = ps.find((r) => r.provider === 'gift_card');
    ok(os[0]?.status === 'paid' && os[0].gift_applied_cents === 1000 && sq?.amount_cents === os[0].total_cents - 1000 && gcp?.amount_cents === 1000, 'split payment: the card is charged the total minus the gift card, the gift card pays CA$10', `${JSON.stringify(os)} ${JSON.stringify(ps)}`);
    ok(sql(`SELECT balance_cents FROM gift_cards WHERE code = '${giftCode3}'`)[0].balance_cents === 0, 'the gift card is now empty');
    if (FAKE && os[0]) { const fs = await fakePaysFor(os[0].public_id); ok(fs.length === 1 && fs[0].amount === os[0].total_cents - 1000, 'Square was asked for the total minus the gift card', JSON.stringify(fs)); }
    if (os[0]) {
      const cardLine = (await h.locator('[data-paid-card]').innerText().catch(() => '')).replace(/\s+/g, ' ');
      const shown = Math.round(Number(cardLine.replace(/^.*CA\$/, '').replace(/,/g, '')) * 100);
      ok(/Paid by card/.test(cardLine) && shown === os[0].total_cents - 1000, 'the done page shows what went on the card, not the gift card added back in', cardLine);
    }

    // ---- 6. the time is taken while typing
    const s5 = slot(5);
    const t = await newPage();
    await t.goto(ckUrl(s5));
    await fillDetails(t, { email: `${TAG}-gone@example.com` });
    const left = (await (await t.request.get(`${B}/book/service/${SLUG}/month?m=${s5.date.slice(0, 7)}`)).json()).days[s5.date].find((r) => r[0] === s5.time)[2];
    fillers.push(sql(`INSERT INTO bookings (public_id, customer_id, service_id, date, start_time, end_time, seats, status, hold_expires_at) VALUES ('${TAG}-f1', ${customer}, ${svc}, '${s5.date}', '${s5.time}', '${s5.end}', ${left}, 'held', '${new Date(Date.now() + 30 * 60000).toISOString()}') RETURNING id`)[0].id);
    await payByCard(t);
    await waitResult(t);
    const msgT = await errorText(t);
    const link = t.locator('[data-pay-error] a.ck-err-link');
    ok(/taken|full|spots? left|no longer/i.test(msgT) && await link.count() === 1 && orders('gone').length === 0, 'taken meanwhile: a clear message with “Pick another time”, nothing held', msgT);
    if (FAKE) ok(((await fake('/__state')).payments || []).every((r) => !String(r.ref).includes('gone')), 'nothing was charged');
    await link.click(); await t.waitForLoadState();
    ok(/\/book\/service\//.test(t.url()) && /just taken/i.test(await t.locator('.form-error').first().innerText()) && await t.locator(`a.mc-t[data-t="${s5.time}"]`).count() === 0, 'back on the calendar: a “just taken” note, and the full time is not offered', t.url());

    // ---- 7. wallets (local stand-in only: real wallets need a real phone)
    if (FAKE) {
      const w = await newPage({ pc: true });
      await w.goto(ckUrl(slot(6)));
      await w.waitForSelector('button[data-fake-gpay]');
      ok(await w.locator('[data-apple]').isVisible() && await w.locator('[data-or]').isVisible(), 'Apple Pay and Google Pay buttons show above “or pay by card”');
      await w.click('button[data-fake-gpay]');
      ok(await w.evaluate(() => (window.__walletTok || 0) === 0) && await w.locator('[data-err="firstName"]').isVisible(), 'Google Pay with no details: the details are asked for first, the sheet does not open');
      await w.click('[data-step="1"]');
      await w.waitForFunction(() => window.__wallet && Math.round(Number(window.__wallet.amount) * 100) === Number(document.getElementById('ck').dataset.total) * 2, null, { timeout: 5000 }).then(() => ok(true, 'the wallet sheet amount follows the total (2 people)'), () => ok(false, 'the wallet sheet amount follows the total (2 people)'));
      await fillDetails(w, { email: `${TAG}-gpay@example.com` });
      await Promise.all([w.waitForURL(/\/order\//, { timeout: 20000 }), w.click('button[data-fake-gpay]')]);
      const ow = orders('gpay');
      const fw = ow[0] ? await fakePaysFor(ow[0].public_id) : [];
      ok(ow[0]?.status === 'paid' && fw.length === 1 && fw[0].source === 'cnon:google-pay-ok', 'a Google Pay payment books the places', JSON.stringify(fw));

      const ap = await newPage();
      await ap.goto(ckUrl(slot(7) || slot(6)));
      await ap.waitForSelector('[data-apple]:not([hidden])');
      await fillDetails(ap, { email: `${TAG}-apple@example.com` });
      await Promise.all([ap.waitForURL(/\/order\//, { timeout: 20000 }), ap.click('[data-apple]')]);
      const oap = orders('apple');
      const fap = oap[0] ? await fakePaysFor(oap[0].public_id) : [];
      ok(oap[0]?.status === 'paid' && fap[0]?.source === 'cnon:apple-pay-ok', 'an Apple Pay payment books the places', JSON.stringify(fap));

      const na = await newPage({ init: 'window.__noApplePay = true; window.__noGooglePay = true;' });
      await na.goto(ckUrl(slot(6)));
      await na.waitForSelector('input[data-fake-card]');
      await na.waitForTimeout(300);
      ok(await na.locator('[data-wallets]').isHidden() && await na.locator('[data-or]').isHidden() && await na.locator('[data-pay]').isEnabled(), 'no Apple Pay / Google Pay on this device: only the card form, no empty space');
    } else console.log('SKIP | wallet buttons | need a real phone with Apple Pay / Google Pay');

    // ---- 8. gift card for oneself; an order made by the studio
    const gc = await newPage();
    await gc.goto(`${B}/book/gift-card?amount=50`);
    ok(/\/book\/gift-card\/checkout\?amount=50/.test(gc.url()), 'the gift card page goes straight to its checkout', gc.url());
    await gc.click('label.ck-opt:has(input[value=me])');
    ok(await gc.locator('[name=recipientName]').isHidden(), '“Myself”: no recipient fields');
    await fillDetails(gc, { email: `${TAG}-card@example.com`, phone: '' });
    await payByCard(gc);
    await waitResult(gc);
    const ogc = orders('card');
    ok(ogc[0]?.status === 'paid' && /PBT-/.test(await gc.locator('main').innerText()), 'a gift card for myself: paid, and the code is shown', JSON.stringify(ogc));

    const so = await newPage({ pc: true });
    await so.goto(ckUrl(slot(1)));
    const made = await checkoutApi(so, { kind: 'service', ref: SLUG, date: slot(1).date, time: slot(1).time, seats: 1, name: 'Studio Made', email: `${TAG}-studio@example.com`, phone: '+1 204 555 0100' }, B);
    ok(made.ok && made.order, 'an order can be made the way the checkout page makes it', JSON.stringify(made));
    if (made.order) {
      await so.goto(`${B}/order/${made.order}`);
      ok(/held for/i.test(await so.locator('[data-expires]').innerText()), 'the order page shows how long the spot is held');
      await payByCard(so);
      await waitDone(so);
      ok(orders('studio')[0]?.status === 'paid', 'the order page takes the payment', so.url());
    }

    // ---- 9. odd or hostile requests
    const z = await newPage();
    await z.goto(ckUrl(slot(2)));
    const api = (url, body, origin = true) => z.evaluate(async ([u, bd, o]) => {
      const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: typeof bd === 'string' ? bd : JSON.stringify(bd), ...(o ? {} : { referrerPolicy: 'no-referrer' }) });
      return r.status;
    }, [url, body, origin]);
    const odd = [
      ['/api/checkout/quote', 'not json'], ['/api/checkout/quote', [1, 2]], ['/api/checkout/quote', { kind: 'nope', ref: SLUG }],
      ['/api/checkout/quote', { kind: 'service', ref: '../../etc', date: '2026-99-99' }], ['/api/checkout/quote', { kind: 'service', ref: SLUG, date: slot(2).date, time: slot(2).time, seats: 99999 }],
      ['/api/checkout/quote', { kind: 'package', ref: 'practice-4h-morning', s: Array(50).fill('2027-01-01_10:00') }], ['/api/checkout/quote', { kind: 'gift-card', ref: 'x', amount: -5 }],
      ['/api/checkout', { kind: 'service', ref: SLUG, date: slot(2).date, time: slot(2).time, name: '<script>', email: 'x', agree: true }],
      ['/api/checkout', { kind: 'cohort', ref: 'abc', name: 'A', email: 'a@b.co', phone: '+12045550100', agree: true }],
      ['/api/checkout', { kind: 'service', ref: SLUG, date: '9999-12-31', time: '10:00', name: 'A', email: `${TAG}-odd@example.com`, phone: '+12045550100', agree: true }],
      ['/api/orders/nope/abandon', {}], ['/api/orders/' + 'x'.repeat(500) + '/pay', { sourceId: 'cnon:x' }],
    ];
    const codes = [];
    for (const [u, bd] of odd) codes.push(await api(u, bd));
    ok(codes.every((c) => c >= 200 && c < 500), 'odd requests get a polite answer, never a server error', codes.join(','));
    ok(orders('odd').length === 0, 'a date far in the future is refused');
    const cross = await z.request.post(`${B}/api/checkout`, { headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' }, data: { kind: 'service', ref: SLUG } });
    const crossQ = await z.request.post(`${B}/api/checkout/quote`, { headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' }, data: { kind: 'service', ref: SLUG } });
    ok(cross.status() === 403 && crossQ.status() === 403, 'another website cannot post to the checkout', `${cross.status()} ${crossQ.status()}`);
    const badGet = await z.request.get(`${B}/book/service/${SLUG}/checkout?date=2026-02-30&time=99:99&seats=abc`, { maxRedirects: 0 });
    ok(badGet.status() === 303, 'an impossible checkout address goes back to the calendar', String(badGet.status()));
    const hdr = (await z.request.get(ckUrl(slot(2)))).headers();
    ok(/payment=\(self "https:\/\/pay\.google\.com"\)/.test(hdr['permissions-policy'] || '') && hdr['cross-origin-opener-policy'] === 'same-origin-allow-popups' && /pay\.google\.com/.test(hdr['content-security-policy'] || ''), 'payment permissions allow Apple Pay (this site) and Google Pay only', `${hdr['permissions-policy']} | ${hdr['cross-origin-opener-policy']}`);

    // ---- 10. Apple Pay file
    const apple = `${B}/.well-known/apple-developer-merchantid-domain-association`;
    const before = sql("SELECT value FROM settings WHERE key = 'apple_pay_domain'");
    if (ADMIN && before.length === 0) {
      sql("DELETE FROM rate_limits WHERE key LIKE 'applepay:%'"); // tries left over from an earlier run in the same 15 minutes
      ok((await z.request.get(apple)).status() === 404, 'no Apple Pay file yet: the address answers “not found”');
      const a = await newPage({ pc: true });
      await a.goto(B + '/admin/login'); await a.fill('input[name=email]', EMAIL); await a.fill('input[name=password]', PASS);
      await Promise.all([a.waitForNavigation(), a.click('form.wpa-login-form button')]);
      await a.goto(B + '/admin/connections');
      const good = '7B227073704964223A22' + T + '4231373538383135303739343936453341384536303344464144423732443634303644434543323731393842323944394444', name = 'apple-developer-merchantid-domain-association';
      const upload = async (text, pw) => {
        await a.setInputFiles('#apf', { name, mimeType: 'application/octet-stream', buffer: Buffer.from(text) });
        await a.fill('#apc', pw);
        await Promise.all([a.waitForNavigation(), a.click('form[action="/admin/connections/apple-pay"] button')]);
        return a.locator('.wpa-notice').first().innerText();
      };
      ok(/not correct/i.test(await upload(good, 'wrong-password')) && sql("SELECT 1 FROM settings WHERE key = 'apple_pay_domain'").length === 0, 'a wrong admin password: nothing saved');
      ok(/doesn.t look like/i.test(await upload('<html><script>alert(1)</script></html>' + 'x'.repeat(40), PASS)), 'a web page instead of the Apple file is refused');
      const saved = await upload(good, PASS);
      ok(/Verify/.test(saved), 'the right file with the password: saved', saved);
      appleSet = true;
      const res = await z.request.get(apple);
      ok(res.status() === 200 && (await res.text()) === good && /text\/plain/.test(res.headers()['content-type']) && res.headers()['x-content-type-options'] === 'nosniff', 'the file is served exactly, as plain text');
      const remove = async (pw) => {
        await a.click('.wpa-remove > summary');
        await a.fill('#apr', pw);
        a.once('dialog', (dl) => dl.accept());
        await Promise.all([a.waitForNavigation(), a.click('form[action="/admin/connections/apple-pay/remove"] button')]);
        return a.locator('.wpa-notice').first().innerText();
      };
      ok(/not correct/i.test(await remove('wrong-password')) && (await z.request.get(apple)).status() === 200, 'removing it also needs the password: a wrong one changes nothing');
      ok(/removed/i.test(await remove(PASS)) && (await z.request.get(apple)).status() === 404, 'removed with the password: “not found” again');
      appleSet = false;
      const audit = sql("SELECT action FROM audit_log WHERE entity_id = 'apple_pay_domain' ORDER BY id DESC LIMIT 4").map((r) => r.action);
      ok(audit.includes('update') && audit.includes('denied') && audit.includes('delete'), 'each change (and the wrong password) is in the activity log', audit.join(','));
    } else console.log('SKIP | Apple Pay file upload | ' + (ADMIN ? 'a real file is already set here' : 'no admin login for this site'));

    // ---- 11. phones: no sideways scroll
    const ph = await newPage();
    for (const u of [ckUrl(slot(2)), `${B}/book/gift-card/checkout?amount=100`]) {
      await ph.goto(u); await ph.waitForTimeout(400);
      const wide = await ph.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      ok(wide <= 0, 'phone: no sideways scrolling on ' + u.replace(B, ''), String(wide));
    }

    // ---- 12. safety locks
    const post = (pg, url, body) => pg.evaluate(async ([u, bd]) => { const r = await fetch(u, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(bd) }); return r.type === 'opaqueredirect' ? 303 : r.status; }, [url, body]);
    const lockFor = (id) => sql(`UPDATE orders SET pay_lock_until = '${new Date(Date.now() + 60000).toISOString()}' WHERE id = ${id}`);
    const unlock = (id) => sql(`UPDATE orders SET pay_lock_until = NULL WHERE id = ${id}`);
    const s4 = { kind: 'service', ref: SLUG, date: slot(4).date, time: slot(4).time };
    const L = await newPage();
    await L.goto(ckUrl(slot(4)));
    await checkoutApi(L, { ...s4, seats: 1, name: 'Lock Test', email: `${TAG}-lock@example.com`, phone: '+1 204 555 0100' }, B);
    const lo = orders('lock')[0];
    lockFor(lo.id);
    const ab1 = await post(L, `/api/orders/${lo.public_id}/abandon`, {});
    ok(ab1 === 409 && orders('lock')[0].status === 'pending' && bookingsOf(lo.id).every((r) => r.status === 'held'), 'while a payment is running, the order can’t be dropped (its places stay held)', String(ab1));
    unlock(lo.id);
    const ab2 = await post(L, `/api/orders/${lo.public_id}/abandon`, {});
    ok(ab2 === 200 && orders('lock')[0].status === 'expired' && bookingsOf(lo.id).every((r) => r.status === 'cancelled'), 'with no payment running, it is dropped and the places are freed', String(ab2));

    sql(`INSERT INTO gift_cards (code, kind, initial_cents, balance_cents, status) VALUES ('${giftCode2}', 'manual', 50000, 50000, 'active')`);
    const bal2 = () => sql(`SELECT balance_cents FROM gift_cards WHERE code = '${giftCode2}'`)[0].balance_cents;
    const lc = await checkoutApi(L, { ...s4, seats: 1, name: 'Lock Test', email: `${TAG}-lockc@example.com`, phone: '+1 204 555 0100', code: giftCode2 }, B);
    const oc = orders('lockc')[0];
    ok(!!(lc.ok && lc.confirm && oc), 'a gift card that covers it all gives a “confirm” step', JSON.stringify(lc));
    if (oc) {
      lockFor(oc.id);
      await post(L, lc.confirm, {});
      ok(orders('lockc')[0].status === 'pending' && bal2() === 50000, 'confirming while another confirmation runs does nothing twice (the gift card is not touched)');
      unlock(oc.id);
      await post(L, lc.confirm, {});
      const paidBal = bal2();
      ok(orders('lockc')[0].status === 'paid' && paidBal === 50000 - oc.total_cents, 'then it confirms once, and the gift card pays', `${orders('lockc')[0].status} ${paidBal}`);
      const ab3 = await post(L, `/api/orders/${oc.public_id}/abandon`, {});
      ok(ab3 === 200 && orders('lockc')[0].status === 'paid' && bal2() === paidBal, '“abandon” on a paid order changes nothing and gives no gift card money back', `${ab3} ${bal2()}`);
    }

    const rlSnap = sql("SELECT key, window, count FROM rate_limits WHERE key LIKE 'codefail:%' OR key LIKE 'payfail:%'");
    try {
      const k2 = { kind: 'service', ref: SLUG, date: slot(2).date, time: slot(2).time };
      // The limit is per internet address. A test machine whose address changes from one connection to the next (as ours
      // does when it reaches the preview site) can't show it, so these two run against the local copy only.
      if (REMOTE) console.log('SKIP | wrong-code limit per address | the test machine changes address between connections; checked on the local copy');
      else {
        const C1 = await newPage();
        await C1.goto(ckUrl(slot(2)));
        const burst = await C1.evaluate((k) => Promise.all(Array.from({ length: 10 }, (_, i) => fetch('/api/checkout/quote', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...k, code: 'WRONG-' + i }) }).then((r) => r.status))), k2);
        ok(burst.filter((x) => x === 400).length <= 6 && burst.includes(429), '10 wrong codes sent at the same moment: at most 6 are checked, the rest are refused', burst.join(','));

        const C2 = await newPage();
        await C2.goto(`${B}/book/gift-card/checkout?amount=50`);
        const sc = [];
        for (let i = 0; i < 7; i++) sc.push(await post(C2, '/api/checkout/quote', { kind: 'gift-card', ref: 'gift', amount: 50, code: giftCode }));
        ok(sc.slice(0, 6).every((x) => x === 400) && sc[6] === 429, 'a real code tried where it can’t be used also counts (so codes can’t be fished for)', sc.join(','));
      }

      const C3 = await newPage();
      await C3.goto(ckUrl(slot(2)));
      const good = [];
      for (let i = 0; i < 8; i++) good.push(await post(C3, '/api/checkout/quote', { ...k2, code: giftCode }));
      ok(good.every((x) => x === 200), 'a right code applied many times is never blocked', good.join(','));

      const C4 = await newPage();
      await C4.goto(`${B}/book/gift-card/checkout?amount=50`);
      const cap = [];
      for (let i = 0; i < 4; i++) cap.push((await checkoutApi(C4, { kind: 'gift-card', ref: 'gift', amount: 50, giftFor: 'me', name: 'Cap Test', email: `${TAG}-cap@example.com`, phone: '' }, B)).status);
      ok(cap.slice(0, 3).every((x) => x === 200) && cap[3] === 429, 'one email can have at most 3 unfinished checkouts at a time', cap.join(','));

      if (FAKE) {
        const pf = await newPage();
        await pf.goto(`${B}/book/gift-card/checkout?amount=50`);
        const mk = async (n) => (await checkoutApi(pf, { kind: 'gift-card', ref: 'gift', amount: 50, giftFor: 'me', name: 'Pay Fail', email: `${TAG}-pf${n}@example.com`, phone: '' }, B)).order;
        const o1 = await mk(1), o2 = await mk(2);
        const fails = () => sql("SELECT COALESCE(SUM(count), 0) AS n FROM rate_limits WHERE key LIKE 'payfail:%'")[0].n;
        const f0 = fails();
        const junk = [await post(pf, `/api/orders/${o1}/pay`, { sourceId: 'cnon:junk-1' }), await post(pf, `/api/orders/${o1}/pay`, { sourceId: 'cnon:junk-2' })];
        ok(junk.every((x) => x === 402) && fails() === f0, 'junk sent instead of a card is refused and does not count towards pausing card payments', junk.join(','));
        const pend = await post(pf, `/api/orders/${o1}/pay`, { sourceId: 'cnon:pending-1' });
        const po = sql(`SELECT status, pay_lock_until FROM orders WHERE public_id = '${o1}'`)[0];
        ok(pend === 402 && po.status === 'pending' && po.pay_lock_until > new Date().toISOString(), 'Square says “still checking”: the payment stays locked (no second charge, nothing given back)', JSON.stringify(po));
        const dec = [];
        for (let i = 0; i < 7; i++) dec.push(await post(pf, `/api/orders/${o2}/pay`, { sourceId: 'cnon:declined-' + i }));
        ok(dec.slice(0, 6).every((x) => x === 402) && dec[6] === 429, 'many declined cards from one visitor: that visitor is paused', dec.join(','));
      } else console.log('SKIP | junk / pending / declined card counts | local stand-in only');
    } finally {
      // put the limit counters back as they were, so this run doesn't pause anything for real use or the next run
      const was = new Map(rlSnap.map((r) => [r.key + '|' + r.window, r.count]));
      for (const r of sql("SELECT key, window, count FROM rate_limits WHERE key LIKE 'codefail:%' OR key LIKE 'payfail:%'")) {
        const w = was.get(r.key + '|' + r.window);
        if (w === undefined) sql(`DELETE FROM rate_limits WHERE key = '${r.key.replace(/'/g, "''")}' AND window = ${r.window}`);
        else if (r.count !== w) sql(`UPDATE rate_limits SET count = ${w} WHERE key = '${r.key.replace(/'/g, "''")}' AND window = ${r.window}`);
      }
    }

    ok(errs.length === 0, 'no page errors', errs.slice(0, 3).join(' | '));
  } catch (e) {
    ok(false, 'test ran to the end', String(e).slice(0, 500));
  } finally {
    if (FAKE) await fake('/__set', { declineAll: false, delayMs: 0 }).catch(() => {});
    if (appleSet) try { sql("DELETE FROM settings WHERE key = 'apple_pay_domain'"); } catch {}
    const emails = `SELECT id FROM customers WHERE email LIKE '${TAG}-%@example.com'`;
    for (const q of [...cleanupSql(`email LIKE '${TAG}-%@example.com'`), `DELETE FROM gift_card_ledger WHERE gift_card_id IN (SELECT id FROM gift_cards WHERE code IN ('${giftCode}', '${giftCode2}', '${giftCode3}'))`, `DELETE FROM gift_cards WHERE code IN ('${giftCode}', '${giftCode2}', '${giftCode3}')`]) {
      try { sql(q); } catch (e) { console.log('cleanup', String(e).slice(0, 200)); }
    }
    const leftOver = sql(`SELECT COUNT(*) n FROM customers WHERE email LIKE '${TAG}-%@example.com'`)[0].n;
    ok(leftOver === 0, 'clean-up: no test customers, orders or bookings left', String(leftOver));
    await b.close();
  }
})();
