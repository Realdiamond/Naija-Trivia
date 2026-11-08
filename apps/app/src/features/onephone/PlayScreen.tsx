/**
 * One phone, the game (the owner's ask of 8 Nov 2026, from the approved mock-ups): "Give the
 * phone to …" before every turn, then the turn on the clock (a word card, or a quiz question),
 * then what the turn got, and at the end the winners with a picture for WhatsApp Status. The
 * game is kept on the phone as it goes, so leaving the app picks up where it was; the finished
 * game is sent once, for the phone owner's XP and the picture.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import {
  answer,
  beginTurn,
  changeCard,
  current,
  endTurn,
  explainerOf,
  markCard,
  nextTurn,
  scores,
  setupProblem,
  shuffled,
  starOf,
  startGame,
  stealerOf,
  steal,
  teamOf,
  totalTurns,
  turnCards,
  winners,
  type CardOutcome,
  type OnePhoneState,
} from '@sheyyousabi/game-rules';
import { routes, type OnePhoneGameRequest, type OnePhoneGameResponse } from '@sheyyousabi/shared-types';
import { ResultsBanner } from '../../ads/ResultsBanner';
import { useInterstitial } from '../../ads/useInterstitial';
import { api } from '../../api';
import { useSession } from '../../auth/session';
import { trackEvent } from '../../analytics';
import { play, wakeSound } from './buzz';
import { gameName, Scoreboard, TeamDot, TEAM_COLORS, TimerRing } from './parts';
import {
  loadOnePhone,
  patchGame,
  quizQuestions,
  setGame,
  updateGame,
  useOnePhone,
  type CurrentGame,
} from './store';
import { SharePicture } from '../share/SharePicture';
import { randomUuid } from '../../platform/random';
import { useT } from '../../i18n';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { Icon } from '../../ui/icons';
import { Screen } from '../../ui/Screen';
import { Text } from '../../ui/Text';
import { category, colors, fonts } from '../../ui/theme';

type T = ReturnType<typeof useT>;
const STOPPED = { deadline: null, pausedLeft: null };

export function PlayScreen() {
  const t = useT();
  const status = useSession((s) => s.status);
  const loaded = useOnePhone((s) => s.loaded);
  const game = useOnePhone((s) => s.game);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    void loadOnePhone();
  }, []);

  if (status === 'signed_out') return <Redirect href="/welcome" />;
  if (!loaded) {
    return (
      <Screen background={colors.night}>
        <ActivityIndicator color={colors.white} style={styles.loading} />
      </Screen>
    );
  }
  if (!game) return <Redirect href="/one-phone" />;

  const leave = () => {
    setLeaving(false);
    setGame(null);
    router.replace('/one-phone');
  };
  const askToLeave = game.state.phase === 'done' ? leave : () => setLeaving(true);
  const dialog = (
    <Dialog
      visible={leaving}
      title={t('onephone.leaveTitle')}
      body={t('onephone.leaveBody')}
      confirmLabel={t('onephone.leave')}
      cancelLabel={t('onephone.keep')}
      onConfirm={leave}
      onCancel={() => setLeaving(false)}
      testID="one-phone-leave"
    />
  );

  const { state } = game;
  let body: ReactNode;
  if (state.phase === 'handover') body = <Handover game={game} onLeave={askToLeave} />;
  else if (state.phase === 'turn' && state.game !== 'quiz')
    body = <WordTurn game={game} onLeave={askToLeave} />;
  else if (state.phase === 'turn' || state.phase === 'steal')
    body = <QuizTurn game={game} onLeave={askToLeave} />;
  else if (state.phase === 'summary' && state.game !== 'quiz')
    body = <WordSummary game={game} onLeave={askToLeave} />;
  else if (state.phase === 'summary') body = <QuizSummary game={game} onLeave={askToLeave} />;
  else body = <Winner game={game} onLeave={leave} />;
  return (
    <>
      {body}
      {dialog}
    </>
  );
}

interface StepProps {
  game: CurrentGame;
  onLeave: () => void;
}

/** The turn's seconds left, ticking; at zero the turn ends, with a buzz. */
function useClock(game: CurrentGame, onTimeUp: () => void): number {
  const [now, setNow] = useState(Date.now());
  const fired = useRef<number | null>(null);
  useEffect(() => {
    if (!game.deadline) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [game.deadline]);
  const left = game.deadline
    ? Math.max(0, Math.ceil((game.deadline - now) / 1000))
    : game.pausedLeft != null
      ? Math.ceil(game.pausedLeft / 1000)
      : game.state.seconds;
  useEffect(() => {
    if (!game.deadline) return;
    if (left <= 0 && fired.current !== game.deadline) {
      fired.current = game.deadline;
      play('end');
      onTimeUp();
    } else if (left > 0 && left <= 5) play('tick');
  }, [left, game.deadline, onTimeUp]);
  return left;
}

function pause(game: CurrentGame) {
  if (!game.deadline) return;
  patchGame({ deadline: null, pausedLeft: Math.max(0, game.deadline - Date.now()) });
}

function resume(game: CurrentGame) {
  wakeSound();
  patchGame({ deadline: Date.now() + (game.pausedLeft ?? game.state.seconds * 1000), pausedLeft: null });
}

/** The teams not on turn, for "no peeping". */
function others(state: OnePhoneState, team: number): string {
  return state.teams
    .filter((_, i) => i !== team)
    .map((x) => x.name)
    .join(', ');
}

function TopBar({
  dark,
  title,
  onLeave,
  right,
}: {
  dark: boolean;
  title: string;
  onLeave: () => void;
  right?: ReactNode;
}) {
  const t = useT();
  return (
    <View style={styles.top}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('onephone.endGame')}
        onPress={onLeave}
        hitSlop={8}
        style={styles.topButton}
        testID="one-phone-close"
      >
        <Icon name="cross" color={dark ? colors.white : colors.ink} />
      </Pressable>
      <Text
        variant="caption"
        color={dark ? colors.borderStrong : colors.muted}
        style={styles.topTitle}
        numberOfLines={1}
      >
        {title}
      </Text>
      <View style={styles.topButton}>{right}</View>
    </View>
  );
}

