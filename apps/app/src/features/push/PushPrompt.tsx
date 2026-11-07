/**
 * Asking for notifications when it makes sense (doc 13 §4; the owner's ask of 7 Nov 2026): a
 * sheet after a turn ("we'll tell you when they play"), a Daily, a Practice game, or opening a
 * Party room, never on first open, and only while notifications are off here, at most once
 * every 3 days. Our sheet comes first, so the system's own box only appears for players who want
 * it. When the browser or phone has blocked them, or Chrome hid its box (the bell with a line
 * in the address bar), the sheet says how to allow them instead of asking again and again, and
 * notices by itself once they are allowed.
 */
import { useEffect, useState } from 'react';
import { AppState, Modal, Pressable, StyleSheet, View } from 'react-native';
import { useT } from '../../i18n';
import { enablePush, pushPermission, pushSupported, syncPush } from '../../platform/push';
import { storage } from '../../platform/storage';
import { Button } from '../../ui/Button';
import { Icon } from '../../ui/icons';
import { useReducedMotion } from '../../ui/motion';
import { Text } from '../../ui/Text';
import { colors } from '../../ui/theme';
import { BlockedSteps, QUIET_KEY } from './BlockedSteps';

const SHOWN_KEY = 'push.remindedAt';
const AGAIN_MS = 3 * 24 * 3_600_000;

export type PushReason = 'duel' | 'daily' | 'practice' | 'party';

export function PushPrompt({ reason, name }: { reason: PushReason; name?: string }) {
  const t = useT();
  const reduceMotion = useReducedMotion();
  const [mode, setMode] = useState<'hidden' | 'ask' | 'blocked' | 'done'>('hidden');
  const [busy, setBusy] = useState(false);
  const [stillBlocked, setStillBlocked] = useState(false);

  useEffect(() => {
    if (!pushSupported) return;
    let live = true;
    void (async () => {
      const shown = Number((await storage.getItem(SHOWN_KEY)) ?? 0);
      if (Date.now() - shown < AGAIN_MS) return;
      const permission = await pushPermission();
      if (!live || permission === 'granted' || permission === 'unsupported') return;
      // Asked before and Chrome hid its box: asking again would hide it again.
      const quiet = Boolean(await storage.getItem(QUIET_KEY));
      void storage.setItem(SHOWN_KEY, String(Date.now()));
      setMode(permission === 'denied' || quiet ? 'blocked' : 'ask');
    })();
    return () => {
      live = false;
    };
  }, []);

  // Back from the browser's or phone's settings: allowed now?
  useEffect(() => {
    if (mode !== 'blocked') return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void recheck(false);
    });
    return () => sub.remove();
  });

  const close = () => setMode('hidden');

  const recheck = async (said: boolean) => {
    if ((await pushPermission()) === 'granted') {
      await syncPush();
      void storage.removeItem(QUIET_KEY);
      setMode('done');
    } else if (said) {
      setStillBlocked(true);
    }
  };

  const turnOn = async () => {
    setBusy(true);
    const result = await enablePush().catch(() => 'denied' as const);
    setBusy(false);
    if (result === 'granted') {
      void storage.removeItem(QUIET_KEY);
      setMode('done');
      return;
    }
    // No box appeared (Chrome hid it) or they said no: how to allow them.
    if (result === 'undetermined') void storage.setItem(QUIET_KEY, '1');
    setMode('blocked');
  };

  const title =
    reason === 'duel' ? t('push.duelTitle') : reason === 'daily' ? t('push.dailyTitle') : t('push.anyTitle');
  const body =
    reason === 'duel'
      ? t('push.duelBody', { name: name ?? '' })
      : reason === 'daily'
        ? t('push.dailyBody')
        : t('push.anyBody');

  return (
    <Modal
      visible={mode !== 'hidden'}
      transparent
      animationType={reduceMotion ? 'none' : 'slide'}
      onRequestClose={close}
    >
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel={t('push.notNow')} />
        <View style={styles.sheet} testID="push-prompt" accessibilityViewIsModal>
          <View style={styles.handle} />
          {mode === 'done' ? (
            <>
              <View style={styles.head}>
                <View style={styles.bell}>
                  <Icon name="bell" color={colors.primaryInk} />
                </View>
                <Text variant="title" style={styles.grow} accessibilityRole="header">
                  {t('push.doneTitle')}
                </Text>
              </View>
              <Text variant="bodySoft">{t('push.doneBody')}</Text>
              <Button label={t('push.doneButton')} onPress={close} testID="push-done" />
            </>
          ) : mode === 'blocked' ? (
            <>
              <Text variant="title" accessibilityRole="header">
                {t('push.blockedTitle')}
              </Text>
              <BlockedSteps />
              {stillBlocked ? (
                <Text variant="body" color={colors.wrongInk} accessibilityLiveRegion="polite">
                  {t('push.stillBlocked')}
                </Text>
              ) : null}
              <Button label={t('push.allowedIt')} onPress={() => void recheck(true)} testID="push-allowed" />
              <Button label={t('push.notNow')} variant="link" size="medium" onPress={close} />
            </>
          ) : (
            <>
              <View style={styles.head}>
                <View style={styles.bell}>
                  <Icon name="bell" color={colors.primaryInk} />
                </View>
                <Text variant="title" style={styles.grow} accessibilityRole="header">
                  {title}
                </Text>
              </View>
              <Text variant="bodySoft">{body}</Text>
              <Button
                label={t('push.turnOn')}
                loading={busy}
                onPress={() => void turnOn()}
                testID="push-turn-on"
              />
              <Button label={t('push.notNow')} variant="link" size="medium" onPress={close} />
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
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
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  bell: {
    width: 48,
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primaryTint,
  },
  grow: { flex: 1 },
});
