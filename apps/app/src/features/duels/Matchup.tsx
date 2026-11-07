/**
 * Who you're playing (the owner's ask of 7 Nov 2026): both players face to face with their
 * avatar, name, level and state, instead of "vs Finding a player…". While a random duel looks for
 * someone, the other side searches, with a live timer, the ratings being looked at, and when the
 * Sabi Bot steps in. The Sabi Bot gets its own face and a BOT tag, and a card saying what it is.
 */
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Modal, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle, Rect } from 'react-native-svg';
import { useQuery } from '@tanstack/react-query';
import { MATCH_WAIT_MS, matchWindow } from '@sheyyousabi/game-rules';
import { routes, STATE_NAMES, type DuelSummary, type HomeState, type Me } from '@sheyyousabi/shared-types';
import { api } from '../../api';
import { useSession } from '../../auth/session';
import { useT } from '../../i18n';
import { Avatar, InitialAvatar } from '../../ui/Avatar';
import { Button } from '../../ui/Button';
import { Icon } from '../../ui/icons';
import { useReducedMotion } from '../../ui/motion';
import { Text } from '../../ui/Text';
import { colors, fonts, radius } from '../../ui/theme';
import { playerName } from './format';

/** A random duel still looking for its second player. */
export const searching = (duel: DuelSummary) => duel.source === 'random' && !duel.opponent;

function useMe() {
  const signedIn = useSession((s) => s.status === 'guest' || s.status === 'account');
  return useQuery({ queryKey: ['me'], queryFn: () => api.get<Me>(routes.me()), enabled: signedIn });
}

/** The clock, once a second while `on`. */
function useNow(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [on]);
  return now;
}

const stateName = (code: string | null | undefined) =>
  code && code in STATE_NAMES ? STATE_NAMES[code as HomeState] : null;

/** The Sabi Bot's face: drawn, so every phone shows the same. */
export function BotAvatar({ size = 64 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 56 56" accessibilityElementsHidden>
      <Circle cx={28} cy={28} r={28} fill={colors.ink} />
      <Rect x={14} y={18} width={28} height={22} rx={7} fill={colors.primaryTint} />
      <Circle cx={22} cy={28} r={3.4} fill={colors.primary} />
      <Circle cx={34} cy={28} r={3.4} fill={colors.primary} />
      <Rect x={22} y={34} width={12} height={2.6} rx={1.3} fill={colors.primary} />
      <Rect x={26.6} y={10} width={2.8} height={8} fill={colors.primaryTint} />
      <Circle cx={28} cy={9.5} r={3} fill={colors.accent} />
      <Rect x={10} y={25} width={4} height={8} rx={2} fill={colors.primaryTint} />
      <Rect x={42} y={25} width={4} height={8} rx={2} fill={colors.primaryTint} />
    </Svg>
  );
}

/** Rings that pulse out while looking for a player (still when motion is reduced). */
function Searching({ size = 64 }: { size?: number }) {
  const reduce = useReducedMotion();
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduce) return;
    const loop = Animated.loop(
      Animated.timing(pulse, {
        toValue: 1,
        duration: 1600,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, reduce]);
  const ring = (delay: number) => ({
    opacity: reduce ? 0.25 : pulse.interpolate({ inputRange: [0, 1], outputRange: [0.45 - delay, 0] }),
    transform: [
      { scale: reduce ? 1.2 : pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.5 + delay] }) },
    ],
  });
  return (
    <View style={{ width: size, height: size }} accessibilityElementsHidden testID="matchup-searching">
      <Animated.View style={[styles.ring, { borderRadius: size / 2 }, ring(0)]} />
      <Animated.View style={[styles.ring, { borderRadius: size / 2 }, ring(0.15)]} />
      <View style={[styles.core, { borderRadius: size / 2 }]}>
        <Icon name="search" size={size * 0.38} color={colors.primaryInk} />
      </View>
    </View>
  );
}

function Side({
  face,
  name,
  meta,
  tag,
  score,
  testID,
}: {
  face: React.ReactNode;
  name: string;
  meta: string;
  tag?: string;
  score?: number;
  testID?: string;
}) {
  return (
    <View style={styles.side} testID={testID}>
      {face}
      <View style={styles.nameRow}>
        <Text variant="label" align="center" numberOfLines={1} style={styles.shrink}>
          {name}
        </Text>
        {tag ? (
          <View style={styles.tag}>
            <Text variant="caption" color={colors.white} style={styles.tagText}>
              {tag}
            </Text>
          </View>
        ) : null}
      </View>
      <Text variant="caption" align="center" numberOfLines={1}>
        {meta}
      </Text>
      {score !== undefined ? (
        <Text style={styles.score} color={tag ? colors.ink : undefined}>
          {score.toLocaleString('en-NG')}
        </Text>
      ) : null}
    </View>
  );
}

