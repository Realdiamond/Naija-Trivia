/**
 * Shey You Sabi? inside Lagos Life (the owner's ask of 8 Nov 2026): the test plays Lagos Life's
 * part, a world page that frames /lagos-life/ the way their Games app does, and their SDK script
 * (the API runs a stand-in Vatar for the tests). The player comes in as their Lagos Life self,
 * picks a language, plays the taste test, sees the Lagos Life board, buys coins through Lagos
 * Life's pay sheet, and nothing their rules forbid shows.
 */
import { createServer, type Server } from 'node:http';
import { expect, test, type BrowserContext, type FrameLocator, type Page } from '@playwright/test';

// Lagos Life's world page, served by the test: a different site from the game (127.0.0.1 vs
// localhost), and a real local server, since Chromium won't let a public page frame localhost.
const WORLD_PORT = 8091;
const WORLD = `http://127.0.0.1:${WORLD_PORT}/`;
const WORLD_PAGE = `<!doctype html><body style="margin:0"><iframe src="http://localhost:8082/lagos-life/"
  sandbox="allow-scripts allow-same-origin allow-pointer-lock allow-forms" allow="autoplay; gamepad"
  referrerpolicy="no-referrer" style="border:0;width:375px;height:812px"></iframe></body>`;

let world: Server;
test.beforeAll(async () => {
  world = createServer((_req, res) => {
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end(WORLD_PAGE);
  });
  await new Promise<void>((resolve) => world.listen(WORLD_PORT, '127.0.0.1', resolve));
});
test.afterAll(() => new Promise<void>((resolve) => world.close(() => resolve())));
const SDK = 'https://lagoslife.app/sdk/vatar-games-v1.js';

/** Lagos Life's SDK, played by the test: Tunde from Lagos Life, a pay sheet that always pays. */
const FAKE_SDK = `
window.__scores = [];
window.Vatar = {
  init: async () => ({
    player: { id: 't_e2e_tunde', name: 'Tunde Lagos', avatar: null },
    session: 'fake:t_e2e_tunde:Tunde Lagos',
    mode: 'test',
    theme: 'light',
  }),
  session: async () => ({ session: 'fake:t_e2e_tunde:Tunde Lagos', exp: Date.now() + 900000 }),
  purchase: async (productId) => ({ purchaseId: 'fake:t_e2e_tunde:' + productId + ':' + Date.now(), productId }),
  onPurchase: () => () => {},
  purchases: async () => [],
  submitScore: async (n) => { window.__scores.push(n); return { best: n, accepted: true }; },
  leaderboard: async () => ({
    top: [{ rank: 1, name: 'Adaeze', score: 8940 }, { rank: 2, name: 'Kunle_Eko', score: 8215 }],
    me: { rank: 12, label: '#12', score: 1240 },
  }),
  onPause: () => () => {},
  onResume: () => () => {},
  onTheme: () => () => {},
};`;

async function lagosLife(context: BrowserContext): Promise<{ page: Page; game: FrameLocator }> {
  await context.route(SDK, (route) => route.fulfill({ contentType: 'text/javascript', body: FAKE_SDK }));
  const page = await context.newPage();
  await page.goto(WORLD);
  return { page, game: page.frameLocator('iframe') };
}

test('a Lagos Life player plays as themselves, sees the board and buys coins through Lagos Life', async ({
  context,
}) => {
  test.setTimeout(120_000);
  const { game } = await lagosLife(context);

  // Welcome: who they are, no sign-up, no consent banner (no usage stats there).
  await expect(game.getByTestId('welcome-lagos-life')).toHaveText('Playing as Tunde Lagos from Lagos Life');
  await expect(game.getByText('I have an account')).toHaveCount(0);
  await expect(game.getByTestId('consent-banner')).toHaveCount(0);
  await game.getByTestId('start').click();
  for (let i = 0; i < 3; i++) {
    await expect(game.getByTestId('question-text')).toBeVisible();
    await game.getByTestId('option-0').click();
    await expect(game.getByTestId('reveal')).toBeVisible();
    await game.getByTestId('next').click();
  }
  await game.getByTestId('taste-continue').click();

  // Home: their Lagos Life name, the board, no bell and nothing that sends them out.
  await expect(game.getByTestId('greeting')).toHaveText('Hi, Tunde_Lagos');
  await expect(game.getByTestId('lagos-life-board-me')).toContainText('#12');
  await expect(game.getByTestId('lagos-life-board')).toContainText('Adaeze');
  await expect(game.getByTestId('open-notifications')).toHaveCount(0);
  await expect(game.getByTestId('play-card')).toHaveCount(0);
  await expect(game.getByTestId('install-card')).toHaveCount(0);

  // The Daily: its XP goes to Lagos Life's board, which shows in place of sharing.
  await game.getByTestId('daily-banner').click();
  for (let seq = 1; seq <= 7; seq++) {
    await expect(game.getByText(`Question ${seq} of 7`)).toBeVisible();
    await expect(game.getByTestId('option-0')).toBeEnabled();
    await game.getByTestId(`option-${seq % 2}`).click();
    await expect(game.getByTestId('reveal')).toBeVisible();
    await game.getByTestId('next').click();
  }
  await expect(game.getByTestId('daily-title')).toBeVisible();
  // Home stays mounted under the result: the board on the result is the last one.
  await expect(game.getByTestId('lagos-life-board-me').last()).toContainText('#12');
  await expect(game.getByTestId('daily-share-text')).toHaveCount(0);
  await expect
    .poll(() =>
      game.locator('body').evaluate(() => (window as unknown as { __scores: number[] }).__scores.length),
    )
    .toBeGreaterThan(0);
  await game.getByRole('button', { name: 'Back' }).click();

  // Challenges go by username or a random opponent: no links to send from there.
  await game.getByTestId('challenge').click();
  await expect(game.getByRole('heading', { name: 'Start a duel' })).toBeVisible();
  await expect(game.getByTestId('send-link')).toHaveCount(0);
  await game.getByRole('button', { name: 'Back' }).click();

  // Coins: Lagos Life's pay sheet, checked by our server with Vatar.
  await game.getByTestId('tab-shop').click();
  await expect(game.getByTestId('shop-coins-title')).toHaveText('Coins, paid through Lagos Life');
  const before = Number((await game.getByTestId('shop-balance').innerText()).replace(/\D/g, ''));
  await game.getByTestId('pack-coins_medium').click();
  await expect(game.getByTestId('shop-note')).toHaveText('1,000 coins added. Enjoy!');
  await expect
    .poll(async () => Number((await game.getByTestId('shop-balance').innerText()).replace(/\D/g, '')))
    .toBe(before + 1000);
  await expect(game.getByTestId('shop-paystack')).toHaveCount(0);
});

test('/lagos-life/ in a normal tab says it is for Lagos Life', async ({ page }) => {
  await page.goto('/lagos-life/');
  await expect(page.getByTestId('lagos-life-outside')).toContainText('This page is for Lagos Life');
});
