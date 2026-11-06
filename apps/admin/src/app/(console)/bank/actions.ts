'use server';
/**
 * The Question bank page's changes. The API checks every permission and logs each change; these
 * only shape the request and say what happened.
 */
import { revalidatePath } from 'next/cache';
import type {
  AdminBankItem,
  AdminBankReviewRequest,
  AdminBankSendResponse,
  BankDecision,
} from '@sheyyousabi/shared-types';
import { AdminApiError, adminApi } from '../../../lib/api';

export interface BankResult {
  message: string | null;
  error: boolean;
  item?: AdminBankItem;
}

const failed = (e: unknown): BankResult => ({
  message: e instanceof AdminApiError ? e.message : 'That did not work. Check your connection and try again.',
  error: true,
});

const LABEL: Record<BankDecision, string> = { approved: 'Approved', fix: 'Needs fix', rejected: 'Rejected' };

async function review(ref: string, body: AdminBankReviewRequest | null): Promise<AdminBankItem> {
  const path = `/admin/bank/${encodeURIComponent(ref)}/review`;
  return body === null
    ? adminApi<AdminBankItem>(path, { method: 'DELETE' })
    : adminApi<AdminBankItem>(path, { method: 'PUT', body });
}

/** Approve, Needs fix or Reject; null takes the decision back (the note and edits stay). */
export async function decideBank(ref: string, decision: BankDecision | null): Promise<BankResult> {
  try {
    const item = await review(ref, { decision });
    revalidatePath('/bank');
    return {
      message: decision ? `${LABEL[decision]}: ${ref}` : `Decision taken back: ${ref}`,
      error: false,
      item,
    };
  } catch (e) {
    return failed(e);
  }
}

export interface BankEditForm {
  q: string;
  right: string;
  wrong: string[];
  fact: string;
  note: string;
}

/** The "Edit or add a note" form; only what changed is kept. */
export async function saveBankEdits(ref: string, form: BankEditForm): Promise<BankResult> {
  try {
    const item = await review(ref, {
      edits: { q: form.q, right: form.right, wrong: form.wrong, fact: form.fact },
      note: form.note,
    });
    revalidatePath('/bank');
    const edited = Object.keys(item.review?.edits ?? {}).length > 0;
    return { message: edited ? `Saved your changes to ${ref}` : `Saved ${ref}`, error: false, item };
  } catch (e) {
    return failed(e);
  }
}

/** "Clear my decision": the decision, the edits and the note all go. */
export async function clearBank(ref: string): Promise<BankResult> {
  try {
    const item = await review(ref, null);
    revalidatePath('/bank');
    return { message: `Cleared: ${ref}`, error: false, item };
  } catch (e) {
    return failed(e);
  }
}

/** Puts a decision back as it was, for the notice's Undo. */
export async function restoreBank(
  ref: string,
  before: { decision: BankDecision | null; note: string | null } | null,
): Promise<BankResult> {
  try {
    if (!before) await review(ref, null);
    else await review(ref, { decision: before.decision, note: before.note ?? '' });
    revalidatePath('/bank');
    return { message: null, error: false };
  } catch (e) {
    return failed(e);
  }
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export async function sendBank(): Promise<BankResult & { result?: AdminBankSendResponse }> {
  try {
    const result = await adminApi<AdminBankSendResponse>('/admin/bank/send', {
      method: 'POST',
      body: { dry_run: false },
    });
    revalidatePath('/bank');
    revalidatePath('/questions');
    const changed = result.edited + result.suspended + result.restored + result.published + result.retired;
    const parts = [
      result.added ? `${plural(result.added, 'new question')} now live` : '',
      changed ? `${plural(changed, 'change')} to questions already in the game` : '',
      result.left_out.length ? `${result.left_out.length} left out (see the cards)` : '',
    ].filter(Boolean);
    return {
      message: parts.length ? `${parts.join(', ')}.` : 'Nothing new to add.',
      error: false,
      result,
    };
  } catch (e) {
    return failed(e);
  }
}
