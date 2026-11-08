import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';
import { newPlayer } from './helpers';

/** The page's room connection, routed so a test can cut it and let it back. */
async function cuttable(page: Page) {
  const state = { blocked: false, open: [] as WebSocketRoute[] };
  await page.routeWebSocket(/token=/, (ws) => {
    if (state.blocked) {
      ws.close({ code: 1011 });
      return;
    }
    ws.connectToServer();
    state.open.push(ws);
  });
  return {
    cut: () => {
      state.blocked = true;
      for (const ws of state.open) ws.close({ code: 1011 });
      state.open = [];
    },
    restore: () => {
      state.blocked = false;
    },
  };
}

test('a lost room connection says so at the top, hiding nothing, and goes once it is back', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const tolu = await newPlayer(browser);
  const ada = await newPlayer(browser);
  const toluNet = await cuttable(tolu);
  const adaNet = await cuttable(ada);
  await tolu.goto('/');
  await tolu.getByTestId('start').click();
  await expect(tolu).toHaveURL(/\/taste$/);
  await tolu.goto('/party/new');
  await tolu.getByTestId('party-nickname').fill('Tolu');
  await tolu.getByTestId('party-create').click();
  await expect(tolu).toHaveURL(/\/party\/[A-Z0-9]{5}$/);
  const code = (await tolu.getByTestId('party-code').textContent())!.trim();
  await ada.goto(`/r/${code}`);
  await ada.getByTestId('party-nickname').fill('Ada');
  await ada.getByTestId('party-join').click();
  await expect(tolu.getByTestId('party-player-Ada')).toBeVisible();

  toluNet.cut();
  adaNet.cut();
  const appBanner = tolu.getByTestId('party-reconnecting');
  const webBanner = ada.locator('.banner');
  await expect(appBanner).toBeVisible();
  await expect(webBanner).toBeVisible();
  expect((await appBanner.boundingBox())!.y).toBeLessThan(2);
  expect((await webBanner.boundingBox())!.y).toBeLessThan(2);
  // Above the page, not over it (UX audit L24): the leave buttons sit below it, and Start is in view.
  const appBox = (await appBanner.boundingBox())!;
  const webBox = (await webBanner.boundingBox())!;
  expect((await tolu.getByTestId('party-leave').boundingBox())!.y).toBeGreaterThanOrEqual(
    appBox.y + appBox.height,
  );
  expect((await ada.locator('.lobby-head .close').boundingBox())!.y).toBeGreaterThanOrEqual(
    webBox.y + webBox.height,
  );
  await expect(tolu.getByTestId('party-start')).toBeInViewport();
  toluNet.restore();
  adaNet.restore();
  await expect(appBanner).toHaveCount(0, { timeout: 30_000 });
  await expect(webBanner).toHaveCount(0, { timeout: 30_000 });
});