// ----- Before each turn -----

function Handover({ game, onLeave }: StepProps) {
  const t = useT();
  const { state } = game;
  const team = teamOf(state);
  const player = explainerOf(state);
  const quiz = state.game === 'quiz';
  const total = totalTurns(state);
  const start = () => {
    wakeSound();
    updateGame(beginTurn, { deadline: Date.now() + state.seconds * 1000, pausedLeft: null });
  };
  const teamName = state.teams[team]!.name;
  const big = quiz ? teamName : (player ?? teamName);
  return (
    <Screen
      background={colors.night}
      onBack={onLeave}
      footer={
        <View style={styles.footer}>
          <Button
            label={
              quiz
                ? t('onephone.ready')
                : player
                  ? t('onephone.showWord', { name: player })
                  : t('onephone.showWordTeam')
            }
            variant="accent"
            onPress={start}
            testID="one-phone-begin"
          />
          <Text variant="caption" align="center" color={colors.borderStrong}>
            {quiz
              ? t('onephone.quizTogether', { n: state.seconds })
              : t('onephone.secondsStart', { n: state.seconds })}
          </Text>
        </View>
      }
    >
      <TopBar
        dark
        title={t('onephone.turnOf', { turn: state.turn + 1, total, game: gameName(t, state.game) })}
        onLeave={onLeave}
      />
      <View style={styles.handover} testID="one-phone-handover">
        <View style={[styles.halo, { backgroundColor: 'rgba(0, 135, 81, 0.18)' }]}>
          <View
            style={[
              styles.initial,
              { backgroundColor: team % 4 === 1 ? colors.primaryInk : TEAM_COLORS[team % 4] },
            ]}
          >
            <Text style={styles.initialText}>{(big.trim()[0] ?? '?').toUpperCase()}</Text>
          </View>
        </View>
        <Text variant="overline" color={colors.borderStrong} align="center">
          {t('onephone.giveTo')}
        </Text>
        <Text style={styles.bigName} numberOfLines={2} accessibilityRole="header" testID="one-phone-give-to">
          {big}
        </Text>
        <View style={styles.teamChip}>
          <TeamDot index={team} />
          <Text variant="label" color={colors.white} style={styles.shrink}>
            {quiz
              ? t('onephone.quizFor', { team: teamName })
              : player
                ? t('onephone.explains', { team: teamName, name: player })
                : state.game === 'show'
                  ? t('onephone.pickActor', { team: teamName })
                  : t('onephone.pickExplainer', { team: teamName })}
          </Text>
        </View>
        {quiz ? null : (
          <Text variant="body" color={colors.borderStrong} align="center">
            {t('onephone.guesses', { team: teamName })}
            {'\n'}
            {t('onephone.noPeeping', { teams: others(state, team) })}
          </Text>
        )}
      </View>
      <Scoreboard teams={state.teams} scores={scores(state)} current={team} />
    </Screen>
  );
}

