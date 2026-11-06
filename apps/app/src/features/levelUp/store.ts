/**
 * The level-up celebration's state. Each time the player's profile loads, its level is compared
 * with the last level this device celebrated (kept in storage, per player): a higher one waits
 * here to be shown, and is remembered once the player closes the celebration, so it shows once
 * even if the app closes first. The first level a device sees is only remembered.
 *
 * Results screens call useLevelMoment: it loads the profile again, so XP the game just paid moves
 * the level at once, and lets the celebration appear over the results.
 */
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { create } from 'zustand';
import { routes, type Me } from '@sheyyousabi/shared-types';
import { api } from '../../api';
import { queryClient } from '../../api/queryClient';
import { useSession } from '../../auth/session';
import { storage } from '../../platform/storage';
import { levelReached, savedLevel, type LevelReached } from './rules';

interface LevelUpState {
  /** The levels waiting to be celebrated, for the player who reached them. */
  shown: (LevelReached & { userId: string }) | null;
  /** Results screens on show (useLevelMoment): the celebration may appear over them. */
  moments: number;
}

export const useLevelUp = create<LevelUpState>(() => ({ shown: null, moments: 0 }));

const key = (userId: string) => `level_seen.${userId}`;
/** The last level celebrated per player, once read from storage. */
const seen = new Map<string, number>();
/** One check at a time, so two profile loads in a row read and write storage in order. */
let queue: Promise<void> = Promise.resolve();

async function note(userId: string, level: number): Promise<void> {
  let last = seen.get(userId);
  if (last === undefined) {
    const saved = savedLevel(await storage.getItem(key(userId)));
    if (saved === null) {
      remember(userId, level);
      return;
    }
    last = saved;
    seen.set(userId, saved);
  }
  const reached = levelReached(last, level);
  if (!reached) {
    // Lower than remembered (an account put back by staff): start again from here.
    if (level < last) remember(userId, level);
    return;
  }
  const waiting = useLevelUp.getState().shown;
  const from = waiting?.userId === userId ? Math.min(waiting.from, reached.from) : reached.from;
  useLevelUp.setState({ shown: { userId, from, to: level } });
}

function remember(userId: string, level: number): void {
  seen.set(userId, level);
  void storage.setItem(key(userId), String(level));
}

/** The player closed the celebration: remember the level so it shows once. */
export function dismissLevelUp(): void {
  const shown = useLevelUp.getState().shown;
  if (!shown) return;
  remember(shown.userId, shown.to);
  useLevelUp.setState({ shown: null });
}

const fetchMe = () =>
  queryClient.fetchQuery({ queryKey: ['me'], queryFn: () => api.get<Me>(routes.me()), staleTime: 0 });

/** At start-up: watch every profile load, and load it again when the app comes back to the front. */
export function startLevelWatch(): () => void {
  const stopWatching = queryClient.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'success') return;
    if (event.query.queryKey.length !== 1 || event.query.queryKey[0] !== 'me') return;
    const me = event.query.state.data as Me | undefined;
    if (!me) return;
    queue = queue.then(() => note(me.id, me.level)).catch(() => undefined);
  });
  // A duel a friend finished while the app was away may have paid XP.
  const sub = AppState.addEventListener('change', (state) => {
    const { status } = useSession.getState();
    if (state === 'active' && (status === 'guest' || status === 'account'))
      void fetchMe().catch(() => undefined);
  });
  return () => {
    stopWatching();
    sub.remove();
  };
}

/**
 * On a results screen, once the game's XP is paid (`active`): load the profile again and let the
 * celebration appear over the results rather than wait for the next screen.
 */
export function useLevelMoment(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    useLevelUp.setState((s) => ({ moments: s.moments + 1 }));
    void fetchMe().catch(() => undefined);
    return () => useLevelUp.setState((s) => ({ moments: s.moments - 1 }));
  }, [active]);
}
