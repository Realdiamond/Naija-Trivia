// Browser test of Settings → Notifications → Email texts: the list (groups, tabs, on/off switches), the editor
// (shortcuts clicked in, Text/HTML, live preview, unknown-shortcut warning, reminder "Send at"), saving (cleaned HTML,
// audit log with the old text), "Send me a test" (with and without email set up), security, and the phone layout.
// Needs the same setup as mail-log.cjs: `node tests/e2e/fake-smtp.cjs` and `wrangler dev --test-scheduled` with
// SMTP_TEST_SERVER=localhost:8798 in .dev.vars and no SMTP_PASSWORD there. Usage: node tests/e2e/notifications.cjs
const { chromium, devices } = require('playwright');
const { BASE, sql } = require('./db.cjs');
const FAKE = 'http://localhost:8797';
let failures = 0;
const ok = (c, m, extra = '') => { console.log(`${c ? 'PASS' : 'FAIL'} | ${m}${extra ? ' | ' + extra : ''}`); if (!c) failures++; };
const fake = async (path = '/__state', body) => (await fetch(FAKE + path, { method: body || path !== '/__state' ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined })).json();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(400); } return false; };
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

(async () => {
  sql("DELETE FROM rate_limits; DELETE FROM site_secrets");
  await fake('/__reset');
  // keep the email texts as they are now, to put them back at the end
  const saved = sql('SELECT id, subject, html, enabled, send_time FROM email_templates');
  const conf = sql("SELECT id FROM email_templates WHERE trigger = 'booking.confirmed' AND audience = 'customer' AND service_ids = '[]'")[0].id;
  const rem = sql("SELECT id FROM email_templates WHERE trigger = 'booking.reminder' AND audience = 'customer'")[0].id;
  const staffConf = sql("SELECT id FROM email_templates WHERE trigger = 'booking.confirmed' AND audience = 'staff'")[0].id;

  const b = await chromium.launch();
  const login = async (opts = { viewport: { width: 1400, height: 950 } }) => {
    const ctx = await b.newContext(opts); const p = await ctx.newPage();
    await p.goto(BASE + '/admin/login'); await p.fill('input[name=email]', 'owner@example.com'); await p.fill('input[name=password]', 'clay-and-glaze-2027');
    await Promise.all([p.waitForNavigation(), p.click('form.wpa-login-form button')]);
    return p;
  };
  const p = await login();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errs.push(m.text()); });
  p.on('dialog', (d) => d.accept());

  try {
    // ------------------------------------------------------------ list
    await p.goto(BASE + '/admin/notifications');
    ok(await p.locator('.nt-group-h h2:has-text("Classes & open studio")').count() === 1 && await p.locator('.nt-group-h h2:has-text("Workshops & events")').count() === 1, 'the list is grouped by what the emails are about');
    ok(await p.locator('.nt-row-title:has-text("Reminder")').count() >= 1 && await p.locator('.nt-row-when:has-text("5:00 pm")').count() >= 1, 'each email says when it is sent');
    const subjects = await p.locator('.nt-row-subject').allInnerTexts();
    ok(subjects.length > 5 && subjects.every((s) => !/%[a-z_]+%/.test(s)) && subjects.some((s) => s.includes('Wheel Throwing')), 'subjects are shown filled with sample details, not raw %shortcuts%');
    ok(await p.locator('.nt-unused summary:has-text("Not used by the new website")').count() === 1, 'emails the new site never sends are set apart');
    ok(await p.locator('.wpa-pill:has-text("Email sending isn’t set up yet")').count() === 1, 'the page says when email sending is not set up');
    await p.click('a:has-text("To the studio")');
    ok(p.url().includes('to=studio') && await p.locator('.nt-row').count() === sql("SELECT count(*) n FROM email_templates WHERE audience = 'staff'")[0].n, 'the "To the studio" tab lists the studio emails');

    // on / off switch
    await p.goto(BASE + '/admin/notifications');
    const row = p.locator(`#nt-${conf}`);
    await Promise.all([p.waitForNavigation(), row.locator('button[role=switch]').click()]);
    ok(sql(`SELECT enabled FROM email_templates WHERE id = ${conf}`)[0].enabled === 0 && await p.locator(`#nt-${conf}.is-off`).count() === 1, 'the switch turns an email off');
    ok(await p.locator(`#nt-${conf} button[role=switch][aria-checked=false]`).count() === 1 && p.url().includes(`#nt-${conf}`), 'the switch says it is off and the page returns to that email');
    await Promise.all([p.waitForNavigation(), p.locator(`#nt-${conf} button[role=switch]`).click()]);
    ok(sql(`SELECT enabled FROM email_templates WHERE id = ${conf}`)[0].enabled === 1, 'and on again');
    ok(sql(`SELECT count(*) n FROM audit_log WHERE entity = 'email_templates' AND entity_id = '${conf}' AND action IN ('switch_on','switch_off')`)[0].n >= 2, 'switching is in the audit log');

    // ------------------------------------------------------------ editor
    await p.goto(`${BASE}/admin/notifications/${conf}`);
    ok(await p.locator('.nt-rich').isVisible() && !(await p.locator('#nt-html').isVisible()), 'the editor opens as text (not HTML)');
    ok(await p.locator('.nt-toolbar button[aria-label=Bold]').isVisible(), 'it has a formatting toolbar');
    const frame = p.frameLocator('.nt-frame');
    await until(async () => (await frame.locator('body').innerText()).includes('Ana Sample'), 5000);
    ok((await frame.locator('body').innerText()).includes('Ana Sample'), 'the preview shows the email with sample details');
    ok((await frame.locator('body').innerText()).includes('View your booking') && (await frame.locator('body').innerText()).includes('Pottery by Tolu'), 'the preview includes the booking link and the studio footer, like the real email');
    ok(await p.locator('.nt-chip[data-ph=customer_first_name]').count() === 1 && await p.locator('.nt-pick-group h3:has-text("Class or session")').count() === 1, 'the shortcuts are listed in groups with plain names');
    ok(await p.locator('.nt-pick-group h3:has-text("Gift card")').count() === 0, 'only the shortcuts that work in this email are offered');

    // click a shortcut into the message where the cursor is
    await p.click('.nt-rich');
    await p.keyboard.press('Control+End');
    await p.keyboard.type(' See you soon, ');
    await p.click('.nt-chip[data-ph=customer_first_name]');
    ok((await p.locator('.nt-rich').innerText()).includes('See you soon, %customer_first_name%'), 'clicking a shortcut adds it where the cursor is in the message');
    await until(async () => (await frame.locator('body').innerText()).includes('See you soon, Ana'), 4000);
    ok((await frame.locator('body').innerText()).includes('See you soon, Ana'), 'the preview updates as you type, with the sample first name');
    ok(await p.locator('.nt-dirty').isVisible(), 'unsaved changes are flagged');

    // shortcut into the subject
    await p.click('#nt-subject');
    await p.keyboard.press('End');
    await p.keyboard.type(' for ');
    await p.click('.nt-chip[data-ph=customer_first_name]');
    ok((await p.inputValue('#nt-subject')).endsWith(' for %customer_first_name%'), 'clicking a shortcut adds it to the subject when the cursor is there');
    await until(async () => (await p.locator('[data-nt-subject]').innerText()).endsWith('for Ana'), 3000);
    ok((await p.locator('[data-nt-subject]').innerText()).endsWith('for Ana'), 'the preview subject updates');

    // search the shortcuts
    await p.fill('.nt-find', 'instructor');
    ok(await p.locator('.nt-chip:visible').count() === 1 && await p.locator('.nt-chip:visible code').innerText() === '%employee_full_name%', 'the shortcut search finds by plain name');
    await p.fill('.nt-find', 'zzzz');
    ok(await p.locator('.nt-none').isVisible(), 'a search with no match says so');
    await p.fill('.nt-find', '');

    // a made-up shortcut is flagged
    await p.click('.nt-rich'); await p.keyboard.press('Control+End'); await p.keyboard.type(' %customer_name%');
    await until(() => p.locator('.nt-warn').isVisible(), 3000);
    ok((await p.locator('.nt-warn').innerText()).includes('%customer_name%'), 'a shortcut this email can’t fill is pointed out');
    for (let i = 0; i < ' %customer_name%'.length; i++) await p.keyboard.press('Backspace');

    // HTML view shows the same text
    await p.click('[data-nt-mode=html]');
    ok(await p.locator('#nt-html').isVisible() && (await p.inputValue('#nt-html')).includes('See you soon, %customer_first_name%'), 'the HTML view shows the same text');
    await p.click('[data-nt-mode=visual]');

    // phone-size preview
    await p.click('[data-nt-size=phone]');
    await sleep(400); // the frame narrows with a short animation
    ok(await p.locator('.nt-frame-wrap.is-phone').count() === 1 && (await p.locator('.nt-frame').boundingBox()).width <= 380, 'the preview can be shown at phone size');

    // save
    await Promise.all([p.waitForNavigation(), p.click('.nt-savebar button.wpa-btn-primary')]);
    const after = sql(`SELECT subject, html FROM email_templates WHERE id = ${conf}`)[0];
    ok(after.html.includes('See you soon, %customer_first_name%') && after.subject.endsWith('for %customer_first_name%'), 'Save stores the new subject and text');
    ok(await p.locator('.wpa-notice:has-text("Saved")').count() === 1, 'it says it was saved');
    const audit = JSON.parse(sql(`SELECT detail FROM audit_log WHERE entity = 'email_templates' AND entity_id = '${conf}' AND action = 'update' ORDER BY id DESC LIMIT 1`)[0].detail);
    const orig = saved.find((r) => r.id === conf);
    ok(audit.before.html === orig.html && audit.before.subject === orig.subject, 'the audit log keeps the old text, so it can be found again');

    // the old preview address goes to the editor
    await p.goto(`${BASE}/admin/notifications/${conf}/preview`);
    ok(p.url().endsWith(`/admin/notifications/${conf}`), 'the old preview page now opens the editor');

    // ------------------------------------------------------------ cleaning and checks on save
    const post = (id, form, path = '') => p.request.post(`${BASE}/admin/notifications/${id}${path}`, { form, headers: { Origin: BASE }, maxRedirects: 0 });
    const evil = '<p onclick="steal()">Hi %customer_first_name%</p><script>alert(1)</script><a href="javascript:alert(1)">x</a><img src="x" onerror="alert(1)"><form action="https://evil.example"><input name="card"></form><iframe src="https://evil.example"></iframe><a href="%booking_link%">ok</a>';
    let r = await post(conf, { subject: 'Hello', html: evil, enabled: '1' });
    const stored = sql(`SELECT html FROM email_templates WHERE id = ${conf}`)[0].html;
    ok(r.status() === 302 && !/script|onclick|onerror|javascript|<form|<input|<iframe/i.test(stored) && stored.includes('Hi %customer_first_name%') && stored.includes('href="%booking_link%"'), 'unsafe HTML (scripts, handlers, forms, frames, javascript: links) is removed on save', stored);
    r = await post(conf, { subject: '   ', html: '<p>x</p>', enabled: '1' });
    ok(r.status() === 400 && sql(`SELECT subject FROM email_templates WHERE id = ${conf}`)[0].subject === 'Hello', 'an empty subject is refused');
    r = await post(conf, { subject: 'Hi', html: '<script>x</script>', enabled: '1' });
    ok(r.status() === 400, 'a message that is empty once cleaned is refused');
    r = await post(conf, { subject: 'Line\r\nBcc: evil@example.com', html: '<p>x</p>', enabled: '1' });
    ok(!/[\r\n]/.test(sql(`SELECT subject FROM email_templates WHERE id = ${conf}`)[0].subject), 'line breaks can’t be put in a subject (no extra email headers)');
    r = await post(conf, { subject: 'x'.repeat(250), html: '<p>x</p>', enabled: '1' });
    ok(r.status() === 400, 'a subject over 200 characters is refused');
    r = await p.request.post(`${BASE}/admin/notifications/${conf}`, { form: { subject: 'Evil', html: '<p>x</p>', enabled: '1' }, headers: { Origin: 'https://evil.example' }, maxRedirects: 0 });
    ok(r.status() === 403 && sql(`SELECT subject FROM email_templates WHERE id = ${conf}`)[0].subject !== 'Evil', 'a save from another website is refused');
    r = await p.request.post(`${BASE}/admin/notifications/${conf}/toggle`, { form: { on: '0' }, headers: { Origin: 'https://evil.example' }, maxRedirects: 0 });
    ok(r.status() === 403 && sql(`SELECT enabled FROM email_templates WHERE id = ${conf}`)[0].enabled === 1, 'switching from another website is refused');
    const anon = await fetch(`${BASE}/admin/notifications/${conf}`, { redirect: 'manual' });
    ok(anon.status === 302 && /\/admin\/login/.test(anon.headers.get('location') ?? ''), 'the editor needs a login');
    const r404 = await p.goto(`${BASE}/admin/notifications/999999`);
    ok(r404.url().endsWith('/admin/notifications'), 'an email that doesn’t exist goes back to the list');

    // ------------------------------------------------------------ reminder "Send at"
    await p.goto(`${BASE}/admin/notifications/${rem}`);
    ok(await p.locator('#nt-time').count() === 1 && await p.inputValue('#nt-time') === '17:00', 'reminders have a "Send at" time (5:00 pm now)');
    await p.selectOption('#nt-time', '18:30');
    await Promise.all([p.waitForNavigation(), p.click('.nt-savebar button.wpa-btn-primary')]);
    const times = sql("SELECT DISTINCT send_time t FROM email_templates WHERE trigger IN ('booking.reminder','event.reminder')");
    ok(times.length === 1 && times[0].t === '18:30', 'the new time is used for every reminder');
    await p.goto(BASE + '/admin/notifications');
    ok(await p.locator('.nt-row-when:has-text("6:30 pm")').count() >= 1, 'the list shows the new reminder time');
    r = await post(rem, { subject: 'Reminder', html: '<p>x</p>', enabled: '1', send_time: '03:00' });
    ok(sql("SELECT DISTINCT send_time t FROM email_templates WHERE trigger IN ('booking.reminder','event.reminder')")[0].t === '18:30', 'a time outside 7 am–9 pm is ignored');
    await p.goto(`${BASE}/admin/notifications/${conf}`);
    ok(await p.locator('#nt-time').count() === 0, 'emails that are not reminders have no "Send at"');

    // ------------------------------------------------------------ send me a test
    // without email set up: explained, nothing queued
    await p.goto(`${BASE}/admin/notifications/${staffConf}`);
    await Promise.all([p.waitForNavigation(), p.click('button:has-text("Send me a test")')]);
    ok(await p.locator('.wpa-notice:has-text("isn’t set up yet")').count() === 1 && sql("SELECT count(*) n FROM outbox WHERE dedupe_key LIKE 'template-test:%'")[0].n === 0, 'without email set up, "Send me a test" explains why nothing was sent');
    // set up email (as in mail-log.cjs), then send a test of unsaved text
    await p.goto(BASE + '/admin/connections');
    await p.fill('#mp', 'right-mailbox-password'); await p.fill('#ap', 'clay-and-glaze-2027');
    await Promise.all([p.waitForNavigation(), p.click('button:has-text("Check with Hostinger and save")')]);
    await fake('/__reset');
    await p.goto(`${BASE}/admin/notifications/${staffConf}`);
    await p.fill('#nt-subject', 'Test of %service_name%');
    await p.click('[data-nt-mode=html]');
    await p.fill('#nt-html', '<p>Unsaved words for %customer_full_name%</p>');
    await Promise.all([p.waitForNavigation(), p.click('button:has-text("Send me a test")')]);
    ok(await p.locator('.wpa-notice:has-text("Test email on its way")').count() === 1, '"Send me a test" says the test is on its way');
    ok(await until(async () => (await fake()).messages.some((m) => m.to.includes('owner@example.com'))), 'the test email reaches the admin who asked for it');
    const sent = sql("SELECT sent_info, requested_by FROM outbox WHERE dedupe_key LIKE 'template-test:%' ORDER BY id DESC LIMIT 1")[0];
    ok(sent && sent.requested_by === 'owner@example.com' && /\[Test\] Test of Wheel Throwing/.test(sent.sent_info ?? ''), 'it is marked [Test] and filled with sample details', sent && sent.sent_info);
    // bodies are base64: decode every base64 block, then find the test among the emails to the admin (a new-device alert may be there too)
    const decode = (m) => [...m.data.matchAll(/base64\r\n\r\n([A-Za-z0-9+/=\r\n]+)/g)].map((x) => Buffer.from(x[1].replace(/\r\n/g, ''), 'base64').toString('utf8')).join('\n');
    await until(async () => (await fake()).messages.some((m) => decode(m).includes('This is a test')));
    const msg = (await fake()).messages.find((m) => decode(m).includes('This is a test'));
    ok(msg && /Unsaved words for Ana Sample/.test(decode(msg)), 'the test uses the text on screen, even before it is saved');
    ok(sql(`SELECT subject FROM email_templates WHERE id = ${staffConf}`)[0].subject === saved.find((x) => x.id === staffConf).subject, 'sending a test does not save the text');
    ok(await p.inputValue('#nt-subject') === 'Test of %service_name%', 'after a test the edits are still on screen');
    ok(!msg || msg.to.length === 1, 'the test goes only to the admin (no copy to anyone else)');
    // limited
    let busy = false;
    for (let i = 0; i < 11 && !busy; i++) { const x = await post(staffConf, { subject: 'x', html: '<p>x</p>' }, '/test'); busy = x.status() === 429; }
    ok(busy, 'test emails are limited (10 in 10 minutes)');

    // ------------------------------------------------------------ phone
    const ph = await login({ ...devices['iPhone 13'] });
    await ph.goto(`${BASE}/admin/notifications/${conf}`);
    const over = await ph.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    ok(over <= 1, 'no sideways scrolling on a phone', String(over));
    ok(await ph.locator('.nt-savebar button.wpa-btn-primary').isVisible(), 'the Save button stays on screen on a phone');
    const order = await ph.evaluate(() => ['.nt-about', '.nt-editor', '.nt-picker', '.nt-preview-card'].map((s) => document.querySelector(s).getBoundingClientRect().top + scrollY));
    ok(order.every((y, i) => i === 0 || y > order[i - 1]), 'on a phone: about, message, shortcuts, then preview', order.map(Math.round).join(','));
    await ph.click('.nt-picker summary');
    await ph.click('.nt-rich'); await ph.keyboard.press('Control+End');
    await ph.click('.nt-chip[data-ph=company_name]');
    ok((await ph.locator('.nt-rich').innerText()).includes('%company_name%'), 'shortcuts can be tapped in on a phone');
    await ph.goto(BASE + '/admin/notifications');
    const over2 = await ph.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    ok(over2 <= 1 && await ph.locator('.nt-row button[role=switch]').first().isVisible(), 'the list works on a phone', String(over2));
    await ph.context().close();

    ok(errs.length === 0, 'no script errors', errs.join(' | '));
  } finally {
    // put everything back as it was
    sql(saved.map((r) => `UPDATE email_templates SET subject = ${q(r.subject)}, html = ${q(r.html)}, enabled = ${r.enabled}, send_time = ${r.send_time == null ? 'NULL' : q(r.send_time)} WHERE id = ${r.id}`).join('; '));
    sql("DELETE FROM site_secrets; DELETE FROM rate_limits; DELETE FROM outbox WHERE dedupe_key LIKE 'template-test:%' OR dedupe_key LIKE 'mail-login-changed%'");
    await b.close();
  }
  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  process.exit(failures ? 1 : 0);
})();
