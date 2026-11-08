/**
 * The Profile tab (UX §1, PRD F2, build plan step 2.11): who the player is (avatar, name, tier,
 * level and XP), how they play (duels, the Daily streak, party and practice games, right answers
 * by category), changing their avatar or home state, and the way to friends, coins, settings and
 * help. A guest is offered to save their progress.
 */
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { routes, type HomeState, type Me, type MyStats } from '@sheyyousabi/shared-types';
import { api, errorMessage } from '../api';
import { useSession } from '../auth/session';
import { SignInOptions } from '../features/auth/SignInOptions';
import { useIncomingRequests } from '../features/friends/api';
import { StateList } from '../features/profile/StateList';
import { STATE_NAMES } from '../features/profile/states';
import { useT, type MessageKey } from '../i18n';
import { Avatar } from '../ui/Avatar';
import { AvatarPicker } from '../ui/AvatarPicker';
import { Button } from '../ui/Button';
import { useReducedMotion } from '../ui/motion';
import { Icon, type IconName } from '../ui/icons';
import { Screen } from '../ui/Screen';
import { Skeleton } from '../ui/Skeleton';
import { Text } from '../ui/Text';
import { category, colors, fonts, radius } from '../ui/theme';

export default function Profile() {
  const t = useT();
  const { status, user } = useSession();
  const requests = useIncomingRequests().length;
  const signedIn = status === 'guest' || status === 'account';
  const me = useQuery({ queryKey: ['me'], queryFn: () => api.get<Me>(routes.me()), enabled: signedIn });
  const stats = useQuery({
    queryKey: ['me', 'stats'],
    queryFn: () => api.get<MyStats>(routes.meStats()),
    enabled: signedIn,
  });
  const [editing, setEditing] = useState(false);

  if (status === 'signed_out') return <Redirect href="/welcome" />;
  if (!me.data) {
    return (
      <Screen>
        {me.isError ? (
          <View style={styles.center}>
            <Text variant="body" align="center">
              {errorMessage(me.error, t('error.network'))}
            </Text>
            <Button label={t('error.retry')} variant="outline" onPress={() => void me.refetch()} />
          </View>
        ) : (
          <View style={styles.hero}>
            <Skeleton style={styles.avatarSkeleton} label={t('common.loading')} />
            <Skeleton style={styles.lineSkeleton} />
            <Skeleton style={[styles.lineSkeleton, styles.lineShort]} />
          </View>
        )}
      </Screen>
    );
  }
  const profile = me.data;
  const s = stats.data;

  return (
    <Screen>
      <View style={styles.hero}>
        <Avatar id={profile.avatar_id} size={88} />
        <Text variant="title" testID="me-name">
          {profile.username ?? user?.username ?? t('me.guest')}
        </Text>
        <Text variant="label" color={colors.primaryInk} testID="me-tier">
          {profile.tier.badge} {profile.tier.name} · {t('me.rating', { rating: Math.round(profile.rating) })}
        </Text>
        {profile.home_state ? <Text variant="caption">{STATE_NAMES[profile.home_state]}</Text> : null}
        <View style={styles.level}>
          <Text variant="label">{t('me.level', { level: profile.level })}</Text>
          <View style={styles.bar}>
            <View
              style={[
                styles.fill,
                {
                  width: `${Math.min(100, Math.round((profile.xp_into_level / profile.xp_for_next_level) * 100))}%`,
                },
              ]}
            />
          </View>
          <Text variant="caption">
            {t('me.xp', {
              into: profile.xp_into_level.toLocaleString('en-NG'),
              next: profile.xp_for_next_level.toLocaleString('en-NG'),
              level: profile.level + 1,
            })}
          </Text>
        </View>
        <Button
          label={t('me.edit')}
          variant="link"
          size="medium"
          onPress={() => setEditing(true)}
          testID="me-edit"
        />
      </View>

      <Text variant="heading" style={styles.section}>
        {t('me.stats')}
      </Text>
      {s ? (
        <View style={styles.grid} testID="me-stats">
          <Stat
            label="me.duels"
            value={s.duels.played}
            line={t('me.duelsLine', { won: s.duels.won, lost: s.duels.lost, drawn: s.duels.drawn })}
          />
          <Stat
            label="me.daily"
            value={s.daily.streak}
            line={t('me.dailyLine', { best: s.daily.best_streak, played: s.daily.played })}
          />
          <Stat label="me.party" value={s.party.won} line={t('me.partyLine', { played: s.party.played })} />
          <Stat label="me.practice" value={s.practice.games} />
        </View>
      ) : stats.isError ? (
        <View style={styles.failed} testID="me-stats-failed">
          <Text variant="body" color={colors.wrongInk}>
            {t('me.statsFailed')}
          </Text>
          <Button
            label={t('error.retry')}
            variant="outline"
            size="medium"
            onPress={() => void stats.refetch()}
          />
        </View>
      ) : (
        <View style={styles.grid}>
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} style={styles.statSkeleton} label={i === 0 ? t('common.loading') : undefined} />
          ))}
        </View>
      )}

      <Text variant="heading" style={styles.section}>
        {t('me.categories')}
      </Text>
      {s && s.categories.length === 0 ? (
        <>
          <Text variant="bodySoft">{t('me.categoriesEmpty')}</Text>
          {/* Something to do about it, not only words (UX audit L10). */}
          <Button
            label={t('lb.playDaily')}
            variant="outline"
            onPress={() => router.push('/daily/play')}
            testID="me-play-daily"
          />
        </>
      ) : null}
      {s?.categories.map((c) => {
        const share = c.answered > 0 ? c.correct / c.answered : 0;
        return (
          <View key={c.category_id} style={styles.category} testID={`me-category-${c.category_id}`}>
            <View style={styles.categoryHead}>
              <Text variant="label" style={styles.grow}>
                {category(c.category_id).name}
              </Text>
              <Text variant="label">{Math.round(share * 100)}%</Text>
            </View>
            <View style={styles.bar}>
              <View
                style={[
                  styles.fill,
                  { width: `${Math.round(share * 100)}%`, backgroundColor: category(c.category_id).color },
                ]}
              />
            </View>
            <Text variant="caption">{t('me.right', { correct: c.correct, answered: c.answered })}</Text>
          </View>
        );
      })}

      <View style={styles.links}>
        <LinkRow icon="trophy" label="nav.leaderboards" path="/leaderboards" />
        {status === 'account' ? (
          <LinkRow icon="users" label="me.friends" path="/friends" count={requests} />
        ) : null}
        <LinkRow icon="coin" label="me.coins" path="/coins" />
        <LinkRow icon="settings" label="me.settings" path="/settings" />
        <LinkRow icon="help" label="me.help" path="/help" />
      </View>

      {status === 'guest' ? (
        <View style={styles.save}>
          <Text variant="heading">{t('home.saveTitle')}</Text>
          <Text variant="bodySoft">{t('home.saveBody')}</Text>
          <SignInOptions />
        </View>
      ) : null}

      {editing ? <EditProfile me={profile} onClose={() => setEditing(false)} /> : null}
    </Screen>
  );
}

