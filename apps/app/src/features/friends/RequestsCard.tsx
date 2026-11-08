/**
 * Friend requests waiting on Home (the owner's ask of 8 Nov 2026), so a request isn't missed when
 * notifications are off or the banner went by: one request can be accepted right here; with more,
 * See opens Friends. Shows until each is answered.
 */
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { routes } from '@sheyyousabi/shared-types';
import { api } from '../../api';
import { useT } from '../../i18n';
import { Avatar } from '../../ui/Avatar';
import { Button } from '../../ui/Button';
import { Text } from '../../ui/Text';
import { colors, radius } from '../../ui/theme';
import { friendsKey, useIncomingRequests } from './api';

export function RequestsCard() {
  const t = useT();
  const incoming = useIncomingRequests();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const first = incoming[0]?.user;
  if (!first) return null;
  const name = first.username ?? t('duel.someone');
  const one = incoming.length === 1;

  const accept = async () => {
    setBusy(true);
    try {
      await api.post(routes.friendAccept(first.id));
      await queryClient.invalidateQueries({ queryKey: friendsKey });
    } catch {
      router.push('/friends');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.card} testID="home-friend-requests">
      <View style={styles.top}>
        <View style={styles.avatars}>
          {incoming.slice(0, 3).map(({ user }, i) => (
            <View key={user.id} style={[styles.avatar, i > 0 && styles.overlap]}>
              <Avatar id={user.avatar_id} size={40} />
            </View>
          ))}
        </View>
        <Text variant="label" style={styles.grow} numberOfLines={2} testID="home-friend-requests-text">
          {one ? t('home.requestOne', { name }) : t('home.requestMany', { name, count: incoming.length - 1 })}
        </Text>
      </View>
      <View style={styles.buttons}>
        {one ? (
          <View style={styles.grow}>
            <Button
              label={t('friends.accept')}
              size="medium"
              loading={busy}
              onPress={() => void accept()}
              testID="home-friend-accept"
            />
          </View>
        ) : null}
        <View style={styles.grow}>
          <Button
            label={t('home.requestsSee')}
            size="medium"
            variant="outline"
            onPress={() => router.push('/friends')}
            testID="home-friend-see"
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Space from the Daily card above it, like the other Home cards (the owner, 7 Nov 2026: cards
  // that touched looked like one).
  card: {
    gap: 12,
    padding: 14,
    marginTop: 16,
    borderRadius: radius.card,
    backgroundColor: colors.primaryTint,
  },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatars: { flexDirection: 'row' },
  avatar: { borderRadius: 22, borderWidth: 2, borderColor: colors.primaryTint },
  overlap: { marginLeft: -16 },
  grow: { flex: 1 },
  buttons: { flexDirection: 'row', gap: 10 },
});