/** You and them, face to face, with the scores once there is someone to score against. */
export function Matchup({ duel }: { duel: DuelSummary }) {
  const t = useT();
  const me = useMe();
  const looking = searching(duel);
  const bot = duel.source === 'bot';
  const opponent = duel.opponent;
  const name = playerName(opponent, t('duel.guestOpponent'), t('duel.someone'));
  const theirState = stateName(opponent?.home_state);
  const myMeta = me.data
    ? t('matchup.levelRating', {
        level: me.data.level,
        rating: Math.round(me.data.rating).toLocaleString('en-NG'),
      })
    : '';
  const scores = !looking;
  return (
    <View style={styles.matchup} testID="scoreline">
      <Side
        face={<Avatar id={me.data?.avatar_id} size={64} />}
        name={t('duel.you')}
        meta={myMeta}
        score={scores ? duel.score.you : undefined}
      />
      <Text style={styles.vs}>VS</Text>
      {looking ? (
        <Side
          face={<Searching />}
          name={t('matchup.searching')}
          meta={t('matchup.nearLevel')}
          testID="matchup-them"
        />
      ) : bot ? (
        <Side
          face={<BotAvatar />}
          name={t('matchup.bot')}
          tag={t('matchup.botTag')}
          meta={t('matchup.botLevel')}
          score={duel.score.opponent}
          testID="matchup-them"
        />
      ) : (
        <Side
          face={
            opponent?.avatar_id ? (
              <Avatar id={opponent.avatar_id} size={64} />
            ) : (
              <InitialAvatar name={name} size={64} />
            )
          }
          name={name}
          meta={[t('matchup.level', { level: opponent?.level ?? 1 }), theirState].filter(Boolean).join(' · ')}
          score={duel.score.opponent}
          testID="matchup-them"
        />
      )}
    </View>
  );
}

/** "Looking for a player 0:12": the ratings looked at now, and when the Sabi Bot steps in. */
export function SearchCard({ duel }: { duel: DuelSummary }) {
  const t = useT();
  const me = useMe();
  const now = useNow(true);
  const waited = Math.max(0, now - Date.parse(duel.created_at));
  const over = waited >= MATCH_WAIT_MS;
  const seconds = Math.min(Math.floor(waited / 1000), 99 * 60);
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  const rating = me.data ? Math.round(me.data.rating) : null;
  const span = matchWindow(waited);
  return (
    <View style={styles.search} testID="search-card" accessibilityLiveRegion="polite">
      <View style={styles.searchRow}>
        <View style={styles.dot} />
        <Text variant="label" style={styles.grow}>
          {over ? t('matchup.bringingBot') : t('matchup.looking')}
        </Text>
        <Text style={styles.timer} color={colors.primaryInk}>
          {clock}
        </Text>
      </View>
      <View style={styles.bar}>
        <View style={[styles.fill, { width: `${Math.min(100, (waited / MATCH_WAIT_MS) * 100)}%` }]} />
      </View>
      <Text variant="caption">
        {rating !== null && !over
          ? t('matchup.range', {
              low: Math.max(0, rating - span).toLocaleString('en-NG'),
              high: (rating + span).toLocaleString('en-NG'),
            })
          : ''}
        {t('matchup.botAfter')}
      </Text>
    </View>
  );
}

/** What the Sabi Bot is, and a way to look for a real player again. */
export function BotCard({ onAgain, busy }: { onAgain: () => void; busy: boolean }) {
  const t = useT();
  return (
    <View style={styles.botCard} testID="bot-note">
      <Text variant="body">{t('matchup.botCard')}</Text>
      <Button
        label={t('matchup.tryAgain')}
        variant="link"
        size="medium"
        loading={busy}
        onPress={onAgain}
        style={styles.left}
        testID="bot-try-again"
      />
    </View>
  );
}

