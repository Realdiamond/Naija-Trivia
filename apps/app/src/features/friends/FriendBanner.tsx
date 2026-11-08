/**
 * "Tunde wants to be your friend" (the owner's ask of 8 Nov 2026): when a request comes in while
 * the game is open, a banner drops in at the top of any calm screen, with or without
 * notifications. Accept answers it there and then, and the banner offers a challenge. Requests
 * already waiting when the game opened don't drop in: Home and the Profile tab show those.
 */
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router, usePathname } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { routes, type ProfileCard } from '@sheyyousabi/shared-types';
import { api } from '../../api';
import { useSession } from '../../auth/session';
import { useT } from '../../i18n';
import { randomId } from '../../platform/random';
import { Avatar } from '../../ui/Avatar';
import { IconButton } from '../../ui/IconButton';
import { Text } from '../../ui/Text';
import { colors, radius } from '../../ui/theme';
import { duelKeys, duels } from '../duels/api';
import { claimTop, QUESTION_SCREENS, releaseTop, useTopBanner } from '../nav/topBanner';
import { friendsKey, useFriends } from './api';

const SHOW_MS = 8000;

interface Shown {
  user: ProfileCard;
  /** Accepted from the banner: it now offers a challenge. */
  friends: boolean;
}

export function FriendBanner() {
  const t = useT();
  const account = useSession((s) => s.status === 'account');
  const list = useFriends();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const topOwner = useTopBanner((s) => s.owner);
  // Requests already there when the game opened, or already told: no banner for those.
  const seen = useRef<Set<string> | null>(null);
  const [waiting, setWaiting] = useState<ProfileCard | null>(null);
  const [shown, setShown] = useState<Shown | null>(null);
  const [busy, setBusy] = useState(false);
  const duelKey = useRef<string | null>(null);

  useEffect(() => {
    if (!account) {
      seen.current = null;
      setWaiting(null);
      setShown(null);
    }
  }, [account]);

  useEffect(() => {
    const incoming = list.data?.incoming;
    if (!incoming) return;
    if (seen.current === null) {
      seen.current = new Set(incoming.map((e) => e.user.id));
      return;
    }
    const fresh = incoming.filter((e) => !seen.current!.has(e.user.id));
    for (const e of fresh) seen.current.add(e.user.id);
    if (fresh[0]) setWaiting(fresh[0].user);
  }, [list.data]);

  useEffect(() => {
    if (!waiting) return;
    // Already on Friends: the request is right there.
    if (pathname === '/friends') {
      setWaiting(null);
      return;
    }
    if (QUESTION_SCREENS.some((re) => re.test(pathname))) return;
    // A duel's banner is up: this one comes after it.
    if (!claimTop('friend')) return;
    setShown({ user: waiting, friends: false });
    setWaiting(null);
  }, [waiting, pathname, topOwner]);

  // Friends opened while the banner is up: the request is right there, so the banner goes.
  useEffect(() => {
    if (pathname === '/friends') setShown((s) => (s && !s.friends ? null : s));
  }, [pathname]);

  useEffect(() => {
    if (!shown) {
      releaseTop('friend');
      return;
    }
    const timer = setTimeout(() => setShown(null), SHOW_MS);
    return () => clearTimeout(timer);
  }, [shown]);

  if (!shown) return null;
  const { user } = shown;
  const name = user.username ?? t('duel.someone');

  const accept = async () => {
    setBusy(true);
    try {
      await api.post(routes.friendAccept(user.id));
      void queryClient.invalidateQueries({ queryKey: friendsKey });
      setShown({ user, friends: true });
    } catch {
      // Friends says what went wrong and lets them try again.
      setShown(null);
      router.push('/friends');
    } finally {
      setBusy(false);
    }
  };

  const challenge = async () => {
    setBusy(true);
    try {
      duelKey.current ??= randomId(16);
      const { duel } = await duels.create({ user_id: user.id }, duelKey.current);
      queryClient.setQueryData(duelKeys.one(duel.id), duel);
      setShown(null);
      router.push(`/duel/${duel.id}`);
    } catch {
      setShown(null);
      router.push('/friends');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View
      style={[styles.wrap, { top: insets.top + 10 }]}
      pointerEvents="box-none"
      accessibilityLiveRegion="polite"
      testID="friend-banner"
    >
      <View style={styles.banner}>
        <Avatar id={user.avatar_id} size={44} />
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            setShown(null);
            router.push('/friends');
          }}
          style={styles.text}
          testID="friend-banner-open"
        >
          <Text variant="label" color={colors.white} numberOfLines={2}>
            {shown.friends ? t('friends.nowFriends', { name }) : t('friendBanner.request', { name })}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={() => void (shown.friends ? challenge() : accept())}
          style={[styles.action, busy && styles.busy]}
          testID={shown.friends ? 'friend-banner-challenge' : 'friend-banner-accept'}
        >
          <Text variant="label" color={colors.ink}>
            {shown.friends ? t('friendBanner.challenge') : t('friendBanner.accept')}
          </Text>
        </Pressable>
        <IconButton
          icon="cross"
          label={t('turnBanner.close')}
          size={18}
          color={colors.borderStrong}
          onPress={() => setShown(null)}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 12, right: 12, alignItems: 'center', zIndex: 50 },
  banner: {
    width: '100%',
    maxWidth: 480,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingLeft: 12,
    paddingRight: 6,
    borderRadius: radius.card,
    backgroundColor: colors.ink,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  text: { flex: 1, gap: 2 },
  action: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.button,
    backgroundColor: colors.accent,
  },
  busy: { opacity: 0.6 },
});
