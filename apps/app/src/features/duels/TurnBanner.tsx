/**
 * "Ayomidextre challenged you!" (the owner's ask of 7 Nov 2026): when a duel turns to you while
 * the game is open, a banner drops in at the top of any screen, with or without notifications.
 * The duel list is looked at every 30 seconds, and at once when a push arrives. It waits while
 * a question is on screen (a duel, the Daily, a party, practice), so it never costs points, and
 * shows when the player is back somewhere calm. A friend request's banner (FriendBanner) and this
 * one take turns.
 */
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { DuelSummary } from '@sheyyousabi/shared-types';
import { useSession } from '../../auth/session';
import { useT } from '../../i18n';
import { Avatar } from '../../ui/Avatar';
import { claimTop, QUESTION_SCREENS, releaseTop, useTopBanner } from '../nav/topBanner';
import { IconButton } from '../../ui/IconButton';
import { Text } from '../../ui/Text';
import { colors, radius } from '../../ui/theme';
import { useDuelList } from './api';
import { currentRound, playerName } from './format';

const SHOW_MS = 8000;

/** A new round opening for you is news; a duel stays in "playing" from round to round. */
const keyOf = (d: DuelSummary) => `${d.id}:${d.state}:${d.round ?? ''}`;

export function TurnBanner() {
  const t = useT();
  const signedIn = useSession((s) => s.status === 'guest' || s.status === 'account');
  const list = useDuelList('active', signedIn);
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  // Turns already there when the game opened, or already told: no banner for those.
  const seen = useRef<Set<string> | null>(null);
  const [waiting, setWaiting] = useState<DuelSummary | null>(null);
  const [shown, setShown] = useState<DuelSummary | null>(null);
  const topOwner = useTopBanner((s) => s.owner);

  useEffect(() => {
    if (!signedIn) {
      seen.current = null;
      setWaiting(null);
      setShown(null);
    }
  }, [signedIn]);

  useEffect(() => {
    const duels = list.data?.duels;
    if (!duels) return;
    // The Sabi Bot plays within a minute: its duel screen says so already.
    const mine = duels.filter((d) => d.your_turn && d.source !== 'bot');
    if (seen.current === null) {
      seen.current = new Set(mine.map(keyOf));
      return;
    }
    const fresh = mine.filter((d) => !seen.current!.has(keyOf(d)));
    for (const d of fresh) seen.current.add(keyOf(d));
    if (fresh[0]) setWaiting(fresh[0]);
  }, [list.data]);

  useEffect(() => {
    if (!waiting) return;
    // Already on that duel: nothing to tell.
    if (pathname === `/duel/${waiting.id}`) {
      setWaiting(null);
      return;
    }
    if (QUESTION_SCREENS.some((re) => re.test(pathname))) return;
    // A friend request's banner is up: this one comes after it.
    if (!claimTop('turn')) return;
    setShown(waiting);
    setWaiting(null);
  }, [waiting, pathname, topOwner]);

  useEffect(() => {
    if (!shown) {
      releaseTop('turn');
      return;
    }
    const timer = setTimeout(() => setShown(null), SHOW_MS);
    return () => clearTimeout(timer);
  }, [shown]);

  if (!shown) return null;
  const name = playerName(shown.opponent, t('duel.guestOpponent'), t('duel.someone'));
  // Round 1 of a duel a friend started, not played yet: a new challenge.
  const challenge =
    shown.you === 'b' &&
    shown.source !== 'random' &&
    shown.score.you === 0 &&
    currentRound(shown) === 1 &&
    shown.state !== 'tiebreak';
  const hours = shown.turn_deadline
    ? Math.max(1, Math.round((Date.parse(shown.turn_deadline) - Date.now()) / 3_600_000))
    : null;
  const play = () => {
    setShown(null);
    router.push(`/duel/${shown.id}`);
  };

  return (
    <View
      style={[styles.wrap, { top: insets.top + 10 }]}
      pointerEvents="box-none"
      accessibilityLiveRegion="polite"
      testID="turn-banner"
    >
      <View style={styles.banner}>
        <Avatar id={shown.opponent?.avatar_id} size={44} />
        <View style={styles.text}>
          <Text variant="label" color={colors.white} numberOfLines={2}>
            {challenge ? t('turnBanner.challenge', { name }) : t('turnBanner.turn', { name })}
          </Text>
          {hours !== null ? (
            <Text variant="caption" color={colors.borderStrong}>
              {t('turnBanner.left', { hours })}
            </Text>
          ) : null}
        </View>
        <Pressable accessibilityRole="button" onPress={play} style={styles.play} testID="turn-banner-play">
          <Text variant="label" color={colors.ink}>
            {t('turnBanner.play')}
          </Text>
        </Pressable>
        <IconButton
          icon="cross"
          label={t('turnBanner.close')}
          size={18}
          color={colors.borderStrong}
          onPress={() => setShown(null)}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 12, right: 12, alignItems: 'center', zIndex: 50 },
  banner: {
    width: '100%',
    maxWidth: 480,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingLeft: 12,
    paddingRight: 6,
    borderRadius: radius.card,
    backgroundColor: colors.ink,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  text: { flex: 1, gap: 2 },
  play: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.button,
    backgroundColor: colors.accent,
  },
});
