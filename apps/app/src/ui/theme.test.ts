import { describe, expect, it } from 'vitest';
import { category, rememberCategories, tintOf } from './theme';

describe('category looks', () => {
  it('shows a category added on the console with its own name, emoji and colour', () => {
    expect(category('campus').emoji).toBe('❓');
    rememberCategories([{ id: 'campus', name_en: 'Campus Life', emoji: '🎓', color_hex: '#2e86c1' }]);
    expect(category('campus')).toEqual({
      color: '#2E86C1',
      tint: tintOf('#2E86C1'),
      name: 'Campus Life',
      short: 'Campus',
      emoji: '🎓',
      blurb: '',
    });
  });

  it('keeps the six tuned looks, and copes with a missing colour or emoji', () => {
    rememberCategories([
      { id: 'slang', name_en: 'Something else', emoji: '🙃', color_hex: '#000000' },
      { id: 'plain', name_en: 'Plain', emoji: null, color_hex: 'red' },
    ]);
    expect(category('slang').name).toBe('Slang & Pidgin');
    expect(category('plain')).toMatchObject({ emoji: '⭐', short: 'Plain' });
    expect(category('plain').color).toMatch(/^#[0-9A-F]{6}$/i);
  });

  it('washes a colour most of the way to white', () => {
    expect(tintOf('#000000')).toBe('#E0E0E0');
    expect(tintOf('#FFFFFF')).toBe('#FFFFFF');
  });
});
