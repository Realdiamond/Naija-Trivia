'use server';
/** Staff sign-in and sign-out (doc 18 §16): the API checks the staff list and starts the session. */
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { AdminSessionResponse } from '@sheyyousabi/shared-types';
import { AdminApiError, adminApi, SESSION_COOKIE } from '../../lib/api';

export interface SignInState {
  error: string | null;
}

const LAST_PAGE_COOKIE = 'wsa_last';
const SESSION_UNTIL_COOKIE = 'wsa_session_until';

async function keep(session: AdminSessionResponse): Promise<void> {
  const jar = await cookies();
  const expires = new Date(session.expires_at);
  jar.set(SESSION_COOKIE, session.token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/',
    expires,
  });
  // When it ends, readable by the page so it can warn before then (not a secret).
  jar.set(SESSION_UNTIL_COOKIE, session.expires_at, {
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/',
    expires,
  });
}

/** The console page they were on, if it is one of ours: back there after signing in again. */
async function backTo(): Promise<string> {
  const last = (await cookies()).get(LAST_PAGE_COOKIE)?.value;
  const page = last ? decodeURIComponent(last) : '';
  return page.startsWith('/') && !page.startsWith('//') && !page.startsWith('/login') ? page : '/';
}

async function signIn(path: string, body: object): Promise<SignInState> {
  try {
    await keep(await adminApi<AdminSessionResponse>(path, { method: 'POST', body, token: null }));
  } catch (error) {
    return { error: error instanceof AdminApiError ? error.message : 'The API is not answering. Try again.' };
  }
  redirect(await backTo());
}

export async function signInWithGoogle(idToken: string): Promise<SignInState> {
  return signIn('/admin/auth/google', { id_token: idToken });
}

/** Development only: the API has no such route in production. */
export async function devSignIn(_state: SignInState, form: FormData): Promise<SignInState> {
  return signIn('/admin/auth/dev', { email: String(form.get('email') ?? '') });
}

export async function signOut(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await adminApi('/admin/auth/logout', { method: 'POST', token }).catch(() => undefined);
  jar.delete(SESSION_COOKIE);
  jar.delete(SESSION_UNTIL_COOKIE);
  // Signing out on purpose: the next sign-in starts at the beginning.
  jar.delete(LAST_PAGE_COOKIE);
  redirect('/login');
}
