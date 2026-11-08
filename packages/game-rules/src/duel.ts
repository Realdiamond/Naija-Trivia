/**
 * Async duel flow (GDD §2.1, TRD §5.2). Pure: the API stores the facts and applies events
 * inside a transaction.
 *
 * Both play at the same time (the owner's ask of 8 Nov 2026): a round opens once its category is
 * picked, and each player plays the open rounds in order, whenever they like, alone or at the
 * same moment as the other. Only the picks come in turn: A picks round 1 when the duel starts, B
 * picks round 2 on finishing round 1, A picks round 3 on finishing round 2; a pick not made
 * within an hour is made for them. Each player has 24 hours for a round from when they could
 * start it. Once both played every round, the scores decide, or a tie-break.
 */

export type DuelState =
  | 'created'
  | 'playing'
  | 'tiebreak'
  | 'complete'
  | 'forfeit'
  | 'declined'
  | 'cancelled'
  // The turn-by-turn steps of duels before 8 Nov 2026: migration 0045 moved them to 'playing'.
  | 'wait_b_r1r2'
  | 'wait_a_r2r3'
  | 'wait_b_r3';

export type DuelSide = 'a' | 'b';
export type DuelRound = 1 | 2 | 3;

export const DUEL_ROUNDS: readonly DuelRound[] = [1, 2, 3];
export const QUESTIONS_PER_ROUND = 3;
/** The tie-break is stored as a fourth round with one closest-number question. */
export const TIEBREAK_ROUND = 4;
/** How long a player has for a round, from when they could start it. */
export const ROUND_MS = 24 * 3_600_000;
/** A category not picked within this long is picked for the player. */
export const AUTO_PICK_MS = 3_600_000;

export interface DuelSnapshot {
  state: DuelState;
  scoreA: number;
  scoreB: number;
  /** False until the invite link is accepted. */
  opponentJoined: boolean;
  /** Null while the duel runs, and for a draw. */
  winner: DuelSide | null;
}

export type DuelEvent =
  | { type: 'opponent_joined' }
  /** Round 1's category is picked: the duel is on. */
  | { type: 'opened' }
  /** Both played every round; scores are the totals. */
  | { type: 'all_played'; scoreA: number; scoreB: number }
  /** A player ran out of time: the other wins, or nobody (null) when the duel never really started. */
  | { type: 'timed_out'; winner: DuelSide | null; scoreA: number; scoreB: number }
  /** Both answered the tie-break; null is a draw (same guess, same time, or no question to ask). */
  | { type: 'tiebreak_resolved'; winner: DuelSide | null }
  /** The tie-break's time ran out. `tiebreakAnswered` says who did answer. */
  | { type: 'expired'; tiebreakAnswered?: DuelSide | null }
  | { type: 'declined' }
  | { type: 'cancelled' };

export class DuelTransitionError extends Error {
  constructor(state: DuelState, event: DuelEvent['type']) {
    super(`'${event}' is not allowed while the duel is '${state}'`);
    this.name = 'DuelTransitionError';
  }
}

export const NEW_DUEL: DuelSnapshot = {
  state: 'created',
  scoreA: 0,
  scoreB: 0,
  opponentJoined: false,
  winner: null,
};

/** Who picks the category for a round. */
export function categoryPicker(round: DuelRound): DuelSide {
  return round === 2 ? 'b' : 'a';
}

export function isFinished(state: DuelState): boolean {
  return state === 'complete' || state === 'forfeit' || state === 'declined' || state === 'cancelled';
}

/** Created or playing: the rounds are still being played. */
const inRounds = (state: DuelState) =>
  state === 'created' ||
  state === 'playing' ||
  state === 'wait_b_r1r2' ||
  state === 'wait_a_r2r3' ||
  state === 'wait_b_r3';

