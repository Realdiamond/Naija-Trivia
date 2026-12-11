// End-to-end: moving a single booking by hand, with the email draft.
//  1. a day off lists the booking already made that day, with a Move link to the booking page
//  2. moving it (notify ticked) does NOT send anything straight away: it opens a draft email
//  3. the draft already has the class, the customer, the old date and the new date filled in;
//     the admin can change the words, then Send — the customer gets the edited email
//  4. "Don't send" sends nothing
//  5. the Open Studio page names the first option "Practice" only (no subtitle under it);
//     Create and Access still have theirs
// Run:  Cloudflare local:  node tests/e2e/fake-smtp.cjs (in another terminal) then node tests/e2e/booking-move-email.cjs
//       Hostinger local:   BASE=http://localhost:8788 SQL_CMD="node hostinger/.test-build/sql-cli.mjs" node tests/e2e/booking-move-email.cjs
//       (SMTP_TEST_SERVER=localhost:8798 in .dev.vars, as the mail-log suite needs it)
const { chromium } = require('playwright');
const { BASE, sql } = require('./db.cjs');
const addDays = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);

const FAKE = 'http://localhost:8797';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'owner@example.com';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'clay-and-glaze-2027';
const T = String(Date.now() % 100000000);
const TAG = `E2E-move-${T}`;
const SLUG = 'paint-your-own-pottery';
const fake = async (path = '/__state', body, tries = 0) => {
  try {
    return (await fetch(FAKE + path, { method: body || path !== '/__state' ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined })).json();
  } catch (e) {
    if (tries < 3) { await new Promise((r) => setTimeout(r, 300)); return fake(path, body, tries + 1); }
    throw e;
  }
};
const ok = (c, m, n = '') => { console.log(`${c ? 'PASS' : 'FAIL'} | ${m}${n ? ' | ' + n : ''}`); if (!c) process.exitCode = 1; };
const monthOf = (d) => d.slice(0, 7);
const until = async (f, tries = 20) => { for (let i = 0; i < tries; i++) { try { if (await f()) return true; } catch {} await new Promise((r) => setTimeout(r, 500)); } return false; };

