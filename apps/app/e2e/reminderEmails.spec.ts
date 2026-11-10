/**
 * Welcome and reminder emails (the owner's OK'd mock-up of 10 Nov 2026): a player who signed up
 * by email switches them off in Settings, and the link at the bottom of every email stops them
 * without signing in and can turn them back on.
 */
import { createHmac } from 'node:crypto';
import { expect, test } from '@playwright/test';
import {
  emailAccount,
  enterEmailCode,
  playTasteTest,
  randomPhone,
  codeSentBy,
  signUp,
  uniqueName,
} from './helpers';

/** The browser tests' API runs without OTP_SECRET, so it signs links with its development one. */
const DEV_SECRET = 'dev-only-otp-secret-not-for-production-use';
const stopCode = (userId: string) =>
  createHmac('sha256', DEV_SECRET).update(`reminder-emails:${userId}`).digest('base64url').slice(0, 24);

test('a player who signed up by email switches reminder emails off in Settings', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('start').click();
  await playTasteTest(page);
  await page.getByTestId('signin-email').click();
  const tag = Date.now().toString(36);
  await enterEmailCode(page, `rem.${tag}@example.com`);
  await expect(page).toHaveURL(/\/profile-setup$/);
  await page.getByTestId('username').fill(`rem_${tag}`);
  await page.getByTestId('age-18_plus').click();
  await page.getByTestId('profile-continue').click();
  await expect(page.getByTestId('greeting')).toBeVisible();

  await page.goto('/settings');
  const row = page.getByTestId('reminder-emails-row');
  await expect(row).toContainText('Reminder emails');
  await expect(row).toContainText('At most one a week, to rem•••@example.com.');
  await expect(row).toHaveAttribute('aria-checked', 'true');
  await row.click();
  await expect(row).toHaveAttribute('aria-checked', 'false');
  await page.reload();
  await expect(page.getByTestId('reminder-emails-row')).toHaveAttribute('aria-checked', 'false');
});

test('the link in an email stops reminders without signing in, and can turn them back on', async ({
  page,
  request,
}) => {
  const tag = Date.now().toString(36);
  const player = await emailAccount(request, `link.${tag}@example.com`, uniqueName('lnk'));

  await page.goto(`/emails/stop?u=${player.id}&t=${stopCode(player.id)}`);
  await expect(page.getByTestId('emails-off')).toHaveText('No more reminder emails');
  await expect(page.getByTestId('emails-stop')).toContainText(
    "We won't send reminders to lin•••@example.com any more.",
  );
  const me = async () =>
    (await (
      await request.get('http://localhost:3100/v1/me', {
        headers: { authorization: `Bearer ${player.access}` },
      })
    ).json()) as { email_reminders: boolean };
  expect((await me()).email_reminders).toBe(false);

  await page.getByTestId('emails-again').click();
  await expect(page.getByTestId('emails-on')).toHaveText('Reminder emails are back on');
  expect((await me()).email_reminders).toBe(true);

  // A link with the wrong code changes nothing.
  await page.goto(`/emails/stop?u=${player.id}&t=${'A'.repeat(24)}`);
  await expect(page.getByTestId('emails-bad-link')).toBeVisible();
  expect((await me()).email_reminders).toBe(true);
});

test('a player who signed up with a phone number adds their email from Home', async ({ page }) => {
  await signUp(page, randomPhone(), uniqueName('ph'));
  const card = page.getByTestId('email-card');
  await expect(card).toContainText('Get streak reminders by email');

  // "Not now" hides it (for 5 days), also after a reload.
  await page.getByTestId('email-card-later').click();
  await expect(card).toBeHidden();
  await page.reload();
  await expect(page.getByTestId('greeting')).toBeVisible();
  await expect(page.getByTestId('email-card')).toBeHidden();
  await page.evaluate(() => localStorage.removeItem('sheyyousabi.emailCard.hiddenUntil'));
  await page.reload();

  await page.getByTestId('email-card-add').click();
  await expect(page).toHaveURL(/\/add-email$/);
  const address = `ph.${Date.now().toString(36)}@example.com`;
  await page.getByTestId('add-email').fill(address);
  const code = await codeSentBy(() => page.getByTestId('add-email-send').click());
  await expect(page.getByText(`We sent a 6-digit code to ${address}.`, { exact: false })).toBeVisible();
  await page.getByTestId('add-email-code').fill(code);

  // Back on the Home it came from.
  await expect(page).toHaveURL(/\/home(\?|$)/);
  await expect(page.getByTestId('email-card-saved')).toHaveText(
    `✓ Reminders will go to ${address.slice(0, 3)}•••@example.com`,
  );
  await page.goto('/settings');
  await expect(page.getByTestId('reminder-emails-row')).toHaveAttribute('aria-checked', 'true');
});
