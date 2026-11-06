/**
 * The level-up celebration's rules: when a new level is worth a celebration, and where it may
 * appear. Kept pure so they are tested on their own (rules.test.ts).
 */

export interface LevelReached {
  from: number;
  to: number;
}

/**
 * The levels to celebrate, given the last level this device showed the player (null when it has
 * never seen one: a new install or a new account, which is remembered quietly) and the level now.
 */
export function levelReached(seen: number | null, level: number): LevelReached | null {
  if (seen === null || !Number.isInteger(seen) || level <= seen) return null;
  return { from: seen, to: level };
}

/** A level remembered on the device, or null when there is none worth trusting. */
export function savedLevel(saved: string | null): number | null {
  if (saved === null) return null;
  const level = Number(saved);
  return Number.isInteger(level) && level >= 1 ? level : null;
}

/**
 * Screens where a question can be on screen with its clock running: the taste test, the Daily
 * being played, a duel, a party room and a practice game. The celebration waits there, unless the
 * screen shows its results (useLevelMoment), and appears on the next screen otherwise.
 */
export function duringGame(pathname: string): boolean {
  return (
    pathname === '/taste' ||
    pathname === '/daily/play' ||
    /^\/duel\/[^/]+/.test(pathname) ||
    /^\/party\/(?!join\/?$)[^/]+/.test(pathname) ||
    /^\/r\/[^/]+/.test(pathname) ||
    /^\/practice\/[^/]+/.test(pathname)
  );
}
