/**
 * Test ads for staff and development builds (AdMob behavioural policies, checked 11 Nov 2026):
 * publishers may not view or click their own live ads, even to test them, so the owner's and
 * staff's phones get Google's test ads, labelled "Test Ad", never ours. Set from the profile.
 */
import { create } from 'zustand';

/** A development build (unknown outside React Native, e.g. in unit tests). */
export const DEV_BUILD = typeof __DEV__ !== 'undefined' && __DEV__;

export const useAdsTestMode = create<{ on: boolean }>(() => ({ on: DEV_BUILD }));

/** Our ad unit when there is one and this isn't a test phone; else Google's test unit. */
export function adUnit(ours: string | undefined, test: string): string {
  return ours && !useAdsTestMode.getState().on ? ours : test;
}
