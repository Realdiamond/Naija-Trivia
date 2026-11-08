/**
 * One duel, from start to result. The server says what to do next (`next` in the duel view):
 * pick a category, play a round, answer the tie-break or wait; after each round the player
 * sees the review. Opening the same link again picks up exactly where they left off.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import type { DuelNextAction, DuelView } from '@sheyyousabi/shared-types';
import { ApiError, errorMessage } from '../../api';
import { useSession } from '../../auth/session';
import { duelKeys, useDuel } from '../../features/duels/api';
import { DuelIntro } from '../../features/duels/DuelIntro';
import { DuelResult } from '../../features/duels/DuelResult';
import { DuelRound } from '../../features/duels/DuelRound';
import { DuelWaiting } from '../../features/duels/DuelWaiting';
import { playerName } from '../../features/duels/format';
import { JoinedToast, OpponentFound } from '../../features/duels/Matchup';
import { PickCategory } from '../../features/duels/PickCategory';
import { RoundReview } from '../../features/duels/RoundReview';
import { Tiebreak } from '../../features/duels/Tiebreak';
import { useT } from '../../i18n';
import { storage } from '../../platform/storage';
import { Button } from '../../ui/Button';
import { Screen } from '../../ui/Screen';
import { Skeleton } from '../../ui/Skeleton';
import { Text } from '../../ui/Text';
import { radius } from '../../ui/theme';

export default function DuelScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const status = useSession((s) => s.status);
  const signedIn = status === 'guest' || status === 'account';
  if (status === 'signed_out') return <Redirect href="/welcome" />;
  if (!signedIn || !id) return <Loading />;
  return <Duel id={id} />;
}

function Duel({ id }: { id: string }) {
  const t = useT();
  const queryClient = useQueryClient();
  /** The round just finished, shown before moving on; from the result, each round in turn. */
  const [review, setReview] = useState<{ round: number; fromResult: boolean } | null>(null);
  const [introDone, setIntroDone] = useState(false);
  const query = useDuel(id);
  const duel = query.data;
  const playing = duel?.next?.action === 'play' && !review;
  const news = useMatchNews(duel, playing);

  const reload = () => void queryClient.invalidateQueries({ queryKey: duelKeys.one(id) });

  if (query.isError && !duel) {
    const missing = query.error instanceof ApiError && query.error.status === 404;
    return (
      <Screen back backTo="/home">
        <View style={styles.center}>
          <Text variant="heading" align="center">
            {missing ? t('duel.notFound') : errorMessage(query.error, t('error.network'))}
          </Text>
          {missing ? null : <Button label={t('error.retry')} onPress={reload} />}
        </View>
      </Screen>
    );
  }
  if (!duel) return <Loading />;

  if (review) {
    const next = review.fromResult ? null : duel.next;
    return (
      <>
        <RoundReview
          duel={duel}
          round={review.round}
          continueLabel={review.fromResult ? t('duel.continue') : continueLabel(next, t)}
          // What comes next is only known once the duel has loaded again after the round.
          busy={!review.fromResult && query.isFetching}
          onContinue={() =>
            setReview(
              review.fromResult && review.round < 3 ? { round: review.round + 1, fromResult: true } : null,
            )
          }
          onClose={review.fromResult ? () => setReview(null) : undefined}
        />
        <OpponentFound duel={news.found} onClose={news.closeFound} />
      </>
    );
  }

  // Joined a duel whose round 1 is already open: who it is first, then the question's clock.
  if (news.holdRound) {
    return news.found ? <OpponentFound duel={news.found} onClose={news.closeFound} /> : <Loading />;
  }

  return (
    <>
      <DuelStep
        duel={duel}
        introDone={introDone}
        onIntroDone={() => setIntroDone(true)}
        onReview={setReview}
        reload={reload}
      />
      <OpponentFound duel={news.found} onClose={news.closeFound} />
      <JoinedToast text={news.toast} />
    </>
  );
}

