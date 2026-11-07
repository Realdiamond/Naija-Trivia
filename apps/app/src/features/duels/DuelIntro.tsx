/** A new challenge, before the first answer: play the turn or decline (only allowed before playing). */
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import type { DuelView } from '@sheyyousabi/shared-types';
import { errorMessage } from '../../api';
import { useT } from '../../i18n';
import { Avatar, InitialAvatar } from '../../ui/Avatar';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { Screen } from '../../ui/Screen';
import { Text } from '../../ui/Text';
import { colors } from '../../ui/theme';
import { duelKeys, duels } from './api';
import { RoundChips, Scoreline, useOpponentName } from './parts';

export function DuelIntro({ duel, onPlay }: { duel: DuelView; onPlay: () => void }) {
  const t = useT();
  const name = useOpponentName(duel);
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Declining ends the duel for good, so it asks first.
  const [confirming, setConfirming] = useState(false);

  const decline = async () => {
    setBusy(true);
    setError(null);
    try {
      queryClient.setQueryData(duelKeys.one(duel.id), await duels.decline(duel.id));
      void queryClient.invalidateQueries({ queryKey: duelKeys.all });
    } catch (e) {
      setError(errorMessage(e, t('error.network')));
      setBusy(false);
    }
  };

  return (
    <Screen
      back
      backTo="/home"
      footer={
        <>
          <Button
            label={t('duel.playNext', { round: 1 })}
            trailingIcon="arrow-right"
            onPress={onPlay}
            testID="intro-play"
          />
          <Button
            label={t('duel.decline')}
            variant="link"
            loading={busy}
            onPress={() => setConfirming(true)}
            style={styles.decline}
            testID="intro-decline"
          />
        </>
      }
    >
      <View style={styles.top}>
        {duel.opponent?.avatar_id ? (
          <Avatar id={duel.opponent.avatar_id} size={80} />
        ) : (
          <InitialAvatar name={name} size={80} />
        )}
        <Text variant="display" align="center" accessibilityRole="header">
          {t('invite.title', { name })}
        </Text>
        <Text variant="bodySoft" align="center">
          {t('duel.declinePrompt', { name })}
        </Text>
      </View>
      <Scoreline duel={duel} />
      <RoundChips duel={duel} current={1} />
      {error ? (
        <Text variant="body" color={colors.wrongInk}>
          {error}
        </Text>
      ) : null}
      <Dialog
        visible={confirming}
        title={t('duel.declineTitle')}
        body={t('duel.declineBody', { name })}
        confirmLabel={t('duel.decline')}
        cancelLabel={t('duel.keep')}
        onConfirm={() => {
          setConfirming(false);
          void decline();
        }}
        onCancel={() => setConfirming(false)}
        testID="decline-dialog"
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  // Well away from Play, so a slip doesn't decline.
  decline: { marginTop: 12 },
  top: { alignItems: 'center', gap: 12, marginVertical: 16 },
});
