/**
 * Buying coins on the website through Paystack (the owner's ask of 7 Nov 2026). The e2e API uses
 * a stand-in Paystack whose checkout comes straight back to the shop, paid, so this checks the
 * game's side: guests sign in first, an email for the receipt, and the coins on the way back.
 */
import { expect, test } from '@playwright/test';
import { enterPhoneCode, playTasteTest, randomPhone, uniqueName } from './helpers';

test('a guest signs in to buy, gives an email for the receipt, pays and gets the coins', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('start').click();
  await playTasteTest(page);
  await page.getByTestId('later').click();
  await page.getByTestId('tab-shop').click();

  // On the web the packs can be bought, through Paystack's page.
  await expect(page.getByTestId('shop-paystack')).toContainText('Paystack');
  await expect(page.getByTestId('shop-soon')).toHaveCount(0);
  await page.getByTestId('pack-coins_large').click();
  await expect(page.getByTestId('web-checkout-sheet')).toContainText('Sign in to buy coins');
  await page.getByTestId('shop-sign-in').click();
  await expect(page).toHaveURL(/\/sign-in\?then=shop$/);
  await enterPhoneCode(page, randomPhone());
  await expect(page).toHaveURL(/\/profile-setup$/);
  await page.getByTestId('username').fill(uniqueName('buyer'));
  await page.getByTestId('age-18_plus').click();
  await page.getByTestId('profile-continue').click();
  await expect(page.getByTestId('greeting')).toBeVisible();

  // A phone account has no email: asked once, for Paystack's receipt.
  await page.getByTestId('tab-shop').click();
  await expect(page.getByTestId('shop-balance')).toBeVisible();
  const before = Number((await page.getByTestId('shop-balance').innerText()).replace(/\D/g, ''));
  await page.getByTestId('pack-coins_large').click();
  await expect(page.getByTestId('web-checkout-sheet')).toContainText('Where should the receipt go?');
  await page.getByTestId('shop-email').fill('not an email');
  await page.getByTestId('shop-email-continue').click();
  await expect(page.getByText('Check the email address.')).toBeVisible();
  await page.getByTestId('shop-email').fill('buyer@example.com');
  await page.getByTestId('shop-email-continue').click();

  // Back from "Paystack": the server checked it was paid, the coins are in, the address is clean.
  await expect(page.getByTestId('shop-note')).toHaveText('Payment received! 2,200 coins are in your wallet.');
  await expect(page).toHaveURL(/\/shop$/);
  await expect(page.getByTestId('shop-balance')).toHaveText(
    `${(before + 2200).toLocaleString('en-NG')} coins`,
  );

  // A reload doesn't ask again or add more.
  await page.reload();
  await expect(page.getByTestId('shop-balance')).toHaveText(
    `${(before + 2200).toLocaleString('en-NG')} coins`,
  );
  await expect(page.getByTestId('shop-note')).toHaveCount(0);
});
