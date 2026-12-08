// Account security (docs/SECURITY-5-SIGNS.md):
//  - finishing a sign-in: 2-step code, remembered devices, an email when a new device signs in
//  - Settings → Your account: change password, 2-step login, signed-in devices, recent sign-ins
//  - Settings → Activity log (owners): every change made in the admin, and every sign-in attempt
import type { Context, Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { Env } from '../env';
import {
  CONFIRM_MINUTES, DEVICE_COOKIE, SESSION_COOKIE, hashPassword, loginResult, passwordProblem, randomToken, sha256Hex, startSession, verifyPassword, type AdminUser,
} from '../lib/auth';
import { deviceLabel } from '../lib/device';
import { clientIp, overLimit, rateLimited } from '../lib/security';
import { newBackupCodes, newTotpSecret, normalizeBackupCode, otpauthUrl, verifyTotp } from '../lib/totp';
import { onceEvery, securityAlert } from '../lib/watch';
import { qrSvg } from '../booking/printed';
import { canStoreSecrets } from '../notify/mailbox';
import { seal, unseal } from '../notify/gconnect';
import { audit } from './crud';
import { Box, LoginShell, Pill, Shell } from './shell';

type Ctx = { Bindings: Env; Variables: { admin: AdminUser } };
type C = Context<any>;
const html = (c: any, node: any, status = 200) => c.html('<!doctype html>' + node, status);
const iso = (ms = Date.now()) => new Date(ms).toISOString();
const CODE_COOKIE = '__Host-pbt_2fa';
const totpBind = (userId: number) => `totp:${userId}`; // the sealed secret only opens for this user
const when = (env: Env, at: string | null | undefined) => {
  if (!at) return '—';
  try { return new Date(at).toLocaleString('en-CA', { timeZone: env.TIMEZONE, dateStyle: 'medium', timeStyle: 'short' }); } catch { return at; }
};

// ================================================================ finishing a sign-in

type SignInUser = { id: number; email: string; name: string; role: string; totp_on_at?: string | null };

/**
 * The password was right. With 2-step login on, ask for the code first; otherwise sign in.
 * Returns the response to send.
 */
export async function afterPassword(c: C, user: SignInUser, attemptId: number | null, newAccount = false) {
  if (user.totp_on_at) {
    const token = randomToken();
    await c.env.DB.prepare('INSERT INTO login_challenges (token_hash, user_id, attempt_id, expires_at) VALUES (?, ?, ?, ?)')
      .bind(await sha256Hex(token), user.id, attemptId, iso(Date.now() + 10 * 60_000)).run();
    if (attemptId) await loginResult(c.env, attemptId, 'code_needed');
    setCookie(c, CODE_COOKIE, token, { path: '/', secure: true, httpOnly: true, sameSite: 'Strict', maxAge: 600 });
    return c.redirect('/admin/login/code');
  }
  await completeSignIn(c, user, attemptId, newAccount);
  return null;
}

/** Signs the person in, remembers this device, and emails them if the device is new. */
export async function completeSignIn(c: C, user: SignInUser, attemptId: number | null, newAccount = false) {
  const env: Env = c.env;
  if (attemptId) await loginResult(env, attemptId, 'ok');
  const label = deviceLabel(c.req.header('User-Agent'));
  const raw = getCookie(c, DEVICE_COOKIE);
  const token = raw && /^[0-9a-f]{64}$/.test(raw) ? raw : randomToken();
  const hash = await sha256Hex(token);
  const known = !!(await env.DB.prepare('SELECT 1 FROM admin_devices WHERE user_id = ? AND device_hash = ?').bind(user.id, hash).first());
  const now = iso();
  await env.DB.prepare(
    `INSERT INTO admin_devices (user_id, device_hash, label, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id, device_hash) DO UPDATE SET label = excluded.label, last_seen_at = excluded.last_seen_at`,
  ).bind(user.id, hash, label, now, now).run();
  setCookie(c, DEVICE_COOKIE, token, { path: '/', secure: true, httpOnly: true, sameSite: 'Strict', maxAge: 400 * 86400 });
  // A device this account has not used before is reported to the person — except the very first sign-in of a brand-new
  // account (from the invitation link). Accounts that existed before devices were remembered get the email once too.
  if (!known && !newAccount) {
    await securityAlert(env, [user.email], 'New sign-in to the Pottery by Tolu admin',
      `Your admin account (${user.email}) was just signed in on a device it has not used before: ${label}, from internet address ${clientIp(c.req.raw)}, on ${when(env, now)}. ` +
      'If this was you, you can ignore this email. If it was not, open the admin, go to Settings → Your account, press "Sign out all other devices" and change your password — or ask the studio owner to do it for you.');
  }
  await startSession(c, user.id);
}

/** Many wrong passwords for an admin's email: tell the owners (and that person), at most once an hour. */
export async function lockoutAlert(env: Env, email: string, ip: string) {
  const u = await env.DB.prepare('SELECT email FROM admin_users WHERE email = ?').bind(email).first<{ email: string }>();
  if (!u || !(await onceEvery(env, `alert:lockout:${u.email}`, 3600))) return;
  email = u.email;
  await securityAlert(env, 'owners', 'Many wrong passwords on the admin',
    `Someone has tried many wrong passwords for the admin account ${email} in the last 15 minutes (latest from internet address ${ip}). Sign-ins for that account are paused for 15 minutes. ` +
    'If this was not one of you, make sure that person has 2-step login switched on (Settings → Your account). This email is sent at most once an hour.');
  await securityAlert(env, [email], 'Many wrong passwords on your admin account',
    `Someone has tried many wrong passwords for your admin account (${email}). If it was you, wait 15 minutes and try again. If not, switch on 2-step login in Settings → Your account.`);
}

const CodeForm = ({ error }: { error?: string }) => (
  <LoginShell title="2-step login">
    {error && <div class="wpa-login-msg is-error">{error}</div>}
    <form class="wpa-login-form" method="post" action="/admin/login/code">
      <p class="wpa-login-intro">Open your authenticator app and type the 6-digit code for <strong>Pottery by Tolu</strong>.</p>
      <label>Code<input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength={20} required autofocus /></label>
      <p class="description">Lost your phone? Type one of your backup codes instead (like <code>k7q2-9xmd-4tpa</code>).</p>
      <button class="wpa-btn-primary wpa-btn-block">Continue</button>
    </form>
    <p class="wpa-login-alt"><a href="/admin/login">Start again</a></p>
  </LoginShell>
);

/** Checks a 6-digit code or a backup code for a user. Updates the "used" markers so a code works once. */
async function checkSecondStep(env: Env, userId: number, input: string): Promise<{ ok: boolean; backupLeft?: number }> {
  const u = await env.DB.prepare('SELECT totp_sealed, totp_last_step, backup_codes FROM admin_users WHERE id = ?').bind(userId)
    .first<{ totp_sealed: string | null; totp_last_step: number | null; backup_codes: string | null }>();
  if (!u) return { ok: false };
  const digits = input.replace(/\s/g, '');
  if (/^\d{6}$/.test(digits) && u.totp_sealed) {
    let secret = '';
    try { secret = await unseal(env, u.totp_sealed, totpBind(userId)); } catch { return { ok: false }; }
    const step = await verifyTotp(secret, digits, u.totp_last_step);
    if (step === null) return { ok: false };
    // only one request can use a given code
    const r = await env.DB.prepare('UPDATE admin_users SET totp_last_step = ? WHERE id = ? AND (totp_last_step IS NULL OR totp_last_step < ?)').bind(step, userId, step).run();
    return { ok: (r.meta.changes ?? 0) === 1 };
  }
  const norm = normalizeBackupCode(input);
  if (norm.length !== 12 || !u.backup_codes) return { ok: false };
  const list: string[] = JSON.parse(u.backup_codes);
  const h = await sha256Hex(norm);
  if (!list.includes(h)) return { ok: false };
  const rest = list.filter((x) => x !== h);
  const r = await env.DB.prepare('UPDATE admin_users SET backup_codes = ? WHERE id = ? AND backup_codes = ?').bind(JSON.stringify(rest), userId, u.backup_codes).run();
  return { ok: (r.meta.changes ?? 0) === 1, backupLeft: rest.length };
}

/** Wrong 2-step codes allowed per account per hour (each try is 3 chances in a million; 10 an hour keeps guessing hopeless). */
const CODE_USER_LIMIT = 10;

/** The password is known (the code step was reached) but the codes keep failing: tell the owners and the person. */
async function wrongCodesAlert(env: Env, userId: number, ip: string) {
  const u = await env.DB.prepare('SELECT email, name FROM admin_users WHERE id = ?').bind(userId).first<{ email: string; name: string }>();
  if (!u || !(await onceEvery(env, `alert:codes:${userId}`, 3600))) return;
  await securityAlert(env, 'owners', 'Many wrong 2-step codes on the admin',
    `Someone typed the right password for ${u.name} (${u.email}) but then many wrong 2-step codes (latest from internet address ${ip}). The code step for that account is paused for an hour. ` +
    'Unless this was them fumbling with their phone, their password is known to someone else: send them a reset link (Settings → Admin users) so they choose a new one.');
  await securityAlert(env, [u.email], 'Many wrong 2-step codes on your admin account',
    `Someone typed your admin password correctly but then many wrong 2-step codes. If it was not you, your password is known to someone else: ask the studio owner for a reset link and choose a new password.`);
}

// ================================================================ "type your password again"

/** Only a path inside the admin may be returned to after confirming the password. */
const safeBack = (b: string) => (/^\/admin(\/[A-Za-z0-9_\-/]*)?(\?[A-Za-z0-9_\-=&%.]*)?$/.test(b) && !b.startsWith('//') ? b : '/admin');

/**
 * Risky actions (managing admin users, 2-step login, spreadsheet downloads, imports) ask for the password again unless it
 * was typed in the last few minutes — so a stolen session alone can't take over accounts or copy the customer list.
 * Returns the "type your password" page, or null when the action can go ahead.
 */
export async function requirePassword(c: C, back: string): Promise<Response | null> {
  const me = c.get('admin') as AdminUser;
  if (me.confirmedUntil && Date.parse(me.confirmedUntil) > Date.now()) return null;
  return html(c, <ConfirmPage user={me} back={safeBack(back)} />, 403);
}

const ConfirmPage = ({ user, back, error }: { user: AdminUser; back: string; error?: string }) => (
  <Shell title="Please type your password again" user={user} active="account">
    {error && <div class="wpa-notice is-error"><p>{error}</p></div>}
    <Box title="Confirm it's you">
      <p>For safety, this needs your password once more (it is then remembered for {CONFIRM_MINUTES} minutes on this device).</p>
      <form method="post" action="/admin/confirm-password" class="sec-confirm">
        <input type="hidden" name="back" value={back} />
        <label>Your password <input type="password" name="password" autocomplete="current-password" maxlength={200} required autofocus /></label>
        <p><button class="wpa-btn-primary">Confirm</button> <a href={back}>Cancel</a></p>
      </form>
      <p class="description">After confirming you go back to the page you were on. Press the button you pressed before once more.</p>
    </Box>
  </Shell>
);

/** Routes used before signing in: the 2-step code page. */
export function registerSignIn(admin: Hono<Ctx>) {
  const challenge = async (c: C) => {
    const t = getCookie(c, CODE_COOKIE);
    if (!t || !/^[0-9a-f]{64}$/.test(t)) return null;
    return c.env.DB.prepare('SELECT token_hash, user_id, attempt_id, tries FROM login_challenges WHERE token_hash = ? AND expires_at > ?')
      .bind(await sha256Hex(t), iso()).first() as Promise<{ token_hash: string; user_id: number; attempt_id: number | null; tries: number } | null>;
  };
  admin.get('/login/code', async (c) => ((await challenge(c)) ? html(c, <CodeForm />) : c.redirect('/admin/login')));
  admin.post('/login/code', async (c) => {
    const ip = clientIp(c.req.raw);
    if (await rateLimited(c.env, `code:${ip}`, 20, 900)) return html(c, <CodeForm error="Too many tries. Wait 15 minutes and start again." />, 429);
    const ch = await challenge(c);
    if (!ch) return c.redirect('/admin/login');
    const endChallenge = async () => {
      await c.env.DB.prepare('DELETE FROM login_challenges WHERE token_hash = ?').bind(ch.token_hash).run();
      deleteCookie(c, CODE_COOKIE, { path: '/', secure: true });
    };
    // Someone who knows the password could start over and over to get more guesses: cap wrong codes per account too.
    if (await overLimit(c.env, `code-user:${ch.user_id}`, CODE_USER_LIMIT, 3600)) {
      await endChallenge();
      return c.redirect('/admin/login?code=paused');
    }
    const tries = (await c.env.DB.prepare('UPDATE login_challenges SET tries = tries + 1 WHERE token_hash = ? RETURNING tries').bind(ch.token_hash).first<{ tries: number }>())?.tries ?? 99;
    if (tries > 5) {
      await endChallenge();
      return c.redirect('/admin/login?code=locked');
    }
    const f = await c.req.parseBody();
    const res = await checkSecondStep(c.env, ch.user_id, String(f.code ?? '').slice(0, 40));
    if (!res.ok) {
      if (ch.attempt_id) await loginResult(c.env, ch.attempt_id, 'wrong_code');
      if (await rateLimited(c.env, `code-user:${ch.user_id}`, CODE_USER_LIMIT - 1, 3600)) {
        await endChallenge();
        await wrongCodesAlert(c.env, ch.user_id, clientIp(c.req.raw));
        return c.redirect('/admin/login?code=paused');
      }
      return html(c, <CodeForm error="That code is not right. Codes change every 30 seconds — use the newest one." />, 401);
    }
    await endChallenge();
    const user = await c.env.DB.prepare('SELECT id, email, name, role FROM admin_users WHERE id = ?').bind(ch.user_id).first<SignInUser>();
    if (!user) return c.redirect('/admin/login');
    if (res.backupLeft !== undefined) {
      await securityAlert(c.env, [user.email], 'A backup code was used to sign in',
        `A backup code was just used to sign in to your admin account (${user.email}). You have ${res.backupLeft} left. If this was not you, change your password straight away. If you lost your phone, set up 2-step login again in Settings → Your account.`);
      await c.env.DB.prepare('INSERT INTO audit_log (actor, action, entity, entity_id, detail) VALUES (?, ?, ?, ?, ?)').bind(user.email, 'backup_code_used', 'admin_user', user.email, JSON.stringify({ left: res.backupLeft })).run();
    }
    await completeSignIn(c, user, ch.attempt_id);
    return c.redirect('/admin');
  });
}

// ================================================================ Settings → Your account

type Msg = { tone: 'success' | 'error'; text: string };

async function currentTokenHash(c: C): Promise<string> {
  const t = getCookie(c, SESSION_COOKIE);
  return t ? sha256Hex(t) : '';
}

export function registerSecurity(admin: Hono<Ctx>) {
  // ---------------------------------------------------------------- the page
  async function accountPage(c: C, msg?: Msg, extra?: { backupCodes?: string[]; setup?: { secret: string; qr: string } }, status = 200) {
    const env: Env = c.env;
    const me: AdminUser = c.get('admin');
    const u = await env.DB.prepare('SELECT totp_on_at, totp_sealed, backup_codes FROM admin_users WHERE id = ?').bind(me.id)
      .first<{ totp_on_at: string | null; totp_sealed: string | null; backup_codes: string | null }>();
    const sessions = (await env.DB.prepare('SELECT sid, device, ip, last_seen_at, created_at FROM admin_sessions WHERE user_id = ? AND expires_at > ? ORDER BY COALESCE(last_seen_at, created_at) DESC')
      .bind(me.id, iso()).all<{ sid: string | null; device: string | null; ip: string | null; last_seen_at: string | null; created_at: string }>()).results;
    const tries = (await env.DB.prepare('SELECT created_at, device, ip, result, ok FROM login_attempts WHERE email = ? ORDER BY id DESC LIMIT 12')
      .bind(me.email).all<{ created_at: string; device: string | null; ip: string | null; result: string | null; ok: number }>()).results;
    const left = u?.backup_codes ? (JSON.parse(u.backup_codes) as string[]).length : 0;
    const canSeal = await canStoreSecrets(env);
    return html(c, (
      <Shell title="Your account" user={me} active="account">
        {msg && <div class={`wpa-notice is-${msg.tone}`} role={msg.tone === 'error' ? 'alert' : 'status'}><p>{msg.text}</p></div>}
        <p class="wpa-intro">Signed in as <strong>{me.name}</strong> ({me.email}) · {me.role === 'owner' ? 'Owner' : 'Staff'}</p>

        {extra?.backupCodes && (
          <Box title="Your backup codes — save them now" class="sec-codes">
            <p>Each code works <strong>once</strong>, instead of the 6-digit code, if you ever lose your phone. Write them down or save them somewhere safe (not on the same phone). <strong>They are only shown this one time.</strong></p>
            <ul class="sec-code-list">{extra.backupCodes.map((x) => <li><code>{x}</code></li>)}</ul>
            <p><button type="button" class="wpa-btn-small" data-copy={extra.backupCodes.join('\n')}>Copy all</button> <a class="wpa-btn-small" href="/admin/account">I saved them</a></p>
          </Box>
        )}

        <Box title="2-step login">
          {u?.totp_on_at ? (
            <>
              <p><Pill tone="green">On</Pill> since {when(env, u.totp_on_at)}. Signing in needs your password <em>and</em> the 6-digit code from your authenticator app.</p>
              <p>Backup codes left: <strong>{left}</strong>{left <= 3 && ' — make new ones soon.'}</p>
              <form method="post" action="/admin/account/2fa/codes" class="sec-inline">
                <label>Current 6-digit code <input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength={6} required /></label>
                <button class="wpa-btn-secondary">Make new backup codes</button>
              </form>
              <details class="sec-off"><summary>Turn off 2-step login</summary>
                <form method="post" action="/admin/account/2fa/off" data-confirm="Turn off 2-step login? Anyone with your password could then sign in.">
                  <label>Your admin password <input type="password" name="password" autocomplete="current-password" maxlength={200} required /></label>
                  <button class="wpa-btn-small link-delete">Turn off</button>
                </form>
              </details>
            </>
          ) : extra?.setup ? (
            <>
              <ol class="sec-steps">
                <li>Install an authenticator app on your phone if you don't have one: <strong>Google Authenticator</strong> or <strong>Microsoft Authenticator</strong> (free).</li>
                <li>In the app, tap <strong>+</strong> and scan this code:
                  <div class="sec-qr" dangerouslySetInnerHTML={{ __html: extra.setup.qr }} />
                  Can't scan? Choose "Enter a setup key" and type: <code class="sec-key">{extra.setup.secret.replace(/(.{4})/g, '$1 ').trim()}</code></li>
                <li>Type the 6-digit code the app shows:</li>
              </ol>
              <form method="post" action="/admin/account/2fa/confirm" class="sec-inline">
                <label>Code <input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength={6} required autofocus /></label>
                <button class="wpa-btn-primary">Turn on 2-step login</button>
              </form>
            </>
          ) : (
            <>
              <p><Pill tone="amber">Off</Pill> Right now your password alone opens the admin. With 2-step login, signing in also needs a 6-digit code from an app on your phone — so a stolen or guessed password is not enough.</p>
              {canSeal
                ? <form method="post" action="/admin/account/2fa/start"><button class="wpa-btn-primary">Set up 2-step login</button></form>
                : <p class="description">2-step login needs the website's encryption key (GOOGLE_TOKEN_KEY), which is not set on this copy of the site. Ask your web developer.</p>}
            </>
          )}
        </Box>

        <Box title="Signed-in devices">
          <p class="description">Every device where you are signed in to the admin right now. A device you don't recognise? Sign it out, then change your password. Devices sign out by themselves after {3} days without use.</p>
          <div class="wpa-table-wrap"><table class="wpa-table">
            <thead><tr><th class="primary">Device</th><th>Internet address</th><th>Last used</th><th></th></tr></thead>
            <tbody>
              {sessions.map((s) => (
                <tr>
                  <td class="primary" data-label="Device"><strong>{s.device ?? 'Unknown device'}</strong>{s.sid && s.sid === me.sid && <> <Pill tone="green">This device</Pill></>}</td>
                  <td data-label="Internet address">{s.ip ?? '—'}</td>
                  <td data-label="Last used">{when(env, s.last_seen_at ?? s.created_at)}</td>
                  <td>{s.sid && s.sid !== me.sid && <form method="post" action={`/admin/account/sessions/${s.sid}/end`}><button class="link-delete">Sign out</button></form>}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
          {sessions.length > 1 && <form method="post" action="/admin/account/sessions/end-others"><button class="wpa-btn-secondary">Sign out all other devices</button></form>}
        </Box>

        <Box title="Change your password">
          <form method="post" action="/admin/account/password" class="wpa-edit-main">
            <table class="wpa-form-table"><tbody>
              <tr><th><label for="pc">Current password</label></th><td><input id="pc" type="password" name="current" autocomplete="current-password" maxlength={200} required /></td></tr>
              <tr><th><label for="pn">New password</label></th><td><input id="pn" type="password" name="password" autocomplete="new-password" minlength={10} maxlength={200} required /><p class="description">At least 10 characters. A few random words work well. Don't reuse a password from another website.</p></td></tr>
              <tr><th><label for="pf">New password again</label></th><td><input id="pf" type="password" name="confirm" autocomplete="new-password" minlength={10} maxlength={200} required /></td></tr>
            </tbody></table>
            <p><button class="wpa-btn-primary">Change password</button> <span class="description">Your other devices will be signed out.</span></p>
          </form>
        </Box>

        <Box title="Recent sign-ins to your account">
          <div class="wpa-table-wrap"><table class="wpa-table">
            <thead><tr><th class="primary">When</th><th>Device</th><th>Internet address</th><th>Result</th></tr></thead>
            <tbody>
              {tries.map((t) => (
                <tr>
                  <td class="primary" data-label="When">{when(env, t.created_at)}</td>
                  <td data-label="Device">{t.device ?? '—'}</td>
                  <td data-label="Internet address">{t.ip ?? '—'}</td>
                  <td data-label="Result"><ResultPill r={t.result} ok={t.ok} /></td>
                </tr>
              ))}
              {!tries.length && <tr><td colspan={4}>No sign-ins recorded yet.</td></tr>}
            </tbody>
          </table></div>
          <p class="description">Wrong passwords you don't recognise? Switch on 2-step login above.</p>
        </Box>
      </Shell>
    ), status);
  }

  admin.get('/account', (c) => accountPage(c));

  // ---------------------------------------------------------------- password
  admin.post('/account/password', async (c) => {
    const env = c.env, me = c.get('admin');
    if (await rateLimited(env, `pw:${me.id}`, 5, 900)) return accountPage(c, { tone: 'error', text: 'Too many tries. Wait 15 minutes.' }, undefined, 429);
    const f = await c.req.parseBody();
    const cur = String(f.current ?? '').slice(0, 200), pw = String(f.password ?? '').slice(0, 200);
    const row = await env.DB.prepare('SELECT password_hash FROM admin_users WHERE id = ?').bind(me.id).first<{ password_hash: string }>();
    if (!row || !(await verifyPassword(cur, row.password_hash))) return accountPage(c, { tone: 'error', text: 'Your current password is not correct. Nothing was changed.' }, undefined, 403);
    const problem = passwordProblem(pw) ?? (pw !== String(f.confirm ?? '') ? 'The two new passwords don’t match.' : null) ?? (pw === cur ? 'The new password must be different.' : null);
    if (problem) return accountPage(c, { tone: 'error', text: problem }, undefined, 400);
    const mine = await currentTokenHash(c);
    await env.DB.batch([
      env.DB.prepare('UPDATE admin_users SET password_hash = ? WHERE id = ?').bind(await hashPassword(pw), me.id),
      env.DB.prepare('DELETE FROM admin_sessions WHERE user_id = ? AND token_hash <> ?').bind(me.id, mine),
    ]);
    await audit(c, 'password_changed', 'admin_user', me.email, {});
    await securityAlert(env, [me.email], 'Your admin password was changed',
      `The password of your admin account (${me.email}) was just changed, and your other devices were signed out. If this was not you, ask the studio owner for a reset link straight away.`);
    return accountPage(c, { tone: 'success', text: 'Password changed. Your other devices were signed out.' });
  });

  // ---------------------------------------------------------------- type your password again
  admin.post('/confirm-password', async (c) => {
    const env = c.env, me = c.get('admin');
    const f = await c.req.parseBody();
    const back = safeBack(String(f.back ?? ''));
    if (await rateLimited(env, `pw:${me.id}`, 5, 900)) return html(c, <ConfirmPage user={me} back={back} error="Too many tries. Wait 15 minutes." />, 429);
    const row = await env.DB.prepare('SELECT password_hash FROM admin_users WHERE id = ?').bind(me.id).first<{ password_hash: string }>();
    if (!row || !(await verifyPassword(String(f.password ?? '').slice(0, 200), row.password_hash))) {
      return html(c, <ConfirmPage user={me} back={back} error="That password is not correct." />, 403);
    }
    await env.DB.prepare('UPDATE admin_sessions SET confirmed_until = ? WHERE token_hash = ?').bind(iso(Date.now() + CONFIRM_MINUTES * 60_000), await currentTokenHash(c)).run();
    return c.redirect(back);
  });

  // ---------------------------------------------------------------- 2-step login
  admin.post('/account/2fa/start', async (c) => {
    const env = c.env, me = c.get('admin');
    if (me.totp) return c.redirect('/admin/account');
    const need = await requirePassword(c, '/admin/account'); if (need) return need;
    if (!(await canStoreSecrets(env))) return accountPage(c, { tone: 'error', text: 'This copy of the site cannot store the secret (no encryption key).' }, undefined, 400);
    const secret = newTotpSecret();
    await env.DB.prepare('UPDATE admin_users SET totp_sealed = ?, totp_on_at = NULL, totp_last_step = NULL WHERE id = ? AND totp_on_at IS NULL').bind(await seal(env, secret, totpBind(me.id)), me.id).run();
    return accountPage(c, undefined, { setup: { secret, qr: qrSvg(otpauthUrl(secret, me.email)) } });
  });
  admin.post('/account/2fa/confirm', async (c) => {
    const env = c.env, me = c.get('admin');
    if (await rateLimited(env, `2fa:${me.id}`, 10, 900)) return accountPage(c, { tone: 'error', text: 'Too many tries. Wait 15 minutes and start again.' }, undefined, 429);
    const u = await env.DB.prepare('SELECT totp_sealed, totp_on_at FROM admin_users WHERE id = ?').bind(me.id).first<{ totp_sealed: string | null; totp_on_at: string | null }>();
    if (!u?.totp_sealed || u.totp_on_at) return c.redirect('/admin/account');
    let secret = '';
    try { secret = await unseal(env, u.totp_sealed, totpBind(me.id)); } catch { return accountPage(c, { tone: 'error', text: 'Something went wrong. Please start again.' }, undefined, 400); }
    const f = await c.req.parseBody();
    const step = await verifyTotp(secret, String(f.code ?? ''), null);
    if (step === null) {
      return accountPage(c, { tone: 'error', text: 'That code is not right. Check the time on your phone is set automatically, and type the newest code.' }, { setup: { secret, qr: qrSvg(otpauthUrl(secret, me.email)) } }, 400);
    }
    const codes = newBackupCodes();
    const hashes = await Promise.all(codes.map((x) => sha256Hex(normalizeBackupCode(x))));
    await env.DB.batch([
      env.DB.prepare('UPDATE admin_users SET totp_on_at = ?, totp_last_step = ?, backup_codes = ? WHERE id = ? AND totp_on_at IS NULL').bind(iso(), step, JSON.stringify(hashes), me.id),
      // any other device signed in with the password alone is signed out
      env.DB.prepare('DELETE FROM admin_sessions WHERE user_id = ? AND token_hash <> ?').bind(me.id, await currentTokenHash(c)),
    ]);
    await audit(c, '2fa_on', 'admin_user', me.email, {});
    await securityAlert(env, [me.email], '2-step login is now on',
      `2-step login was switched on for your admin account (${me.email}). From now on, signing in needs your password and the 6-digit code from your authenticator app. Keep your backup codes somewhere safe.`);
    return accountPage(c, { tone: 'success', text: '2-step login is on. Any other device you were signed in on has been signed out.' }, { backupCodes: codes });
  });
  admin.post('/account/2fa/codes', async (c) => {
    const env = c.env, me = c.get('admin');
    if (await rateLimited(env, `2fa:${me.id}`, 10, 900)) return accountPage(c, { tone: 'error', text: 'Too many tries. Wait 15 minutes.' }, undefined, 429);
    const f = await c.req.parseBody();
    const code = String(f.code ?? '');
    if (!/^\d{6}$/.test(code.trim()) || !(await checkSecondStep(env, me.id, code)).ok) return accountPage(c, { tone: 'error', text: 'That code is not right. Nothing was changed.' }, undefined, 400);
    const codes = newBackupCodes();
    await env.DB.prepare('UPDATE admin_users SET backup_codes = ? WHERE id = ?').bind(JSON.stringify(await Promise.all(codes.map((x) => sha256Hex(normalizeBackupCode(x))))), me.id).run();
    await audit(c, 'backup_codes_new', 'admin_user', me.email, {});
    return accountPage(c, { tone: 'success', text: 'New backup codes made. The old ones no longer work.' }, { backupCodes: codes });
  });
  admin.post('/account/2fa/off', async (c) => {
    const env = c.env, me = c.get('admin');
    if (await rateLimited(env, `pw:${me.id}`, 5, 900)) return accountPage(c, { tone: 'error', text: 'Too many tries. Wait 15 minutes.' }, undefined, 429);
    const f = await c.req.parseBody();
    const row = await env.DB.prepare('SELECT password_hash FROM admin_users WHERE id = ?').bind(me.id).first<{ password_hash: string }>();
    if (!row || !(await verifyPassword(String(f.password ?? '').slice(0, 200), row.password_hash))) return accountPage(c, { tone: 'error', text: 'Your password is not correct. 2-step login is still on.' }, undefined, 403);
    await env.DB.prepare('UPDATE admin_users SET totp_sealed = NULL, totp_on_at = NULL, totp_last_step = NULL, backup_codes = NULL WHERE id = ?').bind(me.id).run();
    await audit(c, '2fa_off', 'admin_user', me.email, {});
    await securityAlert(env, 'owners', `2-step login was switched off for ${me.email}`,
      `${me.name} (${me.email}) switched off 2-step login for their admin account. If that was not expected, check with them.`);
    return accountPage(c, { tone: 'success', text: '2-step login is off.' });
  });

  // ---------------------------------------------------------------- devices
  admin.post('/account/sessions/:sid{[0-9a-f]{16}}/end', async (c) => {
    const me = c.get('admin');
    if (c.req.param('sid') === me.sid) return c.redirect('/admin/account');
    await c.env.DB.prepare('DELETE FROM admin_sessions WHERE user_id = ? AND sid = ?').bind(me.id, c.req.param('sid')).run();
    await audit(c, 'sign_out_device', 'admin_user', me.email, {});
    return accountPage(c, { tone: 'success', text: 'That device is signed out.' });
  });
  admin.post('/account/sessions/end-others', async (c) => {
    const me = c.get('admin');
    await c.env.DB.prepare('DELETE FROM admin_sessions WHERE user_id = ? AND token_hash <> ?').bind(me.id, await currentTokenHash(c)).run();
    await audit(c, 'sign_out_others', 'admin_user', me.email, {});
    return accountPage(c, { tone: 'success', text: 'All your other devices are signed out.' });
  });

  // ================================================================ owners: other people's accounts
  const ownerOnly = (c: C) => (c.get('admin').role === 'owner' ? null : c.text('Only the studio owner can do this.', 403));
  admin.post('/users/:id{[0-9]+}/signout', async (c) => {
    const no = ownerOnly(c); if (no) return no;
    const u = await c.env.DB.prepare('SELECT id, email FROM admin_users WHERE id = ?').bind(Number(c.req.param('id'))).first<{ id: number; email: string }>();
    if (!u) return c.redirect('/admin/users');
    const mine = await currentTokenHash(c);
    await c.env.DB.prepare('DELETE FROM admin_sessions WHERE user_id = ? AND token_hash <> ?').bind(u.id, mine).run();
    await audit(c, 'sign_out_everywhere', 'admin_user', u.email, {});
    return c.redirect('/admin/users?done=1');
  });
  admin.post('/users/:id{[0-9]+}/2fa-off', async (c) => {
    const no = ownerOnly(c); if (no) return no;
    const need = await requirePassword(c, '/admin/users'); if (need) return need;
    const me = c.get('admin');
    const u = await c.env.DB.prepare('SELECT id, email, name FROM admin_users WHERE id = ?').bind(Number(c.req.param('id'))).first<{ id: number; email: string; name: string }>();
    if (!u || u.id === me.id) return c.redirect('/admin/users');
    await c.env.DB.batch([
      c.env.DB.prepare('UPDATE admin_users SET totp_sealed = NULL, totp_on_at = NULL, totp_last_step = NULL, backup_codes = NULL WHERE id = ?').bind(u.id),
      c.env.DB.prepare('DELETE FROM admin_sessions WHERE user_id = ?').bind(u.id),
    ]);
    await audit(c, '2fa_off', 'admin_user', u.email, { by_owner: true });
    await securityAlert(c.env, 'owners', `2-step login was switched off for ${u.email}`,
      `${me.name} (${me.email}) switched off 2-step login for ${u.name} (${u.email}), for example because they lost their phone. ${u.name} was signed out everywhere and should set it up again after signing in.`);
    await securityAlert(c.env, [u.email], 'Your 2-step login was switched off',
      `The studio owner switched off 2-step login for your admin account (${u.email}). Please sign in and set it up again in Settings → Your account.`);
    return c.redirect('/admin/users?done=1');
  });

  // ================================================================ Activity log (owners)
  admin.get('/activity', async (c) => {
    const no = ownerOnly(c); if (no) return no;
    const env = c.env;
    const tab = c.req.query('tab') === 'signins' ? 'signins' : 'changes';
    const who = String(c.req.query('who') ?? '').slice(0, 254);
    const page = Math.max(1, Math.min(200, Number(c.req.query('paged') ?? 1) || 1));
    const per = 50;
    const actors = (await env.DB.prepare('SELECT DISTINCT actor FROM audit_log ORDER BY actor').all<{ actor: string }>()).results.map((r) => r.actor);
    let body: any;
    if (tab === 'changes') {
      const where = who ? 'WHERE actor = ?' : '';
      const args = who ? [who] : [];
      const total = (await env.DB.prepare(`SELECT COUNT(*) n FROM audit_log ${where}`).bind(...args).first<{ n: number }>())?.n ?? 0;
      const rows = (await env.DB.prepare(`SELECT id, actor, action, entity, entity_id, detail, created_at FROM audit_log ${where} ORDER BY id DESC LIMIT ? OFFSET ?`)
        .bind(...args, per, (page - 1) * per).all<{ id: number; actor: string; action: string; entity: string; entity_id: string | null; detail: string; created_at: string }>()).results;
      body = (
        <>
          <form method="get" action="/admin/activity" class="sec-filter">
            <label>Person <select name="who"><option value="">Everyone</option>{actors.map((a) => <option value={a} selected={a === who}>{a}</option>)}</select></label>
            <button class="wpa-btn-small">Show</button>
          </form>
          <div class="wpa-table-wrap"><table class="wpa-table">
            <thead><tr><th class="primary">When</th><th>Who</th><th>What</th><th>Details</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr class={SENSITIVE.has(r.action) || SENSITIVE.has(`${r.action}:${r.entity}`) ? 'sec-flag' : ''}>
                  <td class="primary" data-label="When">{when(env, r.created_at)}</td>
                  <td data-label="Who">{r.actor}</td>
                  <td data-label="What">{describeAction(r.action, r.entity, r.entity_id)}</td>
                  <td data-label="Details"><code class="sec-detail">{r.detail === '{}' ? '' : r.detail.slice(0, 300)}</code></td>
                </tr>
              ))}
              {!rows.length && <tr><td colspan={4}>Nothing recorded yet.</td></tr>}
            </tbody>
          </table></div>
          <Pager page={page} total={total} per={per} href={`/admin/activity?tab=changes${who ? `&who=${encodeURIComponent(who)}` : ''}`} />
        </>
      );
    } else {
      const failed = c.req.query('failed') === '1';
      const where = failed ? "WHERE ok = 0 AND (result IS NULL OR result <> 'code_needed')" : '';
      const total = (await env.DB.prepare(`SELECT COUNT(*) n FROM login_attempts ${where}`).first<{ n: number }>())?.n ?? 0;
      const rows = (await env.DB.prepare(`SELECT id, email, ip, device, result, ok, created_at FROM login_attempts ${where} ORDER BY id DESC LIMIT ? OFFSET ?`)
        .bind(per, (page - 1) * per).all<{ id: number; email: string; ip: string | null; device: string | null; result: string | null; ok: number; created_at: string }>()).results;
      body = (
        <>
          <ul class="wpa-subsubsub">
            <li><a href="/admin/activity?tab=signins" class={!failed ? 'current' : ''}>All</a> |</li>
            <li><a href="/admin/activity?tab=signins&failed=1" class={failed ? 'current' : ''}>Failed only</a></li>
          </ul>
          <div class="wpa-table-wrap"><table class="wpa-table">
            <thead><tr><th class="primary">When</th><th>Email typed</th><th>Device</th><th>Internet address</th><th>Result</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr>
                  <td class="primary" data-label="When">{when(env, r.created_at)}</td>
                  <td data-label="Email typed">{r.email.startsWith('unknown:') ? <em>not an admin address</em> : r.email}</td>
                  <td data-label="Device">{r.device ?? '—'}</td>
                  <td data-label="Internet address">{r.ip ?? '—'}</td>
                  <td data-label="Result"><ResultPill r={r.result} ok={r.ok} /></td>
                </tr>
              ))}
              {!rows.length && <tr><td colspan={5}>No sign-ins in the last 30 days.</td></tr>}
            </tbody>
          </table></div>
          <Pager page={page} total={total} per={per} href={`/admin/activity?tab=signins${failed ? '&failed=1' : ''}`} />
          <p class="description">Sign-in records are kept for 30 days.</p>
        </>
      );
    }
    return html(c, (
      <Shell title="Activity log" user={c.get('admin')} active="activity">
        <p class="wpa-intro">Everything changed in this admin, by whom and when — and every attempt to sign in. Rows in <span class="sec-flag-key">orange</span> are sensitive (users, passwords, 2-step login, refunds, downloads); the owners also get an email for those.</p>
        <nav class="wpa-tabs">
          <a href="/admin/activity" class={tab === 'changes' ? 'is-active' : ''}>Changes</a>
          <a href="/admin/activity?tab=signins" class={tab === 'signins' ? 'is-active' : ''}>Sign-ins</a>
        </nav>
        {body}
      </Shell>
    ));
  });
}

