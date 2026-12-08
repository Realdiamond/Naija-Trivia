// Keeping an eye on the site (signs 2 and 3 of docs/SECURITY-5-SIGNS.md):
//  - security alerts emailed to the owners (new admin, lock-outs, exports, 2-step switched off, ...)
//  - errors and slow pages counted per hour, the scheduled job's last run, and an email when something is wrong.
// Nothing here stores personal data: paths only (no query strings), short error messages, counts.
import type { Env } from '../env';

const iso = (ms = Date.now()) => new Date(ms).toISOString().slice(0, 19) + 'Z';
const hourOf = (ms = Date.now()) => new Date(ms).toISOString().slice(0, 13);

/**
 * True at most once per `seconds` for a given name (e.g. "alert:lockout:someone@x"), so alerts never flood.
 * The check and the update are one statement, so two requests at the same moment cannot both win.
 */
export async function onceEvery(env: Env, name: string, seconds: number): Promise<boolean> {
  const now = iso(), cutoff = iso(Date.now() - seconds * 1000);
  const row = await env.DB.prepare(
    `INSERT INTO site_state (name, value, updated_at) VALUES (?, '1', ?)
     ON CONFLICT(name) DO UPDATE SET value = '1', updated_at = excluded.updated_at WHERE site_state.updated_at < ?
     RETURNING name`,
  ).bind(name, now, cutoff).first();
  return !!row;
}

