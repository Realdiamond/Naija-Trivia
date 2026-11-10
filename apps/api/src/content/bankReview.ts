/**
 * The Question bank page (admin console): the questions waiting in the bank, one shared decision
 * per question, and "Add to the game". Only approved questions reach the game's questions table:
 *
 *  - A new draft that someone approved goes in through the console's own import (the Question
 *    Bible and duplicate checks apply) and goes live. "Needs fix" and rejected ones stay out.
 *  - A question already in the game (the starters, or drafts loaded before) gets the decision the
 *    way "Load reviewed questions" gives it: edits saved as a new version, "needs fix" suspends a
 *    live one, rejected retires it, approved restores or publishes it.
 *
 * Writers may edit, add notes and mark "needs fix"; approving and rejecting (or undoing either)
 * needs a fact-checker or an editor; adding to the game needs an editor. Every change is audited.
 */
import {
  ErrorCode,
  type AdminBankItem,
  type AdminBankListResponse,
  type AdminBankReviewRequest,
  type AdminBankSendResponse,
  type BankDecision,
  type BankEdits,
  type CategoryId,
  type QuestionAction,
} from '@sheyyousabi/shared-types';
import type { AdminBankListQuery } from '@sheyyousabi/shared-types';
import type { z } from 'zod';
import { writeAudit } from '../admin/audit';
import { withTransaction, type Pool } from '../db';
import { ApiError, notFound } from '../errors';
import { QuestionBank, inputOf, loadQuestionRowsByRef, type QuestionRow } from './bank';
import { importQuestions } from './import';
import { editedInput, reviewedRow, toCsv, type Review } from './reviewEdits';
import { inCategories, type Actor } from './workflow';
import { categoryIds } from './categories';

export interface BankActor extends Actor {
  name: string;
}

interface Stored {
  ref: string;
  category_id: CategoryId;
  row: Record<string, string>;
  changed_at: Date;
  decision: BankDecision | null;
  edits: BankEdits | null;
  note: string | null;
  decided_by_name: string | null;
  updated_at: Date | null;
  sent_at: Date | null;
  send_error: string | null;
  by_robot: boolean;
  link_status: 'ok' | 'broken' | 'unsure' | null;
  link_detail: string | null;
  link_checked_at: Date | null;
}

type Step = 'add' | 'edit' | 'retire' | 'suspend' | 'restore' | QuestionAction;

const LETTERS = ['a', 'b', 'c', 'd'] as const;

const forbidden = (detail: string) => new ApiError(403, ErrorCode.forbidden, 'Not allowed', detail);

interface Base {
  type: string;
  text: string;
  right: string;
  wrong: string[];
  fact: string | null;
  difficulty: number;
  region_tag: string | null;
  valid_until: string | null;
}

/** The question as it is now: the game's version once it is in the game, else the bank's row. */
function baseOf(s: Stored, game: QuestionRow | undefined): Base {
  if (game) {
    const options = game.options;
    const closest = game.type === 'closest_number';
    return {
      type: game.type,
      text: game.text,
      right: closest
        ? game.numeric_answer === null
          ? ''
          : String(Number(game.numeric_answer))
        : (options[game.correct_index ?? 0] ?? ''),
      wrong: closest ? [] : options.filter((_, i) => i !== game.correct_index),
      fact: game.fact,
      difficulty: game.difficulty,
      region_tag: game.region_tag,
      valid_until: game.valid_until,
    };
  }
  const r = s.row;
  const value = (k: string) => (r[k] ?? '').trim();
  const type = value('type');
  const closest = type === 'closest_number';
  const right = (value('correct_option') || 'a').toLowerCase();
  return {
    type,
    text: value('question'),
    right: closest ? value('correct_option') : value(`option_${right}`),
    wrong: closest
      ? []
      : LETTERS.filter((l) => l !== right && value(`option_${l}`)).map((l) => value(`option_${l}`)),
    fact: value('fact') || null,
    difficulty: Number(value('difficulty')) || 0,
    region_tag: value('region_tag') || null,
    valid_until: value('valid_until') || null,
  };
}

function sourcesOf(s: Stored, game: QuestionRow | undefined): { url: string; title: string | null }[] {
  const split = (v: string | undefined) =>
    (v ?? '')
      .split('|')
      .map((x) => x.trim())
      .filter(Boolean);
  const urls = split(s.row.source_url);
  const titles = split(s.row.source_title);
  if (urls.length === 0 && game?.source_url) return [{ url: game.source_url, title: null }];
  return urls.map((url, i) => ({ url, title: titles[i] ?? titles[0] ?? null }));
}

