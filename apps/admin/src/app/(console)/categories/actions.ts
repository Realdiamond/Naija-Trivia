'use server';
/** Add a category, change one, switch one on or off (each with a reason). The API checks who may. */
import { revalidatePath } from 'next/cache';
import { routes, type AdminCategoryCreate, type AdminCategoryUpdate } from '@sheyyousabi/shared-types';
import { AdminApiError, adminApi } from '../../../lib/api';

export interface FormState {
  done: string | null;
  error: string | null;
}

const text = (form: FormData, name: string) => String(form.get(name) ?? '').trim();
const failed = (e: unknown): FormState => ({
  done: null,
  error: e instanceof AdminApiError ? e.message : 'That did not work. Try again.',
});

export async function addCategory(_state: FormState, form: FormData): Promise<FormState> {
  const body: AdminCategoryCreate = {
    id: text(form, 'id').toLowerCase(),
    name_en: text(form, 'name_en'),
    ...(text(form, 'name_pcm') ? { name_pcm: text(form, 'name_pcm') } : {}),
    emoji: text(form, 'emoji'),
    color_hex: text(form, 'color_hex'),
    reason: text(form, 'reason'),
  };
  try {
    await adminApi(routes.admin.categories(), { method: 'POST', body });
  } catch (e) {
    return failed(e);
  }
  revalidatePath('/categories');
  return { done: `Added ${body.name_en}. It is off until you switch it on.`, error: null };
}

export async function changeCategory(id: string, _state: FormState, form: FormData): Promise<FormState> {
  const switchTo = text(form, 'switch');
  const body: AdminCategoryUpdate = {
    reason: text(form, 'reason'),
    ...(switchTo ? { active: switchTo === 'on' } : {}),
    ...(form.has('name_en') ? { name_en: text(form, 'name_en') } : {}),
    ...(form.has('name_pcm') ? { name_pcm: text(form, 'name_pcm') || null } : {}),
    ...(form.has('emoji') ? { emoji: text(form, 'emoji') } : {}),
    ...(form.has('color_hex') ? { color_hex: text(form, 'color_hex') } : {}),
  };
  try {
    await adminApi(routes.admin.category(id), { method: 'PATCH', body });
  } catch (e) {
    return failed(e);
  }
  revalidatePath('/categories');
  return {
    done: switchTo === 'on' ? 'Switched on.' : switchTo === 'off' ? 'Switched off.' : 'Saved.',
    error: null,
  };
}
