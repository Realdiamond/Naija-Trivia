/**
 * app.json plus what depends on the build:
 * - Firebase for push notifications (google-services.json).
 * - The links the app opens itself (doc 09 §5): challenge, duel and Daily links on the web app's
 *   domain open the installed app instead of the browser. Android checks
 *   {LINK_HOST}/.well-known/assetlinks.json, iOS /.well-known/apple-app-site-association; the
 *   API serves both once ANDROID_CERT_SHA256 / APPLE_TEAM_ID are set.
 * - AdMob (step 2.4c): ADMOB_ANDROID_APP_ID and ADMOB_IOS_APP_ID (AdMob → Apps → App settings).
 *   Without them the build uses Google's sample app ids, which only ever show test ads. The
 *   "react-native-google-mobile-ads" section in app.json only repeats the default ads SDK: the
 *   library's Android build (17.2.0) fails when app.json has no such section (it sets the wrong
 *   property name), and the app id still comes from here.
 * - Crash reports (step 2.8e): EXPO_PUBLIC_SENTRY_DSN turns them on. With SENTRY_ORG and
 *   SENTRY_PROJECT too (and SENTRY_AUTH_TOKEN as an EAS secret), the build uploads its source
 *   maps, so reports show our code rather than the minified bundle.
 */
import { existsSync } from 'node:fs';
import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * Firebase's Android config (Firebase console → Project settings → Your apps → Android app
 * ng.sheyyousabi.app → google-services.json). It only identifies the app to Firebase, so it lives in
 * the repo as apps/app/google-services.json; GOOGLE_SERVICES_JSON points a build at another one.
 */
const googleServicesFile =
  process.env.GOOGLE_SERVICES_JSON ??
  (existsSync('./google-services.json') ? './google-services.json' : undefined);

/**
 * The web app's domains the app opens links for; set LINK_HOST (comma-separated) for a build that
 * points somewhere else. The first is the main one; others keep older links opening in the app.
 */
const hosts = (process.env.LINK_HOST ?? 'sheyyousabi.app')
  .split(',')
  .map((h) => h.trim())
  .filter(Boolean);
// Party links too (the owner's ask of 7 Nov 2026): a player with the app joins as themselves.
const paths = ['/d/', '/duel/', '/daily/', '/u/', '/r/'];

/** Google's published sample app ids: test ads only. App ids are not secret. */
const ADMOB_SAMPLE = {
  android: 'ca-app-pub-3940256099942544~3347511713',
  ios: 'ca-app-pub-3940256099942544~1458002511',
};

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...(config as ExpoConfig),
  android: {
    ...config.android,
    ...(googleServicesFile ? { googleServicesFile } : {}),
    intentFilters: [
      {
        action: 'VIEW',
        autoVerify: true,
        data: hosts.flatMap((host) => paths.map((pathPrefix) => ({ scheme: 'https', host, pathPrefix }))),
        category: ['BROWSABLE', 'DEFAULT'],
      },
    ],
  },
  ios: {
    ...config.ios,
    associatedDomains: hosts.map((host) => `applinks:${host}`),
  },
  plugins: [
    ...(config.plugins ?? []),
    // No code shrinking in release builds: R8 removed classes that libraries load by name, and
    // the first release build closed as it opened (WorkManager's database, used by the ads,
    // Firebase and notification libraries). Bigger app, but every library works as built.
    [
      'expo-build-properties',
      { android: { enableMinifyInReleaseBuilds: false, enableShrinkResourcesInReleaseBuilds: false } },
    ],
    [
      'react-native-google-mobile-ads',
      {
        androidAppId: process.env.ADMOB_ANDROID_APP_ID ?? ADMOB_SAMPLE.android,
        iosAppId: process.env.ADMOB_IOS_APP_ID ?? ADMOB_SAMPLE.ios,
      },
    ],
    ...(process.env.SENTRY_ORG && process.env.SENTRY_PROJECT
      ? [
          [
            '@sentry/react-native/expo',
            { organization: process.env.SENTRY_ORG, project: process.env.SENTRY_PROJECT },
          ] as [string, Record<string, string>],
        ]
      : []),
  ],
});
