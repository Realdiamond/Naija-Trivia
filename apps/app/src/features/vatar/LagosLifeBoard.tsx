/**
 * The Lagos Life leaderboard for the game (the owner's OK'd mock-up of 8 Nov 2026), on Home and
 * after the Daily inside Lagos Life: the top players by XP and where you are. Lagos Life keeps
 * the board (top 50); only Lagos Life names show.
 */
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useT } from '../../i18n';
import { Text } from '../../ui/Text';
import { colors, fonts, radius } from '../../ui/theme';
import { embedded, leaderboard } from './embed';

const fmt = (n: number) => n.toLocaleString('en-NG');

export function LagosLifeBoard({ compact = false }: { compact?: boolean }) {
  const t = useT();
  const [all, setAll] = useState(false);
  const board = useQuery({
    queryKey: ['lagos-life', 'leaderboard'],
    queryFn: leaderboard,
    enabled: embedded,
    staleTime: 60_000,
  });
  if (!embedded || !board.data) return null;
  const { top, me } = board.data;
  const shown = all ? top : top.slice(0, compact ? 0 : 2);
  return (
    <View style={styles.card} testID="lagos-life-board">
      <View style={styles.head}>
        <Text variant="label" style={styles.title}>
          {t('lagosLife.board')}
        </Text>
        {top.length > shown.length || all ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => setAll((v) => !v)}
            testID="lagos-life-board-all"
          >
            <Text variant="caption" color={colors.primaryInk} style={styles.more}>
              {all ? t('lagosLife.boardLess') : t('lagosLife.boardAll', { count: top.length })}
            </Text>
          </Pressable>
        ) : null}
      </View>
      {shown.map((row) => (
        <View key={`${row.rank}-${row.name}`} style={styles.row}>
          <Text variant="label" color={colors.muted} style={styles.rank}>
            {row.rank}
          </Text>
          <Text variant="body" numberOfLines={1} style={styles.name}>
            {row.name}
          </Text>
          <Text variant="label">{t('lagosLife.xp', { xp: fmt(row.score) })}</Text>
        </View>
      ))}
      {me ? (
        <View style={[styles.row, styles.me]} testID="lagos-life-board-me">
          <Text variant="label" color={colors.muted} style={styles.rank}>
            {me.label}
          </Text>
          <Text variant="body" numberOfLines={1} style={styles.name}>
            {t('lagosLife.you')}
          </Text>
          <Text variant="label">{t('lagosLife.xp', { xp: fmt(me.score) })}</Text>
        </View>
      ) : (
        <Text variant="caption">{t('lagosLife.boardJoin')}</Text>
      )}
      {compact ? <Text variant="caption">{t('lagosLife.boardHint')}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 8,
    padding: 14,
    marginTop: 16,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { fontSize: 17 },
  more: { fontFamily: fonts.heavy },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rank: { minWidth: 34 },
  name: { flex: 1 },
  me: { backgroundColor: colors.primaryTint, borderRadius: 12, paddingVertical: 8, paddingHorizontal: 8 },
});
