// Studio admin (WordPress-style). Auth, dashboard, calendar, bookings, messages, settings, booking shortcuts
// + the generic sections in resources.tsx.
import { clientIp, rateLimited, sameOrigin } from '../lib/security';
import { Hono } from 'hono';
import type { Env } from '../env';
import {
  currentAdmin, endSession, hashPassword, loginKey, loginLocked, loginResult, passwordProblem, recordLogin, sha256Hex, type AdminUser,
} from '../lib/auth';
import {
  deleteShortcut, getShortcut, linkChoices, listShortcuts, mediaChoices, moveShortcut, saveShortcut, shortcutStatus, validateShortcut,
  type Shortcut, type ShortcutInput,
} from '../db/shortcuts';
import { addDays, formatDate, formatTime, money, todayIn } from '../lib/format';
import { AddNew, Box, ListTable, LoginShell, Pill, Shell } from './shell';
import { audit, FormTable, register, type Field } from './crud';
import { RESOURCES } from './resources';
import { registerExtra } from './extra';
import { registerLaunch } from './launch';
import { registerPages } from './pages';
import { registerVisual } from './visual';
import { registerCalendar } from './calendar';
import { registerOps } from './ops';
import { registerPrinted } from './printed';
import { MailWarning, mailHealth, problemCount, registerMail } from './mail';
import { registerConnections } from './connections';
import { registerDaysOff } from './daysoff';
import { afterPassword, lockoutAlert, registerSecurity, registerSignIn } from './security';
import { securityAlert, siteHealth } from '../lib/watch';
import { afterCancel, cancelFreeSessions, codeState } from '../booking/cancel';

type Ctx = { Bindings: Env; Variables: { admin: AdminUser; badges: Record<string, number> } };
const admin = new Hono<Ctx>();
const html = (c: any, node: any, status = 200) => c.html('<!doctype html>' + node, status);
const FLASH: Record<string, string> = { saved: 'Saved. The website shows the change straight away.', deleted: 'Deleted.', created: 'Added.', password: 'Password set — welcome!', read: 'Marked as read.' };

// ------------------------------------------------------------------ same-site forms only, never cached
admin.use('*', async (c, next) => {
  if (c.req.method === 'POST') {
    if (!sameOrigin(c.req.raw)) return c.text('Forbidden', 403);
  }
  c.header('Cache-Control', 'no-store');
  c.header('X-Robots-Tag', 'noindex, nofollow');
  await next();
});

// ------------------------------------------------------------------ set password (one-time link) & log in
// The one-time code travels in the link's #fragment, which browsers never send to servers — so it cannot end up
// in logs. A small script moves it into the form, and it only reaches us in the POST body.
async function validSetup(env: Env, token: string) {
  if (!/^[0-9a-f]{64}$/.test(token)) return null;
  return env.DB.prepare('SELECT email, name FROM admin_setup_tokens WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?')
    .bind(await sha256Hex(token), new Date().toISOString()).first<{ email: string; name: string }>();
}
const SetupForm = ({ token, error }: { token?: string; error?: string }) => (
  <LoginShell title="Choose your password">
    {error && <div class="wpa-login-msg is-error">{error}</div>}
    <form class="wpa-login-form" method="post" action="/admin/setup" data-setup>
      <p class="wpa-login-intro" data-setup-intro>Choose a password for your studio admin account.</p>
      <input type="hidden" name="token" value={token ?? ''} />
      <label>New password<input type="password" name="password" autocomplete="new-password" minlength={10} required /></label>
      <p class="description">At least 10 characters. A few random words work well.</p>
      <label>Confirm password<input type="password" name="confirm" autocomplete="new-password" minlength={10} required /></label>
      <button class="wpa-btn-primary wpa-btn-block">Save password and log in</button>
    </form>
    <script src="/js/admin.js" defer></script>
  </LoginShell>
);
const SetupExpired = () => <LoginShell title="Link expired"><div class="wpa-login-msg is-error">This link has expired or was already used. Ask the studio owner for a new one.</div><p class="wpa-login-alt"><a href="/admin/login">Log in</a></p></LoginShell>;
admin.get('/setup', (c) => html(c, <SetupForm />));
admin.post('/setup/check', async (c) => {
  if (await rateLimited(c.env, `setup:${clientIp(c.req.raw)}`, 20, 600)) return c.json({ ok: false }, 429);
  const f = await c.req.parseBody();
  const row = await validSetup(c.env, String(f.token ?? ''));
  return c.json(row ? { ok: true, email: row.email } : { ok: false });
});
admin.post('/setup', async (c) => {
  if (await rateLimited(c.env, `setup:${clientIp(c.req.raw)}`, 20, 600)) return c.text('Too many tries. Please wait a few minutes.', 429);
  const f = await c.req.parseBody();
  const token = String(f.token ?? '');
  if (!(await validSetup(c.env, token))) return html(c, <SetupExpired />, 410);
  const pw = String(f.password ?? '');
  const problem = passwordProblem(pw) ?? (pw !== String(f.confirm ?? '') ? 'The two passwords don’t match.' : null);
  if (problem) return html(c, <SetupForm token={token} error={problem} />, 400);
  const hash = await hashPassword(pw);
  // Use up the link first (only one request can win), then set the password.
  const row = await c.env.DB.prepare("UPDATE admin_setup_tokens SET used_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE token_hash = ? AND used_at IS NULL AND expires_at > ? RETURNING email, name, role")
    .bind(await sha256Hex(token), new Date().toISOString()).first<{ email: string; name: string; role: string }>();
  if (!row) return html(c, <SetupExpired />, 410);
  const existed = await c.env.DB.prepare('SELECT 1 FROM admin_users WHERE email = ?').bind(row.email).first();
  const user = await c.env.DB.prepare(
    `INSERT INTO admin_users (email, name, password_hash, role) VALUES (?, ?, ?, ?)
     ON CONFLICT(email) DO UPDATE SET password_hash = excluded.password_hash RETURNING id, email, name, role, totp_on_at`,
  ).bind(row.email, row.name, hash, row.role === 'staff' ? 'staff' : 'owner').first<{ id: number; email: string; name: string; role: string; totp_on_at: string | null }>();
  // a new password signs out every device that was logged in with the old one
  await c.env.DB.prepare('DELETE FROM admin_sessions WHERE user_id = ?').bind(user!.id).run();
  await c.env.DB.prepare('INSERT INTO audit_log (actor, action, entity, entity_id, detail) VALUES (?, ?, ?, ?, ?)').bind(user!.email, 'password_set', 'admin_user', user!.email, JSON.stringify({ first: !existed })).run();
  await securityAlert(c.env, 'owners', existed ? `${user!.email} set a new admin password` : `${user!.email} joined the admin`,
    existed ? `${user!.name} (${user!.email}) used a password reset link to set a new admin password.` : `${user!.name} (${user!.email}) accepted the invitation and can now sign in to the admin as ${user!.role}.`);
  // with 2-step login on, a reset link still needs the code from the app
  const next = await afterPassword(c, user!, null, !existed);
  return next ?? c.redirect('/admin?done=password');
});

