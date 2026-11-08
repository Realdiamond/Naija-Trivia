'use server';
/** Add a word card, change one, switch one off or on. The API checks who may, and audits it. */
import { revalidatePath } from 'next/cache';
import { routes, type AdminWordCardCreate, type AdminWordCardUpdate } from '@sheyyousabi/shared-types';
import { AdminApiError, adminApi } from '../../../lib/api';

export interface FormState {
  done: string | null;
  error: string | null;
}

const text = (form: FormData, name: string) => String(form.get(name) ?? '').trim();
const banned = (form: FormData) => [text(form, 'banned1'), text(form, 'banned2'), text(form, 'banned3')];
const failed = (e: unknown): FormState => ({
  done: null,
  error: e instanceof AdminApiError ? e.message : 'That did not work. Try again.',
});

export async function addWordCard(_state: FormState, form: FormData): Promise<FormState> {
  const body: AdminWordCardCreate = {
    category_id: text(form, 'category_id'),
    word: text(form, 'word'),
    banned: banned(form),
  };
  try {
    await adminApi(routes.admin.wordCards(), { method: 'POST', body });
  } catch (e) {
    return failed(e);
  }
  revalidatePath('/word-cards');
  return { done: `Added "${body.word}". Phones get it the next time they load the cards.`, error: null };
}

export async function changeWordCard(id: string, _state: FormState, form: FormData): Promise<FormState> {
  const status = text(form, 'status');
  const body: AdminWordCardUpdate = form.has('word')
    ? { word: text(form, 'word'), banned: banned(form) }
    : { status: status === 'live' ? 'live' : 'off' };
  try {
    await adminApi(routes.admin.wordCard(id), { method: 'PATCH', body });
  } catch (e) {
    return failed(e);
  }
  revalidatePath('/word-cards');
  return {
    done: body.status === 'off' ? 'Switched off.' : body.status === 'live' ? 'Back in play.' : 'Saved.',
    error: null,
  };
}
