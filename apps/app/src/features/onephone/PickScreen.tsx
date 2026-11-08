/**
 * One phone (the owner's ask of 8 Nov 2026), step 1: which game. Two word games, and a trivia
 * game made from our own questions. A game left half-way can be carried on. The cards load here
 * in the background, so the games work with no network after the first visit.
 */
import { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { totalTurns, type OnePhoneGame } from '@sheyyousabi/game-rules';
import { useSession } from '../../auth/session';
import { gameName } from './parts';
import { loadOnePhone, refreshCards, useOnePhone } from './store';
import { useT, type MessageKey } from '../../i18n';
import { Button } from '../../ui/Button';
import { Icon } from '../../ui/icons';
import { Screen } from '../../ui/Screen';
import { Text } from '../../ui/Text';
import { colors } from '../../ui/theme';

const GAMES: Array<{ game: OnePhoneGame; emoji: string; tint: string; body: MessageKey }> = [
  { game: 'yarn', emoji: '🗣️', tint: '#FCEBDB', body: 'onephone.yarnBody' },
  { game: 'show', emoji: '🤸', tint: '#E4EEF8', body: 'onephone.showBody' },
  { game: 'quiz', emoji: '❓', tint: colors.primary, body: 'onephone.quizBody' },
];

export function PickScreen() {
  const t = useT();
  const status = useSession((s) => s.status);
  const game = useOnePhone((s) => s.game);
  useEffect(() => {
    void loadOnePhone().then(() => void refreshCards());
  }, []);
  if (status === 'signed_out') return <Redirect href="/welcome" />;
  const unfinished = game && game.state.phase !== 'done' ? game : null;

  return (
    <Screen back backTo="/party">
      <Text variant="display" accessibilityRole="header" style={styles.title}>
        {t('onephone.pickTitle')}
      </Text>
      {unfinished ? (
        <View style={styles.resume} testID="one-phone-resume">
          <View style={styles.grow}>
            <Text variant="heading" color={colors.white}>
              {t('onephone.resume')}
            </Text>
            <Text variant="caption" color={colors.borderStrong}>
              {t('onephone.resumeBody', {
                game: gameName(t, unfinished.state.game),
                turn: Math.min(unfinished.state.turn + 1, totalTurns(unfinished.state)),
                total: totalTurns(unfinished.state),
              })}
            </Text>
          </View>
          <Button
            label={t('onephone.carryOn')}
            variant="accent"
            size="medium"
            onPress={() => router.push('/one-phone?screen=play')}
            testID="one-phone-carry-on"
          />
        </View>
      ) : null}
      {GAMES.map((g) => {
        const quiz = g.game === 'quiz';
        return (
          <Pressable
            key={g.game}
            accessibilityRole="button"
            accessibilityLabel={gameName(t, g.game)}
            onPress={() => router.push(`/one-phone?screen=setup&game=${g.game}`)}
            style={({ pressed }) => [styles.card, quiz && styles.quizCard, pressed && styles.pressed]}
            testID={`one-phone-${g.game}`}
          >
            <View style={[styles.icon, { backgroundColor: g.tint }]}>
              <Text style={styles.emoji}>{g.emoji}</Text>
            </View>
            <View style={styles.grow}>
              <Text variant="heading">{gameName(t, g.game)}</Text>
              <Text variant="bodySoft">{t(g.body)}</Text>
              {quiz ? (
                <View style={styles.badge}>
                  <Text variant="label" color={colors.primaryInk} style={styles.badgeText}>
                    {t('onephone.onlyHere')}
                  </Text>
                </View>
              ) : null}
            </View>
            <Icon name="chevron-right" color={colors.muted} />
          </Pressable>
        );
      })}
      <Text variant="caption" align="center" style={styles.note}>
        {t('onephone.pickNote')}
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { marginBottom: 12 },
  resume: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    borderRadius: 20,
    backgroundColor: colors.night,
    marginBottom: 14,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 16,
    borderRadius: 20,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    marginBottom: 12,
  },
  quizCard: { borderColor: colors.primary, backgroundColor: '#F4FBF7' },
  pressed: { opacity: 0.85 },
  icon: { width: 52, height: 52, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  emoji: { fontSize: 27, lineHeight: 34 },
  grow: { flex: 1, gap: 2 },
  badge: {
    alignSelf: 'flex-start',
    marginTop: 6,
    backgroundColor: colors.primaryTint,
    borderRadius: 7,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  badgeText: { fontSize: 11.5, lineHeight: 16 },
  note: { marginTop: 8 },
});
