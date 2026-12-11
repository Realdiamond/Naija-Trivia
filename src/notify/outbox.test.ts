import { describe, expect, it, vi } from 'vitest';
// the mail sender uses a Cloudflare-only socket module; these tests only build the email text
vi.mock('cloudflare:sockets', () => ({ connect: () => { throw new Error('no sockets in tests'); } }));
const { _test } = await import('./outbox');

const studio = { name: 'Pottery by Tolu', phone: '+1 204', email: 'tolu@example.com', address: { line1: '1 Main St', city: 'Winnipeg', region: 'MB' } } as any;
const env = { SITE_URL: 'https://example.com' } as any;
const ctx = (sessions: { date: string; start: string }[]) => ({
  bookingId: 1, orderPublic: 'abc', customer: { name: 'Ana <b>Sample</b>', first: 'Ana', email: 'ana@example.com' }, what: 'Open Studio — 4 hours — session', isEvent: false,
  serviceId: 1, staffId: null, date: sessions[0].date, start: sessions[0].start, end: '13:00', weeks: 1, seats: 1, staff: null, total: 4000, paid: 4000,
  codes: [], packageName: 'Open Studio — 4 hours', cohortId: null, sessions,
});

describe('package emails', () => {
  it('list every session of a package order', () => {
    const v = _test.placeholders(ctx([{ date: '2027-01-11', start: '11:00' }, { date: '2027-01-14', start: '13:00' }]), studio, env);
    expect(v.package_appointments_details).toContain('Session 1: <strong>Monday, January 11, 2027, 11 am</strong>');
    expect(v.package_appointments_details).toContain('Session 2: <strong>Thursday, January 14, 2027, 1 pm</strong>');
    expect(v.appointment_date_time).toBe('Monday, January 11, 2027, 11 am and Thursday, January 14, 2027, 1 pm');
  });
  it('one session reads as before', () => {
    const v = _test.placeholders(ctx([{ date: '2027-01-11', start: '11:00' }]), studio, env);
    expect(v.package_appointments_details).toBe('<strong>Monday, January 11, 2027, 11 am</strong>');
    expect(v.customer_full_name).toBe('Ana &lt;b&gt;Sample&lt;/b&gt;');
  });
  it('class dates use the shifted weeks when given (a week on a day off moves a week later)', () => {
    const v = _test.placeholders(
      { ...ctx([{ date: '2027-01-11', start: '18:00' }]), what: 'Wheel Throwing – Monday (Beginner)', isEvent: false, date: '2027-01-11', start: '18:00', end: '20:30', weeks: 6, cohortId: 7, packageName: null },
      studio, env,
      ['2027-01-11', '2027-01-18', '2027-01-25', '2027-02-01', '2027-02-08', '2027-02-22'].map((date, i) => ({ week: i + 1, date })),
    );
    expect(v.class_dates).toContain('Week 6: <strong>Feb 22</strong>');
    expect(v.class_dates).not.toContain('Feb 15');
  });
});
