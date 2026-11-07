/**
 * Notifications on the web (step 2.5c): the screen says where this browser stands, and the
 * switches for each kind are kept on the account. Headless Chromium reports notifications as
 * blocked, so this checks that advice; real pushes are covered by the API's tests.
 */
import { expect, test } from '@playwright/test';
import { playTasteTest } from './helpers';

// Headless Chromium blocks notifications: as for a player whose browser blocked them. And the
// sheet hasn't been shown yet (the other tests count it as shown).
test.use({ storageState: { cookies: [], origins: [] } });

test('the notifications screen says what to do and keeps each switch', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('start').click();
  await playTasteTest(page);
  await page.getByTestId('later').click();
  await expect(page.getByTestId('greeting')).toHaveText('Hi, Guest');

  await page.getByTestId('open-notifications').click();
  await expect(page).toHaveURL(/\/notifications$/);
  // The real state here, and how to allow them, not just the switches.
  await expect(page.getByTestId('notify-status')).toContainText('Off on this phone');
  await expect(page.getByTestId('push-steps')).toContainText('bell with a line through it');
  await page.getByTestId('notify-allowed').click();
  await expect(page.getByTestId('notify-status')).toContainText('Still blocked here');

  const friends = page.getByRole('switch', { name: 'Friends' });
  await expect(friends).toBeChecked();
  await friends.click();
  await expect(friends).not.toBeChecked();
  // Kept on the account, not just on the screen.
  await expect
    .poll(async () => {
      await page.reload();
      return page.getByRole('switch', { name: 'Friends' }).isChecked();
    })
    .toBe(false);
  await expect(page.getByRole('switch', { name: 'Duels' })).toBeChecked();
});

test('after a game, a sheet says how to allow blocked notifications, once every 3 days', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('start').click();
  await playTasteTest(page);
  await page.getByTestId('later').click();
  await page.goto('/practice');
  await page.getByTestId('pack-food').click();
  for (let i = 0; i < 10; i++) {
    await expect(page.getByTestId('question-text')).toBeVisible();
    await page.getByTestId(`option-${i % 2}`).click();
    await expect(page.getByTestId('reveal')).toBeVisible();
    await page.getByTestId('next').click();
  }
  await expect(page.getByTestId('practice-score')).toBeVisible();
  const sheet = page.getByTestId('push-prompt');
  await expect(sheet).toContainText('Notifications are blocked');
  await expect(sheet.getByTestId('push-steps')).toBeVisible();
  await sheet.getByText('Not now').click();
  await expect(sheet).toHaveCount(0);

  // Not again straight away.
  await page.getByTestId('practice-again').click();
  await page.waitForTimeout(500);
  await expect(page.getByTestId('push-prompt')).toHaveCount(0);
});
