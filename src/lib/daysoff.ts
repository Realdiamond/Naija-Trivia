// Days off: which days and hours are closed for the whole studio, one employee or one service.
// Pure rules (no database) so they can be tested on their own, plus one loader.
import type { Env } from '../env';
import { addDays } from './format';

export type DayOff = {
  id: number; scope: 'studio' | 'staff' | 'service'; staff_id: number | null; service_id: number | null; name: string;
  repeats: 'none' | 'yearly' | 'monthly' | 'weekly' | 'holiday'; start_date: string; end_date: string; until_date: string | null;
  start_time: string | null; end_time: string | null; holiday: string | null; enabled: number;
};

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const weekday = (date: string) => new Date(date + 'T12:00:00Z').getUTCDay(); // 0 = Sunday
const between = (a: string, b: string) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400000);

/** Easter Sunday (Gregorian calendar). */
export function easter(y: number): string {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return ymd(y, month, day);
}
/** The n-th given weekday of a month (n = 1..5), e.g. the 3rd Monday of February. */
export function nthWeekday(y: number, m: number, wd: number, n: number): string {
  const first = weekday(ymd(y, m, 1));
  return ymd(y, m, 1 + ((wd - first + 7) % 7) + (n - 1) * 7);
}
/** The last given weekday before a date, e.g. the Monday before May 25 (Victoria Day). */
const weekdayBefore = (date: string, wd: number) => addDays(date, -(((weekday(date) - wd + 7) % 7) || 7));

/** Ready-made holidays (Canada and Manitoba): name and how the date is worked out each year. */
export const HOLIDAYS: { code: string; name: string; rule: string; date: (y: number) => string }[] = [
  { code: 'new_year', name: 'New Year’s Day', rule: 'January 1', date: (y) => ymd(y, 1, 1) },
  { code: 'louis_riel', name: 'Louis Riel Day', rule: 'third Monday in February', date: (y) => nthWeekday(y, 2, 1, 3) },
  { code: 'good_friday', name: 'Good Friday', rule: 'Friday before Easter', date: (y) => addDays(easter(y), -2) },
  { code: 'easter_sunday', name: 'Easter Sunday', rule: 'Easter', date: (y) => easter(y) },
  { code: 'easter_monday', name: 'Easter Monday', rule: 'Monday after Easter', date: (y) => addDays(easter(y), 1) },
  { code: 'mothers_day', name: 'Mother’s Day', rule: 'second Sunday in May', date: (y) => nthWeekday(y, 5, 0, 2) },
  { code: 'victoria_day', name: 'Victoria Day', rule: 'Monday before May 25', date: (y) => weekdayBefore(ymd(y, 5, 25), 1) },
  { code: 'fathers_day', name: 'Father’s Day', rule: 'third Sunday in June', date: (y) => nthWeekday(y, 6, 0, 3) },
  { code: 'canada_day', name: 'Canada Day', rule: 'July 1', date: (y) => ymd(y, 7, 1) },
  { code: 'civic_holiday', name: 'Terry Fox Day (Civic Holiday)', rule: 'first Monday in August', date: (y) => nthWeekday(y, 8, 1, 1) },
  { code: 'labour_day', name: 'Labour Day', rule: 'first Monday in September', date: (y) => nthWeekday(y, 9, 1, 1) },
  { code: 'truth_reconciliation', name: 'National Day for Truth and Reconciliation', rule: 'September 30', date: (y) => ymd(y, 9, 30) },
  { code: 'thanksgiving', name: 'Thanksgiving', rule: 'second Monday in October', date: (y) => nthWeekday(y, 10, 1, 2) },
  { code: 'halloween', name: 'Halloween', rule: 'October 31', date: (y) => ymd(y, 10, 31) },
  { code: 'remembrance_day', name: 'Remembrance Day', rule: 'November 11', date: (y) => ymd(y, 11, 11) },
  { code: 'christmas_eve', name: 'Christmas Eve', rule: 'December 24', date: (y) => ymd(y, 12, 24) },
  { code: 'christmas_day', name: 'Christmas Day', rule: 'December 25', date: (y) => ymd(y, 12, 25) },
  { code: 'boxing_day', name: 'Boxing Day', rule: 'December 26', date: (y) => ymd(y, 12, 26) },
  { code: 'new_years_eve', name: 'New Year’s Eve', rule: 'December 31', date: (y) => ymd(y, 12, 31) },
];
export const holiday = (code: string | null) => HOLIDAYS.find((h) => h.code === code) ?? null;

