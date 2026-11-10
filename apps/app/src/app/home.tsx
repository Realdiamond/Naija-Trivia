/**
 * Home (mockup 08): your coins, the Daily, your turns, then a new challenge, the duels waiting on
 * the other player and recent results. The tab bar arrives with its features (M2).
 */
import { useCallback, useEffect } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Redirect, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { routes, type DuelSummary, type Me } from '@sheyyousabi/shared-types';
import { api } from '../api';
import { updateUser, useSession } from '../auth/session';
import { useDailyToday } from '../features/daily/api';
import { DailyBanner } from '../features/daily/DailyBanner';
import { RequestsCard } from '../features/friends/RequestsCard';
import { EmailCard } from '../features/reminders/EmailCard';
import { InstallCard } from '../features/install/InstallCard';
import { PlayCard } from '../features/install/PlayCard';
import { HomeBanners } from '../features/liveops/HomeBanners';
import { useDuelList } from '../features/duels/api';
import { useWallet } from '../features/economy/api';
import { currentRound, isUrgent, timeLeft } from '../features/duels/format';
import { useOpponentName } from '../features/duels/parts';
import { useRandomDuel } from '../features/duels/useRandomDuel';
import { useFlag } from '../features/liveops/config';
import { sendQueued } from '../features/practice/store';
import { StatusBanner } from '../features/liveops/StatusBanner';
import { actionsLayout, type TilesLayout } from '../features/home/tiles';
import { WarningCard } from '../features/moderation/notices';
import { useT } from '../i18n';
import { staffToolsHere } from '../platform/staffLock';
import { Avatar } from '../ui/Avatar';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { Icon, type IconName } from '../ui/icons';
import { PlayerRow, SectionTitle } from '../ui/rows';
import { Screen } from '../ui/Screen';
import { Skeleton } from '../ui/Skeleton';
import { Text } from '../ui/Text';
import { colors, radius } from '../ui/theme';
import { embedded, useLagosLife } from '../features/vatar/embed';
import { LagosLifeBoard } from '../features/vatar/LagosLifeBoard';

