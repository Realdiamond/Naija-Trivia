// Admin → Settings → Connections (studio owner only): is each outside service working?
// - Email (Hostinger): status, "Send test email", and changing the mailbox password here, like WordPress.
//   Changing it needs the owner's own admin password, is checked against Hostinger before it is saved,
//   is stored encrypted, is never shown again, and the studio gets an email saying it was changed.
// - Square, Google Calendar and the human check: status and a "Check Square" button. Their keys stay in
//   Cloudflare on purpose, so a stolen admin login can never send customers' payments somewhere else.
import type { Hono } from 'hono';
import type { Env } from '../env';
import { verifyPassword, type AdminUser } from '../lib/auth';
import { rateLimited, releaseLimit, turnstileOn } from '../lib/security';
import { buildMime, isEmail } from '../notify/mime';
import { smtpCheck, smtpSend } from '../notify/smtp';
import { canStoreSecrets, clearMailLogin, explainError, mailLogin, saveMailLogin, smtpServer } from '../notify/mailbox';
import { sendSoon } from './mail';
import { oauthReady } from '../notify/gconnect';
import { squareCheck, squareReady } from '../booking/square';
import { APPLE_PAY_PATH, applePayFile, checkApplePayFile, clearApplePayFile, saveApplePayFile } from '../booking/applepay';
import { audit } from './crud';
import { Box, Pill, Shell } from './shell';

type Ctx = { Bindings: Env; Variables: { admin: AdminUser } };
const html = (c: any, node: any, status = 200) => c.html('<!doctype html>' + node, status);
const PAGE = '/admin/connections';
type Notice = { tone: 'success' | 'error' | 'info'; text: string; detail?: string };

