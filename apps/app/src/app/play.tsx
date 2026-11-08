/** The Play tab (UX §1): every way to play, one tap each. */
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { useSession } from '../auth/session';
import { useFlag } from '../features/liveops/config';
import { useRandomDuel } from '../features/duels/useRandomDuel';
import { useT, type MessageKey } from '../i18n';
import { Button } from '../ui/Button';
import { Icon, type IconName } from '../ui/icons';
import { Screen } from '../ui/Screen';
import { Text } from '../ui/Text';
import { colors, radius } from '../ui/theme';

export default function Play() {
  const t = useT();
  const status = useSession((s) => s.status);
  const random = useRandomDuel();
  const partyOn = useFlag('party.enabled');
  if (status === 'signed_out') return <Redirect href="/welcome" />;

  const modes: Array<{
    key: string;
    icon: IconName;
    title: MessageKey;
    note: MessageKey;
    onPress: () => void;
    off?: boolean;
    busy?: boolean;
  }> = [
    {
      key: 'friend',
      icon: 'swords',
      title: 'play.duelFriend',
      note: 'play.duelFriendNote',
      onPress: () => router.push('/challenge'),
    },
    {
      key: 'random',
      icon: 'shuffle',
      title: 'play.duelRandom',
      note: 'play.duelRandomNote',
      onPress: () => void random.start(),
      busy: random.busy,
    },
    {
      key: 'party',
      icon: 'users',
      title: 'play.party',
      note: 'play.partyNote',
      onPress: () => router.push('/party'),
      off: !partyOn,
    },
    {
      key: 'one-phone',
      icon: 'phone',
      title: 'play.onePhone',
      note: 'play.onePhoneNote',
      onPress: () => router.push('/one-phone'),
    },
    {
      key: 'daily',
      icon: 'calendar',
      title: 'play.daily',
      note: 'play.dailyNote',
      onPress: () => router.push('/daily/play'),
    },
    {
      key: 'practice',
      icon: 'book',
      title: 'play.practice',
      note: 'play.practiceNote',
      onPress: () => router.push('/practice'),
    },
  ];
  // The way most people play, highlighted (one card stands out, Von Restorff).
  const MAIN = 'friend';

  return (
    <Screen>
      <Text variant="title" accessibilityRole="header" style={styles.title}>
        {t('play.title')}
      </Text>
      <View style={styles.list}>
        {modes.map((mode) => {
          const main = mode.key === MAIN;
          const fg = main ? colors.white : colors.ink;
          return (
            <View key={mode.key}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: mode.off || mode.busy, busy: mode.busy }}
                disabled={mode.off || mode.busy}
                onPress={mode.onPress}
                style={({ pressed }) => [
                  styles.card,
                  main && styles.cardMain,
                  mode.off && styles.off,
                  pressed && styles.pressed,
                ]}
                testID={`play-${mode.key}`}
              >
                <View style={[styles.icon, main && styles.iconMain]}>
                  <Icon name={mode.icon} size={26} color={colors.primaryInk} />
                </View>
                <View style={styles.text}>
                  <Text variant="label" color={fg}>
                    {t(mode.title)}
                  </Text>
                  {/* While a random duel is being found, the card says so. */}
                  <Text variant="caption" color={main ? colors.white : undefined}>
                    {mode.off ? t('home.paused') : mode.busy ? t('play.finding') : t(mode.note)}
                  </Text>
                </View>
                {mode.busy ? (
                  <ActivityIndicator color={colors.primary} />
                ) : (
                  <Icon name="chevron-right" size={18} color={main ? colors.white : colors.inkSoft} />
                )}
              </Pressable>
              {mode.key === 'random' && random.error ? (
                <Text variant="body" color={colors.wrongInk} style={styles.error}>
                  {random.error}
                </Text>
              ) : null}
            </View>
          );
        })}
      </View>
      {/* Not a way to play: a link below the ways to play (it is in Profile too). */}
      <Button
        label={t('play.seeLeaderboards')}
        variant="link"
        size="medium"
        icon="trophy"
        onPress={() => router.push('/leaderboards')}
        testID="play-leaderboards"
      />
      <Button
        label={t('home.playAgain')}
        variant="link"
        size="medium"
        onPress={() => router.push('/taste')}
        testID="play-again"
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { marginBottom: 16 },
  list: { gap: 10 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 16,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  icon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primaryTint,
  },
  cardMain: { backgroundColor: colors.primary, borderColor: colors.primary },
  iconMain: { backgroundColor: colors.white },
  text: { flex: 1, gap: 2 },
  off: { opacity: 0.6 },
  pressed: { opacity: 0.85 },
  error: { marginTop: 6 },
});
