// End-to-end: the month calendar on the booking pages, and packages that pick all their sessions in the form.
//  1. service: taps never reload the page, the next month is fetched ahead, the address keeps the choice,
//     Continue waits for a pick, and a booking is made for the picked time
//  2. "just filled up": a time taken while the customer types → friendly message, details kept, pick dropped;
//     and the quiet refresh (after 5 minutes) removes a pick that filled up meanwhile
//  3. 4-hour package: two sessions, the same day is fine, days past the window are greyed; both are held together
//  4. Access package: one session per day, N different days within the expiry window
//  5. the server refuses: too few sessions, the same time twice, outside the window, the same day twice (Access)
//  6. all or nothing: if one of the sessions fills up at the last moment, none is held
// Since the two-step checkout: Continue opens the checkout page; the order (which holds the places) is made the way
// the checkout page makes it when Pay is pressed. Paying itself is tested in checkout.cjs.
// Run:  Cloudflare local:  node tests/e2e/booking-calendar.cjs
//       Hostinger local:   BASE=http://localhost:8788 SQL_CMD="node hostinger/.test-build/sql-cli.mjs" node tests/e2e/booking-calendar.cjs
//       Preview:           BASE=https://…workers.dev D1_REMOTE=<database id> node tests/e2e/booking-calendar.cjs
const { chromium, devices } = require('playwright');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { toCheckout, pageOrder, checkoutApi } = require('./ck-helpers.cjs');

const B = process.env.BASE || 'http://localhost:8787';
const REMOTE = process.env.D1_REMOTE || '';
const ACCOUNT = process.env.CF_ACCOUNT || '651137e43fdf40dc1c0c2d695be1b8de';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bkcal-'));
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
const TAG = `bkcal-${T}`;
const SLUG = 'paint-your-own-pottery', PKG4 = 'practice-4h-morning', ACCESS = 'access-2-days';
const addDays = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
let ipN = 0;
const nextIp = () => `10.93.${Number(T) % 200}.${++ipN}`;

