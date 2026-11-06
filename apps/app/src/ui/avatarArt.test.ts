import { AvatarId } from '@sheyyousabi/shared-types';
import { describe, expect, it } from 'vitest';
import { AVATARS, avatarShapes, type Shape } from './avatarArt';

/** Every number a shape is drawn with, children of a clip included. */
function numbers(shapes: Shape[]): number[] {
  return shapes.flatMap((s) => {
    if (s.el === 'clip') return numbers(s.children);
    if (s.el === 'path') return (s.d.match(/-?\d*\.?\d+/g) ?? []).map(Number);
    return Object.values(s).filter((v): v is number => typeof v === 'number');
  });
}

describe('the avatars', () => {
  it('keep the six starter ids that players already have, first', () => {
    expect(AVATARS.slice(0, 6).map((a) => a.id)).toEqual([
      'av_ankara_purple',
      'av_agbada_green',
      'av_kaftan_blue',
      'av_gele_red',
      'av_buba_brown',
      'av_jersey_black',
    ]);
  });

  it('are 24, each with an id the API accepts, a name and a disc colour', () => {
    expect(AVATARS).toHaveLength(24);
    expect(new Set(AVATARS.map((a) => a.id)).size).toBe(AVATARS.length);
    expect(new Set(AVATARS.map((a) => a.name)).size).toBe(AVATARS.length);
    for (const a of AVATARS) {
      expect(AvatarId.safeParse(a.id).success, a.id).toBe(true);
      expect(a.color, a.id).toMatch(/^#[0-9A-F]{6}$/i);
    }
  });

  it('each draw a whole person in plain numbers, and an unknown id draws nothing', () => {
    for (const a of AVATARS) {
      const shapes = avatarShapes(a.id);
      expect(shapes?.length, a.id).toBeGreaterThan(10);
      expect(numbers(shapes ?? []).every(Number.isFinite), a.id).toBe(true);
    }
    expect(avatarShapes('av_ankara_1')).toBeNull();
    expect(avatarShapes(null)).toBeNull();
  });
});
