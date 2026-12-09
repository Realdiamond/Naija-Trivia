// Google Calendar through "Connect Google Calendar" (sign in with Google) — for the studio and for each instructor.
//
// One Google app for the whole site (GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET, set once). Each person only clicks
// Connect. What we ask Google for, and nothing more:
//   calendar.events                 – add, change, remove and read events (our bookings; other events only as busy times)
//   calendar.calendarlist.readonly  – list the person's calendars so they can choose one
//   openid email                    – show which Google account is connected
// Each person's long-lived token is stored encrypted (AES-GCM, key = Worker secret GOOGLE_TOKEN_KEY).
import type { Env } from '../env';
import { randomToken, sha256Hex } from '../lib/auth';

export const SCOPES = 'openid email https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.calendarlist.readonly';
export const oauthReady = (env: Env) => !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.GOOGLE_TOKEN_KEY);

// Tests point these at a stand-in Google; that is only honoured on a developer's machine, never on preview or production.
const test = (env: Env) => (env.ENVIRONMENT === 'development' && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(env.GOOGLE_TEST_BASE ?? '') ? env.GOOGLE_TEST_BASE! : null);
const AUTH = (env: Env) => (test(env) ? `${test(env)}/auth` : 'https://accounts.google.com/o/oauth2/v2/auth');
const TOKEN = (env: Env) => (test(env) ? `${test(env)}/token` : 'https://oauth2.googleapis.com/token');
const REVOKE = (env: Env) => (test(env) ? `${test(env)}/revoke` : 'https://oauth2.googleapis.com/revoke');
const API = (env: Env) => (test(env) ? `${test(env)}/calendar/v3` : 'https://www.googleapis.com/calendar/v3');

export type Connection = {
  id: number; owner: string; staff_id: number | null; google_email: string; refresh_token_enc: string; calendar_id: string; calendar_name: string;
  block_busy: number; status: 'ok' | 'broken' | 'pending'; last_error: string | null; busy_synced_at: string | null; connected_at: string;
};
/** The sign-in was refused or removed at Google: the person has to connect again. */
export class Disconnected extends Error {}
/** Something the person can be told. Anything else is shown as a general "try again". */
export const SIGNIN_ERRORS = {
  cancelled: 'Nothing was connected, because the Google screen was cancelled.',
  expired: 'This sign-in has expired or was started in another browser. Please start again.',
  failed: 'Google did not complete the sign-in. Please try again.',
  nolasting: 'Google did not give lasting access. Remove this website under “Third-party apps” in your Google Account, then connect again.',
  noscope: 'Calendar access was not ticked on the Google screen. Please connect again and allow it.',
  unreachable: 'Google could not be reached. Try again in a moment.',
} as const;
export type SigninError = keyof typeof SIGNIN_ERRORS;
export class SigninFailed extends Error { constructor(public code: SigninError) { super(code); } }

// ------------------------------------------------------------------ encryption of stored tokens
const b64u = (b: Uint8Array) => { let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
async function tokenKey(env: Env): Promise<CryptoKey> {
  const raw = unb64u(String(env.GOOGLE_TOKEN_KEY ?? '').trim().replace(/=+$/, ''));
  if (raw.length !== 32) throw new Error('GOOGLE_TOKEN_KEY must be 32 random bytes (base64)');
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
/** `bind` ties the sealed value to one connection (its owner key): moved to another row, it no longer opens. */
export async function seal(env: Env, text: string, bind = ''): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(bind) }, await tokenKey(env), new TextEncoder().encode(text)));
  return `v1.${b64u(iv)}.${b64u(ct)}`;
}
export async function unseal(env: Env, sealed: string, bind = ''): Promise<string> {
  const [v, iv, ct] = sealed.split('.');
  if (v !== 'v1' || !iv || !ct) throw new Error('bad sealed value');
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64u(iv), additionalData: new TextEncoder().encode(bind) }, await tokenKey(env), unb64u(ct)));
}

// ------------------------------------------------------------------ signing in
export const redirectUri = (origin: string) => `${origin}/oauth/google/callback`;