// ----- Yarn Am / Show Am -----

function WordTurn({ game, onLeave }: StepProps) {
  const t = useT();
  const { state } = game;
  const team = teamOf(state);
  const player = explainerOf(state);
  const left = useClock(game, () => updateGame(endTurn, STOPPED));
  const card = game.cards[current(state) ?? ''];
  const got = turnCards(state).filter((c) => c.outcome === 'correct').length;
  const paused = !game.deadline;
  const look = category(card?.category_id);
  const mark = (outcome: CardOutcome) => {
    if (paused) return;
    play(outcome === 'correct' ? 'right' : outcome === 'foul' ? 'wrong' : 'tick');
    updateGame((s) => markCard(s, outcome));
  };
  return (
    <Screen
      background={colors.night}
      onBack={onLeave}
      footer={
        paused ? (
          <View style={styles.footer}>
            <Button
              label={t('onephone.carryOn')}
              variant="accent"
              onPress={() => resume(game)}
              testID="one-phone-resume-turn"
            />
            <Button label={t('onephone.endGame')} variant="link-light" size="medium" onPress={onLeave} />
          </View>
        ) : (
          <View style={styles.footer}>
            <Button
              label={t('onephone.correct')}
              onPress={() => mark('correct')}
              testID="one-phone-correct"
            />
            <View style={styles.pair}>
              <View style={styles.grow}>
                <Button
                  label={t('onephone.pass')}
                  variant="ghost-light"
                  onPress={() => mark('pass')}
                  testID="one-phone-pass"
                />
              </View>
              <View style={styles.grow}>
                <Button
                  label={t('onephone.foul')}
                  variant="ghost-light"
                  onPress={() => mark('foul')}
                  testID="one-phone-foul"
                />
              </View>
            </View>
          </View>
        )
      }
    >
      <TopBar
        dark
        title={
          player
            ? t('onephone.explaining', { team: state.teams[team]!.name, name: player })
            : t('onephone.teamExplaining', { team: state.teams[team]!.name })
        }
        onLeave={onLeave}
        right={
          paused ? null : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('onephone.pause')}
              onPress={() => pause(game)}
              hitSlop={8}
              testID="one-phone-pause"
            >
              <Text variant="heading" color={colors.gold}>
                ❚❚
              </Text>
            </Pressable>
          )
        }
      />
      <View style={styles.turnHead}>
        <Text variant="title" color={colors.white} testID="one-phone-so-far">
          {t('onephone.soFar', { n: got })}
        </Text>
        <TimerRing left={left} total={state.seconds} />
      </View>
      {paused ? (
        <View style={styles.pausedCard} testID="one-phone-paused">
          <Text variant="title" align="center">
            {t('onephone.paused')}
          </Text>
          <Text variant="bodySoft" align="center">
            {t('onephone.secondsLeft', { n: left })}
          </Text>
        </View>
      ) : card ? (
        <View style={styles.wordCard} testID="one-phone-card">
          <View style={[styles.cat, { backgroundColor: look.tint }]}>
            <Text variant="label" color={look.color}>
              {look.emoji} {look.name}
            </Text>
          </View>
          <Text style={styles.word} adjustsFontSizeToFit numberOfLines={3} testID="one-phone-word">
            {card.word.toUpperCase()}
          </Text>
          {state.game === 'yarn' ? (
            <>
              <Text variant="overline">{t('onephone.dontSay')}</Text>
              <View style={styles.banned}>
                {card.banned.map((b) => (
                  <View key={b} style={styles.ban}>
                    <Text variant="label" color={colors.wrongInk} style={styles.strike}>
                      {b}
                    </Text>
                  </View>
                ))}
              </View>
            </>
          ) : (
            <Text variant="heading" color={colors.accentInk}>
              {t('onephone.actIt')}
            </Text>
          )}
        </View>
      ) : null}
    </Screen>
  );
}

const OUTCOME_NEXT: Record<CardOutcome, CardOutcome> = { correct: 'pass', pass: 'foul', foul: 'correct' };