export default function Home() {
  const lagosLifeAvatar = useLagosLife((s) => (embedded ? s.player?.avatar : null));
  const t = useT();
  // The tiles need room for their longest word, "Challenge": about 75 px at the label size as
  // Android draws it (wider than a browser does), more with bigger text. Four across when that
  // fits; otherwise two by two, the words beside the icon, or under it on the smallest phones.
  // So Android never breaks a word in the middle ("Challeng-e").
  const { width, fontScale } = useWindowDimensions();
  const tiles = actionsLayout(width, fontScale);
  const { status, user } = useSession();
  const signedIn = status === 'guest' || status === 'account';
  const me = useQuery({ queryKey: ['me'], queryFn: () => api.get<Me>(routes.me()), enabled: signedIn });
  const active = useDuelList('active', signedIn);
  const done = useDuelList('done', signedIn);
  const daily = useDailyToday(signedIn);
  const wallet = useWallet(signedIn);
  const random = useRandomDuel();
  // Just finished profile setup: a one-line "You're in" (UX audit L6).
  const welcome = useLocalSearchParams<{ welcome?: string }>().welcome === '1';
  const partyOn = useFlag('party.enabled');

  // Coming back from a duel or the Daily: show the new state at once.
  const { refetch: refetchActive } = active;
  const { refetch: refetchDone } = done;
  const { refetch: refetchDaily } = daily;
  const { refetch: refetchWallet } = wallet;
  const { refetch: refetchMe } = me;
  useFocusEffect(
    useCallback(() => {
      if (!signedIn) return;
      void refetchActive();
      void refetchDone();
      void refetchDaily();
      void refetchWallet();
      // Practice games played offline go now; the XP they pay can move the level.
      void sendQueued().then((paid) => (paid.size > 0 ? refetchMe() : undefined));
    }, [signedIn, refetchActive, refetchDone, refetchDaily, refetchWallet, refetchMe]),
  );

  // A moderator took the username away (step 2.7d): the player picks a new one.
  const serverName = me.data?.username;
  useEffect(() => {
    if (status === 'account' && me.data && serverName === null && user?.username)
      updateUser({ username: null });
  }, [status, me.data, serverName, user?.username]);

  if (status === 'signed_out') return <Redirect href="/welcome" />;
  if (status === 'account' && user && !user.username) return <Redirect href="/profile-setup" />;

  const name = user?.username ?? t('home.guestName');
  const level = me.data?.level ?? user?.level ?? 1;
  const duels = active.data?.duels ?? [];
  const yourTurn = duels.filter((d) => d.your_turn);
  const theirTurn = duels.filter((d) => !d.your_turn);
  const results = done.data?.duels ?? [];
  const nothingYet = active.isSuccess && done.isSuccess && duels.length === 0 && results.length === 0;
  // One main action (Hick's law): the turn at the top, else today's Daily, else a new challenge.
  // Everything else on Home stays quieter than it. Chosen once both lists are in, so nothing flips.
  const settled = active.isSuccess && (daily.isSuccess || daily.isError);
  const dailyOpen = daily.data ? !daily.data.played : false;
  const main: 'turn' | 'daily' | 'challenge' | null = !settled
    ? null
    : yourTurn.length > 0
      ? 'turn'
      : dailyOpen
        ? 'daily'
        : 'challenge';

  return (
    <Screen>
      {/* Two rows, so a long name never fights the icons: coins and shortcuts, then who you are. */}
      <View style={styles.topBar}>
        {wallet.data ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('home.coins', { coins: wallet.data.coins })}
            onPress={() => router.push('/coins')}
            style={({ pressed }) => [styles.coins, pressed && styles.pressed]}
            testID="open-coins"
          >
            <Icon name="coin" size={18} color={colors.accentInk} />
            <Text variant="label" testID="coin-balance">
              {wallet.data.coins.toLocaleString('en-NG')}
            </Text>
          </Pressable>
        ) : wallet.isPending ? (
          <Skeleton style={styles.coinsSkeleton} />
        ) : (
          <View />
        )}
        {/* Just coins and notifications (and staff tools for staff): leaderboards are on the Play
            tab and in Profile, settings and friends in Profile. */}
        <View style={styles.shortcuts}>
          {me.data?.staff && staffToolsHere ? (
            <IconButton
              icon="shield"
              label="Staff tools"
              color={colors.primaryInk}
              onPress={() => router.push('/staff')}
              testID="open-staff"
            />
          ) : null}
          {/* Inside Lagos Life a game may not ask for notifications. */}
          {embedded ? null : (
            <IconButton
              icon="bell"
              label={t('nav.notifications')}
              onPress={() => router.push('/notifications')}
              testID="open-notifications"
            />
          )}
        </View>
      </View>
      <View style={styles.header}>
        {/* Tapping your picture opens your profile, as people expect. */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('nav.profile')}
          onPress={() => router.push('/profile')}
          style={({ pressed }) => pressed && styles.pressed}
          testID="home-avatar"
        >
          {/* Inside Lagos Life: their Lagos Life picture, as in the OK'd mock-up (8 Nov 2026). */}
          {lagosLifeAvatar ? (
            <Image source={{ uri: lagosLifeAvatar }} style={styles.lagosLifeAvatar} />
          ) : (
            <Avatar id={me.data?.avatar_id} size={52} />
          )}
        </Pressable>
        <View style={styles.headerText}>
          <Text variant="heading" numberOfLines={1} testID="greeting">
            {t('home.greeting', { name })}
          </Text>
          <Text variant="caption" numberOfLines={2}>
            {t('home.level', { level })}
            {me.data ? ` · ${me.data.tier.name} · ${Math.round(me.data.rating).toLocaleString('en-NG')}` : ''}
          </Text>
        </View>
      </View>

      {welcome ? (
        <View style={styles.welcome} accessibilityLiveRegion="polite" testID="home-welcome">
          <Icon name="check" color={colors.primaryInk} strokeWidth={3} />
          <Text variant="label" style={styles.grow}>
            {t('home.welcomeIn', { name })}
          </Text>
        </View>
      ) : null}
      <StatusBanner />
      {me.data?.notices
        .filter((n) => n.kind === 'warning')
        .map((n) => (
          <WarningCard key={n.id} notice={n} />
        ))}
      {/* Drawn once the turns are in too, so it never shows orange and then goes pale. */}
      {daily.data && settled ? (
        <DailyBanner today={daily.data} quiet={main === 'turn'} />
      ) : !settled ? (
        <Skeleton style={styles.bannerSkeleton} label={t('common.loading')} />
      ) : null}
      <EmailCard />
      <RequestsCard />
      <HomeBanners />
      <InstallCard />
      <PlayCard />

      {active.isPending ? <Skeleton style={styles.cardSkeleton} /> : null}
      {active.isError || done.isError ? (
        <View style={styles.failed} testID="home-load-failed">
          <Text variant="body" color={colors.wrongInk}>
            {t('home.loadFailed')}
          </Text>
          <Button
            label={t('error.retry')}
            variant="outline"
            size="medium"
            onPress={() => {
              void active.refetch();
              void done.refetch();
            }}
            testID="home-retry"
          />
        </View>
      ) : null}
      {yourTurn.length > 0 ? (
        <>
          <SectionTitle title={t('home.yourTurn')} count={yourTurn.length} />
          {yourTurn.map((duel, i) => (
            <TurnCard key={duel.id} duel={duel} main={i === 0} />
          ))}
        </>
      ) : null}

      <View style={[styles.actions, tiles !== 'wide' && styles.actionsTwoByTwo]}>
        <Action
          layout={tiles}
          icon="swords"
          label={t('home.challenge')}
          main={main === 'challenge'}
          onPress={() => router.push('/challenge')}
          testID="challenge"
        />
        <Action
          layout={tiles}
          icon="users"
          label={t('home.party')}
          paused={!partyOn}
          onPress={() => router.push('/party')}
          testID="party"
        />
        <Action
          layout={tiles}
          icon="shuffle"
          label={t('home.random')}
          busy={random.busy}
          onPress={() => void random.start()}
          testID="random"
        />
        <Action
          layout={tiles}
          icon="book"
          label={t('home.practice')}
          onPress={() => router.push('/practice')}
          testID="practice"
        />
      </View>
      {random.error ? (
        <Text variant="body" color={colors.wrongInk} style={styles.error}>
          {random.error}
        </Text>
      ) : null}

      {nothingYet ? (
        <Text variant="bodySoft" style={styles.empty}>
          {t('home.empty')}
        </Text>
      ) : null}

      {theirTurn.length > 0 ? (
        <>
          <SectionTitle title={t('home.waiting')} />
          {theirTurn.map((duel) => (
            <WaitingRow key={duel.id} duel={duel} />
          ))}
        </>
      ) : null}

      {results.length > 0 ? (
        <>
          <SectionTitle title={t('home.recent')} />
          {results.map((duel) => (
            <ResultRow key={duel.id} duel={duel} />
          ))}
        </>
      ) : null}

      <LagosLifeBoard />

      {status === 'guest' ? (
        <View style={styles.save}>
          <Text variant="heading">{t('home.saveTitle')}</Text>
          <Text variant="bodySoft">{t('home.saveBody')}</Text>
          {/* One plain button: playing stays the main thing on Home; the ways in are on the next page. */}
          <Button
            label={t('home.saveButton')}
            variant="outline"
            onPress={() => router.push('/sign-in')}
            testID="home-save"
          />
        </View>
      ) : null}
    </Screen>
  );
}

