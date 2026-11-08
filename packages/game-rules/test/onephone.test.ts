import { describe, expect, it } from 'vitest';
import {
  answer,
  beginTurn,
  changeCard,
  cleanSetup,
  current,
  endTurn,
  explainerOf,
  markCard,
  nextTurn,
  scores,
  setupProblem,
  starOf,
  startGame,
  steal,
  teamOf,
  turnCards,
  winners,
  type OnePhoneSetup,
} from '../src/onephone';

const noShuffle = () => 0.999999;

const words: OnePhoneSetup = {
  game: 'yarn',
  teams: [
    { name: 'Team Green', players: ['Ada', 'Tunde'] },
    { name: 'Team White', players: ['Bisi'] },
  ],
  turnsPerTeam: 2,
  seconds: 60,
};

describe('One phone: the word games', () => {
  it('takes turns team by team, each team’s explainers in turn, and scores the cards right', () => {
    let s = startGame(words, ['a', 'b', 'c', 'd', 'e', 'f'], noShuffle);
    expect(s.deck).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
    expect([s.phase, teamOf(s), explainerOf(s)]).toEqual(['handover', 0, 'Ada']);
    // Nothing counts before the clock starts.
    expect(markCard(s, 'correct')).toBe(s);

    s = beginTurn(s);
    expect(current(s)).toBe('a');
    s = markCard(s, 'correct');
    s = markCard(s, 'pass');
    s = markCard(s, 'foul');
    s = markCard(s, 'correct');
    s = endTurn(s);
    expect(s.phase).toBe('summary');
    expect(turnCards(s).map((c) => [c.card, c.outcome])).toEqual([
      ['a', 'correct'],
      ['b', 'pass'],
      ['c', 'foul'],
      ['d', 'correct'],
    ]);
    // The team argued: "b" was right after all.
    s = changeCard(s, 1, 'correct');
    expect(scores(s)).toEqual([3, 0]);

    s = nextTurn(s);
    expect([s.phase, teamOf(s), explainerOf(s)]).toEqual(['handover', 1, 'Bisi']);
    s = endTurn(markCard(beginTurn(s), 'correct'));
    // Cards from an earlier turn can't be changed any more.
    expect(changeCard(s, 0, 'pass')).toBe(s);
    s = nextTurn(s);
    expect(explainerOf(s)).toBe('Tunde');
    // The deck starts again when it runs out.
    s = beginTurn(s);
    expect(current(s)).toBe('f');
    s = markCard(s, 'correct');
    expect(current(s)).toBe('a');
    s = nextTurn(endTurn(s));
    s = nextTurn(endTurn(beginTurn(s)));
    expect(s.phase).toBe('done');
    expect(scores(s)).toEqual([4, 1]);
    expect(winners(s)).toEqual([0]);
    expect(starOf(s)).toEqual({ player: 'Ada', team: 0, correct: 3 });
  });

  it('names a team that named nobody, and has no star then', () => {
    const s = startGame(
      {
        ...words,
        teams: [
          { name: '  ', players: [] },
          { name: 'Lions', players: [' '] },
        ],
      },
      ['a'],
    );
    expect(s.teams.map((t) => t.name)).toEqual(['Team 1', 'Lions']);
    expect(explainerOf(s)).toBeNull();
    const done = markCard(beginTurn(s), 'correct');
    expect(starOf(done)).toBeNull();
    expect(scores(done)).toEqual([1, 0]);
  });

  it('needs two to four teams, and enough cards', () => {
    expect(setupProblem(words, 30)).toBeNull();
    expect(setupProblem({ ...words, teams: [words.teams[0]!] }, 30)).toBe('teams');
    expect(setupProblem(words, 5)).toBe('cards');
    expect(
      cleanSetup({ ...words, teams: [{ name: 'x'.repeat(40), players: ['y'.repeat(30)] }] }).teams,
    ).toEqual([{ name: 'x'.repeat(20), players: ['y'.repeat(16)] }]);
  });
});

describe('One phone: Pass the Phone Quiz', () => {
  const quiz: OnePhoneSetup = { ...words, game: 'quiz', turnsPerTeam: 2, seconds: 20 };

  it('gives 100 for a right answer, and 50 to the next team for a steal', () => {
    let s = startGame(quiz, ['q1', 'q2', 'q3', 'q4'], noShuffle);
    expect(setupProblem(quiz, 3)).toBe('cards');

    s = answer(beginTurn(s), 2, 2);
    expect(s.phase).toBe('summary');
    s = nextTurn(s);
    // Team White gets it wrong; Team Green steals it.
    s = answer(beginTurn(s), 0, 1);
    expect(s.phase).toBe('steal');
    s = steal(s, 1, 1);
    expect(s.questions[1]!.steal).toEqual({ team: 0, choice: 1, correct: true });
    s = nextTurn(s);
    // Out of time, and nobody steals.
    s = steal(answer(beginTurn(s), null, 3), undefined, 3);
    expect(s.questions[2]!.steal).toBeNull();
    s = nextTurn(s);
    s = nextTurn(answer(beginTurn(s), 0, 0));
    expect(s.phase).toBe('done');
    expect(scores(s)).toEqual([150, 100]);
    expect(winners(s)).toEqual([0]);
  });

  it('says it is a draw when the top scores match', () => {
    let s = startGame({ ...quiz, turnsPerTeam: 1 }, ['q1', 'q2'], noShuffle);
    s = nextTurn(answer(beginTurn(s), 0, 0));
    s = nextTurn(answer(beginTurn(s), 0, 0));
    expect(winners(s)).toEqual([0, 1]);
  });
});