function nextLabel(t: T, state: OnePhoneState): string {
  if (state.turn + 1 >= totalTurns(state)) return t('onephone.seeWinner');
  const after = { teams: state.teams, turn: state.turn + 1 };
  const name = explainerOf(after);
  const team = state.teams[teamOf(after)]!.name;
  return name && state.game !== 'quiz' ? t('onephone.nextGive', { name }) : t('onephone.nextTeam', { team });
}

function WordSummary({ game, onLeave }: StepProps) {
  const t = useT();
  const { state } = game;
  const team = teamOf(state);
  const played = turnCards(state);
  const got = played.filter((c) => c.outcome === 'correct').length;
  const words: Record<CardOutcome, { label: string; color: string }> = {
    correct: { label: t('onephone.outcomeCorrect'), color: colors.correctInk },
    pass: { label: t('onephone.outcomePass'), color: colors.muted },
    foul: { label: t('onephone.outcomeFoul'), color: colors.wrongInk },
  };
  return (
    <Screen
      onBack={onLeave}
      footer={
        <Button label={nextLabel(t, state)} onPress={() => updateGame(nextTurn)} testID="one-phone-next" />
      }
    >
      <TopBar
        dark={false}
        title={t('onephone.turnOf', {
          turn: state.turn + 1,
          total: totalTurns(state),
          game: gameName(t, state.game),
        })}
        onLeave={onLeave}
      />
      <Text variant="display" align="center" accessibilityRole="header">
        {t('onephone.timeUpTitle')}
      </Text>
      <Text variant="bodySoft" align="center" style={styles.gap} testID="one-phone-turn-score">
        {t('onephone.gotThisTurn', { team: state.teams[team]!.name, n: got })}
      </Text>
      <View style={styles.list} testID="one-phone-turn-cards">
        {played.length === 0 ? (
          <Text variant="bodySoft" align="center">
            {t('onephone.noCards')}
          </Text>
        ) : (
          played.map((c, i) => (
            <Pressable
              key={c.index}
              accessibilityRole="button"
              onPress={() => updateGame((s) => changeCard(s, c.index, OUTCOME_NEXT[c.outcome]))}
              style={[styles.result, i === played.length - 1 && styles.resultLast]}
              testID={`one-phone-turn-card-${i}`}
            >
              <Text variant="label" style={styles.grow} numberOfLines={1}>
                {game.cards[c.card]?.word ?? c.card}
              </Text>
              <Text variant="label" color={words[c.outcome].color}>
                {words[c.outcome].label}
              </Text>
            </Pressable>
          ))
        )}
      </View>
      {played.length > 0 ? (
        <Text variant="caption" align="center" style={styles.gap}>
          {t('onephone.tapToChange')}
        </Text>
      ) : null}
      <Scoreboard teams={state.teams} scores={scores(state)} current={team} dark={false} />
    </Screen>
  );
}

// ----- Pass the Phone Quiz -----