function useTimeText() {
  const t = useT();
  return (deadline: string | null) => {
    const left = timeLeft(deadline, Date.now());
    if (!left) return '';
    return 'hours' in left
      ? t('time.hoursLeft', { hours: left.hours })
      : t('time.minutesLeft', { minutes: left.minutes });
  };
}

/** `main`: the top turn, whose Play is Home's one filled button; the others are outlines. */
function TurnCard({ duel, main }: { duel: DuelSummary; main: boolean }) {
  const t = useT();
  const timeText = useTimeText();
  const name = useOpponentName(duel);
  const fresh = duel.score.you === 0 && duel.score.opponent === 0;
  const round = currentRound(duel);
  const urgent = isUrgent(duel.turn_deadline, Date.now());
  return (
    <PlayerRow
      card
      name={name}
      avatarId={duel.opponent?.avatar_id}
      onPress={() => router.push(`/duel/${duel.id}`)}
      testID={`turn-${duel.id}`}
      subtitle={
        <>
          <Text variant="caption">
            {fresh
              ? t('home.newChallenge', { round })
              : t('home.roundScore', { round, you: duel.score.you, name, opponent: duel.score.opponent })}
          </Text>
          {duel.turn_deadline ? (
            <View style={styles.time}>
              <Icon name="clock" size={16} color={urgent ? colors.accentInk : colors.inkSoft} />
              <Text variant="caption" color={urgent ? colors.accentInk : colors.inkSoft}>
                {timeText(duel.turn_deadline)}
              </Text>
            </View>
          ) : null}
        </>
      }
      right={
        <Button
          label={t('home.play')}
          size="medium"
          variant={main ? 'primary' : 'outline'}
          onPress={() => router.push(`/duel/${duel.id}`)}
        />
      }
    />
  );
}

function WaitingRow({ duel }: { duel: DuelSummary }) {
  const t = useT();
  const timeText = useTimeText();
  const name = useOpponentName(duel);
  const finding = !duel.opponent && duel.source === 'random';
  return (
    <PlayerRow
      name={duel.opponent || finding ? name : t('challenge.link')}
      avatarId={duel.opponent?.avatar_id}
      subtitle={
        duel.opponent
          ? t('home.theirTurn', { round: currentRound(duel) })
          : finding
            ? t('home.findingWaiting')
            : t('home.linkWaiting')
      }
      right={<Text variant="caption">{timeText(duel.turn_deadline)}</Text>}
      onPress={() => router.push(`/duel/${duel.id}`)}
      testID={`waiting-${duel.id}`}
    />
  );
}