const asReview = (s: Stored): Review => ({
  decision: s.decision ?? undefined,
  edits: s.edits ?? {},
  notes: s.note ?? undefined,
});

/** What the next "Add to the game" does with it, in order. */
function stepsFor(s: Stored, game: QuestionRow | undefined): Step[] {
  if (!s.decision || !s.updated_at) return [];
  if (s.sent_at && s.updated_at <= s.sent_at) return [];
  if (!game) return s.decision === 'approved' ? ['add'] : [];
  if (game.status === 'retired') return [];
  if (s.decision === 'rejected') return ['retire'];
  const steps: Step[] = editedInput(inputOf(game), asReview(s)) ? ['edit'] : [];
  if (s.decision === 'fix') {
    if (game.status === 'live') steps.push('suspend');
  } else if (game.status === 'suspended') steps.push('restore');
  else if (game.status === 'in_review') steps.push('approve', 'publish');
  else if (game.status === 'approved') steps.push('publish');
  else if (game.status === 'draft') steps.push('submit', 'approve', 'publish');
  return steps;
}

/** The edit form's values, kept only where they differ from the question as it is. */
export function diffEdits(form: NonNullable<AdminBankReviewRequest['edits']>, base: Base): BankEdits {
  const edits: BankEdits = {};
  if (form.q && form.q !== base.text) edits.q = form.q;
  if (form.right && form.right !== base.right) edits.right = form.right;
  if (form.fact !== undefined && form.fact !== (base.fact ?? '')) edits.fact = form.fact;
  if (form.wrong && base.type !== 'closest_number') {
    const wrong = base.wrong.map((was, i) => {
      const now = form.wrong![i] ?? '';
      return now && now !== was ? now : '';
    });
    if (wrong.some(Boolean)) edits.wrong = wrong;
  }
  return edits;
}

function changedFrom(edits: BankEdits, base: Base): boolean {
  return (
    (Boolean(edits.q) && edits.q !== base.text) ||
    (Boolean(edits.right) && edits.right !== base.right) ||
    (edits.fact !== undefined && edits.fact !== (base.fact ?? '')) ||
    (edits.wrong ?? []).some((w, i) => Boolean(w) && w !== base.wrong[i])
  );
}

function toItem(s: Stored, game: QuestionRow | undefined): AdminBankItem {
  const base = baseOf(s, game);
  const hasReview =
    s.updated_at !== null && (s.decision !== null || s.note !== null || changedFrom(s.edits ?? {}, base));
  return {
    ref: s.ref,
    category_id: s.category_id,
    ...base,
    sources: sourcesOf(s, game),
    added_on: (s.row.added_on ?? '').trim() || null,
    in_game: game ? { id: game.id, status: game.status } : null,
    review: hasReview
      ? {
          decision: s.decision,
          edits: s.edits ?? {},
          note: s.note,
          by: s.decided_by_name,
          at: s.updated_at!.toISOString(),
          sent_at: s.sent_at?.toISOString() ?? null,
          send_error: s.send_error,
        }
      : null,
    waiting: stepsFor(s, game).length > 0,
    changed_since_review: Boolean(s.decision && s.updated_at && s.changed_at > s.updated_at),
    locked: game?.status === 'retired',
    by_robot: s.by_robot,
    link:
      s.link_status && s.link_checked_at
        ? { status: s.link_status, detail: s.link_detail ?? '', checked_at: s.link_checked_at.toISOString() }
        : null,
  };
}

function matches(item: AdminBankItem, query: z.output<typeof AdminBankListQuery>): boolean {
  if (item.category_id !== query.category) return false;
  if (query.set === 'live' && !item.in_game) return false;
  if (query.set === 'draft' && item.in_game) return false;
  if (query.links === 'broken' && item.link?.status !== 'broken') return false;
  const decision = item.review?.decision ?? null;
  if (query.show === 'todo' && decision) return false;
  if (query.show !== 'todo' && query.show !== 'all' && decision !== query.show) return false;
  if (query.q) {
    const e = item.review?.edits ?? {};
    const hay = [
      item.ref,
      item.text,
      item.right,
      ...item.wrong,
      item.fact,
      e.q,
      e.right,
      ...(e.wrong ?? []),
      e.fact,
    ]
      .join(' ')
      .toLowerCase();
    if (!hay.includes(query.q.toLowerCase())) return false;
  }
  return true;
}

