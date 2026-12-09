// Studio-local wall time ↔ UTC, without a date library.

/** Offset (minutes) of `timeZone` from UTC at the given instant. */
function offsetMinutes(timeZone: string, at: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(at);
  const v = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(v('year'), v('month') - 1, v('day'), v('hour'), v('minute'), v('second'));
  return Math.round((asUtc - at.getTime()) / 60000);
}

/** "2027-01-11" + "18:00" in the studio's time zone → UTC Date. */
export function zonedToUtc(date: string, time: string, timeZone: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  const guess = new Date(Date.UTC(y, m - 1, d, hh, mm));
  const off = offsetMinutes(timeZone, guess);
  const first = new Date(guess.getTime() - off * 60000);
  const off2 = offsetMinutes(timeZone, first); // correct across DST changes
  return off2 === off ? first : new Date(guess.getTime() - off2 * 60000);
}

export const isoIn = (minutes: number, from = Date.now()) => new Date(from + minutes * 60000).toISOString();

export function weekdayOf(date: string): number {
  return new Date(`${date}T12:00:00Z`).getUTCDay();
}

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const TIME_RE = /^\d{2}:\d{2}$/;
/** A real calendar date "YYYY-MM-DD" (not just the right shape: 2026-99-99 or Feb 30 are refused). */
export const isDate = (s: unknown): s is string => typeof s === 'string' && DATE_RE.test(s) && !isNaN(Date.parse(s + 'T12:00:00Z')) && new Date(s + 'T12:00:00Z').toISOString().slice(0, 10) === s;
/** A real time "HH:MM" (00:00–23:59). */
export const isTime = (s: unknown): s is string => typeof s === 'string' && TIME_RE.test(s) && Number(s.slice(0, 2)) < 24 && Number(s.slice(3)) < 60;
