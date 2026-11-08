import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  applyDuelEvent,
  AUTO_PICK_MS,
  categoryPicker,
  dueAction,
  DuelTransitionError,
  NEW_DUEL,
  planDuel,
  resolveTiebreak,
  ROUND_MS,
  stepFor,
  type DuelEvent,
  type DuelFacts,
  type DuelSnapshot,
} from '../src/duel';

const H = 3_600_000;
const joined: DuelSnapshot = { ...NEW_DUEL, opponentJoined: true };

function run(events: DuelEvent[], start: DuelSnapshot = joined): DuelSnapshot {
  return events.reduce(applyDuelEvent, start);
}

/** A friend duel started at 0: B is seated from the start. */
function facts(over: Partial<DuelFacts> = {}): DuelFacts {
  return {
    createdAt: 0,
    bJoinedAt: 0,
    openedAt: [null, null, null],
    finishedAt: { a: [null, null, null], b: [null, null, null] },
    started: { a: false, b: false },
    ...over,
  };
}

describe('duel events', () => {
  it('opens on round 1, then the scores decide once both played every round', () => {
    const playing = run([{ type: 'opened' }]);
    expect(playing.state).toBe('playing');
    expect(applyDuelEvent(playing, { type: 'all_played', scoreA: 1400, scoreB: 1300 })).toMatchObject({
      state: 'complete',
      winner: 'a',
      scoreA: 1400,
      scoreB: 1300,
    });
    expect([categoryPicker(1), categoryPicker(2), categoryPicker(3)]).toEqual(['a', 'b', 'a']);
  });

  it('goes to a tie-break on equal scores, ended by the closest guess, a draw or time', () => {
    const tied = run([{ type: 'opened' }, { type: 'all_played', scoreA: 900, scoreB: 900 }]);
    expect(tied.state).toBe('tiebreak');
    expect(applyDuelEvent(tied, { type: 'tiebreak_resolved', winner: 'b' })).toMatchObject({
      state: 'complete',
      winner: 'b',
    });
    expect(applyDuelEvent(tied, { type: 'tiebreak_resolved', winner: null })).toMatchObject({
      state: 'complete',
      winner: null,
    });
    expect(applyDuelEvent(tied, { type: 'expired', tiebreakAnswered: 'b' })).toMatchObject({
      state: 'forfeit',
      winner: 'b',
    });
    expect(applyDuelEvent(tied, { type: 'expired', tiebreakAnswered: null })).toMatchObject({
      state: 'complete',
      winner: null,
    });
  });

  it('a timeout gives the win by forfeit, or cancels when there is nobody to give it to', () => {
    const playing = run([{ type: 'opened' }]);
    expect(
      applyDuelEvent(playing, { type: 'timed_out', winner: 'a', scoreA: 400, scoreB: 200 }),
    ).toMatchObject({ state: 'forfeit', winner: 'a', scoreA: 400 });
    expect(applyDuelEvent(playing, { type: 'timed_out', winner: null, scoreA: 0, scoreB: 0 }).state).toBe(
      'cancelled',
    );
    // A link nobody took.
    const link = run([{ type: 'opened' }], NEW_DUEL);
    expect(applyDuelEvent(link, { type: 'timed_out', winner: 'a', scoreA: 400, scoreB: 0 }).state).toBe(
      'cancelled',
    );
  });

  it('declines and cancels only while the rounds are on', () => {
    expect(run([{ type: 'opened' }, { type: 'declined' }]).state).toBe('declined');
    const tied = run([{ type: 'opened' }, { type: 'all_played', scoreA: 1, scoreB: 1 }]);
    expect(() => applyDuelEvent(tied, { type: 'cancelled' })).toThrow(DuelTransitionError);
    expect(() => run([{ type: 'opened' }, { type: 'opened' }])).toThrow(DuelTransitionError);
    expect(() => applyDuelEvent(NEW_DUEL, { type: 'all_played', scoreA: 1, scoreB: 0 })).toThrow(
      DuelTransitionError,
    );
  });

  it('never leaves a finished duel, and a draw only comes from level scores', () => {
    const event = fc.oneof(
      fc.record({
        type: fc.constant('all_played' as const),
        scoreA: fc.integer({ min: 0, max: 3000 }),
        scoreB: fc.integer({ min: 0, max: 3000 }),
      }),
      fc.record({
        type: fc.constant('timed_out' as const),
        winner: fc.constantFrom('a' as const, 'b' as const, null),
        scoreA: fc.integer({ min: 0, max: 3000 }),
        scoreB: fc.integer({ min: 0, max: 3000 }),
      }),
      fc.constantFrom<DuelEvent>(
        { type: 'opponent_joined' },
        { type: 'opened' },
        { type: 'declined' },
        { type: 'cancelled' },
        { type: 'tiebreak_resolved', winner: 'a' },
        { type: 'tiebreak_resolved', winner: null },
        { type: 'expired', tiebreakAnswered: 'b' },
      ),
    );
    fc.assert(
      fc.property(fc.array(event, { maxLength: 30 }), (events) => {
        let duel = NEW_DUEL;
        let finished = false;
        for (const e of events) {
          const before = duel;
          try {
            duel = applyDuelEvent(duel, e);
          } catch (err) {
            expect(err).toBeInstanceOf(DuelTransitionError);
            continue;
          }
          if (finished) expect(duel).toEqual(before);
          finished = ['complete', 'forfeit', 'declined', 'cancelled'].includes(duel.state);
          if (duel.state === 'forfeit') expect(duel.winner).not.toBeNull();
          if (duel.state === 'complete' && duel.winner === null && e.type === 'all_played')
            expect(duel.scoreA).toBe(duel.scoreB);
        }
      }),
    );
  });
});

