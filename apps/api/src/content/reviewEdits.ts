/**
 * A reviewer's decision and edits on a question-bank question, written into what the game takes:
 * a question-bank CSV row for the import (new drafts), or the console's input for a question
 * already in the game. Shared by the Question bank page and the "Load reviewed questions" script.
 */
import type { AdminQuestionInput } from '@sheyyousabi/shared-types';

export interface ReviewEdits {
  q?: string;
  right?: string;
  /** The wrong options in file order; "" for unchanged. */
  wrong?: string[];
  fact?: string;
}

export interface Review {
  decision?: string;
  edits?: ReviewEdits;
  notes?: string;
}

type Row = Record<string, string>;
const LETTERS = ['a', 'b', 'c', 'd'] as const;

/** A question-bank row with the reviewer's edits and decision written into it. */
export function reviewedRow(row: Row, review: Review, reviewer = 'review page'): Row {
  const out = { ...row };
  const e = review.edits ?? {};
  if (e.q) out.question = e.q;
  if (e.fact !== undefined) out.fact = e.fact;
  if (row.type === 'closest_number') {
    if (e.right) out.correct_option = e.right;
  } else {
    const right = (row.correct_option || 'a').toLowerCase();
    if (e.right) out[`option_${right}`] = e.right;
    const wrongLetters = LETTERS.filter((l) => l !== right && row[`option_${l}`] !== undefined);
    (e.wrong ?? []).forEach((w, i) => {
      const letter = wrongLetters[i];
      if (w && letter) out[`option_${letter}`] = w;
    });
  }
  // Slang rows cite two pages ("url1 | url2"); the console keeps one link and the rest go in the note.
  const [source = '', ...moreSources] = (row.source_url ?? '')
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean);
  out.source_url = source;
  out.review_status = review.decision === 'approved' ? 'approved' : 'fix needed';
  out.reviewer = reviewer;
  out.review_notes = [
    review.notes || (review.decision === 'fix' ? 'Marked "needs fix" on the review page.' : ''),
    moreSources.length ? `Also confirmed by ${moreSources.join(', ')}` : '',
  ]
    .filter(Boolean)
    .join(' ');
  return out;
}

/** A question's console input with the reviewer's edits, or null when nothing changes. */
export function editedInput(input: AdminQuestionInput, review: Review): AdminQuestionInput | null {
  const e = review.edits ?? {};
  const next: AdminQuestionInput = { ...input, options: [...input.options] };
  if (e.q) next.text = e.q;
  if (e.fact !== undefined) next.fact = e.fact || null;
  if (input.type === 'closest_number') {
    if (e.right && Number.isFinite(Number(e.right))) next.numeric_answer = Number(e.right);
  } else if (input.correct_index !== null) {
    if (e.right) next.options[input.correct_index] = e.right;
    const wrongIndexes = next.options.map((_, i) => i).filter((i) => i !== input.correct_index);
    (e.wrong ?? []).forEach((w, i) => {
      const at = wrongIndexes[i];
      if (w && at !== undefined) next.options[at] = w;
    });
  }
  return JSON.stringify(next) === JSON.stringify(input) ? null : next;
}

const csvCell = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
export function toCsv(columns: string[], rows: Row[]): string {
  return [columns, ...rows.map((r) => columns.map((c) => r[c] ?? ''))]
    .map((cells) => cells.map(csvCell).join(','))
    .join('\n');
}
