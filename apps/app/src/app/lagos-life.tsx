/**
 * Where Lagos Life opens the game (the owner's ask of 8 Nov 2026; the Game URL in Vatar's
 * dashboard is https://sheyyousabi.app/lagos-life/). The session store has already asked Lagos
 * Life who is playing (features/vatar/embed.ts): a first-timer picks a language and plays the
 * taste test, anyone else goes home. Opened in a normal browser tab, it says where to go instead.
 */
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { restoreSession, useSession } from '../auth/session';
import { openedOutsideLagosLife, useLagosLife } from '../features/vatar/embed';
import { useT } from '../i18n';
import { Button } from '../ui/Button';
import { Screen } from '../ui/Screen';
import { Text } from '../ui/Text';
import { colors } from '../ui/theme';

export default function LagosLife() {
  const t = useT();
  const status = useSession((s) => s.status);
  const firstRun = useLagosLife((s) => s.firstRun);

  if (openedOutsideLagosLife) {
    return (
      <Screen>
        <View style={styles.middle} testID="lagos-life-outside">
          <Text variant="heading" align="center">
            {t('lagosLife.outsideTitle')}
          </Text>
          <Text variant="bodySoft" align="center">
            {t('lagosLife.outsideBody')}
          </Text>
          <Button label={t('lagosLife.playHere')} onPress={() => router.replace('/')} />
        </View>
      </Screen>
    );
  }
  if (status === 'account') return <Redirect href={firstRun ? '/welcome' : '/home'} />;
  if (status === 'loading') {
    return (
      <View style={styles.splash} testID="lagos-life-loading">
        <ActivityIndicator color={colors.white} size="large" />
      </View>
    );
  }
  return (
    <Screen>
      <View style={styles.middle} testID="lagos-life-failed">
        <Text variant="heading" align="center">
          {t('lagosLife.failed')}
        </Text>
        <Button label={t('error.retry')} onPress={() => void restoreSession()} testID="lagos-life-retry" />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  splash: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary },
  middle: { flex: 1, justifyContent: 'center', gap: 16 },
});