export async function setState(env: Env, name: string, value: string) {
  await env.DB.prepare('INSERT INTO site_state (name, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
    .bind(name, value, iso()).run();
}
export async function getState(env: Env, name: string): Promise<{ value: string; updated_at: string } | null> {
  return env.DB.prepare('SELECT value, updated_at FROM site_state WHERE name = ?').bind(name).first<{ value: string; updated_at: string }>();
}

const isEmail = (s: string) => /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(s);

/** Everyone who should hear about a security event: every owner, and the studio's own address. */
export async function ownerEmails(env: Env): Promise<string[]> {
  const owners = (await env.DB.prepare("SELECT email FROM admin_users WHERE role = 'owner'").all<{ email: string }>()).results.map((r) => r.email);
  const studio = await env.DB.prepare("SELECT value FROM settings WHERE key = 'studio'").first<{ value: string }>().catch(() => null);
  let studioEmail = '';
  try { studioEmail = String(JSON.parse(studio?.value ?? '{}').email ?? ''); } catch { /* ignore */ }
  const all = [...owners, studioEmail].map((e) => e.trim().toLowerCase()).filter(isEmail);
  return [...new Set(all)];
}

/**
 * Queues a short notice email ("admin.alert"). `to` is 'owners' (every owner + the studio address) or a list of
 * admin addresses. Emails go through the normal queue, so they are retried and show in the Email log.
 */
export async function securityAlert(env: Env, to: 'owners' | string[], subject: string, text: string) {
  const list = to === 'owners' ? await ownerEmails(env) : [...new Set(to.map((e) => e.trim().toLowerCase()).filter(isEmail))];
  if (!list.length) return;
  const id = crypto.randomUUID();
  await env.DB.batch(list.map((addr, i) => env.DB.prepare("INSERT OR IGNORE INTO outbox (kind, dedupe_key, payload) VALUES ('email', ?, ?)")
    .bind(`alert:${id}:${i}`, JSON.stringify({ template: 'admin.alert', to: addr, subject: subject.slice(0, 150), text: text.slice(0, 2000) }))));
}

/**
 * A path that is safe to store, show and email: order links and anything that looks like a token or a long id
 * (calendar connect links, setup links, ...) is replaced, so a secret link never ends up in a log or an inbox.
 */
export function safePath(path: string): string {
  return path
    .replace(/^\/order\/[^/]+/, '/order/:id')
    .replace(/^\/api\/orders\/[^/]+/, '/api/orders/:id')
    .split('/').map((seg) => (seg.length >= 16 && /^[A-Za-z0-9_.~%-]+$/.test(seg) && /\d/.test(seg) ? ':token' : seg)).join('/')
    .slice(0, 200);
}

/** Counts an unhandled error or a slow page in this hour's row. Never throws. */
export async function noteProblem(env: Env, kind: 'error' | 'slow', path: string, detail: string) {
  try {
    const p = safePath(path);
    await env.DB.prepare(
      `INSERT INTO site_health (hour, kind, n, last_path, last_detail, last_at) VALUES (?, ?, 1, ?, ?, ?)
       ON CONFLICT(hour, kind) DO UPDATE SET n = n + 1, last_path = excluded.last_path, last_detail = excluded.last_detail, last_at = excluded.last_at`,
    ).bind(hourOf(), kind, p, detail.slice(0, 300), iso()).run();
  } catch { /* the database itself may be what is failing */ }
}

export type Health = {
  errors24: number; slow24: number; errors1: number;
  lastError: { path: string; detail: string; at: string } | null;
  cronLastRun: string | null; cronLate: boolean;
};

/** For the dashboard: the last 24 hours, and whether the scheduled job is running. */
export async function siteHealth(env: Env): Promise<Health> {
  const since = hourOf(Date.now() - 24 * 3600_000), prev = hourOf(Date.now() - 3600_000);
  const rows = (await env.DB.prepare('SELECT hour, kind, n, last_path, last_detail, last_at FROM site_health WHERE hour >= ? ORDER BY hour DESC')
    .bind(since).all<{ hour: string; kind: string; n: number; last_path: string; last_detail: string; last_at: string }>().catch(() => ({ results: [] as any[] }))).results;
  const err = rows.filter((r) => r.kind === 'error');
  const cron = await getState(env, 'cron_last_run').catch(() => null);
  const last = err.sort((a, b) => String(b.last_at).localeCompare(String(a.last_at)))[0];
  return {
    errors24: err.reduce((s, r) => s + r.n, 0),
    slow24: rows.filter((r) => r.kind === 'slow').reduce((s, r) => s + r.n, 0),
    errors1: err.filter((r) => r.hour >= prev).reduce((s, r) => s + r.n, 0),
    lastError: last ? { path: last.last_path, detail: last.last_detail, at: last.last_at } : null,
    cronLastRun: cron?.updated_at ?? null,
    // the job runs every 5 minutes; 20 minutes without it means it has stopped
    cronLate: !cron || Date.now() - Date.parse(cron.updated_at) > 20 * 60_000,
  };
}

/** Scheduled job step: records that the job ran, emails the owners if errors pile up, tidies old rows. */
export async function watchHealth(env: Env) {
  await setState(env, 'cron_last_run', iso());
  const h = await siteHealth(env);
  if (h.errors1 >= 10 && (await onceEvery(env, 'alert:errors', 6 * 3600))) {
    await securityAlert(env, 'owners', 'The website is showing errors',
      `The website had ${h.errors1} errors in the last hour or two (the latest on ${h.lastError?.path ?? 'a page'}). Visitors may be seeing "Something went wrong". The details are on the admin dashboard under "Website health & security". Please let your web developer know. This email is sent at most every 6 hours.`);
  }
  const slowRecent = (await env.DB.prepare("SELECT COALESCE(SUM(n),0) n FROM site_health WHERE kind = 'slow' AND hour >= ?").bind(hourOf(Date.now() - 3600_000)).first<{ n: number }>())?.n ?? 0;
  if (slowRecent >= 30 && (await onceEvery(env, 'alert:slow', 12 * 3600))) {
    await securityAlert(env, 'owners', 'The website is running slowly',
      `${slowRecent} pages took more than 4 seconds in the last hour or two. That can be a busy moment, a problem at the hosting company, or someone hammering the site. Please let your web developer know if it continues.`);
  }
  const cutoff = iso(Date.now() - 30 * 86400_000);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM site_health WHERE hour < ?').bind(hourOf(Date.now() - 30 * 86400_000)),
    env.DB.prepare('DELETE FROM login_challenges WHERE expires_at < ?').bind(iso()),
    env.DB.prepare('DELETE FROM admin_devices WHERE last_seen_at < ?').bind(iso(Date.now() - 365 * 86400_000)),
    env.DB.prepare("DELETE FROM site_state WHERE name LIKE 'alert:%' AND updated_at < ?").bind(cutoff),
  ]);
}
