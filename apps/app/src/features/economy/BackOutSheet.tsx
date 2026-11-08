/**
 * "What stopped you?" (the owner's ask of 7 Nov 2026): after a player backs out of paying, or the
 * store says the payment failed, one tap says why, with an optional note. It goes to the staff
 * (an alert, and the console's Commerce page). Skipping is fine and sends nothing. From 8 Nov 2026
 * it comes after every way of backing out: the "sign in to buy" question too, which adds "I don't
 * want to sign in".
 */
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { routes, type PaymentBackOutReason, type ShopEventRequest } from '@sheyyousabi/shared-types';
import { api } from '../../api';
import { useT, type MessageKey } from '../../i18n';
import { Button } from '../../ui/Button';
import { Field } from '../../ui/Field';
import { useReducedMotion } from '../../ui/motion';
import { Text } from '../../ui/Text';
import { colors, radius } from '../../ui/theme';

const REASONS: Array<{ id: PaymentBackOutReason; label: MessageKey }> = [
  { id: 'too_expensive', label: 'shop.whyExpensive' },
  { id: 'no_card', label: 'shop.whyNoCard' },
  { id: 'payment_failed', label: 'shop.whyFailed' },
  { id: 'just_looking', label: 'shop.whyLooking' },
  { id: 'other', label: 'shop.whyOther' },
];
const NO_ACCOUNT = { id: 'no_account', label: 'shop.whyNoAccount' } as const;

interface Props {
  /** The pack they were buying; null when closed. */
  sku: string | null;
  /** The store said it failed: that reason comes ticked. */
  failed: boolean;
  /** They closed "Sign in to buy": "I don't want to sign in" comes first. */
  signIn?: boolean;
  onClose: () => void;
}

export function BackOutSheet({ sku, failed, signIn = false, onClose }: Props) {
  const t = useT();
  const reduceMotion = useReducedMotion();
  const [picked, setPicked] = useState<PaymentBackOutReason | null>(null);
  const [note, setNote] = useState('');
  const [sent, setSent] = useState(false);
  const reason = picked ?? (failed ? 'payment_failed' : null);

  const close = () => {
    setPicked(null);
    setNote('');
    setSent(false);
    onClose();
  };

  const send = () => {
    if (!reason || !sku) return;
    const body: ShopEventRequest = {
      kind: 'cancelled',
      sku,
      reason,
      ...(note.trim() ? { note: note.trim() } : {}),
    };
    // Never in the way: if it doesn't arrive, nothing is lost for the player.
    void api.post(routes.shopEvents(), body).catch(() => undefined);
    setSent(true);
  };

  return (
    <Modal
      visible={sku !== null}
      transparent
      animationType={reduceMotion ? 'none' : 'slide'}
      onRequestClose={close}
    >
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel={t('shop.whySkip')} />
        <View style={styles.sheet} testID="backout-sheet">
          <View style={styles.handle} />
          <Text variant="title">{t('shop.whyTitle')}</Text>
          {sent ? (
            <>
              <Text variant="body" color={colors.correctInk} testID="backout-thanks">
                {t('shop.whyThanks')}
              </Text>
              <Button label={t('shop.whyDone')} onPress={close} />
            </>
          ) : (
            <>
              <Text variant="bodySoft">{t('shop.whyBody')}</Text>
              <View style={styles.chips} accessibilityRole="radiogroup">
                {(signIn ? [NO_ACCOUNT, ...REASONS] : REASONS).map((r) => {
                  const on = reason === r.id;
                  return (
                    <Pressable
                      key={r.id}
                      accessibilityRole="radio"
                      aria-checked={on}
                      onPress={() => setPicked(r.id)}
                      style={[styles.chip, on && styles.chipOn]}
                      testID={`why-${r.id}`}
                    >
                      <Text variant="label" color={on ? colors.primaryInk : colors.inkSoft}>
                        {t(r.label)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <Field
                label={t('shop.whyMore')}
                value={note}
                onChangeText={setNote}
                maxLength={300}
                multiline
              />
              <Button label={t('shop.whySend')} onPress={send} disabled={!reason} testID="backout-send" />
              <Button label={t('shop.whySkip')} variant="link" size="medium" onPress={close} />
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
