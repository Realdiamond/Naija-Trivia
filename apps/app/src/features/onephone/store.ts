/**
 * One phone on this device (the owner's ask of 8 Nov 2026): the teams and choices last used for
 * each game, the word cards and quiz questions kept for playing with no network, and the game
 * being played, so leaving the app mid-game picks up where it was. Cleared on sign-out.
 */
import { create } from 'zustand';
import {
  QUIZ_SECONDS,
  QUIZ_TURNS,
  WORD_SECONDS,
  WORD_TURNS,
  type OnePhoneGame,
  type OnePhoneState,
  type OnePhoneTeam,
} from '@sheyyousabi/game-rules';
import {
  routes,
  type OnePhoneCardsResponse,
  type OnePhoneGameResponse,
  type OnePhoneQuizResponse,
  type PracticeQuestion,
  type WordCard,
} from '@sheyyousabi/shared-types';
import { api } from '../../api';
import { storage } from '../../platform/storage';

const KEY = 'sheyyousabi.onephone';

export interface OnePhoneChoices {
  teams: OnePhoneTeam[];
  /** Empty: every category. */
  categories: string[];
  seconds: number;
  turnsPerTeam: number;
}

/** The game being played, with what it plays: its cards or questions travel with it. */
export interface CurrentGame {
  /** Made here, sent with the result so it is paid once. */
  id: string;
  state: OnePhoneState;
  cards: Record<string, WordCard>;
  questions: Record<string, PracticeQuestion>;
  categories: string[];
  startedAt: string;
  /** Quiz: each question's option order, shuffled once. */
  orders: Record<string, number[]>;
  /** When the running turn's time is up (ms), or how much was left when paused. */
  deadline?: number | null;
  pausedLeft?: number | null;
  /** What the server said for the finished game (its XP), once sent. */
  sent?: OnePhoneGameResponse | null;
}

interface Saved {
  choices: Partial<Record<OnePhoneGame, OnePhoneChoices>>;
  cards: WordCard[];
  /** When the cards were last loaded. */
  cardsAt: string | null;
  game: CurrentGame | null;
}

export const useOnePhone = create<Saved & { loaded: boolean }>(() => ({
  loaded: false,
  choices: {},
  cards: [],
  cardsAt: null,
  game: null,
}));

function persist(): void {
  const { choices, cards, cardsAt, game } = useOnePhone.getState();
  void storage.setItem(KEY, JSON.stringify({ choices, cards, cardsAt, game } satisfies Saved));
}

export async function loadOnePhone(): Promise<void> {
  if (useOnePhone.getState().loaded) return;
  try {
    const raw = await storage.getItem(KEY);
    const saved = raw ? (JSON.parse(raw) as Partial<Saved>) : {};
    useOnePhone.setState({
      loaded: true,
      choices: saved.choices ?? {},
      cards: saved.cards ?? [],
      cardsAt: saved.cardsAt ?? null,
      game: saved.game ?? null,
    });
  } catch {
    useOnePhone.setState({ loaded: true });
  }
}

export const DEFAULT_TEAMS: OnePhoneTeam[] = [
  { name: 'Team Green', players: [] },
  { name: 'Team White', players: [] },
];

export function choicesFor(game: OnePhoneGame): OnePhoneChoices {
  const saved = useOnePhone.getState().choices[game];
  const quiz = game === 'quiz';
  return {
    teams: saved?.teams.length ? saved.teams : DEFAULT_TEAMS,
    categories: saved?.categories ?? [],
    seconds: saved?.seconds ?? (quiz ? QUIZ_SECONDS[1] : WORD_SECONDS[1]),
    turnsPerTeam: saved?.turnsPerTeam ?? (quiz ? QUIZ_TURNS[1] : WORD_TURNS[1]),
  };
}

export function saveChoices(game: OnePhoneGame, choices: OnePhoneChoices): void {
  useOnePhone.setState((s) => ({ choices: { ...s.choices, [game]: choices } }));
  persist();
}

/** The word cards: fresh from the server when it answers, else the ones kept here. */
export async function refreshCards(): Promise<WordCard[]> {
  try {
    const { cards } = await api.get<OnePhoneCardsResponse>(routes.onePhoneCards());
    useOnePhone.setState({ cards, cardsAt: new Date().toISOString() });
    persist();
    return cards;
  } catch {
    return useOnePhone.getState().cards;
  }
}

/** The quiz's questions for these categories (a set from the server; it needs the network). */
export async function quizQuestions(categories: string[]): Promise<PracticeQuestion[]> {
  const { questions } = await api.get<OnePhoneQuizResponse>(routes.onePhoneQuiz(categories));
  return questions;
}

export function setGame(game: CurrentGame | null): void {
  useOnePhone.setState({ game });
  persist();
}

/** A move of the game, with the clock: a turn that starts gets its deadline, one that ends loses it. */
export function updateGame(
  change: (state: OnePhoneState) => OnePhoneState,
  clock?: Pick<CurrentGame, 'deadline' | 'pausedLeft'>,
): void {
  const game = useOnePhone.getState().game;
  if (!game) return;
  const state = change(game.state);
  if (state === game.state && !clock) return;
  setGame({ ...game, ...clock, state });
}

export function patchGame(change: Partial<CurrentGame>): void {
  const game = useOnePhone.getState().game;
  if (game) setGame({ ...game, ...change });
}

export async function forgetOnePhone(): Promise<void> {
  useOnePhone.setState({ choices: {}, cards: [], cardsAt: null, game: null });
  await storage.removeItem(KEY);
}