describe('both playing at the same time', () => {
  it('starts with A picking round 1; once picked, both play it at once', () => {
    const start = facts();
    expect(stepFor(start, 'a')).toEqual({ kind: 'pick', round: 1, since: 0, autoPickAt: AUTO_PICK_MS });
    expect(stepFor(start, 'b')).toEqual({ kind: 'wait', for: 'pick', round: 1 });

    const open = facts({ openedAt: [10, null, null] });
    expect(stepFor(open, 'a')).toEqual({ kind: 'play', round: 1, since: 10, deadline: 10 + ROUND_MS });
    expect(stepFor(open, 'b')).toEqual({ kind: 'play', round: 1, since: 10, deadline: 10 + ROUND_MS });
  });

  it('round 2 is B’s pick on finishing round 1; A, done first, waits only for that pick', () => {
    const aDone = facts({
      openedAt: [10, null, null],
      finishedAt: { a: [2 * H, null, null], b: [null, null, null] },
      started: { a: true, b: true },
    });
    expect(stepFor(aDone, 'a')).toEqual({ kind: 'wait', for: 'pick', round: 2 });
    expect(stepFor(aDone, 'b')).toMatchObject({ kind: 'play', round: 1 });

    const bPicks = facts({
      openedAt: [10, null, null],
      finishedAt: { a: [2 * H, null, null], b: [3 * H, null, null] },
    });
    expect(stepFor(bPicks, 'b')).toEqual({
      kind: 'pick',
      round: 2,
      since: 3 * H,
      autoPickAt: 3 * H + AUTO_PICK_MS,
    });

    const r2 = facts({
      openedAt: [10, 3 * H + 60_000, null],
      finishedAt: { a: [2 * H, null, null], b: [3 * H, null, null] },
    });
    expect(stepFor(r2, 'a')).toMatchObject({ kind: 'play', round: 2, since: 3 * H + 60_000 });
    expect(stepFor(r2, 'b')).toMatchObject({ kind: 'play', round: 2, since: 3 * H + 60_000 });
  });

  it('gives each player 24 hours from when they could start the round', () => {
    // Round 2 opened early (B was quick); A only finishes round 1 later: A's clock starts then.
    const lateA = facts({
      openedAt: [0, H, null],
      finishedAt: { a: [20 * H, null, null], b: [H, null, null] },
    });
    expect(stepFor(lateA, 'a')).toMatchObject({ kind: 'play', round: 2, since: 20 * H, deadline: 44 * H });
    expect(stepFor(lateA, 'b')).toMatchObject({ kind: 'play', round: 2, since: H, deadline: 25 * H });
    expect(planDuel(lateA).dueAt).toBe(25 * H);
  });

  it('is all played once both finished every round', () => {
    const done = facts({
      openedAt: [0, H, 2 * H],
      finishedAt: { a: [H, 2 * H, 3 * H], b: [H, 2 * H, 4 * H] },
    });
    expect(planDuel(done)).toMatchObject({ allPlayed: true, dueAt: null, a: { kind: 'done' } });
    const oneLeft = facts({
      openedAt: [0, H, 2 * H],
      finishedAt: { a: [H, 2 * H, 3 * H], b: [H, 2 * H, null] },
    });
    expect(planDuel(oneLeft)).toMatchObject({
      allPlayed: false,
      a: { kind: 'done' },
      b: { kind: 'play', round: 3 },
    });
  });

  it('waits for someone to take seat B of a link or random duel, and closes it after 24 hours', () => {
    const link = facts({ bJoinedAt: null, openedAt: [5, null, null], started: { a: true, b: false } });
    expect(stepFor(link, 'b')).toEqual({ kind: 'wait', for: 'join', round: 1 });
    expect(planDuel(link).dueAt).toBe(5 + ROUND_MS);
    expect(dueAction(link, 5 + ROUND_MS - 1)).toBeNull();
    expect(dueAction(link, 5 + ROUND_MS)).toEqual({ kind: 'time_up', winner: null });
    // Played or not by A, nobody took it within 24 hours: it closes, with no winner.
    const played = facts({
      bJoinedAt: null,
      openedAt: [5, null, null],
      finishedAt: { a: [H, null, null], b: [null, null, null] },
      started: { a: true, b: false },
    });
    expect(dueAction(played, 5 + ROUND_MS - 1)).toBeNull();
    expect(dueAction(played, 5 + ROUND_MS)).toEqual({ kind: 'time_up', winner: null });
    // Joining later gives B a full 24 hours from then.
    expect(stepFor({ ...played, bJoinedAt: 10 * H }, 'b')).toMatchObject({ since: 10 * H, deadline: 34 * H });
  });

  it('picks a category after an hour for whoever did not', () => {
    const slow = facts({
      openedAt: [0, null, null],
      finishedAt: { a: [H, null, null], b: [2 * H, null, null] },
      started: { a: true, b: true },
    });
    expect(dueAction(slow, 2 * H + AUTO_PICK_MS - 1)).toBeNull();
    expect(dueAction(slow, 2 * H + AUTO_PICK_MS)).toEqual({ kind: 'auto_pick', side: 'b', round: 2 });
    expect(dueAction(facts(), AUTO_PICK_MS)).toEqual({ kind: 'auto_pick', side: 'a', round: 1 });
  });

  it('ends on time: a forfeit for the one out of time, or nobody when it never really started', () => {
    const open = { openedAt: [0, null, null] as [number, null, null] };
    // Both played; B stops: A wins.
    const bStops = facts({
      ...open,
      openedAt: [0, H, null],
      finishedAt: { a: [H, null, null], b: [H, null, null] },
      started: { a: true, b: true },
    });
    expect(dueAction(bStops, H + ROUND_MS)).toEqual({ kind: 'time_up', winner: null }); // both late
    const aDoneR2 = facts({
      openedAt: [0, H, null],
      finishedAt: { a: [H, 2 * H, null], b: [H, null, null] },
      started: { a: true, b: true },
    });
    // A has picked nothing yet for round 3 (auto-pick first), so make round 3 open.
    const r3 = { ...aDoneR2, openedAt: [0, H, 2 * H] as [number, number, number] };
    expect(dueAction(r3, H + ROUND_MS)).toEqual({ kind: 'time_up', winner: 'a' });
    // A friend who ignored the challenge: cancelled, nobody wins.
    const ignored = facts({
      ...open,
      finishedAt: { a: [H, null, null], b: [null, null, null] },
      started: { a: true, b: false },
    });
    expect(dueAction(ignored, ROUND_MS)).toEqual({ kind: 'time_up', winner: null });
    // The challenger played nothing and B played: B wins.
    const aGone = facts({
      ...open,
      finishedAt: { a: [null, null, null], b: [H, null, null] },
      started: { a: false, b: true },
    });
    expect(
      dueAction(
        { ...aGone, finishedAt: { a: [null, null, null], b: [H, null, null] } },
        ROUND_MS + H + AUTO_PICK_MS,
      ),
    ).toEqual({
      kind: 'auto_pick',
      side: 'b',
      round: 2,
    });
    const aGoneR2 = { ...aGone, openedAt: [0, H, null] as [number, number, null] };
    expect(dueAction(aGoneR2, ROUND_MS)).toEqual({ kind: 'time_up', winner: 'b' });
  });
});

describe('resolveTiebreak', () => {
  it('prefers the closest guess, then the faster answer', () => {
    expect(resolveTiebreak(1992, { guess: 1990, elapsedMs: 9000 }, { guess: 1995, elapsedMs: 2000 })).toBe(
      'a',
    );
    expect(resolveTiebreak(36, { guess: 34, elapsedMs: 5000 }, { guess: 38, elapsedMs: 4000 })).toBe('b');
    expect(resolveTiebreak(36, { guess: 36, elapsedMs: 4000 }, { guess: 36, elapsedMs: 4000 })).toBeNull();
  });
});