/**
 * Starts a sign-in. `nonce` goes into a cookie in the same browser; the callback only accepts the answer when the
 * cookie matches, so nobody can finish a sign-in that was started in another browser.
 */
export async function startAuth(env: Env, origin: string, owner: string, actor: string, linkHash: string | null = null): Promise<{ url: string; nonce: string }> {
  const state = randomToken(), nonce = randomToken(), verifier = randomToken(48);
  const challenge = b64u(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  await env.DB.batch([
    env.DB.prepare('DELETE FROM oauth_states WHERE expires_at < ?').bind(new Date().toISOString()),
    env.DB.prepare('INSERT INTO oauth_states (state_hash, nonce_hash, owner, actor, link_hash, verifier, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(await sha256Hex(state), await sha256Hex(nonce), owner, actor, linkHash, verifier, new Date(Date.now() + 600_000).toISOString()),
  ]);
  const q = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID!, redirect_uri: redirectUri(origin), response_type: 'code', scope: SCOPES,
    access_type: 'offline', prompt: 'consent', include_granted_scopes: 'false', state, code_challenge: challenge, code_challenge_method: 'S256',
  });
  return { url: `${AUTH(env)}?${q}`, nonce };
}

const jwtPayload = (jwt: string): any => { try { return JSON.parse(new TextDecoder().decode(unb64u(jwt.split('.')[1]))); } catch { return {}; } };

/** Finishes a sign-in: checks it was started here, in this browser, swaps the code for tokens and saves the connection. */
export async function finishAuth(env: Env, origin: string, state: string, nonce: string | undefined, code: string): Promise<{ owner: string; email: string; actor: string; linkHash: string | null }> {
  if (!/^[0-9a-f]{64}$/.test(state) || !nonce || !/^[0-9a-f]{64}$/.test(nonce)) throw new SigninFailed('expired');
  // used up only by the browser that started it (state and cookie must both match)
  const row = await env.DB.prepare('DELETE FROM oauth_states WHERE state_hash = ? AND nonce_hash = ? AND expires_at > ? RETURNING owner, actor, link_hash, verifier')
    .bind(await sha256Hex(state), await sha256Hex(nonce), new Date().toISOString()).first<{ owner: string; actor: string; link_hash: string | null; verifier: string }>();
  if (!row) throw new SigninFailed('expired');
  const res = await fetch(TOKEN(env), {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(10_000),
    body: new URLSearchParams({ code, client_id: env.GOOGLE_CLIENT_ID!, client_secret: env.GOOGLE_CLIENT_SECRET!, redirect_uri: redirectUri(origin), grant_type: 'authorization_code', code_verifier: row.verifier }),
  }).catch(() => null);
  if (!res) throw new SigninFailed('unreachable');
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok || !j.access_token) throw new SigninFailed('failed');
  if (!j.refresh_token) throw new SigninFailed('nolasting');
  const granted = String(j.scope ?? '').split(' ');
  if (!granted.includes('https://www.googleapis.com/auth/calendar.events')) throw new SigninFailed('noscope');
  const email = String(jwtPayload(String(j.id_token ?? '')).email ?? '').toLowerCase().slice(0, 200) || 'Google account';
  const staffId = row.owner.startsWith('staff:') ? Number(row.owner.slice(6)) : null;
  // connected through an instructor's link: the owner approves it before any booking goes to that calendar
  const status = row.actor.startsWith('link:') ? 'pending' : 'ok';
  // a different Google account for the same person starts again on that account's main calendar
  await env.DB.prepare(
    `INSERT INTO calendar_connections (owner, staff_id, google_email, refresh_token_enc, block_busy, connected_by, status) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(owner) DO UPDATE SET refresh_token_enc = excluded.refresh_token_enc, status = excluded.status, last_error = NULL, connected_by = excluded.connected_by,
       connected_at = strftime('%Y-%m-%dT%H:%M:%SZ','now'),
       calendar_id = CASE WHEN calendar_connections.google_email = excluded.google_email THEN calendar_connections.calendar_id ELSE 'primary' END,
       calendar_name = CASE WHEN calendar_connections.google_email = excluded.google_email THEN calendar_connections.calendar_name ELSE '' END,
       google_email = excluded.google_email`,
  ).bind(row.owner, staffId, email, await seal(env, j.refresh_token, row.owner), staffId ? 1 : 0, row.actor, status).run();
  if (status === 'pending') {
    await env.DB.prepare("INSERT OR IGNORE INTO outbox (kind, dedupe_key, payload) VALUES ('email', ?, ?)").bind(`cal-pending:${row.owner}:${Date.now()}`,
      JSON.stringify({ template: 'admin.alert', subject: 'A Google Calendar is waiting for your approval', text: `Someone used the connect link and signed in as ${email}. Bookings will only go to that calendar after you approve it under Settings → Google Calendar. If you don’t recognise the address, remove it there.` })).run();
  }
  return { owner: row.owner, email, actor: row.actor, linkHash: row.link_hash };
}

