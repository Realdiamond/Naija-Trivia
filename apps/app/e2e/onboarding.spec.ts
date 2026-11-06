/**
 * First run on the web (UX §2.1): the taste test as a guest, signing up with a phone code,
 * picking a username, and staying signed in after a reload.
 */
import { expect, test } from '@playwright/test';
import { enterEmailCode, enterPhoneCode, playTasteTest, randomPhone } from './helpers';

test('a guest plays the taste test, signs up with a phone code and keeps their progress', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByTestId('start')).toBeVisible();

  // Pidgin changes the words at once.
  await page.getByTestId('language-pcm').click();
  await expect(page.getByTestId('start')).toHaveText(/Make we start/);
  await page.getByTestId('language-en').click();

  await page.getByTestId('start').click();
  await expect(page).toHaveURL(/\/taste$/);
  await expect(page.getByText('Question 1 of 3')).toBeVisible();
  await playTasteTest(page);
  await expect(page.getByTestId('taste-score')).toHaveText(/\d\/3/);

  // Save progress: phone codes are on in development.
  await page.getByTestId('signin-phone').click();
  await enterPhoneCode(page, randomPhone());

  // A new account picks a username, an avatar and an age band.
  await expect(page).toHaveURL(/\/profile-setup$/);
  const username = `e2e_${Date.now().toString(36)}`;
  // The rule shows when the box is left with a name that breaks it, not only on Continue.
  await page.getByTestId('username').fill('ab');
  await page.getByTestId('username').blur();
  await expect(page.getByText('use 3–20 letters, numbers or _')).toBeVisible();
  await page.getByTestId('username').fill(username);
  // The avatars scroll sideways: one from the end of the list.
  await page.getByTestId('setup-avatar-av_nollywood_beret').click();
  await expect(page.getByText('Nollywood · more outfits unlock as you level up')).toBeVisible();
  // Under 13 is explained at once, under the age choices.
  await page.getByTestId('age-under_13').click();
  await expect(page.getByTestId('age-error')).toContainText('for ages 13 and up');
  await page.getByTestId('profile-continue').click();
  await expect(page.getByText(/for ages 13 and up/)).toBeVisible();
  await page.getByTestId('age-18_plus').click();
  await page.getByTestId('profile-continue').click();

  // Home says "You're in" once, after setup.
  await expect(page).toHaveURL(/\/home\?welcome=1$/);
  await expect(page.getByTestId('home-welcome')).toContainText(`You're in, ${username}`);
  await expect(page.getByTestId('greeting')).toHaveText(`Hi, ${username}`);

  // The refresh cookie brings the same player back after a reload.
  await page.reload();
  await expect(page.getByTestId('greeting')).toHaveText(`Hi, ${username}`);
});

test('when the sign-in check fails, the save-progress card says so and Try again brings the buttons back', async ({
  page,
}) => {
  let fail = true;
  await page.route('**/v1/auth/methods', (route) => (fail ? route.abort() : route.continue()));
  await page.goto('/');
  await page.getByTestId('start').click();
  await playTasteTest(page);

  // Not "sign-in is not switched on": that would hide sign-up from someone who can use it.
  await expect(page.getByTestId('signin-methods-error')).toBeVisible();
  await expect(page.getByTestId('signin-none')).toHaveCount(0);
  fail = false;
  await page.getByTestId('signin-retry').click();
  await expect(page.getByTestId('signin-phone')).toBeVisible();
  await expect(page.getByTestId('signin-methods-error')).toHaveCount(0);
});

test('back on the code step returns to the number, still filled in', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('start').click();
  await playTasteTest(page);
  await page.getByTestId('signin-phone').click();
  const phone = randomPhone();
  await page.getByTestId('phone').fill(phone);
  await page.getByTestId('send-code').click();
  await expect(page.getByText('6-digit code', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page).toHaveURL(/\/sign-in/);
  // Still filled in (grouped as typed: 0803 123 4567).
  await expect(page.getByTestId('phone')).toHaveValue(phone.replace(/^(\d{4}) (\d{3})(\d{4})$/, '$1 $2 $3'));
});

test('the terms and the privacy policy open from sign-in, and at their own web address', async ({ page }) => {
  await page.goto('/privacy');
  await expect(page.getByRole('heading', { name: 'Privacy Policy' })).toBeVisible();
  await expect(page.getByText(/help@sheyyousabi\.app/).first()).toBeVisible();

  await page.goto('/');
  await page.getByTestId('start').click();
  await playTasteTest(page);
  await page.getByTestId('signin-phone').click();
  await page.getByRole('link', { name: 'Terms' }).click();
  await expect(page).toHaveURL(/\/terms$/);
  await expect(page.getByRole('heading', { name: 'Play fair' })).toBeVisible();
});

test('a guest signs up with a code by email instead', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('start').click();
  await playTasteTest(page);

  await page.getByTestId('signin-email').click();
  await expect(page).toHaveURL(/\/sign-in\?with=email$/);
  // Both kinds of code are on in development, so the player can switch.
  await page.getByTestId('switch-channel').click();
  await expect(page.getByTestId('phone')).toBeVisible();
  await page.getByTestId('switch-channel').click();
  await enterEmailCode(page, `e2e.${Date.now().toString(36)}@example.com`);

  await expect(page).toHaveURL(/\/profile-setup$/);
  const username = `em_${Date.now().toString(36)}`;
  await page.getByTestId('username').fill(username);
  await page.getByTestId('age-18_plus').click();
  await page.getByTestId('profile-continue').click();
  await expect(page.getByTestId('greeting')).toHaveText(`Hi, ${username}`);
});

test('a returning guest goes straight home and can play again', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('start').click();
  await playTasteTest(page);
  await page.getByTestId('later').click();
  await expect(page.getByTestId('greeting')).toHaveText('Hi, Guest');

  await page.goto('/');
  await expect(page).toHaveURL(/\/home$/);
  // The taste test again is at the bottom of the Play tab.
  await page.getByTestId('tab-play').click();
  await page.getByTestId('play-again').click();
  await expect(page.getByText('Question 1 of 3')).toBeVisible();
});

test("sign-in says what's wrong with a number or email, and Home's guest card leads there", async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('start').click();
  await playTasteTest(page);
  await page.getByTestId('later').click();
  await expect(page.getByTestId('greeting')).toHaveText('Hi, Guest');

  // Home keeps playing as its main thing: one plain button to the ways in.
  await page.getByTestId('home-save').click();
  await expect(page).toHaveURL(/\/sign-in$/);

  // "Send code" says what's missing instead of staying greyed out, and the message goes once it's right.
  await page.getByTestId('phone').fill('0803 123');
  await page.getByTestId('send-code').click();
  await expect(page.getByText(/not a Nigerian mobile number yet/)).toBeVisible();
  await page.getByTestId('phone').fill('0803 123 4567');
  await expect(page.getByText(/not a Nigerian mobile number yet/)).toBeHidden();

  await page.getByTestId('switch-channel').click();
  await page.getByTestId('email').fill('you@example');
  await page.getByTestId('email').blur();
  await expect(page.getByText('Check the email address. It looks like you@example.com.')).toBeVisible();
  await page.getByTestId('email').fill('you@example.com');
  await expect(page.getByText('Check the email address. It looks like you@example.com.')).toBeHidden();
});