function QuizTurn({ game, onLeave }: StepProps) {
  const t = useT();
  const { state } = game;
  const team = teamOf(state);
  const stealPhase = state.phase === 'steal';
  const last = state.questions[state.questions.length - 1];
  const qid = stealPhase ? last!.question : (current(state) ?? '');
  const q = game.questions[qid];
  const [stealing, setStealing] = useState(false);
  const left = useClock(game, () => updateGame((s) => answer(s, null, q?.correct_index ?? -1), STOPPED));
  if (!q) return null;
  const order = game.orders[qid] ?? q.options.map((_, i) => i);
  const thief = stealerOf(state);
  const choose = (canonical: number) => {
    if (!stealPhase) {
      if (!game.deadline) return;
      play(canonical === q.correct_index ? 'right' : 'wrong');
      updateGame((s) => answer(s, canonical, q.correct_index), STOPPED);
    } else if (stealing) {
      play(canonical === q.correct_index ? 'right' : 'wrong');
      updateGame((s) => steal(s, canonical, q.correct_index));
    }
  };
  const paused = !stealPhase && !game.deadline;
  const n = state.turn + 1;
  return (
    <Screen
      onBack={onLeave}
      footer={
        stealPhase && !stealing ? (
          <View style={styles.stealPanel} testID="one-phone-steal">
            <Text variant="heading" color={colors.white}>
              {last?.choice === null ? t('onephone.outOfTime') : t('onephone.wrong')}{' '}
              {t('onephone.stealAsk', { team: state.teams[thief]!.name })}
            </Text>
            <Text variant="caption" color={colors.borderStrong}>
              {t('onephone.stealBody')}
            </Text>
            <View style={styles.pair}>
              <View style={styles.grow}>
                <Button
                  label={t('onephone.steal')}
                  variant="accent"
                  size="medium"
                  onPress={() => setStealing(true)}
                  testID="one-phone-steal-yes"
                />
              </View>
              <View style={styles.grow}>
                <Button
                  label={t('onephone.noSteal')}
                  variant="ghost-light"
                  size="medium"
                  onPress={() => updateGame((s) => steal(s, undefined, q.correct_index))}
                  testID="one-phone-steal-no"
                />
              </View>
            </View>
          </View>
        ) : paused ? (
          <Button label={t('onephone.carryOn')} onPress={() => resume(game)} testID="one-phone-resume-turn" />
        ) : null
      }
    >
      <TopBar
        dark={false}
        title={t('onephone.questionOf', {
          n,
          total: totalTurns(state),
          team: state.teams[stealing ? thief : team]!.name,
        })}
        onLeave={onLeave}
        right={
          stealPhase || paused ? null : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('onephone.pause')}
              onPress={() => pause(game)}
              hitSlop={8}
              testID="one-phone-pause"
            >
              <Text variant="heading" color={colors.accentInk}>
                ❚❚
              </Text>
            </Pressable>
          )
        }
      />
      {stealPhase ? (
        stealing ? (
          <View style={styles.stealing}>
            <TeamDot index={thief} />
            <Text variant="label" color={colors.accentInk}>
              {t('onephone.stealing', { team: state.teams[thief]!.name })}
            </Text>
          </View>
        ) : null
      ) : (
        <View style={styles.quizClock}>
          <View style={styles.bar}>
            <View
              style={[
                styles.barFill,
                {
                  width: `${(left / state.seconds) * 100}%`,
                  backgroundColor: left <= 5 ? colors.wrong : colors.accent,
                },
              ]}
            />
          </View>
          <Text
            variant="label"
            color={left <= 5 ? colors.wrongInk : colors.inkSoft}
            testID="one-phone-quiz-left"
          >
            {left}s
          </Text>
        </View>
      )}
      <View style={[styles.cat, { backgroundColor: category(q.category_id).tint }]}>
        <Text variant="label" color={category(q.category_id).color}>
          {category(q.category_id).emoji} {category(q.category_id).name}
        </Text>
      </View>
      <Text variant="title" style={styles.question} testID="one-phone-question">
        {q.text}
      </Text>
      {paused ? (
        <View style={styles.pausedLight} testID="one-phone-paused">
          <Text variant="heading" align="center">
            {t('onephone.paused')}
          </Text>
        </View>
      ) : (
        order.map((canonical, display) => {
          const wrongPick = stealPhase && last?.choice === canonical;
          return (
            <Pressable
              key={canonical}
              accessibilityRole="button"
              disabled={(stealPhase && !stealing) || wrongPick}
              onPress={() => choose(canonical)}
              style={({ pressed }) => [
                styles.option,
                wrongPick && styles.optionWrong,
                pressed && styles.pressed,
              ]}
              testID={`one-phone-option-${display}`}
            >
              <View style={[styles.letter, wrongPick && styles.letterWrong]}>
                <Text variant="label" color={wrongPick ? colors.white : colors.ink}>
                  {String.fromCharCode(65 + display)}
                </Text>
              </View>
              <Text variant="body" style={styles.grow} color={wrongPick ? colors.wrongInk : colors.ink}>
                {q.options[canonical]}
              </Text>
              {wrongPick ? <Icon name="cross" size={18} color={colors.wrongInk} /> : null}
            </Pressable>
          );
        })
      )}
    </Screen>
  );
}

