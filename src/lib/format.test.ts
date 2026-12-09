import { describe, expect, it } from 'vitest';
import { addDays, addMinutes, formatTime, joinName, money, normPhone, prettyPhone, splitName, taxCents, todayIn } from './format';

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

describe('phone numbers (one standard form)', () => {
  it('keeps the form the checkout sends', () => {
    expect(normPhone('+12045550101')).toBe('+12045550101');
    expect(normPhone('+447911123456')).toBe('+447911123456');
    expect(normPhone('+2348031234567')).toBe('+2348031234567');
  });
  it('tidies Canadian/US numbers typed in other ways', () => {
    expect(normPhone('(204) 555-0101')).toBe('+12045550101');
    expect(normPhone('204.555.0101')).toBe('+12045550101');
    expect(normPhone('1 204 555 0101')).toBe('+12045550101');
    expect(normPhone('+1 204 555 0101')).toBe('+12045550101');
  });
  it('says empty for an empty box and refuses what is not a phone number', () => {
    expect(normPhone('  ')).toBe('');
    for (const bad of ['12345', 'call me', '555-0101', '+1 204 555 010', '+1 104 555 0101', '+0123456789', '08031234567', '2045550101x', '+1234567890123456']) expect(normPhone(bad)).toBeNull();
  });
  it('shows a Canadian number nicely and anything else as it is', () => {
    expect(prettyPhone('+12045550101')).toBe('+1 (204) 555-0101');
    expect(prettyPhone('+447911123456')).toBe('+447911123456');
    expect(prettyPhone(null)).toBe('');
  });
});

describe('names', () => {
  it('joins the two boxes and splits one box at the first space', () => {
    expect(joinName(' Ama ', ' Mensah ')).toBe('Ama Mensah');
    expect(splitName('Ama Kofi Mensah')).toEqual({ first: 'Ama', last: 'Kofi Mensah' });
    expect(splitName('Cher')).toEqual({ first: 'Cher', last: '' });
  });
});
