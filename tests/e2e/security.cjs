// Browser test of the security work from docs/SECURITY-5-SIGNS.md: 2-step login (authenticator codes and backup codes),
// new-device emails, signed-in devices and "sign out", idle sessions, password change, lock-out alerts, the activity log,
// alerts for exports, and the site-health check.
// Needs: `wrangler dev --test-scheduled` (port 8787). Usage: node tests/e2e/security.cjs
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const crypto = require('crypto');
const BASE = process.env.BASE || 'http://localhost:8787';
const sql = (q) => {
  if (process.env.SQL_CMD) return JSON.parse(execFileSync('sh', ['-c', process.env.SQL_CMD], { input: q, stdio: ['pipe', 'pipe', 'inherit'] }).toString() || '[]');
  return JSON.parse(execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--json', '--command', q], { stdio: ['ignore', 'pipe', 'ignore'] }).toString())[0].results;
};
let failures = 0;
const ok = (c, m, extra = '') => { console.log(`${c ? 'PASS' : 'FAIL'} | ${m}${extra ? ' | ' + extra : ''}`); if (!c) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const OWNER = 'owner@example.com', OWNER_PW = 'clay-and-glaze-2027', STAFF = 'staff2@example.com', STAFF_PW = 'staff-password-456';

// RFC 6238 code for a base32 secret, like an authenticator app
const b32 = (s) => { const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = 0, v = 0; const out = []; for (const ch of s.replace(/\s/g, '').toUpperCase()) { v = (v << 5) | A.indexOf(ch); bits += 5; if (bits >= 8) { out.push((v >>> (bits - 8)) & 255); bits -= 8; } } return Buffer.from(out); };
const totp = (secret, step = Math.floor(Date.now() / 30000)) => {
  const msg = Buffer.alloc(8); msg.writeUInt32BE(Math.floor(step / 2 ** 32), 0); msg.writeUInt32BE(step >>> 0, 4);
  const h = crypto.createHmac('sha1', b32(secret)).update(msg).digest(); const o = h[h.length - 1] & 15;
  return String((((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6).padStart(6, '0');
};
// each code works once: always take a step after the last one used (the site accepts one step ahead)
let lastStep = 0;
const nextCode = async (secret) => {
  for (;;) {
    const now = Math.floor(Date.now() / 30000);
    const s = Math.max(now, lastStep + 1);
    if (s <= now + 1) { lastStep = s; return totp(secret, s); }
    await sleep(1000);
  }
};
const alerts = (subjectLike) => sql(`SELECT payload FROM outbox WHERE payload LIKE '%admin.alert%' AND payload LIKE '%${subjectLike.replace(/'/g, "''")}%'`).map((r) => JSON.parse(r.payload));

(async () => {
  // ---- clean start
  sql(`DELETE FROM admin_devices; DELETE FROM login_challenges; DELETE FROM site_health; DELETE FROM site_state; DELETE FROM rate_limits; DELETE FROM login_attempts;
       DELETE FROM outbox WHERE payload LIKE '%admin.alert%'; DELETE FROM admin_sessions; DELETE FROM admin_users WHERE email = '${STAFF}';
       UPDATE admin_users SET totp_sealed = NULL, totp_on_at = NULL, totp_last_step = NULL, backup_codes = NULL WHERE email = '${OWNER}'`);
  const salt = crypto.randomBytes(16);
  const hash = `pbkdf2$100000$${salt.toString('base64')}$${crypto.pbkdf2Sync(STAFF_PW, salt, 100000, 32, 'sha256').toString('base64')}`;
  sql(`INSERT INTO admin_users (email, name, password_hash, role) VALUES ('${STAFF}', 'Staff Two', '${hash}', 'staff')`);

  // owner alerts go to every owner and the studio's own address
  const studioEmail = JSON.parse(sql("SELECT value FROM settings WHERE key = 'studio'")[0].value).email.toLowerCase();
  const OWNERS_N = new Set([...sql("SELECT email FROM admin_users WHERE role = 'owner'").map((r) => r.email.toLowerCase()), studioEmail]).size;
  const b = await chromium.launch();
  const UA_PHONE = 'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
  const UA_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15';
  const newCtx = (ua) => b.newContext({ viewport: { width: 1300, height: 900 }, userAgent: ua });
  const login = async (ctx, email, pw) => {
    const p = await ctx.newPage(); p.on('dialog', (d) => d.accept());
    await p.goto(BASE + '/admin/login'); await p.fill('input[name=email]', email); await p.fill('input[name=password]', pw);
    await Promise.all([p.waitForNavigation(), p.click('form.wpa-login-form button')]);
    return p;
  };
  // risky pages ask for the password again after 15 minutes: type it if asked
  const gotoConfirmed = async (p, url, pw = OWNER_PW) => {
    await p.goto(BASE + url);
    if (await p.locator('form[action="/admin/confirm-password"]').count()) {
      await p.fill('form[action="/admin/confirm-password"] input[name=password]', pw);
      await Promise.all([p.waitForNavigation(), p.click('form[action="/admin/confirm-password"] button')]);
    }
  };
  const expireConfirm = (email) => sql(`UPDATE admin_sessions SET confirmed_until = '${new Date(Date.now() - 60_000).toISOString()}' WHERE user_id = (SELECT id FROM admin_users WHERE email = '${email}')`);
  const submitCode = async (p, code) => { await p.fill('input[name=code]', code); await Promise.all([p.waitForNavigation(), p.click('form.wpa-login-form button')]); };

  // ---- 1. first device: no alert; dashboard nudges to 2-step and shows health
  const ctxA = await newCtx(UA_MAC);
  const a = await login(ctxA, OWNER, OWNER_PW);
  ok(new URL(a.url()).pathname === '/admin', 'owner signs in with the password (2-step not on yet)');
  ok(await a.locator('.wpa-notice:has-text("switch on 2-step login")').count() === 1, 'the dashboard asks the owner to switch on 2-step login');
  ok(await a.locator('.sec-health:has-text("Failed sign-ins")').count() === 1, 'the owner dashboard has the "Website health & security" box');
  ok(alerts('New sign-in').length === 1, 'an existing account signing in on a device not yet remembered gets a new-device email');
  const att = sql(`SELECT device, result, ok FROM login_attempts WHERE email = '${OWNER}' ORDER BY id DESC LIMIT 1`)[0];
  ok(att.device === 'Safari on Mac' && att.result === 'ok' && att.ok === 1, 'the sign-in is recorded with the kind of device and its result', JSON.stringify(att));

  // ---- 2. a second device: new-device email to the owner
  const ctxB = await newCtx(UA_PHONE);
  const pb = await login(ctxB, OWNER, OWNER_PW);
  const nd = alerts('New sign-in').filter((x) => /Chrome on Android/.test(x.text));
  ok(nd.length === 1 && nd[0].to === OWNER && /Chrome on Android/.test(nd[0].text), 'signing in on a new device emails that person, naming the device', JSON.stringify(nd.map((x) => x.to)));
  // the same device again: no new email
  await pb.goto(BASE + '/admin'); await pb.locator('form[action="/admin/logout"] button').click(); await pb.waitForURL('**/admin/login');
  await login(ctxB, OWNER, OWNER_PW);
  ok(alerts('New sign-in').length === 2, 'signing in again on a known device sends no new email');

  // ---- 3. Your account: devices list, sign out the other device
  await a.goto(BASE + '/admin/account');
  ok(await a.locator('td:has-text("Chrome on Android")').count() >= 1 && await a.locator('.wpa-pill:has-text("This device")').count() === 1, 'Your account lists the signed-in devices and marks this one');
  await Promise.all([a.waitForNavigation(), a.locator('tr:has-text("Chrome on Android") button:has-text("Sign out")').first().click()]);
  const pb2 = await ctxB.newPage(); await pb2.goto(BASE + '/admin');
  ok(new URL(pb2.url()).pathname === '/admin/login', 'the device that was signed out has to sign in again');

  // ---- 4. idle sessions end by themselves
  const ctxC = await newCtx(UA_PHONE);
  const pc = await login(ctxC, OWNER, OWNER_PW);
  sql(`UPDATE admin_sessions SET last_seen_at = '${new Date(Date.now() - 4 * 86400_000).toISOString()}' WHERE device = 'Chrome on Android'`);
  await pc.goto(BASE + '/admin');
  ok(new URL(pc.url()).pathname === '/admin/login', 'a session unused for more than 3 days is no longer accepted');

  // ---- 5. switch on 2-step login (needs the password again once 15 minutes have passed since signing in)
  const ctxG = await newCtx(UA_PHONE);
  const g = await login(ctxG, OWNER, OWNER_PW); // another device, signed in with the password only
  expireConfirm(OWNER);
  await a.goto(BASE + '/admin/account');
  await Promise.all([a.waitForNavigation(), a.click('button:has-text("Set up 2-step login")')]);
  ok(await a.locator('form[action="/admin/confirm-password"]').count() === 1 && await a.locator('.sec-qr').count() === 0, 'setting up 2-step login asks for the password again when it was typed long ago');
  await a.fill('form[action="/admin/confirm-password"] input[name=password]', 'not-the-password');
  await Promise.all([a.waitForNavigation(), a.click('form[action="/admin/confirm-password"] button')]);
  ok(await a.locator('.wpa-notice:has-text("not correct")').count() === 1, 'a wrong password there is refused');
  await a.fill('form[action="/admin/confirm-password"] input[name=password]', OWNER_PW);
  await Promise.all([a.waitForNavigation(), a.click('form[action="/admin/confirm-password"] button')]);
  ok(new URL(a.url()).pathname === '/admin/account', 'the right password goes back to the page');
  await Promise.all([a.waitForNavigation(), a.click('button:has-text("Set up 2-step login")')]);
  ok(await a.locator('.sec-qr svg').count() === 1, 'set-up shows a QR code for the authenticator app');
  const secret = (await a.locator('.sec-key').innerText()).replace(/\s/g, '');
  ok(/^[A-Z2-7]{32}$/.test(secret), 'and the key to type in by hand');
  const stored = sql(`SELECT totp_sealed, totp_on_at FROM admin_users WHERE email = '${OWNER}'`)[0];
  ok(/^v1\./.test(stored.totp_sealed) && !stored.totp_sealed.includes(secret) && stored.totp_on_at === null, 'the secret is stored encrypted and 2-step is not on until a code is confirmed');
  await a.fill('input[name=code]', '000000'); await Promise.all([a.waitForNavigation(), a.click('button:has-text("Turn on 2-step login")')]);
  ok(await a.locator('.wpa-notice:has-text("That code is not right")').count() === 1, 'a wrong code during set-up is refused');
  await a.fill('input[name=code]', await nextCode(secret)); await Promise.all([a.waitForNavigation(), a.click('button:has-text("Turn on 2-step login")')]);
  const codes = await a.locator('.sec-code-list code').allInnerTexts();
  ok(codes.length === 10 && await a.locator('.wpa-pill:has-text("On")').count() >= 1, '2-step login is on and 10 backup codes are shown once', String(codes.length));
  const row = sql(`SELECT totp_on_at, backup_codes FROM admin_users WHERE email = '${OWNER}'`)[0];
  ok(row.totp_on_at && !codes.some((x) => row.backup_codes.includes(x.replace(/-/g, ''))), 'only fingerprints of the backup codes are stored');
  await a.goto(BASE + '/admin/account');
  ok(await a.locator('.sec-code-list').count() === 0, 'the backup codes are not shown again');
  await g.goto(BASE + '/admin');
  ok(new URL(g.url()).pathname === '/admin/login', 'switching 2-step on signs out the other devices that only used the password');

  // ---- 6. signing in now needs the code
  sql('DELETE FROM rate_limits');
  const ctxD = await newCtx(UA_MAC);
  const d = await login(ctxD, OWNER, OWNER_PW);
  ok(new URL(d.url()).pathname === '/admin/login/code', 'after the right password, the code is asked for');
  const noSession = await ctxD.newPage(); await noSession.goto(BASE + '/admin');
  ok(new URL(noSession.url()).pathname === '/admin/login', 'the password alone does not open the admin');
  await submitCode(d, '123456');
  ok(await d.locator('.wpa-login-msg:has-text("not right")').count() === 1, 'a wrong code is refused');
  const used = await nextCode(secret);
  await submitCode(d, used);
  ok(new URL(d.url()).pathname === '/admin', 'the right code signs in');
  // the same code cannot be used twice
  await d.locator('form[action="/admin/logout"] button').click(); await d.waitForURL('**/admin/login');
  const d2 = await login(ctxD, OWNER, OWNER_PW);
  await submitCode(d2, used);
  ok(await d2.locator('.wpa-login-msg:has-text("not right")').count() === 1, 'a code that was already used is refused');
  await submitCode(d2, await nextCode(secret));
  ok(new URL(d2.url()).pathname === '/admin', 'the next code works');

  // ---- 7. backup code: works once, and emails the person
  sql('DELETE FROM rate_limits');
  const ctxE = await newCtx(UA_MAC);
  const e = await login(ctxE, OWNER, OWNER_PW);
  await submitCode(e, codes[0].toUpperCase().replace('-', ' '));
  ok(new URL(e.url()).pathname === '/admin', 'a backup code signs in instead of the app code');
  ok(alerts('backup code was used').length === 1, 'using a backup code emails the person');
  const ctxF = await newCtx(UA_MAC);
  const f = await login(ctxF, OWNER, OWNER_PW);
  await submitCode(f, codes[0]);
  ok(await f.locator('.wpa-login-msg:has-text("not right")').count() === 1, 'the same backup code does not work twice');
  for (let i = 0; i < 5; i++) await submitCode(f, '111111');
  ok(new URL(f.url()).pathname === '/admin/login' && await f.locator('.wpa-login-msg:has-text("Too many wrong codes")').count() === 1, 'after 5 wrong codes the sign-in has to start again');

  // ---- 7b. someone with the password cannot keep guessing codes by starting over: 10 wrong codes an hour pauses the account
  sql('DELETE FROM rate_limits');
  let gp = await login(ctxF, OWNER, OWNER_PW);
  for (let i = 0; i < 5; i++) await submitCode(gp, '222222');
  gp = await login(ctxF, OWNER, OWNER_PW);
  for (let i = 0; i < 5 && new URL(gp.url()).pathname === '/admin/login/code'; i++) await submitCode(gp, '333333');
  ok(await gp.locator('.wpa-login-msg:has-text("paused for an hour")').count() === 1, 'after 10 wrong codes in an hour, the code step for that account is paused');
  ok(alerts('Many wrong 2-step codes on the admin').length === OWNERS_N && alerts('Many wrong 2-step codes on your admin account').length === 1, 'the owners and the person are told');
  gp = await login(ctxF, OWNER, OWNER_PW); await submitCode(gp, await nextCode(secret));
  ok(new URL(gp.url()).pathname === '/admin/login', 'while paused, even the right code does not sign in');

  // ---- 8. staff: cannot see the activity log or other people's settings
  sql('DELETE FROM rate_limits; DELETE FROM login_attempts');
  const ctxS = await newCtx(UA_PHONE);
  const s = await login(ctxS, STAFF, STAFF_PW);
  ok((await s.goto(BASE + '/admin/activity')).status() === 403, 'staff cannot open the activity log');
  const r1 = await s.request.post(BASE + '/admin/users/1/2fa-off', { headers: { Origin: BASE } });
  const r2 = await s.request.post(BASE + '/admin/users/1/signout', { headers: { Origin: BASE } });
  ok(r1.status() === 403 && r2.status() === 403, 'staff cannot switch off 2-step login or sign out other people');
  ok(await s.locator('nav.wpa-side a:has-text("Activity log")').count() === 0, 'staff do not see Activity log in the menu');
  ok((await s.goto(BASE + '/admin/account')).status() === 200, 'staff can open their own account page');
  const cross = await s.request.post(BASE + '/admin/account/sessions/end-others', { headers: { Origin: 'https://evil.example' } });
  ok(cross.status() === 403, 'a form posted from another website is refused');

  // ---- 9. owner: managing users asks for the password again after 15 minutes
  expireConfirm(OWNER);
  const ur = await a.goto(BASE + '/admin/users');
  ok(ur.status() === 403 && await a.locator('form[action="/admin/confirm-password"]').count() === 1, 'the Admin users page asks for the password again');
  const direct = await a.request.post(BASE + '/admin/users/1/2fa-off', { headers: { Origin: BASE } });
  ok(direct.status() === 403, 'and so does switching off someone’s 2-step login, even when posted directly');
  await gotoConfirmed(a, '/admin/users');
  ok(new URL(a.url()).pathname === '/admin/users' && await a.locator('form[action="/admin/confirm-password"]').count() === 0, 'after typing it, the page opens');
  // owner: sign a staff member out everywhere
  ok(await a.locator('tr:has-text("Staff Two") .wpa-pill:has-text("Off")').count() === 1, 'the users page shows who has 2-step login');
  await a.locator('tr:has-text("Staff Two")').hover(); // row actions show on hover, like WordPress
  await Promise.all([a.waitForNavigation(), a.locator('tr:has-text("Staff Two") button:has-text("Sign out everywhere")').click()]);
  await s.goto(BASE + '/admin');
  ok(new URL(s.url()).pathname === '/admin/login', 'the owner can sign a staff member out everywhere');

  // ---- 10. lock-out: many wrong passwords email the owners (once)
  sql('DELETE FROM rate_limits; DELETE FROM login_attempts');
  const ctxL = await newCtx(UA_PHONE);
  let last;
  for (let i = 0; i < 8; i++) last = await login(ctxL, STAFF, 'wrong-password-' + i);
  ok(await last.locator('.wpa-login-msg:has-text("Too many tries")').count() === 1, 'many wrong passwords block that account for 15 minutes');
  const lock = alerts('Many wrong passwords on the admin');
  ok(lock.length >= 1 && lock.every((x) => x.to !== STAFF), 'the owners get one email about it', String(lock.length));
  ok(alerts('Many wrong passwords on your admin account').some((x) => x.to === STAFF), 'and the person whose account it is');
  sql('DELETE FROM rate_limits'); await login(ctxL, STAFF, 'again-wrong-1'); await login(ctxL, STAFF, 'again-wrong-2');
  ok(alerts('Many wrong passwords on the admin').length === lock.length, 'more tries in the same hour send no more emails');
  const unknown = alerts('Many wrong passwords').length;
  sql('DELETE FROM rate_limits'); for (let i = 0; i < 8; i++) await login(ctxL, 'nobody@example.com', 'x' + i);
  ok(alerts('Many wrong passwords').length === unknown, 'guessing at an email that is not an admin sends no email');

  // ---- 11. activity log for the owner
  await a.goto(BASE + '/admin/activity');
  ok(await a.locator('td:has-text("Turned on 2-step login")').count() >= 1, 'the activity log shows that 2-step login was switched on');
  ok(await a.locator('tr.sec-flag:has-text("Signed out everywhere")').count() >= 1, 'sensitive changes are highlighted');
  await a.goto(BASE + '/admin/activity?tab=signins&failed=1');
  ok(await a.locator('td em:has-text("not an admin address")').count() >= 1 && await a.locator('.wpa-pill:has-text("Blocked")').count() >= 1, 'the sign-ins tab lists failed and blocked attempts');
  ok(sql("SELECT COUNT(*) n FROM login_attempts WHERE email LIKE '%nobody%'")[0].n === 0 && sql("SELECT COUNT(*) n FROM login_attempts WHERE email LIKE 'unknown:%'")[0].n >= 8, 'what was typed for an address that is not an admin is not stored (only a fingerprint)');

  // ---- 12. downloads email the owners
  expireConfirm(OWNER);
  const blocked = await a.request.get(BASE + '/admin/export/customers');
  ok(blocked.status() === 403 && !(blocked.headers()['content-disposition'] || '').includes('attachment') && alerts('Customers spreadsheet downloaded').length === 0, 'a download asks for the password again (nothing is sent)');
  await gotoConfirmed(a, '/admin/export');
  const dl = await a.request.get(BASE + '/admin/export/customers');
  ok(dl.status() === 200 && alerts('Customers spreadsheet downloaded').length === OWNERS_N, 'downloading the customer list emails the owners');

  // ---- 13. password change
  sql('DELETE FROM rate_limits');
  const ctxP = await newCtx(UA_PHONE);
  const p = await login(ctxP, OWNER, OWNER_PW); await submitCode(p, await nextCode(secret));
  await a.goto(BASE + '/admin/account');
  await a.fill('#pc', 'not-my-password'); await a.fill('#pn', 'new-password-for-owner'); await a.fill('#pf', 'new-password-for-owner');
  await Promise.all([a.waitForNavigation(), a.click('button:has-text("Change password")')]);
  ok(await a.locator('.wpa-notice:has-text("current password is not correct")').count() === 1, 'a wrong current password changes nothing');
  await a.fill('#pc', OWNER_PW); await a.fill('#pn', 'new-password-for-owner'); await a.fill('#pf', 'new-password-for-owner');
  await Promise.all([a.waitForNavigation(), a.click('button:has-text("Change password")')]);
  ok(await a.locator('.wpa-notice:has-text("Password changed")').count() === 1, 'the password is changed');
  await p.goto(BASE + '/admin');
  ok(new URL(p.url()).pathname === '/admin/login', 'other devices are signed out when the password changes');
  ok(alerts('Your admin password was changed').length === 1, 'and the person gets an email');
  // put the test password back (directly, so other tests keep working)
  const s2 = crypto.randomBytes(16);
  sql(`UPDATE admin_users SET password_hash = 'pbkdf2$100000$${s2.toString('base64')}$${crypto.pbkdf2Sync(OWNER_PW, s2, 100000, 32, 'sha256').toString('base64')}' WHERE email = '${OWNER}'`);

  // ---- 14. a reset link does not skip the code
  await gotoConfirmed(a, '/admin/users');
  await a.locator(`tr:has-text("${OWNER}")`).hover();
  await Promise.all([a.waitForNavigation(), a.locator(`tr:has-text("${OWNER}") button:has-text("Reset password")`).click()]);
  const link = await a.locator('.wpa-copy code').innerText();
  const ctxR = await newCtx(UA_MAC); const rp = await ctxR.newPage();
  await rp.goto(link); await rp.waitForSelector('input[name=password]');
  await rp.fill('input[name=password]', OWNER_PW); await rp.fill('input[name=confirm]', OWNER_PW);
  await Promise.all([rp.waitForNavigation(), rp.click('form button')]);
  ok(new URL(rp.url()).pathname === '/admin/login/code', 'after a reset link, the 2-step code is still needed');
  ok(alerts('set a new admin password').length === OWNERS_N, 'the owners are told a reset link was used');

  // the new password signed out every device, so the owner signs in again on this one (with the code)
  await a.goto(BASE + '/admin');
  ok(new URL(a.url()).pathname === '/admin/login', 'setting a new password through the link signs out every other device');
  await submitCode(rp, await nextCode(secret));
  ok(new URL(rp.url()).pathname === '/admin', 'with the code, the reset link signs in');
  const a2 = rp; a2.on('dialog', (dlg) => dlg.accept());
  // ---- 15. turning 2-step off tells the owners
  await a2.goto(BASE + '/admin/account');
  await a2.click('summary:has-text("Turn off 2-step login")');
  await a2.fill('.sec-off input[name=password]', OWNER_PW);
  await Promise.all([a2.waitForNavigation(), a2.click('.sec-off button')]);
  ok(await a2.locator('.wpa-notice:has-text("2-step login is off")').count() === 1 && alerts('2-step login was switched off').length === OWNERS_N, 'switching 2-step off needs the password and emails the owners');

  // ---- 16. site health: the scheduled job records itself and emails when errors pile up
  const hour = new Date().toISOString().slice(0, 13);
  sql(`INSERT INTO site_health (hour, kind, n, last_path, last_detail, last_at) VALUES ('${hour}', 'error', 12, '/classes', 'D1_ERROR: secret-ish detail', '${new Date().toISOString()}')`);
  await fetch(`${BASE}/__scheduled?cron=*/5+*+*+*+*`); await sleep(2500);
  ok(sql("SELECT value FROM site_state WHERE name = 'cron_last_run'").length === 1, 'the scheduled job records when it last ran');
  ok(alerts('showing errors').length === OWNERS_N, 'many errors in an hour email the owners');
  ok(alerts('showing errors').every((x) => !x.text.includes('secret-ish')), 'the error email does not include the raw error text');
  await fetch(`${BASE}/__scheduled?cron=*/5+*+*+*+*`); await sleep(2000);
  ok(alerts('showing errors').length === OWNERS_N, 'and only once (not every 5 minutes)');
  await a2.goto(BASE + '/admin');
  ok(await a2.locator('.wpa-notice:has-text("needs attention")').count() === 1 && await a2.locator('.sec-health:has-text("Errors in the last 24 hours: 12")').count() === 1, 'the dashboard shows the problem');
  sql(`UPDATE site_state SET updated_at = '${new Date(Date.now() - 3600_000).toISOString()}' WHERE name = 'cron_last_run'`);
  await a2.goto(BASE + '/admin');
  ok(await a2.locator('.wpa-notice:has-text("scheduled job")').count() === 1, 'the dashboard warns when the scheduled job stops running');
  sql("DELETE FROM site_health");
  await fetch(`${BASE}/__scheduled?cron=*/5+*+*+*+*`); await sleep(1500);

  await b.close();
  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
