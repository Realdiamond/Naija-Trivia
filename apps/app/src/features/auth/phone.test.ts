import { describe, expect, it } from 'vitest';
import { groupPhone } from './phone';

describe('groupPhone', () => {
  it('groups a number with the 0 like the placeholder', () => {
    expect(groupPhone('08031234567')).toBe('0803 123 4567');
    expect(groupPhone('0803')).toBe('0803');
    expect(groupPhone('08031')).toBe('0803 1');
    expect(groupPhone('0803-123-4567')).toBe('0803 123 4567');
  });

  it('groups one without the 0', () => {
    expect(groupPhone('8031234567')).toBe('803 123 4567');
  });

  it('leaves +234 and 234 numbers as typed', () => {
    expect(groupPhone('+234 803 123 4567')).toBe('+234 803 123 4567');
    expect(groupPhone('2348031234567')).toBe('2348031234567');
  });

  it('keeps extra digits rather than dropping them', () => {
    expect(groupPhone('080312345678')).toBe('0803 123 4567 8');
  });
});
