/**
 * The lifeline row under a duel question (mockup 11, GDD §5.2): 50/50, Ask Naija, Skip and +10s,
 * one of each per duel, paid for with coins. The server decides what each shows and takes the
 * coins; the row only asks.
 */
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { lifelineCost, LIFELINES } from '@sheyyousabi/game-rules';
import type { Lifeline, Wallet } from '@sheyyousabi/shared-types';
import { errorMessage } from '../../api';
import { useT, type MessageKey } from '../../i18n';
import { Text } from '../../ui/Text';
import { colors, radius } from '../../ui/theme';
import { useWallet, walletKeys } from '../economy/api';
import { useGameConfig } from '../liveops/config';
import type { QuestionFlow } from '../play/useQuestionFlow';
import { duels } from './api';

interface Props {
  duelId: string;
  round: number;
  flow: QuestionFlow;
}

export function LifelineRow({ duelId, round, flow }: Props) {
  const t = useT();
  // Prices staff tuned (step 2.7g); the server charges the same.
  const config = useGameConfig();
  const queryClient = useQueryClient();
  const wallet = useWallet(true);
  const [busy, setBusy] = useState<Lifeline | null>(null);
  const [error, setError] = useState<string | null>(null);
  const question = flow.question;
  if (!question?.lifelines) return null;
  const { used } = question.lifelines;
  const coins = wallet.data?.coins ?? 0;

  const use = async (type: Lifeline) => {
    setBusy(type);
    setError(null);
    try {
      const res = await duels.lifeline(duelId, { type, round, seq: question.seq });
      queryClient.setQueryData<Wallet>(walletKeys.balance, (w) => ({ gems: w?.gems ?? 0, coins: res.coins }));
      void queryClient.invalidateQueries({ queryKey: walletKeys.history });
      flow.replace(res.question);
    } catch (e) {
      setError(errorMessage(e, t('error.network')));
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        {LIFELINES.map((type) => {
          const cost = lifelineCost(type, config);
          const spent = used.includes(type);
          // 50/50 needs four options to take two away.
          const fits = type !== 'fifty' || question.options.length === 4;
          const short = !spent && cost > coins;
          // Faded only for a reason that lasts; while one lifeline works the others just wait, and
          // the tapped one spins (UX audit L20).
          const off = spent || !fits || short || flow.phase !== 'asking';
          const working = busy === type;
          const caption = spent
            ? t('lifeline.used')
            : short
              ? t('lifeline.need', { coins: cost })
              : t('lifeline.cost', { coins: cost });
          return (
            <Pressable
              key={type}
              accessibilityRole="button"
              accessibilityState={{ disabled: off || busy !== null, busy: working }}
              accessibilityLabel={`${t(`lifeline.${type}` as MessageKey)}, ${caption}`}
              disabled={off || busy !== null}
              onPress={() => void use(type)}
              style={({ pressed }) => [styles.button, off && styles.off, pressed && styles.pressed]}
              testID={`lifeline-${type}`}
            >
              <Text variant="label" align="center">
                {t(`lifeline.${type}` as MessageKey)}
              </Text>
              {working ? (
                <ActivityIndicator size="small" color={colors.primary} style={styles.spinner} />
              ) : (
                <Text variant="caption" align="center">
                  {caption}
                </Text>
              )}
            </Pressable>
          );
        })}
      </View>
      {error ? (
        <Text variant="caption" color={colors.wrongInk} align="center" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : wallet.data ? (
        <Text variant="caption" align="center" testID="lifeline-coins">
          {t('lifeline.coins', { coins: coins.toLocaleString('en-NG') })}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  row: { flexDirection: 'row', gap: 8 },
  button: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 4,
    gap: 2,
    borderRadius: radius.card,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  off: { opacity: 0.45 },
  // The caption's height, so the button doesn't shrink while it spins.
  spinner: { height: 20 },
  pressed: { opacity: 0.8 },
});
