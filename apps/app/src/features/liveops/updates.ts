/**
 * When the app should ask for an update (the owner's ask of 7 Nov 2026): staff set the store's
 * newest version, and the oldest that still works, on the console (LiveOps → App versions).
 * Below the oldest, the app asks before anything else; below the newest, it offers the update
 * once per version. Kept pure for its tests (updates.test.ts).
 */
import { compareVersionStrings, type AppVersions } from '@sheyyousabi/shared-types';

export type UpdateNeed = 'required' | 'available' | null;

export function updateNeed(appVersion: string, versions: AppVersions | null | undefined): UpdateNeed {
  if (!versions || !/^\d+(\.\d+){0,3}$/.test(appVersion)) return null;
  if (versions.min && compareVersionStrings(appVersion, versions.min) < 0) return 'required';
  if (versions.latest && compareVersionStrings(appVersion, versions.latest) < 0) return 'available';
  return null;
}

/** The store page to update from: the Play Store app when it can open, its web page otherwise. */
export const PLAY_APP_URL = 'market://details?id=ng.sheyyousabi.app';
export const PLAY_WEB_URL = 'https://play.google.com/store/apps/details?id=ng.sheyyousabi.app';
/** Not on the App Store yet: iPhones aren't asked to update until this is the app's page there. */
export const APP_STORE_URL: string | null = null;
