/**
 * "Report" and "Block" for another player (doc 10 §1), on their profile and a duel's result.
 * A report is a reason in one tap and an optional note; moderators see it in the console, and
 * the player is never told who. Blocking (accounts only) stops duel challenges and friend
 * requests both ways and hides your profile from them; it is undone from Friends. Neither shows
 * for yourself or the Sabi Bot.
 */
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import {
  routes,
  SABI_BOT_ID,
  type PlayerReportPlace,
  type PlayerReportReason,
  type PlayerReportRequest,
} from '@sheyyousabi/shared-types';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/session';
import { useT, type MessageKey } from '../../i18n';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { Field } from '../../ui/Field';
import { useReducedMotion } from '../../ui/motion';
import { Text } from '../../ui/Text';
import { colors, radius } from '../../ui/theme';

const REASONS: Array<{ id: PlayerReportReason; label: MessageKey }> = [
  { id: 'username', label: 'player.reasonUsername' },
  { id: 'cheating', label: 'player.reasonCheating' },
  { id: 'harassment', label: 'player.reasonHarassment' },
  { id: 'other', label: 'player.reasonOther' },
];

interface Props {
  player: { id: string; username: string | null };
  /** The name to show: their username, or how the screen already calls a guest. */
  name: string;
  place: PlayerReportPlace;
  /** The duel's id, for a report from a duel. */
  refId?: string;
  onBlocked?: () => void;
}

export function PlayerSafety({ player, name, place, refId, onBlocked }: Props) {
  const t = useT();
  const queryClient = useQueryClient();
  const { status, user } = useSession();
  const [reporting, setReporting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const signedIn = status === 'guest' || status === 'account';
  if (!signedIn || player.id === user?.id || player.id === SABI_BOT_ID) return null;
  const canBlock = status === 'account';

  const block = async () => {
    setConfirming(false);
    setError(null);
    try {
      await api.post(routes.blocks(), { user_id: player.id });
      setBlocked(true);
      await queryClient.invalidateQueries({ queryKey: ['friends'] });
      onBlocked?.();
    } catch (e) {
      setError(errorMessage(e, t('error.network')));
    }
  };

  return (
    <View style={styles.wrap}>
      {blocked ? (
        <Text variant="body" align="center" color={colors.correctInk} testID="player-blocked">
          {t('player.blocked', { name })}
        </Text>
      ) : (
        <View style={styles.links}>
          <Button
            label={t('player.report')}
            variant="link"
            size="medium"
            onPress={() => setReporting(true)}
            testID="player-report"
          />
          {canBlock ? (
            <Button
              label={t('player.block')}
              variant="link"
              size="medium"
              onPress={() => setConfirming(true)}
              testID="player-block"
            />
          ) : null}
        </View>
      )}
      {error ? (
        <Text variant="body" align="center" color={colors.wrongInk} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      <ReportPlayerSheet
        visible={reporting}
        player={player}
        name={name}
        place={place}
        refId={refId}
        onBlock={canBlock && !blocked ? () => setConfirming(true) : undefined}
        onClose={() => setReporting(false)}
      />
      <Dialog
        visible={confirming}
        title={t('player.blockTitle', { name })}
        body={t('player.blockBody')}
        confirmLabel={t('player.blockConfirm')}
        cancelLabel={t('player.blockCancel')}
        onConfirm={() => void block()}
        onCancel={() => setConfirming(false)}
        testID="block-dialog"
      />
    </View>
  );
}

interface SheetProps {
  visible: boolean;
  player: { id: string };
  name: string;
  place: PlayerReportPlace;
  refId?: string;
  /** Offered once the report is sent, to an account that hasn't blocked them. */
  onBlock?: () => void;
  onClose: () => void;
}

function ReportPlayerSheet({ visible, player, name, place, refId, onBlock, onClose }: SheetProps) {
  const t = useT();
  const reduceMotion = useReducedMotion();
  const [reason, setReason] = useState<PlayerReportReason | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    setReason(null);
    setNote('');
    setSent(false);
    setError(null);
    onClose();
  };

  const send = async () => {
    if (!reason) return;
    setBusy(true);
    setError(null);
    try {
      const body: PlayerReportRequest = {
        reason,
        place,
        ...(note.trim() ? { note: note.trim() } : {}),
        ...(refId ? { ref: refId } : {}),
      };
      await api.post(routes.playerReports(player.id), body);
      setSent(true);
    } catch (e) {
      setError(errorMessage(e, t('error.network')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType={reduceMotion ? 'none' : 'slide'}
      onRequestClose={close}
    >
      <View style={styles.backdrop}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={close}
          accessibilityLabel={t('player.reportCancel')}
        />
        <View style={styles.sheet} testID="player-report-sheet">
          <View style={styles.handle} />
          <Text variant="title">{t('player.reportTitle', { name })}</Text>
          {sent ? (
            <>
              <Text variant="body" color={colors.correctInk} testID="player-report-thanks">
                {t('player.reportThanks', { name })}
              </Text>
              {onBlock ? (
                <Button
                  label={t('player.blockToo', { name })}
                  variant="outline"
                  onPress={() => {
                    close();
                    onBlock();
                  }}
                  testID="player-block-too"
                />
              ) : null}
              <Button label={t('player.reportDone')} onPress={close} testID="player-report-done" />
            </>
          ) : (
            <>
              <Text variant="label">{t('player.reportWhy')}</Text>
              <View style={styles.chips} accessibilityRole="radiogroup">
                {REASONS.map((r) => {
                  const on = reason === r.id;
                  return (
                    <Pressable
                      key={r.id}
                      accessibilityRole="radio"
                      aria-checked={on}
                      onPress={() => setReason(r.id)}
                      style={[styles.chip, on && styles.chipOn]}
                      testID={`player-reason-${r.id}`}
                    >
                      <Text variant="label" color={on ? colors.primaryInk : colors.inkSoft}>
                        {t(r.label)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <Field
                label={t('player.reportMore')}
                value={note}
                onChangeText={setNote}
                placeholder={t('player.reportPlaceholder')}
                maxLength={300}
                multiline
              />
              {error ? (
                <Text variant="body" color={colors.wrongInk} accessibilityLiveRegion="polite">
                  {error}
                </Text>
              ) : null}
              <Button
                label={t('player.reportSend')}
                onPress={() => void send()}
                disabled={!reason}
                loading={busy}
                testID="player-report-send"
              />
              <Button label={t('player.reportCancel')} variant="link" size="medium" onPress={close} />
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8, marginTop: 8 },
  links: { flexDirection: 'row', justifyContent: 'center', gap: 24 },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(14, 26, 20, 0.5)' },
  sheet: {
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    gap: 14,
    padding: 20,
    paddingBottom: 28,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    backgroundColor: colors.bg,
  },
  handle: {
    alignSelf: 'center',
    width: 44,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.borderStrong,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  chip: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: radius.pill,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipOn: { borderColor: colors.primary, backgroundColor: colors.primaryTint },
});