function QuizSummary({ game, onLeave }: StepProps) {
  const t = useT();
  const { state } = game;
  const play_ = state.questions[state.questions.length - 1]!;
  const q = game.questions[play_.question];
  const order = q ? (game.orders[q.qid] ?? q.options.map((_, i) => i)) : [];
  const line = play_.correct
    ? t('onephone.rightFor', { team: state.teams[play_.team]!.name })
    : play_.steal?.correct
      ? t('onephone.stolen', { team: state.teams[play_.steal.team]!.name })
      : t('onephone.nobodyGotIt');
  const good = play_.correct || play_.steal?.correct;
  return (
    <Screen
      onBack={onLeave}
      footer={
        <Button label={nextLabel(t, state)} onPress={() => updateGame(nextTurn)} testID="one-phone-next" />
      }
    >
      <TopBar
        dark={false}
        title={t('onephone.questionOf', {
          n: state.turn + 1,
          total: totalTurns(state),
          team: state.teams[play_.team]!.name,
        })}
        onLeave={onLeave}
      />
      <View
        style={[styles.verdict, good ? styles.verdictGood : styles.verdictBad]}
        testID="one-phone-verdict"
      >
        <Text variant="heading" color={good ? colors.correctInk : colors.wrongInk}>
          {line}
        </Text>
        <Text variant="caption" color={colors.inkSoft} testID="one-phone-score-line">
          {state.teams.map((team, i) => `${team.name} ${scores(state)[i]}`).join(' · ')}
        </Text>
      </View>
      {q ? (
        <>
          <Text variant="heading" style={styles.question}>
            {q.text}
          </Text>
          {order.map((canonical, display) => {
            const right = canonical === q.correct_index;
            const wrong = !right && (play_.choice === canonical || play_.steal?.choice === canonical);
            return (
              <View
                key={canonical}
                style={[styles.option, right && styles.optionRight, wrong && styles.optionWrong]}
              >
                <View style={[styles.letter, right && styles.letterRight, wrong && styles.letterWrong]}>
                  <Text variant="label" color={right || wrong ? colors.white : colors.ink}>
                    {String.fromCharCode(65 + display)}
                  </Text>
                </View>
                <Text
                  variant="body"
                  style={styles.grow}
                  color={right ? colors.correctInk : wrong ? colors.wrongInk : colors.ink}
                >
                  {q.options[canonical]}
                </Text>
                {right ? <Icon name="check" size={18} color={colors.correctInk} /> : null}
              </View>
            );
          })}
          {q.fact ? (
            <Text variant="bodySoft" style={styles.gap}>
              {q.fact}
            </Text>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}

// ----- The end -----

function Winner({ game, onLeave }: { game: CurrentGame; onLeave: () => void }) {
  const t = useT();
  const { state } = game;
  const all = scores(state);
  const top = winners(state);
  const star = state.game === 'quiz' ? null : starOf(state);
  const [again, setAgain] = useState(false);
  const order = state.teams.map((team, i) => ({ team, i, score: all[i]! })).sort((a, b) => b.score - a.score);
  const best = Math.max(1, ...all);
  // Ads as after a duel (doc 11 §2, the owner's ask of 8 Nov 2026): a finished game counts towards
  // the interstitial, which shows as the phone leaves the winners, never during a turn.
  const leaving = useInterstitial(`onephone:${game.id}`);

  // Sent once, for the owner's XP and the picture; tried again on the next visit if offline.
  useEffect(() => {
    if (game.sent) return;
    const body: OnePhoneGameRequest = {
      id: game.id,
      game: state.game,
      teams: state.teams.map((team, i) => ({ name: team.name, score: all[i]! })),
      turns: totalTurns(state),
      categories: game.categories.slice(0, 20),
      played_at: new Date().toISOString(),
    };
    let live = true;
    void api
      .post<OnePhoneGameResponse>(routes.onePhoneGames(), body)
      .then((sent) => {
        if (live) patchGame({ sent });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
    // Once per game.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.id, game.sent]);

  const playAgain = async () => {
    setAgain(true);
    try {
      const setup = {
        game: state.game,
        teams: state.teams,
        turnsPerTeam: state.turnsPerTeam,
        seconds: state.seconds,
      };
      if (state.game === 'quiz') {
        const questions = await quizQuestions(game.categories);
        if (setupProblem(setup, questions.length)) throw new Error('few');
        setGame({
          id: randomUuid(),
          state: startGame(
            setup,
            questions.map((q) => q.qid),
          ),
          cards: {},
          questions: Object.fromEntries(questions.map((q) => [q.qid, q])),
          orders: Object.fromEntries(questions.map((q) => [q.qid, shuffled(q.options.map((_, i) => i))])),
          categories: game.categories,
          startedAt: new Date().toISOString(),
        });
      } else {
        setGame({
          id: randomUuid(),
          state: startGame(setup, Object.keys(game.cards)),
          cards: game.cards,
          questions: {},
          orders: {},
          categories: game.categories,
          startedAt: new Date().toISOString(),
        });
      }
    } catch {
      router.replace(`/one-phone?screen=setup&game=${state.game}`);
    } finally {
      setAgain(false);
    }
  };

  const headline =
    top.length === 1 ? t('onephone.wins', { team: state.teams[top[0]!]!.name }) : t('onephone.draw');
  return (
    <Screen
      background={colors.primaryInk}
      onBack={() => void leaving(onLeave)}
      footer={
        <View style={styles.footer}>
          {game.sent ? (
            <SharePicture
              path={routes.shareOnePhoneCard(game.id)}
              fileName={`sheyyousabi-one-phone-${game.id.slice(0, 8)}.png`}
              text={t('onephone.shareText', { game: gameName(t, state.game) })}
              onShared={() => trackEvent('invite_shared', { channel: 'status', context: 'party' })}
              testID="one-phone-share"
            />
          ) : (
            <Text variant="caption" align="center" color={colors.primaryTint}>
              {t('onephone.pictureOffline')}
            </Text>
          )}
          <View style={styles.pair}>
            <View style={styles.grow}>
              <Button
                label={t('onephone.again')}
                variant="light"
                loading={again}
                onPress={() => void leaving(() => void playAgain())}
                testID="one-phone-again"
              />
            </View>
            <View style={styles.grow}>
              <Button
                label={t('onephone.newTeams')}
                variant="ghost-light"
                onPress={() =>
                  void leaving(() => {
                    setGame(null);
                    router.replace(`/one-phone?screen=setup&game=${state.game}`);
                  })
                }
                testID="one-phone-new-teams"
              />
            </View>
          </View>
        </View>
      }
    >
      <View
        style={styles.confetti}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {CONFETTI.map((c, i) => (
          <View
            key={i}
            style={[
              styles.dot,
              {
                left: c.x,
                top: c.y,
                width: c.size,
                height: c.size,
                borderRadius: c.size / 2,
                backgroundColor: c.color,
              },
            ]}
          />
        ))}
        <Text style={styles.trophy}>🏆</Text>
      </View>
      <Text style={styles.headline} accessibilityRole="header" testID="one-phone-winner">
        {headline}
      </Text>
      <Text variant="label" align="center" color={colors.primaryTint}>
        {t('onephone.doneMeta', { game: gameName(t, state.game), turns: state.turnsPerTeam })}
      </Text>
      <View style={styles.podium} testID="one-phone-podium">
        {order.map(({ team, i, score }) => (
          <View key={i} style={styles.podiumCol}>
            <View
              style={[
                styles.podiumBar,
                {
                  height: 40 + Math.round((score / best) * 80),
                  backgroundColor: score === Math.max(...all) ? colors.gold : colors.white,
                },
              ]}
            >
              <Text style={styles.podiumScore}>{score}</Text>
            </View>
            <Text variant="caption" color={colors.primaryTint} align="center" numberOfLines={2}>
              {team.name}
            </Text>
          </View>
        ))}
      </View>
      {star ? (
        <View style={styles.star} testID="one-phone-star">
          <Text style={styles.starEmoji}>⭐</Text>
          <View style={styles.grow}>
            <Text variant="label" color={colors.white}>
              {t('onephone.star', { name: star.player })}
            </Text>
            <Text variant="caption" color={colors.primaryTint}>
              {t('onephone.starBody', { n: star.correct })}
            </Text>
          </View>
        </View>
      ) : null}
      {game.sent && game.sent.xp > 0 ? (
        <View style={styles.xp} testID="one-phone-xp">
          <Text variant="label">{t('onephone.xp', { xp: game.sent.xp })}</Text>
        </View>
      ) : game.sent?.capped ? (
        <Text variant="caption" align="center" color={colors.primaryTint}>
          {t('onephone.xpCapped')}
        </Text>
      ) : null}
      {/* Under the results, as on a duel's; phones only, never during a turn. */}
      <View style={styles.banner}>
        <ResultsBanner />
      </View>
    </Screen>
  );
}

/** Dots along the top band only, clear of every line of text below it. */
const CONFETTI = [
  { x: '4%', y: 6, size: 10, color: colors.gold },
  { x: '14%', y: 34, size: 6, color: colors.primaryTint },
  { x: '24%', y: 12, size: 7, color: colors.white },
  { x: '73%', y: 10, size: 9, color: colors.accent },
  { x: '84%', y: 38, size: 6, color: colors.gold },
  { x: '93%', y: 8, size: 8, color: colors.white },
] as const;

const styles = StyleSheet.create({
  loading: { marginTop: 80 },
  footer: { gap: 10 },
  pair: { flexDirection: 'row', gap: 10 },
  grow: { flex: 1 },
  shrink: { flexShrink: 1 },
  gap: { marginTop: 10 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  topButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  topTitle: { flex: 1, textAlign: 'center' },
  handover: { alignItems: 'center', gap: 12, paddingVertical: 16 },
  halo: { width: 132, height: 132, borderRadius: 66, alignItems: 'center', justifyContent: 'center' },
  initial: {
    width: 104,
    height: 104,
    borderRadius: 52,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 4,
    borderColor: colors.night,
  },
  initialText: { fontFamily: fonts.display, fontSize: 52, lineHeight: 64, color: colors.white },
  bigName: {
    fontFamily: fonts.display,
    fontSize: 44,
    lineHeight: 50,
    color: colors.white,
    textAlign: 'center',
  },
  teamChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#14231B',
    borderWidth: 2,
    borderColor: '#2B3A31',
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 6,
    maxWidth: '100%',
  },
  turnHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 },
  wordCard: {
    backgroundColor: colors.white,
    borderRadius: 26,
    padding: 20,
    alignItems: 'center',
    gap: 12,
  },
  cat: { alignSelf: 'center', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 4 },
  word: {
    fontFamily: fonts.display,
    fontSize: 44,
    lineHeight: 50,
    color: colors.ink,
    textAlign: 'center',
  },
  banned: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 },
  ban: { backgroundColor: colors.wrongTint, borderRadius: 10, paddingHorizontal: 11, paddingVertical: 6 },
  strike: { textDecorationLine: 'line-through' },
  pausedCard: { backgroundColor: colors.white, borderRadius: 26, padding: 28, gap: 8 },
  list: {
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: 20,
    backgroundColor: colors.surface,
    paddingHorizontal: 16,
    marginTop: 14,
  },
  result: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 48,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  resultLast: { borderBottomWidth: 0 },
  quizClock: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  bar: { flex: 1, height: 8, borderRadius: 4, backgroundColor: colors.border, overflow: 'hidden' },
  barFill: { height: '100%' },
  question: { marginTop: 10, marginBottom: 12 },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 10,
  },
  optionWrong: { borderColor: colors.wrong, backgroundColor: colors.wrongTint },
  optionRight: { borderColor: colors.correct, backgroundColor: colors.correctTint },
  pressed: { opacity: 0.8 },
  letter: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.sand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  letterWrong: { backgroundColor: colors.wrong },
  letterRight: { backgroundColor: colors.correct },
  pausedLight: { padding: 24, borderRadius: 20, backgroundColor: colors.sand },
  stealPanel: { backgroundColor: colors.ink, borderRadius: 20, padding: 16, gap: 10 },
  stealing: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  verdict: { borderRadius: 16, padding: 14, borderWidth: 2, marginBottom: 4 },
  verdictGood: { backgroundColor: colors.correctTint, borderColor: colors.correct },
  verdictBad: { backgroundColor: colors.wrongTint, borderColor: colors.wrong },
  confetti: { height: 72, alignItems: 'center', justifyContent: 'flex-end' },
  dot: { position: 'absolute' },
  trophy: { fontSize: 50, lineHeight: 62 },
  headline: {
    fontFamily: fonts.display,
    fontSize: 34,
    lineHeight: 40,
    color: colors.white,
    textAlign: 'center',
    marginTop: 6,
  },
  podium: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 12, marginTop: 18 },
  podiumCol: { flex: 1, maxWidth: 120, alignItems: 'center', gap: 6 },
  podiumBar: {
    width: '100%',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    borderBottomLeftRadius: 6,
    borderBottomRightRadius: 6,
    alignItems: 'center',
    paddingTop: 8,
  },
  podiumScore: { fontFamily: fonts.display, fontSize: 28, lineHeight: 34, color: colors.ink },
  star: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    borderRadius: 16,
    padding: 12,
    marginTop: 16,
  },
  starEmoji: { fontSize: 24, lineHeight: 30 },
  banner: { marginTop: 16 },
  xp: {
    alignSelf: 'center',
    backgroundColor: colors.gold,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 4,
    marginTop: 12,
  },
});