const LoginForm = ({ error, email }: { error?: string; email?: string }) => (
  <LoginShell title="Log in">
    {error && <div class="wpa-login-msg is-error">{error}</div>}
    <form class="wpa-login-form" method="post" action="/admin/login">
      <label>Email address<input type="email" name="email" autocomplete="username" value={email ?? ''} maxlength={254} required /></label>
      <label>Password<input type="password" name="password" autocomplete="current-password" maxlength={200} required /></label>
      <button class="wpa-btn-primary wpa-btn-block">Log In</button>
    </form>
    <p class="wpa-login-alt">Forgot your password? Ask the studio owner for a reset link.</p>
  </LoginShell>
);
// Used to spend the same time on unknown emails as on real ones (so timing never reveals which emails exist).
const DUMMY_HASH = 'pbkdf2$100000$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
const LOGIN_NOTES: Record<string, string> = {
  locked: 'Too many wrong codes. Please sign in again.',
  paused: 'Too many wrong 2-step codes for this account in the last hour. The code step is paused for an hour, and the studio owner has been told. If this was not you, someone knows your password: ask the owner for a reset link.',
};
admin.get('/login', (c) => html(c, <LoginForm error={LOGIN_NOTES[c.req.query('code') ?? '']} />));
admin.post('/login', async (c) => {
  const f = await c.req.parseBody();
  const email = String(f.email ?? '').trim().toLowerCase().slice(0, 254);
  const password = String(f.password ?? '').slice(0, 200);
  const ip = clientIp(c.req.raw);
  const tooMany = () => html(c, <LoginForm email={email} error="Too many tries. Wait 15 minutes and try again." />, 429);
  if (await rateLimited(c.env, `login:${ip}`, 15, 900)) return tooMany();
  // Record the attempt BEFORE checking the password, so a burst of parallel guesses all count.
  const key = await loginKey(c.env, email);
  const attempt = await recordLogin(c.env, key, ip, c.req.header('User-Agent'));
  if (await loginLocked(c.env, key, ip)) {
    await loginResult(c.env, attempt, 'locked');
    await lockoutAlert(c.env, email, ip);
    return tooMany();
  }
  const user = await c.env.DB.prepare('SELECT id, email, name, role, password_hash, totp_on_at FROM admin_users WHERE email = ?').bind(email)
    .first<{ id: number; email: string; name: string; role: string; password_hash: string; totp_on_at: string | null }>();
  const { verifyPassword } = await import('../lib/auth');
  const ok = (await verifyPassword(password, user?.password_hash ?? DUMMY_HASH)) && !!user;
  if (!ok) return html(c, <LoginForm email={email} error="The email address or password is incorrect." />, 401);
  const next = await afterPassword(c, user!, attempt);
  return next ?? c.redirect('/admin');
});
registerSignIn(admin as any); // the 2-step code page (before signing in)
admin.post('/logout', async (c) => { await endSession(c); return c.redirect('/admin/login'); });

// ------------------------------------------------------------------ everything below needs a logged-in admin
admin.use('*', async (c, next) => {
  const user = await currentAdmin(c);
  if (!user) return c.redirect('/admin/login');
  c.set('admin', user);
  await next();
});

const unread = async (env: Env) => (await env.DB.prepare('SELECT COUNT(*) n FROM messages WHERE read_at IS NULL').first<{ n: number }>())?.n ?? 0;
async function page(c: any, title: string, active: string, body: any, opts: { flash?: string; actions?: any } = {}, status = 200) {
  return html(c, <Shell title={title} user={c.get('admin')} active={active} flash={opts.flash} actions={opts.actions} badges={{ messages: await unread(c.env), notifications: await problemCount(c.env) }}>{body}</Shell>, status);
}