/** "Opponent found!": both of you, for 2 seconds or until Let's go. */
export function OpponentFound({ duel, onClose }: { duel: DuelSummary | null; onClose: () => void }) {
  const t = useT();
  const me = useMe();
  const reduce = useReducedMotion();
  useEffect(() => {
    if (!duel) return;
    const timer = setTimeout(onClose, 2500);
    return () => clearTimeout(timer);
  }, [duel, onClose]);
  if (!duel?.opponent) return null;
  const them = duel.opponent;
  const name = playerName(them, t('duel.guestOpponent'), t('duel.someone'));
  const meState = stateName(me.data?.home_state);
  const theirState = stateName(them.home_state);
  return (
    <Modal visible transparent={false} animationType={reduce ? 'none' : 'fade'} onRequestClose={onClose}>
      <Pressable style={styles.found} onPress={onClose} testID="opponent-found" accessibilityViewIsModal>
        <Text style={styles.foundTitle} color={colors.white} accessibilityRole="header">
          {t('matchup.foundTitle')}
        </Text>
        <Text variant="body" color={colors.primaryTint} align="center">
          {t('matchup.foundBody')}
        </Text>
        <View style={styles.foundRow}>
          <View style={styles.foundSide}>
            <View style={styles.ringWhite}>
              <Avatar id={me.data?.avatar_id} size={96} />
            </View>
            <Text variant="heading" color={colors.white}>
              {t('duel.you')}
            </Text>
            <Text variant="caption" color={colors.primaryTint} align="center">
              {[me.data ? t('matchup.level', { level: me.data.level }) : null, meState]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          </View>
          <Text style={styles.foundVs}>VS</Text>
          <View style={styles.foundSide}>
            <View style={styles.ringWhite}>
              {them.avatar_id ? (
                <Avatar id={them.avatar_id} size={96} />
              ) : (
                <InitialAvatar name={name} size={96} />
              )}
            </View>
            <Text variant="heading" color={colors.white} numberOfLines={1}>
              {name}
            </Text>
            <Text variant="caption" color={colors.primaryTint} align="center">
              {[t('matchup.level', { level: them.level }), theirState].filter(Boolean).join(' · ')}
            </Text>
          </View>
        </View>
        <Button label={t('matchup.letsGo')} variant="light" onPress={onClose} testID="opponent-found-go" />
      </Pressable>
    </Modal>
  );
}

/** A note at the top while a round is on: someone joined, or the Sabi Bot did. Never in the way. */
export function JoinedToast({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <View
      style={styles.toastWrap}
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      testID="joined-toast"
    >
      <View style={styles.toast}>
        <Text variant="label" color={colors.white}>
          {text}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  matchup: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginVertical: 8,
  },
  side: { flex: 1, alignItems: 'center', gap: 2, maxWidth: 150 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6, maxWidth: '100%' },
  shrink: { flexShrink: 1 },
  tag: { paddingHorizontal: 5, borderRadius: 6, backgroundColor: colors.ink },
  tagText: { fontFamily: fonts.heavy, fontSize: 11 },
  score: { fontFamily: fonts.display, fontSize: 34, lineHeight: 40, color: colors.primaryInk },
  vs: { fontFamily: fonts.display, fontSize: 28, lineHeight: 34, color: colors.accent, marginTop: 16 },
  ring: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderWidth: 3,
    borderColor: colors.primary,
  },
  core: {
    position: 'absolute',
    top: 6,
    left: 6,
    right: 6,
    bottom: 6,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: colors.primary,
    backgroundColor: colors.primaryTint,
  },
  search: { gap: 8, padding: 14, borderRadius: radius.card, backgroundColor: colors.primaryTint },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary },
  grow: { flex: 1 },
  timer: { fontFamily: fonts.display, fontSize: 22, lineHeight: 26 },
  bar: { height: 8, borderRadius: 4, backgroundColor: colors.surface, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 4, backgroundColor: colors.primary },
  botCard: { gap: 4, padding: 14, borderRadius: radius.card, backgroundColor: colors.accentTint },
  left: { alignSelf: 'flex-start' },
  found: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    padding: 24,
    backgroundColor: colors.primaryInk,
  },
  foundTitle: { fontFamily: fonts.display, fontSize: 40, lineHeight: 46, textAlign: 'center' },
  foundRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginVertical: 24 },
  foundSide: { width: 140, alignItems: 'center', gap: 6 },
  ringWhite: { borderWidth: 4, borderColor: colors.white, borderRadius: 54 },
  foundVs: { fontFamily: fonts.display, fontSize: 34, lineHeight: 40, color: colors.gold, marginTop: 34 },
  toastWrap: { position: 'absolute', top: 12, left: 12, right: 12, alignItems: 'center', zIndex: 20 },
  toast: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: radius.pill,
    backgroundColor: colors.ink,
  },
});
