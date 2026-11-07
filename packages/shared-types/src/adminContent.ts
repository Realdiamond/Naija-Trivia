/**
 * The admin console's Content module (doc 18 §12, doc 04 §3, TRD §4.2): questions through their
 * workflow (draft → in review → approved → live, then suspended or retired), the CSV import and
 * the queue of player reports. Served under /admin like the rest of the admin API.
 */
import { z } from 'zod';
import { CategoryId } from './content';

export const QuestionStatus = z.enum(['draft', 'in_review', 'approved', 'live', 'suspended', 'retired']);
export type QuestionStatus = z.infer<typeof QuestionStatus>;

/** The types the editor writes; picture and audio questions come with media uploads. */
export const EditableQuestionType = z.enum(['mcq4', 'true_false', 'closest_number']);

export const RegionTag = z.enum(['ALL', 'SW', 'SE', 'SS', 'N', 'NC']);

export const AdminQuestionInput = z
  .object({
    category_id: CategoryId,
    subcategory: z.string().trim().max(40).nullable().default(null),
    type: EditableQuestionType,
    text: z.string().trim().min(1).max(160),
    /** Canonical order; the game shuffles them for each player. Empty for closest-number. */
    options: z.array(z.string().trim().max(60)).max(4),
    correct_index: z.number().int().min(0).max(3).nullable(),
    numeric_answer: z.number().finite().nullable().default(null),
    fact: z.string().trim().max(200).nullable().default(null),
    difficulty: z.number().int().min(1).max(5),
    family_safe: z.boolean().default(true),
    region_tag: RegionTag.nullable().default(null),
    valid_until: z.iso.date().nullable().default(null),
    source_url: z.string().trim().max(500).nullable().default(null),
    /** Leaves the game 90 days after going live unless renewed (GDD §6.2, step 2.6b-3). */
    trending: z.boolean().default(false),
  })
  .strict();
export type AdminQuestionInput = z.infer<typeof AdminQuestionInput>;

export const QuestionAction = z.enum([
  /** Writer: draft → in review. */
  'submit',
  /** Fact-checker (not the writer): in review → approved. */
  'approve',
  /** Fact-checker: in review → draft, with a note saying what to fix. */
  'send_back',
  /** Editor: approved → live. */
  'publish',
  /** Editor: live → suspended (out of rotation). */
  'suspend',
  /** Editor: suspended → live. */
  'restore',
  /** Editor: out of the game for good. */
  'retire',
  /** Editor: retired → draft, to work on it again. */
  'reopen',
]);
export type QuestionAction = z.infer<typeof QuestionAction>;

export const AdminQuestionActionRequest = z
  .object({ action: QuestionAction, note: z.string().trim().max(500).optional() })
  .strict();

export const AdminBulkPublishRequest = z
  .object({ ids: z.array(z.string().max(60)).min(1).max(200) })
  .strict();
export const AdminBulkPublishResponse = z.object({
  published: z.number().int(),
  /** Ids that were not approved, or fail a check. */
  skipped: z.array(z.string()),
});
export type AdminBulkPublishResponse = z.infer<typeof AdminBulkPublishResponse>;

