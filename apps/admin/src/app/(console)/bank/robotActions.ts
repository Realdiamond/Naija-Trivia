'use server';
/** Making and revoking the question robot's key (owners). The API checks and logs both. */
import { revalidatePath } from 'next/cache';
import { routes, type AdminRobotKeyCreated } from '@sheyyousabi/shared-types';
import { AdminApiError, adminApi } from '../../../lib/api';

export interface RobotKeyState {
  error: string | null;
  /** The new key, shown this once. */
  created: AdminRobotKeyCreated | null;
  done: string | null;
}

const fail = (e: unknown): RobotKeyState => ({
  error: e instanceof AdminApiError ? e.message : 'That did not work. Check your connection and try again.',
  created: null,
  done: null,
});

const text = (form: FormData, name: string) => String(form.get(name) ?? '').trim();

export async function createRobotKey(_state: RobotKeyState, form: FormData): Promise<RobotKeyState> {
  try {
    const created = await adminApi<AdminRobotKeyCreated>(routes.admin.robotKeys(), {
      method: 'POST',
      body: { name: text(form, 'name'), reason: text(form, 'reason') },
    });
    revalidatePath('/bank');
    return { error: null, created, done: null };
  } catch (e) {
    return fail(e);
  }
}

export async function revokeRobotKey(_state: RobotKeyState, form: FormData): Promise<RobotKeyState> {
  try {
    await adminApi(routes.admin.robotKeyRevoke(text(form, 'id')), {
      method: 'POST',
      body: { reason: text(form, 'reason') },
    });
    revalidatePath('/bank');
    return { error: null, created: null, done: 'Revoked. The robot can no longer add questions with it.' };
  } catch (e) {
    return fail(e);
  }
}
