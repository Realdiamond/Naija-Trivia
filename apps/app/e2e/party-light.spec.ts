/**
 * The light party client (build plan step 2.2c): a party link opened by someone without the app
 * loads the small client, not the full web app, and they play the whole game in it with just a
 * nickname, against a host in the app.
 */
import { expect, test } from '@playwright/test';
import { newPlayer, randomPhone, signUp, uniqueName } from './helpers';

test('a party link opens the light client, and its player plays to the podium', async ({ browser }) => {
  test.setTimeout(150_000);
  const tolu = await newPlayer(browser);
  const ada = await newPlayer(browser);

  await tolu.goto('/');
  await tolu.getByTestId('start').click();
  await expect(tolu).toHaveURL(/\/taste$/);
  await tolu.goto('/party/new');
  await tolu.getByTestId('party-nickname').fill('Tolu');
  await tolu.getByTestId('party-questions-5').click();
  // The timer is under More options.
  await tolu.getByTestId('party-more').click();
  await tolu.getByTestId('party-timer-10').click();
  // A tap on the words flips a setting too, not only the switch (UX audit L25).
  const wahala = tolu.getByTestId('party-wahala-round');
  await expect(wahala).toHaveAttribute('aria-checked', 'true');
  await wahala.getByText('Wahala Round', { exact: true }).click();
  await expect(wahala).toHaveAttribute('aria-checked', 'false');
  await wahala.getByText('Wahala Round', { exact: true }).click();
  await expect(wahala).toHaveAttribute('aria-checked', 'true');
  await tolu.getByTestId('party-create').click();
  await expect(tolu).toHaveURL(/\/party\/[A-Z0-9]{5}$/);
  const code = (await tolu.getByTestId('party-code').textContent())!.trim();

  // Ada opens the link: only the light client's small files load, never the full app's.
  const scripts: string[] = [];
  ada.on('request', (r) => {
    if (r.resourceType() === 'script') scripts.push(new URL(r.url()).pathname);
  });
  // While the room loads, a grey outline of the card holds its place (UX audit L33).
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await ada.route(`**/v1/party/rooms/${code}`, async (route) => {
    await held;
    await route.fallback();
  });
  await ada.goto(`/r/${code}`);
  await expect(ada.getByTestId('party-placeholder')).toContainText('Loading the room…');
  release();
  await expect(ada.getByTestId('party-joining')).toHaveText("You're joining Tolu's party");
  await expect(ada.getByTestId('party-placeholder')).toHaveCount(0);
  expect(scripts.length).toBeGreaterThan(0);
  expect(scripts.every((s) => s.startsWith('/party-client/'))).toBe(true);
  // A one-letter name: on leaving the box, it says why Join is grey.
  await ada.getByTestId('party-nickname').fill('A');
  await ada.getByTestId('party-nickname').blur();
  await expect(ada.getByTestId('party-nickname-hint')).toHaveText('Use at least 2 letters or numbers.');
  await expect(ada.getByTestId('party-join')).toBeDisabled();
  await ada.getByTestId('party-nickname').fill('Ada');
  await expect(ada.getByTestId('party-nickname-hint')).toHaveCount(0);
  await ada.getByTestId('party-join').click();
  await expect(ada.getByTestId('party-waiting')).toHaveText('Waiting for Tolu to start the game.');
  await expect(tolu.getByTestId('party-player-Ada')).toBeVisible();

  // Bola joins and closes the tab: the host sees "Away", not only a faded row (UX audit L22),
  // and removes Bola after being asked.
  const bola = await newPlayer(browser);
  await bola.goto(`/r/${code}`);
  await bola.getByTestId('party-nickname').fill('Bola');
  await bola.getByTestId('party-join').click();
  await expect(tolu.getByTestId('party-player-Bola')).toBeVisible();
  await expect(ada.getByTestId('party-player-Bola')).not.toContainText('Away');
  await bola.close();
  await expect(tolu.getByTestId('party-player-Bola')).toContainText('Away');
  await expect(ada.getByTestId('party-player-Bola')).toContainText('Away');
  await tolu.getByTestId('party-kick-Bola').click();
  await tolu.getByTestId('party-kick-dialog-confirm').click();
  await expect(tolu.getByTestId('party-player-Bola')).toHaveCount(0);

  await tolu.getByTestId('party-start').click();
  for (let n = 1; n <= 5; n++) {
    // Ada answers first on Q1, and her pick says so in words while Tolu thinks (UX audit L35).
    for (const page of n === 1 ? [ada, tolu] : [tolu, ada]) {
      await expect(page.getByText(new RegExp(`Q${n} of 5`))).toBeVisible({ timeout: 15_000 });
      await page.getByTestId(`option-${n % 2}`).click();
      if (n === 1 && page === ada) {
        await expect(ada.getByTestId('option-1').getByTestId('your-pick')).toHaveText('Your pick');
      }
    }
    if (n === 4) await expect(ada.getByTestId('party-wahala')).toBeVisible();
    await expect(ada.getByTestId('party-result')).toBeVisible();
  }
  await expect(ada.getByTestId('party-winner')).toBeVisible({ timeout: 15_000 });
  await expect(ada.getByTestId('get-app')).toBeVisible();

  // A reload goes straight back into the room on the same seat.
  await ada.reload();
  await expect(ada.getByTestId('party-winner')).toBeVisible();
});

test('the light client says when it cannot reach the room, instead of loading for ever', async ({ page }) => {
  await page.route(/\/v1\/party\/rooms\/[A-Z0-9]+$/, (route) => route.abort());
  await page.goto('/r/ABCDE');
  await expect(page.getByTestId('party-load-error')).toContainText('No connection');
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
});

test('signed in, a party link joins as yourself, with "Not you?" for someone else', async ({ browser }) => {
  const host = await newPlayer(browser);
  await host.goto('/');
  await host.getByTestId('start').click();
  await expect(host).toHaveURL(/\/taste$/);
  await host.goto('/party/new');
  await host.getByTestId('party-nickname').fill('Host');
  await host.getByTestId('party-create').click();
  await expect(host).toHaveURL(/\/party\/[A-Z0-9]{5}$/);
  const code = (await host.getByTestId('party-code').textContent())!.trim();

  // An account on this browser: the light page sees it and hands over to the full app.
  const ada = await newPlayer(browser);
  const name = uniqueName('ada');
  await signUp(ada, randomPhone(), name);
  await ada.goto(`/r/${code}`);
  await expect(ada).toHaveURL(new RegExp(`/r/${code}\\?app=1$`));
  await expect(ada.getByTestId('party-me')).toContainText(name);
  await expect(ada.getByTestId('party-me')).toContainText('your account');
  await expect(ada.getByTestId('party-join')).toHaveText(`Join as ${name}`);
  await ada.getByTestId('party-join').click();
  await expect(ada).toHaveURL(new RegExp(`/party/${code}$`));
  // The lobby: one player per line, the host first with its tag.
  const players = host.getByTestId('party-players');
  await expect(players.getByTestId(`party-player-${name}`)).toBeVisible();
  await expect(players.locator('[data-testid^="party-player-"]').first()).toContainText('HOST');

  // "Not you?": a nickname instead.
  const other = await newPlayer(browser);
  await signUp(other, randomPhone(), uniqueName('bola'));
  await other.goto(`/r/${code}?app=1`);
  await other.getByTestId('party-not-you').click();
  await other.getByTestId('party-nickname').fill('Cousin');
  await expect(other.getByTestId('party-join')).toHaveText('Join the game');
  await other.getByTestId('party-join').click();
  await expect(players.getByTestId('party-player-Cousin')).toBeVisible();
});