/** What the duel needs from the player now. */
function DuelStep({
  duel,
  introDone,
  onIntroDone,
  onReview,
  reload,
}: {
  duel: DuelView;
  introDone: boolean;
  onIntroDone: () => void;
  onReview: (review: { round: number; fromResult: boolean }) => void;
  reload: () => void;
}) {
  const setReview = onReview;
  const setIntroDone = () => onIntroDone();
  const next = duel.next;
  if (!next) return <DuelResult duel={duel} onReview={() => setReview({ round: 1, fromResult: true })} />;
  switch (next.action) {
    case 'pick_category':
      return <PickCategory duel={duel} round={next.round} offered={next.offered} />;
    case 'play':
      if (isNewChallenge(duel, next) && !introDone) {
        return <DuelIntro duel={duel} onPlay={() => setIntroDone()} />;
      }
      return (
        <DuelRound
          key={`${next.round}`}
          duel={duel}
          round={next.round}
          firstSeq={next.seq}
          onDone={() => {
            setReview({ round: next.round, fromResult: false });
            reload();
          }}
        />
      );
    case 'tiebreak':
      return <Tiebreak duel={duel} onAnswered={reload} />;
    case 'wait':
      return <DuelWaiting duel={duel} />;
  }
}

/** The challenged player opening a duel they have not started: they may still decline. */
function isNewChallenge(duel: DuelView, next: Extract<DuelNextAction, { action: 'play' }>): boolean {
  // A link was accepted on purpose, and a random duel asked for, so those players go straight in.
  const challenged = duel.source === 'friend' || duel.source === 'rematch';
  return duel.you === 'b' && challenged && next.round === 1 && next.seq === 1;
}

function continueLabel(next: DuelNextAction | null, t: ReturnType<typeof useT>): string {
  if (!next) return t('duel.seeResult');
  if (next.action === 'pick_category') return t('duel.pickNext', { round: next.round });
  if (next.action === 'play') return t('duel.playNext', { round: next.round });
  return t('duel.continue');
}

/** A grey outline of the duel while it loads, with a way back, rather than a bare spinner. */
function Loading() {
  const t = useT();
  return (
    <Screen back backTo="/home">
      <View style={styles.skeletons}>
        <Skeleton style={styles.skeletonTitle} label={t('common.loading')} />
        <Skeleton style={styles.skeletonCard} />
        <Skeleton style={styles.skeletonButton} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', gap: 20 },
  skeletons: { gap: 16, marginTop: 8 },
  skeletonTitle: { height: 30, width: '60%' },
  skeletonCard: { height: 160, borderRadius: radius.card },
  skeletonButton: { height: 56, borderRadius: radius.button + 4 },
});

/**
 * News about a random duel's opponent (the owner's ask of 7 Nov 2026): "Opponent found!" with
 * both of you, once per duel and never mid-question; while a round is on, only a small note at
 * the top ("Tobi joined your duel!", or the Sabi Bot), and the big screen after the round. The
 * player who joins goes straight into round 1 (both play at the same time), so they see it
 * before the round starts (`holdRound`).
 */
function useMatchNews(duel: DuelView | undefined, playing: boolean) {
  const t = useT();
  const [seen, setSeen] = useState<boolean | null>(null);
  // Whether the opponent was already there when this duel opened.
  const [metAtOpen, setMetAtOpen] = useState<boolean | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const wasLooking = useRef<boolean | null>(null);
  const key = duel ? `duel.found.${duel.id}` : null;

  useEffect(() => {
    if (!key) return;
    let live = true;
    void storage.getItem(key).then((v) => live && setSeen(Boolean(v)));
    return () => {
      live = false;
    };
  }, [key]);

  useEffect(() => {
    if (duel && metAtOpen === null) setMetAtOpen(Boolean(duel.opponent));
  }, [duel, metAtOpen]);

  // Someone joined, or the Sabi Bot did, while this duel was open.
  useEffect(() => {
    if (!duel) return;
    const looking = duel.source === 'random' && !duel.opponent;
    const before = wasLooking.current;
    wasLooking.current = looking;
    if (!before || looking || !playing) return;
    setToast(
      duel.source === 'bot'
        ? t('matchup.botJoined')
        : t('matchup.joined', {
            name: playerName(duel.opponent, t('duel.guestOpponent'), t('duel.someone')),
          }),
    );
  }, [duel, playing, t]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  const closeFound = useCallback(() => {
    if (key) void storage.setItem(key, '1');
    setSeen(true);
  }, [key]);

  const next = duel?.next;
  // About to start a round, nothing of it answered yet.
  const atStart =
    playing && next?.action === 'play' && next.seq === 1 && duel?.rounds[next.round - 1]?.you.answered === 0;
  const holdRound =
    Boolean(atStart) &&
    duel?.source === 'random' &&
    Boolean(duel.opponent) &&
    metAtOpen !== false &&
    seen !== true;
  const found =
    duel && duel.source === 'random' && duel.opponent && next && seen === false && (!playing || holdRound)
      ? duel
      : null;
  return { found, closeFound, toast, holdRound };
}
