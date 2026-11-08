/**
 * The web app points players to the Android app on Google Play (the owner's ask of 8 Nov 2026):
 * "Get the app" on Welcome and a card on Home in an Android browser, a QR code in the side menu
 * on a computer, and nothing of it on an iPhone (no App Store app yet). The test's phone is a
 * Pixel 7, so an Android browser.
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { playTasteTest } from './helpers';

const PLAY = 'https://play.google.com/store/apps/details?id=ng.sheyyousabi.app';
const COMPUTER =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1';

/** Taps `target` and returns the address the new tab opened (the Play page isn't really loaded). */
async function opens(context: BrowserContext, tap: () => Promise<void>): Promise<string> {
  await context.route('https://play.google.com/**', (route) =>
    route.fulfill({ status: 200, body: 'Google Play' }),
  );
  const [tab] = await Promise.all([context.waitForEvent('page'), tap()]);
  const url =
    tab.url() === 'about:blank' ? (await tab.waitForURL(/play\.google\.com/), tab.url()) : tab.url();
  await tab.close();
  return url;
}

async function toHome(page: Page) {
  await page.getByTestId('start').click();
  await playTasteTest(page);
  await page.getByTestId('later').click();
  await expect(page.getByTestId('greeting')).toBeVisible();
}

test('in an Android browser, Welcome and Home offer the app on Google Play', async ({ page, context }) => {
  await page.goto('/welcome');
  await expect(page.getByTestId('welcome-get-app')).toHaveText('Get the app');
  expect(await opens(context, () => page.getByTestId('welcome-get-app').click())).toBe(PLAY);

  // Home has the card from the first visit, and no "add to home screen" card.
  await toHome(page);
  const card = page.getByTestId('play-card');
  await expect(card).toContainText('Shey You Sabi? is on Google Play');
  await expect(page.getByTestId('install-card')).toHaveCount(0);
  expect(await opens(context, () => page.getByTestId('play-card-get').click())).toBe(PLAY);

  // "Not now" waits a week.
  await page.getByTestId('play-card-later').click();
  await expect(card).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('greeting')).toBeVisible();
  await expect(card).toHaveCount(0);
});

test('on a computer, the side menu has a QR code for Google Play', async ({ browser }) => {
  const context = await browser.newContext({
    ...test.info().project.use,
    userAgent: COMPUTER,
    viewport: { width: 1280, height: 860 },
    isMobile: false,
    hasTouch: false,
  });
  const page = await context.newPage();
  await page.goto('/welcome');
  await expect(page.getByTestId('start')).toBeVisible();
  await expect(page.getByTestId('welcome-get-app')).toHaveCount(0);
  await toHome(page);
  await expect(page.getByTestId('nav-get-app')).toContainText('Get the Android app');
  await expect(page.getByTestId('play-card')).toHaveCount(0);
  expect(await opens(context, () => page.getByTestId('nav-get-app-link').click())).toBe(PLAY);
  await context.close();
});

test('on an iPhone, none of it: the web app is their app', async ({ browser }) => {
  const context = await browser.newContext({ ...test.info().project.use, userAgent: IPHONE });
  const page = await context.newPage();
  await page.goto('/welcome');
  await expect(page.getByTestId('start')).toBeVisible();
  await expect(page.getByTestId('welcome-get-app')).toHaveCount(0);
  await toHome(page);
  await expect(page.getByTestId('play-card')).toHaveCount(0);
  await context.close();
});
