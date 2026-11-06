'use server';
/** Staff and role changes (owners only). The API enforces the four-eyes rule and logs each change. */
import { revalidatePath } from 'next/cache';
import { AdminApiError, adminApi } from '../../../lib/api';
import { roleName } from '../../../lib/roles';

export interface StaffState {
  message: string | null;
  error: boolean;
}

async function run(work: () => Promise<unknown>, done: string): Promise<StaffState> {
  try {
    await work();
  } catch (e) {
    return { message: e instanceof AdminApiError ? e.message : 'That did not work.', error: true };
  }
  revalidatePath('/staff');
  return { message: done, error: false };
}

/** The category picker's choice: null for every category, or the ticked ones. */
function categoriesFrom(form: FormData): string[] | null {
  if (form.get('categories_mode') !== 'some') return null;
  return form.getAll('category').map(String);
}

export async function addStaff(_state: StaffState, form: FormData): Promise<StaffState> {
  const email = String(form.get('email') ?? '');
  const categories = categoriesFrom(form);
  if (categories && categories.length === 0) return { message: 'Tick at least one category.', error: true };
  return run(
    () =>
      adminApi('/admin/staff', {
        method: 'POST',
        body: { email, name: String(form.get('name') ?? ''), categories },
      }),
    `${email} added. Grant them a role next.`,
  );
}

/** Which question categories someone works on (Questions, Question bank, import, reports). */
export async function setCategories(_state: StaffState, form: FormData): Promise<StaffState> {
  const id = String(form.get('id') ?? '');
  const categories = categoriesFrom(form);
  if (categories && categories.length === 0) return { message: 'Tick at least one category.', error: true };
  return run(
    () =>
      adminApi(`/admin/staff/${encodeURIComponent(id)}/categories`, { method: 'PUT', body: { categories } }),
    categories ? 'Categories saved.' : 'They work on every category now.',
  );
}

export async function grantRole(_state: StaffState, form: FormData): Promise<StaffState> {
  const id = String(form.get('id') ?? '');
  const role = String(form.get('role') ?? '');
  const expires = String(form.get('expires') ?? '');
  return run(
    () =>
      adminApi(`/admin/staff/${encodeURIComponent(id)}/roles`, {
        method: 'POST',
        body: {
          role,
          reason: String(form.get('reason') ?? ''),
          ...(expires ? { expires_at: new Date(`${expires}T23:59:59+01:00`).toISOString() } : {}),
        },
      }),
    `${roleName(role)} granted.`,
  );
}

export async function approveRole(id: string, role: string): Promise<StaffState> {
  return run(
    () =>
      adminApi(`/admin/staff/${encodeURIComponent(id)}/roles/${encodeURIComponent(role)}/approve`, {
        method: 'POST',
      }),
    `${roleName(role)} approved.`,
  );
}

export async function revokeRole(id: string, role: string): Promise<StaffState> {
  return run(
    () =>
      adminApi(`/admin/staff/${encodeURIComponent(id)}/roles/${encodeURIComponent(role)}`, {
        method: 'DELETE',
      }),
    `${roleName(role)} removed.`,
  );
}
