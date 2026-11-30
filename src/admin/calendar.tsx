// Admin → Settings → Google Calendar: connect the studio's calendar and each instructor's calendar with
// "Connect Google Calendar" (sign in with Google), choose which calendar bookings go into, block busy times,
// disconnect, and make a one-time link an instructor can use to connect their own calendar.
// Also the public side of it: the Google sign-in answer (/oauth/google/callback) and the instructor link pages.
import type { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { Env } from '../env';
import { randomToken, sha256Hex, type AdminUser } from '../lib/auth';
import { clientIp, rateLimited, sameOrigin } from '../lib/security';
import { todayIn } from '../lib/format';
import {
  Disconnected, SIGNIN_ERRORS, SigninFailed, connections, disconnect, finishAuth, listCalendars, oauthReady, redirectUri, resyncUpcoming, startAuth, syncBusy,
  type CalendarChoice, type Connection, type SigninError,
} from '../notify/gconnect';
import { gcalReady } from '../notify/gcal';
import { audit } from './crud';
import { Box, LoginShell, Pill, Shell } from './shell';

type Ctx = { Bindings: Env; Variables: { admin: AdminUser } };
const html = (c: any, node: any, status = 200) => c.html('<!doctype html>' + node, status);
const OAUTH_COOKIE = '__Host-pbt_oauth';
const origin = (c: any) => new URL(c.req.url).origin;
const setNonce = (c: any, nonce: string) => setCookie(c, OAUTH_COOKIE, nonce, { path: '/', secure: true, httpOnly: true, sameSite: 'Lax', maxAge: 600 });
const FLASH: Record<string, string> = {
  connected: 'Google Calendar connected. Upcoming bookings are being added to it now.', saved: 'Saved.', disconnected: 'Disconnected. Events already in the calendar stay there.',
  approved: 'Approved. Their upcoming classes are being added to their calendar now.',
};
const PAGE = '/admin/google-calendar';

export function registerCalendar(admin: Hono<Ctx>) {
  // Only the studio owner sees or changes calendar connections (they show people's Google addresses).
  const ownerOnly = (c: any) => (c.get('admin').role === 'owner' ? null : c.text('Only the studio owner can manage calendar connections.', 403));
  const knownOwner = async (env: Env, key: string) => key === 'studio' || (/^staff:\d+$/.test(key) && !!(await env.DB.prepare('SELECT 1 FROM staff WHERE id = ? AND active = 1').bind(Number(key.slice(6))).first()));

  /** The page. `fresh` carries a just-made one-time link: it is shown once in this answer and never put in an address. */
  const render = async (c: any, fresh?: { staffId: number; link: string }) => {
    const env = c.env as Env;
    const [conns, staff] = await Promise.all([
      oauthReady(env) ? connections(env) : Promise.resolve([] as Connection[]),
      env.DB.prepare('SELECT id, name FROM staff WHERE active = 1 ORDER BY id').all<{ id: number; name: string }>().then((r) => r.results),
    ]);
    // the calendar lists come from Google; a slow or failing answer never breaks this page
    const choices = new Map<number, CalendarChoice[]>();
    await Promise.all(conns.filter((x) => x.status === 'ok').map(async (x) => {
      try { choices.set(x.id, await listCalendars(env, x)); } catch (e) { if (e instanceof Disconnected) x.status = 'broken'; }
    }));
    const errCode = String(c.req.query('err') ?? '') as SigninError;
    const card = (ownerKey: string, title: string, sub: string) => {
      const conn = conns.find((x) => x.owner === ownerKey);
      const list = conn ? choices.get(conn.id) : undefined;
      const staffId = ownerKey.startsWith('staff:') ? ownerKey.slice(6) : '';
      const connectForm = (label: string) => <form method="post" action={`${PAGE}/connect`}><input type="hidden" name="owner" value={ownerKey} /><button class="wpa-btn-primary">{label}</button></form>;
      const removeForm = (label: string, ask: string) => <form method="post" action={`${PAGE}/disconnect`} data-confirm={ask}><input type="hidden" name="id" value={String(conn!.id)} /><button class="wpa-btn-secondary">{label}</button></form>;
      return (
        <Box title={title}>
          <p class="description" style="margin-top:0">{sub}</p>
          {!conn && (
            <div class="wpa-cal-row">
              <Pill tone="grey">Not connected</Pill>
              {oauthReady(env) && connectForm('Connect Google Calendar')}
              {oauthReady(env) && staffId && <form method="post" action={`${PAGE}/link`}><input type="hidden" name="staff_id" value={staffId} /><button class="wpa-btn-secondary">Make a link they can use</button></form>}
            </div>
          )}
          {conn && conn.status === 'pending' && (
            <>
              <div class="wpa-cal-row"><Pill tone="amber">Waiting for your approval</Pill><strong>{conn.google_email}</strong></div>
              <p class="description">Someone used the link and signed in with this Google account. Approve it only if this is {title}’s own address — their bookings will then go to that calendar.</p>
              <div class="wpa-cal-row">
                <form method="post" action={`${PAGE}/approve`}><input type="hidden" name="id" value={String(conn.id)} /><button class="wpa-btn-primary">Approve</button></form>
                {removeForm('Remove', `Remove ${conn.google_email}? Nothing has been sent to that calendar.`)}
              </div>
            </>
          )}
          {conn && conn.status !== 'pending' && (
            <>
              <div class="wpa-cal-row">
                {conn.status === 'ok' ? <Pill tone="green">Connected</Pill> : <Pill tone="red">Needs reconnecting</Pill>}
                <strong>{conn.google_email}</strong>
                {conn.status !== 'ok' && connectForm('Reconnect')}
                {removeForm('Disconnect', `Disconnect ${conn.google_email}? Bookings will stop going to this calendar. Events already there stay.`)}
              </div>
              {conn.status !== 'ok' && <p class="description">Google stopped accepting this connection. Press Reconnect and sign in again; bookings made in the meantime are added then.</p>}
              {conn.status === 'ok' && (
                <form method="post" action={`${PAGE}/save`} class="wpa-cal-form">
                  <input type="hidden" name="id" value={String(conn.id)} />
                  <label>Put bookings in
                    <select name="calendar_id">
                      {(list ?? [{ id: conn.calendar_id, name: conn.calendar_name || (conn.calendar_id === 'primary' ? 'Main calendar' : conn.calendar_id), primary: conn.calendar_id === 'primary' }]).map((x) => (
                        <option value={x.id} selected={x.id === conn.calendar_id || (x.primary && conn.calendar_id === 'primary')}>{x.name}{x.primary ? ' (main calendar)' : ''}</option>
                      ))}
                    </select>
                  </label>
                  <label class="wpa-check"><input type="checkbox" name="block_busy" checked={!!conn.block_busy} /> Don’t offer bookable times when this calendar is busy</label>
                  <p class="description">Only start and end times are read for this, never what the event is. All-day events and events marked “Free” don’t block anything.{conn.block_busy && conn.busy_synced_at ? ` Last checked ${conn.busy_synced_at.slice(0, 16).replace('T', ' ')} UTC.` : ''}</p>
                  <p><button class="wpa-btn-primary">Save</button></p>
                </form>
              )}
            </>
          )}
          {fresh && String(fresh.staffId) === staffId && (
            <div class="wpa-notice is-info"><p><strong>Send this link to {title}.</strong> It works once, for 7 days, and is shown only now. They open it, press Connect and sign in to their own Google account. You then approve it here.</p>
              <p><input type="text" readonly value={fresh.link} style="width:100%" data-select-all /></p></div>
          )}
        </Box>
      );
    };
    return html(c, (
      <Shell title="Google Calendar" user={c.get('admin')} active="calendar-connect" flash={FLASH[c.req.query('done') ?? '']}>
        {SIGNIN_ERRORS[errCode] && <div class="wpa-notice is-error"><p>{SIGNIN_ERRORS[errCode]}</p></div>}
        <p class="wpa-intro">Bookings are added to Google Calendar by themselves. Connect the studio’s calendar, and each instructor can connect their own so their classes also appear in it.</p>
        {!oauthReady(env) && (
          <div class="wpa-notice is-info"><p><strong>Waiting for the Google keys.</strong> The Connect buttons appear as soon as the site’s Google Client ID and Secret are added (a one-time step for the developer — see docs/GO-LIVE.md).{gcalReady(env) ? ' Until then the older shared-calendar connection keeps working.' : ''}</p></div>
        )}
        {card('studio', 'Studio calendar', 'Every booking goes here, with the customer’s details.')}
        <h2 class="wpa-h2">Instructors</h2>
        {staff.map((s) => card(`staff:${s.id}`, s.name, 'The classes they teach: what, when and the customer’s first name.'))}
        {oauthReady(env) && <p class="description">The address to enter in Google Cloud as an “Authorised redirect URI” for this site: <code>{redirectUri(origin(c))}</code></p>}
      </Shell>
    ));
  };

  admin.get('/google-calendar', async (c) => ownerOnly(c) ?? render(c));

  admin.post('/google-calendar/connect', async (c) => {
    const no = ownerOnly(c); if (no) return no;
    if (!oauthReady(c.env)) return c.redirect(PAGE);
    const key = String((await c.req.parseBody()).owner ?? '');
    if (!(await knownOwner(c.env, key))) return c.redirect(PAGE);
    const { url, nonce } = await startAuth(c.env, origin(c), key, `admin:${c.get('admin').email}`);
    setNonce(c, nonce);
    // a page that moves on by itself (not a redirect), so the site's form rules allow leaving for Google
    return c.html('<!doctype html>' + <MoveOn to={url} title="Opening Google…" text="You’ll choose your Google account on the next screen." />);
  });

  admin.post('/google-calendar/save', async (c) => {
    const no = ownerOnly(c); if (no) return no;
    const b = await c.req.parseBody();
    const conn = (await connections(c.env)).find((x) => x.id === Number(b.id) && x.status === 'ok');
    if (!conn) return c.redirect(PAGE);
    // the calendar must be one Google lists for this person
    let list: CalendarChoice[] = [];
    try { list = await listCalendars(c.env, conn); } catch { return c.redirect(`${PAGE}?err=unreachable`); }
    const pick = list.find((x) => x.id === String(b.calendar_id ?? '')) ?? list.find((x) => x.primary);
    if (!pick || pick.id === '.' || pick.id === '..') return c.redirect(PAGE);
    const block = b.block_busy === 'on' ? 1 : 0;
    const moved = pick.id !== conn.calendar_id && !(pick.primary && conn.calendar_id === 'primary');
    await c.env.DB.batch([
      c.env.DB.prepare('UPDATE calendar_connections SET calendar_id = ?, calendar_name = ?, block_busy = ?, busy_synced_at = NULL WHERE id = ?').bind(pick.id, pick.name, block, conn.id),
      ...(moved ? [c.env.DB.prepare('DELETE FROM calendar_events WHERE connection_id = ?').bind(conn.id)] : []), // a different calendar: add the bookings there
      ...(block ? [] : [c.env.DB.prepare('DELETE FROM calendar_busy WHERE connection_id = ?').bind(conn.id)]),
    ]);
    if (block) { try { await syncBusy(c.env, { ...conn, calendar_id: pick.id }); } catch { /* the timer tries again */ } }
    if (moved) await resyncUpcoming(c.env, todayIn(c.env.TIMEZONE));
    await audit(c, 'update', 'calendar_connection', conn.id, { calendar: pick.name, block_busy: block });
    return c.redirect(`${PAGE}?done=saved`);
  });

  // The owner confirms that the Google account an instructor connected through a link is really theirs.
  admin.post('/google-calendar/approve', async (c) => {
    const no = ownerOnly(c); if (no) return no;
    const id = Number((await c.req.parseBody()).id);
    const row = await c.env.DB.prepare("UPDATE calendar_connections SET status = 'ok' WHERE id = ? AND status = 'pending' RETURNING id").bind(id).first();
    if (!row) return c.redirect(PAGE);
    const conn = (await connections(c.env)).find((x) => x.id === id);
    if (conn?.block_busy) { try { await syncBusy(c.env, conn); } catch { /* the timer tries again */ } }
    await resyncUpcoming(c.env, todayIn(c.env.TIMEZONE));
    await audit(c, 'approve', 'calendar_connection', id, { google: conn?.google_email });
    return c.redirect(`${PAGE}?done=approved`);
  });

  admin.post('/google-calendar/disconnect', async (c) => {
    const no = ownerOnly(c); if (no) return no;
    const id = Number((await c.req.parseBody()).id);
    const conn = (await connections(c.env)).find((x) => x.id === id);
    if (conn) { await disconnect(c.env, conn); await audit(c, 'delete', 'calendar_connection', conn.id, { owner: conn.owner }); }
    return c.redirect(`${PAGE}?done=disconnected`);
  });

  // One-time link for an instructor without an admin login. Shown once in this answer; only its hash is stored.
  admin.post('/google-calendar/link', async (c) => {
    const no = ownerOnly(c); if (no) return no;
    const staffId = Number((await c.req.parseBody()).staff_id);
    if (!oauthReady(c.env) || !(await knownOwner(c.env, `staff:${staffId}`))) return c.redirect(PAGE);
    const token = randomToken();
    await c.env.DB.batch([
      c.env.DB.prepare('DELETE FROM calendar_links WHERE staff_id = ? OR expires_at < ?').bind(staffId, new Date().toISOString()),
      c.env.DB.prepare('INSERT INTO calendar_links (token_hash, staff_id, expires_at, created_by) VALUES (?, ?, ?, ?)').bind(await sha256Hex(token), staffId, new Date(Date.now() + 7 * 86400_000).toISOString(), c.get('admin').email),
    ]);
    await audit(c, 'create', 'calendar_link', staffId, {});
    return render(c, { staffId, link: `${origin(c)}/calendar/connect/${token}` });
  });
}

// ------------------------------------------------------------------ public side
const Note = ({ title, children }: { title: string; children: any }) => <LoginShell title={title}><h1 class="wpa-login-title">{title}</h1>{children}</LoginShell>;
/** A page that moves on by itself. Used when leaving for Google and when Google sends the person back: the browser
 *  then treats the next page as opened from our own site, so the admin stays signed in. `to` is always built here. */
const MoveOn = ({ to, title, text }: { to: string; title: string; text: string }) => (
  <html lang="en-CA"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><meta name="robots" content="noindex, nofollow" />
    <meta http-equiv="refresh" content={`0;url=${to}`} /><title>{title}</title><link rel="stylesheet" href="/admin.css" /></head>
    <body class="wpa-login"><div class="wpa-login-box"><h1>{title}</h1><p>{text}</p><p><a class="wpa-btn-primary" href={to}>Continue</a></p></div></body></html>
);

export function registerCalendarPublic(app: Hono<{ Bindings: Env }>) {
  const noStore = (c: any) => { c.header('Cache-Control', 'no-store'); c.header('X-Robots-Tag', 'noindex, nofollow'); c.header('Referrer-Policy', 'no-referrer'); };
  const linkPage = (c: any, title: string, msg: string, status: number) => c.html('<!doctype html>' + <Note title={title}><div class="wpa-login-msg is-error">{msg}</div></Note>, status);
  const validLink = async (env: Env, token: string) => env.DB.prepare('SELECT l.staff_id, s.name FROM calendar_links l JOIN staff s ON s.id = l.staff_id AND s.active = 1 WHERE l.token_hash = ? AND l.used_at IS NULL AND l.expires_at > ?')
    .bind(await sha256Hex(token), new Date().toISOString()).first<{ staff_id: number; name: string }>();

  // Google sends the person back here.
  app.get('/oauth/google/callback', async (c) => {
    noStore(c);
    if (!oauthReady(c.env)) return c.notFound();
    if (await rateLimited(c.env, `oauthcb:${clientIp(c.req.raw)}`, 30, 600)) return c.text('Too many tries. Wait a few minutes.', 429);
    const nonce = getCookie(c, OAUTH_COOKIE);
    const state = String(c.req.query('state') ?? ''), code = String(c.req.query('code') ?? '');
    // was this started from the admin or from an instructor's link? (read only — only finishAuth uses a sign-in up)
    const peek = /^[0-9a-f]{64}$/.test(state) ? await c.env.DB.prepare('SELECT actor FROM oauth_states WHERE state_hash = ?').bind(await sha256Hex(state)).first<{ actor: string }>() : null;
    const fromAdmin = !peek || peek.actor.startsWith('admin:');
    const back = (err: SigninError) => c.html('<!doctype html>' + (fromAdmin
      ? <MoveOn to={`${PAGE}?err=${err}`} title="Not connected" text={SIGNIN_ERRORS[err]} />
      : <Note title="Not connected"><div class="wpa-login-msg is-error">{SIGNIN_ERRORS[err]}</div><p class="wpa-login-alt">Ask the studio for a new link to try again.</p></Note>), 400);
    if (c.req.query('error') || !code) return back(c.req.query('error') === 'access_denied' ? 'cancelled' : 'failed');
    try {
      const done = await finishAuth(c.env, origin(c), state, nonce, code);
      deleteCookie(c, OAUTH_COOKIE, { path: '/', secure: true });
      await c.env.DB.prepare('INSERT INTO audit_log (actor, action, entity, entity_id, detail) VALUES (?, ?, ?, ?, ?)').bind(done.actor, 'connect', 'calendar_connection', done.owner, JSON.stringify({ google: done.email })).run();
      if (done.actor.startsWith('admin:')) {
        const conn = (await connections(c.env)).find((x) => x.owner === done.owner);
        if (conn?.block_busy) { try { await syncBusy(c.env, conn); } catch { /* the timer tries again */ } }
        await resyncUpcoming(c.env, todayIn(c.env.TIMEZONE));
        return c.html('<!doctype html>' + <MoveOn to={`${PAGE}?done=connected`} title="Connected" text={`Google Calendar is connected (${done.email}).`} />);
      }
      return c.html('<!doctype html>' + (
        <Note title="Almost done">
          <p class="wpa-login-intro">Thank you. You signed in as <strong>{done.email}</strong>. As soon as the studio approves it, the classes you teach will appear in that Google Calendar. You can close this page.</p>
          <p class="description">To stop this at any time, ask the studio, or remove “Pottery by Tolu” under Third-party apps in your Google Account.</p>
        </Note>
      ));
    } catch (e) {
      if (!(e instanceof SigninFailed)) console.log(JSON.stringify({ event: 'google_signin_failed', error: String((e as Error)?.message ?? e).slice(0, 160) }));
      return back(e instanceof SigninFailed ? e.code : 'failed');
    }
  });

  // An instructor opens the one-time link the owner sent.
  app.get('/calendar/connect/:token{[0-9a-f]{64}}', async (c) => {
    noStore(c);
    if (!oauthReady(c.env) || (await rateLimited(c.env, `callink:${clientIp(c.req.raw)}`, 30, 600))) return linkPage(c, 'Link not available', 'This link can’t be used right now. Ask the studio for a new one.', 404);
    const link = await validLink(c.env, c.req.param('token'));
    if (!link) return linkPage(c, 'Link expired', 'This link has expired or was already used. Ask the studio for a new one.', 404);
    return c.html('<!doctype html>' + (
      <Note title="Connect your Google Calendar">
        <p class="wpa-login-intro">Hi {link.name.split(' ')[0]}. Connect your Google Calendar so the classes you teach at Pottery by Tolu appear in it by themselves.</p>
        <ul class="wpa-login-list">
          <li>We add, update and remove <strong>only the studio’s bookings</strong>.</li>
          <li>We look at <strong>when</strong> you are busy so those times aren’t offered to customers — never what your events are.</li>
          <li>You can disconnect at any time.</li>
        </ul>
        <form class="wpa-login-form" method="post" action={`/calendar/connect/${c.req.param('token')}`}><button class="wpa-btn-primary wpa-btn-block">Connect Google Calendar</button></form>
        <p class="description">This link works once. Sign in with your own Google account on the next screen.</p>
      </Note>
    ));
  });
  app.post('/calendar/connect/:token{[0-9a-f]{64}}', async (c) => {
    noStore(c);
    if (!sameOrigin(c.req.raw) || !oauthReady(c.env)) return c.text('Forbidden', 403);
    if (await rateLimited(c.env, `callink:${clientIp(c.req.raw)}`, 30, 600)) return c.text('Too many tries. Wait a few minutes.', 429);
    const hash = await sha256Hex(c.req.param('token'));
    // used up right here, in one step, so a link can never start two sign-ins
    const link = await c.env.DB.prepare(
      "UPDATE calendar_links SET used_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE token_hash = ? AND used_at IS NULL AND expires_at > ? AND staff_id IN (SELECT id FROM staff WHERE active = 1) RETURNING staff_id",
    ).bind(hash, new Date().toISOString()).first<{ staff_id: number }>();
    if (!link) return linkPage(c, 'Link expired', 'This link has expired or was already used. Ask the studio for a new one.', 404);
    const { url, nonce } = await startAuth(c.env, origin(c), `staff:${link.staff_id}`, `link:${link.staff_id}`, hash);
    setNonce(c, nonce);
    return c.html('<!doctype html>' + <MoveOn to={url} title="Opening Google…" text="You’ll choose your Google account on the next screen." />);
  });
}
