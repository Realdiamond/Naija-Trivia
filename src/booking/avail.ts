// What can be booked, worked out for a whole stretch of dates at once (a month on the booking page).
// A handful of database reads per stretch, however many days and times it has — this is what makes the
// booking pages fast. The final word is still the single "insert only if seats are left" at checkout.
import type { Env } from '../env';
import { busyCheck } from '../notify/gconnect';
import { addDays, addMinutes, todayIn } from '../lib/format';
import { closedFor, loadDaysOff, type DayOff } from '../lib/daysoff';
import { isDate, weekdayOf, zonedToUtc } from './time';
/** The longest range one lookup covers (about 13 months): longer asks are answered with nothing. */
const MAX_SPAN = 400 * 86400000;

export type Slot = { date: string; time: string; end: string; left: number };
export type Days = Map<string, Slot[]>;

/** How far ahead customers can book (Settings → booking rules `book_ahead_days`, default 180 days). */
export async function bookAheadDays(env: Env): Promise<number> {
  const r = await env.DB.prepare("SELECT value FROM settings WHERE key = 'booking_rules'").first<{ value: string }>();
  const n = Number(r ? JSON.parse(r.value).book_ahead_days : NaN);
  return Number.isFinite(n) && n >= 7 && n <= 730 ? Math.round(n) : 180;
}

const heldNow = () => new Date().toISOString();

/**
 * Bookable times of a weekly-schedule service (drop-in, private, open studio) for every date in [from, to].
 * Respects: weekly times and extra one-off times, days off (studio / service / instructor, all day or some hours),
 * busy times in connected Google Calendars, the notice needed (minHoursAhead), and seats already taken or held.
 * Full times are kept (left 0) so the page can show them as full.
 */
export async function serviceSlots(env: Env, serviceId: number, from: string, to: string, minHoursAhead = 0, rules?: DayOff[]): Promise<Days> {
  const out: Days = new Map();
  if (!isDate(from) || !isDate(to) || to < from || Date.parse(to) - Date.parse(from) > MAX_SPAN) return out;
  const svc = await env.DB.prepare('SELECT duration_minutes d, capacity c FROM services WHERE id = ? AND live = 1').bind(serviceId).first<{ d: number; c: number }>();
  if (!svc) return out;
  const [weekly, extra, teachers, taken, offs] = await Promise.all([
    env.DB.prepare('SELECT weekday w, start_time s, end_time e, staff_id st FROM availability WHERE service_id = ?').bind(serviceId).all<{ w: number; s: string; e: string; st: number | null }>(),
    env.DB.prepare('SELECT date, start_time s, end_time e, staff_id st FROM availability_exceptions WHERE service_id = ? AND closed = 0 AND start_time IS NOT NULL AND date BETWEEN ? AND ?')
      .bind(serviceId, from, to).all<{ date: string; s: string; e: string; st: number | null }>(),
    env.DB.prepare('SELECT staff_id FROM service_staff WHERE service_id = ?').bind(serviceId).all<{ staff_id: number }>(),
    env.DB.prepare(
      `SELECT date, start_time t, SUM(seats) n FROM bookings WHERE service_id = ? AND date BETWEEN ? AND ? AND cohort_id IS NULL
         AND (status IN ('confirmed','attended') OR (status = 'held' AND hold_expires_at > ?)) GROUP BY date, start_time`,
    ).bind(serviceId, from, to, heldNow()).all<{ date: string; t: string; n: number }>(),
    rules ? Promise.resolve(rules) : loadDaysOff(env),
  ]);
  const teach = teachers.results.map((x) => x.staff_id);
  const used = new Map(taken.results.map((r) => [`${r.date} ${r.t}`, Number(r.n)]));
  const startUtc = zonedToUtc(from, '00:00', env.TIMEZONE).getTime();
  const endUtc = zonedToUtc(addDays(to, 1), '00:00', env.TIMEZONE).getTime() + 2 * 3600_000;
  const busy = await busyCheck(env, serviceId, new Date(startUtc).toISOString(), new Date(endUtc).toISOString());
  const earliest = Date.now() + minHoursAhead * 3600_000;
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const wd = weekdayOf(date);
    const wins = [...weekly.results.filter((w) => w.w === wd), ...extra.results.filter((x) => x.date === date)];
    const seen = new Map<string, Slot>();
    for (const w of wins) {
      const who = { serviceId, staffIds: w.st ? [w.st] : teach };
      for (let t = w.s; addMinutes(t, svc.d) <= w.e && t < w.e; t = addMinutes(t, svc.d)) {
        if (seen.has(t)) continue;
        const end = addMinutes(t, svc.d);
        const startMs = zonedToUtc(date, t, env.TIMEZONE).getTime();
        if (startMs < earliest) continue;
        if (closedFor(offs, date, t, end, who)) continue;
        if (busy(startMs, startMs + svc.d * 60_000)) continue;
        seen.set(t, { date, time: t, end, left: svc.c - (used.get(`${date} ${t}`) ?? 0) });
      }
    }
    if (seen.size) out.set(date, [...seen.values()].sort((a, b) => a.time.localeCompare(b.time)));
  }
  return out;
}

