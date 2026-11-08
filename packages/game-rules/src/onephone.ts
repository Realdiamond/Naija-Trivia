/**
 * One phone (the owner's ask of 8 Nov 2026): a party game played on a single phone passed round
 * the room. Two to four teams take turns:
 *
 * - Yarn Am: one player explains a word to their team without saying it or its three banned
 *   words. Show Am: they act it, no talking. Each card is correct (+1), passed (0) or a foul (0,
 *   a banned word said) until the turn's time is up. The explainer changes every turn.
 * - Pass the Phone Quiz: one of our questions per turn, answered by the team together. Right is
 *   +100; wrong (or out of time) and the next team may steal it for +50.
 *
 * Pure functions over a plain state, so the app can keep it, save it and test it; the server
 * only sees the finished game (teams and scores) to pay the phone owner's XP.
 */

export type OnePhoneGame = 'yarn' | 'show' | 'quiz';

export const ONE_PHONE_TEAMS = { min: 2, max: 4 } as const;
export const ONE_PHONE_TEAM_NAME_MAX = 20;
export const ONE_PHONE_PLAYER_NAME_MAX = 16;
export const ONE_PHONE_PLAYERS_MAX = 8;
/** Seconds per turn in the word games, and per question in the quiz. */
export const WORD_SECONDS = [45, 60, 90] as const;
export const QUIZ_SECONDS = [15, 20, 30] as const;
/** Turns per team in the word games; questions per team in the quiz. */
export const WORD_TURNS = [2, 3, 5] as const;
export const QUIZ_TURNS = [3, 5, 10] as const;
export const QUIZ_POINTS = 100;
export const STEAL_POINTS = 50;
/** A finished game pays XP from this many turns in all, so a quick tap-through doesn't. */
export const ONE_PHONE_XP_MIN_TURNS = 4;

export type CardOutcome = 'correct' | 'pass' | 'foul';

export interface OnePhoneTeam {
  name: string;
  /** Optional: the explainers take turns in this order; none means "someone from the team". */
  players: string[];
}

export interface OnePhoneSetup {
  game: OnePhoneGame;
  teams: OnePhoneTeam[];
  /** Turns (word games) or questions (quiz) per team. */
  turnsPerTeam: number;
  seconds: number;
}

/** A card played in a turn, and how it went. */
export interface CardPlay {
  turn: number;
  team: number;
  player: string | null;
  card: string;
  outcome: CardOutcome;
}

/** A quiz question, and how it went. */
export interface QuestionPlay {
  turn: number;
  team: number;
  question: string;
  /** The option the team chose (canonical index), null when time ran out. */
  choice: number | null;
  correct: boolean;
  /** The team that tried to steal it, and whether they got it. */
  steal: { team: number; choice: number | null; correct: boolean } | null;
}

export type OnePhonePhase =
  /** "Give the phone to …": the next turn hasn't started. */
  | 'handover'
  /** The clock is running: cards, or a question. */
  | 'turn'
  /** Quiz: the team got it wrong, the next team may steal. */
  | 'steal'
  /** After a turn: the cards (word games) or the answer (quiz). */
  | 'summary'
  | 'done';

export interface OnePhoneState extends OnePhoneSetup {
  phase: OnePhonePhase;
  /** 0-based, across all teams: team = turn % teams. */
  turn: number;
  /** Card ids (word games) or question ids (quiz), in the order they come up. */
  deck: string[];
  /** The next card or question in `deck`. */
  next: number;
  cards: CardPlay[];
  questions: QuestionPlay[];
}

export function totalTurns(s: OnePhoneSetup): number {
  return s.teams.length * s.turnsPerTeam;
}

export function teamOf(s: Pick<OnePhoneState, 'teams' | 'turn'>): number {
  return s.turn % s.teams.length;
}

/** Who explains this turn: the team's players in turn, or null when the team named nobody. */
export function explainerOf(s: Pick<OnePhoneState, 'teams' | 'turn'>): string | null {
  const team = s.teams[teamOf(s)]!;
  if (team.players.length === 0) return null;
  const round = Math.floor(s.turn / s.teams.length);
  return team.players[round % team.players.length]!;
}

/** The team that may steal a quiz question: the next one round. */
export function stealerOf(s: Pick<OnePhoneState, 'teams' | 'turn'>): number {
  return (teamOf(s) + 1) % s.teams.length;
}

/** A setup with its names tidied: trimmed, blanks dropped, at most the allowed lengths. */
export function cleanSetup(setup: OnePhoneSetup): OnePhoneSetup {
  return {
    ...setup,
    teams: setup.teams.map((t, i) => ({
      name: t.name.trim().slice(0, ONE_PHONE_TEAM_NAME_MAX) || `Team ${i + 1}`,
      players: t.players
        .map((p) => p.trim().slice(0, ONE_PHONE_PLAYER_NAME_MAX))
        .filter(Boolean)
        .slice(0, ONE_PHONE_PLAYERS_MAX),
    })),
  };
}

/** Why a setup can't start yet, or null. */
export function setupProblem(setup: OnePhoneSetup, deckSize: number): 'teams' | 'cards' | null {
  if (setup.teams.length < ONE_PHONE_TEAMS.min || setup.teams.length > ONE_PHONE_TEAMS.max) return 'teams';
  // The quiz needs a question for every turn; the word games at least a turn's worth.
  const needed = setup.game === 'quiz' ? totalTurns(setup) : Math.max(10, setup.teams.length * 4);
  return deckSize < needed ? 'cards' : null;
}

