import { describe, expect, it } from 'vitest';
import { compact, heatText } from './charts';

describe('heatmap counts', () => {
  it('fit a cell', () => {
    expect(compact(7)).toBe('7');
    expect(compact(999)).toBe('999');
    expect(compact(1000)).toBe('1k');
    expect(compact(1234)).toBe('1.2k');
    expect(compact(25_400)).toBe('25k');
  });

  it('are dark on pale cells and white on dark ones', () => {
    expect(heatText(0.15)).toBe('var(--ink)');
    expect(heatText(0.5)).toBe('var(--ink)');
    expect(heatText(1)).toBe('#fff');
  });
});
