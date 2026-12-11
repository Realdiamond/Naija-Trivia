// Read-only queries for the public class, event and open-studio pages.
import type { Env } from '../env';
import { todayIn } from '../lib/format';
import type { CohortCard } from './content';

export type ServiceRow = {
  id: number; slug: string; name: string; kind: string; level: string; price_cents: number;
  deposit_percent: number; duration_minutes: number; capacity: number; page_slug: string | null;
};
export type Window = { service_id: number; weekday: number; start_time: string; end_time: string };
export type StaffRow = { id: number; name: string; bio: string; photo_key: string | null };
export type EventRow = {
  id: number; slug: string; name: string; family: string; price_cents: number; deposit_percent: number; capacity: number;
  duration_minutes: number; recurrence: string | null; recurrence_weekday: number | null; recurrence_time: string | null;
};
export type Occurrence = { id: number; event_id: number; date: string; start_time: string; capacity: number; status: string; booked: number };
export type PackageRow = {
  id: number; slug: string; name: string; line: string; time_of_day: string; hours: number; sessions: number;
  price_cents: number; sessions_within_days: number | null; expires_after_days: number | null; shelf_days_after_last: number | null;
  session_service_id: number;
};

const SERVICE_COLS = 'id, slug, name, kind, level, price_cents, deposit_percent, duration_minutes, capacity, page_slug';

const placeholders = (n: number) => Array.from({ length: n }, () => '?').join(',');

/** Upcoming cohorts filtered by service kind or by level text. */
export async function cohortsFor(env: Env, opts: { kinds?: string[]; levelLike?: string; slugs?: string[] }): Promise<CohortCard[]> {
  if (opts.slugs && !opts.slugs.length) return [];
  const today = todayIn(env.TIMEZONE);
  const where: string[] = ['c.start_date >= ?', "c.status IN ('open','closed')", 's.live = 1'];
  const binds: unknown[] = [today];
  if (opts.slugs?.length) { where.push(`s.slug IN (${placeholders(opts.slugs.length)})`); binds.push(...opts.slugs); }
  if (opts.kinds?.length) { where.push(`s.kind IN (${placeholders(opts.kinds.length)})`); binds.push(...opts.kinds); }
  if (opts.levelLike) { where.push('s.level LIKE ?'); binds.push(`%${opts.levelLike}%`); }
  const { results } = await env.DB.prepare(
    `SELECT c.id, c.service_id, c.staff_id, s.name AS service_name, s.level, s.page_slug, s.price_cents, s.duration_minutes,
            c.start_date, c.start_time, c.weeks, c.capacity, c.status, st.name AS staff_name,
            COALESCE((SELECT SUM(b.seats) FROM bookings b WHERE b.cohort_id = c.id AND b.status IN ('held','confirmed','attended')), 0) AS booked
       FROM cohorts c JOIN services s ON s.id = c.service_id LEFT JOIN staff st ON st.id = c.staff_id
      WHERE ${where.join(' AND ')} ORDER BY c.start_date, c.start_time LIMIT 24`,
  ).bind(...binds).all<CohortCard>();
  return results;
}

export async function servicesBy(env: Env, opts: { slugs?: string[]; kinds?: string[]; levelLike?: string }): Promise<ServiceRow[]> {
  if (opts.slugs && !opts.slugs.length) return []; // an explicit empty list means nothing, not everything
  const where = ['live = 1'];
  const binds: unknown[] = [];
  if (opts.slugs?.length) { where.push(`slug IN (${placeholders(opts.slugs.length)})`); binds.push(...opts.slugs); }
  if (opts.kinds?.length) { where.push(`kind IN (${placeholders(opts.kinds.length)})`); binds.push(...opts.kinds); }
  if (opts.levelLike) { where.push('level LIKE ?'); binds.push(`%${opts.levelLike}%`); }
  const { results } = await env.DB.prepare(`SELECT ${SERVICE_COLS} FROM services WHERE ${where.join(' AND ')} ORDER BY sort`).bind(...binds).all<ServiceRow>();
  return results;
}

export async function windowsFor(env: Env, serviceIds: number[]): Promise<Window[]> {
  if (!serviceIds.length) return [];
  const { results } = await env.DB.prepare(
    `SELECT DISTINCT service_id, weekday, start_time, end_time FROM availability WHERE service_id IN (${placeholders(serviceIds.length)})
      ORDER BY CASE weekday WHEN 0 THEN 7 ELSE weekday END, start_time`,
  ).bind(...serviceIds).all<Window>();
  return results;
}

