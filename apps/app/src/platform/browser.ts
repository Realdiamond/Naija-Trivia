/** Which browser the web app is in, where that changes what it can offer. */

/** Safari on iPhone or iPad (iPadOS asks for desktop sites and says it is a Mac). */
export function isIos(): boolean {
  return (
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

/**
 * A browser inside another app (Instagram, Facebook, TikTok, the Google app…): it can't add to
 * the Home Screen, so the page has to be opened in Safari first.
 */
export function inAppBrowser(): boolean {
  return /FBAN|FBAV|FB_IAB|Instagram|Line\/|Snapchat|TikTok|musical_ly|BytedanceWebview|Twitter|GSA\/|WhatsApp/i.test(
    navigator.userAgent,
  );
}

/** Opened from the Home Screen as an installed app, not in a browser tab. */
export function isStandalone(): boolean {
  return (
    (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    window.matchMedia?.('(display-mode: standalone)').matches === true
  );
}

/** An Android phone or tablet's browser: there the game is on Google Play. */
export function isAndroid(): boolean {
  return /Android/i.test(navigator.userAgent);
}