function Stat({ label, value, line }: { label: MessageKey; value: number; line?: string }) {
  const t = useT();
  return (
    <View style={styles.stat}>
      <Text variant="caption">{t(label)}</Text>
      <Text variant="title">{value.toLocaleString('en-NG')}</Text>
      {line ? <Text variant="caption">{line}</Text> : null}
    </View>
  );
}

function LinkRow({
  icon,
  label,
  path,
  count = 0,
}: {
  icon: IconName;
  label: MessageKey;
  path: string;
  count?: number;
}) {
  const t = useT();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push(path)}
      style={({ pressed }) => [styles.link, pressed && styles.pressed]}
      testID={`me-link-${path.slice(1)}`}
    >
      <Icon name={icon} size={20} color={colors.inkSoft} />
      <Text variant="body" style={styles.grow}>
        {t(label)}
      </Text>
      {/* Friend requests waiting (the owner's ask of 8 Nov 2026). */}
      {count > 0 ? (
        <View
          style={styles.count}
          accessibilityLabel={t('nav.requestsWaiting', { count })}
          testID={`me-link-${path.slice(1)}-count`}
        >
          <Text variant="caption" color={colors.white} style={styles.countText}>
            {count}
          </Text>
        </View>
      ) : null}
      <Icon name="chevron-right" size={18} color={colors.inkSoft} />
    </Pressable>
  );
}

