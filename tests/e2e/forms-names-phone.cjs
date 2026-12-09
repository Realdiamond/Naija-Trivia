// End-to-end: first and last name boxes and the smart phone box on the site's other forms.
//  1. Glaze Lab "Reserve a spot" (on a phone): two name boxes side by side, the phone box with a flag and +1, the
//     number spaced out as it is typed, letters refused, a tap on the "Phone" label does not open the country list,
//     a wrong number pointed out before sending, a missing last name pointed out by the server (what was typed stays),
//     and the sign-up saved as "Glaze Tester" with +12045550111.
//  2. Contact (on a computer): the phone is optional, a United Kingdom number from the country list is saved as
//     +447400123456, and an empty phone is saved as nothing.
//  3. The server's own checks (no JavaScript, or an older page): a single "name" box still works, a number typed
//     without + is tidied, a wrong number and a missing last name are refused, and the spam trap still works.
//  4. The waiting list has the phone box too.
//  5. The admin: "Add booking" has first and last name and the phone box, a wrong number is refused, the booking
//     saves the number as +12045550113; a customer's phone is edited with the phone box and saved as +447400123456;
//     messages show the number tidily.
// Run against the local test server:  node tests/e2e/forms-names-phone.cjs   (Hostinger version: BASE=… SQL_CMD=…)
const { chromium, devices } = require('playwright');
const crypto = require('node:crypto');
const { cleanupSql } = require('./ck-helpers.cjs');
const { sql, BASE: B } = require('./db.cjs');
const SHOTS = process.env.SHOTS || '';
let failures = 0;
const ok = (c, m, n = '') => { console.log(`${c ? 'PASS' : 'FAIL'} | ${m}${n ? ' | ' + n : ''}`); if (!c) { failures++; process.exitCode = 1; } };
const T = String(Date.now() % 1000000);
const mine = `email LIKE 'forms-%${T}@example.com'`;
const PHONE_BAD = 'Please check the phone number. For a number outside Canada and the US, start with + and the country code.';
const msgs = (where) => sql(`SELECT id, form, name, email, phone, body FROM messages WHERE ${where} ORDER BY id`);
const REMOTE = /^https:/.test(B);
// a short-lived owner login for this test, removed at the end (also on the preview site, which has no test owner)
const OWNER = `forms-owner-${T}@example.com`, OWNER_PW = crypto.randomBytes(12).toString('base64url');
// the number checker (formatting, checking) loads a moment after the box; a real network is slower than this computer
const ready = (p) => p.waitForFunction(() => window.intlTelInput && window.intlTelInput.utils, null, { timeout: 15000 }).then(() => p.waitForTimeout(150));
const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/forms-${name}.png`, fullPage: false }); };

(async () => {
  sql('DELETE FROM rate_limits');
  const salt = crypto.randomBytes(16);
  const hash = `pbkdf2$100000$${salt.toString('base64')}$${crypto.pbkdf2Sync(OWNER_PW, salt, 100000, 32, 'sha256').toString('base64')}`;
  sql(`INSERT INTO admin_users (email, name, password_hash, role) VALUES ('${OWNER}', 'Forms Owner', '${hash}', 'owner')`);
  const b = await chromium.launch();
  const errs = [];
  const watch = (p) => { p.on('pageerror', (e) => errs.push(String(e))); p.on('response', (r) => { if (r.status() >= 500) errs.push(r.status() + ' ' + r.url()); }); return p; };
  // a pretend visitor address: Cloudflare reads the first header, the Hostinger version the second (from its proxy)
  const ip = (n) => { if (REMOTE) return {}; const a = `10.81.${n}.${Number(T) % 250}`; return { 'cf-connecting-ip': a, 'x-forwarded-for': a }; }; // Cloudflare refuses these from outside
  // on the preview site every request comes from this computer's one address, so the per-visitor limit is cleared first
  const post = (path, fields, n) => (REMOTE ? sql('DELETE FROM rate_limits') : 0, fetch(B + path, { method: 'POST', redirect: 'manual', headers: { Origin: B, 'Content-Type': 'application/x-www-form-urlencoded', ...ip(n) }, body: new URLSearchParams(fields).toString() }));
  try {
    // ---------------------------------------------------------------- 1. Glaze Lab on a phone
    const g = watch(await (await b.newContext({ ...devices['iPhone 13'], extraHTTPHeaders: ip(1) })).newPage());
    await g.goto(B + '/glaze-lab');
    await g.waitForSelector('#form .iti .iti__selected-country'); await ready(g);
    const [gf, gl] = await g.evaluate(() => ['firstName', 'lastName'].map((n) => { const r = document.querySelector(`#form [name=${n}]`).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width }; }));
    ok(Math.abs(gf.y - gl.y) < 2 && gl.x > gf.x + gf.w - 1 && await g.locator('#form [name=name]').count() === 0, 'Glaze Lab: first and last name side by side on a phone, no single name box');
    ok(await g.getAttribute('#form [name=firstName]', 'autocomplete') === 'given-name' && await g.getAttribute('#form [name=lastName]', 'autocomplete') === 'family-name', 'the name boxes fill from the phone’s saved details');
    ok(await g.locator('#form .iti__selected-country .iti__flag.iti__ca').count() === 1 && (await g.locator('#form .iti__selected-dial-code').innerText()).trim() === '+1', 'Glaze Lab: the phone box shows the Canadian flag and +1');
    await g.click('#form label[for="form-phone"]');
    ok(!(await g.locator('.iti__search-input').isVisible().catch(() => false)), 'a tap on the “Phone” label puts the cursor in the box and does not open the country list');
    await g.locator('#form-phone').pressSequentially('abc2045550111');
    ok(await g.inputValue('#form-phone') === '204-555-0111', 'letters are refused and the number is spaced out as it is typed', await g.inputValue('#form-phone'));
    await shot(g, 'glaze-phone');
    const fitsPhone = (p) => p.evaluate(() => innerWidth <= visualViewport.width + 1 && document.querySelector('form .iti').getBoundingClientRect().right <= visualViewport.width);
    ok(await fitsPhone(g), 'Glaze Lab on a phone: the form and phone box fit the screen');
    // a wrong number is pointed out before sending
    await g.fill('#form [name=firstName]', 'Glaze'); await g.fill('#form [name=email]', `forms-glaze-${T}@example.com`);
    await g.fill('#form-phone', ''); await g.locator('#form-phone').pressSequentially('20455501');
    await g.click('#form button.btn-primary');
    await g.waitForTimeout(400);
    ok(/\/glaze-lab$/.test(new URL(g.url()).pathname) && (await g.locator('#form [data-phone-err]').innerText()).includes('Please check the phone number') && msgs(mine).length === 0, 'a too-short number is pointed out on the page and nothing is sent');
    // the server points out a missing last name, and keeps what was typed
    await g.fill('#form-phone', ''); await g.locator('#form-phone').pressSequentially('2045550111');
    await Promise.all([g.waitForLoadState(), g.click('#form button.btn-primary')]);
    await g.waitForSelector('#form .iti .iti__selected-country'); await ready(g);
    ok(/last name/i.test(await g.locator('#form').innerText()) && await g.inputValue('#form [name=firstName]') === 'Glaze' && await g.inputValue('#form [name=email]') === `forms-glaze-${T}@example.com`, 'a missing last name is pointed out, and the name and email typed stay');
    ok(await g.inputValue('#form-phone') === '204-555-0111' && await g.locator('#form .iti__selected-country .iti__flag.iti__ca').count() === 1, 'the phone typed stays too, with its flag', await g.inputValue('#form-phone'));
    await shot(g, 'glaze-error');
    await g.fill('#form [name=lastName]', 'Tester');
    await Promise.all([g.waitForURL(/sent=1/), g.click('#form button.btn-primary')]);
    const gm = msgs(`email = 'forms-glaze-${T}@example.com'`);
    ok(gm.length === 1 && gm[0].form === 'glaze_lab' && gm[0].name === 'Glaze Tester' && gm[0].phone === '+12045550111', 'the Glaze Lab sign-up is saved as “Glaze Tester” with +12045550111', JSON.stringify(gm));
    ok(/on the list/i.test(await g.locator('#form').innerText()), 'the thank-you message shows');

    // ---------------------------------------------------------------- 2. Contact on a computer
    const ct = watch(await (await b.newContext({ viewport: { width: 1440, height: 900 }, extraHTTPHeaders: ip(2) })).newPage());
    await ct.goto(B + '/contact');
    await ct.waitForSelector('#form .iti .iti__selected-country'); await ready(ct);
    ok(/optional/i.test(await ct.locator('#form label[for="form-phone"]').innerText()), 'Contact: the phone is optional');
    await ct.fill('#form [name=firstName]', 'Una'); await ct.fill('#form [name=lastName]', 'Kingdom');
    await ct.fill('#form [name=email]', `forms-contact-${T}@example.com`); await ct.fill('#form [name=message]', `Hello from the UK ${T}`);
    await ct.click('#form .iti__selected-country');
    await ct.waitForSelector('.iti__search-input', { state: 'visible' });
    await ct.fill('.iti__search-input', 'United Kingdom');
    await ct.locator('.iti__country[data-iso2="gb"]').first().click();
    ok((await ct.locator('#form .iti__selected-dial-code').innerText()).trim() === '+44', 'picking the United Kingdom changes the code to +44');
    await ct.locator('#form-phone').pressSequentially('7400123456');
    await shot(ct, 'contact-uk');
    await Promise.all([ct.waitForURL(/sent=1/), ct.click('#form button.btn-primary')]);
    const cm = msgs(`email = 'forms-contact-${T}@example.com'`);
    ok(cm.length === 1 && cm[0].form === 'contact' && cm[0].name === 'Una Kingdom' && cm[0].phone === '+447400123456', 'the message is saved as “Una Kingdom” with +447400123456', JSON.stringify(cm));
    await ct.goto(B + '/contact');
    await ct.waitForSelector('#form .iti .iti__selected-country'); await ready(ct);
    await ct.fill('#form [name=firstName]', 'Nophone'); await ct.fill('#form [name=lastName]', 'Person');
    await ct.fill('#form [name=email]', `forms-nophone-${T}@example.com`); await ct.fill('#form [name=message]', 'No phone');
    await Promise.all([ct.waitForURL(/sent=1/), ct.click('#form button.btn-primary')]);
    const nm = msgs(`email = 'forms-nophone-${T}@example.com'`);
    ok(nm.length === 1 && nm[0].phone === null, 'a message without a phone is saved without one', JSON.stringify(nm));

    // ---------------------------------------------------------------- 3. the server's own checks
    let r = await post('/glaze-lab', { name: 'Old Form Person', email: `forms-old-${T}@example.com`, phone: '(204) 555-0112' }, 10);
    const om = msgs(`email = 'forms-old-${T}@example.com'`);
    ok(r.status === 303 && om.length === 1 && om[0].name === 'Old Form Person' && om[0].phone === '+12045550112', 'an older page with one name box still works, and “(204) 555-0112” is saved as +12045550112', `${r.status} ${JSON.stringify(om)}`);
    r = await post('/glaze-lab', { firstName: 'Bad', lastName: 'Number', email: `forms-bad-${T}@example.com`, phone: '12345' }, 11);
    let html = await r.text();
    ok(r.status === 400 && html.includes(PHONE_BAD) && msgs(`email = 'forms-bad-${T}@example.com'`).length === 0, 'a wrong number is refused by the server too');
    r = await post('/glaze-lab', { firstName: 'Bad', lastName: '', email: `forms-bad-${T}@example.com`, phone: '+12045550112' }, 12);
    html = await r.text();
    ok(r.status === 400 && /Please enter your last name/.test(html) && /value="\+12045550112"/.test(html), 'a missing last name is refused, and the number comes back to the page');
    r = await post('/glaze-lab', { firstName: 'Glaze', lastName: 'Lab', email: `forms-nophone-glaze-${T}@example.com`, phone: '' }, 13);
    ok(r.status === 400 && /Please enter a phone number/.test(await r.text()), 'the Glaze Lab still needs a phone number');
    r = await post('/contact', { firstName: 'Spam', lastName: 'Bot', email: `forms-spam-${T}@example.com`, message: 'buy', website: 'http://spam.example' }, 14);
    ok(r.status === 303 && msgs(`email = 'forms-spam-${T}@example.com'`).length === 0, 'the spam trap still catches bots');
    r = await fetch(B + '/contact', { method: 'POST', redirect: 'manual', headers: { Origin: 'https://evil.example', 'Content-Type': 'application/x-www-form-urlencoded', ...ip(15) }, body: 'firstName=A&lastName=B&email=a%40b.co&message=x' });
    ok(r.status === 403, 'a form sent from another website is refused');
    r = await post('/contact', { firstName: 'x'.repeat(61), lastName: 'Long', email: `forms-long-${T}@example.com`, message: 'x' }, 16);
    ok(r.status === 400 && /under 60 characters/.test(await r.text()), 'a first name over 60 characters is refused');

    // ---------------------------------------------------------------- 4. the waiting list has the phone box
    const co = sql("SELECT id FROM cohorts WHERE status = 'open' AND start_date >= date('now') ORDER BY start_date LIMIT 1")[0];
    if (co) {
      const wl = watch(await (await b.newContext({ ...devices['iPhone 13'], extraHTTPHeaders: ip(3) })).newPage());
      await wl.goto(`${B}/book/cohort/${co.id}?waitlist=1`);
      await wl.waitForSelector('form.co-form .iti .iti__selected-country'); await ready(wl);
      ok(await wl.locator('form.co-form .iti__selected-country .iti__flag.iti__ca').count() === 1 && (await wl.locator('form.co-form .iti__selected-dial-code').innerText()).trim() === '+1', 'the waiting list has the phone box with the flag and +1');
      await wl.locator('#wl-phone').pressSequentially('2045550114');
      ok(await wl.inputValue('#wl-phone') === '204-555-0114', 'and spaces the number out as it is typed');
      await shot(wl, 'waitlist');
      ok(await fitsPhone(wl), 'the waiting list on a phone fits the screen');
    } else ok(false, 'an open class to try the waiting list on');

    // ---------------------------------------------------------------- 5. the admin
    const a = watch(await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage());
    await a.goto(B + '/admin/login'); await a.fill('input[name=email]', OWNER); await a.fill('input[name=password]', OWNER_PW);
    await Promise.all([a.waitForNavigation(), a.click('form.wpa-login-form button')]);
    await a.goto(B + '/admin/bookings/new');
    await a.waitForSelector('.wpa-phone .iti .iti__selected-country'); await ready(a);
    ok(await a.locator('input[name=firstName]').count() === 1 && await a.locator('input[name=lastName]').count() === 1 && await a.locator('input[name=name]').count() === 0, 'Add booking: first name and last name boxes');
    ok(await a.locator('.wpa-phone .iti__selected-country .iti__flag.iti__ca').count() === 1, 'Add booking: the phone box with the Canadian flag');
    const cohortOpt = await a.locator('select[name=what] option[value^="cohort:"]').first().getAttribute('value').catch(() => null);
    if (cohortOpt && REMOTE) console.log('SKIP | the preview site books nothing from the admin (it would add an event to the studio’s Google Calendar)');
    else if (cohortOpt) {
      await a.selectOption('select[name=what]', cohortOpt);
      await a.fill('input[name=firstName]', 'Admin'); await a.fill('input[name=lastName]', 'Booked'); await a.fill('input[name=email]', `forms-admin-${T}@example.com`);
      // the phone box spots a wrong number before sending; the server refuses one too (checked below)
      await a.locator('#p').pressSequentially('20455501');
      await a.click('form.wpa-edit-main button.wpa-btn-primary');
      await a.waitForTimeout(400);
      ok(/bookings\/new/.test(a.url()) && (await a.locator('[data-phone-err]').innerText()).includes('Please check the phone number'), 'a too-short number is pointed out before sending');
      await a.fill('#p', ''); await a.locator('#p').pressSequentially('2045550113');
      await shot(a, 'admin-booking');
      await Promise.all([a.waitForNavigation(), a.click('form.wpa-edit-main button.wpa-btn-primary')]);
      const ob = sql(`SELECT o.contact_name, o.contact_first, o.contact_phone, c.name, c.phone FROM orders o JOIN customers c ON c.id = o.customer_id WHERE c.email = 'forms-admin-${T}@example.com'`)[0] || {};
      ok(ob.contact_name === 'Admin Booked' && ob.contact_first === 'Admin' && ob.contact_phone === '+12045550113' && ob.phone === '+12045550113', 'the booking is saved as “Admin Booked” with +12045550113', JSON.stringify(ob));
    } else ok(false, 'a class to book from the admin');
    // the server refuses a wrong number from the admin form too
    const bad = await a.evaluate(async (args) => {
      const fd = new URLSearchParams({ what: args.what, firstName: 'Admin', lastName: 'Bad', email: args.email, phone: '12345' });
      const r = await fetch('/admin/bookings/new', { method: 'POST', body: fd });
      return { status: r.status, text: await r.text() };
    }, { what: cohortOpt || 'cohort:1', email: `forms-admin-bad-${T}@example.com` });
    ok(bad.status === 400 && bad.text.includes(PHONE_BAD) && sql(`SELECT id FROM customers WHERE email = 'forms-admin-bad-${T}@example.com'`).length === 0, 'the admin form refuses a wrong number and books nothing');
    // a customer's phone, edited with the phone box
    sql(`INSERT INTO customers (name, email, phone) VALUES ('Edit Phone', 'forms-edit-${T}@example.com', '+12045550115')`);
    const cid = sql(`SELECT id FROM customers WHERE email = 'forms-edit-${T}@example.com'`)[0].id;
    await a.goto(`${B}/admin/customers/${cid}`);
    await a.waitForSelector('.wpa-phone .iti .iti__selected-country'); await ready(a);
    ok(await a.inputValue('#f_phone') === '204-555-0115' && await a.locator('.wpa-phone .iti__selected-country .iti__flag.iti__ca').count() === 1, 'the customer’s saved number shows in the phone box with its flag', await a.inputValue('#f_phone'));
    await a.click('.wpa-phone .iti__selected-country');
    await a.waitForSelector('.iti__search-input', { state: 'visible' });
    await a.fill('.iti__search-input', 'United Kingdom');
    await a.locator('.iti__country[data-iso2="gb"]').first().click();
    await a.fill('#f_phone', ''); await a.locator('#f_phone').pressSequentially('7400123456');
    await shot(a, 'admin-customer');
    await Promise.all([a.waitForNavigation(), a.locator('form.wpa-edit-main button.wpa-btn-primary').first().click()]);
    ok(sql(`SELECT phone FROM customers WHERE id = ${cid}`)[0].phone === '+447400123456', 'the customer’s new number is saved as +447400123456');
    const badEdit = await a.evaluate(async (id) => {
      const page = await (await fetch(`/admin/customers/${id}`)).text();
      const fd = new FormData(new DOMParser().parseFromString(page, 'text/html').querySelector('form.wpa-edit-main'));
      fd.set('phone', '555-0101');
      const r = await fetch(`/admin/customers/${id}`, { method: 'POST', body: new URLSearchParams(fd) });
      return { status: r.status, text: await r.text() };
    }, cid);
    ok(badEdit.status === 400 && badEdit.text.includes(PHONE_BAD) && sql(`SELECT phone FROM customers WHERE id = ${cid}`)[0].phone === '+447400123456', 'a wrong number on a customer is refused and the old one kept', String(badEdit.status));
    // messages show the number tidily
    await a.goto(`${B}/admin/messages/${gm[0] && gm[0].id}`);
    ok((await a.locator('a[href^="tel:"]').first().innerText()) === '+1 (204) 555-0111' && await a.getAttribute('a[href^="tel:"]', 'href') === 'tel:+12045550111', 'the Glaze Lab sign-up shows the number as +1 (204) 555-0111');
    // the admin on a phone
    const ap = watch(await (await b.newContext({ ...devices['iPhone 13'] })).newPage());
    await ap.goto(B + '/admin/login'); await ap.fill('input[name=email]', OWNER); await ap.fill('input[name=password]', OWNER_PW);
    await Promise.all([ap.waitForNavigation(), ap.click('form.wpa-login-form button')]);
    await ap.goto(`${B}/admin/customers/${cid}`);
    await ap.waitForSelector('.wpa-phone .iti .iti__selected-country'); await ready(ap);
    const fit = await ap.evaluate(() => {
      const r = document.querySelector('.wpa-phone .iti').getBoundingClientRect();
      const W = visualViewport.width; // the phone's screen (the page itself grows if something is too wide)
      const wide = [...document.querySelectorAll('main *')].filter((e) => e.getBoundingClientRect().right > W + 1).map((e) => e.tagName + '.' + String(e.className).slice(0, 40));
      return innerWidth <= W + 1 && r.right <= W && r.width > 200 && !wide.length ? '' : `iti ${r.right}/${r.width}, page ${innerWidth}/${W}: ${wide.slice(0, 5).join(', ')}`;
    });
    ok(!fit && await ap.inputValue('#f_phone') === '7400 123456' && await ap.locator('.wpa-phone .iti__selected-country .iti__flag.iti__gb').count() === 1, 'on a phone the admin phone box fits the screen and shows the UK number with its flag', `${fit} ${await ap.inputValue('#f_phone')}`);
    await shot(ap, 'admin-customer-phone');

    ok(errs.length === 0, 'no server errors or page errors', errs.join(' | ').slice(0, 300));
  } catch (e) {
    ok(false, 'the test ran to the end', String(e && e.stack || e).slice(0, 600));
  } finally {
    try {
      const ids = msgs(mine).map((m) => m.id);
      if (ids.length) sql(`DELETE FROM outbox WHERE ${ids.map((id) => `payload LIKE '%"messageId":${id}}%'`).join(' OR ')}`);
      sql(`DELETE FROM messages WHERE ${mine}`);
      for (const q of cleanupSql(mine)) sql(q);
      sql('DELETE FROM rate_limits');
      sql(`DELETE FROM admin_users WHERE email = '${OWNER}'`);
    } catch (e) { ok(false, 'clean up', String(e)); }
    await b.close();
    console.log(failures ? `\n${failures} FAILED` : '\nALL PASS');
  }
})();
