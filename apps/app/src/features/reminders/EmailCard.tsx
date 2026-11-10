/**
 * "Get streak reminders by email" on Home (the owner's OK'd mock-up of 10 Nov 2026), for adults
 * with an account and no address saved: on the website, Google players confirm theirs with
 * Google's button; players who signed up with a phone number add one with a code (/add-email).
 * Android Google players don't see it: the app saves theirs by itself (EmailKeeper). "Not now"
 * hides it for 5 days; once an address is saved it says where reminders go, then never shows again.
 */
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { create } from 'zustand';
import { routes, type Me, type SaveEmailResponse } from '@sheyyousabi/shared-types';
import { api } from '../../api';
import { GoogleButton, googleAvailable } from '../../auth/GoogleButton';
import { useSession } from '../../auth/session';
import { PLATFORM } from '../../config';
import { useT } from '../../i18n';
import { storage } from '../../platform/storage';
import { Button } from '../../ui/Button';
import { Text } from '../../ui/Text';
import { colors, fonts, radius } from '../../ui/theme';
import { embedded } from '../vatar/embed';

const HIDE_KEY = 'sheyyousabi.emailCard.hiddenUntil';
const HIDE_MS = 5 * 24 * 3_600_000;

/** The address just saved, for the one "Reminders will go to …" line. */
export const useSavedEmail = create<{ saved: string | null }>(() => ({ saved: null }));

export function EmailCard() {
  const t = useT();
  const status = useSession((s) => s.status);
  const queryClient = useQueryClient();
  const saved = useSavedEmail((s) => s.saved);
  const me = useQuery({
    queryKey: ['me'],
    queryFn: () => api.get<Me>(routes.me()),
    enabled: status === 'account',
  });
  const [hiddenUntil, setHiddenUntil] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    void storage
      .getItem(HIDE_KEY)
      .then((value) => setHiddenUntil(Number(value) || 0))
      .catch(() => setHiddenUntil(0));
  }, []);

  if (saved) {
    return (
      <View style={styles.done} testID="email-card-saved">
        <Text variant="label" color={colors.correctInk}>
          {t('emailCard.saved', { email: saved })}
        </Text>
      </View>
    );
  }
  const player = me.data;
  if (
    status !== 'account' ||
    embedded ||
    !player ||
    player.email ||
    player.age_band !== '18_plus' ||
    hiddenUntil === null ||
    hiddenUntil > Date.now()
  ) {
    return null;
  }
  const withGoogle = player.has_google;
  // The app saves Android Google players' addresses by itself; the button needs Google set up.
  if (withGoogle && (PLATFORM !== 'web' || !googleAvailable)) return null;

  const later = () => {
    const until = Date.now() + HIDE_MS;
    setHiddenUntil(until);
    void storage.setItem(HIDE_KEY, String(until)).catch(() => undefined);
  };
  const savedWith = async (idToken: string) => {
    setFailed(false);
    try {
      const res = await api.post<SaveEmailResponse>(routes.meEmailGoogle(), { id_token: idToken });
      if (!res.email) {
        setFailed(true);
        return;
      }
      useSavedEmail.setState({ saved: res.email });
      await queryClient.invalidateQueries({ queryKey: ['me'] });
    } catch {
      setFailed(true);
    }
  };

  return (
    <View style={styles.card} testID="email-card">
      <Text variant="label" style={styles.title}>
        {t('emailCard.title')}
      </Text>
      <Text variant="bodySoft">{t(withGoogle ? 'emailCard.bodyGoogle' : 'emailCard.bodyAdd')}</Text>
      {withGoogle ? (
        <GoogleButton label={t('emailCard.google')} onToken={savedWith} />
      ) : (
        <Button
          label={t('emailCard.add')}
          size="medium"
          onPress={() => router.push('/add-email')}
          testID="email-card-add"
        />
      )}
      {failed ? (
        <Text variant="caption" color={colors.wrongInk}>
          {t('emailCard.googleOther')}
        </Text>
      ) : null}
      <Button
        label={t('emailCard.later')}
        variant="link"
        size="medium"
        onPress={later}
        testID="email-card-later"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  // Space from the card above it, like the other Home cards.
  card: {
    gap: 10,
    padding: 16,
    marginTop: 16,
    borderRadius: radius.card,
    borderWidth: 2,
    borderColor: colors.primary,
    backgroundColor: colors.primaryTint,
  },
  title: { fontFamily: fonts.display, fontSize: 19 },
  done: {
    marginTop: 16,
    padding: 14,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.correct,
    backgroundColor: colors.correctTint,
  },
});
