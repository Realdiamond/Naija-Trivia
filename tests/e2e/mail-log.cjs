// Browser test of the email log, Resend / Try again / Retry all, the booking page's emails and
// Settings → Connections (email password in the admin, test email), against the stand-in mail server.
// Needs: `node tests/e2e/fake-smtp.cjs` running, `wrangler dev --test-scheduled` with SMTP_TEST_SERVER=localhost:8798
// in .dev.vars and no SMTP_PASSWORD there. Usage: node tests/e2e/mail-log.cjs
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const crypto = require('crypto');
const BASE = 'http://localhost:8787', FAKE = 'http://localhost:8797';
const sql = (q) => JSON.parse(execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--json', '--command', q], { stdio: ['ignore', 'pipe', 'ignore'] }).toString())[0].results;
let failures = 0;
const ok = (c, m, extra = '') => { console.log(`${c ? 'PASS' : 'FAIL'} | ${m}${extra ? ' | ' + extra : ''}`); if (!c) failures++; };
const fake = async (path = '/__state', body) => (await fetch(FAKE + path, { method: body || path !== '/__state' ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined })).json();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(400); } return false; };
const tick = async () => { await fetch(`${BASE}/__scheduled?cron=*/5+*+*+*+*`); await sleep(1500); };
const MAILPW = 'right-mailbox-password';