export function applyDuelEvent(duel: DuelSnapshot, event: DuelEvent): DuelSnapshot {
  switch (event.type) {
    case 'opponent_joined':
      if (duel.opponentJoined || isFinished(duel.state))
        throw new DuelTransitionError(duel.state, event.type);
      return { ...duel, opponentJoined: true };

    case 'opened':
      if (duel.state !== 'created') throw new DuelTransitionError(duel.state, event.type);
      return { ...duel, state: 'playing' };

    case 'all_played': {
      if (!inRounds(duel.state) || !duel.opponentJoined)
        throw new DuelTransitionError(duel.state, event.type);
      const scored = { ...duel, scoreA: event.scoreA, scoreB: event.scoreB };
      if (event.scoreA === event.scoreB) return { ...scored, state: 'tiebreak' };
      return { ...scored, state: 'complete', winner: event.scoreA > event.scoreB ? 'a' : 'b' };
    }

    case 'timed_out': {
      if (!inRounds(duel.state)) throw new DuelTransitionError(duel.state, event.type);
      const scored = { ...duel, scoreA: event.scoreA, scoreB: event.scoreB };
      if (event.winner === null || !duel.opponentJoined)
        return { ...scored, state: 'cancelled', winner: null };
      return { ...scored, state: 'forfeit', winner: event.winner };
    }

    case 'tiebreak_resolved':
      if (duel.state !== 'tiebreak') throw new DuelTransitionError(duel.state, event.type);
      return { ...duel, state: 'complete', winner: event.winner };

    case 'expired': {
      if (duel.state !== 'tiebreak') throw new DuelTransitionError(duel.state, event.type);
      // Whoever answered wins; if neither did, the equal scores stand as a draw.
      const answered = event.tiebreakAnswered ?? null;
      if (answered === null) return { ...duel, state: 'complete', winner: null };
      return { ...duel, state: 'forfeit', winner: answered };
    }

    case 'declined':
    case 'cancelled':
      // The service checks the opponent hasn't played anything yet.
      if (!inRounds(duel.state)) throw new DuelTransitionError(duel.state, event.type);
      return { ...duel, state: event.type === 'declined' ? 'declined' : 'cancelled' };
  }
}

// ----- Who does what next, from the facts -----

type PerRound<T> = [T, T, T];

export interface DuelFacts {
  createdAt: number;
  /** When seat B was taken; null while a link or random duel waits for its second player. */
  bJoinedAt: number | null;
  /** When each round's category was picked; null until then. */
  openedAt: PerRound<number | null>;
  /** When each side finished each round (every question answered); null until then. */
  finishedAt: Record<DuelSide, PerRound<number | null>>;
  /** Whether each side has answered anything yet. */
  started: Record<DuelSide, boolean>;
}

export type DuelStep =
  /** Play `round` now; it has been playable since `since`, and must be finished by `deadline`. */
  | { kind: 'play'; round: DuelRound; since: number; deadline: number }
  /** Pick `round`'s category now; the game picks one at `autoPickAt`. */
  | { kind: 'pick'; round: DuelRound; since: number; autoPickAt: number }
  /** Waiting: for the other to pick `round`, or for someone to take seat B. */
  | { kind: 'wait'; for: 'pick' | 'join'; round: DuelRound }
  /** Every round played; waiting for the other to finish. */
  | { kind: 'done' };

export interface DuelTimes {
  roundMs?: number;
  pickMs?: number;
}

const other = (side: DuelSide): DuelSide => (side === 'a' ? 'b' : 'a');