const SELECT = `SELECT b.ref, b.category_id, b.row, b.changed_at, r.decision, r.edits, r.note, r.decided_by_name,
       r.updated_at, r.sent_at, r.send_error, b.robot_key_id IS NOT NULL AS by_robot,
       b.link_status, b.link_detail, b.link_checked_at
  FROM bank_questions b LEFT JOIN bank_reviews r ON r.ref = b.ref`;

export class BankReviews {
  private readonly questions: QuestionBank;

  constructor(private readonly deps: { pool: Pool; now: () => number }) {
    this.questions = new QuestionBank(deps);
  }

  /** The bank's questions this staff member works on (their categories), with the game's copies. */
  private async load(
    actor: Actor,
    ref?: string,
  ): Promise<{ stored: Stored[]; games: Map<string, QuestionRow> }> {
    const stored = (
      await this.deps.pool.query<Stored>(
        `${SELECT} WHERE b.removed_at IS NULL AND ($1::text[] IS NULL OR b.category_id = ANY($1))
           AND ($2::text IS NULL OR b.ref = $2) ORDER BY b.ref`,
        [actor.categories ?? null, ref ?? null],
      )
    ).rows;
    return {
      stored,
      games: await loadQuestionRowsByRef(
        this.deps.pool,
        stored.map((s) => s.ref),
      ),
    };
  }

  async list(query: z.output<typeof AdminBankListQuery>, actor: Actor): Promise<AdminBankListResponse> {
    const { stored, games } = await this.load(actor);
    const items = stored.map((s) => toItem(s, games.get(s.ref)));
    const allowed = (await categoryIds(this.deps.pool)).filter((c) => inCategories(actor, c));
    // Someone who works on Sport only lands on Sport, whatever the link asked for.
    const category = allowed.includes(query.category) ? query.category : (allowed[0] ?? query.category);
    const matching = items.filter((i) => matches(i, { ...query, category }));
    const count = (d: BankDecision) => items.filter((i) => i.review?.decision === d).length;
    const waiting = { add: 0, change: 0 };
    for (const s of stored) {
      const steps = stepsFor(s, games.get(s.ref));
      if (steps[0] === 'add') waiting.add++;
      else if (steps.length > 0) waiting.change++;
    }
    const synced = await this.deps.pool.query<{ at: Date | null }>(
      'SELECT max(seen_at) AS at FROM bank_questions',
    );
    return {
      category,
      items: matching.slice(0, query.limit),
      matching: matching.length,
      categories: allowed.map((id) => {
        const inCategory = items.filter((i) => i.category_id === id);
        const with_ = (d: BankDecision) => inCategory.filter((i) => i.review?.decision === d).length;
        return {
          id,
          total: inCategory.length,
          reviewed: inCategory.filter((i) => i.review?.decision).length,
          approved: with_('approved'),
          broken_links: inCategory.filter((i) => i.link?.status === 'broken').length,
          fix: with_('fix'),
          rejected: with_('rejected'),
        };
      }),
      totals: {
        total: items.length,
        approved: count('approved'),
        fix: count('fix'),
        rejected: count('rejected'),
      },
      waiting,
      synced_at: synced.rows[0]?.at?.toISOString() ?? null,
      can_write: actor.permissions.includes('content.write'),
      can_review: actor.permissions.includes('content.review'),
      can_send: actor.permissions.includes('content.publish'),
    };
  }

  async item(ref: string, actor: Actor): Promise<AdminBankItem> {
    const { stored, games } = await this.load(actor, ref);
    const s = stored[0];
    if (!s) throw notFound('There is no question with this id in the bank.');
    return toItem(s, games.get(s.ref));
  }