// ------------------------------------------------------------------ talking to Google as a connected person
const tokens = new Map<string, { token: string; exp: number }>();
const cacheKey = (conn: Connection) => `${conn.id}:${conn.refresh_token_enc.slice(-24)}`;

async function markBroken(env: Env, conn: Connection, why: string) {
  tokens.delete(cacheKey(conn));
  await env.DB.batch([
    env.DB.prepare("UPDATE calendar_connections SET status = 'broken', last_error = ? WHERE id = ?").bind(why.slice(0, 200), conn.id),
    env.DB.prepare("INSERT OR IGNORE INTO outbox (kind, dedupe_key, payload) VALUES ('email', ?, ?)").bind(
      `cal-broken:${conn.id}:${conn.google_email}:${new Date().toISOString().slice(0, 10)}`,
      JSON.stringify({ template: 'admin.alert', subject: 'Google Calendar needs reconnecting', text: `The Google Calendar connection for ${conn.google_email} stopped working (${why}). Bookings are safe on the website, but they are not reaching that calendar. Open Settings → Google Calendar and press Reconnect.` }),
    ),
  ]);
}

async function accessToken(env: Env, conn: Connection): Promise<string> {
  const hit = tokens.get(cacheKey(conn));
  if (hit && hit.exp > Date.now() + 60_000) return hit.token;
  const res = await fetch(TOKEN(env), {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(10_000),
    body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID!, client_secret: env.GOOGLE_CLIENT_SECRET!, refresh_token: await unseal(env, conn.refresh_token_enc, conn.owner), grant_type: 'refresh_token' }),
  });
  const j: any = await res.json().catch(() => ({}));
  if (res.status === 400 && j.error === 'invalid_grant') { await markBroken(env, conn, 'access was removed or expired at Google'); throw new Disconnected('disconnected'); }
  if (!res.ok || !j.access_token) throw new Error(`google token ${res.status} ${String(j.error ?? '')}`.slice(0, 120));
  tokens.set(cacheKey(conn), { token: j.access_token, exp: Date.now() + Number(j.expires_in ?? 3600) * 1000 });
  return j.access_token;
}

