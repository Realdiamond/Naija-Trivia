/**
 * The admin console's Question bank page: the researched drafts waiting on the `question-bank`
 * branch (and the starter questions), one shared decision per question, and the button that adds
 * the approved ones to the game. Served under /admin like the rest of the admin API.
 */
import { z } from 'zod';
import { QuestionStatus } from './adminContent';
import { CategoryId } from './content';

export const BankDecision = z.enum(['approved', 'fix', 'rejected']);
export type BankDecision = z.infer<typeof BankDecision>;

/** Which decisions to show: "todo" is the ones nobody has decided yet. */
export const BankShow = z.enum(['todo', 'approved', 'fix', 'rejected', 'all']);
export type BankShow = z.infer<typeof BankShow>;

/** "live" is questions already in the game, "draft" the new ones that are not. */
export const BankSet = z.enum(['all', 'live', 'draft']);
export type BankSet = z.infer<typeof BankSet>;

export const AdminBankListQuery = z.object({
  category: CategoryId.default('slang'),
  show: BankShow.default('todo'),
  set: BankSet.default('all'),
  /** "broken": only questions whose source link doesn't open. */
  links: z.enum(['all', 'broken']).default('all'),
  q: z.string().trim().max(100).optional(),
  /** "Show more" asks for 25 more each time. */
  limit: z.coerce.number().int().min(1).max(1000).default(25),
});
export type AdminBankListQuery = z.input<typeof AdminBankListQuery>;

/** Only what differs from the question as it is; `wrong` follows the wrong answers' order, "" for unchanged. */
export const BankEdits = z
  .object({
    q: z.string().optional(),
    right: z.string().optional(),
    wrong: z.array(z.string()).optional(),
    fact: z.string().optional(),
  })
  .strict();
export type BankEdits = z.infer<typeof BankEdits>;

export const AdminBankReview = z.object({
  decision: BankDecision.nullable(),
  edits: BankEdits,
  note: z.string().nullable(),
  /** Who decided, as the page shows it ("Review page" for the old page's decisions). */
  by: z.string().nullable(),
  at: z.string(),
  /** The last "Add to the game" that took it, and why it was left out, if it was. */
  sent_at: z.string().nullable(),
  send_error: z.string().nullable(),
});
export type AdminBankReview = z.infer<typeof AdminBankReview>;

export const AdminBankItem = z.object({
  ref: z.string(),
  category_id: CategoryId,
  type: z.string(),
  difficulty: z.number().int(),
  region_tag: z.string().nullable(),
  valid_until: z.string().nullable(),
  /** The question as it is now: the game's version once it is in the game, otherwise the bank's. */
  text: z.string(),
  right: z.string(),
  wrong: z.array(z.string()),
  fact: z.string().nullable(),
  sources: z.array(z.object({ url: z.string(), title: z.string().nullable() })),
  added_on: z.string().nullable(),
  /** The game's copy of it, if there is one. */
  in_game: z.object({ id: z.string(), status: QuestionStatus }).nullable(),
  review: AdminBankReview.nullable(),
  /** The next "Add to the game" will add it, or change the game's copy. */
  waiting: z.boolean(),
  /** The bank's copy changed after the decision was made. */
  changed_since_review: z.boolean(),
  /** Retired in the game: change it on the Questions page instead. */
  locked: z.boolean(),
  /** Written by the question robot, not on the question-bank branch. */
  by_robot: z.boolean(),
  /** The source link's last check: null until checked (the worker checks each about weekly). */
  link: z
    .object({ status: z.enum(['ok', 'broken', 'unsure']), detail: z.string(), checked_at: z.string() })
    .nullable(),
});
export type AdminBankItem = z.infer<typeof AdminBankItem>;

export const AdminBankListResponse = z.object({
  /** The category shown: the one asked for, or the first one this staff member works on. */
  category: CategoryId,
  items: z.array(AdminBankItem),
  /** How many match the filters; `items` is the first `limit` of them. */
  matching: z.number().int(),
  /** The categories this staff member works on, with how many questions have each decision. */
  categories: z.array(
    z.object({
      id: CategoryId,
      total: z.number().int(),
      reviewed: z.number().int(),
      approved: z.number().int(),
      fix: z.number().int(),
      rejected: z.number().int(),
      /** Questions whose source link doesn't open. */
      broken_links: z.number().int(),
    }),
  ),
  totals: z.object({
    total: z.number().int(),
    approved: z.number().int(),
    fix: z.number().int(),
    rejected: z.number().int(),
  }),
  /** What the next "Add to the game" would do: new questions to add, changes to ones already in. */
  waiting: z.object({ add: z.number().int(), change: z.number().int() }),
  /** The last time the sync found the bank. */
  synced_at: z.string().nullable(),
  can_write: z.boolean(),
  can_review: z.boolean(),
  can_send: z.boolean(),
});
export type AdminBankListResponse = z.infer<typeof AdminBankListResponse>;

/** A decision and/or the edit form. Leave `decision` out to keep it; null clears it. */
export const AdminBankReviewRequest = z
  .object({
    decision: BankDecision.nullable().optional(),
    /** The form's values; only what differs from the question is kept. */
    edits: z
      .object({
        q: z.string().trim().max(160),
        right: z.string().trim().max(60),
        wrong: z.array(z.string().trim().max(60)).max(3),
        fact: z.string().trim().max(200),
      })
      .partial()
      .strict()
      .optional(),
    note: z.string().trim().max(1000).optional(),
  })
  .strict();
export type AdminBankReviewRequest = z.infer<typeof AdminBankReviewRequest>;

export const AdminBankSendRequest = z.object({ dry_run: z.boolean().default(false) }).strict();

export const AdminBankProblem = z.object({ ref: z.string(), message: z.string() });

export const AdminBankSendResponse = z.object({
  dry_run: z.boolean(),
  /** New questions now live. */
  added: z.number().int(),
  /** Questions already in the game: edited, suspended (needs fix), restored, published or retired. */
  edited: z.number().int(),
  suspended: z.number().int(),
  restored: z.number().int(),
  published: z.number().int(),
  retired: z.number().int(),
  /** Left out, with the reason; they stay on the page to fix. */
  left_out: z.array(AdminBankProblem),
  /** Went in, with something worth checking (e.g. reads like another question). */
  notes: z.array(AdminBankProblem),
});
export type AdminBankSendResponse = z.infer<typeof AdminBankSendResponse>;
