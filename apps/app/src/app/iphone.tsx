/**
 * sheyyousabi.app/iphone (the owner's ask of 7 Nov 2026): the link to send iPhone players. The
 * game has no App Store app yet; this shows how to put the web app on the home screen in three
 * taps, then starts the game. On an Android phone it points to Google Play instead.
 */
import { Linking, Platform, StyleSheet, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { useT } from '../i18n';
import { isIos, isStandalone } from '../platform/browser';
import { IosSteps } from '../features/install/IosGuide';
import { PLAY_WEB_URL } from '../features/liveops/updates';
import { Button } from '../ui/Button';
import { Screen } from '../ui/Screen';
import { Text } from '../ui/Text';
import { colors } from '../ui/theme';

export default function Iphone() {
  const t = useT();
  if (Platform.OS !== 'web') return <Redirect href="/" />;
  const installed = isStandalone();
  const android = /Android/i.test(navigator.userAgent);
  return (
    <Screen
      contentStyle={styles.content}
      footer={
        <Button label={t('install.playNow')} onPress={() => router.replace('/')} testID="iphone-play" />
      }
    >
      <Text variant="title" accessibilityRole="header">
        {t('install.guideTitle')}
      </Text>
      {installed ? (
        <Text variant="body" color={colors.correctInk} testID="iphone-installed">
          {t('install.done')}
        </Text>
      ) : (
        <>
          <Text variant="bodySoft">{t('install.guideBody')}</Text>
          <IosSteps />
        </>
      )}
      {!installed && !isIos() && android ? (
        <View style={styles.android}>
          <Text variant="bodySoft">{t('install.notIphone')}</Text>
          <Button
            label={t('install.googlePlay')}
            variant="outline"
            size="medium"
            onPress={() => void Linking.openURL(PLAY_WEB_URL)}
            testID="iphone-play-store"
          />
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { gap: 14 },
  android: { gap: 8 },
});