(async () => {
  const b = await chromium.launch();
  const errs = [];
  const fillers = []; // held bookings this test adds to fill times up
  const newPage = async (opts = {}) => {
    const ip = nextIp();
    const p = await (await b.newContext({ ...devices['iPhone 13'], extraHTTPHeaders: REMOTE ? {} : { 'cf-connecting-ip': ip, 'x-forwarded-for': ip } })).newPage(); // Cloudflare refuses a visitor-sent cf-connecting-ip (error 1000)
    p.on('pageerror', (e) => errs.push(String(e))); p.on('response', (r) => { if (r.status() >= 500) errs.push(r.status() + ' ' + r.url()); });
    if (opts.clock) await p.clock.install();
    return p;
  };
  const customer = sql(`INSERT INTO customers (name, email) VALUES ('Calendar Filler', '${TAG}-filler@example.com') RETURNING id`)[0].id;
  // make a time full: hold the remaining places for 30 minutes (like other customers paying)
  const fillUp = (serviceId, date, time, end, seats) => {
    if (seats < 1) return;
    const id = sql(`INSERT INTO bookings (public_id, customer_id, service_id, date, start_time, end_time, seats, status, hold_expires_at) VALUES ('${TAG}-f${fillers.length}', ${customer}, ${serviceId}, '${date}', '${time}', '${end}', ${seats}, 'held', '${new Date(Date.now() + 30 * 60000).toISOString()}') RETURNING id`)[0].id;
    fillers.push(id);
  };
  const monthJson = async (p, kind, slug, m) => (await (await p.request.get(`${B}/book/${kind}/${slug}/month?m=${m}`)).json());
  const who = (n) => ({ name: 'Calendar Test', email: `${TAG}-${n}@example.com`, phone: '+1 204 555 0177' });
  // Continue → checkout page → Pay pressed (the order is made and holds the places)
  const book = async (p, n) => { await toCheckout(p); return checkoutApi(p, { ...(await pageOrder(p)), ...who(n) }, B); };
  const cont = (p) => Promise.all([p.waitForNavigation(), p.click('form.ck-continue button[type=submit]')]);
  const orderBookings = (pub) => sql(`SELECT b.date, b.start_time, b.status FROM bookings b JOIN orders o ON o.id = b.order_id WHERE o.public_id = '${pub}' ORDER BY b.date, b.start_time`);
  const heldFor = (n) => sql(`SELECT COUNT(*) n FROM bookings b JOIN customers c ON c.id = b.customer_id WHERE c.email = '${TAG}-${n}@example.com' AND b.status = 'held'`)[0].n;
  // pick a day and a time on the calendar by tapping
  const tapDay = (p, d) => p.locator(`a.mc-d[data-d="${d}"]`).click();
  const tapTime = (p, t) => p.locator(`a.mc-t[data-t="${t}"]`).click();
  const shownMonth = (p) => p.locator('.mc-month').innerText();

  try {
    const svc = sql(`SELECT id FROM services WHERE slug = '${SLUG}'`)[0].id;

    // ---- 1. service: taps, preload, address, guard, booking
    const p = await newPage();
    const reqs = []; p.on('request', (r) => { if (/\/month\?m=/.test(r.url())) reqs.push(r.url().split('m=')[1]); });
    await p.goto(`${B}/book/service/${SLUG}`);
    await p.waitForTimeout(600);
    const first = JSON.parse(await p.locator('script[data-month]').textContent());
    ok(!!first.next && reqs.includes(first.next), 'the next month is fetched ahead in the background', `${first.m} → ${reqs.join(',')}`);
    // Continue before a pick: guarded, no page change
    const before = p.url();
    await p.click('form.ck-continue button[type=submit]');
    await p.waitForTimeout(300);
    ok(p.url() === before && /pick/i.test(await p.locator('[data-picked]').innerText()), 'Continue waits until a date and time are picked');
    await p.evaluate(() => (window.__same = 1));
    const m2 = first.next;
    await p.locator('a.mc-arrow[data-m]').last().click();
    await p.waitForTimeout(400);
    const data2 = await monthJson(p, 'service', SLUG, m2);
    const day = Object.keys(data2.days).find((d) => data2.days[d].filter((x) => x[2] > 1).length >= 2);
    const [t1, e1, left1] = data2.days[day].find((x) => x[2] > 1);
    await tapDay(p, day); await tapTime(p, t1);
    ok(await p.evaluate(() => window.__same === 1), 'changing month, tapping a day and a time: no page reload');
    const tb = await p.locator('a.mc-t').first().evaluate((a) => [a.querySelector('b').textContent, a.querySelector('small').textContent]);
    ok(/^\d{1,2}(:\d\d)? [ap]m – \d{1,2}(:\d\d)? [ap]m$/.test(tb[0]) && /spots? left$/.test(tb[1]) && !/[ap]m/.test(tb[1]), 'each time shows once: “1 pm – 4 pm” on top, the spots left underneath', tb.join(' / '));
    ok((await shownMonth(p)).length > 0 && p.url().includes(`date=${day}`) && p.url().includes(`time=${encodeURIComponent(t1)}`), 'the address keeps the choice (works with Back / sharing)');
    ok(await p.locator('form.co-form [data-h=date]').inputValue() === day && await p.locator('form.co-form [data-h=time]').inputValue() === t1, 'the form gets the picked date and time');
    ok(/:|am|pm/i.test(await p.locator('[data-picked]').innerText()), 'the “You picked” line shows the choice', await p.locator('[data-picked]').innerText());
    const rb1 = await book(p, 's');
    ok(/\/checkout\?/.test(p.url()) && p.url().includes(`date=${day}`), 'Continue opens the checkout page with the pick', p.url());
    const ob1 = rb1.order ? orderBookings(rb1.order) : [];
    ok(ob1.length === 1 && ob1[0].date === day && ob1[0].start_time === t1 && ob1[0].status === 'held', 'the booking is made (held while paying) for the picked time', JSON.stringify(ob1));

    // ---- 2a. a time taken before Continue: back on the calendar with a friendly message, pick dropped
    const q = await newPage();
    await q.goto(`${B}/book/service/${SLUG}?m=${m2}&date=${day}&time=${encodeURIComponent(t1)}`);
    const nowLeft = (await monthJson(q, 'service', SLUG, m2)).days[day].find((x) => x[0] === t1)[2];
    fillUp(svc, day, t1, e1, nowLeft);
    await cont(q);
    const msg = await q.locator('.form-error, .field-error, [data-cal-note]').allInnerTexts();
    ok(!/\/checkout/.test(q.url()) && /just taken|filled up|spots? left/i.test(msg.join(' ')), 'someone took the last place meanwhile: back on the calendar with a friendly message', msg.join(' | '));
    const qt = await q.locator('form.co-form [data-h=time]').inputValue(), qa = await q.locator(`a.mc-t[data-t="${t1}"]`).count();
    ok(qt === '' && qa === 0, 'the full time is no longer picked or offered', `time="${qt}" offered=${qa} url=${q.url()}`);
    ok(heldFor('q') === 0, 'nothing is held for the customer who missed out');

    // ---- 2b. quiet refresh: a pick that fills up while the page sits open is removed after a few minutes
    const day2 = Object.keys(data2.days).find((d) => d !== day && data2.days[d].some((x) => x[2] > 0));
    const [t2, e2] = data2.days[day2].find((x) => x[2] > 0);
    const r = await newPage({ clock: true });
    await r.goto(`${B}/book/service/${SLUG}?m=${m2}&date=${day2}&time=${encodeURIComponent(t2)}`);
    await r.waitForTimeout(300);
    const left2 = (await monthJson(r, 'service', SLUG, m2)).days[day2].find((x) => x[0] === t2)[2];
    fillUp(svc, day2, t2, e2, left2);
    await r.clock.fastForward('06:00');
    // the refresh asks the server again; over a real network (the preview site) that can take a few seconds
    await r.waitForFunction(() => /just filled up/i.test((document.querySelector('[data-cal-note]') || {}).textContent || ''), null, { timeout: 10000 }).catch(() => {});
    await r.waitForTimeout(300);
    const note = await r.locator('[data-cal-note]').innerText();
    ok(/just filled up/i.test(note) && await r.locator('form.co-form [data-h=time]').inputValue() === '', 'after a few minutes the calendar refreshes quietly and drops a pick that filled up', note);

    // ---- 3. 4-hour package: two sessions, same day allowed, window
    const pk = sql(`SELECT session_service_id sid, sessions_within_days w FROM packages WHERE slug = '${PKG4}'`)[0];
    const k = await newPage();
    await k.goto(`${B}/book/package/${PKG4}`);
    const pm = JSON.parse(await k.locator('script[data-month]').textContent());
    const pmNext = await monthJson(k, 'package', PKG4, pm.next);
    const allDays = { ...pm.days, ...pmNext.days };
    const twoTimes = Object.keys(allDays).sort().find((d) => allDays[d].filter((x) => x[2] > 0).length >= 2 && d.slice(0, 7) === pm.m);
    ok(await k.locator('ol.mc-sessions li').count() === 2, 'the 4-hour package lists two sessions to pick');
    const [a1, a2] = allDays[twoTimes].filter((x) => x[2] > 0);
    await tapDay(k, twoTimes); await tapTime(k, a1[0]);
    // after the first pick, days more than the window after it are greyed out
    const lastOk = addDays(twoTimes, pk.w);
    const beyond = Object.keys(pm.days).sort().find((d) => d > lastOk && pm.days[d].some((x) => x[2] > 0));
    if (beyond) ok(await k.locator(`.mc-d[data-d="${beyond}"]`).evaluate((el) => el.tagName === 'SPAN'), `days more than ${pk.w} days after the first session are greyed out`, beyond);
    else console.log('SKIP | window greying | no free day after the window this month');
    await k.locator(`a.mc-d[data-d="${twoTimes}"]`).click().catch(() => {});
    await tapTime(k, a2[0]);
    const slotVals = await k.locator('[data-slots] input[name=s]').evaluateAll((x) => x.map((i) => i.value));
    ok(slotVals.length === 2 && slotVals.every((v) => v.startsWith(twoTimes)), 'two sessions on the same day are fine', slotVals.join(','));
    ok((await k.locator('.co-sum-sub, [data-picked]').allInnerTexts()).join(' ').includes('&'), 'the summary shows both sessions');
    const rk = await book(k, 'k');
    const obK = rk.order ? orderBookings(rk.order) : [];
    ok(obK.length === 2 && obK.every((x) => x.status === 'held' && x.date === twoTimes), 'both sessions are held together for the order', JSON.stringify(obK));

    // ---- 4. Access: different days within the expiry window
    const acc = sql(`SELECT session_service_id sid, sessions, expires_after_days e FROM packages WHERE slug = '${ACCESS}'`)[0];
    const x = await newPage();
    await x.goto(`${B}/book/package/${ACCESS}`);
    const am = JSON.parse(await x.locator('script[data-month]').textContent());
    const aDays = Object.keys(am.days).sort().filter((d) => am.days[d].some((t) => t[2] > 0));
    const pickedDays = [];
    for (const d of aDays) {
      if (pickedDays.length >= acc.sessions) break;
      if (!(await x.locator(`a.mc-d[data-d="${d}"]`).count())) continue;
      await tapDay(x, d);
      if (await x.locator('a.mc-t').count()) await x.locator('a.mc-t').first().click();
      pickedDays.push(d);
      if (pickedDays.length === 1) {
        // the same day cannot be picked twice
        const other = am.days[d].filter((t) => t[2] > 0).length > 1;
        ok(await x.locator('a.mc-t').count() === 0 && (!other || /per day/.test(await x.locator('.mc-times').innerText())), 'Access: once a day is picked, its other times cannot be added (one session per day)');
      }
    }
    const aSlots = await x.locator('[data-slots] input[name=s]').evaluateAll((s) => s.map((i) => i.value));
    ok(aSlots.length === acc.sessions && new Set(aSlots.map((v) => v.slice(0, 10))).size === acc.sessions, `Access: ${acc.sessions} different days picked`, aSlots.join(','));
    const rx = await book(x, 'x');
    const obX = rx.order ? orderBookings(rx.order) : [];
    ok(obX.length === acc.sessions && new Set(obX.map((y) => y.date)).size === acc.sessions, 'Access: all days are held for the order', JSON.stringify(obX));

    // ---- 5. the server refuses wrong picks (an old tab or a hand-made form)
    // an old tab or a hand-made request sends the order straight to the server
    const forced = async (slug, slots, n) => {
      const f = await newPage();
      const r = await checkoutApi(f, { kind: 'package', ref: slug, s: slots, ...who(n) }, B);
      return { url: r.ok ? `/order/${r.order}` : '', msg: Object.values(r.errors || {}).join(' | '), held: heldFor(n) };
    };
    const free4 = Object.keys(allDays).sort().flatMap((d) => allDays[d].filter((t) => t[2] > 0).map((t) => `${d}_${t[0]}`));
    const r1 = await forced(PKG4, [free4[0]], 'f1');
    ok(!/\/order\//.test(r1.url) && /Choose 2/i.test(r1.msg) && r1.held === 0, 'too few sessions is refused', r1.msg);
    const r2 = await forced(PKG4, [free4[0], free4[0]], 'f2');
    ok(!/\/order\//.test(r2.url) && /same time twice/i.test(r2.msg) && r2.held === 0, 'the same time twice is refused', r2.msg);
    const far = free4.find((v) => v.slice(0, 10) > addDays(free4[0].slice(0, 10), pk.w));
    if (far) {
      const r3 = await forced(PKG4, [free4[0], far], 'f3');
      ok(!/\/order\//.test(r3.url) && /within \d+ days/i.test(r3.msg) && r3.held === 0, 'sessions further apart than the window are refused', r3.msg);
    } else console.log('SKIP | window refusal | no free time after the window');
    const sameDay = Object.keys(am.days).find((d) => am.days[d].filter((t) => t[2] > 0).length >= 2);
    if (sameDay) {
      const two = am.days[sameDay].filter((t) => t[2] > 0).slice(0, 2).map((t) => `${sameDay}_${t[0]}`);
      const r4 = await forced(ACCESS, acc.sessions === 2 ? two : [...two, ...aSlots.slice(2, acc.sessions)], 'f4');
      ok(!/\/order\//.test(r4.url) && /different day/i.test(r4.msg) && r4.held === 0, 'Access: two sessions on the same day are refused', r4.msg);
    } else console.log('SKIP | Access same-day refusal | no day with two times');

    // ---- 6. all or nothing
    const y = await newPage();
    const pair = Object.keys(allDays).sort().filter((d) => d.slice(0, 7) === pm.m && allDays[d].some((t) => t[2] > 0) && d !== twoTimes).slice(0, 2);
    if (pair.length === 2 && pair[1] <= addDays(pair[0], pk.w)) {
      const s1 = allDays[pair[0]].find((t) => t[2] > 0), s2 = allDays[pair[1]].find((t) => t[2] > 0);
      await y.goto(`${B}/book/package/${PKG4}?s=${pair[0]}_${s1[0]}&s=${pair[1]}_${s2[0]}`);
      ok((await y.locator('[data-slots] input[name=s]').count()) === 2, 'both picks come back from the address');
      await toCheckout(y);
      const order = await pageOrder(y);
      const nowLeft2 = (await monthJson(y, 'package', PKG4, pm.m)).days[pair[1]].find((t) => t[0] === s2[0])[2];
      fillUp(pk.sid, pair[1], s2[0], s2[1], nowLeft2); // the second session fills up while the customer types
      const ry = await checkoutApi(y, { ...order, ...who('y') }, B);
      ok(!ry.ok && ry.gone && heldFor('y') === 0, 'one session filled at the last moment: neither is held', JSON.stringify(ry.errors));
      await y.goto(B + ry.back);
      await y.waitForTimeout(400);
      ok(await y.locator('[data-slots] input[name=s]').count() === 1, 'back on the calendar, the other pick is kept to choose again', y.url());
    } else console.log('SKIP | all or nothing | not enough free days this month');

    // ---- 7. odd input from an old link or a hand-made form: answered politely, never a server error
    const z = await newPage();
    const g1 = await z.request.get(`${B}/book/package/${PKG4}?s=2026-99-99_10:00&s=2027-02-30_99:99`);
    const g2 = await z.request.get(`${B}/book/service/${SLUG}?date=2026-13-45&time=25:00`);
    const g3 = await z.request.get(`${B}/book/service/${SLUG}/month?m=2026-99`);
    ok(g1.status() === 200 && g2.status() === 200 && g3.status() === 400, 'impossible dates in the address are ignored (no server error)', `${g1.status()} ${g2.status()} ${g3.status()}`);
    const t0 = Date.now();
    const farOut = await forced(PKG4, ['0001-01-01_10:00', '9999-12-31_10:00'], 'f5');
    ok(!/\/order\//.test(farOut.url) && farOut.held === 0 && Date.now() - t0 < 15000, 'sessions in year 1 and 9999 are refused quickly', `${Date.now() - t0} ms · ${farOut.msg}`);
    const ahead = sql("SELECT value FROM settings WHERE key = 'booking_rules'")[0];
    const aheadDays = (ahead && JSON.parse(ahead.value).book_ahead_days) || 180;
    const tooFar = addDays(new Date().toISOString().slice(0, 10), aheadDays + 30);
    const w = await newPage();
    const rw = await checkoutApi(w, { kind: 'service', ref: SLUG, date: tooFar, time: '17:00', ...who('f6') }, B);
    ok(!rw.ok && heldFor('f6') === 0, `a drop-in more than ${aheadDays} days ahead is refused`, tooFar);

    ok(errs.length === 0, 'no page errors', errs.slice(0, 3).join(' | '));
  } catch (e) {
    ok(false, 'test ran to the end', String(e).slice(0, 400));
  } finally {
    const emails = `SELECT id FROM customers WHERE email LIKE '${TAG}-%@example.com'`;
    try { sql(`DELETE FROM bookings WHERE customer_id IN (${emails})`); } catch (e) { console.log('cleanup', String(e).slice(0, 200)); }
    try { sql(`DELETE FROM payments WHERE order_id IN (SELECT id FROM orders WHERE customer_id IN (${emails}))`); } catch {}
    try { sql(`DELETE FROM orders WHERE customer_id IN (${emails})`); } catch (e) { console.log('cleanup', String(e).slice(0, 200)); }
    try { sql(`DELETE FROM customers WHERE email LIKE '${TAG}-%@example.com'`); } catch (e) { console.log('cleanup', String(e).slice(0, 200)); }
    const left = sql(`SELECT COUNT(*) n FROM customers WHERE email LIKE '${TAG}-%@example.com'`)[0].n;
    ok(left === 0, 'clean-up: no test customers, orders or bookings left', String(left));
    await b.close();
  }
})();