export const AdminQuestionListQuery = z.object({
  status: QuestionStatus.optional(),
  category: CategoryId.optional(),
  /** Words in the question, or its id (q_…, SPT-0007). */
  q: z.string().trim().max(100).optional(),
  /** Only questions with open player reports. */
  reported: z.coerce.boolean().optional(),
  cursor: z.string().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const AdminQuestionRow = z.object({
  id: z.string(),
  external_ref: z.string().nullable(),
  text: z.string(),
  category_id: z.string(),
  type: z.string(),
  difficulty: z.number().int(),
  status: QuestionStatus,
  version: z.number().int(),
  author: z.string().nullable(),
  plays: z.number().int(),
  /** Share answered right, 0–1; null before anyone has played it. */
  correct_rate: z.number().nullable(),
  open_reports: z.number().int(),
  updated_at: z.iso.datetime(),
  /** Enough to review it on the list itself: the answers, the fact and the source. */
  options: z.array(z.string()),
  correct_index: z.number().int().nullable(),
  numeric_answer: z.number().nullable(),
  fact: z.string().nullable(),
  source_url: z.string().nullable(),
  region_tag: z.string().nullable(),
  valid_until: z.string().nullable(),
  /** What this staff member may do to it now, as on its own page. */
  allowed_actions: z.array(QuestionAction),
});
export type AdminQuestionRow = z.infer<typeof AdminQuestionRow>;

export const AdminQuestionListResponse = z.object({
  questions: z.array(AdminQuestionRow),
  next_cursor: z.string().nullable(),
  /** How many questions are in each status (within the category filter). */
  counts: z.record(QuestionStatus, z.number().int()),
});
export type AdminQuestionListResponse = z.infer<typeof AdminQuestionListResponse>;

export const AdminQuestionHistoryItem = z.object({
  action: z.string(),
  actor: z.string(),
  note: z.string().nullable(),
  version: z.number().int(),
  at: z.iso.datetime(),
});

export const AdminQuestion = AdminQuestionInput.extend({
  id: z.string(),
  external_ref: z.string().nullable(),
  status: QuestionStatus,
  version: z.number().int(),
  author: z.string().nullable(),
  author_id: z.string().nullable(),
  reviewed_by: z.string().nullable(),
  d_rating: z.number(),
  created_at: z.iso.datetime(),
  updated_at: z.iso.datetime(),
  /** Live performance (doc 04 §3): from every mode, all platforms. */
  stats: z.object({
    plays: z.number().int(),
    correct: z.number().int(),
    avg_elapsed_ms: z.number().int().nullable(),
    /** Picks per option, in canonical order. */
    option_counts: z.array(z.number().int()),
  }),
  open_reports: z.number().int(),
  /** The Question Bible checks: errors block review. */
  checks: z.object({ errors: z.array(z.string()), warnings: z.array(z.string()) }),
  /** Questions that read almost the same (trigram similarity above 0.7). */
  similar: z.array(
    z.object({ id: z.string(), text: z.string(), status: QuestionStatus, similarity: z.number() }),
  ),
  /** What this staff member may do with it now. */
  allowed_actions: z.array(QuestionAction),
  can_edit: z.boolean(),
  history: z.array(AdminQuestionHistoryItem),
});
export type AdminQuestion = z.infer<typeof AdminQuestion>;

// ----- CSV import -----

/**
 * The columns of a question CSV, in this order: the question bank's format
 * (docs/content/question-bank/). The console's blank template is this header row.
 */
export const IMPORT_COLUMNS = [
  'id',
  'category',
  'subcategory',
  'type',
  'difficulty',
  'question',
  'option_a',
  'option_b',
  'option_c',
  'option_d',
  'correct_option',
  'fact',
  'family_safe',
  'valid_until',
  'region_tag',
  'status',
  'source_url',
  'source_title',
  'added_on',
  'review_status',
  'reviewer',
  'review_notes',
] as const;

/** The columns every file must have; the others may be left out. */
export const IMPORT_REQUIRED_COLUMNS: readonly string[] = [
  'id',
  'category',
  'type',
  'difficulty',
  'question',
  'option_a',
  'option_b',
  'option_c',
  'option_d',
  'correct_option',
  'fact',
  'family_safe',
  'valid_until',
  'region_tag',
];

function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const above = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return row[b.length]!;
}

/** The column a misspelt header was meant to be, if it is close to one. */
function meant(header: string): string | null {
  const plain = header
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  let best: string | null = null;
  let bestDistance = Infinity;
  for (const column of IMPORT_COLUMNS) {
    const d = plain === column ? 0 : editDistance(plain, column);
    if (d < bestDistance) [best, bestDistance] = [column, d];
  }
  return best !== null && bestDistance <= Math.max(2, Math.floor(best.length / 3)) ? best : null;
}

/**
 * What is wrong with a file's header row, in words (the owner's ask of 7 Nov 2026): each name
 * must be one of IMPORT_COLUMNS exactly (no capitals, spaces or typos), once, with every
 * required one there. Empty when it is right.
 */
export function importHeaderProblems(header: readonly string[]): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  header.forEach((name, i) => {
    if (name === '') {
      problems.push(`Column ${i + 1} has no name: delete empty columns.`);
      return;
    }
    if (!(IMPORT_COLUMNS as readonly string[]).includes(name)) {
      const guess = meant(name);
      problems.push(
        guess && !header.includes(guess)
          ? `"${name}" is not a column we take: did you mean "${guess}"?`
          : `"${name}" is not a column we take.`,
      );
      return;
    }
    if (seen.has(name)) problems.push(`"${name}" is there twice.`);
    seen.add(name);
  });
  const missing = IMPORT_REQUIRED_COLUMNS.filter((c) => !header.includes(c));
  if (missing.length > 0) problems.push(`Missing: ${missing.map((c) => `"${c}"`).join(', ')}.`);
  return problems;
}

