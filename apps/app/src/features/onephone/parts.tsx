/** Pieces the One phone screens share: game names, team colours, the timer ring, the scores. */
import { StyleSheet, View } from 'react-native';
import type { OnePhoneGame, OnePhoneTeam } from '@sheyyousabi/game-rules';
import type { useT } from '../../i18n';
import { Text } from '../../ui/Text';
import { colors } from '../../ui/theme';

type T = ReturnType<typeof useT>;

export function gameName(t: T, game: OnePhoneGame): string {
  return game === 'yarn' ? t('onephone.yarn') : game === 'show' ? t('onephone.show') : t('onephone.quiz');
}

/** Team 1 green, 2 white, 3 orange, 4 blue: the flag first. */
export const TEAM_COLORS = [colors.primary, colors.white, colors.accent, '#2980B9'] as const;

export function TeamDot({ index, size = 14 }: { index: number; size?: number }) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: TEAM_COLORS[index % TEAM_COLORS.length],
        borderWidth: index % TEAM_COLORS.length === 1 ? 2 : 0,
        borderColor: colors.inputBorder,
      }}
    />
  );
}

/** Seconds left in a ring that empties: orange, red in the last five seconds. */
export function TimerRing({ left, total, size = 64 }: { left: number; total: number; size?: number }) {
  const urgent = left <= 5;
  const share = total > 0 ? Math.max(0, Math.min(1, left / total)) : 0;
  return (
    <View
      style={[
        styles.ring,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          borderColor: urgent ? colors.wrong : colors.gold,
          opacity: 0.35 + share * 0.65,
        },
      ]}
      accessibilityRole="timer"
      accessibilityLabel={`${left}`}
      testID="one-phone-timer"
    >
      <Text variant="heading" color={urgent ? colors.wrong : colors.white}>
        {left}
      </Text>
    </View>
  );
}

/** Every team's score, the one on turn lit up. */
export function Scoreboard({
  teams,
  scores,
  current,
  dark = true,
}: {
  teams: OnePhoneTeam[];
  scores: number[];
  current: number | null;
  dark?: boolean;
}) {
  return (
    <View style={[styles.board, dark ? styles.boardDark : styles.boardLight]} testID="one-phone-scores">
      {teams.map((team, i) => {
        const on = i === current;
        return (
          <View key={i} style={[styles.boardRow, on && (dark ? styles.onDark : styles.onLight)]}>
            <TeamDot index={i} />
            <Text
              variant="label"
              numberOfLines={1}
              style={styles.grow}
              color={dark ? (on ? colors.white : colors.borderStrong) : colors.ink}
            >
              {team.name}
            </Text>
            <Text variant="heading" color={dark ? colors.white : colors.ink}>
              {scores[i] ?? 0}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  ring: { borderWidth: 6, alignItems: 'center', justifyContent: 'center' },
  board: { borderRadius: 20, borderWidth: 2, padding: 10, gap: 4 },
  boardDark: { backgroundColor: '#14231B', borderColor: '#2B3A31' },
  boardLight: { backgroundColor: colors.surface, borderColor: colors.border },
  boardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 10,
  },
  onDark: { backgroundColor: 'rgba(0, 135, 81, 0.28)' },
  onLight: { backgroundColor: colors.primaryTint },
  grow: { flex: 1 },
});