function ResultRow({ duel }: { duel: DuelSummary }) {
  const t = useT();
  const name = useOpponentName(duel);
  const title =
    duel.result === 'win'
      ? t('home.youWon', { name })
      : duel.result === 'loss'
        ? t('home.youLost', { name })
        : duel.result === 'draw'
          ? t('home.drew', { name })
          : t('home.ended', { name });
  const score = `${duel.score.you.toLocaleString('en-NG')} ${t('duel.to')} ${duel.score.opponent.toLocaleString('en-NG')}`;
  const rating =
    duel.rating_delta !== null
      ? ` · ${t('duel.rating')} ${duel.rating_delta >= 0 ? '+' : ''}${Math.round(duel.rating_delta)}`
      : '';
  return (
    <PlayerRow
      name={title}
      avatarId={duel.opponent?.avatar_id}
      subtitle={
        <Text variant="caption" color={duel.result === 'win' ? colors.correctInk : colors.inkSoft}>
          {score}
          {rating}
        </Text>
      }
      right={
        <Text variant="label" color={colors.primaryInk}>
          {t('home.seeResult')}
        </Text>
      }
      onPress={() => router.push(`/duel/${duel.id}`)}
      testID={`result-${duel.id}`}
    />
  );
}

function Action({
  icon,
  label,
  onPress,
  soon = false,
  paused = false,
  busy = false,
  main = false,
  layout = 'wide',
  testID,
}: {
  layout?: TilesLayout;
  icon: IconName;
  label: string;
  onPress?: () => void;
  soon?: boolean;
  /** Home's main action when nothing else is waiting: the one filled tile. */
  main?: boolean;
  /** Switched off by staff for now (a kill switch, step 2.7c). */
  paused?: boolean;
  busy?: boolean;
  testID?: string;
}) {
  const t = useT();
  const note = soon ? t('home.soon') : paused ? t('home.paused') : null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={note ? `${label} (${note})` : label}
      accessibilityState={{ disabled: Boolean(note) || busy, busy }}
      disabled={Boolean(note) || busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.action,
        layout === 'wide' ? styles.actionWide : layout === 'beside' ? styles.actionBeside : styles.actionHalf,
        main && styles.actionMain,
        note && styles.actionSoon,
        (pressed || busy) && styles.pressed,
      ]}
      testID={testID}
    >
      {/* Busy (finding a random opponent): a spinner where the icon was, not just a dimmer tile. */}
      {busy ? (
        <ActivityIndicator color={main ? colors.white : colors.primaryInk} style={styles.actionSpinner} />
      ) : (
        <Icon name={icon} size={28} color={main ? colors.white : colors.primaryInk} />
      )}
      <View style={layout === 'beside' && styles.actionWords}>
        <Text
          variant="label"
          align={layout === 'beside' ? 'left' : 'center'}
          color={main ? colors.white : colors.ink}
        >
          {label}
        </Text>
        {note ? (
          <Text variant="caption" align={layout === 'beside' ? 'left' : 'center'}>
            {note}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  lagosLifeAvatar: { width: 52, height: 52, borderRadius: 26 },
  welcome: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    borderRadius: radius.card,
    backgroundColor: colors.primaryTint,
    marginBottom: 8,
  },
  grow: { flex: 1 },
  actionSpinner: { height: 28 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginBottom: 14,
  },
  shortcuts: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 8 },
  headerText: { flex: 1, gap: 2 },
  coinsSkeleton: { width: 84, height: 44, borderRadius: radius.pill },
  bannerSkeleton: { height: 76, borderRadius: radius.card, marginTop: 8 },
  cardSkeleton: { height: 96, borderRadius: radius.card, marginTop: 16 },
  failed: { gap: 10, marginTop: 16 },
  coins: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.accentTint,
  },
  time: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 16 },
  action: {
    alignItems: 'center',
    gap: 6,
    paddingVertical: 16,
    paddingHorizontal: 6,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  actionsTwoByTwo: { flexWrap: 'wrap' },
  // Only the four-across tiles take flex: 1. Android does not let a later flexBasis undo it.
  actionWide: { flex: 1 },
  actionHalf: { flexBasis: '40%', flexGrow: 1 },
  actionBeside: {
    flexBasis: '40%',
    flexGrow: 1,
    flexDirection: 'row',
    justifyContent: 'flex-start',
    gap: 10,
    paddingVertical: 14,
    paddingHorizontal: 12,
  },
  actionWords: { flexShrink: 1 },
  actionMain: { backgroundColor: colors.primary, borderColor: colors.primary },
  actionSoon: { opacity: 0.6 },
  error: { marginTop: 8 },
  pressed: { opacity: 0.85 },
  empty: { marginTop: 20 },
  save: {
    borderRadius: radius.card,
    padding: 16,
    gap: 12,
    marginTop: 24,
    backgroundColor: colors.accentTint,
  },
});
