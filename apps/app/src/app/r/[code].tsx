/**
 * A party link (sheyyousabi.app/r/{CODE}, mockup 29): whose party it is and who is in, then a seat.
 * Signed in, you join as yourself, shown on a card with your avatar (the owner's ask of 7 Nov
 * 2026), or "Not you?" joins with a nickname; otherwise a nickname is all it takes: no app, no
 * sign-up (TRD FR-PARTY-7). The light party page sends signed-in players here.
 */
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { normaliseRoomCode } from '@sheyyousabi/game-rules';
import { routes, type Me } from '@sheyyousabi/shared-types';
import { api, ApiError, errorMessage } from '../../api';
import { useSession } from '../../auth/session';
import { party, saveSeat, seatFor } from '../../features/party/api';
import { useT } from '../../i18n';
import { Avatar, InitialAvatar } from '../../ui/Avatar';
import { Button } from '../../ui/Button';
import { Field } from '../../ui/Field';
import { Screen } from '../../ui/Screen';
import { Text } from '../../ui/Text';
import { colors } from '../../ui/theme';

export default function PartyLink() {
  const t = useT();
  const params = useLocalSearchParams<{ code: string }>();
  const code = normaliseRoomCode(params.code ?? '') ?? (params.code ?? '').toUpperCase();
  const { status, user } = useSession();
  const signedIn = status === 'guest' || status === 'account';
  const preview = useQuery({
    queryKey: ['party-room', code],
    queryFn: () => party.preview(code),
    retry: false,
    refetchInterval: 5000,
  });
  const me = useQuery({
    queryKey: ['me'],
    queryFn: () => api.get<Me>(routes.me()),
    enabled: status === 'account',
  });
  const [nickname, setNickname] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // "Not you?": someone else on this phone joins with a nickname, not as this account.
  const [asGuest, setAsGuest] = useState(false);

  const needsNickname = asGuest || !signedIn || !user?.username;
  const join = async () => {
    // Already in this room (a reload, or back from another screen): straight back to the seat.
    if (seatFor(code)) return router.replace(`/party/${code}`);
    setBusy(true);
    setError(null);
    try {
      const seat = await party.join(
        code,
        needsNickname ? { nickname: nickname.trim() } : {},
        signedIn && !asGuest,
      );
      saveSeat(seat);
      router.replace(`/party/${seat.code}`);
    } catch (e) {
      setError(errorMessage(e, t('error.network')));
      setBusy(false);
    }
  };

  const room = preview.data;
  const missing = preview.error instanceof ApiError && preview.error.status === 404;

  return (
    <Screen
      background={colors.night}
      footer={
        room ? (
          <Button
            label={needsNickname ? t('party.joinGame') : t('party.joinAs', { name: user!.username! })}
            trailingIcon="arrow-right"
            variant="accent"
            loading={busy || status === 'loading'}
            disabled={needsNickname && nickname.trim().length < 2}
            onPress={() => void join()}
            testID="party-join"
          />
        ) : missing ? (
          <Button
            label={t('party.startOwn')}
            variant="accent"
            onPress={() => router.replace(signedIn ? '/party' : '/welcome')}
          />
        ) : null
      }
    >
      <Text variant="heading" color={colors.white}>
        Shey You Sabi?{' '}
        <Text variant="heading" color={colors.gold}>
          Party
        </Text>
      </Text>
      {preview.isPending ? (
        <ActivityIndicator style={styles.loading} color={colors.gold} size="large" />
      ) : null}
      {room ? (
        <View style={styles.card}>
          <Text variant="overline" color={colors.gold}>
            {t('party.roomLabel', { code: room.code })}
          </Text>
          <Text variant="display" color={colors.white} accessibilityRole="header" testID="party-joining">
            {t('party.joining', { host: room.host })}
          </Text>
          <View style={styles.people}>
            <View style={styles.faces}>
              {room.names.map((name, i) => (
                <View key={`${name}-${i}`} style={[styles.face, i > 0 && styles.overlap]}>
                  <InitialAvatar name={name} size={40} />
                </View>
              ))}
            </View>
            <Text variant="body" color={colors.white}>
              {t('party.inLobby', { count: room.players })}
            </Text>
          </View>
          {room.status !== 'lobby' ? (
            <Text variant="bodySoft" color={colors.borderStrong}>
              {t('party.playingNow')}
            </Text>
          ) : null}
          {!needsNickname ? (
            <View style={styles.me} testID="party-me">
              <Avatar id={me.data?.avatar_id} size={72} />
              <Text variant="heading" color={colors.white}>
                {user!.username}
              </Text>
              <Text variant="caption" color={colors.borderStrong}>
                {t('party.yourAccount', { level: user!.level })}
              </Text>
            </View>
          ) : null}
          {!needsNickname ? (
            <Button
              label={t('party.notYou')}
              variant="link-light"
              size="medium"
              onPress={() => setAsGuest(true)}
              testID="party-not-you"
            />
          ) : null}
          {needsNickname ? (
            <View style={styles.nickname}>
              <Field
                label={t('party.nickname')}
                placeholder={t('party.nicknamePlaceholder')}
                value={nickname}
                onChangeText={setNickname}
                onSubmitEditing={() => void join()}
                maxLength={20}
                autoCapitalize="words"
                testID="party-nickname"
              />
              <Text variant="caption">{t('party.noSignup')}</Text>
            </View>
          ) : null}
        </View>
      ) : null}
      {missing ? (
        <Text variant="heading" color={colors.white} style={styles.card}>
          {t('party.notFound')}
        </Text>
      ) : preview.isError ? (
        <Text variant="heading" color={colors.white} style={styles.card}>
          {errorMessage(preview.error, t('error.network'))}
        </Text>
      ) : null}
      {error ? (
        <Text variant="body" color={colors.gold} accessibilityLiveRegion="polite" testID="party-join-error">
          {error}
        </Text>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  loading: { marginTop: 80 },
  card: { gap: 16, marginTop: 36 },
  people: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  faces: { flexDirection: 'row' },
  face: { borderRadius: 22, borderWidth: 2, borderColor: colors.night },
  overlap: { marginLeft: -12 },
  nickname: { gap: 8, marginTop: 8, padding: 16, borderRadius: 16, backgroundColor: colors.bg },
  me: {
    alignItems: 'center',
    gap: 6,
    marginTop: 8,
    paddingVertical: 20,
    paddingHorizontal: 16,
    borderRadius: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
});
