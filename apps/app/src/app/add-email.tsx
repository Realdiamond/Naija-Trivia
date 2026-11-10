/**
 * "Add your email" (the owner's OK'd mock-up of 10 Nov 2026), from the Home card: the player
 * types an address, gets a 6-digit code there, and the address is saved for reminder emails and
 * becomes another way to sign in. One that already signs in to another account is refused.
 */
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { ErrorCode, routes, type SaveEmailResponse } from '@sheyyousabi/shared-types';
import { api, ApiError, errorMessage } from '../api';
import {
  CaptchaCancelled,
  captchaAvailable,
  captchaToken,
  discardCaptcha,
  prepareCaptcha,
} from '../auth/captcha';
import { useSession } from '../auth/session';
import { useSavedEmail } from '../features/reminders/EmailCard';
import { useT } from '../i18n';
import { Button } from '../ui/Button';
import { Field } from '../ui/Field';
import { Screen } from '../ui/Screen';
import { Text } from '../ui/Text';

const looksLikeEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());

export default function AddEmail() {
  const t = useT();
  const status = useSession((s) => s.status);
  const queryClient = useQueryClient();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState<{ requestId: string; to: string } | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    prepareCaptcha();
    return discardCaptcha;
  }, []);

  if (status === 'signed_out' || status === 'guest') return <Redirect href="/home" />;

  const send = async () => {
    if (!looksLikeEmail(email)) {
      setError(t('signin.emailInvalid'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const to = email.trim();
      const res = await api.sendEmailCode(to, await captchaToken());
      setSent({ requestId: res.request_id, to });
      setCode('');
      prepareCaptcha();
    } catch (e) {
      prepareCaptcha();
      if (e instanceof CaptchaCancelled) return;
      const needsCheck = e instanceof ApiError && e.code === ErrorCode.captchaRequired && !captchaAvailable;
      setError(needsCheck ? t('signin.captchaNative') : errorMessage(e, t('error.network')));
    } finally {
      setBusy(false);
    }
  };

  const save = async (value: string) => {
    if (!sent || value.length !== 6) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<SaveEmailResponse>(routes.meEmailCode(), {
        request_id: sent.requestId,
        code: value,
      });
      useSavedEmail.setState({ saved: res.email });
      await queryClient.invalidateQueries({ queryKey: ['me'] });
      // Back to the Home it came from, where the card now says where reminders go.
      if (router.canGoBack()) router.back();
      else router.replace('/home');
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 409 ? t('addEmail.taken') : errorMessage(e, t('error.network')),
      );
      setBusy(false);
    }
  };

  return (
    <Screen back onBack={sent ? () => setSent(null) : undefined}>
      <View style={styles.form}>
        <Text variant="display" accessibilityRole="header">
          {t('addEmail.title')}
        </Text>
        {sent ? (
          <>
            <Text variant="bodySoft">{t('addEmail.sent', { email: sent.to })}</Text>
            <Field
              label={t('signin.code')}
              value={code}
              onChangeText={(text) => {
                const digits = text.replace(/\D/g, '').slice(0, 6);
                setCode(digits);
                if (digits.length === 6) void save(digits);
              }}
              keyboardType="number-pad"
              textContentType="oneTimeCode"
              autoComplete="one-time-code"
              maxLength={6}
              autoFocus
              error={error}
              testID="add-email-code"
            />
            <Button
              label={t('addEmail.save')}
              loading={busy}
              disabled={code.length !== 6}
              onPress={() => void save(code)}
              testID="add-email-save"
            />
          </>
        ) : (
          <>
            <Field
              label={t('signin.email')}
              value={email}
              onChangeText={setEmail}
              placeholder="you@example.com"
              keyboardType="email-address"
              textContentType="emailAddress"
              autoComplete="email"
              autoCapitalize="none"
              autoCorrect={false}
              error={error}
              testID="add-email"
            />
            <Button
              label={t('signin.sendCode')}
              loading={busy}
              disabled={email.trim() === ''}
              onPress={() => void send()}
              testID="add-email-send"
            />
          </>
        )}
        <Text variant="caption">{t('addEmail.note')}</Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({ form: { gap: 16 } });