/** Up to about 2,000 rows: one category file from the question bank fits. */
export const AdminImportRequest = z
  .object({
    csv: z.string().min(1).max(2_000_000),
    /** Check only: nothing is saved. */
    dry_run: z.boolean().default(true),
    /** Editors: rows already marked approved in the question bank go straight live. */
    publish_approved: z.boolean().default(false),
  })
  .strict();

export const AdminImportProblem = z.object({ line: z.number().int(), ref: z.string(), message: z.string() });

/** One row as it would be imported, for the person importing to look over first. */
export const AdminImportPreviewRow = z.object({
  line: z.number().int(),
  ref: z.string(),
  category_id: z.string(),
  type: z.string(),
  difficulty: z.number().int().nullable(),
  text: z.string(),
  options: z.array(z.string()),
  /** The right answer as players see it: the option's words, or the number. */
  answer: z.string(),
  fact: z.string().nullable(),
  source_url: z.string().nullable(),
  /** Added (with the status it gets), skipped, or left out for a problem. */
  outcome: z.enum(['add', 'skip', 'error']),
  status: QuestionStatus.nullable(),
  /** Why it is skipped or left out, or what to look at. */
  notes: z.array(z.string()),
});
export type AdminImportPreviewRow = z.infer<typeof AdminImportPreviewRow>;

export const AdminImportResponse = z.object({
  dry_run: z.boolean(),
  rows: z.number().int(),
  /** New questions, by the status they get. */
  created: z.record(QuestionStatus, z.number().int()),
  /** Already in the game (same id), marked rejected in the question bank, or a copy of a live question. */
  skipped: z.number().int(),
  errors: z.array(AdminImportProblem),
  warnings: z.array(AdminImportProblem),
  /** On a check, every row as it would be imported; empty once imported. */
  preview: z.array(AdminImportPreviewRow),
});
export type AdminImportResponse = z.infer<typeof AdminImportResponse>;

// ----- Player reports -----

export const ReportReason = z.enum(['wrong_answer', 'outdated', 'offensive', 'typo', 'unfair']);
export type ReportReason = z.infer<typeof ReportReason>;

/** PRD US-9: two taps, an optional note. */
export const QuestionReportRequest = z
  .object({ reason: ReportReason, note: z.string().trim().max(300).optional() })
  .strict();
export type QuestionReportRequest = z.infer<typeof QuestionReportRequest>;

export const AdminReportGroup = z.object({
  question: z.object({
    id: z.string(),
    external_ref: z.string().nullable(),
    text: z.string(),
    category_id: z.string(),
    status: QuestionStatus,
  }),
  open: z.number().int(),
  reasons: z.record(z.string(), z.number().int()),
  /** The latest notes, newest first. */
  notes: z.array(z.string()),
  plays: z.number().int(),
  auto_suspended: z.boolean(),
  first_at: z.iso.datetime(),
  last_at: z.iso.datetime(),
});
export type AdminReportGroup = z.infer<typeof AdminReportGroup>;

export const AdminReportsResponse = z.object({ groups: z.array(AdminReportGroup) });
export type AdminReportsResponse = z.infer<typeof AdminReportsResponse>;

export const AdminResolveReports = z
  .object({
    /**
     * fixed: the question was corrected (it goes back live if it was suspended);
     * rejected: nothing wrong (back live too); retired: out of the game.
     */
    resolution: z.enum(['fixed', 'rejected', 'retired']),
    note: z.string().trim().max(500).optional(),
  })
  .strict();
