'use server';
/** A moderator closes a player's open reports (doc 10 §1). The API checks who may. */
import { revalidatePath } from 'next/cache';
import { routes, type AdminPlayerReportReview } from '@sheyyousabi/shared-types';
import { AdminApiError, adminApi } from '../../../lib/api';

export interface ReviewState {
  error: string | null;
}

export async function reviewReports(
  userId: string,
  _state: ReviewState,
  form: FormData,
): Promise<ReviewState> {
  const body: AdminPlayerReportReview = {
    status: form.get('decision') === 'actioned' ? 'actioned' : 'dismissed',
    note: String(form.get('note') ?? '').trim(),
  };
  try {
    await adminApi(routes.admin.playerReportsReview(userId), { method: 'POST', body });
  } catch (e) {
    return { error: e instanceof AdminApiError ? e.message : 'That did not work. Try again.' };
  }
  revalidatePath('/player-reports');
  return { error: null };
}
