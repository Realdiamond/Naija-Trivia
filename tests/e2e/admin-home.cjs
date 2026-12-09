// Browser test of the admin layout ("Kiln") and its home page: the dashboard, search, colours (light / dark),
// the "/" key, the menu that closes to a slim icon bar, the guest list (check-in), the takings goal, the phone's bottom bar and menu drawer, no sideways scrolling on phones, staff vs owner, and that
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
  const bk = sql(`INSERT INTO bookings (public_id, customer_id, service_id, date, start_time, end_time, seats, status) VALUES ('kiln-${T}', ${cust}, ${svc}, '${today}', '23:30', '23:45', 2, 'confirmed') RETURNING id`)[0].id;
  const other = sql(`INSERT INTO bookings (public_id, customer_id, service_id, date, start_time, end_time, seats, status) VALUES ('kiln2-${T}', ${cust}, ${svc}, '${today}', '23:50', '23:59', 1, 'confirmed') RETURNING id`)[0].id;
  const early = sql(`INSERT INTO bookings (public_id, customer_id, service_id, date, start_time, end_time, seats, status) VALUES ('kiln3-${T}', ${cust}, ${svc}, '${today}', '00:05', '00:30', 1, 'confirmed') RETURNING id`)[0].id;
  const tomorrow = new Date(Date.parse(today + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10);
  const future = sql(`INSERT INTO bookings (public_id, customer_id, service_id, date, start_time, end_time, seats, status) VALUES ('kiln4-${T}', ${cust}, ${svc}, '${tomorrow}', '10:00', '11:00', 1, 'confirmed') RETURNING id`)[0].id;
  const goalRow = sql("SELECT value FROM settings WHERE key = 'dashboard'")[0];
  sql("DELETE FROM settings WHERE key = 'dashboard'");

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
    ok(await p.locator('.kh-h1 em').count() === 1 && /Fraunces/.test(await p.locator('.kh-h1').evaluate((e) => getComputedStyle(e).fontFamily)), 'the greeting is in the serif font, name in italics');
    ok(await p.locator('.kh-kpi').count() === 4 && await p.locator('.kh-kpi .kh-kpi-ico').count() === 4, 'four key numbers, each with its icon');
    ok(await p.locator('.kh-next').count() === 1 && await p.locator('.kh-next .kh-btn-white').count() === 1, 'the big “up next” card with a check-in button');
    ok(await p.locator('.kh-pays').count() === 1 && await p.locator('.kh-kpi[href="/admin/payments"]').count() === 1 && await p.locator('.wpa-top[href="/admin/payments"]').count() === 1, 'the owner sees the latest payments, the money box and Finance → Payments');
    ok(await p.locator('.kh-goal .kh-bars > span').count() === 6 && await p.locator('.kh-goal a[href="/admin/settings?tab=dashboard"]').innerText().then((t) => /Set a goal/.test(t)), 'no goal yet: takings show the last 6 months and offer “Set a goal”');
    ok(await p.locator('.kh-day').count() === 7 && (await p.locator('.kh-day.is-today .kh-day-w').innerText()) === 'Today', 'the next 7 days, starting today');
    const card = p.locator('.kh-cards .kh-sc', { hasText: '11:30 pm' });
    ok(await card.count() === 1 && (await card.innerText()).includes('Kiln <i>Tester</i>') && /2 people/.test(await card.innerText()) && /11:30 pm/i.test(await card.locator('.kh-sc-time').innerText()), 'today’s sessions show a card for the booking made for today', (await p.locator('.kh-today').innerText()).slice(0, 200));
    ok(await p.locator('.kh-cards .kh-sc', { hasText: '11:50' }).count() === 1, 'a booking at another time gets its own card');
    ok(await p.locator('.kh-cards .kh-sc .kh-sc-time').evaluateAll((els) => els.every((e) => /Fraunces/.test(getComputedStyle(e).fontFamily))), 'session times are in the serif font');
    const html = await p.content();
    ok(!html.includes('<i>Tester</i>') && html.includes('&lt;i&gt;Tester&lt;/i&gt;'), 'a name with page code in it is shown as text');
    ok(await p.locator('.sec-health').count() === 1, 'the owner sees website health');
    ok(await p.locator('.wpa-head').count() === 0 && await p.locator('main h1').count() === 1, 'the home page has one heading');
    ok(await p.locator('nav.wpa-side a[href="/admin/calendar"]').count() === 1, 'the menu’s Calendar opens the studio calendar');
    ok(await p.locator('nav.wpa-side .wpa-group-h').count() >= 3, 'the menu is grouped');
    ok(await p.locator('nav.wpa-side li.is-open > a[href="/admin"]').count() === 1, 'Home is marked as the current page');

    // the menu closes to a slim icon bar, and the choice is remembered
    ok(await p.locator('[data-nav-fold]').getAttribute('aria-expanded') === 'true', 'the menu starts open');
    await p.click('[data-nav-fold]'); await p.waitForTimeout(350);
    const sideW = async () => Math.round((await p.locator('nav.wpa-side').boundingBox()).width);
    ok(await p.evaluate(() => document.documentElement.dataset.nav) === 'folded' && await sideW() === 80, '“Close menu” shrinks it to icons', String(await sideW()));
    ok(await p.locator('[data-nav-fold]').getAttribute('aria-expanded') === 'false' && await p.locator('[data-nav-fold]').getAttribute('aria-label') === 'Open the menu', 'the button then says it opens the menu');
    ok(Math.round((await p.locator('.wpa-main').boundingBox()).x) === 80, 'the page widens to use the space');
    await p.reload();
    ok(await p.evaluate(() => document.documentElement.dataset.nav) === 'folded' && await sideW() === 80, 'still closed on the next page');
    await p.hover('nav.wpa-side a[href="/admin/calendar"]'); await p.waitForTimeout(200);
    const tip = p.locator('nav.wpa-side a[href="/admin/calendar"] .wpa-top-label');
    ok(await tip.isVisible() && (await tip.innerText()).trim() === 'Calendar', 'pointing at an icon shows its name');
    await p.click('[data-nav-fold]'); await p.waitForTimeout(350);
    ok(await p.evaluate(() => document.documentElement.dataset.nav) !== 'folded' && await sideW() === 252 && await p.evaluate(() => localStorage.getItem('pbt-admin-nav')) === 'open', '“Open menu” brings the names back');
    await p.mouse.move(700, 500);

    // copy the booking link: the button says Copied and keeps its icon
    await p.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
    await p.click('.kh-quick [data-copy]'); await p.waitForTimeout(150);
    const copied = await p.evaluate(() => navigator.clipboard.readText());
    ok(/\/classes$/.test(copied) && await p.locator('.kh-quick [data-copy] [data-copy-label]').innerText() === 'Copied' && await p.locator('.kh-quick [data-copy] svg').count() === 1, 'Copy booking link copies the Classes link and keeps its icon', copied);
    await p.waitForTimeout(1700);
    ok(await p.locator('.kh-quick [data-copy] [data-copy-label]').innerText() === 'Copy booking link', 'then goes back to its words');

    // guest list from the session card: mark who came
    await card.locator('a').click(); await p.waitForURL(/\/admin\/(bookings|guests)/);
    await p.goto(`${BASE}/admin/guests?date=${today}&time=23:30&service=${svc}`);
    const row = p.locator('.kg-row', { hasText: 'Kiln <i>Tester</i>' });
    ok(await row.count() === 1 && await p.locator('.kg-row').count() === 1, 'the guest list shows only the people at that time');
    ok(!(await p.content()).includes('<i>Tester</i>'), 'names on the guest list are shown as text');
    await Promise.all([p.waitForURL(/done=1/), row.locator('button', { hasText: 'Came' }).click()]);
    ok(sql(`SELECT status FROM bookings WHERE id = ${bk}`)[0].status === 'attended' && await p.locator('.kg-row .kg-btn.is-on', { hasText: 'Came' }).count() === 1, '“Came” marks them as came');
    await Promise.all([p.waitForURL(/done=1/), p.locator('.kg-row button', { hasText: 'Came' }).click()]);
    ok(sql(`SELECT status FROM bookings WHERE id = ${bk}`)[0].status === 'confirmed', 'pressing it again undoes it');
    const audited = sql(`SELECT detail FROM audit_log WHERE entity = 'booking' AND entity_id = '${bk}' ORDER BY id DESC LIMIT 1`)[0];
    ok(audited && /"was":"attended"/.test(audited.detail) && /guest list/.test(audited.detail), 'each change is in the activity log with what it was before', audited && audited.detail);
    const post = (qs, form) => p.request.post(`${BASE}/admin/guests?${qs}`, { form, headers: { Origin: BASE }, maxRedirects: 0 });
    // 11:30 pm has not started yet: “Didn’t come” would free the seat for someone else, so it waits
    const nowHm = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Winnipeg', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
    if (nowHm < '23:29') {
      ok(await p.locator('.kg-row button', { hasText: 'Didn' }).isDisabled(), '“Didn’t come” waits until the session has started');
      const early1 = await post(`date=${today}&time=23:30&service=${svc}`, { id: String(bk), status: 'no_show' });
      ok(/done=0/.test(early1.headers().location || '') && sql(`SELECT status FROM bookings WHERE id = ${bk}`)[0].status === 'confirmed', 'and the server refuses it too', early1.headers().location);
    }
    await p.goto(`${BASE}/admin/guests?date=${today}&time=00:05&service=${svc}`);
    await Promise.all([p.waitForURL(/done=1/), p.locator('.kg-row button', { hasText: 'Didn' }).click()]);
    ok(sql(`SELECT status FROM bookings WHERE id = ${early}`)[0].status === 'no_show', '“Didn’t come” marks a no-show once it has started');
    const fut = await post(`date=${tomorrow}&time=10:00&service=${svc}`, { id: String(future), status: 'attended' });
    ok(sql(`SELECT status FROM bookings WHERE id = ${future}`)[0].status === 'confirmed', 'tomorrow’s guests cannot be checked in today', fut.headers().location);
    await p.goto(`${BASE}/admin/guests?date=${tomorrow}&time=10:00&service=${svc}`);
    ok(await p.locator('.kg-row .kg-btn').count() === 0 && /opens on the day/.test(await p.locator('main').innerText()), 'and the list says check-in opens on the day');
    await post(`date=${today}&time=23:30&service=${svc}`, { id: String(other), status: 'attended' });
    ok(sql(`SELECT status FROM bookings WHERE id = ${other}`)[0].status === 'confirmed', 'a booking from another time cannot be changed through this list');
    await post(`date=${today}&time=23:30&service=${svc}`, { id: String(bk), status: 'cancelled' });
    ok(sql(`SELECT status FROM bookings WHERE id = ${bk}`)[0].status === 'confirmed', 'the list cannot cancel a booking');
    const forged = await p.request.post(`${BASE}/admin/guests?date=${today}&time=23:30&service=${svc}`, { form: { id: String(bk), status: 'attended' }, headers: { Origin: 'https://evil.example' }, maxRedirects: 0 });
    ok(forged.status() === 403 && sql(`SELECT status FROM bookings WHERE id = ${bk}`)[0].status === 'confirmed', 'a form sent from another website is refused', String(forged.status()));
    for (const q of [`date=${today}&time=25:99&service=${svc}`, 'class=abc&date=2026-01-01', "event=1%20OR%201=1", 'date=not-a-date&time=10:00', `date=2026-02-30&time=10:00&service=${svc}`, `date=2026-13-45&time=10:00&service=${svc}`, `class=1&date=2026-99-99`, `date=${today}&time=10:00&service=999999999`]) {
      await p.goto(`${BASE}/admin/guests?${q}`);
      ok(new URL(p.url()).pathname === '/admin', `a bad guest-list link goes back to the dashboard: ${q.slice(0, 24)}`);
    }

    // a monthly goal turns the takings card into a ring
    await p.goto(BASE + '/admin/settings?tab=dashboard');
    await p.fill('input[name=monthly_goal]', '1000000');
    await Promise.all([p.waitForURL(/done=saved/), p.click('main form button[type=submit], main form .wpa-btn-primary')]);
    await p.goto(BASE + '/admin');
    ok(await p.locator('.kh-goal .kh-ring').count() === 1 && /%/.test(await p.locator('.kh-ring text').textContent()) && /To go/.test(await p.locator('.kh-goal-foot').innerText()), 'with a goal the takings card shows a ring, what is left and days left');
    ok(/Change goal/.test(await p.locator('.kh-goal-h a').innerText()), 'and offers to change it');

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

    // the bell: a red number when something needs doing, and the list of what
    const bellN = async () => Number((await p.locator('.wpa-bell-n').innerText().catch(() => '0')).replace('+', ''));
    await p.goto(BASE + '/admin/coupons');
    const n0 = await bellN();
    await p.click('.wpa-bell');
    const items0 = await p.locator('.wpa-alerts-list li').count();
    ok(await p.locator('.wpa-alerts-menu').isVisible() && n0 === items0, 'the bell shows on other pages too, and its number matches the list', `${n0} vs ${items0}`);
    ok(await p.locator('.wpa-alerts-list li strong', { hasText: '2-step login' }).count() === 1, 'it lists 2-step login being off');
    await p.keyboard.press('Escape');
    ok(await p.locator('.wpa-alerts[open]').count() === 0, 'Escape closes the bell list');
    sql(`INSERT INTO messages (form, name, email, body) VALUES ('contact', 'Bell <b>Tester</b>', 'bell-${T}@example.com', 'hello')`);
    await p.reload();
    ok(await bellN() === n0 + 1, 'a new message adds one to the bell', `${await bellN()}`);
    await p.click('.wpa-bell');
    const msgItem = p.locator('.wpa-alerts-list li', { hasText: 'new message' });
    ok(await msgItem.count() === 1 && await msgItem.locator('a[href="/admin/messages"]').count() === 1, 'and the list links to the messages');
    sql(`DELETE FROM messages WHERE email = 'bell-${T}@example.com'`);
    await p.reload();
    ok(await bellN() === n0, 'reading or removing it takes the number back down');
    const bellJson = await p.request.get(BASE + '/admin/export/bookings', { maxRedirects: 0 }).catch(() => null);
    ok(!bellJson || !(await bellJson.text()).includes('wpa-bell'), 'downloads do not get the bell');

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
    for (const path of [`/admin/guests?date=${today}&time=23:30&service=${svc}`, '/admin', '/admin/bookings', '/admin/customers', '/admin/calendar', '/admin/payments', '/admin/settings', '/admin/cohorts/new', `/admin/search?q=kiln`, '/admin/account']) {
      await m.goto(BASE + path);
      // phones widen the page instead of scrolling sideways, so also check the page is still the phone's own width (390)
      const over = await m.evaluate(() => Math.max(document.documentElement.scrollWidth, window.innerWidth) - 390);
      ok(over <= 0, `no sideways scrolling on a phone: ${path}`, String(over));
    }
    const btn = await m.locator('.wpa-tabbar a').first().boundingBox();
    ok(btn.height >= 44, 'bottom bar buttons are big enough to tap', String(btn.height));
    await m.goto(BASE + '/admin');
    ok(!(await m.locator('[data-nav-fold]').isVisible()), 'phones do not get the close-menu button');
    const bb = await m.locator('.wpa-bell').boundingBox();
    ok(bb && bb.height >= 40 && bb.x + bb.width <= 390, 'phone: the bell is in the top bar and big enough to tap', JSON.stringify(bb));
    await m.click('.wpa-bell');
    const mb = await m.locator('.wpa-alerts-menu').boundingBox();
    ok(mb && mb.x >= 0 && mb.x + mb.width <= 390, 'phone: the bell list fits on the screen', JSON.stringify(mb));
    await m.keyboard.press('Escape');
    const widths = await m.evaluate(() => [...document.querySelectorAll('.kh-grid .wpa-box')].map((e) => Math.round(e.getBoundingClientRect().width)));
    ok(widths.length > 3 && widths.every((w) => w === widths[0]), 'phone: every box on the home page is the same full width', widths.join(','));
    // the top bar stays at the very top while scrolling, and nothing shows through it
    const bar = await m.evaluate(async () => { const el = document.querySelector('.wpa-bar'); scrollTo(0, 1500); await new Promise((r) => setTimeout(r, 80)); scrollTo(0, 700); await new Promise((r) => setTimeout(r, 80)); const cs = getComputedStyle(el); return { top: el.getBoundingClientRect().top, pos: cs.position, bg: cs.backgroundColor }; });
    ok(bar.top === 0 && bar.pos === 'sticky' && !/rgba\(.*, 0?\.\d+\)$/.test(bar.bg), 'phone: the top bar stays at the top while scrolling and is solid', JSON.stringify(bar));
    await m.evaluate(() => scrollTo(0, 0));
    ok(await m.locator('.kh-cards').evaluate((e) => getComputedStyle(e).overflowX) === 'auto', 'session cards swipe sideways on a phone');
    // nothing in the takings card sits on top of something else, with a goal (ring) and without one (month bars)
    const clash = () => m.evaluate(() => {
      const card = document.querySelector('.kh-goal').getBoundingClientRect();
      const parts = [...document.querySelectorAll('.kh-goal-main > *, .kh-goal-num > *, .kh-goal-foot > div')].map((e) => [e.className.baseVal ?? e.className, e.getBoundingClientRect()]);
      const bad = [];
      for (const [n, r] of parts) if (r.left < card.left - 0.5 || r.right > card.right + 0.5) bad.push(n + ' leaves the card');
      // each month bar (and its label) or the ring, against the amount block, which is checked at its text's real width
      const chart = [...document.querySelectorAll('.kh-goal .kh-bars > span, .kh-goal .kh-ring')].map((e) => e.getBoundingClientRect());
      const amt = [...document.querySelectorAll('.kh-goal-num > *')].map((e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); });
      for (const a of chart) for (const b of amt) if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) { bad.push('chart and amount overlap'); break; }
      for (const a of chart) if (a.left < card.left - 0.5 || a.right > card.right + 0.5) bad.push('chart leaves the card');
      return bad.join(', ');
    });
    ok(await clash() === '', 'phone takings card with a goal: nothing overlaps', await clash());
    sql(`UPDATE settings SET value = json_set(value, '$.monthly_goal', 0) WHERE key = 'dashboard'`);
    await m.reload();
    ok(await m.locator('.kh-goal .kh-bars').count() === 1 && await clash() === '', 'phone takings card without a goal: the month bars do not overlap the amount', await clash());
    sql(`UPDATE settings SET value = json_set(value, '$.monthly_goal', 1000000) WHERE key = 'dashboard'`);
    await m.goto(`${BASE}/admin/guests?date=${today}&time=23:30&service=${svc}`);
    const gb = await m.locator('.kg-row .kg-btn').first().boundingBox();
    ok(gb && gb.height >= 44, 'guest list buttons are big enough to tap', String(gb && gb.height));

    // ---- staff
    const s = await login(STAFF, 'staff-password-123');
    await s.goto(BASE + '/admin');
    const shtml = await s.content();
    ok(await s.locator('.kh-h1').count() === 1 && await s.locator('.sec-health').count() === 0, 'staff get the home page without website health');
    ok(await s.locator('.kh-goal-h a').count() === 0, 'staff do not get the goal setting link');
    const sg = await s.request.post(`${BASE}/admin/settings?tab=dashboard`, { form: { monthly_goal: '1' }, headers: { Origin: BASE }, maxRedirects: 0 });
    ok(sg.status() === 403 && JSON.parse(sql("SELECT value FROM settings WHERE key = 'dashboard'")[0].value).monthly_goal === 1000000, 'staff cannot change the goal', String(sg.status()));
    // money is for the owner only: no takings card, no money number, no payments box, no Payments page or link
    ok(await s.locator('.kh-goal').count() === 0 && await s.locator('.kh-pays').count() === 0, 'staff do not see the takings card or the latest payments');
    ok(!/taken so far|Taken today|takings/i.test(await s.locator('.kh').innerText()), 'staff see no takings words on the home page');
    ok(await s.locator('.kh-kpi[href="/admin/messages"]').count() === 1 && await s.locator('.kh-kpis .kh-kpi').count() === 4, 'staff get an unread messages box in place of the money box');
    ok(!/\$\s?\d/.test((await s.locator('.kh-top, .kh-kpis').allInnerTexts()).join(' ')), 'no dollar figure in the top of the staff home page');
    ok(await s.locator('a[href="/admin/payments"]').count() === 0, 'staff have no link to Payments anywhere on the page');
    ok(await s.locator('.wpa-top[href="/admin/gift-cards"]').count() === 1, 'the Finance menu opens Gift cards for staff');
    const payId = sql('SELECT id FROM payments ORDER BY id DESC LIMIT 1')[0]?.id;
    const shut = [];
    for (const u of ['/admin/payments', '/admin/payments?page=2', `/admin/payments/${payId}`, `/admin/payments/${payId}/refund`]) { const r = await s.request.get(BASE + u, { maxRedirects: 0 }); if (r.status() !== 403) shut.push(`${u} ${r.status()}`); }
    const rp = await s.request.post(`${BASE}/admin/payments/${payId}/refund`, { form: { amount: '1', reason: 'x' }, headers: { Origin: BASE }, maxRedirects: 0 });
    if (rp.status() !== 403) shut.push('refund post ' + rp.status());
    ok(payId > 0 && shut.length === 0, 'staff are refused the Payments list, each payment and refunds', shut.join(', '));
    const st = await s.goto(`${BASE}/admin/settings?tab=dashboard`);
    ok(st.status() === 200 && await s.locator('[name="monthly_goal"]').count() === 0 && await s.locator('.wpa-tabs a[href*="tab=dashboard"]').count() === 0, 'staff do not see the takings goal in settings');
    const bkPaid = sql('SELECT id FROM bookings WHERE order_id IS NOT NULL ORDER BY id DESC LIMIT 1')[0]?.id;
    await s.goto(`${BASE}/admin/bookings/${bkPaid}`);
    ok(await s.locator('a[href="/admin/payments"]').count() === 0 && /Total CA\$/.test(await s.locator('body').innerText()), 'a booking still shows staff what is owed, without the Payments link');
    await s.goto(BASE + '/admin');
    await s.goto(`${BASE}/admin/guests?date=${today}&time=23:30&service=${svc}`);
    ok(await s.locator('.kg-row').count() === 1, 'staff can open the guest list to check people in');
    ok(await s.locator('.wpa-bell').count() === 1, 'staff get the bell too');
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
    sql(`DELETE FROM bookings WHERE public_id IN ('kiln-${T}', 'kiln2-${T}', 'kiln3-${T}', 'kiln4-${T}')`);
    sql("DELETE FROM settings WHERE key = 'dashboard'");
    if (goalRow) sql(`INSERT INTO settings (key, value) VALUES ('dashboard', '${goalRow.value.replace(/'/g, "''")}')`);
    sql(`DELETE FROM customers WHERE email = '${CUST}'`);
    sql(`DELETE FROM messages WHERE email = 'bell-${T}@example.com'`);
    sql(`DELETE FROM admin_sessions WHERE user_id IN (SELECT id FROM admin_users WHERE email = '${STAFF}')`);
    sql(`DELETE FROM login_attempts WHERE email = '${STAFF}'`);
    sql(`DELETE FROM admin_users WHERE email = '${STAFF}'`);
    await b.close();
  }
  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  process.exit(failures ? 1 : 0);
})();
