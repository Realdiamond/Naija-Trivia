import { describe, expect, it } from 'vitest';
import { HOLIDAYS, closedFor, coversDate, datesCovered, describe as say, easter, nextDate, type DayOff } from './daysoff';

const off = (o: Partial<DayOff>): DayOff => ({ id: 1, scope: 'studio', staff_id: null, service_id: null, name: '', repeats: 'none', start_date: '2027-01-10', end_date: '2027-01-10',
  until_date: null, start_time: null, end_time: null, holiday: null, enabled: 1, ...o });
const H = (code: string, y: number) => HOLIDAYS.find((h) => h.code === code)!.date(y);

describe('holiday dates', () => {
  it('Easter (known years)', () => {
    expect(easter(2025)).toBe('2025-04-20');
    expect(easter(2026)).toBe('2026-04-05');
    expect(easter(2027)).toBe('2027-03-28');
    expect(easter(2030)).toBe('2030-04-21');
  });
  it('Canadian and Manitoba holidays', () => {
    expect(H('good_friday', 2027)).toBe('2027-03-26');
    expect(H('easter_monday', 2027)).toBe('2027-03-29');
    expect(H('louis_riel', 2027)).toBe('2027-02-15');
    expect(H('louis_riel', 2026)).toBe('2026-02-16');
    expect(H('victoria_day', 2026)).toBe('2026-05-18'); // May 25 2026 is a Monday: the Monday BEFORE it
    expect(H('victoria_day', 2027)).toBe('2027-05-24');
    expect(H('civic_holiday', 2027)).toBe('2027-08-02');
    expect(H('labour_day', 2026)).toBe('2026-09-07');
    expect(H('thanksgiving', 2026)).toBe('2026-10-12');
    expect(H('thanksgiving', 2027)).toBe('2027-10-11');
    expect(H('mothers_day', 2027)).toBe('2027-05-09');
    expect(H('fathers_day', 2027)).toBe('2027-06-20');
    expect(H('christmas_day', 2027)).toBe('2027-12-25');
  });
  it('a holiday day off covers its date every year, only when switched on', () => {
    const r = off({ repeats: 'holiday', holiday: 'thanksgiving', start_date: '2026-01-01', end_date: '2026-01-01' });
    expect(coversDate(r, '2026-10-12')).toBe(true);
    expect(coversDate(r, '2027-10-11')).toBe(true);
    expect(coversDate(r, '2027-10-12')).toBe(false);
    expect(coversDate({ ...r, enabled: 0 }, '2026-10-12')).toBe(false);
    expect(nextDate(r, '2026-12-09')).toBe('2027-10-11');
  });
});

describe('repeating days off', () => {
  it('once: a date range', () => {
    const r = off({ start_date: '2027-03-03', end_date: '2027-03-07' });
    expect(datesCovered(r, '2027-03-01', '2027-03-10')).toEqual(['2027-03-03', '2027-03-04', '2027-03-05', '2027-03-06', '2027-03-07']);
  });
  it('yearly: same dates every year, also across New Year', () => {
    const r = off({ repeats: 'yearly', start_date: '2026-12-31', end_date: '2027-01-02' });
    expect(coversDate(r, '2027-12-31')).toBe(true);
    expect(coversDate(r, '2028-01-01')).toBe(true);
    expect(coversDate(r, '2028-01-02')).toBe(true);
    expect(coversDate(r, '2028-01-03')).toBe(false);
    expect(coversDate(r, '2026-12-30')).toBe(false); // not before it starts
  });
  it('yearly from Feb 29 falls on Feb 28 in other years', () => {
    const r = off({ repeats: 'yearly', start_date: '2028-02-29', end_date: '2028-02-29' });
    expect(coversDate(r, '2029-02-28')).toBe(true);
    expect(coversDate(r, '2032-02-29')).toBe(true);
  });
  it('monthly: same day each month; the 31st is the last day in short months', () => {
    const r = off({ repeats: 'monthly', start_date: '2027-01-31', end_date: '2027-01-31' });
    expect(coversDate(r, '2027-02-28')).toBe(true);
    expect(coversDate(r, '2027-04-30')).toBe(true);
    expect(coversDate(r, '2027-05-31')).toBe(true);
    expect(coversDate(r, '2027-05-30')).toBe(false);
  });
  it('weekly: the same weekdays every week, stops after the until date', () => {
    const r = off({ repeats: 'weekly', start_date: '2027-01-04', end_date: '2027-01-05', until_date: '2027-02-28' }); // Mon–Tue
    expect(coversDate(r, '2027-01-11')).toBe(true);
    expect(coversDate(r, '2027-01-12')).toBe(true);
    expect(coversDate(r, '2027-01-13')).toBe(false);
    expect(coversDate(r, '2027-03-01')).toBe(false);
    expect(say(r)).toContain('Every week · Monday – Tuesday');
  });
});

describe('who and which hours are closed', () => {
  const studio = off({ start_date: '2027-01-10', end_date: '2027-01-10' });
  const service = off({ id: 2, scope: 'service', service_id: 5, start_date: '2027-01-11', end_date: '2027-01-11' });
  const tolu = off({ id: 3, scope: 'staff', staff_id: 1, start_date: '2027-01-12', end_date: '2027-01-12' });
  const meriel = off({ id: 4, scope: 'staff', staff_id: 2, start_date: '2027-01-12', end_date: '2027-01-12' });
  const evening = off({ id: 5, start_date: '2027-01-13', end_date: '2027-01-13', start_time: '17:00', end_time: '21:00' });
  const rules = [studio, service, tolu, evening];
  it('whole studio closes everything', () => expect(closedFor(rules, '2027-01-10', '10:00', '12:00', { serviceId: 9, staffIds: [] })).toBe(true));
  it('a service day off closes only that service', () => {
    expect(closedFor(rules, '2027-01-11', '10:00', '12:00', { serviceId: 5, staffIds: [] })).toBe(true);
    expect(closedFor(rules, '2027-01-11', '10:00', '12:00', { serviceId: 6, staffIds: [] })).toBe(false);
  });
  it('an employee day off closes a time only when every instructor who could teach it is off', () => {
    expect(closedFor(rules, '2027-01-12', '10:00', '12:00', { serviceId: 6, staffIds: [1] })).toBe(true);
    expect(closedFor(rules, '2027-01-12', '10:00', '12:00', { serviceId: 6, staffIds: [1, 2] })).toBe(false);
    expect(closedFor([...rules, meriel], '2027-01-12', '10:00', '12:00', { serviceId: 6, staffIds: [1, 2] })).toBe(true);
    expect(closedFor(rules, '2027-01-12', '10:00', '12:00', { serviceId: 6, staffIds: [] })).toBe(false);
  });
  it('certain hours only: blocks times that overlap, not others', () => {
    expect(closedFor(rules, '2027-01-13', '18:00', '20:00', { serviceId: 6, staffIds: [] })).toBe(true);
    expect(closedFor(rules, '2027-01-13', '15:00', '17:00', { serviceId: 6, staffIds: [] })).toBe(false);
    expect(closedFor(rules, '2027-01-13', '16:00', '18:00', { serviceId: 6, staffIds: [] })).toBe(true);
  });
});