/** Bookable times of one service on one date. */
export async function slotsFor(env: Env, serviceId: number, date: string, minHoursAhead = 0): Promise<Slot[]> {
  return (await serviceSlots(env, serviceId, date, date, minHoursAhead)).get(date) ?? [];
}

/**
 * Dates of an event in [from, to] (never today or earlier): its weekly dates plus dates added by hand, without
 * cancelled ones and days off (whole studio, or the event's instructor). Full dates are kept (left 0).
 */
export async function eventSlots(env: Env, eventId: number, from: string, to: string, rules?: DayOff[]): Promise<Days> {
  const out: Days = new Map();
  const today = todayIn(env.TIMEZONE);
  if (from <= today) from = addDays(today, 1);
  if (!isDate(from) || !isDate(to) || to < from || Date.parse(to) - Date.parse(from) > MAX_SPAN) return out;
  const ev = await env.DB.prepare('SELECT capacity, recurrence, recurrence_weekday wd, recurrence_time t, duration_minutes d, staff_id st FROM events WHERE id = ? AND live = 1')
    .bind(eventId).first<{ capacity: number; recurrence: string | null; wd: number | null; t: string | null; d: number; st: number | null }>();
  if (!ev) return out;
  const [occ, taken, offs] = await Promise.all([
    env.DB.prepare('SELECT date, start_time t, capacity c, status FROM event_occurrences WHERE event_id = ? AND date BETWEEN ? AND ?').bind(eventId, from, to)
      .all<{ date: string; t: string; c: number; status: string }>(),
    env.DB.prepare(
      `SELECT o.date, o.start_time t, SUM(b.seats) n FROM bookings b JOIN event_occurrences o ON o.id = b.event_occurrence_id
        WHERE o.event_id = ? AND o.date BETWEEN ? AND ? AND (b.status IN ('confirmed','attended') OR (b.status = 'held' AND b.hold_expires_at > ?)) GROUP BY o.date, o.start_time`,
    ).bind(eventId, from, to, heldNow()).all<{ date: string; t: string; n: number }>(),
    rules ? Promise.resolve(rules) : loadDaysOff(env),
  ]);
  const map = new Map<string, { date: string; t: string; c: number; open: boolean }>();
  if (ev.recurrence === 'weekly' && ev.wd != null && ev.t) {
    for (let d = from; d <= to; d = addDays(d, 1)) if (weekdayOf(d) === ev.wd) map.set(`${d} ${ev.t}`, { date: d, t: ev.t, c: ev.capacity, open: true });
  }
  for (const o of occ.results) map.set(`${o.date} ${o.t}`, { date: o.date, t: o.t, c: o.c, open: o.status === 'open' });
  const used = new Map(taken.results.map((r) => [`${r.date} ${r.t}`, Number(r.n)]));
  const who = { serviceId: null, staffIds: ev.st ? [ev.st] : [] };
  for (const v of [...map.values()].sort((a, b) => (a.date + a.t).localeCompare(b.date + b.t))) {
    const end = addMinutes(v.t, ev.d);
    if (!v.open || closedFor(offs, v.date, v.t, end, who)) continue;
    const list = out.get(v.date) ?? [];
    list.push({ date: v.date, time: v.t, end, left: v.c - (used.get(`${v.date} ${v.t}`) ?? 0) });
    out.set(v.date, list);
  }
  return out;
}

/** The next upcoming event dates (for lists): up to `max` dates within the booking window. */
export async function eventDates(env: Env, eventId: number, max = 12): Promise<{ date: string; time: string; left: number }[]> {
  const today = todayIn(env.TIMEZONE);
  const days = await eventSlots(env, eventId, addDays(today, 1), addDays(today, await bookAheadDays(env)));
  return [...days.values()].flat().slice(0, max).map((s) => ({ date: s.date, time: s.time, left: s.left }));
}

/** The first and last day of a "YYYY-MM" month, cut to [today, today + book-ahead days]. Null when outside. */
export function monthWindow(month: string, today: string, aheadDays: number): { from: string; to: string; prev: string | null; next: string | null } | null {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return null;
  const [y, m] = month.split('-').map(Number);
  const first = `${month}-01`, last = `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
  const limit = addDays(today, aheadDays);
  const from = first < today ? today : first, to = last > limit ? limit : last;
  const shift = (n: number) => { const d = new Date(Date.UTC(y, m - 1 + n, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`; };
  if (to < from) return null;
  return { from, to, prev: first > today ? shift(-1) : null, next: addDays(last, 1) <= limit ? shift(1) : null };
}
