/**
 * Buying coins on the website through Paystack (the owner's ask of 7 Nov 2026). The e2e API uses
 * a stand-in Paystack that says paid for anything started, so this checks the game's side: guests
 * sign in first, an email for the receipt, Paystack's pop-up over the shop (a stand-in for its
 * script here), Paystack's page when the pop-up can't load, and the coins afterwards.
 */
import { expect, test, type Page } from '@playwright/test';
import {
  API,
  appAccount,
  enterEmailCode,
  enterPhoneCode,
  playTasteTest,
  randomPhone,
  uniqueName,
} from './helpers';

const INLINE_JS = 'https://js.paystack.co/v2/inline.js';

/** Paystack's pop-up script, standing in: shows "checkout", then says paid or closed. */
async function popupSays(page: Page, says: 'onSuccess' | 'onCancel') {
  await page.route(INLINE_JS, (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `window.PaystackPop = function () {};
        window.PaystackPop.prototype.resumeTransaction = function (code, cb) {
          window.__paystackCode = code;
          setTimeout(function () { cb.onLoad && cb.onLoad({}); }, 10);
          setTimeout(function () { cb.${says}({ reference: 'from-popup' }); }, 300);
        };`,
    }),
  );
}

test('a guest signs in to buy, gives an email for the receipt, pays and gets the coins', async ({ page }) => {
  // No pop-up (Paystack's script blocked): Paystack's own page, which comes back to the shop.
  await page.route(INLINE_JS, (route) => route.abort());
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

test('backing out at "sign in to buy" asks what stopped them', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('start').click();
  await playTasteTest(page);
  await page.getByTestId('later').click();
  await page.getByTestId('tab-shop').click();
  await page.getByTestId('pack-coins_small').click();
  await expect(page.getByTestId('web-checkout-sheet')).toContainText('Sign in to buy coins');
  await page.getByTestId('web-checkout-sheet').getByText('Not now', { exact: true }).click();
  // "What stopped you?", with "I don't want to sign in" first; the staff get the answer.
  await expect(page.getByTestId('backout-sheet')).toContainText('What stopped you?');
  await expect(page.getByTestId('why-no_account')).toHaveText("I don't want to sign in");
  await page.getByTestId('why-no_account').click();
  await page.getByTestId('backout-send').click();
  await expect(page.getByTestId('backout-thanks')).toBeVisible();
});

test('Paystack opens over the shop: paying there adds the coins without leaving the game', async ({
  page,
}) => {
  await popupSays(page, 'onSuccess');
  await page.goto('/sign-in?with=email');
  await enterEmailCode(page, `popup-${Date.now()}@example.com`);
  await expect(page).toHaveURL(/\/profile-setup$/);
  await page.getByTestId('username').fill(uniqueName('popup'));
  await page.getByTestId('age-18_plus').click();
  await page.getByTestId('profile-continue').click();
  await expect(page.getByTestId('greeting')).toBeVisible();

  await page.getByTestId('tab-shop').click();
  await expect(page.getByTestId('shop-balance')).toBeVisible();
  const before = Number((await page.getByTestId('shop-balance').innerText()).replace(/\D/g, ''));
  // An email account isn't asked for one: straight to Paystack.
  await page.getByTestId('pack-coins_small').click();
  await expect(page.getByTestId('shop-note')).toHaveText('Payment received! 500 coins are in your wallet.');
  expect(
    await page.evaluate(() => (window as unknown as { __paystackCode?: string }).__paystackCode),
  ).toMatch(/^fake_sys_[0-9a-f]{24}$/);
  // Never left the shop.
  await expect(page).toHaveURL(/\/shop$/);
  await expect(page.getByTestId('shop-balance')).toHaveText(
    `${(before + 500).toLocaleString('en-NG')} coins`,
  );
});

test('the Android shop opens the website signed in as the app’s account, and Paystack for the pack', async ({
  page,
  request,
}) => {
  await popupSays(page, 'onSuccess');
  // "The app": an account, and its one-time link to the website.
  const app = await appAccount(request, randomPhone());
  const link = await request.post(`${API}/v1/auth/handoff`, {
    headers: { authorization: `Bearer ${app.access}` },
  });
  const { url } = (await link.json()) as { url: string };

  // A browser that wasn't signed in: the link signs it in, then Paystack opens for that pack.
  await page.goto(`${url}&sku=coins_medium`);
  // A phone account has no email yet: asked once, for Paystack's receipt.
  await expect(page.getByTestId('web-checkout-sheet')).toContainText('Where should the receipt go?');
  await page.getByTestId('shop-email').fill('app-buyer@example.com');
  await page.getByTestId('shop-email-continue').click();
  await expect(page.getByTestId('shop-note')).toHaveText('Payment received! 1,000 coins are in your wallet.');
  await expect(page).toHaveURL(/\/shop$/);
  await expect(page.getByTestId('shop-balance')).toHaveText('1,000 coins');
  // The coins are on the app's account.
  const wallet = await request.get(`${API}/v1/wallet`, {
    headers: { authorization: `Bearer ${app.access}` },
  });
  expect((await wallet.json()).coins).toBe(1000);

  // The link worked once: opening it again goes to sign in.
  await page.goto(`${url}&sku=coins_medium`);
  await expect(page).toHaveURL(/\/sign-in\?then=shop$/);
});
