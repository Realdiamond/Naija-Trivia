// Browser test of the admin layout ("Kiln") and its home page: the dashboard, search, colours (light / dark),
// the "/" key, the phone's bottom bar and menu drawer, no sideways scrolling on phones, staff vs owner, and that
// names typed by customers are shown as text, never as page code.
// Needs the site running (wrangler dev, or the Hostinger server). Usage: node tests/e2e/admin-home.cjs
const { chromium, devices } = require('playwright');
const crypto = require('crypto');
const { BASE, sql } = require('./db.cjs');
let failures = 0;
const ok = (c, m, extra = '') => { console.log(`${c ? 'PASS' : 'FAIL'} | ${m}${extra ? ' | ' + extra : ''}`); if (!c) failures++; };
const T = Date.now().toString(36);
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Winnipeg', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

(async () => {
  const STAFF = `kiln-staff-${T}@example.com`, CUST = `kiln-${T}@example.com`;
  const salt = crypto.randomBytes(16);
  const hash = `pbkdf2$100000$${salt.toString('base64')}$${crypto.pbkdf2Sync('staff-password-123', salt, 100000, 32, 'sha256').toString('base64')}`;
  sql(`INSERT INTO admin_users (email, name, password_hash, role) VALUES ('${STAFF}', 'Kiln Staff', '${hash}', 'staff')`);
  sql("DELETE FROM rate_limits WHERE key LIKE 'login%'");
  const cust = sql(`INSERT INTO customers (name, email, phone) VALUES ('Kiln <i>Tester</i>', '${CUST}', '+1 204 555 0199') RETURNING id`)[0].id;
  const svc = sql("SELECT id FROM services WHERE slug = 'paint-your-own-pottery'")[0].id;
  sql(`INSERT INTO bookings (public_id, customer_id, service_id, date, start_time, end_time, seats, status) VALUES ('kiln-${T}', ${cust}, ${svc}, '${today}', '23:30', '23:45', 2, 'confirmed')`);

  const b = await chromium.launch();
  const errs = [];
  const login = async (email, pw, opts = { viewport: { width: 1440, height: 900 } }) => {
    const ctx = await b.newContext(opts); const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(BASE + '/admin/login'); await p.fill('input[name=email]', email); await p.fill('input[name=password]', pw);
    await Promise.all([p.waitForNavigation(), p.click('form.wpa-login-form button')]);
    return p;
  };
  try {
    // ---- logged out
    const anon = await fetch(`${BASE}/admin/search?q=kiln`, { redirect: 'manual' });
    ok(anon.status === 302 && /\/admin\/login/.test(anon.headers.get('location') || ''), 'search needs a login', String(anon.status));
    const lp = await (await b.newContext()).newPage();
    await lp.goto(BASE + '/admin/login');
    ok(await lp.locator('h1.wpa-login-h').innerText() === 'Log in' && await lp.locator('h1').count() === 1, 'the log in page has one clear heading');

    // ---- owner on a computer
    const p = await login('owner@example.com', 'clay-and-glaze-2027');
    await p.goto(BASE + '/admin');
    ok(/^Good (morning|afternoon|evening), /.test(await p.locator('.kh-h1').innerText()), 'the home page greets the owner by name', await p.locator('.kh-h1').innerText());
    ok(await p.locator('.kh-kpi').count() === 4 && await p.locator('.kh-kpi.is-hero .kh-num').count() === 1, 'four key numbers, revenue first and biggest');
    ok(await p.locator('.kh-bars > span').count() === 6, 'revenue shows the last 6 months');
    ok(await p.locator('.kh-day').count() === 7 && (await p.locator('.kh-day.is-today .kh-day-w').innerText()) === 'Today', 'the next 7 days, starting today');
    const todayBox = await p.locator('.kh-today').innerText();
    ok(todayBox.includes('Kiln <i>Tester</i>') && todayBox.includes('2 people'), 'today’s schedule lists the booking made for today', todayBox.slice(0, 160));
    const html = await p.content();
    ok(!html.includes('<i>Tester</i>') && html.includes('&lt;i&gt;Tester&lt;/i&gt;'), 'a name with page code in it is shown as text');
    ok(await p.locator('.sec-health').count() === 1, 'the owner sees website health');
    ok(await p.locator('.wpa-head').count() === 0 && await p.locator('main h1').count() === 1, 'the home page has one heading');
    ok(await p.locator('nav.wpa-side a[href="/admin/calendar"]').count() === 1, 'the menu’s Calendar opens the studio calendar');
    ok(await p.locator('nav.wpa-side .wpa-group-h').count() >= 3, 'the menu is grouped');
    ok(await p.locator('nav.wpa-side li.is-open > a[href="/admin"]').count() === 1, 'Home is marked as the current page');

    // search from the top bar, and the "/" key
    await p.keyboard.press('/');
    ok(await p.evaluate(() => document.activeElement?.matches('.wpa-find input')), 'the “/” key jumps to the search box');
    await p.keyboard.type(CUST.slice(0, 12));
    await Promise.all([p.waitForURL(/\/admin\/search\?q=/), p.keyboard.press('Enter')]);
    ok(await p.locator(`.kh-results a[href="/admin/customers/${cust}"]`).count() === 1, 'search finds the customer by email');
    ok(await p.locator('.kh-results').innerText().then((t) => t.includes('Paint Your Own Pottery')), 'and their booking');
    for (const q of ['%', '_', "'; DROP TABLE customers; --", '<script>alert(1)</script>']) {
      const r = await p.goto(`${BASE}/admin/search?q=${encodeURIComponent(q)}`);
      const body = await p.content();
      ok(r.status() === 200 && !body.includes('<script>alert(1)</script>'), `odd searches are harmless: ${q.slice(0, 20)}`, String(r.status()));
    }
    ok(sql('SELECT COUNT(*) n FROM customers')[0].n > 0, 'the customers are all still there');
    await p.goto(`${BASE}/admin/search?q=k`);
    ok(/at least two letters/.test(await p.locator('main').innerText()), 'one letter: asks for two');
    await p.goto(`${BASE}/admin/search?q=${encodeURIComponent('%%')}`);
    ok(/at least two letters/.test(await p.locator('main').innerText()) && await p.locator('.kh-results a').count() === 0, '“%%” does not list every customer');

    // colours
    await p.goto(BASE + '/admin');
    await p.click('.wpa-me > summary');
    await p.click('[data-theme-set="dark"]');
    ok(await p.evaluate(() => document.documentElement.dataset.theme) === 'dark', 'Dark switches the colours at once');
    await p.reload();
    const bg = await p.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const lum = (bg.match(/\d+/g) || [255, 255, 255]).slice(0, 3).reduce((a, n) => a + Number(n), 0) / 3;
    ok(await p.evaluate(() => document.documentElement.dataset.theme) === 'dark' && lum < 60, 'and is remembered on the next page (dark background)', bg);
    await p.click('.wpa-me > summary');
    ok(await p.locator('[data-theme-set="dark"][aria-pressed="true"]').count() === 1, 'the menu shows which colours are on');
    await p.click('[data-theme-set="light"]');
    await p.mouse.click(700, 600);
    ok(await p.locator('.wpa-me[open]').count() === 0, 'a click outside closes the account menu');
    await p.click('.wpa-new > summary');
    ok(await p.locator('.wpa-new-menu a[href="/admin/bookings/new"]').isVisible(), '+ New offers a new booking');
    await p.keyboard.press('Escape');
    ok(await p.locator('.wpa-new[open]').count() === 0, 'Escape closes it');

    // ---- owner on a phone
    const m = await login('owner@example.com', 'clay-and-glaze-2027', { ...devices['iPhone 13'] });
    await m.goto(BASE + '/admin');
    ok(await m.locator('.wpa-tabbar').isVisible() && await m.locator('.wpa-tabbar a.is-on[href="/admin"]').count() === 1, 'phones get the bottom bar, Home lit');
    const sideX = async () => (await m.locator('nav.wpa-side').boundingBox()).x;
    ok(await sideX() < 0, 'the menu is tucked away');
    await m.click('.wpa-tab-menu'); await m.waitForTimeout(400);
    ok(await sideX() >= 0, 'Menu opens it');
    await m.keyboard.press('Escape'); await m.waitForTimeout(400);
    ok(await sideX() < 0, 'Escape closes it');
    await m.click('.wpa-tabbar a[href="/admin/bookings"]'); await m.waitForURL(/\/admin\/bookings$/);
    ok(await m.locator('.wpa-tabbar a.is-on[href="/admin/bookings"]').count() === 1, 'the Bookings tab opens bookings and lights up');
    for (const path of ['/admin', '/admin/bookings', '/admin/customers', '/admin/calendar', '/admin/payments', '/admin/settings', '/admin/cohorts/new', `/admin/search?q=kiln`, '/admin/account']) {
      await m.goto(BASE + path);
      const over = await m.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      ok(over <= 0, `no sideways scrolling on a phone: ${path}`, String(over));
    }
    const btn = await m.locator('.wpa-tabbar a').first().boundingBox();
    ok(btn.height >= 44, 'bottom bar buttons are big enough to tap', String(btn.height));

    // ---- staff
    const s = await login(STAFF, 'staff-password-123');
    await s.goto(BASE + '/admin');
    const shtml = await s.content();
    ok(await s.locator('.kh-h1').count() === 1 && await s.locator('.sec-health').count() === 0, 'staff get the home page without website health');
    const leaks = ['Printed gift cards', '/admin/connections', '/admin/google-calendar', '/admin/activity'].filter((x) => shtml.includes(x));
    ok(leaks.length === 0, 'staff see no owner-only links', leaks.join(', '));
    const cal = await s.goto(BASE + '/admin/calendar');
    ok(cal.status() === 200, 'staff can open the calendar from the menu');
    const sr = await s.goto(`${BASE}/admin/search?q=${encodeURIComponent(CUST)}`);
    ok(sr.status() === 200 && await s.locator(`.kh-results a[href="/admin/customers/${cust}"]`).count() === 1, 'staff can search');
    await s.locator('form[action="/admin/logout"] button').click(); await s.waitForURL('**/admin/login');
    ok(true, 'log out from the menu works');

    ok(errs.length === 0, 'no page errors', errs.slice(0, 3).join(' / '));
  } catch (e) {
    ok(false, 'test ran to the end', String(e && e.message).slice(0, 300));
  } finally {
    sql(`DELETE FROM bookings WHERE public_id = 'kiln-${T}'`);
    sql(`DELETE FROM customers WHERE email = '${CUST}'`);
    sql(`DELETE FROM admin_sessions WHERE user_id IN (SELECT id FROM admin_users WHERE email = '${STAFF}')`);
    sql(`DELETE FROM login_attempts WHERE email = '${STAFF}'`);
    sql(`DELETE FROM admin_users WHERE email = '${STAFF}'`);
    await b.close();
  }
  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  process.exit(failures ? 1 : 0);
})();