export async function staffFor(env: Env, serviceIds: number[], eventStaffIds: number[] = []): Promise<StaffRow[]> {
  const parts: string[] = [];
  const binds: unknown[] = [];
  if (serviceIds.length) { parts.push(`st.id IN (SELECT staff_id FROM service_staff WHERE service_id IN (${placeholders(serviceIds.length)}))`); binds.push(...serviceIds); }
  if (eventStaffIds.length) { parts.push(`st.id IN (${placeholders(eventStaffIds.length)})`); binds.push(...eventStaffIds); }
  if (!parts.length) return [];
  const { results } = await env.DB.prepare(
    `SELECT st.id, st.name, st.bio, m.r2_key AS photo_key FROM staff st LEFT JOIN media m ON m.id = st.photo_id
      WHERE st.active = 1 AND (${parts.join(' OR ')}) ORDER BY st.id`,
  ).bind(...binds).all<StaffRow>();
  return results;
}

export async function eventsBy(env: Env, opts: { family?: string; slugs?: string[] }): Promise<(EventRow & { staff_id: number | null })[]> {
  if (opts.slugs && !opts.slugs.length) return [];
  const where = ['live = 1'];
  const binds: unknown[] = [];
  if (opts.family) { where.push('family = ?'); binds.push(opts.family); }
  if (opts.slugs?.length) { where.push(`slug IN (${placeholders(opts.slugs.length)})`); binds.push(...opts.slugs); }
  const { results } = await env.DB.prepare(
    `SELECT id, slug, name, family, price_cents, deposit_percent, capacity, duration_minutes, recurrence, recurrence_weekday, recurrence_time, staff_id
       FROM events WHERE ${where.join(' AND ')} ORDER BY COALESCE(recurrence_weekday, 9) = 0, recurrence_weekday, recurrence_time`,
  ).bind(...binds).all<EventRow & { staff_id: number | null }>();
  return results;
}

export async function occurrencesFor(env: Env, eventIds: number[]): Promise<Occurrence[]> {
  if (!eventIds.length) return [];
  const { results } = await env.DB.prepare(
    `SELECT o.id, o.event_id, o.date, o.start_time, o.capacity, o.status,
            COALESCE((SELECT SUM(b.seats) FROM bookings b WHERE b.event_occurrence_id = o.id AND b.status IN ('held','confirmed','attended')), 0) AS booked
       FROM event_occurrences o WHERE o.event_id IN (${placeholders(eventIds.length)}) AND o.date >= ? AND o.status <> 'cancelled'
      ORDER BY o.date, o.start_time LIMIT 12`,
  ).bind(...eventIds, todayIn(env.TIMEZONE)).all<Occurrence>();
  return results;
}

export async function livePackages(env: Env): Promise<PackageRow[]> {
  const { results } = await env.DB.prepare(
    `SELECT id, slug, name, line, time_of_day, hours, sessions, price_cents, sessions_within_days, expires_after_days, shelf_days_after_last, session_service_id
       FROM packages WHERE live = 1 ORDER BY sort`,
  ).all<PackageRow>();
  return results;
}

export async function getSetting<T>(env: Env, key: string): Promise<T | null> {
  const row = await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first<{ value: string }>();
  return row ? (JSON.parse(row.value) as T) : null;
}

export async function portfolio(env: Env) {
  const { results } = await env.DB.prepare(
    `SELECT p.id, p.title, m.id AS media_id, m.r2_key, m.thumb_key, m.alt, m.width, m.height FROM portfolio_items p JOIN media m ON m.id = p.media_id
      WHERE p.visible = 1 ORDER BY p.sort`,
  ).all<{ id: number; title: string; media_id: number; r2_key: string; thumb_key: string | null; alt: string; width: number | null; height: number | null }>();
  return results;
}

export async function saveMessage(env: Env, form: 'contact' | 'feedback' | 'glaze_lab', v: { name?: string; email?: string; phone?: string; body: string }) {
  const row = await env.DB.prepare('INSERT INTO messages (form, name, email, phone, body) VALUES (?, ?, ?, ?, ?) RETURNING id, created_at')
    .bind(form, v.name ?? null, v.email ?? null, v.phone ?? null, v.body).first<{ id: number; created_at: string }>();
  // the studio gets an email for every message (sent by the outbox, so a mail problem never loses the message)
  if (row) await env.DB.prepare("INSERT OR IGNORE INTO outbox (kind, dedupe_key, payload) VALUES ('email', ?, ?)").bind(`message:${row.id}:${row.created_at}:${crypto.randomUUID().slice(0, 8)}`, JSON.stringify({ template: 'message.received', messageId: row.id })).run();
}
