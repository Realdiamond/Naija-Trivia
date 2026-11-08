/**
 * Pointing web players to the Android app on Google Play (the owner's ask of 8 Nov 2026): a
 * "Get the app" button on Welcome and a card on Home in Android browsers, and a QR code in the
 * computer's side menu. iPhones keep "Add to Home Screen" (no App Store app yet), and the app
 * itself never shows any of it.
 */
import { Linking, Platform } from 'react-native';
import { trackEvent } from '../../analytics';
import { isAndroid, isIos } from '../../platform/browser';
import { PLAY_WEB_URL } from '../liveops/updates';
import { embedded } from '../vatar/embed';

export type GetAppPlace = 'welcome' | 'home' | 'side_nav';

const onWeb = Platform.OS === 'web' && typeof navigator !== 'undefined';

/** The web app in an Android browser (not inside Lagos Life, where games may not send people out). */
export const androidWeb = onWeb && !embedded && isAndroid();
/** The web app on a computer (not a phone or an iPad): the side menu offers the QR code. */
export const computerWeb = onWeb && !embedded && !isAndroid() && !isIos();

/** Opens the Play Store page (Android opens it in the Play Store app) and counts the tap. */
export function openPlayStore(where: GetAppPlace): void {
  trackEvent('get_app_clicked', { where });
  void Linking.openURL(PLAY_WEB_URL);
}