/** Same day of the month in another month; the 31st becomes the last day of a shorter month. */
const sameDayIn = (y: number, m: number, day: number) => ymd(y, m, Math.min(day, daysIn(y, m)));

/** Does this day off cover (any part of) this date? */
export function coversDate(r: DayOff, date: string): boolean {
  if (!r.enabled || !DATE_RE.test(date)) return false;
  if (date < r.start_date) return false;
  if (r.until_date && date > r.until_date) return false;
  const len = between(r.start_date, r.end_date); // extra days after the first
  const [y, m] = date.split('-').map(Number);
  const startDay = Number(r.start_date.slice(8, 10));
  switch (r.repeats) {
    case 'none': return date <= r.end_date;
    case 'holiday': { const h = holiday(r.holiday); return !!h && h.date(y) === date; }
    case 'weekly': { const off = between(r.start_date, date) % 7; return off <= Math.min(len, 6); }
    case 'monthly': {
      for (const [yy, mm] of [[y, m], m === 1 ? [y - 1, 12] : [y, m - 1]]) {
        const s = sameDayIn(yy, mm, startDay);
        if (s >= r.start_date && date >= s && date <= addDays(s, len)) return true;
      }
      return false;
    }
    case 'yearly': {
      const sm = Number(r.start_date.slice(5, 7));
      for (const yy of [y, y - 1]) {
        const s = sameDayIn(yy, sm, startDay); // Feb 29 → Feb 28 in other years
        if (s >= r.start_date && date >= s && date <= addDays(s, len)) return true;
      }
      return false;
    }
  }
  return false;
}

/** Does this day off block a time on a date ("HH:MM" from–to)? All-day days off block every time. */
export function blocksTime(r: DayOff, date: string, from: string, to: string): boolean {
  if (!coversDate(r, date)) return false;
  if (!r.start_time || !r.end_time) return true;
  return r.start_time < to && r.end_time > from;
}

export type Who = { serviceId: number | null; staffIds: number[] };
/**
 * Is this time closed for this service and these instructors? Whole-studio days off close everything; a service day
 * off closes that service; an employee day off closes a time only when every instructor who could teach it is off.
 */
export function closedFor(rules: DayOff[], date: string, from: string, to: string, who: Who): boolean {
  const hits = rules.filter((r) => blocksTime(r, date, from, to));
  if (!hits.length) return false;
  if (hits.some((r) => r.scope === 'studio' || (r.scope === 'service' && who.serviceId != null && r.service_id === who.serviceId))) return true;
  if (!who.staffIds.length) return false;
  return who.staffIds.every((s) => hits.some((r) => r.scope === 'staff' && r.staff_id === s));
}

export type ShiftedWeek = { week: number; date: string; movedFrom: string | null; offName: string | null };
export type ShiftedWeeks = { weeks: ShiftedWeek[]; offs: { date: string; name: string; week: number }[] };

/** The rule that closes a date for this class (studio or this service first, then an employee rule). */
function coveringRule(rules: DayOff[], date: string, from: string, to: string, who: Who): DayOff | null {
  if (!closedFor(rules, date, from, to, who)) return null;
  return rules.find((r) => blocksTime(r, date, from, to) && (r.scope === 'studio' || (r.scope === 'service' && who.serviceId != null && r.service_id === who.serviceId)))
    ?? rules.find((r) => blocksTime(r, date, from, to) && r.scope === 'staff')
    ?? rules.find((r) => blocksTime(r, date, from, to)) ?? null;
}

