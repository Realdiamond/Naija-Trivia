/**
 * Before Paystack's page on the website (the owner's ask of 7 Nov 2026): a guest is asked to sign
 * in first, because bought coins must stay with an account; an account with no email on it is
 * asked for one, because Paystack sends the receipt there.
 */
import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useT } from '../../i18n';
import { Button } from '../../ui/Button';
import { Field } from '../../ui/Field';
import { useReducedMotion } from '../../ui/motion';
import { Text } from '../../ui/Text';
import { colors } from '../../ui/theme';

const looksLikeEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());

export type WebCheckoutAsk = { kind: 'sign-in' } | { kind: 'email'; sku: string } | null;

interface Props {
  ask: WebCheckoutAsk;
  /** Going to Paystack's page: the button waits. */
  busy: boolean;
  error: string | null;
  onSignIn: () => void;
  onEmail: (sku: string, email: string) => void;
  onClose: () => void;
}

export function WebCheckoutSheet({ ask, busy, error, onSignIn, onEmail, onClose }: Props) {
  const t = useT();
  const reduceMotion = useReducedMotion();
  const [email, setEmail] = useState('');
  const [checking, setChecking] = useState(false);
  useEffect(() => {
    if (ask === null) setChecking(false);
  }, [ask]);

  const problem = checking && !looksLikeEmail(email) ? t('signin.emailInvalid') : null;
  const go = () => {
    if (ask?.kind !== 'email') return;
    if (!looksLikeEmail(email)) {
      setChecking(true);
      return;
    }
    onEmail(ask.sku, email.trim());
  };

  return (
    <Modal
      visible={ask !== null}
      transparent
      animationType={reduceMotion ? 'none' : 'slide'}
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel={t('shop.notNow')} />
        <View style={styles.sheet} testID="web-checkout-sheet" accessibilityViewIsModal>
          <View style={styles.handle} />
          {ask?.kind === 'sign-in' ? (
            <>
              <Text variant="title" accessibilityRole="header">
                {t('shop.signInTitle')}
              </Text>
              <Text variant="bodySoft">{t('shop.signInBody')}</Text>
              <Button label={t('shop.signInButton')} onPress={onSignIn} testID="shop-sign-in" />
            </>
          ) : (
            <>
              <Text variant="title" accessibilityRole="header">
                {t('shop.emailTitle')}
              </Text>
              <Text variant="bodySoft">{t('shop.emailBody')}</Text>
              <Field
                label={t('signin.email')}
                value={email}
                onChangeText={setEmail}
                onBlur={() => setChecking(email.trim() !== '')}
                onSubmitEditing={go}
                error={problem ?? error}
                placeholder="you@example.com"
                keyboardType="email-address"
                autoCapitalize="none"
                autoComplete="email"
                inputMode="email"
                maxLength={200}
                testID="shop-email"
              />
              <Button label={t('shop.toPaystack')} loading={busy} onPress={go} testID="shop-email-continue" />
            </>
          )}
          <Button label={t('shop.notNow')} variant="link" size="medium" onPress={onClose} />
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
});
