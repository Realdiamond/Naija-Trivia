/**
 * "Level up!": confetti, the new level on a gold badge and the coins it paid, as soon as the
 * player's level goes up (store.ts says when). Over a results screen, or the next calm screen;
 * never over a question with its clock running. One tap closes it. With less motion asked for,
 * the confetti and the badge's pop are left out.
 */
import { useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { usePathname } from 'expo-router';
import { levelUpCoins } from '@sheyyousabi/game-rules';
import { useSession } from '../../auth/session';
import { useT } from '../../i18n';
import { Button } from '../../ui/Button';
import { Icon } from '../../ui/icons';
import { useReducedMotion } from '../../ui/motion';
import { Text } from '../../ui/Text';
import { colors, fonts, radius } from '../../ui/theme';
import { useGameConfig } from '../liveops/config';
import { duringGame } from './rules';
import { dismissLevelUp, useLevelUp } from './store';

const NATIVE = Platform.OS !== 'web';

export function LevelUpCelebration() {
  const t = useT();
  const shown = useLevelUp((s) => s.shown);
  const moments = useLevelUp((s) => s.moments);
  const userId = useSession((s) => (s.status === 'guest' || s.status === 'account' ? s.user?.id : undefined));
  const pathname = usePathname();
  const config = useGameConfig();
  const reduceMotion = useReducedMotion();
  if (!shown) return null;
  const visible = userId === shown.userId && (moments > 0 || !duringGame(pathname));
  const coins = levelUpCoins(shown.from, shown.to, config);
  return (
    <Modal
      visible={visible}
      transparent
      statusBarTranslucent
      animationType={reduceMotion ? 'none' : 'fade'}
      onRequestClose={dismissLevelUp}
    >
      <View style={styles.center}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={dismissLevelUp}
          accessibilityLabel={t('levelUp.ok')}
        />
        <View
          style={styles.card}
          accessibilityRole="alert"
          accessibilityLiveRegion="assertive"
          testID="level-up"
        >
          <View style={styles.top}>
            <Badge level={shown.to} label={t('levelUp.badge')} pop={!reduceMotion} />
          </View>
          <View style={styles.body}>
            <Text variant="display" align="center" testID="level-up-title">
              {t('levelUp.title')}
            </Text>
            <Text variant="bodySoft" align="center" testID="level-up-body">
              {t('levelUp.body', { level: shown.to })}
            </Text>
            {coins > 0 ? (
              <View style={styles.coins} testID="level-up-coins">
                <Icon name="coin" size={20} color={colors.accentInk} strokeWidth={2.4} />
                <Text variant="label" color={colors.accentInk}>
                  {t('levelUp.coins', { coins })}
                </Text>
              </View>
            ) : null}
            <Button
              label={t('levelUp.ok')}
              onPress={dismissLevelUp}
              style={styles.button}
              testID="level-up-ok"
            />
          </View>
        </View>
        {reduceMotion ? null : <Confetti />}
      </View>
    </Modal>
  );
}

function Badge({ level, label, pop }: { level: number; label: string; pop: boolean }) {
  const scale = useRef(new Animated.Value(pop ? 0.4 : 1)).current;
  useEffect(() => {
    if (!pop) return;
    const spring = Animated.spring(scale, { toValue: 1, friction: 4, tension: 90, useNativeDriver: NATIVE });
    spring.start();
    return () => spring.stop();
  }, [pop, scale]);
  return (
    <Animated.View style={[styles.badge, { transform: [{ scale }] }]} testID="level-up-badge">
      <Text variant="overline" color={colors.primaryInk}>
        {label}
      </Text>
      <Text style={styles.badgeLevel} testID="level-up-level">
        {level}
      </Text>
    </Animated.View>
  );
}

const CONFETTI_COLORS = [colors.accent, colors.gold, colors.primary, colors.white, colors.correct];
/** Spread by a fixed pattern rather than at random, so every celebration looks as good. */
const PIECES = Array.from({ length: 28 }, (_, i) => ({
  left: (i * 37 + 5) % 100,
  delay: (i * 53) % 600,
  duration: 2400 + ((i * 71) % 1100),
  size: 7 + ((i * 13) % 6),
  round: i % 3 === 0,
  drift: ((i * 29) % 70) - 35,
  spin: i % 2 ? 1 : -1,
  color: CONFETTI_COLORS[i % CONFETTI_COLORS.length]!,
}));

/** One shower of confetti from the top of the screen, over the card, that taps go through. */
function Confetti() {
  const { height } = useWindowDimensions();
  const progress = useRef(PIECES.map(() => new Animated.Value(0))).current;
  useEffect(() => {
    const shower = Animated.parallel(
      progress.map((value, i) =>
        Animated.timing(value, {
          toValue: 1,
          duration: PIECES[i]!.duration,
          delay: PIECES[i]!.delay,
          easing: Easing.linear,
          useNativeDriver: NATIVE,
        }),
      ),
    );
    shower.start();
    return () => shower.stop();
  }, [progress]);
  return (
    <View
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {PIECES.map((piece, i) => {
        const p = progress[i]!;
        return (
          <Animated.View
            key={i}
            style={{
              position: 'absolute',
              top: -24,
              left: `${piece.left}%`,
              width: piece.size,
              height: piece.round ? piece.size : piece.size * 1.7,
              borderRadius: piece.round ? piece.size / 2 : 2,
              backgroundColor: piece.color,
              opacity: p.interpolate({ inputRange: [0, 0.8, 1], outputRange: [1, 1, 0] }),
              transform: [
                { translateY: p.interpolate({ inputRange: [0, 1], outputRange: [0, height + 48] }) },
                { translateX: p.interpolate({ inputRange: [0, 1], outputRange: [0, piece.drift] }) },
                {
                  rotate: p.interpolate({
                    inputRange: [0, 1],
                    outputRange: ['0deg', `${piece.spin * 540}deg`],
                  }),
                },
              ],
            }}
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
    backgroundColor: 'rgba(14, 26, 20, 0.6)',
  },
  card: {
    width: '100%',
    maxWidth: 360,
    borderRadius: radius.card,
    overflow: 'hidden',
    backgroundColor: colors.bg,
  },
  top: { alignItems: 'center', paddingVertical: 24, backgroundColor: colors.primary },
  badge: {
    width: 120,
    height: 120,
    borderRadius: 60,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.gold,
    borderWidth: 6,
    borderColor: colors.white,
  },
  badgeLevel: { fontFamily: fonts.display, fontSize: 52, lineHeight: 56, color: colors.primaryInk },
  body: { alignItems: 'center', gap: 12, padding: 20, paddingTop: 16 },
  coins: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: colors.accentTint,
  },
  button: { alignSelf: 'stretch', marginTop: 4 },
});