// ------------------------------------------------------------------ dashboard
admin.get('/', async (c) => {
  const env = c.env;
  const today = todayIn(env.TIMEZONE);
  const in30 = addDays(today, 30);
  const month = today.slice(0, 7);
  const q = <T,>(sql: string, ...b: unknown[]): Promise<T | null> => env.DB.prepare(sql).bind(...b).first<T>();
  const [bk, seats, rev, msgs, gifts, cust] = await Promise.all([
    q<{ n: number }>("SELECT COUNT(*) n FROM bookings WHERE date BETWEEN ? AND ? AND status IN ('confirmed','held')", today, in30),
    q<{ booked: number; cap: number }>(`SELECT COALESCE(SUM((SELECT COALESCE(SUM(seats),0) FROM bookings b WHERE b.cohort_id = c.id AND b.status IN ('held','confirmed','attended'))),0) booked, COALESCE(SUM(capacity),0) cap FROM cohorts c WHERE start_date >= ? AND status <> 'cancelled'`, today),
    q<{ s: number }>("SELECT COALESCE(SUM(amount_cents - refunded_cents),0) s FROM payments WHERE status IN ('completed','part_refunded') AND substr(created_at,1,7) = ?", month),
    unread(env),
    q<{ n: number }>("SELECT COUNT(*) n FROM gift_cards WHERE status = 'active'"),
    q<{ n: number }>('SELECT COUNT(*) n FROM customers'),
  ]);
  const upcoming = (await env.DB.prepare(`SELECT c.id, s.name, c.start_date, c.start_time, c.capacity,
      COALESCE((SELECT SUM(seats) FROM bookings b WHERE b.cohort_id = c.id AND b.status IN ('held','confirmed','attended')),0) booked
      FROM cohorts c JOIN services s ON s.id = c.service_id WHERE c.start_date >= ? AND c.status <> 'cancelled' ORDER BY c.start_date, c.start_time LIMIT 6`).bind(today)
    .all<{ id: number; name: string; start_date: string; start_time: string; capacity: number; booked: number }>()).results;
  const nextBookings = (await env.DB.prepare(`SELECT b.id, b.date, b.start_time, cu.name customer, COALESCE(s.name, e.name) what, b.seats, b.status
      FROM bookings b JOIN customers cu ON cu.id = b.customer_id LEFT JOIN services s ON s.id = b.service_id
      LEFT JOIN event_occurrences o ON o.id = b.event_occurrence_id LEFT JOIN events e ON e.id = o.event_id
      WHERE b.date >= ? AND b.status IN ('confirmed','held') ORDER BY b.date, b.start_time LIMIT 8`).bind(today)
    .all<{ id: number; date: string; start_time: string; customer: string; what: string; seats: number; status: string }>()).results;
  const latest = (await env.DB.prepare('SELECT id, form, name, body, created_at, read_at FROM messages ORDER BY created_at DESC LIMIT 5')
    .all<{ id: number; form: string; name: string | null; body: string; created_at: string; read_at: string | null }>()).results;
  const shortcuts = await listShortcuts(env);
  const user = c.get('admin');
  // a Google Calendar connection that stopped working needs the owner's attention
  const calBroken = await env.DB.prepare("SELECT google_email FROM calendar_connections WHERE status = 'broken'").all<{ google_email: string }>().then((r) => r.results).catch(() => []);
  const mail = await mailHealth(env);
  const owner = user.role === 'owner';
  const health = owner ? await siteHealth(env) : null;
  const failed24 = owner ? (await env.DB.prepare("SELECT COUNT(*) n FROM login_attempts WHERE ok = 0 AND (result IS NULL OR result <> 'code_needed') AND created_at > ?")
    .bind(new Date(Date.now() - 86400_000).toISOString()).first<{ n: number }>())?.n ?? 0 : 0;

  return page(c, 'Dashboard', 'dashboard', (
    <>
      <MailWarning h={mail} />
      {!user.totp && <div class="wpa-notice is-warning"><p><strong>Protect your account:</strong> switch on 2-step login, so a stolen password alone can't open the admin. It takes two minutes with a free app on your phone. <a href="/admin/account">Set it up</a></p></div>}
      {health && (health.errors1 >= 5 || health.cronLate) && (
        <div class="wpa-notice is-error"><p><strong>The website needs attention.</strong>{' '}
          {health.errors1 >= 5 && `${health.errors1} errors in the last hour or two. `}
          {health.cronLate && (health.cronLastRun ? `The scheduled job (reminders, emails, releasing unpaid seats) last ran ${new Date(health.cronLastRun).toLocaleString('en-CA', { timeZone: env.TIMEZONE, dateStyle: 'medium', timeStyle: 'short' })}. It should run every 5 minutes. ` : 'The scheduled job (reminders, emails, releasing unpaid seats) has not run yet. ')}
          Please tell your web developer.</p></div>
      )}
      {calBroken.length > 0 && <div class="wpa-notice is-error"><p><strong>Google Calendar needs reconnecting</strong> ({calBroken.map((x) => x.google_email).join(', ')}). Bookings are safe here, but they are not reaching that calendar. <a href="/admin/google-calendar">Open Google Calendar settings</a></p></div>}
      <div class="wpa-notice is-info"><p><strong>Online booking and card payments are not switched on yet.</strong> Everything else here works with the website now — changes show on the site straight away.</p></div>
      <p class="wpa-welcome">Welcome back, {user.name.split(' ')[0]}. Here’s the studio at a glance.</p>
      <div class="wpa-kpis">
        <a class="wpa-kpi" href="/admin/bookings"><span>Bookings · next 30 days</span><strong>{bk?.n ?? 0}</strong></a>
        <a class="wpa-kpi" href="/admin/cohorts"><span>Seats booked in upcoming classes</span><strong>{seats?.booked ?? 0}<small> / {seats?.cap ?? 0}</small></strong></a>
        <a class="wpa-kpi" href="/admin/payments"><span>Revenue this month</span><strong>{money(rev?.s ?? 0)}</strong></a>
        <a class="wpa-kpi" href="/admin/messages"><span>New messages</span><strong>{msgs}</strong></a>
        <a class="wpa-kpi" href="/admin/gift-cards"><span>Active gift cards</span><strong>{gifts?.n ?? 0}</strong></a>
        <a class="wpa-kpi" href="/admin/customers"><span>Customers</span><strong>{cust?.n ?? 0}</strong></a>
      </div>
      <div class="wpa-dash">
        <Box title="Upcoming class start dates">
          {upcoming.length === 0 ? <p class="wpa-muted">No start dates yet. <a href="/admin/cohorts/new">Add one</a>.</p> : (
            <table class="wpa-mini"><tbody>
              {upcoming.map((u) => <tr><td><a href={`/admin/cohorts/${u.id}`}>{u.name}</a></td><td>{formatDate(u.start_date, { weekday: 'short', month: 'short', day: 'numeric' })}, {formatTime(u.start_time)}</td><td class="num">{u.booked}/{u.capacity}</td></tr>)}
            </tbody></table>
          )}
          <p class="wpa-box-foot"><a href="/admin/cohorts">All start dates</a> · <a href="/admin/cohorts/new">Add start date</a></p>
        </Box>
        <Box title="Next bookings">
          {nextBookings.length === 0 ? <p class="wpa-muted">No upcoming bookings.</p> : (
            <table class="wpa-mini"><tbody>
              {nextBookings.map((b) => <tr><td>{formatDate(b.date, { weekday: 'short', month: 'short', day: 'numeric' })} {formatTime(b.start_time)}</td><td>{b.customer}</td><td>{b.what}{b.seats > 1 ? ` ×${b.seats}` : ''}</td></tr>)}
            </tbody></table>
          )}
          <p class="wpa-box-foot"><a href="/admin/bookings">All bookings</a> · <a href="/admin/calendar">Calendar</a></p>
        </Box>
        {health && (
          <Box title="Website health & security" class="sec-health">
            <ul>
              <li>Errors in the last 24 hours: <strong>{health.errors24}</strong>{health.lastError && <> (latest on {health.lastError.path})</>}</li>
              <li>Pages slower than 4 seconds: <strong>{health.slow24}</strong></li>
              <li>Scheduled job: {health.cronLastRun ? <>last ran {new Date(health.cronLastRun).toLocaleString('en-CA', { timeZone: env.TIMEZONE, timeStyle: 'short', dateStyle: 'medium' })}{health.cronLate ? <strong> — late</strong> : ' ✓'}</> : <strong>not run yet</strong>}</li>
              <li>Failed sign-ins in the last 24 hours: <strong>{failed24}</strong></li>
            </ul>
            <p class="wpa-box-foot"><a href="/admin/activity">Activity log</a> · <a href="/admin/activity?tab=signins&failed=1">Failed sign-ins</a> · <a href="/admin/users">Who has 2-step login</a></p>
          </Box>
        )}
        <Box title="Latest messages">
          {latest.length === 0 ? <p class="wpa-muted">No messages yet.</p> : (
            <ul class="wpa-msgs">{latest.map((m) => <li class={m.read_at ? '' : 'is-unread'}><a href={`/admin/messages/${m.id}`}><strong>{m.name ?? FORM_LABEL[m.form]}</strong> <span class="wpa-muted">· {FORM_LABEL[m.form]}</span><br /><span class="wpa-muted">{m.body.slice(0, 90)}</span></a></li>)}</ul>
          )}
          <p class="wpa-box-foot"><a href="/admin/messages">All messages</a></p>
        </Box>
        <Box title="Booking shortcuts & ads">
          <table class="wpa-mini"><tbody>
            {shortcuts.map((s) => <tr><td><a href={`/admin/shortcuts/${s.id}`}>{s.heading}</a></td><td class="num">{s.ad_visits} visits</td><td class="num">{s.book_clicks} taps</td></tr>)}
          </tbody></table>
          <p class="wpa-box-foot"><a href="/admin/shortcuts">Manage shortcuts</a></p>
        </Box>
      </div>
    </>
  ), { flash: FLASH[c.req.query('done') ?? ''] });
});

// ------------------------------------------------------------------ calendar (month view)
type CalItem = { date: string; time: string; label: string; href: string; kind: 'class' | 'event' | 'series' | 'booking' };
admin.get('/calendar', async (c) => {
  const env = c.env;
  const today = todayIn(env.TIMEZONE);
  const m = /^\d{4}-\d{2}$/.test(c.req.query('month') ?? '') ? c.req.query('month')! : today.slice(0, 7);
  const first = `${m}-01`;
  const startDow = new Date(`${first}T12:00:00Z`).getUTCDay();
  const gridStart = addDays(first, -((startDow + 6) % 7)); // weeks start Monday
  const gridEnd = addDays(gridStart, 41);
  const items: CalItem[] = [];
  const cohorts = (await env.DB.prepare(`SELECT c.id, s.name, c.start_date, c.start_time, c.weeks FROM cohorts c JOIN services s ON s.id = c.service_id
      WHERE c.status <> 'cancelled' AND c.start_date <= ? AND date(c.start_date, '+' || ((c.weeks - 1) * 7) || ' days') >= ?`).bind(gridEnd, gridStart)
    .all<{ id: number; name: string; start_date: string; start_time: string; weeks: number }>()).results;
  for (const co of cohorts) for (let w = 0; w < co.weeks; w++) {
    const dte = addDays(co.start_date, 7 * w);
    if (dte >= gridStart && dte <= gridEnd) items.push({ date: dte, time: co.start_time, label: `${co.name.replace('Wheel Throwing – ', 'Wheel – ')} (wk ${w + 1})`, href: `/admin/cohorts/${co.id}`, kind: 'class' });
  }
  const occ = (await env.DB.prepare('SELECT o.id, e.name, o.date, o.start_time FROM event_occurrences o JOIN events e ON e.id = o.event_id WHERE o.date BETWEEN ? AND ? AND o.status <> \'cancelled\'').bind(gridStart, gridEnd)
    .all<{ id: number; name: string; date: string; start_time: string }>()).results;
  for (const o of occ) items.push({ date: o.date, time: o.start_time, label: o.name, href: `/admin/occurrences/${o.id}`, kind: 'event' });
  const series = (await env.DB.prepare("SELECT id, name, recurrence_weekday wd, recurrence_time t FROM events WHERE live = 1 AND recurrence = 'weekly' AND recurrence_weekday IS NOT NULL").all<{ id: number; name: string; wd: number; t: string }>()).results;
  for (let i = 0; i < 42; i++) {
    const dte = addDays(gridStart, i);
    const dow = new Date(`${dte}T12:00:00Z`).getUTCDay();
    if (dte < today) continue;
    for (const s of series) if (s.wd === dow && !occ.some((o) => o.date === dte && o.name === s.name)) items.push({ date: dte, time: s.t ?? '', label: s.name.replace('Birthday Party — ', 'Birthday – '), href: `/admin/events/${s.id}`, kind: 'series' });
  }
  const bks = (await env.DB.prepare(`SELECT b.id, b.date, b.start_time, s.name, cu.name customer FROM bookings b JOIN services s ON s.id = b.service_id JOIN customers cu ON cu.id = b.customer_id
      WHERE b.cohort_id IS NULL AND b.date BETWEEN ? AND ? AND b.status IN ('confirmed','held')`).bind(gridStart, gridEnd).all<{ id: number; date: string; start_time: string; name: string; customer: string }>()).results;
  for (const b of bks) items.push({ date: b.date, time: b.start_time, label: `${b.name} · ${b.customer}`, href: '/admin/bookings', kind: 'booking' });
  items.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));

  const prev = addDays(first, -1).slice(0, 7);
  const next = addDays(first, 40).slice(0, 7);
  const title = formatDate(first, { month: 'long', year: 'numeric' });
  return page(c, 'Calendar', 'calendar', (
    <>
      <div class="wpa-cal-bar">
        <a class="wpa-btn-secondary" href={`/admin/calendar?month=${today.slice(0, 7)}`}>Today</a>
        <a class="wpa-btn-icon" href={`/admin/calendar?month=${prev}`} aria-label="Previous month">‹</a>
        <a class="wpa-btn-icon" href={`/admin/calendar?month=${next}`} aria-label="Next month">›</a>
        <h2>{title}</h2>
        <span class="wpa-legend"><i class="k-class" />Classes <i class="k-event" />Event dates <i class="k-series" />Weekly events (open) <i class="k-booking" />Bookings</span>
      </div>
      <div class="wpa-cal">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((x) => <div class="wpa-cal-h">{x}</div>)}
        {Array.from({ length: 42 }, (_, i) => {
          const dte = addDays(gridStart, i);
          const list = items.filter((x) => x.date === dte);
          return (
            <div class={`wpa-cal-d${dte.slice(0, 7) !== m ? ' is-out' : ''}${dte === today ? ' is-today' : ''}`}>
              <span class="wpa-cal-n">{Number(dte.slice(8))}</span>
              {list.slice(0, 4).map((x) => <a class={`wpa-chip k-${x.kind}`} href={x.href} title={`${formatTime(x.time)} ${x.label}`}><b>{x.time ? formatTime(x.time) : ''}</b> {x.label}</a>)}
              {list.length > 4 && <span class="wpa-more">+{list.length - 4} more</span>}
            </div>
          );
        })}
      </div>
    </>
  ), { actions: <><AddNew href="/admin/cohorts/new" label="Add start date" /> <AddNew href="/admin/occurrences/new" label="Add event date" /></> });
});

