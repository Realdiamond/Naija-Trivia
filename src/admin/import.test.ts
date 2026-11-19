import { describe, expect, it } from 'vitest';
import { mapHeaders, parseCsv, parseDate, parseMoney, parseTime } from './import';

describe('launch import helpers', () => {
  it('reads CSV with quotes, commas inside cells, CRLF and a BOM', () => {
    const rows = parseCsv('﻿Name,Email,Note\r\n"Smith, Ana",ana@example.com,"said ""hi""\nline 2"\r\n\r\nBo,bo@example.com,\r\n');
    expect(rows).toEqual([['Name', 'Email', 'Note'], ['Smith, Ana', 'ana@example.com', 'said "hi"\nline 2'], ['Bo', 'bo@example.com', '']]);
  });
  it('detects semicolon and tab files', () => {
    expect(parseCsv('a;b\n1;2')[1]).toEqual(['1', '2']);
    expect(parseCsv('a\tb\n1\t2')[1]).toEqual(['1', '2']);
  });
  it('finds columns by their usual names', () => {
    const m = mapHeaders(['Customer Name', 'Customer E-mail', 'Start Time'], { name: ['name', 'customer name'], email: ['email', 'customer email'], phone: ['phone'], date: ['date', 'start time'] });
    expect(m).toEqual({ name: 0, email: 1, phone: -1, date: 2 });
  });
  it('reads the date formats old exports use', () => {
    expect(parseDate('2027-01-11 18:00:00')).toBe('2027-01-11');
    expect(parseDate('January 11, 2027 6:00 pm')).toBe('2027-01-11');
    expect(parseDate('Jan 5th, 2027')).toBe('2027-01-05');
    expect(parseDate('11 January 2027')).toBe('2027-01-11');
    expect(parseDate('01/11/2027')).toBe('2027-01-11');
    expect(parseDate('25/01/2027')).toBe('2027-01-25');
    expect(parseDate('February 30, 2027')).toBeNull();
    expect(parseDate('soon')).toBeNull();
  });
  it('reads times', () => {
    expect(parseTime('January 11, 2027 6:00 pm')).toBe('18:00');
    expect(parseTime('2027-01-11 18:30:00')).toBe('18:30');
    expect(parseTime('10am')).toBe('10:00');
    expect(parseTime('12:15 AM')).toBe('00:15');
    expect(parseTime('January 11, 2027')).toBeNull();
  });
  it('reads money', () => {
    expect(parseMoney('$1,250.50')).toBe(125050);
    expect(parseMoney('50')).toBe(5000);
    expect(parseMoney('50.5 CAD')).toBe(5050);
    expect(parseMoney('free')).toBeNull();
  });
});