  /** A decision, the edit form, a note, or all three. `decision: null` clears the decision. */
  async review(
    ref: string,
    body: AdminBankReviewRequest,
    actor: BankActor,
    ip: string | null,
  ): Promise<AdminBankItem> {
    const { stored, games } = await this.load(actor, ref);
    const s = stored[0];
    if (!s) throw notFound('There is no question with this id in the bank.');
    const game = games.get(ref);
    if (game?.status === 'retired') {
      throw new ApiError(
        409,
        ErrorCode.conflict,
        'Retired in the game',
        'This question is retired. Reopen it on the Questions page to work on it.',
      );
    }
    const base = baseOf(s, game);
    const before = s.decision;
    const edits = body.edits ? diffEdits(body.edits, base) : (s.edits ?? {});
    let decision = body.decision === undefined ? before : body.decision;
    // As on the old review page: changing the wording marks it "needs fix" until someone approves it.
    if (body.edits && body.decision === undefined && !before && Object.keys(edits).length > 0)
      decision = 'fix';
    const note = body.note === undefined ? s.note : body.note || null;
    const firm = (d: BankDecision | null) => d === 'approved' || d === 'rejected';
    if (!actor.permissions.includes('content.review') && (firm(before) || firm(decision))) {
      throw forbidden(
        firm(before)
          ? 'Only a fact-checker or an editor can change a question once it is approved or rejected.'
          : 'Only a fact-checker or an editor can approve or reject a question.',
      );
    }
    const now = new Date(this.deps.now());
    await this.deps.pool.query(
      `INSERT INTO bank_reviews (ref, decision, edits, note, decided_by, decided_by_name, updated_at)
       VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7)
       ON CONFLICT (ref) DO UPDATE SET decision = EXCLUDED.decision, edits = EXCLUDED.edits, note = EXCLUDED.note,
         decided_by = EXCLUDED.decided_by, decided_by_name = EXCLUDED.decided_by_name,
         updated_at = EXCLUDED.updated_at, send_error = NULL`,
      [ref, decision, JSON.stringify(edits), note, actor.id, actor.name, now],
    );
    await writeAudit(this.deps.pool, {
      actor: actor.id,
      action: 'bank_review',
      entity: 'question_bank',
      entityId: ref,
      before: { decision: before, edits: s.edits ?? {}, note: s.note },
      after: { decision, edits, note },
      ip,
    });
    return this.item(ref, actor);
  }

  /**
   * Approves every question still waiting for a decision, in one go (the owner's ask of 10 Nov
   * 2026), as the staff member given, who must be able to approve. A question whose source link is
   * marked broken, or that is retired in the game, is left waiting for a person to look at. Each
   * approval keeps the question's edits and note, and is audited like one made on the page.
   * Nothing reaches the game: "Add to the game" still does that.
   */
  async approveWaiting(
    actor: BankActor,
    reason: string,
    dryRun: boolean,
  ): Promise<{
    dry_run: boolean;
    approved: number;
    by_category: Record<string, number>;
    left_out: { ref: string; message: string }[];
  }> {
    if (!actor.permissions.includes('content.review'))
      throw forbidden('Only a fact-checker or an editor can approve questions.');
    const { stored, games } = await this.load(actor);
    const waiting = stored.filter((s) => !s.decision);
    const left_out: { ref: string; message: string }[] = [];
    const approve: Stored[] = [];
    for (const s of waiting) {
      if (games.get(s.ref)?.status === 'retired')
        left_out.push({ ref: s.ref, message: 'Retired in the game.' });
      else if (s.link_status === 'broken')
        left_out.push({
          ref: s.ref,
          message: `Its source link doesn't open${s.link_detail ? ` (${s.link_detail})` : ''}.`,
        });
      else approve.push(s);
    }
    const by_category: Record<string, number> = {};
    for (const s of approve) by_category[s.category_id] = (by_category[s.category_id] ?? 0) + 1;
    if (!dryRun && approve.length > 0) {
      const now = new Date(this.deps.now());
      await withTransaction(this.deps.pool, async (client) => {
        for (const s of approve) {
          const edits = s.edits ?? {};
          await client.query(
            `INSERT INTO bank_reviews (ref, decision, edits, note, decided_by, decided_by_name, updated_at)
             VALUES ($1, 'approved', $2::jsonb, $3, $4, $5, $6)
             ON CONFLICT (ref) DO UPDATE SET decision = EXCLUDED.decision, decided_by = EXCLUDED.decided_by,
               decided_by_name = EXCLUDED.decided_by_name, updated_at = EXCLUDED.updated_at, send_error = NULL
             WHERE bank_reviews.decision IS NULL`,
            [s.ref, JSON.stringify(edits), s.note, actor.id, actor.name, now],
          );
          await writeAudit(client, {
            actor: actor.id,
            action: 'bank_review',
            entity: 'question_bank',
            entityId: s.ref,
            reason,
            before: { decision: null, edits, note: s.note },
            after: { decision: 'approved', edits, note: s.note },
          });
        }
      });
    }
    return { dry_run: dryRun, approved: approve.length, by_category, left_out };
  }