async function settings(env: Env) {
  const { results } = await env.DB.prepare("SELECT key, value FROM settings WHERE key IN ('studio','email')").all<{ key: string; value: string }>();
  const s = Object.fromEntries(results.map((r) => [r.key, JSON.parse(r.value)]));
  return { studio: (s.studio ?? {}) as { name?: string; short_name?: string; email?: string }, email: (s.email ?? {}) as { from_name?: string; from_address?: string; smtp_host?: string; smtp_port?: number } };
}
const stamp = (iso: string | null | undefined, tz: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  return isNaN(+d) ? iso : new Intl.DateTimeFormat('en-CA', { timeZone: tz, month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(d);
};

export function registerConnections(admin: Hono<Ctx>) {
  const ownerOnly = (c: any) => (c.get('admin').role === 'owner' ? null : c.text('Only the studio owner can see or change connections.', 403));

  const render = async (c: any, notice?: Notice, status = 200) => {
    const env = c.env as Env;
    const [login, st, canStore, lastSent, waiting, apple] = await Promise.all([
      mailLogin(env), settings(env), canStoreSecrets(env),
      env.DB.prepare("SELECT MAX(sent_at) t FROM outbox WHERE kind = 'email' AND status = 'sent' AND sent_info IS NOT NULL AND sent_info <> '[]'").first<{ t: string | null }>(),
      env.DB.prepare("SELECT COUNT(*) n FROM outbox WHERE kind = 'email' AND status = 'pending'").first<{ n: number }>(),
      applePayFile(env),
    ]);
    const site = env.PUBLIC_URL || new URL(c.req.url).origin;
    const host = new URL(site).host;
    const sender = st.email.from_address || st.studio.email || '';
    const mailbox = login.user || sender;
    const user = c.get('admin') as AdminUser;
    const live = env.SQUARE_ENV === 'production';
    const hook = `${env.PUBLIC_URL || new URL(c.req.url).origin}/api/square/webhook`;
    const sq = c.get('squareCheck') as Awaited<ReturnType<typeof squareCheck>> | undefined;
    const tone = notice ? ({ success: 'is-success', error: 'is-error', info: 'is-info' } as const)[notice.tone] : '';
    return html(c, (
      <Shell title="Connections" user={user} active="connections">
        <p class="wpa-intro">The outside services the website uses, and whether each one is working.</p>
        {notice && <div class={`wpa-notice ${tone}`}><p>{notice.text}</p>{notice.detail && <details><summary>Technical details</summary><p><code>{notice.detail}</code></p></details>}</div>}

        <Box title="Email (Hostinger)">
          <div class="wpa-conn-row">
            {login.pass ? <Pill tone="green">Connected</Pill> : <Pill tone="red">No email password</Pill>}
            <span>Mailbox: <strong>{mailbox || '—'}</strong></span>
          </div>
          {login.broken && <div class="wpa-notice is-error"><p>The password saved here can no longer be read (the website’s encryption key changed — for example after moving to another Cloudflare account). Enter it again below.</p></div>}
          <p class="description" style="margin-top:0">
            {login.source === 'admin' && <>Password saved here by {login.updatedBy} on {stamp(login.updatedAt, env.TIMEZONE)}. </>}
            {login.source === 'cloudflare' && <>Password set in Cloudflare (SMTP_PASSWORD). A password saved below is used instead. </>}
            {login.source === 'none' && <>Emails wait safely until the password is added{waiting?.n ? ` (${waiting.n} waiting now)` : ''}. </>}
            {lastSent?.t ? <>Last email sent: {stamp(lastSent.t, env.TIMEZONE)} · </> : null}
            <a href="/admin/deliveries">Open the email log</a>
          </p>

          {login.pass && (
            <form method="post" action={`${PAGE}/test-email`} class="wpa-conn-row">
              <label for="tt">Send a test email to</label>
              <input id="tt" type="email" name="to" value={user.email} required maxlength={200} style="min-width:260px" />
              <button class="wpa-btn-secondary">Send test email</button>
            </form>
          )}

          <h3 class="wpa-h3">{login.pass ? 'Change the email password' : 'Add the email password'}</h3>
          {!canStore ? (
            <div class="wpa-notice is-error"><p>This site can’t store passwords yet (its encryption key, GOOGLE_TOKEN_KEY, is missing in Cloudflare).</p></div>
          ) : (
            <form method="post" action={`${PAGE}/mail-password`} autocomplete="off">
              <table class="wpa-form-table"><tbody>
                <tr><th><label for="mu">Mailbox (login)</label></th><td><input id="mu" type="email" name="user" value={mailbox} required maxlength={200} autocomplete="off" />
                  <p class="description">The Hostinger email address the website sends from (emails show this as the sender). Customers’ replies still go to {st.studio.email || 'the studio’s address'}.</p></td></tr>
                <tr><th><label for="mp">Mailbox password</label></th><td><input id="mp" type="password" name="pass" required maxlength={200} autocomplete="new-password" />
                  <p class="description">The password of that mailbox in Hostinger (hPanel → Emails). If you change it in Hostinger, change it here too.</p></td></tr>
                <tr><th><label for="ap">Your admin password</label></th><td><input id="ap" type="password" name="confirm" required maxlength={200} autocomplete="current-password" />
                  <p class="description">To make sure it’s really you.</p></td></tr>
              </tbody></table>
              <p><button class="wpa-btn-primary">Check with Hostinger and save</button></p>
              <p class="description">The password is checked with Hostinger first, then stored encrypted. It is never shown again, and the studio gets an email saying it was changed.</p>
            </form>
          )}
          {login.source === 'admin' && (
            <form method="post" action={`${PAGE}/mail-password/remove`} data-confirm={env.SMTP_PASSWORD ? 'Remove the password saved here? The website goes back to the one set in Cloudflare.' : 'Remove the password saved here? Emails stop going out until a password is added again.'}>
              <p><button class="link-delete">Remove the password saved here</button></p>
            </form>
          )}
        </Box>

        <Box title="Card payments (Square)">
          <div class="wpa-conn-row">
            {squareReady(env) ? <Pill tone="green">Keys set</Pill> : <Pill tone="red">Keys missing</Pill>}
            {live ? <Pill tone="blue">Live — real payments</Pill> : <Pill tone="amber">Test mode (sandbox) — no real money</Pill>}
            {env.SQUARE_WEBHOOK_SIGNATURE_KEY ? <Pill tone="green">Payment updates (webhook) on</Pill> : <Pill tone="amber">Payment updates (webhook) not set</Pill>}
          </div>
          {sq && (sq.ok
            ? <div class="wpa-notice is-success"><p>Square answered: location <strong>{sq.name}</strong> ({sq.status.toLowerCase()}, {sq.currency}).</p></div>
            : <div class="wpa-notice is-error"><p>{sq.message}</p></div>)}
          <p class="description">Application ID: <code>{env.SQUARE_APP_ID || '—'}</code> · Location ID: <code>{env.SQUARE_LOCATION_ID || '—'}</code><br />
            Webhook address to enter in Square: <code>{hook}</code></p>
          <p class="description">For safety these keys are kept in Cloudflare (Workers → Settings → Variables and Secrets), not here: even someone who got into the admin could never send customers’ payments to another Square account.</p>
          {squareReady(env) && <form method="post" action={`${PAGE}/check-square`}><button class="wpa-btn-secondary">Check Square</button></form>}
        </Box>

        <Box title="Apple Pay and Google Pay">
          <div class="wpa-conn-row">
            <Pill tone="green">Google Pay: on (nothing to set up)</Pill>
            {apple ? <Pill tone="green">Apple Pay file uploaded</Pill> : <Pill tone="amber">Apple Pay: file not uploaded yet</Pill>}
          </div>
          <p class="description" style="margin-top:0">Customers see the Apple Pay button only in Safari on an iPhone, iPad or Mac with Apple Pay set up, and only once Square has checked this website’s address.
            Google Pay shows in Chrome for customers who have a card saved with Google. Card payments always work.</p>
          {apple && <p class="description">Uploaded by {apple.by} on {stamp(apple.at, env.TIMEZONE)} · <a href={APPLE_PAY_PATH} target="_blank" rel="noopener">See the file on the website</a></p>}
          <h3 class="wpa-h3">How to switch on Apple Pay</h3>
          <ol class="wpa-steps">
            <li>Open <strong>developer.squareup.com</strong> → your application → <strong>Apple Pay</strong> ({live ? 'Production' : 'Sandbox'} mode, the same mode as the website now).</li>
            <li>Click <strong>Add {live ? '' : 'Sandbox '}Domain</strong>, type <code>{host}</code>, and download the verification file.</li>
            <li>Upload that file below and save.</li>
            <li>Back in Square, click <strong>Verify</strong>. Square reads the file from <code>{site.replace(/\/$/, '')}{APPLE_PAY_PATH}</code>.</li>
          </ol>
          <form method="post" action={`${PAGE}/apple-pay`} enctype="multipart/form-data" autocomplete="off">
            <table class="wpa-form-table"><tbody>
              <tr><th><label for="apf">Verification file</label></th><td><input id="apf" type="file" name="file" required />
                <p class="description">The file named <code>apple-developer-merchantid-domain-association</code>, exactly as Square gave it.</p></td></tr>
              <tr><th><label for="apc">Your admin password</label></th><td><input id="apc" type="password" name="confirm" required maxlength={200} autocomplete="current-password" />
                <p class="description">To make sure it’s really you.</p></td></tr>
            </tbody></table>
            <p><button class="wpa-btn-primary">{apple ? 'Replace the file' : 'Upload the file'}</button></p>
          </form>
          {apple && (
            <details class="wpa-remove"><summary>Remove the file…</summary>
              <form method="post" action={`${PAGE}/apple-pay/remove`} autocomplete="off" data-confirm="Remove the Apple Pay file? Square can no longer check the website, and Apple Pay may stop showing.">
                <p><label for="apr">Your admin password</label><br /><input id="apr" type="password" name="confirm" required maxlength={200} autocomplete="current-password" /></p>
                <p><button class="link-delete">Remove the file</button></p>
              </form>
            </details>
          )}
        </Box>

        <Box title="Google Calendar">
          <div class="wpa-conn-row">{oauthReady(env) ? <Pill tone="green">Ready</Pill> : <Pill tone="red">Google keys missing</Pill>} <a href="/admin/google-calendar">Manage calendar connections</a></div>
        </Box>

        <Box title="Spam protection on forms (Cloudflare Turnstile)">
          <div class="wpa-conn-row">{turnstileOn(env) ? <Pill tone="green">On</Pill> : <Pill tone="amber">Off</Pill>}
            <span class="description">{turnstileOn(env) ? 'Booking and contact forms check that the visitor is a person.' : 'Add TURNSTILE_SITE_KEY and TURNSTILE_SECRET in Cloudflare to switch it on.'}</span></div>
        </Box>
      </Shell>
    ), status);
  };

  admin.get('/connections', async (c) => ownerOnly(c) ?? render(c));

  admin.post('/connections/check-square', async (c) => {
    const no = ownerOnly(c); if (no) return no;
    if (await rateLimited(c.env, `sqcheck:${c.get('admin').id}`, 10, 600)) return render(c, { tone: 'error', text: 'Too many checks in a short time. Wait a few minutes.' }, 429);
    (c as any).set('squareCheck', await squareCheck(c.env));
    return render(c);
  });

  /**
   * Apple Pay file changes need the admin password again. Every try is counted before the password is checked
   * (so many tries sent at once can't get past the limit) and given back when the change goes through.
   * Returns an error page to send, or null when the password was right.
   */
  const ownerPassword = async (c: any, b: Record<string, unknown>) => {
    const env: Env = c.env, me = c.get('admin'), key = `applepay:${me.id}`;
    if (await rateLimited(env, key, 5, 900)) return render(c, { tone: 'error', text: 'Too many tries. Wait 15 minutes and try again.' }, 429);
    const row: { password_hash: string } | null = await env.DB.prepare('SELECT password_hash FROM admin_users WHERE id = ?').bind(me.id).first();
    if (!row || !(await verifyPassword(String(b.confirm ?? ''), row.password_hash))) {
      await audit(c, 'denied', 'settings', 'apple_pay_domain', { reason: 'wrong admin password' });
      return render(c, { tone: 'error', text: 'Your admin password is not correct. Nothing was changed.' }, 403);
    }
    return null;
  };
  const passwordUsed = (c: any) => releaseLimit(c.env, `applepay:${c.get('admin').id}`, 900);

  admin.post('/connections/apple-pay', async (c) => {
    const no = ownerOnly(c); if (no) return no;
    const env = c.env, me = c.get('admin');
    const b = await c.req.parseBody();
    const denied = await ownerPassword(c, b); if (denied) return denied;
    const fail = (text: string, status: number) => render(c, { tone: 'error', text }, status); // a bad file still counts as a try
    const f = b.file;
    if (!(f instanceof File) || !f.size) return fail('Choose the file from Square first.', 400);
    if (f.size > 20000) return fail('This file is too big to be the Apple Pay file. Upload the file named apple-developer-merchantid-domain-association.', 400);
    const checked = checkApplePayFile(await f.text());
    if (!checked.ok) return fail(checked.error, 400);
    await saveApplePayFile(env, checked.file, me.email);
    await passwordUsed(c);
    await audit(c, 'update', 'settings', 'apple_pay_domain', { bytes: checked.file.length });
    return render(c, { tone: 'success', text: 'Saved. Now go back to Square and click Verify.' });
  });

  admin.post('/connections/apple-pay/remove', async (c) => {
    const no = ownerOnly(c); if (no) return no;
    const denied = await ownerPassword(c, await c.req.parseBody()); if (denied) return denied;
    await clearApplePayFile(c.env);
    await passwordUsed(c);
    await audit(c, 'delete', 'settings', 'apple_pay_domain', {});
    return render(c, { tone: 'info', text: 'The Apple Pay file was removed.' });
  });

  admin.post('/connections/test-email', async (c) => {
    const no = ownerOnly(c); if (no) return no;
    const env = c.env, me = c.get('admin');
    const to = String((await c.req.parseBody()).to ?? '').trim();
    if (!isEmail(to)) return render(c, { tone: 'error', text: 'Enter a valid email address.' }, 400);
    if (await rateLimited(env, `testmail:${me.id}`, 5, 600)) return render(c, { tone: 'error', text: 'Too many test emails in a short time. Wait a few minutes.' }, 429);
    const login = await mailLogin(env);
    if (!login.pass) return render(c, { tone: 'error', text: 'Add the email password first.' }, 400);
    const { studio, email } = await settings(env);
    const from = { name: email.from_name || studio.short_name || 'Pottery by Tolu', address: email.from_address || studio.email || '' };
    try {
      const mime = buildMime({ from, to, subject: 'Test email from your website', html: `<p>This is a test email from the Pottery by Tolu website, sent by ${me.name} from Settings → Connections.</p><p>If you can read this, the website’s emails are working.</p>` },
        { messageId: `test.${crypto.randomUUID()}@potterybytolu.com` });
      await smtpSend({ ...smtpServer(env, email), user: login.user || from.address, pass: login.pass, heloName: 'potterybytolu.com' }, from.address, to, mime);
      await audit(c, 'test_email', 'connections', '', { to });
      return render(c, { tone: 'success', text: `Test email sent to ${to}. It should arrive within a minute (check the spam folder too).` });
    } catch (e) {
      const raw = String((e as Error)?.message ?? e).slice(0, 300);
      return render(c, { tone: 'error', text: `The test email was not sent. ${explainError(raw)?.text ?? ''}`, detail: raw }, 502);
    }
  });

  admin.post('/connections/mail-password', async (c) => {
    const no = ownerOnly(c); if (no) return no;
    const env = c.env, me = c.get('admin');
    const b = await c.req.parseBody();
    const user = String(b.user ?? '').trim(), pass = String(b.pass ?? ''), confirm = String(b.confirm ?? '');
    // a few tries per 15 minutes: the form must not become a way to guess the admin or mailbox password
    if (await rateLimited(env, `mailpw:${me.id}`, 5, 900)) return render(c, { tone: 'error', text: 'Too many tries. Wait 15 minutes and try again.' }, 429);
    const row = await env.DB.prepare('SELECT password_hash FROM admin_users WHERE id = ?').bind(me.id).first<{ password_hash: string }>();
    if (!row || !(await verifyPassword(confirm, row.password_hash))) {
      await audit(c, 'denied', 'site_secret', 'SMTP_PASSWORD', { reason: 'wrong admin password' });
      return render(c, { tone: 'error', text: 'Your admin password is not correct. Nothing was changed.' }, 403);
    }
    if (!isEmail(user)) return render(c, { tone: 'error', text: 'Enter the mailbox as a full email address.' }, 400);
    if (!pass || pass.length > 200 || /[\r\n\0]/.test(pass)) return render(c, { tone: 'error', text: 'Enter the mailbox password.' }, 400);
    if (!(await canStoreSecrets(env))) return render(c, { tone: 'error', text: 'This site can’t store passwords yet (GOOGLE_TOKEN_KEY is missing in Cloudflare).' }, 500);
    const { email } = await settings(env);
    try {
      await smtpCheck({ ...smtpServer(env, email), user, pass, heloName: 'potterybytolu.com' });
    } catch (e) {
      const raw = String((e as Error)?.message ?? e).slice(0, 300);
      return render(c, { tone: 'error', text: `Hostinger did not accept this login, so it was not saved. ${explainError(raw)?.text ?? ''}`, detail: raw }, 400);
    }
    await saveMailLogin(env, user, pass, me.email);
    // Hostinger only lets a mailbox send as itself: the website's sender address follows the mailbox
    if (user.toLowerCase() !== (email.from_address ?? '').toLowerCase()) {
      await env.DB.prepare("UPDATE settings SET value = json_set(value, '$.from_address', ?) WHERE key = 'email'").bind(user).run();
    }
    await audit(c, 'update', 'site_secret', 'SMTP_PASSWORD', { mailbox: user }); // never the password itself
    const now = new Date().toISOString();
    await env.DB.batch([
      // the studio hears about it (sent with the new login, so it also proves it works)
      env.DB.prepare("INSERT OR IGNORE INTO outbox (kind, dedupe_key, payload) VALUES ('email', ?, ?)")
        .bind(`mail-login-changed:${crypto.randomUUID()}`, JSON.stringify({ template: 'admin.alert', subject: 'The website’s email password was changed', text: `${me.name} (${me.email}) changed the website’s email login (mailbox ${user}) in Settings → Connections. If this wasn’t you or someone you trust, change your admin password and the mailbox password straight away.` })),
      // emails that were waiting for a working login go out now
      env.DB.prepare("UPDATE outbox SET next_attempt_at = ? WHERE status = 'pending' AND kind = 'email' AND next_attempt_at > ?").bind(now, now),
    ]);
    sendSoon(c, env, { emailOnly: true });
    return render(c, { tone: 'success', text: 'Hostinger accepted the login. It is saved, and waiting emails are going out now.' });
  });

  admin.post('/connections/mail-password/remove', async (c) => {
    const no = ownerOnly(c); if (no) return no;
    await clearMailLogin(c.env);
    await audit(c, 'delete', 'site_secret', 'SMTP_PASSWORD', {});
    return render(c, { tone: 'info', text: c.env.SMTP_PASSWORD ? 'Removed. The website uses the password set in Cloudflare again.' : 'Removed. Emails wait until a password is added again.' });
  });
}
