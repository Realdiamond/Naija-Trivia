/** Switches a staff player's phone to Google's test ads (ads/testMode.ts). */
import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { routes, type Me } from '@sheyyousabi/shared-types';
import { api } from '../api';
import { useSession } from '../auth/session';
import { DEV_BUILD, useAdsTestMode } from './testMode';

export function AdsTestMode() {
  const status = useSession((s) => s.status);
  const me = useQuery({
    queryKey: ['me'],
    queryFn: () => api.get<Me>(routes.me()),
    enabled: status === 'account',
  });
  const staff = me.data?.staff === true;
  useEffect(() => {
    useAdsTestMode.setState({ on: DEV_BUILD || staff });
  }, [staff]);
  return null;
}