async function api(env: Env, conn: Connection, path: string, init: RequestInit = {}): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const token = await accessToken(env, conn);
    const res = await fetch(`${API(env)}${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) }, signal: AbortSignal.timeout(12_000) });
    if (res.status === 401 && attempt === 0) { tokens.delete(cacheKey(conn)); continue; } // the short-lived token ended early: get a new one once
    return res;
  }
}

export async function connections(env: Env): Promise<Connection[]> {
  return (await env.DB.prepare('SELECT * FROM calendar_connections ORDER BY (owner = \'studio\') DESC, id').all<Connection>()).results;
}

export type CalendarChoice = { id: string; name: string; primary: boolean };
/** Calendars the person can add events to. */
export async function listCalendars(env: Env, conn: Connection): Promise<CalendarChoice[]> {
  const res = await api(env, conn, '/users/me/calendarList?minAccessRole=writer&maxResults=100&fields=items(id,summary,summaryOverride,primary)');
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`google calendars ${res.status}`);
  return (j.items ?? []).map((x: any) => ({ id: String(x.id), name: String(x.summaryOverride || x.summary || x.id).slice(0, 120), primary: !!x.primary }))
    .sort((a: CalendarChoice, b: CalendarChoice) => Number(b.primary) - Number(a.primary) || a.name.localeCompare(b.name));
}

export type CalEvent = { summary: string; description: string; location: string; date: string; start: string; end: string; tz: string; weeks?: number; privateKey: string };
const events = (conn: Connection) => `/calendars/${encodeURIComponent(conn.calendar_id)}/events`;

/** Adds or updates one booking in the person's calendar. Found by our private key, so retries never create duplicates. */
export async function upsertEvent(env: Env, conn: Connection, ev: CalEvent, existingId: string | null): Promise<string> {
  const body = {
    summary: ev.summary, description: ev.description, location: ev.location,
    start: { dateTime: `${ev.date}T${ev.start}:00`, timeZone: ev.tz }, end: { dateTime: `${ev.date}T${ev.end}:00`, timeZone: ev.tz },
    ...(ev.weeks && ev.weeks > 1 ? { recurrence: [`RRULE:FREQ=WEEKLY;COUNT=${ev.weeks}`] } : {}),
    extendedProperties: { private: { pbt: ev.privateKey } },
  };
  let id = existingId;
  if (!id) {
    const found = await api(env, conn, `${events(conn)}?privateExtendedProperty=${encodeURIComponent(`pbt=${ev.privateKey}`)}&maxResults=1&fields=items(id)`);
    const fj: any = await found.json().catch(() => ({}));
    id = fj.items?.[0]?.id ?? null;
  }
  let res = await api(env, conn, id ? `${events(conn)}/${encodeURIComponent(id)}` : events(conn), { method: id ? 'PUT' : 'POST', body: JSON.stringify(body) });
  if (id && (res.status === 404 || res.status === 410)) res = await api(env, conn, events(conn), { method: 'POST', body: JSON.stringify(body) }); // deleted by hand in Google: add it again
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`google calendar ${res.status} ${String(j.error?.message ?? '')}`.slice(0, 200));
  return String(j.id);
}

export async function deleteEvent(env: Env, conn: Connection, id: string): Promise<void> {
  const res = await api(env, conn, `${events(conn)}/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!res.ok && res.status !== 404 && res.status !== 410) throw new Error(`google calendar delete ${res.status}`);
}

/**
 * When the person is busy in the chosen calendar over the next `days` days: start and end only (titles are never read
 * into our database). Events this website created, events marked "free", cancelled and all-day events are left out.
 */
export async function fetchBusy(env: Env, conn: Connection, days = 60): Promise<{ start: string; end: string }[]> {
  const out: { start: string; end: string }[] = [];
  const q = new URLSearchParams({
    singleEvents: 'true', orderBy: 'startTime', maxResults: '2500', timeMin: new Date().toISOString(), timeMax: new Date(Date.now() + days * 86400_000).toISOString(),
    fields: 'nextPageToken,items(status,transparency,start/dateTime,end/dateTime,extendedProperties/private/pbt)',
  });
  for (let page = 0, token = ''; page < 4; page++) {
    if (token) q.set('pageToken', token);
    const res = await api(env, conn, `${events(conn)}?${q}`);
    const j: any = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`google busy ${res.status}`);
    for (const e of j.items ?? []) {
      if (e.status === 'cancelled' || e.transparency === 'transparent' || e.extendedProperties?.private?.pbt) continue;
      const s = Date.parse(e.start?.dateTime ?? ''), en = Date.parse(e.end?.dateTime ?? '');
      if (Number.isFinite(s) && Number.isFinite(en) && en > s) out.push({ start: new Date(s).toISOString(), end: new Date(en).toISOString() });
    }
    token = j.nextPageToken ?? '';
    if (!token) break;
  }
  return out;
}

