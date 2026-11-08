/**
 * Waiting on the opponent: for their pick of the next round (made for them after an hour), for
 * someone to take the link, or, once your rounds are done, for them to finish theirs. Both play
 * at the same time (8 Nov 2026). A random duel says it is still finding a player, and a duel with
 * the Sabi Bot says what the bot is.
 */
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import type { DuelView } from '@sheyyousabi/shared-types';
import { errorMessage } from '../../api';
import { useT } from '../../i18n';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { Screen } from '../../ui/Screen';
import { Text } from '../../ui/Text';
import { colors } from '../../ui/theme';
import { duelKeys, duels } from './api';
import { timeLeft } from './format';
import { PushPrompt } from '../push/PushPrompt';
import { LinkShare } from './LinkShare';
import { BotCard, SearchCard } from './Matchup';
import { RoundChips, Scoreline, useOpponentName } from './parts';
import { useRandomDuel } from './useRandomDuel';

export function DuelWaiting({ duel }: { duel: DuelView }) {
  const t = useT();
  const name = useOpponentName(duel);
  const random = useRandomDuel('replace');
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  // Cancelling ends the duel for both, so it asks first.
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const left = timeLeft(duel.turn_deadline, Date.now());
  const time = !left
    ? ''
    : 'hours' in left
      ? t('time.hoursLeft', { hours: left.hours })
      : t('time.minutesLeft', { minutes: left.minutes });
  // The challenger can call it off until the opponent has answered anything.
  const canCancel = duel.you === 'a' && (duel.rounds[0]?.opponent?.answered ?? 0) === 0;
  const finding = !duel.opponent && duel.source === 'random';
  const waitingFor = duel.next?.action === 'wait' ? duel.next : null;
  // Their pick of the round you're on next.
  const pickRound = duel.opponent && waitingFor?.for === 'pick' ? (waitingFor.round ?? null) : null;

  const cancel = async () => {
    setBusy(true);
    setError(null);
    try {
      queryClient.setQueryData(duelKeys.one(duel.id), await duels.cancel(duel.id));
      void queryClient.invalidateQueries({ queryKey: duelKeys.all });
    } catch (e) {
      setError(errorMessage(e, t('error.network')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      back
      backTo="/home"
      footer={<Button label={t('duel.home')} variant="outline" onPress={() => router.replace('/home')} />}
    >
      <Scoreline duel={duel} />
      <RoundChips duel={duel} />
      <Text variant="title" accessibilityRole="header" style={styles.title} testID="waiting-title">
        {finding
          ? t('duel.findingTitle')
          : pickRound
            ? t('duel.waitPickTitle', { name, round: pickRound })
            : !duel.opponent
              ? t('duel.linkWaitTitle')
              : t('duel.waitingTitle')}
      </Text>
      {finding ? (
        <SearchCard duel={duel} />
      ) : pickRound ? (
        <Text variant="bodySoft">{t('duel.waitPickBody')}</Text>
      ) : time && duel.opponent ? (
        <Text variant="bodySoft">{t('duel.waitingBody', { name, time })}</Text>
      ) : null}
      {duel.source === 'bot' ? <BotCard onAgain={() => void random.start()} busy={random.busy} /> : null}
      {duel.invite_url ? <LinkShare url={duel.invite_url} /> : null}
      {canCancel ? (
        <View style={styles.cancel}>
          <Button
            label={t('duel.cancel')}
            variant="link"
            loading={busy}
            onPress={() => setConfirming(true)}
            testID="duel-cancel"
          />
        </View>
      ) : null}
      {error ? (
        <Text variant="body" color={colors.wrongInk}>
          {error}
        </Text>
      ) : null}
      {/* Last: it only shows once the phone has said whether it may ask, so anywhere higher it
          popped in late and pushed the page down (UX audit L28). */}
      {duel.opponent ? <PushPrompt reason="duel" name={name} /> : null}
      <Dialog
        visible={confirming}
        title={t('duel.cancelTitle')}
        body={t('duel.cancelBody')}
        confirmLabel={t('duel.cancel')}
        cancelLabel={t('duel.keep')}
        onConfirm={() => {
          setConfirming(false);
          void cancel();
        }}
        onCancel={() => setConfirming(false)}
        testID="cancel-dialog"
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { marginTop: 8, marginBottom: 4 },
  note: { marginTop: 8 },
  cancel: { marginTop: 8, alignItems: 'center' },
});
