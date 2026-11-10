/** Steps the end-to-end tests share. */
import { execFileSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';

export const API = 'http://localhost:3100';

/**
 * A staff member with these roles, signed in to the admin API (outside production, staff on the
 * list sign in without Google). Returns the headers for their requests.
 */
export async function staffHeaders(
  request: APIRequestContext,
  roles: string,
): Promise<Record<string, string>> {
  const email = `e2e-staff-${randomInt(1e9)}@sheyyousabi.app`;
  const db = new URL(process.env.TEST_PG_ADMIN_URL ?? 'postgres://postgres@127.0.0.1:5432/postgres');
  db.pathname = '/sheyyousabi_e2e';
  execFileSync('pnpm', ['--filter', '@sheyyousabi/api', 'admin:add', email, 'E2E Staff', roles], {
    cwd: path.resolve(process.cwd(), '../..'),
    env: { ...process.env, DATABASE_URL: db.toString() },
    stdio: 'ignore',
  });
  const session = await (await request.post(`${API}/admin/auth/dev`, { data: { email } })).json();
  return { authorization: `Bearer ${session.token as string}` };
}

/** A second player needs their own browser: a new context with the project's phone settings. */
export async function newPlayer(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ ...test.info().project.use });
  return context.newPage();
}

async function sentCodes(): Promise<string[]> {
  const log = await readFile(path.join(test.info().project.testDir, '.output/api.log'), 'utf8');
  return [...log.matchAll(/code is (\d{6})/g)].map((m) => m[1]!);
}

/**
 * Sends a sign-in code and types it in. Development "sends" codes by writing them to the API's
 * log, so the test reads the newest one from there.
 */
export async function enterPhoneCode(page: Page, phone: string) {
  const before = (await sentCodes()).length;
  await page.getByTestId('phone').fill(phone);
  await page.getByTestId('send-code').click();
  await expect(page.getByText('6-digit code', { exact: true })).toBeVisible();
  await expect.poll(async () => (await sentCodes()).length).toBeGreaterThan(before);
  await page.getByTestId('code').fill((await sentCodes()).at(-1)!);
}

/** An account signed in from "the Android app": a phone code straight through the API. */
export async function appAccount(request: APIRequestContext, phone: string): Promise<{ access: string }> {
  const before = (await sentCodes()).length;
  const sent = await (
    await request.post(`${API}/v1/auth/otp/send`, { data: { phone, platform: 'android' } })
  ).json();
  await expect.poll(async () => (await sentCodes()).length).toBeGreaterThan(before);
  const res = await request.post(`${API}/v1/auth/otp/verify`, {
    data: { request_id: sent.request_id, code: (await sentCodes()).at(-1)!, merge_guest: false },
  });
  return { access: (await res.json()).access as string };
}

/** Does what sends a code (a tap on "Send code", say), then returns that new code from the API's log. */
export async function codeSentBy(action: () => Promise<unknown>): Promise<string> {
  const before = (await sentCodes()).length;
  await action();
  await expect.poll(async () => (await sentCodes()).length).toBeGreaterThan(before);
  return (await sentCodes()).at(-1)!;
}

/** An account made with an email code straight through the API, as an adult with a username. */
export async function emailAccount(
  request: APIRequestContext,
  email: string,
  username: string,
): Promise<{ access: string; id: string }> {
  const before = (await sentCodes()).length;
  const sent = await (
    await request.post(`${API}/v1/auth/email/send`, { data: { email, platform: 'android' } })
  ).json();
  await expect.poll(async () => (await sentCodes()).length).toBeGreaterThan(before);
  const res = await request.post(`${API}/v1/auth/email/verify`, {
    data: { request_id: sent.request_id, code: (await sentCodes()).at(-1)!, merge_guest: false },
  });
  const body = (await res.json()) as { access: string; user: { id: string } };
  const auth = { authorization: `Bearer ${body.access}` };
  await request.post(`${API}/v1/me/age`, { headers: auth, data: { age_band: '18_plus' } });
  await request.patch(`${API}/v1/me`, { headers: auth, data: { username } });
  return { access: body.access, id: body.user.id };
}

/** Like a phone code, by email (step 2.10): codes go to the API's log in development too. */
export async function enterEmailCode(page: Page, email: string) {
  const before = (await sentCodes()).length;
  await page.getByTestId('email').fill(email);
  await page.getByTestId('send-code').click();
  await expect(page.getByText(/^We sent a 6-digit code to /)).toBeVisible();
  await expect.poll(async () => (await sentCodes()).length).toBeGreaterThan(before);
  await page.getByTestId('code').fill((await sentCodes()).at(-1)!);
}

/** A new account from scratch: phone code, then username and age. */
export async function signUp(page: Page, phone: string, username: string) {
  await page.goto('/sign-in');
  await enterPhoneCode(page, phone);
  await expect(page).toHaveURL(/\/profile-setup$/);
  await page.getByTestId('username').fill(username);
  await page.getByTestId('age-18_plus').click();
  await page.getByTestId('profile-continue').click();
  await expect(page.getByTestId('greeting')).toHaveText(`Hi, ${username}`);
}

export const uniqueName = (prefix: string) => `${prefix}_${Date.now().toString(36).slice(-6)}`;

/** A fresh Nigerian mobile number, so retries never hit one number's code limits. */
export const randomPhone = () => `0803 ${String(Math.floor(Math.random() * 10_000_000)).padStart(7, '0')}`;

export async function playTasteTest(page: Page) {
  for (let i = 0; i < 3; i++) {
    await expect(page.getByTestId('question-text')).toBeVisible();
    await page.getByTestId('option-0').click();
    await expect(page.getByTestId('reveal')).toBeVisible();
    await page.getByTestId('next').click();
  }
  await expect(page.getByTestId('taste-score')).toBeVisible();
}

/** Three duel questions, then the round review, then on to whatever comes next. */
export async function playRound(page: Page) {
  for (let i = 0; i < 3; i++) {
    await expect(page.getByTestId('question-text')).toBeVisible();
    await page.getByTestId(`option-${i % 2}`).click();
    await expect(page.getByTestId('reveal')).toBeVisible();
    await page.getByTestId('next').click();
  }
  await expect(page.getByTestId('round-review')).toBeVisible();
  await expect(page.getByTestId('review-continue')).toBeEnabled();
  await page.getByTestId('review-continue').click();
}

export async function pickCategory(page: Page) {
  await page.locator('[data-testid^="category-"]').first().click();
}