/** Timer job: refresh busy times for every connection that blocks bookable times (each at most every 10 minutes). */
export async function refreshBusy(env: Env) {
  if (!oauthReady(env)) return;
  const due = new Date(Date.now() - 10 * 60_000).toISOString();
  const { results } = await env.DB.prepare("SELECT * FROM calendar_connections WHERE status = 'ok' AND block_busy = 1 AND (busy_synced_at IS NULL OR busy_synced_at < ?) ORDER BY busy_synced_at LIMIT 5").bind(due).all<Connection>();
  for (const conn of results) {
    try { await syncBusy(env, conn); } catch (e) { if (!(e instanceof Disconnected)) console.log(JSON.stringify({ event: 'busy_sync_failed', connection: conn.id, error: String((e as Error).message).slice(0, 120) })); }
  }
}
export async function syncBusy(env: Env, conn: Connection) {
  const busy = await fetchBusy(env, conn);
  const stmts = [env.DB.prepare('DELETE FROM calendar_busy WHERE connection_id = ?').bind(conn.id)];
  for (let i = 0; i < busy.length; i += 30) { // 30 rows × 3 values: under the database's 100-values limit
    const chunk = busy.slice(i, i + 30);
    stmts.push(env.DB.prepare(`INSERT INTO calendar_busy (connection_id, start_utc, end_utc) VALUES ${chunk.map(() => '(?, ?, ?)').join(', ')}`).bind(...chunk.flatMap((b) => [conn.id, b.start, b.end])));
  }
  stmts.push(env.DB.prepare("UPDATE calendar_connections SET busy_synced_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ?").bind(conn.id));
  await env.DB.batch(stmts);
}

/**
 * Busy times that block one service on one date. A time is blocked only when every instructor of the service has a
 * connected calendar that blocks times and is busy then; a service without instructors follows the studio calendar.
 * Returns a test: (startUtcMs, endUtcMs) → blocked?
 */
export async function busyCheck(env: Env, serviceId: number, fromUtc: string, toUtc: string): Promise<(s: number, e: number) => boolean> {
  const { results: staff } = await env.DB.prepare('SELECT staff_id FROM service_staff WHERE service_id = ?').bind(serviceId).all<{ staff_id: number }>();
  const owners = staff.length ? staff.map((x) => `staff:${x.staff_id}`) : ['studio'];
  const { results: conns } = await env.DB.prepare(`SELECT id, owner FROM calendar_connections WHERE status = 'ok' AND block_busy = 1 AND owner IN (${owners.map(() => '?').join(',')})`).bind(...owners).all<{ id: number; owner: string }>();
  if (conns.length < owners.length) return () => false; // someone is not connected, so we cannot know they are busy
  const { results: busy } = await env.DB.prepare(`SELECT connection_id c, start_utc s, end_utc e FROM calendar_busy WHERE connection_id IN (${conns.map(() => '?').join(',')}) AND start_utc < ? AND end_utc > ?`)
    .bind(...conns.map((x) => x.id), toUtc, fromUtc).all<{ c: number; s: string; e: string }>();
  const by = new Map<number, [number, number][]>();
  for (const b of busy) { const a = by.get(b.c) ?? []; a.push([Date.parse(b.s), Date.parse(b.e)]); by.set(b.c, a); }
  return (s, e) => conns.every((c) => (by.get(c.id) ?? []).some(([bs, be]) => bs < e && be > s));
}

/** Disconnect: Google is told to forget the access, and the connection is removed here. Events already added stay. */
export async function disconnect(env: Env, conn: Connection) {
  try {
    const token = await unseal(env, conn.refresh_token_enc, conn.owner);
    await fetch(REVOKE(env), { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token }), signal: AbortSignal.timeout(8000) });
  } catch { /* already gone at Google, or unreachable: still remove it here */ }
  tokens.delete(cacheKey(conn));
  await env.DB.prepare('DELETE FROM calendar_connections WHERE id = ?').bind(conn.id).run();
}

/** After connecting (or reconnecting): put every upcoming confirmed booking into the calendars again. */
export async function resyncUpcoming(env: Env, today: string) {
  const stamp = Date.now();
  await env.DB.prepare(
    `INSERT OR IGNORE INTO outbox (kind, dedupe_key, payload)
     SELECT 'gcal_upsert', 'gcal-resync:' || b.id || ':' || ?, json_object('bookingId', b.id) FROM bookings b
      WHERE b.status = 'confirmed' AND (b.date >= ? OR (b.cohort_id IS NOT NULL AND date(b.date, '+' || (7 * 12) || ' days') >= ?)) LIMIT 800`,
  ).bind(stamp, today, today).run();
}
