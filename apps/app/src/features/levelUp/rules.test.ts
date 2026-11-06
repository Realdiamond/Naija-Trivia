import { describe, expect, it } from 'vitest';
import { duringGame, levelReached, savedLevel } from './rules';

describe('the level-up celebration', () => {
  it('celebrates a level above the last one shown, one level or several', () => {
    expect(levelReached(1, 2)).toEqual({ from: 1, to: 2 });
    expect(levelReached(3, 5)).toEqual({ from: 3, to: 5 });
  });

  it('stays quiet for the same level, a lower one, or the first level a device sees', () => {
    expect(levelReached(2, 2)).toBeNull();
    expect(levelReached(4, 3)).toBeNull();
    // A new install or a new account: whatever level it is, it is remembered, not celebrated.
    expect(levelReached(null, 7)).toBeNull();
  });

  it('trusts only a whole level it saved itself', () => {
    expect(savedLevel('3')).toBe(3);
    expect(savedLevel(null)).toBeNull();
    for (const junk of ['', 'abc', '0', '-2', '2.5']) expect(savedLevel(junk), junk).toBeNull();
  });

  it('waits while a question can be on screen', () => {
    for (const path of [
      '/taste',
      '/daily/play',
      '/duel/d_123',
      '/party/AB3CD',
      '/r/AB3CD',
      '/practice/food',
    ]) {
      expect(duringGame(path), path).toBe(true);
    }
    for (const path of [
      '/home',
      '/',
      '/play',
      '/practice',
      '/party',
      '/party/join',
      '/daily/12',
      '/taste-result',
    ]) {
      expect(duringGame(path), path).toBe(false);
    }
  });
});