(async () => {
  const svc = sql(`SELECT id FROM services WHERE slug = '${SLUG}'`)[0];
  const teachers = [...new Set(sql(`SELECT staff_id FROM availability WHERE service_id = ${svc.id} AND staff_id IS NOT NULL`).map((r) => r.staff_id))];
  const b = await chromium.launch();
  const errs = [];
  const ctx = (ip) => b.newContext({ viewport: { width: 1200, height: 900 }, extraHTTPHeaders: { 'cf-connecting-ip': ip, 'x-forwarded-for': ip } });
  const watch = (p) => { p.on('dialog', (d) => d.accept()); p.on('pageerror', (e) => errs.push(String(e))); p.on('response', (r) => { if (r.status() >= 500) errs.push(r.status() + ' ' + r.url()); }); return p; };
  const cust = watch(await (await ctx('10.91.0.' + (Number(T) % 200 + 1))).newPage());
  const month = async (m) => (await (await cust.request.get(`${BASE}/book/service/${SLUG}/month?m=${m}`)).json()).days;
  const times = async (d) => ((await month(monthOf(d)))[d] ?? []).filter((x) => x[2] > 0).map((x) => x[0]);
  const today = new Date().toISOString().slice(0, 10);
  let D = null;
  for (let d = addDays(today, 21); d < addDays(today, 120) && !D; d = addDays(d, 1)) {
    if ((await times(d)).length >= 1 && (await times(addDays(d, 7))).length >= 1) D = d;
  }
  if (!D) { ok(false, 'found a day with a free time to test on'); await b.close(); return; }
  const time = (await times(D))[0];
  const D2 = addDays(D, 7);
  const long = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-CA', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const made = { customer: null, booking: null, dayoff: null };
  let a = null, hadLogin = false;
  try {
    await fake('/__reset');
    // the mailbox password (fake server accepts 'right-mailbox-password'): saved through the admin,
    // the way the mail-log suite does it, so the draft email can actually go out
    hadLogin = sql("SELECT count(*) n FROM site_secrets WHERE name = 'SMTP_PASSWORD'")[0].n > 0;
    made.customer = sql(`INSERT INTO customers (name, email) VALUES ('Move Email Test', '${TAG}@example.com') RETURNING id`)[0].id;
    made.booking = sql(`INSERT INTO bookings (public_id, customer_id, service_id, staff_id, date, start_time, end_time, status) VALUES ('${TAG}', ${made.customer}, ${svc.id}, ${teachers[0] ?? 'NULL'}, '${D}', '${time}', '${time}', 'confirmed') RETURNING id`)[0].id;
    made.dayoff = sql(`INSERT INTO days_off (scope, staff_id, service_id, name, repeats, start_date, end_date, enabled, created_by) VALUES ('studio', NULL, NULL, '${TAG} day off', 'none', '${D}', '${D}', 1, 1) RETURNING id`)[0].id;

    a = watch(await (await ctx('10.91.1.' + (Number(T) % 200 + 1))).newPage());
    await a.goto(BASE + '/admin/login');
    await a.fill('input[name=email]', ADMIN_EMAIL);
    await a.fill('input[name=password]', ADMIN_PASSWORD);
    await Promise.all([a.waitForNavigation(), a.click('form.wpa-login-form button')]);
    if (!hadLogin) {
      // the password form allows 5 tries per 15 minutes: clear the counter so a re-run is not blocked
      sql("DELETE FROM rate_limits WHERE key LIKE 'mailpw:%'");
      await a.goto(BASE + '/admin/connections');
      await a.fill('#mp', 'right-mailbox-password');
      await a.fill('#ap', ADMIN_PASSWORD);
      await Promise.all([a.waitForNavigation(), a.click('button:has-text("Check with Hostinger and save")')]);
      ok((await a.content()).includes('Hostinger accepted the login'), 'the mailbox password is saved for the test');
    }

    // ---- 1. the day off lists the booking, with a Move link
    await a.goto(`${BASE}/admin/days-off/${made.dayoff}`);
    ok(await a.locator(`a[href="/admin/bookings/${made.booking}#move"]`).count() === 1, 'the day off lists the booking with a Move link');
    ok((await a.content()).includes('you’ll see the email to the customer first'), 'the day off page says the email draft comes first');

    // ---- 2. move it: the draft opens, nothing sent yet
    const before = (await fake()).messages.filter((m) => m.to.includes(`${TAG}@example.com`)).length;
    await a.goto(`${BASE}/admin/bookings/${made.booking}#move`);
    await a.fill('#md', D2);
    await a.fill('#mt', time);
    ok(await a.locator('input[name=notify]').isChecked(), 'the email box is ticked');
    await Promise.all([a.waitForNavigation(), a.click('form#move button.wpa-btn-secondary')]);
    ok(new RegExp(`/admin/bookings/${made.booking}/email\\?from=${D}&fromTime=`).test(a.url()), 'moving opens the email draft, not the booking page', a.url());
    ok(sql(`SELECT date FROM bookings WHERE id = ${made.booking}`)[0].date === D2, 'the booking has moved in the database');
    ok((await fake()).messages.filter((m) => m.to.includes(`${TAG}@example.com`)).length === before, 'nothing has been sent to the customer yet');

    // ---- 3. the draft is already filled in; edit a word and send
    const subject = await a.inputValue('#em-subject');
    const body = await a.inputValue('#em-body');
    ok(subject.length > 0 && body.includes('Move Email Test') && body.includes(long(D)) && body.includes(long(D2)), 'the draft has the customer, the old date and the new date', `subject: ${subject}`);
    ok(body.toLowerCase().includes('paint your own pottery'), 'the draft names the class');
    const edited = subject + ' — please read';
    await a.fill('#em-subject', edited);
    await Promise.all([a.waitForNavigation(), a.click('form.wpa-edit-main button.wpa-btn-primary')]);
    ok(/\/admin\/bookings\/\d+\?mail=sending/.test(a.url()), 'sending goes back to the booking', a.url());
    // the send runs straight away (sendSoon); the 5-minute timer would also pick it up
    const decoded = (m) => [...m.data.matchAll(/Content-Transfer-Encoding: base64\r?\n\r?\n([A-Za-z0-9+/=\r\n]+)/g)].map((p) => Buffer.from(p[1].replace(/\s/g, ''), 'base64').toString('utf8')).join('\n');
    const got = await until(async () => (await fake()).messages.some((m) => m.to.includes(`${TAG}@example.com`) && decoded(m).includes('has moved to')));
    ok(got, 'the customer gets the edited email', edited);
    ok(await until(async () => sql(`SELECT status FROM outbox WHERE kind = 'email' AND dedupe_key LIKE 'moved-draft:%' AND payload LIKE '%"bookingId":${made.booking}%' ORDER BY id DESC LIMIT 1`)[0]?.status === 'sent'), 'the draft email is marked sent in the email log');
    ok((await fake()).messages.some((m) => m.to.includes(`${TAG}@example.com`) && m.data.includes('please read')) || sql(`SELECT sent_info FROM outbox WHERE kind = 'email' AND dedupe_key LIKE 'moved-draft:%' AND payload LIKE '%"bookingId":${made.booking}%' ORDER BY id DESC LIMIT 1`)[0]?.sent_info?.includes('please read'), 'the sent email carries the edited subject');

    // ---- 4. move it back: "Don't send" sends nothing
    // the day off is removed first, or the studio is closed on the original day and the move is refused
    sql(`DELETE FROM days_off WHERE id = ${made.dayoff}`); made.dayoff = null;
    const before2 = (await fake()).messages.filter((m) => m.to.includes(`${TAG}@example.com`)).length;
    await a.goto(`${BASE}/admin/bookings/${made.booking}#move`);
    await a.fill('#md', D);
    await a.fill('#mt', time);
    await Promise.all([a.waitForNavigation(), a.click('form#move button.wpa-btn-secondary')]);
    ok(new RegExp(`/admin/bookings/${made.booking}/email\\?from=${D2}&fromTime=`).test(a.url()), 'moving back opens the draft again', a.url());
    await Promise.all([a.waitForNavigation(), a.click('a.wpa-btn-secondary:has-text("Don’t send")')]);
    ok(new RegExp(`/admin/bookings/${made.booking}$`).test(a.url()), '“Don’t send” goes back to the booking', a.url());
    ok((await fake()).messages.filter((m) => m.to.includes(`${TAG}@example.com`)).length === before2, '“Don’t send” sends nothing');
    ok(sql(`SELECT date FROM bookings WHERE id = ${made.booking}`)[0].date === D, 'the booking is back on its original day');

    // ---- 5. Open Studio: Practice only, Create and Access keep their subtitles
    await cust.goto(`${BASE}/open-studio`);
    const practice = cust.locator('.os2-line[data-v="practice"]');
    ok(await practice.locator('.bk-pill-big').innerText() === 'Practice' && await practice.locator('.os2-hint').count() === 0, 'Practice has no subtitle under it');
    ok(await cust.locator('.os2-line[data-v="create"] .os2-hint').count() === 1 && await cust.locator('.os2-line[data-v="access"] .os2-hint').count() === 1, 'Create and Access still have their subtitles');
  } finally {
    try { if (made.dayoff) sql(`DELETE FROM days_off WHERE id = ${made.dayoff}`); } catch {}
    try { if (made.booking) sql(`DELETE FROM bookings WHERE id = ${made.booking}`); } catch {}
    try { if (made.customer) sql(`DELETE FROM customers WHERE id = ${made.customer}`); } catch {}
    try { sql("DELETE FROM outbox WHERE dedupe_key LIKE 'moved-draft:%'"); } catch {}
    try { if (!hadLogin) sql('DELETE FROM site_secrets'); } catch {}
    try { sql("DELETE FROM rate_limits WHERE key LIKE 'mailpw:%'"); } catch {}
    await b.close();
  }
  ok(errs.length === 0, 'no page errors', errs.slice(0, 3).join(' | '));
})();