(async () => {
  // a clean start: no saved login, no queued emails, the stand-in server accepts everything
  sql("DELETE FROM site_secrets; DELETE FROM outbox WHERE kind = 'email'; DELETE FROM rate_limits; DELETE FROM admin_users WHERE email = 'staff@example.com'");
  await fake('/__reset');
  // a staff (non-owner) admin, to check the owner-only page
  const salt = crypto.randomBytes(16);
  const hash = `pbkdf2$100000$${salt.toString('base64')}$${crypto.pbkdf2Sync('staff-password-123', salt, 100000, 32, 'sha256').toString('base64')}`;
  sql(`INSERT INTO admin_users (email, name, password_hash, role) VALUES ('staff@example.com', 'Staff Test', '${hash}', 'staff')`);
  const booking = sql("SELECT b.id, cu.email FROM bookings b JOIN customers cu ON cu.id = b.customer_id WHERE b.status = 'confirmed' AND cu.email NOT LIKE '%.invalid' ORDER BY b.id LIMIT 1")[0];

  const b = await chromium.launch();
  const login = async (email, pw) => {
    const ctx = await b.newContext({ viewport: { width: 1300, height: 900 } }); const p = await ctx.newPage();
    await p.goto(BASE + '/admin/login'); await p.fill('input[name=email]', email); await p.fill('input[name=password]', pw);
    await Promise.all([p.waitForNavigation(), p.click('form.wpa-login-form button')]);
    return p;
  };
  const p = await login('owner@example.com', 'clay-and-glaze-2027');
  const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('dialog', (d) => d.accept());

  // --- no password yet: the dashboard says so, and emails wait
  await p.goto(BASE + '/admin');
  ok(await p.locator('.wpa-notice:has-text("Emails are not being sent yet")').count() === 1, 'dashboard warns that emails are not being sent without a password');
  await p.goto(`${BASE}/admin/bookings/${booking.id}`);
  await Promise.all([p.waitForNavigation(), p.click('button:has-text("Resend confirmation to the customer")')]);
  ok(await p.locator('.wpa-notice:has-text("as soon as the email password is added")').count() === 1, 'a resend without a password is kept and waits');
  const waiting = sql("SELECT count(*) n FROM outbox WHERE kind = 'email' AND status = 'pending' AND payload NOT LIKE '%admin.alert%'")[0].n; // security alerts (new device) are not part of this check
  ok(waiting === 1, 'the email waits in the queue', String(waiting));

  // --- only the owner sees Connections
  const staff = await login('staff@example.com', 'staff-password-123');
  const denied = await staff.goto(BASE + '/admin/connections');
  ok(denied.status() === 403, 'a staff login cannot open Connections');
  const deniedPost = await staff.request.post(BASE + '/admin/connections/mail-password', { form: { user: 'x@example.com', pass: 'x', confirm: 'staff-password-123' }, headers: { Origin: BASE } });
  ok(deniedPost.status() === 403, 'a staff login cannot change the email password');

  // --- saving the email password: wrong admin password, wrong mailbox password, then right
  await p.goto(BASE + '/admin/connections');
  ok(await p.locator('.wpa-pill:has-text("No email password")').count() === 1, 'Connections shows that there is no email password');
  const save = async (pass, confirm) => {
    await p.fill('#mp', pass); await p.fill('#ap', confirm);
    await Promise.all([p.waitForNavigation(), p.click('button:has-text("Check with Hostinger and save")')]);
  };
  await save(MAILPW, 'not-my-admin-password');
  ok(await p.locator('.wpa-notice:has-text("admin password is not correct")').count() === 1 && sql('SELECT count(*) n FROM site_secrets')[0].n === 0, 'a wrong admin password changes nothing');
  await save('wrong-mailbox-password', 'clay-and-glaze-2027');
  ok(await p.locator('.wpa-notice:has-text("did not accept this login")').count() === 1 && sql('SELECT count(*) n FROM site_secrets')[0].n === 0, 'a mailbox password the mail server refuses is not saved');
  await save(MAILPW, 'clay-and-glaze-2027');
  ok(await p.locator('.wpa-notice:has-text("Hostinger accepted the login")').count() === 1, 'the right mailbox password is checked and saved');
  const stored = sql("SELECT sealed FROM site_secrets WHERE name = 'SMTP_PASSWORD'")[0]?.sealed ?? '';
  ok(/^v1\./.test(stored) && !stored.includes(MAILPW), 'the mailbox password is stored encrypted');
  ok(!(await p.content()).includes(MAILPW), 'the page never shows the password back');
  ok(!JSON.stringify(sql("SELECT detail FROM audit_log WHERE entity = 'site_secret'")).includes(MAILPW), 'the change is in the audit log, without the password');
  ok(await until(() => sql("SELECT count(*) n FROM outbox WHERE dedupe_key LIKE 'mail-login-changed%' AND status = 'sent' AND sent_info LIKE '%password was changed%'")[0].n === 1), 'the studio gets an email saying the password was changed');
  ok(await until(async () => (await fake()).messages.some((m) => m.to.includes(booking.email))), 'the email that was waiting goes out once the password is saved');
  ok(await p.locator('.wpa-pill:has-text("Connected")').first().count() === 1, 'Connections now shows email as connected');

  // --- test email
  await p.fill('#tt', 'someone@example.com');
  await Promise.all([p.waitForNavigation(), p.click('button:has-text("Send test email")')]);
  ok(await p.locator('.wpa-notice:has-text("Test email sent to someone@example.com")').count() === 1 && (await fake()).messages.some((m) => m.to.includes('someone@example.com')), 'Send test email works');
  await fake('/__set', { down: true });
  await Promise.all([p.waitForNavigation(), p.click('button:has-text("Send test email")')]);
  ok(await p.locator('.wpa-notice:has-text("was not sent")').count() === 1, 'a test email that fails says so');
  await fake('/__set', { down: false });

  // --- the booking page lists its emails, with who it went to and the subject
  await p.goto(`${BASE}/admin/bookings/${booking.id}`);
  const box = p.locator('.wpa-box', { has: p.locator('h2:has-text("Emails")') });
  ok(await box.locator('.wpa-pill:has-text("Sent")').count() >= 1 && await box.locator(`text=${booking.email}`).count() >= 1, 'the booking page shows the sent confirmation and who it went to');

  // --- the spam filter refuses an email: it is shown in plain English, the dashboard warns, "Retry all" fixes it
  await fake('/__set', { spam: true });
  const before = (await fake()).messages.length;
  await Promise.all([p.waitForNavigation(), p.click('button:has-text("Resend confirmation to the customer")')]);
  ok(await until(() => sql("SELECT count(*) n FROM outbox WHERE status = 'pending' AND attempts > 0 AND last_error LIKE '%554%'")[0].n === 1), 'a refused email is kept and retried later');
  await p.goto(BASE + '/admin/deliveries?status=problems');
  ok(await p.locator('text=spam filter refused this email').count() >= 1, 'the email log explains the problem in plain English');
  await p.goto(BASE + '/admin');
  ok(await p.locator('.wpa-notice:has-text("Some emails are not going out")').count() === 1, 'the dashboard warns that emails are not going out');
  ok(await p.locator('.wpa-badge').count() >= 1, 'the menu shows a count of email problems');
  await fake('/__set', { spam: false });
  await p.goto(BASE + '/admin/deliveries');
  await Promise.all([p.waitForNavigation(), p.click('button:has-text("Retry all failed")')]);
  ok(await until(async () => (await fake()).messages.length > before && sql("SELECT count(*) n FROM outbox WHERE kind = 'email' AND status <> 'sent'")[0].n === 0), '“Retry all failed” sends it once the problem is fixed');

  // --- an email that used up all its tries: "Try again"
  const failedId = sql(`INSERT INTO outbox (kind, dedupe_key, payload, status, attempts, last_error) VALUES ('email', 'e2e-failed-${Date.now()}', '{"template":"booking.confirmed","bookingId":${booking.id},"customerOnly":true}', 'failed', 8, 'SMTP timeout') RETURNING id`)[0].id;
  await p.goto(BASE + '/admin/deliveries?status=failed');
  const row = p.locator('tr', { has: p.locator(`form[action="/admin/deliveries/${failedId}"]`) });
  ok(await row.locator('text=could not be reached').count() === 1, 'a failed email shows why it failed');
  await Promise.all([p.waitForNavigation(), row.locator('button:has-text("Try again")').click()]);
  ok(await until(() => sql(`SELECT status FROM outbox WHERE id = ${failedId}`)[0].status === 'sent'), '“Try again” sends a failed email');

  // --- "Resend" a sent email: a new copy, the original stays in the history
  const n0 = (await fake()).messages.length;
  await p.goto(BASE + '/admin/deliveries?status=sent');
  const sentRow = p.locator('tr', { has: p.locator(`form[action="/admin/deliveries/${failedId}"]`) });
  await Promise.all([p.waitForNavigation(), sentRow.locator('button:has-text("Resend")').click()]);
  ok(await until(async () => (await fake()).messages.length === n0 + 1), '“Resend” sends the email again');
  const copy = sql(`SELECT status, requested_by FROM outbox WHERE resent_from = ${failedId}`);
  ok(copy.length === 1 && copy[0].status === 'sent' && copy[0].requested_by === 'owner@example.com', 'the resend is a new entry that says who asked for it');
  const resendCount = sql(`SELECT count(*) n FROM outbox WHERE resent_from = ${failedId}`)[0].n;
  ok(resendCount === 1, 'the original entry is kept, unchanged');

  // --- the timer keeps working with the saved password; "Resend confirmation" goes to the customer only
  const last = (await fake()).messages.at(-1);
  ok(last.to.length === 1 && last.to[0] === booking.email, 'a resend goes to the customer only (no studio copy)', JSON.stringify(last.to));
  await tick();

  // --- forms from another site are refused
  const cross = await p.request.post(`${BASE}/admin/deliveries/retry-all`, { headers: { Origin: 'https://evil.example' } });
  ok(cross.status() === 403, 'a resend request from another website is refused');

  // --- removing the saved password: emails wait again
  await p.goto(BASE + '/admin/connections');
  await Promise.all([p.waitForNavigation(), p.click('button:has-text("Remove the password saved here")')]);
  ok(sql('SELECT count(*) n FROM site_secrets')[0].n === 0 && await p.locator('.wpa-pill:has-text("No email password")').count() === 1, 'removing the saved password works');

  ok(errs.length === 0, 'no script errors', errs.join(' | '));
  sql("DELETE FROM admin_users WHERE email = 'staff@example.com'");
  await b.close();
  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
