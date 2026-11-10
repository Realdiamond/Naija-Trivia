/**
 * Android: saves the address of the player's own Google sign-in for reminder emails, without
 * asking (the owner's ask of 10 Nov 2026). Players who signed up before addresses were kept get
 * theirs the next time they open the app: Google hands the phone a fresh token for the account it
 * last signed in with, and the server keeps the address only if that account is this player's.
 * Tried at most once a day, and never inside Lagos Life.
 */
import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { routes, type Me, type SaveEmailResponse } from '@sheyyousabi/shared-types';
import { api } from '../../api';
import { silentGoogleIdToken } from '../../auth/GoogleButton';
import { useSession } from '../../auth/session';
import { PLATFORM } from '../../config';
import { storage } from '../../platform/storage';
import { embedded } from '../vatar/embed';

let tried = false;

export function EmailKeeper() {
  const status = useSession((s) => s.status);
  const queryClient = useQueryClient();
  const me = useQuery({
    queryKey: ['me'],
    queryFn: () => api.get<Me>(routes.me()),
    enabled: status === 'account' && PLATFORM === 'android' && !embedded,
  });
  const player = me.data;

  useEffect(() => {
    if (!player || player.email || !player.has_google || tried) return;
    tried = true;
    void (async () => {
      const key = `sheyyousabi.googleEmail.${player.id}`;
      const today = new Date().toISOString().slice(0, 10);
      if ((await storage.getItem(key)) === today) return;
      await storage.setItem(key, today);
      const token = await silentGoogleIdToken().catch(() => null);
      if (!token) return;
      const saved = await api
        .post<SaveEmailResponse>(routes.meEmailGoogle(), { id_token: token })
        .catch(() => null);
      if (saved?.email) void queryClient.invalidateQueries({ queryKey: ['me'] });
    })();
  }, [player, queryClient]);

  return null;
}
