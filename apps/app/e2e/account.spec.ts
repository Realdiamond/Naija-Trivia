/**
 * Your data and your account (build plan step 2.8a): a player downloads a copy of their data
 * from Settings and deletes their account; the web's /delete-account tells a signed-out visitor
 * how (Google Play's account deletion rule).
 */
import { expect, test } from '@playwright/test';
import { API, randomPhone, signUp, uniqueName } from './helpers';

test('a player downloads their data, then deletes their account for good', async ({ page, request }) => {
  await page.goto('/');
  const guest = page.waitForResponse(
    (r) => r.url().endsWith('/v1/auth/guest') && r.request().method() === 'POST',
  );
  await page.getByTestId('start').click();
  const signedIn = (await (await guest).json()) as { access: string; user: { id: string } };
  await expect(page).toHaveURL(/\/taste$/);
  await page.goto('/home');
  await page.getByTestId('tab-profile').click();
  await page.getByTestId('me-link-settings').click();
  await expect(page).toHaveURL(/\/settings$/);

  const download = page.waitForEvent('download');
  await page.getByTestId('download-data').click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^sheyyousabi-data-\d{4}-\d{2}-\d{2}\.json$/);
  await expect(page.getByTestId('download-note')).toContainText('Your data is ready');

  await page.getByTestId('open-delete').click();
  await expect(page).toHaveURL(/\/delete-account$/);
  await expect(page.getByTestId('delete-account')).toHaveAttribute('aria-disabled', 'true');
  await page.getByTestId('delete-confirm-word').fill('delete');
  await page.getByTestId('delete-account').click();
  await expect(page).toHaveURL(/\/welcome$/);

  const me = await request.get(`${API}/v1/me`, { headers: { authorization: `Bearer ${signedIn.access}` } });
  expect(me.status()).toBe(401);
});

test('the web page for deleting an account tells a signed-out visitor how', async ({ page }) => {
  await page.goto('/delete-account');
  await expect(page.getByText('Delete your account')).toBeVisible();
  await expect(page.getByTestId('delete-sign-in')).toBeVisible();
  await expect(page.getByText(/help@sheyyousabi\.app/)).toBeVisible();
});

test('signing out asks first when downloaded practice packs would leave the phone', async ({ page }) => {
  await signUp(page, randomPhone(), uniqueName('out'));
  // A pack saved for offline play on this phone.
  await page.evaluate(() =>
    localStorage.setItem(
      'sheyyousabi.practice',
      JSON.stringify({ packs: { food: {} }, plays: {}, queue: [] }),
    ),
  );
  await page.goto('/');
  await page.getByTestId('tab-profile').click();
  await page.getByTestId('me-link-settings').click();

  await page.getByTestId('sign-out').click();
  await expect(page.getByTestId('sign-out-dialog')).toContainText('practice packs');
  await page.getByTestId('sign-out-dialog').getByRole('button', { name: 'Stay signed in' }).click();
  await expect(page.getByTestId('sign-out-dialog')).toBeHidden();
  await expect(page).toHaveURL(/\/settings$/);

  await page.getByTestId('sign-out').click();
  await page.getByTestId('sign-out-dialog').getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/welcome$/);
});

test("a setting that doesn't save goes back and says so", async ({ page }) => {
  await signUp(page, randomPhone(), uniqueName('set'));
  await page.getByTestId('tab-profile').click();
  await page.getByTestId('me-link-settings').click();
  await expect(page.getByRole('heading', { name: 'Privacy' })).toBeVisible();
  await page.route('**/v1/me', (route) =>
    route.request().method() === 'PATCH' ? route.abort() : route.continue(),
  );
  // The whole row is the switch.
  const toggle = page.getByTestId('discoverable-row');
  const before = await toggle.isChecked();
  await toggle.click();
  await expect(page.getByTestId('save-failed')).toHaveText("Couldn't save that. Try again.");
  await expect(toggle).toBeChecked({ checked: before });
});
