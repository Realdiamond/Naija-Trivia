/**
 * The installable web app (build plan step 2.8c): the service worker keeps the app's files, so a
 * repeat visit doesn't download them again and the app still opens offline; from the second
 * visit Home offers to install it. Headless Chromium never offers its install prompt by itself,
 * so the test plays the browser's part.
 */
import { expect, test, type Page } from '@playwright/test';
import { playTasteTest } from './helpers';

const offerInstall = (page: Page) =>
  page.evaluate(() => {
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt: async () => {
        (window as unknown as { prompted: boolean }).prompted = true;
      },
      userChoice: Promise.resolve({ outcome: 'accepted' }),
    });
    window.dispatchEvent(event);
  });

test('the web app keeps its files on the phone and opens without a connection', async ({ page, context }) => {
  await page.goto('/');
  await expect(page.getByTestId('start')).toBeVisible();
  // The worker takes over and keeps the shell and what the page had already loaded.
  await page.waitForFunction(
    async () => {
      if (!navigator.serviceWorker.controller) return false;
      const files = await (await caches.open('sheyyousabi-files-v1')).keys();
      const shell = await (await caches.open('sheyyousabi-shell-v1')).match('/__shell');
      return Boolean(shell) && files.some((request) => request.url.includes('/_expo/static/js/'));
    },
    undefined,
    { timeout: 20_000 },
  );

  const bundles: { url: string; fromWorker: boolean }[] = [];
  page.on('response', (r) => {
    if (r.url().includes('/_expo/static/js/'))
      bundles.push({ url: r.url(), fromWorker: r.fromServiceWorker() });
  });
  await page.reload();
  await expect(page.getByTestId('start')).toBeVisible();
  expect(bundles.length).toBeGreaterThan(0);
  expect(bundles.filter((b) => !b.fromWorker)).toEqual([]);

  // No connection at all: the app still opens, from the phone.
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('start')).toBeVisible();
  await expect(page.getByText('Naija trivia with your own people.')).toBeVisible();
});

// Android browsers get the Play Store app instead (getApp.spec.ts): this is Chrome on a computer.
const COMPUTER_CHROME =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

test('from the second visit, Home offers to install the web app', async ({ browser }) => {
  const context = await browser.newContext({ ...test.info().project.use, userAgent: COMPUTER_CHROME });
  const page = await context.newPage();
  await page.goto('/');
  await page.getByTestId('start').click();
  await playTasteTest(page);
  await page.getByTestId('later').click();
  await expect(page.getByTestId('greeting')).toBeVisible();
  await offerInstall(page);
  // Not on the first visit.
  await expect(page.getByTestId('install-card')).toHaveCount(0);

  await page.reload();
  await expect(page.getByTestId('greeting')).toBeVisible();
  await offerInstall(page);
  await expect(page.getByTestId('install-card')).toBeVisible();
  await expect(page.getByTestId('install-card')).toContainText('Put Shey You Sabi? on your home screen');
  // "Not now" waits a week.
  await page.getByTestId('install-later').click();
  await expect(page.getByTestId('install-card')).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('greeting')).toBeVisible();
  await offerInstall(page);
  await expect(page.getByTestId('install-card')).toHaveCount(0);

  // Install shows the browser's own prompt.
  await page.evaluate(() => localStorage.removeItem('install.dismissedAt'));
  await page.reload();
  await expect(page.getByTestId('greeting')).toBeVisible();
  await offerInstall(page);
  await page.getByTestId('install-app').click();
  await expect(page.getByTestId('install-card')).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { prompted?: boolean }).prompted)).toBe(true);
  await expect(page.getByTestId('play-card')).toHaveCount(0);
  await context.close();
});

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1';

test.describe('on an iPhone', () => {
  test.use({ userAgent: IPHONE, permissions: ['clipboard-read', 'clipboard-write'] });

  test('Home shows the three taps from the first visit, and Settings keeps them', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('start').click();
    await playTasteTest(page);
    await page.getByTestId('later').click();
    await expect(page.getByTestId('greeting')).toBeVisible();
    await expect(page.getByTestId('install-card')).toContainText('Add it to your home screen in three taps');
    await page.getByTestId('install-how').click();
    const guide = page.getByTestId('install-guide');
    await expect(guide).toContainText('Put Shey You Sabi? on your iPhone');
    await expect(guide.getByTestId('install-step-1')).toContainText('Tap Share');
    await expect(guide.getByTestId('install-step-2')).toContainText('Add to Home Screen');
    await expect(guide.getByTestId('install-step-3')).toContainText('Tap Add');
    // Safari can add it: no "open in Safari" step.
    await expect(guide.getByTestId('install-in-app')).toHaveCount(0);
    await page.getByTestId('install-got-it').click();
    await expect(guide).toHaveCount(0);

    await page.goto('/settings');
    await page.getByTestId('open-add-to-home').click();
    await expect(page.getByTestId('install-guide')).toContainText('Tap Share');
  });

  test('the iPhone link opened inside Instagram says to open it in Safari, with the link', async ({
    browser,
  }) => {
    const inApp = await browser.newContext({
      userAgent: `${IPHONE} Instagram 300.0.0.0`,
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    const p = await inApp.newPage();
    await p.goto('/iphone');
    await expect(p.getByTestId('install-in-app')).toContainText('First, open this page in Safari');
    await p.getByTestId('install-copy').click();
    await expect(p.getByTestId('install-in-app')).toContainText('Copied');
    expect(await p.evaluate(() => navigator.clipboard.readText())).toBe('http://localhost:8082/iphone');
    await p.getByTestId('iphone-play').click();
    await expect(p.getByTestId('start')).toBeVisible();
    await inApp.close();
  });
});

test('the iPhone link on an Android phone points to Google Play too', async ({ page }) => {
  await page.goto('/iphone');
  await expect(page.getByTestId('install-step-1')).toBeVisible();
  await expect(page.getByTestId('iphone-play-store')).toBeVisible();
});
