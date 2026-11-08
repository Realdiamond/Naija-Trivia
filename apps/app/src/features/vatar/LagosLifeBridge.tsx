/**
 * Inside Lagos Life, while the game is open (8 Nov 2026): purchases paid but not yet given (the
 * game closed during a payment, or one confirmed after the pay sheet) are checked and given, and
 * the player's XP goes to Lagos Life's leaderboard as it grows.
 */
import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { routes, type Me } from '@sheyyousabi/shared-types';
import { api } from '../../api';
import { useSession } from '../../auth/session';
import { walletKeys } from '../economy/api';
import { embedded, submitXp, watchPurchases } from './embed';

export function LagosLifeBridge() {
  const account = useSession((s) => s.status === 'account');
  const queryClient = useQueryClient();
  const me = useQuery({
    queryKey: ['me'],
    queryFn: () => api.get<Me>(routes.me()),
    enabled: embedded && account,
  });

  useEffect(() => {
    if (!embedded || !account) return;
    let stop: (() => void) | null = null;
    let live = true;
    void watchPurchases(() => {
      void queryClient.invalidateQueries({ queryKey: walletKeys.all });
      void queryClient.invalidateQueries({ queryKey: ['lagos-life'] });
    })
      .then((unsubscribe) => {
        if (live) stop = unsubscribe;
        else unsubscribe();
      })
      .catch(() => undefined);
    return () => {
      live = false;
      stop?.();
    };
  }, [account, queryClient]);

  const xp = me.data ? Number(me.data.xp) : 0;
  useEffect(() => {
    if (xp > 0) submitXp(xp);
  }, [xp]);

  return null;
}