/**
 * Class dates with days off applied — the studio's rule, agreed with the client: a week that lands on a day
 * off moves to the same weekday the following week, and every later week shifts with it, so the course ends
 * later. E.g. a Monday course starting 2027-01-11 with Louis Riel Day (Mon 2027-02-15) switched on has its
 * Week 6 on 2027-02-22 instead, and the range reads Jan 11 – Feb 22. Weeks are counted from the planned
 * dates (start + 7 days each), so a moved week keeps its number. A day off that repeats every week on the
 * class weekday would push the class for ever, so after a year of shifts a week stays where it is.
 */
export function shiftClassWeeks(startYmd: string, weeks: number, rules: DayOff[], from: string, to: string, who: Who): ShiftedWeeks {
  const out: ShiftedWeek[] = [];
  const offs: ShiftedWeeks['offs'] = [];
  let d = startYmd;
  for (let w = 1; w <= Math.max(1, weeks); w++) {
    let movedFrom: string | null = null;
    let offName: string | null = null;
    let shifts = 0;
    for (;;) {
      const hit = coveringRule(rules, d, from, to, who);
      if (!hit || shifts >= 52) break;
      offs.push({ date: d, name: hit.name, week: w });
      if (!movedFrom) { movedFrom = d; offName = hit.name; }
      d = addDays(d, 7);
      shifts++;
    }
    out.push({ week: w, date: d, movedFrom, offName });
    d = addDays(d, 7);
  }
  return { weeks: out, offs };
}

/** Every date in [from, to] (inclusive) that this day off covers. */
export function datesCovered(r: DayOff, from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if (coversDate(r, d)) out.push(d);
  return out;
}

/** In words, for the admin list: "Every year · Dec 24", "Every week · Mon–Tue", "Mar 3 – Mar 7, 2027" … */
export function describe(r: DayOff): string {
  const f = (d: string, o: Intl.DateTimeFormatOptions) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-CA', { timeZone: 'UTC', ...o });
  const md = (d: string) => f(d, { month: 'short', day: 'numeric' });
  const range = (a: string, b: string, show: (d: string) => string) => (a === b ? show(a) : `${show(a)} – ${show(b)}`);
  const hours = r.start_time && r.end_time ? ` · ${r.start_time}–${r.end_time}` : ' · all day';
  const until = r.until_date ? ` (until ${f(r.until_date, { month: 'short', day: 'numeric', year: 'numeric' })})` : '';
  switch (r.repeats) {
    case 'holiday': { const h = holiday(r.holiday); return `Every year · ${h?.rule ?? '—'}${hours}`; }
    case 'yearly': return `Every year · ${range(r.start_date, r.end_date, md)}${hours}${until}`;
    case 'monthly': return `Every month · day ${Number(r.start_date.slice(8))}${r.end_date > r.start_date ? `–${Number(r.end_date.slice(8))}` : ''}${hours}${until}`;
    case 'weekly': return `Every week · ${range(r.start_date, r.end_date, (d) => f(d, { weekday: 'long' }))}${hours}${until}`;
    default: return `${range(r.start_date, r.end_date, (d) => f(d, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }))}${hours}`;
  }
}

/** The next date (from `from` on) this day off covers, looking up to ~2 years ahead; null if none. */
export function nextDate(r: DayOff, from: string): string | null {
  const end = addDays(from, 800);
  if (r.repeats === 'none') return r.end_date >= from ? (r.start_date > from ? r.start_date : from) : null;
  if (r.repeats === 'holiday') {
    const h = holiday(r.holiday); if (!h) return null;
    const y = Number(from.slice(0, 4));
    for (const yy of [y, y + 1, y + 2]) { const d = h.date(yy); if (d >= from && d >= r.start_date && (!r.until_date || d <= r.until_date)) return d; }
    return null;
  }
  for (let d = from; d <= end; d = addDays(d, 1)) if (coversDate(r, d)) return d;
  return null;
}

/** All switched-on days off (a small table: read once per request that needs it). */
export async function loadDaysOff(env: Env): Promise<DayOff[]> {
  return (await env.DB.prepare('SELECT id, scope, staff_id, service_id, name, repeats, start_date, end_date, until_date, start_time, end_time, holiday, enabled FROM days_off WHERE enabled = 1').all<DayOff>()).results;
}

export { weekday as weekdayOfDate };
