/** One phone (the owner's ask of 8 Nov 2026): word cards, the quiz's questions, a finished game. */
import { z } from 'zod';
import { PracticeQuestion } from './packs';

/** A Yarn Am / Show Am card: the word, and the three words the explainer may not say. */
export const WordCard = z.object({
  id: z.string(),
  category_id: z.string(),
  word: z.string(),
  banned: z.array(z.string()).length(3),
});
export type WordCard = z.infer<typeof WordCard>;

/** Every live card in the categories that are on: the app keeps them for playing offline. */
export const OnePhoneCardsResponse = z.object({
  cards: z.array(WordCard),
});
export type OnePhoneCardsResponse = z.infer<typeof OnePhoneCardsResponse>;

/** Questions for Pass the Phone Quiz, with their answers, as for Practice. */
export const OnePhoneQuizResponse = z.object({
  questions: z.array(PracticeQuestion).max(60),
});
export type OnePhoneQuizResponse = z.infer<typeof OnePhoneQuizResponse>;

export const OnePhoneGameKind = z.enum(['yarn', 'show', 'quiz']);
export type OnePhoneGameKind = z.infer<typeof OnePhoneGameKind>;

/** A finished game, sent once by the phone it was played on. `id` is made by the app. */
export const OnePhoneGameRequest = z
  .object({
    id: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
    game: OnePhoneGameKind,
    teams: z
      .array(
        z.object({
          name: z.string().trim().min(1).max(20),
          score: z.number().int().min(0).max(100_000),
        }),
      )
      .min(2)
      .max(4),
    turns: z.number().int().min(1).max(200),
    categories: z.array(z.string().max(24)).max(20),
    played_at: z.iso.datetime(),
  })
  .strict();
export type OnePhoneGameRequest = z.infer<typeof OnePhoneGameRequest>;

export const OnePhoneGameResponse = z.object({
  id: z.string(),
  /** XP this game paid the phone's owner (0 past the day's games, or too short a game). */
  xp: z.number().int().min(0),
  level: z.number().int().min(1),
  /** The day's games that pay XP are used up. */
  capped: z.boolean(),
});
export type OnePhoneGameResponse = z.infer<typeof OnePhoneGameResponse>;

/** The console's Word cards page. */
export const AdminWordCard = WordCard.extend({
  status: z.enum(['live', 'off']),
  updated_at: z.iso.datetime(),
});
export type AdminWordCard = z.infer<typeof AdminWordCard>;

export const AdminWordCardsResponse = z.object({
  cards: z.array(AdminWordCard),
  /** Live cards per category, for the page's counts. */
  live: z.record(z.string(), z.number().int()),
});
export type AdminWordCardsResponse = z.infer<typeof AdminWordCardsResponse>;

const CardText = z.string().trim().min(1).max(40);

export const AdminWordCardCreate = z
  .object({
    category_id: z.string().min(2).max(24),
    word: CardText,
    banned: z.array(CardText).length(3),
  })
  .strict();
export type AdminWordCardCreate = z.infer<typeof AdminWordCardCreate>;

export const AdminWordCardUpdate = z
  .object({
    word: CardText.optional(),
    banned: z.array(CardText).length(3).optional(),
    status: z.enum(['live', 'off']).optional(),
  })
  .strict();
export type AdminWordCardUpdate = z.infer<typeof AdminWordCardUpdate>;
