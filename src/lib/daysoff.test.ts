import { describe, expect, it } from 'vitest';
import { HOLIDAYS, closedFor, coversDate, datesCovered, describe as say, easter, nextDate, shiftClassWeeks, type DayOff } from './daysoff';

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

describe('class weeks move off days off', () => {
  const who = { serviceId: 1, staffIds: [5] };
  const louis = off({ id: 2, name: 'Louis Riel Day', repeats: 'holiday', holiday: 'louis_riel', start_date: '2026-01-01', end_date: '2026-01-01' });
  it('no day off: the plain 7-day dates', () => {
    expect(shiftClassWeeks('2027-01-11', 6, [], '18:00', '20:30', who)).toEqual({
      weeks: ['2027-01-11', '2027-01-18', '2027-01-25', '2027-02-01', '2027-02-08', '2027-02-15']
        .map((date, i) => ({ week: i + 1, date, movedFrom: null, offName: null })),
      offs: [],
    });
  });
  it('a day off on the last week moves it a week later (the approved mockup example)', () => {
    const { weeks, offs } = shiftClassWeeks('2027-01-11', 6, [louis], '18:00', '20:30', who);
    expect(weeks.map((w) => w.date)).toEqual(['2027-01-11', '2027-01-18', '2027-01-25', '2027-02-01', '2027-02-08', '2027-02-22']);
    expect(weeks[5]).toEqual({ week: 6, date: '2027-02-22', movedFrom: '2027-02-15', offName: 'Louis Riel Day' });
    expect(offs).toEqual([{ date: '2027-02-15', name: 'Louis Riel Day', week: 6 }]);
  });
  it('a day off mid-course moves that week and shifts the later weeks too', () => {
    const xmas = off({ id: 17, name: 'Christmas Day', repeats: 'holiday', holiday: 'christmas_day', start_date: '2026-01-01', end_date: '2026-01-01' });
    const { weeks, offs } = shiftClassWeeks('2026-12-07', 6, [xmas], '18:00', '20:30', who);
    // Christmas 2026 is a Friday, so a Friday course starting Dec 11 would hit it; a Monday course does not.
    expect(weeks.map((w) => w.date)).toEqual(['2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28', '2027-01-04', '2027-01-11']);
    expect(offs).toEqual([]);
    const fri = shiftClassWeeks('2026-12-11', 6, [xmas], '18:00', '20:30', who);
    expect(fri.weeks.map((w) => w.date)).toEqual(['2026-12-11', '2026-12-18', '2027-01-01', '2027-01-08', '2027-01-15', '2027-01-22']);
    expect(fri.weeks[2]).toEqual({ week: 3, date: '2027-01-01', movedFrom: '2026-12-25', offName: 'Christmas Day' });
    expect(fri.offs).toEqual([{ date: '2026-12-25', name: 'Christmas Day', week: 3 }]);
  });
  it('a switched-off day off changes nothing, and another service’s day off does not touch this class', () => {
    const other = off({ id: 9, scope: 'service', service_id: 99, name: 'Other service closed', start_date: '2027-02-15', end_date: '2027-02-15' });
    expect(shiftClassWeeks('2027-01-11', 6, [{ ...louis, enabled: 0 }, other], '18:00', '20:30', who).weeks.map((w) => w.date))
      .toEqual(['2027-01-11', '2027-01-18', '2027-01-25', '2027-02-01', '2027-02-08', '2027-02-15']);
  });
});
