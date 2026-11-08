/**
 * The banners that drop in at the top of any screen (a duel turn, a friend request): one at a
 * time, the other waits for it to go. Neither shows while a question may be on screen.
 */
import { create } from 'zustand';

/** Screens where a question may be on: banners wait until the player leaves them. */
export const QUESTION_SCREENS = [
  /^\/duel\//,
  /^\/daily\/play/,
  /^\/party\/[A-Z0-9]/,
  /^\/practice\/play/,
  /^\/taste/,
  /^\/one-phone/,
];

export const useTopBanner = create<{ owner: string | null }>(() => ({ owner: null }));

/** True when `who` may show now (nobody else is). */
export function claimTop(who: string): boolean {
  const owner = useTopBanner.getState().owner;
  if (owner && owner !== who) return false;
  if (owner !== who) useTopBanner.setState({ owner: who });
  return true;
}

export function releaseTop(who: string): void {
  if (useTopBanner.getState().owner === who) useTopBanner.setState({ owner: null });
}
