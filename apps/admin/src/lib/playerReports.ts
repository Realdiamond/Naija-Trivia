/** How the console words players' reports on other players (doc 10 §1). */
import type { AdminPlayerReport } from '@sheyyousabi/shared-types';

export const REPORT_REASON: Record<AdminPlayerReport['reason'], string> = {
  username: 'Rude or offensive name',
  cheating: 'Cheating',
  harassment: 'Bullying or harassment',
  other: 'Something else',
};

export const REPORT_PLACE: Record<AdminPlayerReport['place'], string> = {
  profile: 'their profile',
  duel: 'a duel',
  friends: 'the friends list',
};
