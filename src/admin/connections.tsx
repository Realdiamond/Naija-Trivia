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
import { ICONS, Pill, Shell } from './shell';
import { raw } from 'hono/html';

const svg = (d: string) => raw(`<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`);
const IC = {
  mail: svg('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>'),
  card: svg('<rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="M2.5 10h19M6 15h4"/>'),
  wallet: svg('<rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M10.5 18.5h3"/>'),
  shield: svg('<path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6z"/><path d="m9 12 2 2 4-4"/>'),
  lock: svg('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
};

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
    // one line per service for the overview at the top
    const mailState = login.broken ? 'bad' : login.pass ? 'ok' : 'bad';
    const payState = !squareReady(env) ? 'bad' : !env.SQUARE_WEBHOOK_SIGNATURE_KEY ? 'warn' : 'ok';
    const overview: { id: string; name: string; icon: any; state: 'ok' | 'warn' | 'bad'; text: string }[] = [
      { id: 'cn-email', name: 'Email', icon: IC.mail, state: mailState, text: login.broken ? 'Password needs entering again' : login.pass ? 'Sending' : 'Not set up — emails are waiting' },
      { id: 'cn-square', name: 'Card payments', icon: IC.card, state: payState, text: !squareReady(env) ? 'Keys missing' : `${live ? 'Live' : 'Test mode'}${env.SQUARE_WEBHOOK_SIGNATURE_KEY ? '' : ' · updates not set'}` },
      { id: 'cn-wallets', name: 'Apple Pay & Google Pay', icon: IC.wallet, state: apple ? 'ok' : 'warn', text: apple ? 'Both on' : 'Google Pay on · Apple Pay not yet' },
      { id: 'cn-calendar', name: 'Google Calendar', icon: ICONS.calendar, state: oauthReady(env) ? 'ok' : 'bad', text: oauthReady(env) ? 'Ready' : 'Google keys missing' },
      { id: 'cn-spam', name: 'Spam protection', icon: IC.shield, state: turnstileOn(env) ? 'ok' : 'warn', text: turnstileOn(env) ? 'On' : 'Off' },
    ];
    const Card = ({ id, icon, title, sub, status, children }: { id: string; icon: any; title: string; sub: string; status: any; children: any }) => (
      <section class="cn-card" id={id} aria-labelledby={`${id}-h`}>
        <header class="cn-card-head">
          <span class="cn-card-ico" aria-hidden="true">{icon}</span>
          <div class="cn-card-title"><h2 id={`${id}-h`}>{title}</h2><p>{sub}</p></div>
          <div class="cn-card-status">{status}</div>
        </header>
        <div class="cn-card-body">{children}</div>
      </section>
    );
    const Fact = ({ k, children }: { k: string; children: any }) => <div class="cn-fact"><dt>{k}</dt><dd>{children}</dd></div>;
    return html(c, (
      <Shell title="Connections" user={user} active="connections">
        <p class="wpa-intro">The outside services the website uses, and whether each one is working.</p>
        {notice && <div class={`wpa-notice ${tone}`}><p>{notice.text}</p>{notice.detail && <details><summary>Technical details</summary><p><code>{notice.detail}</code></p></details>}</div>}

        <nav class="cn-overview" aria-label="Status of each service">
          {overview.map((o) => (
            <a class={`cn-tile is-${o.state}`} href={`#${o.id}`}>
              <span class="cn-tile-ico" aria-hidden="true">{o.icon}</span>
              <span class="cn-tile-text"><strong>{o.name}</strong><span class="cn-state"><i aria-hidden="true" />{o.text}</span></span>
            </a>
          ))}
        </nav>

        <Card id="cn-email" icon={IC.mail} title="Email (Hostinger)" sub="Booking confirmations, reminders and notices to the studio."
          status={login.pass ? <Pill tone="green">Connected</Pill> : <Pill tone="red">No email password</Pill>}>
          {login.broken && <div class="wpa-notice is-error"><p>The password saved here can no longer be read (the website’s encryption key changed — for example after moving to another Cloudflare account). Enter it again below.</p></div>}
          <dl class="cn-facts">
            <Fact k="Mailbox"><strong>{mailbox || '—'}</strong></Fact>
            <Fact k="Password">{login.source === 'admin' ? <>Saved here by {login.updatedBy}, {stamp(login.updatedAt, env.TIMEZONE)}</> : login.source === 'cloudflare' ? <>Set in Cloudflare (SMTP_PASSWORD). One saved here is used instead.</> : <>Not added yet</>}</Fact>
            <Fact k="Last email sent">{lastSent?.t ? stamp(lastSent.t, env.TIMEZONE) : '—'}</Fact>
            <Fact k="Waiting to send">{waiting?.n ? <>{waiting.n} email{waiting.n === 1 ? '' : 's'}{login.pass ? '' : ' (they go out once the password is added)'}</> : 'None'}</Fact>
          </dl>
          <div class="cn-actions">
            {login.pass && (
              <form method="post" action={`${PAGE}/test-email`} class="cn-inline">
                <label for="tt">Send a test email to</label>
                <input id="tt" type="email" name="to" value={user.email} required maxlength={200} />
                <button class="wpa-btn-secondary">Send test email</button>
              </form>
            )}
            <a class="wpa-btn-secondary" href="/admin/deliveries">Open the email log</a>
            <a class="wpa-btn-secondary" href="/admin/notifications">Edit the email texts</a>
            {login.source === 'admin' && (
                <form method="post" action={`${PAGE}/mail-password/remove`} data-confirm={env.SMTP_PASSWORD ? 'Remove the password saved here? The website goes back to the one set in Cloudflare.' : 'Remove the password saved here? Emails stop going out until a password is added again.'}>
                  <button class="link-delete">Remove the password saved here</button>
                </form>
              )}
          </div>
          <details class="cn-fold" open={!login.pass || login.broken}>
            <summary>{login.pass ? 'Change the email password' : 'Add the email password'}</summary>
            <div class="cn-fold-body">
              {!canStore ? (
                <div class="wpa-notice is-error"><p>This site can’t store passwords yet (its encryption key, GOOGLE_TOKEN_KEY, is missing in Cloudflare).</p></div>
              ) : (
                <form method="post" action={`${PAGE}/mail-password`} autocomplete="off" class="cn-form">
                  <div class="cn-field"><label for="mu">Mailbox (login)</label><input id="mu" type="email" name="user" value={mailbox} required maxlength={200} autocomplete="off" />
                    <p class="description">The Hostinger email address the website sends from (emails show this as the sender). Customers’ replies still go to {st.studio.email || 'the studio’s address'}.</p></div>
                  <div class="cn-field"><label for="mp">Mailbox password</label><input id="mp" type="password" name="pass" required maxlength={200} autocomplete="new-password" />
                    <p class="description">The password of that mailbox in Hostinger (hPanel → Emails). If you change it in Hostinger, change it here too.</p></div>
                  <div class="cn-field"><label for="ap">Your admin password</label><input id="ap" type="password" name="confirm" required maxlength={200} autocomplete="current-password" />
                    <p class="description">To make sure it’s really you.</p></div>
                  <p><button class="wpa-btn-primary">Check with Hostinger and save</button></p>
                  <p class="description">The password is checked with Hostinger first, then stored encrypted. It is never shown again, and the studio gets an email saying it was changed.</p>
                </form>
              )}
            </div>
          </details>
        </Card>

        <Card id="cn-square" icon={IC.card} title="Card payments (Square)" sub="Takes the card payments for bookings and gift cards."
          status={<>{squareReady(env) ? <Pill tone="green">Keys set</Pill> : <Pill tone="red">Keys missing</Pill>}{live ? <Pill tone="blue">Live — real payments</Pill> : <Pill tone="amber">Test mode (sandbox) — no real money</Pill>}</>}>
          {sq && (sq.ok
            ? <div class="wpa-notice is-success"><p>Square answered: location <strong>{sq.name}</strong> ({sq.status.toLowerCase()}, {sq.currency}).</p></div>
            : <div class="wpa-notice is-error"><p>{sq.message}</p></div>)}
          <dl class="cn-facts">
            <Fact k="Payment updates (webhook)">{env.SQUARE_WEBHOOK_SIGNATURE_KEY ? <Pill tone="green">On</Pill> : <Pill tone="amber">Not set</Pill>}</Fact>
            <Fact k="Application ID"><code>{env.SQUARE_APP_ID || '—'}</code></Fact>
            <Fact k="Location ID"><code>{env.SQUARE_LOCATION_ID || '—'}</code></Fact>
            <Fact k="Webhook address to enter in Square"><code class="cn-copy">{hook}</code></Fact>
          </dl>
          {squareReady(env) && <div class="cn-actions"><form method="post" action={`${PAGE}/check-square`}><button class="wpa-btn-secondary">Check Square</button></form></div>}
          <p class="cn-note">{IC.lock}<span>For safety these keys are kept in Cloudflare (Workers → Settings → Variables and Secrets), not here: even someone who got into the admin could never send customers’ payments to another Square account.</span></p>
        </Card>

        <Card id="cn-wallets" icon={IC.wallet} title="Apple Pay and Google Pay" sub="One-tap payment buttons on the checkout page."
          status={<><Pill tone="green">Google Pay: on (nothing to set up)</Pill>{apple ? <Pill tone="green">Apple Pay file uploaded</Pill> : <Pill tone="amber">Apple Pay: file not uploaded yet</Pill>}</>}>
          <p class="cn-text">Customers see the Apple Pay button only in Safari on an iPhone, iPad or Mac with Apple Pay set up, and only once Square has checked this website’s address.
            Google Pay shows in Chrome for customers who have a card saved with Google. Card payments always work.</p>
          {apple && <p class="description">Uploaded by {apple.by} on {stamp(apple.at, env.TIMEZONE)} · <a href={APPLE_PAY_PATH} target="_blank" rel="noopener">See the file on the website</a></p>}
          <details class="cn-fold" open={!apple}>
            <summary>{apple ? 'Replace the Apple Pay file' : 'How to switch on Apple Pay (4 steps)'}</summary>
            <div class="cn-fold-body">
              <ol class="cn-steps">
                <li>Open <strong>developer.squareup.com</strong> → your application → <strong>Apple Pay</strong> ({live ? 'Production' : 'Sandbox'} mode, the same mode as the website now).</li>
                <li>Click <strong>Add {live ? '' : 'Sandbox '}Domain</strong>, type <code>{host}</code>, and download the verification file.</li>
                <li>Upload that file below and save.</li>
                <li>Back in Square, click <strong>Verify</strong>. Square reads the file from <code>{site.replace(/\/$/, '')}{APPLE_PAY_PATH}</code>.</li>
              </ol>
              <form method="post" action={`${PAGE}/apple-pay`} enctype="multipart/form-data" autocomplete="off" class="cn-form">
                <div class="cn-field"><label for="apf">Verification file</label><input id="apf" type="file" name="file" required />
                  <p class="description">The file named <code>apple-developer-merchantid-domain-association</code>, exactly as Square gave it.</p></div>
                <div class="cn-field"><label for="apc">Your admin password</label><input id="apc" type="password" name="confirm" required maxlength={200} autocomplete="current-password" />
                  <p class="description">To make sure it’s really you.</p></div>
                <p><button class="wpa-btn-primary">{apple ? 'Replace the file' : 'Upload the file'}</button></p>
              </form>
            </div>
          </details>
          {apple && (
            <details class="wpa-remove cn-fold"><summary>Remove the file…</summary>
              <form method="post" action={`${PAGE}/apple-pay/remove`} autocomplete="off" class="cn-fold-body cn-form" data-confirm="Remove the Apple Pay file? Square can no longer check the website, and Apple Pay may stop showing.">
                <div class="cn-field"><label for="apr">Your admin password</label><input id="apr" type="password" name="confirm" required maxlength={200} autocomplete="current-password" /></div>
                <p><button class="link-delete">Remove the file</button></p>
              </form>
            </details>
          )}
        </Card>

        <div class="cn-pair">
          <Card id="cn-calendar" icon={ICONS.calendar} title="Google Calendar" sub="Puts every booking in the studio’s and instructors’ calendars."
            status={oauthReady(env) ? <Pill tone="green">Ready</Pill> : <Pill tone="red">Google keys missing</Pill>}>
            <div class="cn-actions"><a class="wpa-btn-secondary" href="/admin/google-calendar">Manage calendar connections</a></div>
          </Card>
          <Card id="cn-spam" icon={IC.shield} title="Spam protection" sub="Cloudflare Turnstile on the booking and contact forms."
            status={turnstileOn(env) ? <Pill tone="green">On</Pill> : <Pill tone="amber">Off</Pill>}>
            <p class="cn-text">{turnstileOn(env) ? 'Booking and contact forms check that the visitor is a person.' : 'Add TURNSTILE_SITE_KEY and TURNSTILE_SECRET in Cloudflare to switch it on.'}</p>
          </Card>
        </div>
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