/** Changing the avatar or home state; the username is chosen once (support changes it). */
function EditProfile({ me, onClose }: { me: Me; onClose: () => void }) {
  const t = useT();
  const reduceMotion = useReducedMotion();
  const queryClient = useQueryClient();
  const [avatar, setAvatar] = useState<string | null>(me.avatar_id);
  const [homeState, setHomeState] = useState<HomeState | null>(me.home_state);
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const updated = await api.patch<Me>(routes.me(), {
        ...(avatar ? { avatar_id: avatar } : {}),
        home_state: homeState,
      });
      queryClient.setQueryData(['me'], updated);
      onClose();
    } catch (e) {
      setError(errorMessage(e, t('error.network')));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible animationType={reduceMotion ? 'none' : 'slide'} transparent onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={t('practice.cancel')} />
      <View style={styles.sheet} testID="me-edit-sheet">
        <Text variant="label">{t('profile.avatar')}</Text>
        <AvatarPicker value={avatar} onChange={setAvatar} testPrefix="me-avatar" />
        <Text variant="label">{t('profile.state')}</Text>
        <Pressable accessibilityRole="button" onPress={() => setPicking(!picking)} style={styles.select}>
          <Text variant="body" color={homeState ? colors.ink : colors.muted}>
            {homeState ? STATE_NAMES[homeState] : t('profile.stateNone')}
          </Text>
        </Pressable>
        {picking ? (
          <View style={styles.states}>
            <StateList
              value={homeState}
              onPick={(code) => {
                setHomeState(code);
                setPicking(false);
              }}
            />
          </View>
        ) : null}
        {error ? (
          <Text variant="body" color={colors.wrongInk}>
            {error}
          </Text>
        ) : null}
        <Button label={t('me.save')} onPress={() => void save()} loading={saving} testID="me-save" />
        {/* A plain way out, besides tapping outside or Back. */}
        <Button label={t('me.cancel')} variant="link" onPress={onClose} testID="me-cancel" />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  count: {
    minWidth: 24,
    height: 24,
    paddingHorizontal: 7,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
  countText: { fontFamily: fonts.heavy },
  center: { marginTop: 80, gap: 16 },
  hero: { alignItems: 'center', gap: 6 },
  level: { alignSelf: 'stretch', gap: 6, marginTop: 10 },
  bar: { height: 10, borderRadius: 5, backgroundColor: colors.border, overflow: 'hidden' },
  fill: { height: 10, borderRadius: 5, backgroundColor: colors.primary },
  section: { marginTop: 24, marginBottom: 10 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  stat: {
    flexBasis: '47%',
    flexGrow: 1,
    gap: 2,
    padding: 14,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  avatarSkeleton: { width: 88, height: 88, borderRadius: 44 },
  lineSkeleton: { width: 180, height: 22 },
  lineShort: { width: 120 },
  statSkeleton: { flexBasis: '47%', flexGrow: 1, height: 84, borderRadius: radius.card },
  failed: { gap: 10 },
  category: { gap: 4, marginBottom: 12 },
  categoryHead: { flexDirection: 'row', alignItems: 'center' },
  grow: { flex: 1 },
  links: { marginTop: 16 },
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  pressed: { opacity: 0.8 },
  save: {
    borderRadius: radius.card,
    padding: 16,
    gap: 12,
    marginTop: 24,
    backgroundColor: colors.accentTint,
  },
  backdrop: { flex: 1, backgroundColor: 'rgba(14, 26, 20, 0.5)' },
  sheet: {
    // Phone-width, centred, on a computer too.
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    gap: 12,
    padding: 20,
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
    backgroundColor: colors.bg,
    maxHeight: '85%',
  },
  select: {
    padding: 14,
    borderRadius: radius.card,
    borderWidth: 2,
    borderColor: colors.inputBorder,
    backgroundColor: colors.surface,
  },
  states: { maxHeight: 240 },
});
