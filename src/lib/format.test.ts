import { describe, expect, it } from 'vitest';
import { addDays, addMinutes, formatTime, money, taxCents, todayIn } from './format';

describe('money', () => {
  it('drops cents on whole dollars and keeps them otherwise', () => {
    expect(money(35000)).toBe('CA$350');
    expect(money(1750)).toBe('CA$17.50');
    expect(money(123456)).toBe('CA$1,234.56');
  });
});

describe('taxCents (GST added on top)', () => {
  it('is 5% of the subtotal, rounded to the cent', () => {
    expect(taxCents(35000, 5)).toBe(1750);
    expect(taxCents(2500, 5)).toBe(125);
    expect(taxCents(4810, 5)).toBe(241); // 240.5 rounds up
  });
});

describe('dates', () => {
  it('adds days across the November DST change without drifting', () => {
    expect(addDays('2026-10-26', 7)).toBe('2026-11-02');
    expect(addDays('2027-01-11', 35)).toBe('2027-02-15');
  });
  it('uses the studio timezone for "today"', () => {
    // 03:00 UTC on Nov 17 is still the evening of Nov 16 in Winnipeg
    expect(todayIn('America/Winnipeg', new Date('2026-11-17T03:00:00Z'))).toBe('2026-11-16');
  });
  it('formats times the way the studio writes them', () => {
    expect(formatTime('18:00')).toBe('6 pm');
    expect(formatTime('10:30')).toBe('10:30 am');
    expect(formatTime('12:00')).toBe('12 pm');
    expect(addMinutes('18:00', 150)).toBe('20:30');
  });
});
