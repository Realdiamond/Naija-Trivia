import { beforeEach, describe, expect, it } from 'vitest';
import { countMatch, countSession } from './pacing';

// The web build's storage is localStorage; a Map stands in for it here.
const store = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  },
});

describe('interstitial pacing (step 2.4c)', () => {
  beforeEach(() => store.clear());

  it('after every 2nd finished game from the first session, each game counted once', async () => {
    await countSession();
    expect(await countMatch('duel:a')).toBe(false);
    expect(await countMatch('onephone:b')).toBe(true);
    // Opening an old result again counts nothing.
    expect(await countMatch('onephone:b')).toBe(false);
    expect(await countMatch('duel:c')).toBe(false);
    expect(await countMatch('duel:d')).toBe(true);
  });

  it('none in the sessions LiveOps keeps free', async () => {
    await countSession();
    const due = [];
    for (let i = 1; i <= 4; i++) due.push(await countMatch(`duel:${i}`, 2, 1));
    expect(due).toEqual([false, false, false, false]);
    await countSession();
    expect(await countMatch('duel:5', 2, 1)).toBe(false);
    expect(await countMatch('duel:6', 2, 1)).toBe(true);
  });
});
