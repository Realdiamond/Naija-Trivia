/**
 * The player's friends, the requests waiting for them and the ones they sent. Looked at now and
 * then while the game is open, so a new request shows without notifications (the owner's ask of
 * 8 Nov 2026): in a banner, on Home and as a dot on the Profile tab.
 */
import { useQuery } from '@tanstack/react-query';
import { routes, type FriendsResponse } from '@sheyyousabi/shared-types';
import { api } from '../../api';
import { useSession } from '../../auth/session';

export const friendsKey = ['friends'] as const;

export function useFriends() {
  const account = useSession((s) => s.status === 'account');
  return useQuery({
    queryKey: friendsKey,
    queryFn: () => api.get<FriendsResponse>(routes.friends()),
    enabled: account,
    refetchInterval: account ? 60_000 : false,
    refetchOnWindowFocus: true,
  });
}

/** Requests waiting for the player (guests have none: friends need an account). */
export function useIncomingRequests() {
  const account = useSession((s) => s.status === 'account');
  const friends = useFriends();
  return account ? (friends.data?.incoming ?? []) : [];
}