// ------------------------------------------------------------------ bookings
type BookingRow = { id: number; date: string; start_time: string; customer: string; email: string; what: string; seats: number; status: string; kind: string; codes: number };
admin.get('/bookings', async (c) => {
  const env = c.env;
  const today = todayIn(env.TIMEZONE);
  const filter = c.req.query('filter') ?? '';
  const qs = (c.req.query('s') ?? '').trim();
  const pageN = Math.max(1, Number(c.req.query('paged') ?? 1) || 1);
  const where = filter === 'past' ? "b.date < ? AND b.status <> 'cancelled'" : filter === 'cancelled' ? "b.status = 'cancelled' AND ? = ?" : "b.date >= ? AND b.status <> 'cancelled'";
  const binds = filter === 'cancelled' ? [1, 1] : [today];
  const from = `FROM bookings b JOIN customers cu ON cu.id = b.customer_id LEFT JOIN services s ON s.id = b.service_id
    LEFT JOIN event_occurrences o ON o.id = b.event_occurrence_id LEFT JOIN events e ON e.id = o.event_id
    WHERE ${where} AND (cu.name LIKE ? OR cu.email LIKE ?)`;
  const all = [...binds, `%${qs}%`, `%${qs}%`];
  const total = (await env.DB.prepare(`SELECT COUNT(*) n ${from}`).bind(...all).first<{ n: number }>())?.n ?? 0;
  const rows = (await env.DB.prepare(`SELECT b.id, b.date, b.start_time, cu.name customer, cu.email, COALESCE(s.name, e.name, 'Booking') what, b.seats, b.status,
      CASE WHEN b.cohort_id IS NOT NULL THEN 'Class' WHEN b.event_occurrence_id IS NOT NULL THEN 'Event' WHEN b.customer_package_id IS NOT NULL THEN 'Package' ELSE 'Single' END kind,
      (SELECT COUNT(*) FROM gift_cards g WHERE g.kind = 'reward' AND g.reward_source_booking_id = b.id) codes
      ${from} ORDER BY b.date ${filter === 'past' ? 'DESC' : 'ASC'}, b.start_time LIMIT 20 OFFSET ?`).bind(...all, (pageN - 1) * 20).all<BookingRow>()).results;
  const cnt = async (w: string, ...b: unknown[]) => (await env.DB.prepare(`SELECT COUNT(*) n FROM bookings b WHERE ${w}`).bind(...b).first<{ n: number }>())?.n ?? 0;
  return page(c, 'Bookings', 'bookings', (
    <>
      <div class="wpa-intro"><p>Every class seat, open studio session and event booking. Refunds are in Finance → Payments.</p></div>
      <ListTable rows={rows} total={total} page={pageN} perPage={20} baseHref={`/admin/bookings${filter ? `?filter=${filter}` : ''}`}
        search={{ name: 's', value: qs, placeholder: 'Search customer' }}
        filters={[
          { label: 'Upcoming', href: '/admin/bookings', count: await cnt("b.date >= ? AND b.status <> 'cancelled'", today), current: !filter },
          { label: 'Past', href: '/admin/bookings?filter=past', count: await cnt("b.date < ? AND b.status <> 'cancelled'", today), current: filter === 'past' },
          { label: 'Cancelled', href: '/admin/bookings?filter=cancelled', count: await cnt("b.status = 'cancelled'"), current: filter === 'cancelled' },
        ]}
        columns={[
          { key: 'id', label: 'ID', width: '60px', render: (r) => `#${r.id}` },
          { key: 'date', label: 'Date', primary: true, render: (r) => <strong><a class="row-title" href={`/admin/bookings/${r.id}`}>{formatDate(r.date, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</a></strong> },
          { key: 'time', label: 'Time', render: (r) => formatTime(r.start_time) },
          { key: 'customer', label: 'Customer', render: (r) => <>{r.customer}<br /><small class="wpa-muted">{r.email}</small></> },
          { key: 'what', label: 'Service', render: (r) => r.what },
          { key: 'type', label: 'Type', render: (r) => r.kind },
          { key: 'seats', label: 'People', render: (r) => r.seats },
          { key: 'status', label: 'Status', render: (r) => <Pill tone={r.status === 'confirmed' || r.status === 'attended' ? 'green' : r.status === 'cancelled' || r.status === 'no_show' ? 'red' : 'amber'}>{r.status.replace('_', ' ')}</Pill> },
          { key: 'act', label: '', render: (r) => (['confirmed', 'waitlist'].includes(r.status) && r.date >= today
            ? (r.codes > 0
              // came with free Open Studio codes: the cancel page shows what happens to them and any sessions booked with them
              ? <a class="wpa-btn-small" href={`/admin/bookings/${r.id}/cancel`}>Cancel</a>
              : <form method="post" action={`/admin/bookings/${r.id}/cancel`} data-confirm="Cancel this booking and free the seat? (Refunds are done separately in Finance → Payments.)"><button class="wpa-btn-small">Cancel</button></form>) : null) },
        ]} empty="No bookings here." />
    </>
  ), { flash: FLASH[c.req.query('done') ?? ''], actions: <AddNew href="/admin/bookings/new" label="Add booking" /> });
});

// ------------------------------------------------------------------ messages (contact, feedback, glaze lab)
const FORM_LABEL: Record<string, string> = { contact: 'Contact form', feedback: 'Anonymous feedback', glaze_lab: 'Glaze Lab sign-up', mentorship: 'Mentorship waiting list' };
type MsgRow = { id: number; form: string; name: string | null; email: string | null; phone: string | null; body: string; read_at: string | null; created_at: string };
admin.get('/messages', async (c) => {
  const env = c.env;
  const filter = c.req.query('filter') ?? '';
  const pageN = Math.max(1, Number(c.req.query('paged') ?? 1) || 1);
  const where = filter ? 'WHERE form = ?' : '';
  const b = filter ? [filter] : [];
  const total = (await env.DB.prepare(`SELECT COUNT(*) n FROM messages ${where}`).bind(...b).first<{ n: number }>())?.n ?? 0;
  const rows = (await env.DB.prepare(`SELECT * FROM messages ${where} ORDER BY created_at DESC LIMIT 20 OFFSET ?`).bind(...b, (pageN - 1) * 20).all<MsgRow>()).results;
  const counts = (await env.DB.prepare('SELECT form, COUNT(*) n FROM messages GROUP BY form').all<{ form: string; n: number }>()).results;
  return page(c, 'Messages', 'messages', (
    <ListTable rows={rows} total={total} page={pageN} perPage={20} baseHref={`/admin/messages${filter ? `?filter=${filter}` : ''}`}
      filters={[{ label: 'All', href: '/admin/messages', count: counts.reduce((a, x) => a + x.n, 0), current: !filter },
        ...Object.entries(FORM_LABEL).filter(([k]) => k !== 'mentorship').map(([k, v]) => ({ label: v, href: `/admin/messages?filter=${k}`, count: counts.find((x) => x.form === k)?.n ?? 0, current: filter === k }))]}
      editHref={(r) => `/admin/messages/${r.id}`} deleteAction={(r) => `/admin/messages/${r.id}/delete`}
      columns={[
        { key: 'from', label: 'From', primary: true, render: (r) => <span class={r.read_at ? '' : 'wpa-unread'}>{r.name ?? 'Anonymous'}</span> },
        { key: 'form', label: 'Form', render: (r) => FORM_LABEL[r.form] ?? r.form },
        { key: 'msg', label: 'Message', render: (r) => <span class="wpa-muted">{r.body.slice(0, 120)}{r.body.length > 120 ? '…' : ''}</span> },
        { key: 'date', label: 'Received', render: (r) => r.created_at.replace('T', ' ').slice(0, 16) },
        { key: 'read', label: 'Status', render: (r) => <Pill tone={r.read_at ? 'grey' : 'blue'}>{r.read_at ? 'Read' : 'New'}</Pill> },
      ]} empty="No messages yet." />
  ), { flash: FLASH[c.req.query('done') ?? ''] });
});
admin.get('/messages/:id{[0-9]+}', async (c) => {
  const id = Number(c.req.param('id'));
  const m = await c.env.DB.prepare('SELECT * FROM messages WHERE id = ?').bind(id).first<MsgRow>();
  if (!m) return c.redirect('/admin/messages');
  if (!m.read_at) await c.env.DB.prepare("UPDATE messages SET read_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ?").bind(id).run();
  return page(c, FORM_LABEL[m.form] ?? 'Message', 'messages', (
    <>
      <p class="wpa-back"><a href="/admin/messages">← Back to messages</a></p>
      <div class="wpa-edit">
        <div class="wpa-edit-main">
          <Box title={`From ${m.name ?? 'Anonymous'}`}>
            <p class="wpa-message">{m.body}</p>
          </Box>
        </div>
        <aside class="wpa-edit-side">
          <Box title="Details">
            <p><strong>Received:</strong> {m.created_at.replace('T', ' ').slice(0, 16)} UTC</p>
            {m.email && <p><strong>Email:</strong> <a href={`mailto:${m.email}`}>{m.email}</a></p>}
            {m.phone && <p><strong>Phone:</strong> <a href={`tel:${m.phone}`}>{m.phone}</a></p>}
            {m.email && <p><a class="wpa-btn-primary" href={`mailto:${m.email}?subject=${encodeURIComponent('Re: your message to Pottery by Tolu')}`}>Reply by email</a></p>}
            <form method="post" action={`/admin/messages/${m.id}/delete`} data-confirm="Delete this message?"><button class="wpa-btn-danger">Delete</button></form>
          </Box>
        </aside>
      </div>
    </>
  ));
});
admin.post('/messages/:id{[0-9]+}/delete', async (c) => {
  await c.env.DB.prepare('DELETE FROM messages WHERE id = ?').bind(Number(c.req.param('id'))).run();
  return c.redirect('/admin/messages?done=deleted');
});

// ------------------------------------------------------------------ settings
/** list: a comma-separated list of whole dollar amounts, kept as a list of numbers */
type SettingField = Field & { path: string; list?: boolean };
const SETTINGS: { key: string; title: string; intro?: string; fields: SettingField[] }[] = [
  { key: 'studio', title: 'Studio details', fields: [
    { path: 'name', name: 'name', label: 'Studio name', type: 'text', required: true },
    { path: 'short_name', name: 'short_name', label: 'Short name', type: 'text', required: true },
    { path: 'email', name: 'email', label: 'Email', type: 'email', required: true },
    { path: 'phone', name: 'phone', label: 'Phone', type: 'text', required: true },
    { path: 'address.line1', name: 'line1', label: 'Street address', type: 'text', required: true },
    { path: 'address.city', name: 'city', label: 'City', type: 'text', required: true },
    { path: 'address.region', name: 'region', label: 'Province', type: 'text', required: true },
    { path: 'maps_url', name: 'maps_url', label: 'Google Maps link', type: 'url' },
    { path: 'tagline', name: 'tagline', label: 'Short description (for Google)', type: 'textarea', rows: 2 },
  ] },
  { key: 'banner', title: 'Website banner', intro: 'The thin dark bar at the very top of every page.', fields: [
    { path: 'enabled', name: 'enabled', label: 'Show banner', type: 'checkbox', help: 'Show the banner' },
    { path: 'text', name: 'text', label: 'Text', type: 'text' },
    { path: 'link_label', name: 'link_label', label: 'Link text', type: 'text' },
    { path: 'href', name: 'href', label: 'Link goes to', type: 'text', help: 'A page like /classes or /classes/wheel-throwing.' },
  ] },
  { key: 'hours', title: 'Studio hours', intro: 'Shown on the homepage and the Contact page. Leave a row empty to hide it.', fields: [0, 1, 2, 3].flatMap((i) => [
    { path: `${i}.label`, name: `label${i}`, label: `Row ${i + 1}: days`, type: 'text' as const, help: i === 0 ? 'e.g. Monday – Saturday' : undefined },
    { path: `${i}.value`, name: `value${i}`, label: `Row ${i + 1}: hours`, type: 'text' as const, help: i === 0 ? 'e.g. 10:00 am – 8:30 pm' : undefined },
  ]) },
  { key: 'email', title: 'Email', intro: 'Emails to customers are sent from the studio mailbox. Enquiries from the website forms go to the studio email under Studio details.', fields: [
    { path: 'from_name', name: 'from_name', label: 'Sender name', type: 'text', required: true },
    { path: 'bcc', name: 'bcc', label: 'Send a copy of every customer email to', type: 'email', help: 'For example a Gmail address that keeps all bookings together. Leave empty for no copy.' },
  ] },
  { key: 'google', title: 'Google', intro: 'Visitor statistics and Search Console. Leave a box empty to switch it off.', fields: [
    { path: 'analytics_id', name: 'analytics_id', label: 'Google Analytics measurement ID', type: 'text', help: 'Starts with G-, from Google Analytics → Admin → Data streams. Visits to the admin are never counted.' },
    { path: 'site_verification', name: 'site_verification', label: 'Search Console verification code', type: 'text', help: 'From Search Console → Add property → HTML tag: only the code inside content="…".' },
  ] },
  { key: 'social', title: 'Social media', intro: 'Leave empty to hide an icon.', fields: [
    { path: 'instagram', name: 'instagram', label: 'Instagram', type: 'url' },
    { path: 'facebook', name: 'facebook', label: 'Facebook', type: 'url' },
    { path: 'x', name: 'x', label: 'X (Twitter)', type: 'url' },
    { path: 'youtube', name: 'youtube', label: 'YouTube', type: 'url' },
  ] },
  { key: 'tax', title: 'Tax', fields: [
    { path: 'name', name: 'name', label: 'Tax name', type: 'text', required: true },
    { path: 'percent', name: 'percent', label: 'Rate (%)', type: 'percent', required: true },
  ] },
  { key: 'booking_rules', title: 'Booking rules', fields: [
    { path: 'open_studio_min_hours_ahead', name: 'open_studio_min_hours_ahead', label: 'Open studio: book at least (hours ahead)', type: 'number', min: 0, max: 720, required: true },
    { path: 'full_refund_days_before', name: 'full_refund_days_before', label: 'Full refund if cancelled (days before)', type: 'number', min: 0, max: 365, required: true },
  ] },
  { key: 'days_off', title: 'Days off', intro: 'Who can add days off in Classes → Days off. The studio owner can always add and change every day off.', fields: [
    { path: 'staff_can_manage', name: 'staff_can_manage', label: 'Employees manage their own days off', type: 'checkbox', help: 'Staff can add, change and delete their own days off (never the whole studio’s or other people’s). Link each staff login to its staff profile in Settings → Admin users.' },
  ] },
  { key: 'gift_cards', title: 'Gift cards', intro: 'Gift card amounts, printed cards and the activation safety net. The words on the printed card are changed in Website → Pages & text → Printed gift card design.', fields: [
    { path: 'amounts', name: 'amounts', label: 'Amounts to choose from ($)', type: 'text', list: true, required: true, help: 'Separate with commas, for example 50, 75, 100, 150, 200.' },
    { path: 'custom_min', name: 'custom_min', label: '“Other” amount: lowest ($)', type: 'number', min: 5, max: 10000, required: true },
    { path: 'custom_max', name: 'custom_max', label: '“Other” amount: highest ($)', type: 'number', min: 5, max: 10000, required: true },
    { path: 'printed_enabled', name: 'printed_enabled', label: 'Printed cards at checkout', type: 'checkbox', help: 'Offer “Printed gift card — collect at the studio” when buying online' },
    { path: 'printed_amounts', name: 'printed_amounts', label: 'Printed card amounts ($)', type: 'text', list: true, help: 'The printed choice shows only for these amounts, and you can print cards for these amounts. Separate with commas.' },
    { path: 'require_activation', name: 'require_activation', label: 'Activation safety net', type: 'checkbox', help: 'New printed cards only work after you activate them (scan the QR code or tap Activate when you hand a card over). Off: cards work as soon as they are printed.' },
  ] },
  { key: 'reward_codes', title: '6-week class free open studio codes', intro: 'Sent in the 6-week class confirmation email.', fields: [
    { path: 'morning_codes', name: 'morning_codes', label: 'Morning codes', type: 'number', min: 0, max: 10, required: true },
    { path: 'evening_codes', name: 'evening_codes', label: 'Evening codes', type: 'number', min: 0, max: 10, required: true },
    { path: 'expires_days_after_first_class', name: 'expires_days_after_first_class', label: 'Codes expire (days after first class)', type: 'number', min: 1, max: 365, required: true },
  ] },
];
const getPath = (o: any, p: string): unknown => p.split('.').reduce((a: any, k) => (a == null ? a : a[k]), o);
const setPath = (o: any, p: string, v: unknown) => { const ks = p.split('.'); let t = o; ks.slice(0, -1).forEach((k) => (t = t[k] ??= {})); t[ks[ks.length - 1]] = v; };

admin.get('/settings', async (c) => {
  const tab = SETTINGS.find((s) => s.key === c.req.query('tab')) ?? SETTINGS[0];
  return settingsPage(c, tab, null, {});
});
async function settingsPage(c: any, tab: (typeof SETTINGS)[number], values: Record<string, unknown> | null, errors: Record<string, string>, status = 200) {
  const row = (await (c.env as Env).DB.prepare('SELECT value FROM settings WHERE key = ?').bind(tab.key).first()) as { value: string } | null;
  const current = row ? JSON.parse(row.value) : {};
  const vals = values ?? Object.fromEntries(tab.fields.map((f) => { const v = getPath(current, f.path); return [f.name, f.list && Array.isArray(v) ? v.join(', ') : v]; }));
  return page(c, 'Settings', 'settings', (
    <>
      <nav class="wpa-tabs">{SETTINGS.map((s) => <a href={`/admin/settings?tab=${s.key}`} class={s.key === tab.key ? 'is-active' : ''}>{s.title}</a>)}</nav>
      {Object.keys(errors).length > 0 && <div class="wpa-notice is-error"><p>Please fix the highlighted fields.</p></div>}
      {tab.intro && <p class="wpa-intro">{tab.intro}</p>}
      <form method="post" action={`/admin/settings?tab=${tab.key}`} novalidate>
        <div class="wpa-box"><div class="wpa-box-in">{await FormTable({ env: c.env, fields: tab.fields, values: vals, errors })}</div></div>
        <p><button class="wpa-btn-primary">Save Changes</button></p>
      </form>
    </>
  ), { flash: FLASH[c.req.query('done') ?? ''] }, status);
}
admin.post('/settings', async (c) => {
  if (c.get('admin').role !== 'owner') return c.text('Only the studio owner can change settings.', 403);
  const tab = SETTINGS.find((s) => s.key === c.req.query('tab')) ?? SETTINGS[0];
  const body = await c.req.parseBody();
  const vals: Record<string, unknown> = {};
  const errors: Record<string, string> = {};
  for (const f of tab.fields) {
    const raw = typeof body[f.name] === 'string' ? (body[f.name] as string).trim() : '';
    if (f.type === 'checkbox') { vals[f.name] = body[f.name] === 'on'; continue; }
    if (!raw && f.required) { errors[f.name] = 'Required.'; vals[f.name] = raw; continue; }
    if (f.list) {
      const parts = raw.split(/[\s,;]+/).map((x) => x.replace(/^\$/, '')).filter(Boolean);
      const list = [...new Set(parts.map(Number))];
      if (parts.length > 12 || list.some((n) => !Number.isInteger(n) || n < 5 || n > 10000)) { errors[f.name] = 'Use whole dollar amounts from 5 to 10000, separated by commas (at most 12).'; vals[f.name] = raw; continue; }
      vals[f.name] = list.sort((a, b) => a - b);
      continue;
    }
    if (f.type === 'number' || f.type === 'percent') {
      const n = Number(raw);
      if (raw && (!Number.isFinite(n) || (f.min != null && n < f.min) || (f.max != null && n > f.max))) errors[f.name] = `Enter a number${f.min != null ? ` from ${f.min}` : ''}${f.max != null ? ` to ${f.max}` : ''}.`;
      vals[f.name] = raw ? n : null;
    } else if (f.type === 'email' && raw && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)) { errors[f.name] = 'Enter a valid email.'; vals[f.name] = raw; }
    else if (f.type === 'url' && raw && !/^https:\/\/\S+$/.test(raw)) { errors[f.name] = 'Use a full link starting with https://'; vals[f.name] = raw; }
    else vals[f.name] = raw.slice(0, 500);
  }
  if (tab.key === 'gift_cards' && !errors.custom_min && !errors.custom_max && Number(vals.custom_min) > Number(vals.custom_max)) errors.custom_max = 'Must be at least the lowest amount.';
  if (Object.keys(errors).length) return settingsPage(c, tab, vals, errors, 400);
  const row = await c.env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind(tab.key).first<{ value: string }>();
  const current = row ? JSON.parse(row.value) : {};
  for (const f of tab.fields) setPath(current, f.path, vals[f.name]);
  await c.env.DB.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ','now')")
    .bind(tab.key, JSON.stringify(current)).run();
  await audit(c, 'update', 'settings', tab.key, vals);
  return c.redirect(`/admin/settings?tab=${tab.key}&done=saved`);
});

// ------------------------------------------------------------------ booking shortcuts
const SC_STATUS = { showing: ['Showing now', 'green'], scheduled: ['Scheduled', 'amber'], ended: ['Ended', 'grey'], hidden: ['Hidden', 'grey'] } as const;
function dateWindow(s: Shortcut) {
  const f = (x: string) => formatDate(x, { month: 'short', day: 'numeric', year: 'numeric' });
  if (s.starts_on && s.ends_on) return `${f(s.starts_on)} – ${f(s.ends_on)}`;
  if (s.starts_on) return `From ${f(s.starts_on)}`;
  if (s.ends_on) return `Until ${f(s.ends_on)}`;
  return 'Always';
}
admin.get('/shortcuts', async (c) => {
  const list = await listShortcuts(c.env);
  const today = todayIn(c.env.TIMEZONE);
  const site = c.env.PUBLIC_URL || new URL(c.req.url).origin;
  return page(c, 'Booking shortcuts', 'shortcuts', (
    <>
      <div class="wpa-intro"><p>The “Book now” boxes at the top of the homepage. Each has its own <strong>ad link</strong>: put it in a Facebook or Instagram ad and people who tap the ad see that box first.</p></div>
      <ListTable rows={list} total={list.length} page={1} perPage={100} baseHref="/admin/shortcuts"
        editHref={(s) => `/admin/shortcuts/${s.id}`} deleteAction={(s) => `/admin/shortcuts/${s.id}/delete`}
        columns={[
          { key: 'heading', label: 'Shortcut', primary: true, render: (s) => s.heading },
          { key: 'goes', label: 'Button goes to', render: (s) => <><span>{s.button_label}</span> → <code>{s.target_url}</code></> },
          { key: 'when', label: 'Shows', render: (s) => dateWindow(s) },
          { key: 'ad', label: 'Ad link', render: (s) => <span class="wpa-copy"><code>{`${site}/go/${s.slug}`.replace(/^https?:\/\//, '')}</code> <button type="button" class="wpa-btn-small" data-copy={`${site}/go/${s.slug}`}>Copy</button></span> },
          { key: 'stats', label: 'Visits / taps', render: (s) => `${s.ad_visits} / ${s.book_clicks}` },
          { key: 'status', label: 'Status', render: (s) => { const [l, t] = SC_STATUS[shortcutStatus(s, today)]; return <Pill tone={t}>{l}</Pill>; } },
          { key: 'order', label: 'Order', width: '90px', render: (s) => (
            <span class="wpa-order">
              <form method="post" action={`/admin/shortcuts/${s.id}/move`}><input type="hidden" name="dir" value="up" /><button class="wpa-btn-small" aria-label="Move up" disabled={list[0]?.id === s.id}>↑</button></form>
              <form method="post" action={`/admin/shortcuts/${s.id}/move`}><input type="hidden" name="dir" value="down" /><button class="wpa-btn-small" aria-label="Move down" disabled={list[list.length - 1]?.id === s.id}>↓</button></form>
            </span>
          ) },
        ]} empty="No shortcuts yet." />
    </>
  ), { flash: FLASH[c.req.query('done') ?? ''], actions: <AddNew href="/admin/shortcuts/new" /> });
});

async function shortcutForm(c: any, id: number | null, v: ShortcutInput, errors: Record<string, string> = {}, status = 200) {
  const choices = await linkChoices(c.env);
  const photos = await mediaChoices(c.env);
  const known = choices.some((ch) => ch.url === v.target_url);
  const err = (k: string) => errors[k] && <p class="wpa-field-error">{errors[k]}</p>;
  return page(c, id ? 'Edit shortcut' : 'Add shortcut', 'shortcuts', (
    <>
      <p class="wpa-back"><a href="/admin/shortcuts">← Back to booking shortcuts</a></p>
      {Object.keys(errors).length > 0 && <div class="wpa-notice is-error"><p>Please fix the highlighted fields.</p></div>}
      <div class="wpa-edit">
        <form class="wpa-edit-main" method="post" action={id ? `/admin/shortcuts/${id}` : '/admin/shortcuts/new'} novalidate>
          <div class="wpa-box"><div class="wpa-box-in">
            <table class="wpa-form-table"><tbody>
              <tr><th><label for="h">Main text *</label></th><td><input id="h" name="heading" value={v.heading} maxlength={80} data-preview="heading" />{err('heading')}<p class="description">e.g. “Book 6 Weeks Class below”</p></td></tr>
              <tr><th><label for="dt">Small text</label></th><td><input id="dt" name="detail" value={v.detail} maxlength={140} data-preview="detail" />{err('detail')}<p class="description">Optional — dates, price or who it’s for.</p></td></tr>
              <tr><th><label for="bl">Button text *</label></th><td><input id="bl" name="button_label" value={v.button_label} maxlength={30} data-preview="button" />{err('button_label')}</td></tr>
              <tr><th><label for="target-pick">Button goes to *</label></th><td>
                <select id="target-pick">{choices.map((ch) => <option value={ch.url} selected={ch.url === v.target_url}>{ch.label}</option>)}<option value="" selected={!known}>Another link…</option></select>
                <input name="target_url" id="target-url" value={v.target_url} placeholder="/classes/hand-building or https://…" />{err('target_url')}
              </td></tr>
              <tr><th>Photo</th><td>
                <div class="wpa-photos" role="radiogroup" aria-label="Photo">
                  <label class="wpa-photo"><input type="radio" name="image_id" value="" checked={!v.image_id} /><span class="wpa-photo-none">No photo</span></label>
                  {photos.map((ph) => <label class="wpa-photo"><input type="radio" name="image_id" value={String(ph.id)} checked={v.image_id === ph.id} /><img src={`/media/${ph.k}`} alt="" loading="lazy" /></label>)}
                </div>
                <p class="description">Shown on the homepage card.</p>
              </td></tr>
              <tr><th><label for="so">Show from</label></th><td><input type="date" id="so" name="starts_on" value={v.starts_on ?? ''} />{err('starts_on')}</td></tr>
              <tr><th><label for="eo">Show until</label></th><td><input type="date" id="eo" name="ends_on" value={v.ends_on ?? ''} />{err('ends_on')}<p class="description">Leave both dates empty to show it every day.</p></td></tr>
              <tr><th><label for="sl">Ad link name *</label></th><td><input id="sl" name="slug" value={v.slug} />{err('slug')}<p class="description">Your ad link ends in /go/<b>this-name</b>.</p></td></tr>
              <tr><th>Visibility</th><td><label class="wpa-check"><input type="checkbox" name="visible" checked={!!v.visible} /> Show on the website</label></td></tr>
            </tbody></table>
          </div></div>
          <p><button class="wpa-btn-primary">{id ? 'Update' : 'Add shortcut'}</button></p>
        </form>
        <aside class="wpa-edit-side">
          <Box title="Preview">
            <div class="sc-preview"><strong data-out="heading">{v.heading || 'Your text here'}</strong><span data-out="detail">{v.detail}</span><em data-out="button">{v.button_label || 'Book now'}</em></div>
          </Box>
          {id && <Box title="Delete"><form method="post" action={`/admin/shortcuts/${id}/delete`} data-confirm="Delete this shortcut? Ads using its link will open the homepage instead."><button class="wpa-btn-danger">Delete shortcut</button></form></Box>}
        </aside>
      </div>

    </>
  ), {}, status);
}
const EMPTY: ShortcutInput = { slug: '', heading: '', detail: '', button_label: 'Book now', target_url: '/classes/wheel-throwing', starts_on: null, ends_on: null, visible: 1, image_id: null };
admin.get('/shortcuts/new', (c) => shortcutForm(c, null, EMPTY));
admin.get('/shortcuts/:id{[0-9]+}', async (c) => {
  const s = await getShortcut(c.env, Number(c.req.param('id')));
  return s ? shortcutForm(c, s.id, s) : c.redirect('/admin/shortcuts');
});
async function saveSc(c: any, id: number | null) {
  const { value, errors } = validateShortcut(await c.req.parseBody());
  if (Object.keys(errors).length) return shortcutForm(c, id, value, errors, 400);
  const res = await saveShortcut(c.env, id, value);
  if ('slugTaken' in res) return shortcutForm(c, id, value, { slug: 'Another shortcut already uses this ad link name.' }, 400);
  await audit(c, id ? 'update' : 'create', 'shortcut', res.id, value);
  return c.redirect('/admin/shortcuts?done=saved');
}
admin.post('/shortcuts/new', (c) => saveSc(c, null));
admin.post('/shortcuts/:id{[0-9]+}', (c) => saveSc(c, Number(c.req.param('id'))));
admin.post('/shortcuts/:id{[0-9]+}/delete', async (c) => {
  const id = Number(c.req.param('id'));
  await deleteShortcut(c.env, id);
  await audit(c, 'delete', 'shortcut', id, {});
  return c.redirect('/admin/shortcuts?done=deleted');
});
admin.post('/shortcuts/:id{[0-9]+}/move', async (c) => {
  const f = await c.req.parseBody();
  await moveShortcut(c.env, Number(c.req.param('id')), f.dir === 'up' ? 'up' : 'down');
  return c.redirect('/admin/shortcuts');
});

// ------------------------------------------------------------------ refunds (Square)
type PayRow = { id: number; order_id: number; provider: string; provider_ref: string | null; amount_cents: number; refunded_cents: number; customer: string; description: string; public_id: string };
const payRow = (env: Env, id: number) => env.DB.prepare(
  `SELECT p.id, p.order_id, p.provider, p.provider_ref, p.amount_cents, p.refunded_cents, c.name customer, o.description, o.public_id
     FROM payments p JOIN orders o ON o.id = p.order_id JOIN customers c ON c.id = o.customer_id WHERE p.id = ?`,
).bind(id).first<PayRow>();

const orderBookings = async (env: Env, orderId: number) =>
  (await env.DB.prepare("SELECT id FROM bookings WHERE order_id = ? AND status IN ('confirmed','held')").bind(orderId).all<{ id: number }>()).results.map((r) => r.id);

async function refundForm(c: any, p: PayRow, error?: string, status = 200) {
  const left = p.amount_cents - p.refunded_cents;
  // free Open Studio sessions booked with this order's class codes: shown under "Also cancel the booking" (only while it is ticked)
  const st = await codeState(c.env, await orderBookings(c.env, p.order_id));
  const one = st.sessions.length === 1;
  return page(c, 'Refund payment', 'payments', (
    <>
      <p class="wpa-back"><a href="/admin/payments">← Back to payments</a></p>
      {error && <div class="wpa-notice is-error"><p>{error}</p></div>}
      <div class="wpa-edit"><form class="wpa-edit-main" method="post" action={`/admin/payments/${p.id}/refund`}>
        <div class="wpa-box"><div class="wpa-box-in"><table class="wpa-form-table"><tbody>
          <tr><th>Customer</th><td>{p.customer}</td></tr>
          <tr><th>For</th><td>{p.description}</td></tr>
          <tr><th>Paid by card</th><td>{money(p.amount_cents)}{p.refunded_cents ? ` (already refunded ${money(p.refunded_cents)})` : ''}</td></tr>
          <tr><th><label for="amt">Refund amount *</label></th><td><span class="wpa-money"><input id="amt" name="amount" inputmode="decimal" value={(left / 100).toFixed(2)} /></span><p class="description">Up to {money(left)}. The money goes back to the customer’s card through Square.</p></td></tr>
          <tr><th><label for="why">Reason *</label></th><td><input id="why" name="reason" maxlength={190} placeholder="e.g. Cancelled 3+ weeks before the class" /></td></tr>
          <tr><th>Booking</th><td class="wpa-cancel-cell"><label class="wpa-check"><input type="checkbox" name="cancel" /> Also cancel the booking and free the seat(s)</label>
            {st.sessions.length > 0 && (
              <div class="wpa-free-sessions">
                <input type="hidden" name="sessions_asked" value="1" />
                <input type="hidden" name="sessions" value={st.sessions.map((x) => x.id).join(',')} />
                <p>The customer booked {one ? 'a free session' : 'free sessions'} with this class’s codes:</p>
                <ul class="wpa-sessions">{st.sessions.map((x) => <li><strong>{x.what}</strong> — {formatDate(x.date, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}, {formatTime(x.start_time)} – {formatTime(x.end_time)}</li>)}</ul>
                <label class="wpa-check"><input type="checkbox" name="cancel_sessions" checked /> Also cancel {one ? 'this free session' : 'these free sessions'}</label>
                {st.unused > 0 && <p class="description">The {st.unused} unused {st.unused === 1 ? 'code stops' : 'codes stop'} working.</p>}
              </div>
            )}
          </td></tr>
        </tbody></table></div></div>
        <p><button class="wpa-btn-primary" data-confirm-click="Refund this amount to the customer’s card?">Refund</button></p>
      </form></div>
    </>
  ), {}, status);
}
admin.get('/payments/:id{[0-9]+}/refund', async (c) => {
  const p = await payRow(c.env, Number(c.req.param('id')));
  if (!p || p.provider !== 'square') return c.redirect('/admin/payments');
  return refundForm(c, p);
});
admin.post('/payments/:id{[0-9]+}/refund', async (c) => {
  const { refundPayment, squareReady } = await import('../booking/square');
  const p = await payRow(c.env, Number(c.req.param('id')));
  if (!p || p.provider !== 'square' || !p.provider_ref) return c.redirect('/admin/payments');
  if (c.get('admin').role !== 'owner') return refundForm(c, p, 'Only the studio owner can issue refunds.', 403);
  if (!squareReady(c.env)) return refundForm(c, p, 'Square is not connected yet.', 503);
  const b = await c.req.parseBody();
  const amount = Math.round(Number(String(b.amount ?? '').replace(/[$,\s]/g, '')) * 100);
  const reason = String(b.reason ?? '').trim().slice(0, 190);
  if (!Number.isInteger(amount) || amount <= 0) return refundForm(c, p, 'Enter an amount to refund.', 400);
  if (!reason) return refundForm(c, p, 'Please give a reason (it is kept in the records).', 400);
  // Reserve the amount first so two clicks can never refund more than was paid.
  const reserved = await c.env.DB.prepare('UPDATE payments SET refunded_cents = refunded_cents + ? WHERE id = ? AND refunded_cents + ? <= amount_cents RETURNING refunded_cents')
    .bind(amount, p.id, amount).first<{ refunded_cents: number }>();
  if (!reserved) return refundForm(c, p, 'That is more than is left to refund.', 400);
  let res: Awaited<ReturnType<typeof refundPayment>>;
  try {
    res = await refundPayment(c.env, { idempotencyKey: `refund-${p.id}-${reserved.refunded_cents}`, paymentId: p.provider_ref, amountCents: amount, reason });
  } catch {
    // Square could not be reached. Release the amount; trying again with the same amount can never refund twice.
    res = { ok: false, message: 'Square could not be reached. Check Square to see whether the refund went through before trying again.' } as any;
  }
  if (!res.ok) {
    await c.env.DB.prepare('UPDATE payments SET refunded_cents = refunded_cents - ? WHERE id = ?').bind(amount, p.id).run();
    return refundForm(c, (await payRow(c.env, p.id))!, `Square refused the refund: ${res.message}`, 502);
  }
  const full = reserved.refunded_cents >= p.amount_cents;
  const stmts = [
    c.env.DB.prepare('UPDATE payments SET status = ? WHERE id = ?').bind(full ? 'refunded' : 'part_refunded', p.id),
    c.env.DB.prepare("UPDATE orders SET refunded_cents = refunded_cents + ?, status = CASE WHEN refunded_cents + ? >= paid_cents THEN 'refunded' ELSE 'part_refunded' END WHERE id = ?").bind(amount, amount, p.order_id),
    c.env.DB.prepare('INSERT INTO audit_log (actor, action, entity, entity_id, detail) VALUES (?, ?, ?, ?, ?)').bind(c.get('admin').email, 'refund', 'payment', String(p.id), JSON.stringify({ amount, reason, square: res.refundId })),
  ];
  const cancelAt = b.cancel === 'on'
    ? stmts.push(c.env.DB.prepare("UPDATE bookings SET status = 'cancelled', cancelled_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE order_id = ? AND status IN ('confirmed','held') RETURNING id").bind(p.order_id)) - 1
    : -1;
  const done = await c.env.DB.batch(stmts);
  // the same follow-up as the Cancel button: email, Google Calendar, unused free studio codes switched off
  const cancelled = cancelAt < 0 ? [] : ((done[cancelAt].results ?? []) as { id: number }[]).map((r) => r.id);
  if (cancelled.length) await c.env.DB.batch(afterCancel(c.env, cancelled));
  // free sessions from this class's codes: only when the admin left that box ticked, and only the ones the page showed
  if (cancelled.length && b.cancel_sessions === 'on' && b.sessions_asked === '1') {
    const shown = new Set(String(b.sessions ?? '').split(',').map(Number));
    const st = await codeState(c.env, cancelled);
    const ids = await cancelFreeSessions(c.env, st.sessions.map((x) => x.id).filter((x) => shown.has(x)));
    if (ids.length) await audit(c, 'cancel', 'booking', cancelled[0], { free_sessions_cancelled: ids });
  }
  const me = c.get('admin');
  await securityAlert(c.env, 'owners', `Refund of $${(amount / 100).toFixed(2)} issued`,
    `${me.name} (${me.email}) refunded $${(amount / 100).toFixed(2)} of payment #${p.id} to the customer's card. Reason given: ${reason}`);
  return c.redirect('/admin/payments?done=saved');
});

// ------------------------------------------------------------------ generic sections
registerExtra(admin as any);
registerLaunch(admin as any);
registerCalendar(admin as any);
registerVisual(admin as any); // before registerPages: its /pages/:slug route would also match …/visual
registerPages(admin as any);
registerOps(admin as any);
registerPrinted(admin as any);
registerMail(admin as any);
registerConnections(admin as any);
registerDaysOff(admin as any);
registerSecurity(admin as any);
for (const r of RESOURCES) register(admin as any, r as any);

export default admin;
