import { describe, expect, it } from 'vitest';
import { interstitialDue, REWARDED_AD_COINS, REWARDED_DAILY_CAP } from '../src/ads';

describe('ads (doc 11 §2)', () => {
  it('pays 15 coins a rewarded video, up to 10 a day', () => {
    expect([REWARDED_AD_COINS, REWARDED_DAILY_CAP]).toEqual([15, 10]);
  });

  it('shows an interstitial after every 2nd finished match, from the first session', () => {
    const due = [1, 2, 3, 4, 5, 6].map((n) =>
      interstitialDue({ completedMatches: n, sessions: 1, hasPass: false }),
    );
    expect(due).toEqual([false, true, false, true, false, true]);
  });

  it("can keep a new player's first sessions free", () => {
    const at = (sessions: number) =>
      interstitialDue({ completedMatches: 2, sessions, hasPass: false, freeSessions: 2 });
    expect([at(1), at(2), at(3)]).toEqual([false, false, true]);
  });

  it('never for the Sabi Pass, nor before a match', () => {
    expect(interstitialDue({ completedMatches: 2, sessions: 5, hasPass: true })).toBe(false);
    expect(interstitialDue({ completedMatches: 0, sessions: 5, hasPass: false })).toBe(false);
    expect(interstitialDue({ completedMatches: 4, sessions: 5, hasPass: false, every: 4 })).toBe(true);
  });
});
