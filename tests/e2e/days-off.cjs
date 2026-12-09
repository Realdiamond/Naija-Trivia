// End-to-end: days off (Classes → Days off) and what customers see.
//  1. the old "Closed days" address moves to Days off; the menu shows it
//  2. the owner closes the whole studio for a day: the booking calendar greys it out, the reason is never shown,
//     and a forced booking for that day is refused; bookings already made are listed (and not cancelled)
//  3. part of a day (certain hours) closes only those times
//  4. one employee off closes the classes only they teach; another service's day off does not touch this one
//  5. every week, with "stop repeating after"
//  6. ready-made holidays: the list, switching one on and off, and "use my own date"
//  7. a 6-week class week on a closed day gives a warning (classes are never moved automatically)
//  8. employees manage only their own days off, and only while the owner allows it
// Run:  Cloudflare local:  node tests/e2e/days-off.cjs
//       Hostinger local:   BASE=http://localhost:8788 SQL_CMD="node hostinger/.test-build/sql-cli.mjs" node tests/e2e/days-off.cjs
//       Preview:           BASE=https://…workers.dev D1_REMOTE=<database id> node tests/e2e/days-off.cjs
//                          (no admin password on the preview: the days off are made in the database, and only
//                           the customer side is checked — sections 2–6 and the booking refusal)
const { chromium } = require('playwright');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const B = process.env.BASE || 'http://localhost:8787';
const REMOTE = process.env.D1_REMOTE || '';
const ACCOUNT = process.env.CF_ACCOUNT || '651137e43fdf40dc1c0c2d695be1b8de';
const ADMIN = !REMOTE;
const EMAIL = process.env.ADMIN_EMAIL || 'owner@example.com', PASS = process.env.ADMIN_PASSWORD || 'clay-and-glaze-2027';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'daysoff-'));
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
const skip = (m, why) => console.log(`SKIP | ${m} | ${why}`);
const T = String(Date.now() % 100000000);
const TAG = `E2E-dayoff-${T}`;
const SLUG = 'paint-your-own-pottery';
const addDays = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const monthOf = (d) => d.slice(0, 7);