/** What `side` should do next in the rounds. */
export function stepFor(facts: DuelFacts, side: DuelSide, times: DuelTimes = {}): DuelStep {
  const roundMs = times.roundMs ?? ROUND_MS;
  const pickMs = times.pickMs ?? AUTO_PICK_MS;
  const joined = side === 'a' ? facts.createdAt : facts.bJoinedAt;
  if (joined === null) return { kind: 'wait', for: 'join', round: 1 };
  const done = facts.finishedAt[side];
  const index = done.findIndex((t) => t === null);
  if (index === -1) return { kind: 'done' };
  const round = (index + 1) as DuelRound;
  const ready = index === 0 ? joined : done[index - 1]!;
  const opened = facts.openedAt[index];
  if (opened !== null && opened !== undefined) {
    const since = Math.max(ready, opened);
    return { kind: 'play', round, since, deadline: since + roundMs };
  }
  if (categoryPicker(round) === side)
    return { kind: 'pick', round, since: ready, autoPickAt: ready + pickMs };
  return { kind: 'wait', for: 'pick', round };
}

export interface DuelPlan {
  a: DuelStep;
  b: DuelStep;
  /** Both played every round: the scores decide, or a tie-break. */
  allPlayed: boolean;
  /** The next moment something is due: a pick to make, a player out of time, an invite to close. */
  dueAt: number | null;
}

export function planDuel(facts: DuelFacts, times: DuelTimes = {}): DuelPlan {
  const roundMs = times.roundMs ?? ROUND_MS;
  const a = stepFor(facts, 'a', times);
  const b = stepFor(facts, 'b', times);
  const due: number[] = [];
  for (const step of [a, b]) {
    if (step.kind === 'play') due.push(step.deadline);
    if (step.kind === 'pick') due.push(step.autoPickAt);
  }
  // A link nobody took, or a random duel nobody (not even the Sabi Bot) joined: it closes.
  if (facts.bJoinedAt === null) due.push((facts.openedAt[0] ?? facts.createdAt) + roundMs);
  return {
    a,
    b,
    allPlayed: a.kind === 'done' && b.kind === 'done',
    dueAt: due.length > 0 ? Math.min(...due) : null,
  };
}

export type DueAction =
  /** A pick ran out of time: pick `round`'s category for `side`. */
  | { kind: 'auto_pick'; side: DuelSide; round: DuelRound }
  /**
   * Time ran out on the rounds: `winner` takes it by forfeit, or nobody (null) and the duel is
   * cancelled, when the one out of time never played, both ran out, or nobody joined.
   */
  | { kind: 'time_up'; winner: DuelSide | null }
  | null;

/** What to do now, if anything is due (picks first: they never end a duel). */
export function dueAction(facts: DuelFacts, now: number, times: DuelTimes = {}): DueAction {
  const roundMs = times.roundMs ?? ROUND_MS;
  const plan = planDuel(facts, times);
  for (const side of ['a', 'b'] as const) {
    const step = plan[side];
    if (step.kind === 'pick' && step.autoPickAt <= now) return { kind: 'auto_pick', side, round: step.round };
  }
  if (facts.bJoinedAt === null) {
    return (facts.openedAt[0] ?? facts.createdAt) + roundMs <= now ? { kind: 'time_up', winner: null } : null;
  }
  const late = (['a', 'b'] as const).filter((side) => {
    const step = plan[side];
    return step.kind === 'play' && step.deadline <= now;
  });
  if (late.length === 0) return null;
  if (late.length === 2) return { kind: 'time_up', winner: null };
  const out = late[0]!;
  const winner = other(out);
  // A challenge ignored, or a duel the other never played in: nobody to award it to.
  if ((out === 'b' && !facts.started.b) || !facts.started[winner]) return { kind: 'time_up', winner: null };
  return { kind: 'time_up', winner };
}

export interface TiebreakGuess {
  guess: number;
  elapsedMs: number;
}

/** Closest-number tie-break (GDD §2.1): closest guess wins, then the faster answer. */
export function resolveTiebreak(answer: number, a: TiebreakGuess, b: TiebreakGuess): DuelSide | null {
  const da = Math.abs(a.guess - answer);
  const db = Math.abs(b.guess - answer);
  if (da !== db) return da < db ? 'a' : 'b';
  if (a.elapsedMs !== b.elapsedMs) return a.elapsedMs < b.elapsedMs ? 'a' : 'b';
  return null;
}
