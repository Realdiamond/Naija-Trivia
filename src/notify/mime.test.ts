import { describe, expect, it } from 'vitest';
import { buildIcs, buildMime, dotStuff, encodeWord, headerSafe, htmlToText } from './mime';

const base = { from: { name: 'Pottery by Tolu', address: 'tolu@potterybytolu.com' }, to: 'a@example.com', subject: 'Hi', html: '<p>Hello</p>' };

describe('email building', () => {
  it('strips line breaks from header values (no header injection)', () => {
    const m = buildMime({ ...base, subject: 'Booked\r\nBcc: victim@example.com' }, { messageId: 'x@y' });
    expect(m).not.toMatch(/\r\nBcc:/);
    expect(headerSafe('a\nb')).toBe('a b');
  });
  it('refuses bad addresses', () => {
    expect(() => buildMime({ ...base, to: 'a@example.com>\r\nRCPT TO:<evil@x.com' }, { messageId: 'x@y' })).toThrow();
  });
  it('encodes non-ASCII subjects', () => {
    expect(encodeWord('Café booking')).toMatch(/^=\?UTF-8\?B\?/);
    expect(encodeWord('Plain')).toBe('Plain');
  });
  it('dot-stuffs lines that start with a dot', () => {
    expect(dotStuff('a\r\n.b\r\n..c')).toBe('a\r\n..b\r\n...c');
  });
  it('includes a calendar attachment', () => {
    const ics = buildIcs({ uid: 'u1@pbt', title: 'Wheel Throwing, Monday', date: '2027-01-11', start: '18:00', end: '20:30', tz: 'America/Winnipeg', location: '1325 Markham Rd', description: 'See you', weeks: 6 });
    expect(ics).toContain('RRULE:FREQ=WEEKLY;COUNT=6');
    expect(ics).toContain('DTSTART;TZID=America/Winnipeg:20270111T180000');
    expect(ics).toContain('SUMMARY:Wheel Throwing\\, Monday');
    const m = buildMime({ ...base, ics: { filename: 'booking.ics', content: ics } }, { messageId: 'x@y' });
    expect(m).toContain('Content-Type: text/calendar');
  });
  it('makes a readable plain-text version', () => {
    expect(htmlToText('<p>Dear <strong>Ana</strong>,<br>See you &amp; bye</p>')).toBe('Dear Ana,\nSee you & bye');
  });
});