(async () => {
  const svc = sql(`SELECT id FROM services WHERE slug = '${SLUG}'`)[0];
  const teachers = [...new Set(sql(`SELECT staff_id FROM availability WHERE service_id = ${svc.id} AND staff_id IS NOT NULL`).map((r) => r.staff_id))];
  const other = sql(`SELECT id FROM services WHERE id <> ${svc.id} ORDER BY id LIMIT 1`)[0].id;
  const holidayBefore = sql("SELECT id, enabled, repeats, start_date, end_date, start_time, end_time, scope, staff_id, service_id FROM days_off WHERE holiday = 'christmas_day'")[0];
  const settingBefore = sql("SELECT value FROM settings WHERE key = 'days_off'")[0]?.value ?? null;
  const STAFF_EMAIL = `dayoff-staff-${T}@example.com`, STAFF_PW = `staff-pass-${T}-x`;
  const made = { customer: null, booking: null };

  const b = await chromium.launch();
  const errs = [];
  const ctx = (ip) => b.newContext({ viewport: { width: 1200, height: 900 }, extraHTTPHeaders: REMOTE ? {} : { 'cf-connecting-ip': ip, 'x-forwarded-for': ip } }); // Cloudflare refuses a visitor-sent cf-connecting-ip (error 1000)
  const watch = (p) => { p.on('dialog', (d) => d.accept()); p.on('pageerror', (e) => errs.push(String(e))); p.on('response', (r) => { if (r.status() >= 500) errs.push(r.status() + ' ' + r.url()); }); return p; };
  const cust = watch(await (await ctx('10.91.0.' + (Number(T) % 200 + 1))).newPage());

  // the customer's month (JSON the calendar uses); a page view first so the page itself is checked too
  const month = async (m) => (await (await cust.request.get(`${B}/book/service/${SLUG}/month?m=${m}`)).json()).days;
  const times = async (d) => ((await month(monthOf(d)))[d] ?? []).filter((x) => x[2] > 0).map((x) => x[0]);
  const today = new Date().toISOString().slice(0, 10);
  // a test day: 3+ weeks ahead with at least two free times, and the same weekday free one and two weeks later
  let D = null;
  for (let d = addDays(today, 21); d < addDays(today, 120) && !D; d = addDays(d, 1)) {
    if ((await times(d)).length >= 2 && (await times(addDays(d, 7))).length && (await times(addDays(d, 14))).length) D = d;
  }
  if (!D) { ok(false, 'found a day with free times to test on'); await b.close(); return; }
  const before = await times(D);
  console.log(`test day ${D}: ${before.join(', ')}`);
  const ids = [];
  const dbDayOff = (cols) => {
    const keys = Object.keys(cols);
    const id = sql(`INSERT INTO days_off (${keys.join(', ')}) VALUES (${keys.map((k) => (cols[k] == null ? 'NULL' : typeof cols[k] === 'number' ? cols[k] : `'${cols[k]}'`)).join(', ')}) RETURNING id`)[0].id;
    ids.push(id); return id;
  };
  const dropDayOff = (id) => sql(`DELETE FROM days_off WHERE id = ${id}`);

  let a = null, s = null;
  try {
    if (ADMIN) {
      a = watch(await (await ctx('10.91.1.' + (Number(T) % 200 + 1))).newPage());
      await a.goto(B + '/admin/login'); await a.fill('input[name=email]', EMAIL); await a.fill('input[name=password]', PASS);
      await Promise.all([a.waitForNavigation(), a.click('form.wpa-login-form button')]);
    }
    // the owner adds a day off through the form; returns its id
    const addViaForm = async (f) => {
      await a.goto(B + '/admin/days-off/new');
      if (f.scope) await a.check(`input[name=scope][value=${f.scope}]`);
      if (f.staff_id) await a.selectOption('select[name=staff_id]', String(f.staff_id));
      if (f.service_id) await a.selectOption('select[name=service_id]', String(f.service_id));
      await a.fill('input[name=name]', f.name);
      if (f.repeats) await a.selectOption('select[name=repeats]', f.repeats);
      await a.fill('input[name=start_date]', f.start_date);
      if (f.end_date) await a.fill('input[name=end_date]', f.end_date);
      if (f.until_date) await a.fill('input[name=until_date]', f.until_date);
      if (f.from) { await a.check('input[name=hours]'); await a.fill('input[name=start_time]', f.from); await a.fill('input[name=end_time]', f.to); }
      await Promise.all([a.waitForNavigation(), a.click('form[data-dayoff] button.wpa-btn-primary')]);
      const m = a.url().match(/\/admin\/days-off\/(\d+)\?done=saved/);
      if (m) ids.push(Number(m[1]));
      return m ? Number(m[1]) : null;
    };
    const add = async (f) => (ADMIN ? addViaForm(f) : dbDayOff({
      scope: f.scope || 'studio', staff_id: f.staff_id ?? null, service_id: f.service_id ?? null, name: f.name, repeats: f.repeats || 'none',
      start_date: f.start_date, end_date: f.end_date || f.start_date, until_date: f.until_date ?? null, start_time: f.from ?? null, end_time: f.to ?? null,
    }));
    const remove = async (id) => {
      if (!ADMIN) return dropDayOff(id);
      await a.goto(`${B}/admin/days-off/${id}`);
      await Promise.all([a.waitForNavigation(), a.click(`form[action="/admin/days-off/${id}/delete"] button`)]);
    };

    // ---- 1. menu and old address
    if (ADMIN) {
      const r = await a.request.get(B + '/admin/closures', { maxRedirects: 0 });
      ok(r.status() === 301 && r.headers().location === '/admin/days-off', 'the old Closed days address moves to Days off', `${r.status()} ${r.headers().location}`);
      await a.goto(B + '/admin/days-off');
      ok(await a.locator('nav.wpa-side a[href="/admin/days-off"]').count() === 1 && await a.locator('nav.wpa-side a[href="/admin/closures"]').count() === 0, 'the menu shows Days off (not Closed days)');
    }

    // ---- 2. whole studio, all day; an existing booking on that day is listed and kept
    made.customer = sql(`INSERT INTO customers (name, email) VALUES ('Day Off Test', '${TAG}@example.com') RETURNING id`)[0].id;
    made.booking = sql(`INSERT INTO bookings (public_id, customer_id, service_id, staff_id, date, start_time, end_time, status) VALUES ('${TAG}', ${made.customer}, ${svc.id}, ${teachers[0] ?? 'NULL'}, '${D}', '${before[0]}', '${before[0]}', 'confirmed') RETURNING id`)[0].id;
    const studio = await add({ scope: 'studio', name: `${TAG} private reason`, start_date: D });
    ok(!!studio, 'the owner adds a whole-studio day off');
    if (ADMIN) {
      ok(await a.locator(`[data-affected] , a[href="/admin/bookings/${made.booking}"]`).count() >= 1 && await a.locator(`a[href="/admin/bookings/${made.booking}"]`).count() === 1, 'the saved day off lists the booking already made that day');
    }
    ok(sql(`SELECT status FROM bookings WHERE id = ${made.booking}`)[0].status === 'confirmed', 'the booking already made is not cancelled');
    ok((await times(D)).length === 0, 'the customer calendar has no times that day', (await times(D)).join(','));
    await cust.goto(`${B}/book/service/${SLUG}?m=${monthOf(D)}`);
    ok(await cust.locator(`.mc-d[data-d="${D}"]`).evaluate((el) => el.classList.contains('is-no') && el.tagName === 'SPAN').catch(() => false), 'the day is greyed out and cannot be tapped');
    ok(!(await cust.content()).includes('private reason'), 'the reason is never shown to customers');
    // a forced booking for the closed day (old tab, or a hand-made form) is refused
    await cust.goto(`${B}/book/service/${SLUG}?date=${addDays(D, 7)}&time=${(await times(addDays(D, 7)))[0]}`);
    await cust.fill('[name=name]', 'Day Off Test'); await cust.fill('[name=email]', `${TAG}@example.com`); await cust.fill('[name=phone]', '+1 204 555 0199');
    await cust.check('[name=agree]');
    // where the “I’m human” check is on (preview), let it finish first so the days-off rule is what refuses
    await cust.waitForFunction(() => !document.querySelector('.cf-turnstile') || !!document.querySelector('[name="cf-turnstile-response"]')?.value, null, { timeout: 20000 });
    await Promise.all([cust.waitForNavigation(), cust.evaluate(([d, t]) => { const f = document.querySelector('form.co-form'); f.querySelector('[data-h=date]').value = d; f.querySelector('[data-h=time]').value = t; f.submit(); }, [D, before[0]])]);
    const forcedMsg = (await cust.locator('.form-error, .field-error').allInnerTexts()).join(' | ');
    ok(!/\/order\//.test(cust.url()) && forcedMsg.length > 0 && !/human/i.test(forcedMsg), 'a forced booking on the closed day is refused', forcedMsg);
    ok(sql(`SELECT COUNT(*) n FROM bookings WHERE customer_id = ${made.customer} AND date = '${D}' AND public_id <> '${TAG}'`)[0].n === 0, 'no booking was made for the closed day');
    await remove(studio);
    ok((await times(D)).length === before.length, 'deleting the day off opens the day again');

    // ---- 3. certain hours only
    const firstEnd = (await month(monthOf(D)))[D].find((x) => x[0] === before[0])[1];
    const part = await add({ scope: 'studio', name: `${TAG} part`, start_date: D, from: before[0], to: firstEnd });
    const partTimes = await times(D);
    ok(!partTimes.includes(before[0]) && partTimes.length === before.length - 1, 'certain hours close only those times', partTimes.join(','));
    await remove(part);

    // ---- 4. one employee; another service
    if (teachers.length === 1) {
      const emp = await add({ scope: 'staff', staff_id: teachers[0], name: `${TAG} employee`, start_date: D });
      ok((await times(D)).length === 0, 'the only teacher off: the class is closed that day');
      await remove(emp);
    } else skip('one employee off', 'the test service has several teachers (covered by unit tests)');
    const svcOff = await add({ scope: 'service', service_id: other, name: `${TAG} other service`, start_date: D });
    ok((await times(D)).length === before.length, 'another service’s day off does not close this one');
    await remove(svcOff);
    const own = await add({ scope: 'service', service_id: svc.id, name: `${TAG} this service`, start_date: D });
    ok((await times(D)).length === 0, 'this service’s day off closes it');
    await remove(own);

    // ---- 5. every week, stop after a week
    const weekly = await add({ scope: 'studio', name: `${TAG} weekly`, repeats: 'weekly', start_date: D, until_date: addDays(D, 7) });
    const w0 = await times(D), w1 = await times(addDays(D, 7)), w2 = await times(addDays(D, 14));
    ok(w0.length === 0 && w1.length === 0 && w2.length > 0, 'every week: closed on the day and a week later, open after “stop repeating”', `${w0.length}/${w1.length}/${w2.length}`);
    await remove(weekly);

    // ---- 6. ready-made holidays
    const xmas = `${today.slice(0, 4)}-12-25` >= today ? `${today.slice(0, 4)}-12-25` : `${Number(today.slice(0, 4)) + 1}-12-25`;
    const xmasOpen = (await times(xmas)).length;
    if (ADMIN) {
      await a.goto(B + '/admin/days-off?view=holidays');
      ok(await a.locator('table[data-dayoff-list=holidays] tr[data-dayoff]').count() === 19, 'the holidays list has the 19 ready-made holidays');
      const t = await a.locator('table[data-dayoff-list=holidays]').innerText();
      ok(/Good Friday/.test(t) && /Thanksgiving/.test(t) && /Louis Riel Day/.test(t), 'it includes moving holidays (Good Friday, Thanksgiving, Louis Riel Day)');
      if (holidayBefore.enabled) sql(`UPDATE days_off SET enabled = 0 WHERE id = ${holidayBefore.id}`);
      await a.goto(B + '/admin/days-off?view=holidays');
      await Promise.all([a.waitForNavigation(), a.click(`form[action="/admin/days-off/${holidayBefore.id}/toggle"] button`)]);
    } else sql(`UPDATE days_off SET enabled = 1 WHERE id = ${holidayBefore.id}`);
    ok(sql(`SELECT enabled FROM days_off WHERE id = ${holidayBefore.id}`)[0].enabled === 1, 'switching Christmas Day on');
    if (xmasOpen) ok((await times(xmas)).length === 0, 'Christmas Day is closed on the calendar once switched on');
    else skip('Christmas Day closed', 'no times that day anyway');
    if (ADMIN) {
      // own date: the holiday moves to the test day instead
      await a.goto(`${B}/admin/days-off/${holidayBefore.id}`);
      await a.check('input[name=auto][value=""]');
      await a.fill('input[name=start_date]', D);
      await Promise.all([a.waitForNavigation(), a.click('form[data-dayoff] button.wpa-btn-primary')]);
      ok((await times(D)).length === 0 && (!xmasOpen || (await times(xmas)).length > 0), 'a holiday with “use my own date” closes that date instead');
      await a.check('input[name=auto][value=on]');
      await Promise.all([a.waitForNavigation(), a.click('form[data-dayoff] button.wpa-btn-primary')]);
      ok(sql(`SELECT repeats FROM days_off WHERE id = ${holidayBefore.id}`)[0].repeats === 'holiday', 'and back to the worked-out date');
      await a.goto(B + '/admin/days-off?view=holidays');
      await Promise.all([a.waitForNavigation(), a.click(`form[action="/admin/days-off/${holidayBefore.id}/toggle"] button`)]);
    } else sql(`UPDATE days_off SET enabled = 0 WHERE id = ${holidayBefore.id}`);
    ok(sql(`SELECT enabled FROM days_off WHERE id = ${holidayBefore.id}`)[0].enabled === 0, 'switching it off again');
    if (xmasOpen) ok((await times(xmas)).length === xmasOpen, 'Christmas Day can be booked again');

    // ---- 7. 6-week class week warning
    const co = sql(`SELECT co.id, co.start_date, co.service_id FROM cohorts co WHERE co.status = 'open' AND co.start_date > '${today}' ORDER BY co.start_date LIMIT 1`)[0];
    if (ADMIN && co) {
      const cw = await addViaForm({ scope: 'service', service_id: co.service_id, name: `${TAG} class week`, start_date: addDays(co.start_date, 7) });
      ok(await a.locator('.wpa-notice.is-warning:has-text("6-week classes meet on these days")').count() === 1 && /week 2/.test(await a.locator('.wpa-notice.is-warning').innerText()), 'a class week on the day off gives a warning (week 2)');
      await remove(cw);
    } else skip('class week warning', ADMIN ? 'no open 6-week class' : 'needs the admin');

    // ---- 8. employees manage their own days off
    if (ADMIN) {
      const linked = new Set(sql('SELECT staff_id FROM admin_users WHERE staff_id IS NOT NULL').map((r) => r.staff_id));
      const mine = [teachers[0], ...sql('SELECT id FROM staff WHERE active = 1 ORDER BY id').map((r) => r.id)].find((x) => x != null && !linked.has(x));
      const salt = crypto.randomBytes(16);
      const hash = `pbkdf2$100000$${salt.toString('base64')}$${crypto.pbkdf2Sync(STAFF_PW, salt, 100000, 32, 'sha256').toString('base64')}`;
      const staffUser = sql(`INSERT INTO admin_users (email, name, password_hash, role) VALUES ('${STAFF_EMAIL}', 'Day Off Staff', '${hash}', 'staff') RETURNING id`)[0].id;
      // the owner links the login to its staff profile (asks for the password again if needed)
      await a.goto(B + '/admin/users');
      if (await a.locator('form[action="/admin/confirm-password"]').count()) {
        await a.fill('form[action="/admin/confirm-password"] input[name=password]', PASS);
        await Promise.all([a.waitForNavigation(), a.click('form[action="/admin/confirm-password"] button')]);
      }
      await a.selectOption(`form[action="/admin/users/${staffUser}/staff"] select`, String(mine));
      await Promise.all([a.waitForNavigation(), a.click(`form[action="/admin/users/${staffUser}/staff"] button`)]);
      ok(sql(`SELECT staff_id FROM admin_users WHERE id = ${staffUser}`)[0].staff_id === mine, 'the owner links a staff login to its staff profile');

      s = watch(await (await ctx('10.91.2.' + (Number(T) % 200 + 1))).newPage());
      await s.goto(B + '/admin/login'); await s.fill('input[name=email]', STAFF_EMAIL); await s.fill('input[name=password]', STAFF_PW);
      await Promise.all([s.waitForNavigation(), s.click('form.wpa-login-form button')]);
      await s.goto(B + '/admin/days-off/new');
      ok(await s.locator('input[name=scope][type=radio]').count() === 0 && await s.locator('input[name=scope][type=hidden][value=staff]').count() === 1, 'an employee can only add their own day off (no studio / service choice)');
      await s.fill('input[name=name]', `${TAG} my vacation`); await s.fill('input[name=start_date]', D);
      // even a changed form cannot make a whole-studio day off
      await s.evaluate(() => { const i = document.querySelector('input[name=scope]'); i.value = 'studio'; });
      await Promise.all([s.waitForNavigation(), s.click('form[data-dayoff] button.wpa-btn-primary')]);
      const sm = s.url().match(/\/admin\/days-off\/(\d+)/); const sid = sm ? Number(sm[1]) : 0; if (sid) ids.push(sid);
      const srow = sid ? sql(`SELECT scope, staff_id FROM days_off WHERE id = ${sid}`)[0] : null;
      ok(srow?.scope === 'staff' && srow?.staff_id === mine, 'the employee’s day off is saved as theirs (a changed form cannot close the studio)', JSON.stringify(srow));
      if (mine === teachers[0] && teachers.length === 1) ok((await times(D)).length === 0, 'their only class that day closes on the calendar');
      // others' days off: hidden or read-only; holidays cannot be switched
      const studio2 = dbDayOff({ scope: 'studio', name: `${TAG} studio for staff`, start_date: addDays(D, 1), end_date: addDays(D, 1) });
      const otherStaff = sql(`SELECT id FROM staff WHERE active = 1 AND id <> ${mine} ORDER BY id LIMIT 1`)[0]?.id;
      const theirs = otherStaff ? dbDayOff({ scope: 'staff', staff_id: otherStaff, name: `${TAG} someone else`, start_date: addDays(D, 2), end_date: addDays(D, 2) }) : null;
      await s.goto(B + '/admin/days-off');
      const list = await s.locator('body').innerText();
      ok(list.includes(`${TAG} my vacation`) && (!theirs || !list.includes(`${TAG} someone else`)), 'the employee sees their own days off, not other employees’');
      const post = (url, form) => s.request.post(B + url, { form, headers: { Origin: B }, maxRedirects: 0 });
      ok((await post(`/admin/days-off/${studio2}`, { name: 'x', start_date: D, repeats: 'none' })).status() === 403, 'the employee cannot change the whole-studio day off');
      ok((await post(`/admin/days-off/${studio2}/delete`, {})).status() === 403, 'or delete it');
      if (theirs) {
        const missing = await post('/admin/days-off/999999999', { name: 'x', start_date: D });
        const up = await post(`/admin/days-off/${theirs}`, { name: 'x', start_date: D }), del = await post(`/admin/days-off/${theirs}/delete`, {});
        ok(up.status() === 302 && del.status() === 302 && missing.status() === 302 && (await s.request.get(`${B}/admin/days-off/${theirs}`, { maxRedirects: 0 })).status() === 302
          && sql(`SELECT name FROM days_off WHERE id = ${theirs}`)[0]?.name === `${TAG} someone else`, 'or see / change / delete another employee’s (it answers like a missing one)');
      }
      const weird = await post('/admin/days-off', { name: `${TAG} weird`, start_date: D, repeats: 'toString' });
      ok(weird.status() === 400, 'a made-up “how often” value is refused politely (no server error)', String(weird.status()));
      ok((await post(`/admin/days-off/${holidayBefore.id}/toggle`, {})).status() === 403, 'or switch holidays on');
      // the employee changes and deletes their own
      await s.goto(`${B}/admin/days-off/${sid}`);
      await s.fill('input[name=end_date]', addDays(D, 1));
      await Promise.all([s.waitForNavigation(), s.click('form[data-dayoff] button.wpa-btn-primary')]);
      ok(sql(`SELECT end_date FROM days_off WHERE id = ${sid}`)[0].end_date === addDays(D, 1), 'the employee changes their own day off');
      // the owner switches the permission off
      await a.goto(B + '/admin/settings?tab=days_off');
      await a.uncheck('input[name=staff_can_manage]');
      await Promise.all([a.waitForNavigation(), a.click('button.wpa-btn-primary')]);
      ok(JSON.parse(sql("SELECT value FROM settings WHERE key = 'days_off'")[0].value).staff_can_manage === false, 'the owner switches off “Employees manage their own days off”');
      ok((await post('/admin/days-off', { name: 'x', start_date: D, repeats: 'none' })).status() === 403 && (await post(`/admin/days-off/${sid}/delete`, {})).status() === 403, 'then the employee can no longer add or delete');
      await a.goto(B + '/admin/settings?tab=days_off'); await a.check('input[name=staff_can_manage]');
      await Promise.all([a.waitForNavigation(), a.click('button.wpa-btn-primary')]);
      const del = await post(`/admin/days-off/${sid}/delete`, {});
      ok(del.status() === 302 && sql(`SELECT COUNT(*) n FROM days_off WHERE id = ${sid}`)[0].n === 0, 'switched back on: the employee deletes their own day off');
      ok(sql(`SELECT COUNT(*) n FROM audit_log WHERE entity = 'days_off' AND actor = '${STAFF_EMAIL}'`)[0].n >= 3, 'every change is in the activity log');
      // validation
      await a.goto(B + '/admin/days-off/new');
      await a.fill('input[name=name]', `${TAG} bad`); await a.fill('input[name=start_date]', D); await a.fill('input[name=end_date]', addDays(D, -1));
      await Promise.all([a.waitForNavigation(), a.click('form[data-dayoff] button.wpa-btn-primary')]);
      ok(await a.locator('.wpa-field-error:has-text("on or after the first day")').count() === 1, 'a last day before the first day is refused');
    } else skip('employees manage their own days off', 'needs the admin');

    ok(errs.length === 0, 'no page errors', errs.slice(0, 3).join(' | '));
  } catch (e) {
    ok(false, 'test ran to the end', String(e).slice(0, 300));
  } finally {
    // put everything back
    for (const id of ids) try { sql(`DELETE FROM days_off WHERE id = ${id} AND holiday IS NULL`); } catch {}
    try { sql(`DELETE FROM days_off WHERE name LIKE '${TAG}%' AND holiday IS NULL`); } catch {}
    try {
      const h = holidayBefore;
      sql(`UPDATE days_off SET enabled = ${h.enabled}, repeats = '${h.repeats}', start_date = '${h.start_date}', end_date = '${h.end_date}', start_time = ${h.start_time ? `'${h.start_time}'` : 'NULL'}, end_time = ${h.end_time ? `'${h.end_time}'` : 'NULL'}, scope = '${h.scope}', staff_id = ${h.staff_id ?? 'NULL'}, service_id = ${h.service_id ?? 'NULL'} WHERE id = ${h.id}`);
    } catch {}
    if (settingBefore != null) try { sql(`UPDATE settings SET value = '${settingBefore.replace(/'/g, "''")}' WHERE key = 'days_off'`); } catch {}
    try { sql(`DELETE FROM bookings WHERE public_id = '${TAG}' OR customer_id IN (SELECT id FROM customers WHERE email = '${TAG}@example.com')`); } catch {}
    try { sql(`DELETE FROM orders WHERE customer_id IN (SELECT id FROM customers WHERE email = '${TAG}@example.com')`); } catch {}
    try { sql(`DELETE FROM customers WHERE email = '${TAG}@example.com'`); } catch {}
    if (ADMIN) try { sql(`DELETE FROM admin_sessions WHERE user_id IN (SELECT id FROM admin_users WHERE email = '${STAFF_EMAIL}')`); sql(`DELETE FROM admin_users WHERE email = '${STAFF_EMAIL}'`); } catch {}
    const left = sql(`SELECT COUNT(*) n FROM days_off WHERE name LIKE '${TAG}%'`)[0].n;
    ok(left === 0, 'clean-up: no test days off left', String(left));
    await b.close();
  }
})();
