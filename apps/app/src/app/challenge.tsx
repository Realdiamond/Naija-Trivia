/** Start a duel (mockup 09): a link for anyone, or straight at a friend or recent opponent. */
import { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  routes,
  type CreateDuelRequest,
  type FriendsResponse,
  type ProfileCard,
} from '@sheyyousabi/shared-types';
import { api, errorMessage } from '../api';
import { useSession } from '../auth/session';
import { duelKeys, duels } from '../features/duels/api';
import { useT } from '../i18n';
import { randomId } from '../platform/random';
import { Button } from '../ui/Button';
import { Icon } from '../ui/icons';
import { PlayerRow, SectionTitle } from '../ui/rows';
import { Screen } from '../ui/Screen';
import { Skeleton } from '../ui/Skeleton';
import { Text } from '../ui/Text';
import { colors, radius } from '../ui/theme';
import { embedded } from '../features/vatar/embed';

export default function Challenge() {
  const t = useT();
  const status = useSession((s) => s.status);
  const queryClient = useQueryClient();
  const friends = useQuery({
    queryKey: ['friends'],
    queryFn: () => api.get<FriendsResponse>(routes.friends()),
    enabled: status === 'account',
  });
  const [busy, setBusy] = useState<string | null>(null);
  // The error and the place it belongs: under the link card, or under the friend's row.
  const [error, setError] = useState<{ target: string; message: string } | null>(null);
  // One key per tap target, so a retried request never starts a second duel.
  const keys = useRef(new Map<string, string>());

  if (status === 'signed_out') return <Redirect href="/welcome" />;

  const start = async (target: string, opponent: CreateDuelRequest['opponent']) => {
    setBusy(target);
    setError(null);
    let key = keys.current.get(target);
    if (!key) keys.current.set(target, (key = randomId(16)));
    try {
      const { duel } = await duels.create(opponent, key);
      queryClient.setQueryData(duelKeys.one(duel.id), duel);
      void queryClient.invalidateQueries({ queryKey: duelKeys.all });
      router.replace(`/duel/${duel.id}`);
    } catch (e) {
      setError({ target, message: errorMessage(e, t('error.network')) });
      setBusy(null);
    }
  };

  const errorText = (target: string) =>
    error?.target === target ? (
      <Text variant="body" color={colors.wrongInk} accessibilityLiveRegion="polite" style={styles.error}>
        {error.message}
      </Text>
    ) : null;

  const challengeRow = (card: ProfileCard) => {
    const name = card.username ?? t('duel.guestOpponent');
    const challenge = () => void start(card.id, { user_id: card.id });
    // The whole row starts the duel, not only the button (UX audit L25); the button shows it.
    return (
      <View key={card.id}>
        <PlayerRow
          name={name}
          avatarId={card.avatar_id}
          subtitle={`${card.tier.name} · ${t('home.level', { level: card.level })}`}
          onPress={challenge}
          disabled={busy !== null}
          accessibilityLabel={`${t('challenge.challengeButton')}: ${name}`}
          testID={`challenge-${card.username ?? card.id}`}
          right={
            <View
              pointerEvents="none"
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              <Button
                label={t('challenge.challengeButton')}
                size="medium"
                loading={busy === card.id}
                disabled={busy !== null && busy !== card.id}
                onPress={challenge}
              />
            </View>
          }
        />
        {errorText(card.id)}
      </View>
    );
  };

  const friendList = friends.data?.friends.map((f) => f.user) ?? [];
  const recent = friends.data?.suggested ?? [];

  return (
    <Screen back backTo="/home">
      <Text variant="display" accessibilityRole="header">
        {t('challenge.title')}
      </Text>
      <Text variant="bodySoft">{t('challenge.rules')}</Text>

      {embedded ? null : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('challenge.link')}
          disabled={busy !== null}
          onPress={() => void start('link', { link: true })}
          style={({ pressed }) => [styles.link, pressed && styles.pressed]}
          testID="send-link"
        >
          {/* Shows it is making the link, so a slow connection doesn't look like a dead tap. */}
          <View style={styles.linkIcon}>
            {busy === 'link' ? (
              <ActivityIndicator color={colors.gold} />
            ) : (
              <Icon name="link" color={colors.gold} />
            )}
          </View>
          <View style={styles.linkText}>
            <Text variant="heading">{t('challenge.link')}</Text>
            <Text variant="body">{t('challenge.linkBody')}</Text>
          </View>
        </Pressable>
      )}

      {errorText('link')}

      {status === 'account' ? (
        <>
          <SectionTitle
            title={
              friends.isSuccess
                ? t('challenge.friends', { count: friendList.length })
                : t('challenge.friendsTitle')
            }
          />
          {friends.isPending ? (
            [0, 1].map((i) => (
              <Skeleton
                key={i}
                style={styles.rowSkeleton}
                label={i === 0 ? t('common.loading') : undefined}
              />
            ))
          ) : friends.isError ? (
            <View style={styles.failed} testID="friends-load-failed">
              <Text variant="body" color={colors.wrongInk}>
                {t('challenge.friendsFailed')}
              </Text>
              <Button
                label={t('error.retry')}
                variant="outline"
                size="medium"
                onPress={() => void friends.refetch()}
              />
            </View>
          ) : friendList.length > 0 ? (
            friendList.map(challengeRow)
          ) : (
            <Text variant="bodySoft">{t('challenge.noFriends')}</Text>
          )}
          {recent.length > 0 ? (
            <>
              <SectionTitle title={t('challenge.recent')} />
              {recent.map(challengeRow)}
            </>
          ) : null}
          <Button
            label={t('challenge.addFriends')}
            variant="link"
            onPress={() => router.push('/friends')}
            style={styles.addFriends}
          />
        </>
      ) : (
        <View style={styles.guest}>
          <Text variant="bodySoft">{t('challenge.guestFriends')}</Text>
          {/* Where it says to sign up, a way to (UX audit L30). */}
          <Button
            label={t('home.saveButton')}
            variant="outline"
            size="medium"
            onPress={() => router.push('/sign-in')}
            testID="challenge-sign-up"
          />
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  rowSkeleton: { height: 64, borderRadius: radius.card, marginBottom: 8 },
  failed: { gap: 10 },
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    padding: 16,
    marginTop: 16,
    borderRadius: radius.card + 4,
    backgroundColor: colors.accent,
  },
  pressed: { opacity: 0.9 },
  linkIcon: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  linkText: { flex: 1, gap: 2 },
  error: { marginTop: 12 },
  addFriends: { marginTop: 8 },
  guest: { marginTop: 20, gap: 12 },
});