  /** "Add to the game": everything decided since the last time, in one go. */
  async send(actor: BankActor, ip: string | null, dryRun: boolean): Promise<AdminBankSendResponse> {
    if (!actor.permissions.includes('content.publish'))
      throw forbidden('Only an editor can add questions to the game.');
    // An editor who works on some categories adds only those.
    const { stored, games } = await this.load(actor);
    const result: AdminBankSendResponse = {
      dry_run: dryRun,
      added: 0,
      edited: 0,
      suspended: 0,
      restored: 0,
      published: 0,
      retired: 0,
      left_out: [],
      notes: [],
    };
    const now = this.deps.now();
    const errors = new Map<string, string>();
    const taken: string[] = [];

    // New drafts: one import, so the duplicate checks see them all together.
    const adds = stored.filter((s) => stepsFor(s, games.get(s.ref))[0] === 'add');
    if (adds.length > 0) {
      const rows = adds.map((s) => reviewedRow(s.row, asReview(s), s.decided_by_name ?? 'the question bank'));
      const columns = [...new Set(rows.flatMap((r) => Object.keys(r)))];
      const imported = await importQuestions(this.deps.pool, toCsv(columns, rows), {
        dryRun,
        publishApproved: true,
        actor: actor.id,
        ip,
        now,
      });
      result.added = imported.created.live;
      for (const e of imported.errors)
        errors.set(e.ref, [errors.get(e.ref), e.message].filter(Boolean).join(' '));
      // The import names the game's ids (q_slg-0001); the page knows questions by their bank ids.
      const ids = [...new Set(imported.warnings.flatMap((w) => w.message.match(/\bq_[a-z0-9-]+/g) ?? []))];
      const refOf = new Map(
        (
          await this.deps.pool.query<{ id: string; ref: string | null }>(
            'SELECT id, external_ref AS ref FROM questions WHERE id = ANY($1)',
            [ids],
          )
        ).rows.map((r) => [r.id, r.ref ?? r.id]),
      );
      const named = (message: string) => message.replace(/\bq_[a-z0-9-]+/g, (id) => refOf.get(id) ?? id);
      for (const w of imported.warnings) {
        if (w.message.startsWith('Skipped:'))
          errors.set(w.ref, named(w.message).replace(/^Skipped: /, 'Left out: '));
        else if (w.line > 0) result.notes.push({ ref: w.ref, message: named(w.message) });
      }
      taken.push(...adds.map((s) => s.ref));
    }

    // Questions already in the game, one at a time; one that fails is left as it is.
    for (const s of stored) {
      const game = games.get(s.ref);
      const steps = stepsFor(s, game);
      if (!game || steps.length === 0 || steps[0] === 'add') continue;
      taken.push(s.ref);
      const note = s.note || `From the Question bank (${s.decided_by_name ?? 'unknown'}).`;
      try {
        for (const step of steps) {
          if (step === 'edit') {
            if (!dryRun)
              await this.questions.update(game.id, editedInput(inputOf(game), asReview(s))!, actor, ip);
            result.edited++;
          } else {
            const action = step as QuestionAction;
            if (!dryRun)
              await this.questions.act(
                game.id,
                action,
                action === 'suspend' ? `Needs fix: ${note}` : note,
                actor,
                ip,
              );
            if (action === 'suspend') result.suspended++;
            else if (action === 'restore') result.restored++;
            else if (action === 'publish') result.published++;
            else if (action === 'retire') result.retired++;
          }
        }
      } catch (err) {
        if (!(err instanceof ApiError)) throw err;
        errors.set(s.ref, err.detail ?? err.title);
      }
    }

    for (const [ref, message] of errors) result.left_out.push({ ref, message });
    if (!dryRun && taken.length > 0) {
      const at = new Date(now);
      for (const ref of taken) {
        await this.deps.pool.query('UPDATE bank_reviews SET sent_at = $2, send_error = $3 WHERE ref = $1', [
          ref,
          at,
          errors.get(ref) ?? null,
        ]);
      }
      await writeAudit(this.deps.pool, {
        actor: actor.id,
        action: 'bank_send',
        entity: 'question_bank',
        after: { ...result, left_out: result.left_out.length, notes: result.notes.length },
        ip,
      });
    }
    return result;
  }
}