/** A Fisher–Yates shuffle with the given random source (Math.random in the app). */
export function shuffled<T>(items: readonly T[], random: () => number = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

export function startGame(
  setup: OnePhoneSetup,
  deck: readonly string[],
  random?: () => number,
): OnePhoneState {
  return {
    ...cleanSetup(setup),
    phase: 'handover',
    turn: 0,
    deck: shuffled(deck, random),
    next: 0,
    cards: [],
    questions: [],
  };
}

/** The card or question on screen; a word game that runs out of cards starts the deck again. */
export function current(s: OnePhoneState): string | null {
  if (s.deck.length === 0) return null;
  return s.deck[s.next % s.deck.length]!;
}

/** "I'm ready": the turn's clock starts. */
export function beginTurn(s: OnePhoneState): OnePhoneState {
  return s.phase === 'handover' ? { ...s, phase: 'turn' } : s;
}

/** Word games: how the card on screen went; the next card comes up. */
export function markCard(s: OnePhoneState, outcome: CardOutcome): OnePhoneState {
  const card = current(s);
  if (s.phase !== 'turn' || s.game === 'quiz' || card === null) return s;
  return {
    ...s,
    next: s.next + 1,
    cards: [...s.cards, { turn: s.turn, team: teamOf(s), player: explainerOf(s), card, outcome }],
  };
}

/** Word games: time is up (or the explainer stopped). */
export function endTurn(s: OnePhoneState): OnePhoneState {
  return s.phase === 'turn' && s.game !== 'quiz' ? { ...s, phase: 'summary' } : s;
}

/** Word games, after a turn: the team argued, and a card's outcome changes. */
export function changeCard(s: OnePhoneState, index: number, outcome: CardOutcome): OnePhoneState {
  const play = s.cards[index];
  if (s.phase !== 'summary' || !play || play.turn !== s.turn) return s;
  const cards = [...s.cards];
  cards[index] = { ...play, outcome };
  return { ...s, cards };
}

/** Quiz: the team's answer (canonical index), or null when time ran out. */
export function answer(s: OnePhoneState, choice: number | null, correctIndex: number): OnePhoneState {
  const question = current(s);
  if (s.phase !== 'turn' || s.game !== 'quiz' || question === null) return s;
  const correct = choice === correctIndex;
  return {
    ...s,
    phase: correct ? 'summary' : 'steal',
    next: s.next + 1,
    questions: [...s.questions, { turn: s.turn, team: teamOf(s), question, choice, correct, steal: null }],
  };
}

/** Quiz: the next team tries to steal it (a choice), or lets it go (undefined). */
export function steal(
  s: OnePhoneState,
  choice: number | null | undefined,
  correctIndex: number,
): OnePhoneState {
  if (s.phase !== 'steal') return s;
  const questions = [...s.questions];
  const last = questions[questions.length - 1]!;
  if (choice !== undefined) {
    questions[questions.length - 1] = {
      ...last,
      steal: { team: stealerOf(s), choice, correct: choice === correctIndex },
    };
  }
  return { ...s, phase: 'summary', questions };
}

/** On to the next team's turn, or the end. */
export function nextTurn(s: OnePhoneState): OnePhoneState {
  if (s.phase !== 'summary') return s;
  const turn = s.turn + 1;
  return turn >= totalTurns(s) ? { ...s, turn, phase: 'done' } : { ...s, turn, phase: 'handover' };
}

/** Each team's score so far. */
export function scores(s: Pick<OnePhoneState, 'teams' | 'cards' | 'questions'>): number[] {
  const out = s.teams.map(() => 0);
  for (const c of s.cards) if (c.outcome === 'correct') out[c.team]! += 1;
  for (const q of s.questions) {
    if (q.correct) out[q.team]! += QUIZ_POINTS;
    if (q.steal?.correct) out[q.steal.team]! += STEAL_POINTS;
  }
  return out;
}

/** The cards of the turn just played (for its summary), with their index in `cards`. */
export function turnCards(s: OnePhoneState): Array<CardPlay & { index: number }> {
  return s.cards.flatMap((c, index) => (c.turn === s.turn ? [{ ...c, index }] : []));
}

/** The winning teams (more than one on a draw). */
export function winners(s: Pick<OnePhoneState, 'teams' | 'cards' | 'questions'>): number[] {
  const all = scores(s);
  const best = Math.max(...all);
  return all.flatMap((score, i) => (score === best ? [i] : []));
}

/** Word games: the player with the most cards right, if anyone named got one. */
export function starOf(
  s: Pick<OnePhoneState, 'cards'>,
): { player: string; team: number; correct: number } | null {
  const count = new Map<string, { player: string; team: number; correct: number }>();
  for (const c of s.cards) {
    if (c.outcome !== 'correct' || c.player === null) continue;
    const key = `${c.team}:${c.player}`;
    const entry = count.get(key) ?? { player: c.player, team: c.team, correct: 0 };
    entry.correct += 1;
    count.set(key, entry);
  }
  let star: { player: string; team: number; correct: number } | null = null;
  for (const e of count.values()) if (!star || e.correct > star.correct) star = e;
  return star;
}