/** Actions the owners are emailed about, highlighted in the activity log. */
const SENSITIVE = new Set(['invite', 'role', 'remove', 'reset_link', '2fa_off', 'password_changed', 'backup_code_used', 'export', 'import', 'refund', 'sign_out_everywhere',
  'update:site_secret', 'delete:site_secret', 'denied', 'password_set']);

function describeAction(action: string, entity: string, id: string | null): string {
  const what = entity.replace(/_/g, ' ');
  const verbs: Record<string, string> = {
    create: 'Added', update: 'Changed', delete: 'Deleted', cancel: 'Cancelled', move: 'Moved', publish: 'Published', upload: 'Uploaded',
    invite: 'Invited', role: 'Changed the role of', remove: 'Removed', reset_link: 'Made a password reset link for', export: 'Downloaded', import: 'Imported',
    refund: 'Refunded', '2fa_on': 'Turned on 2-step login for', '2fa_off': 'Turned off 2-step login for', password_changed: 'Changed the password of',
    password_set: 'Set a new password (link) for', backup_code_used: 'Used a backup code for', backup_codes_new: 'Made new backup codes for',
    sign_out_device: 'Signed out a device of', sign_out_others: 'Signed out the other devices of', sign_out_everywhere: 'Signed out everywhere',
    denied: 'Was refused (wrong password) on', discard_draft: 'Discarded a draft of', approve: 'Approved', connect: 'Connected', resend_confirmation: 'Resent the confirmation of',
    retry_all: 'Retried all failed', resend: 'Resent', retry: 'Retried', now: 'Sent now',
  };
  return `${verbs[action] ?? action} ${what}${id ? ` ${id}` : ''}`;
}

const ResultPill = ({ r, ok }: { r: string | null; ok: number }) => {
  const k = ok ? 'ok' : r ?? 'wrong_password';
  const map: Record<string, ['green' | 'amber' | 'red' | 'grey', string]> = {
    ok: ['green', 'Signed in'], wrong_password: ['red', 'Wrong password'], locked: ['red', 'Blocked (too many tries)'],
    code_needed: ['grey', 'Waiting for code'], wrong_code: ['amber', 'Wrong 2-step code'],
  };
  const [tone, text] = map[k] ?? ['grey', k];
  return <Pill tone={tone}>{text}</Pill>;
};

const Pager = ({ page, total, per, href }: { page: number; total: number; per: number; href: string }) => {
  const pages = Math.max(1, Math.ceil(total / per));
  if (pages <= 1) return null;
  return (
    <p class="sec-pager">
      {page > 1 && <a class="wpa-btn-small" href={`${href}&paged=${page - 1}`}>‹ Newer</a>} Page {page} of {pages} {page < pages && <a class="wpa-btn-small" href={`${href}&paged=${page + 1}`}>Older ›</a>}
    </p>
  );
};
