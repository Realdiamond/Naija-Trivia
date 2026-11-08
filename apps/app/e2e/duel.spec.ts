/**
 * The M1 goal in the browser: two players finish a duel (doc 19 §3). Tolu sends a duel link,
 * Chidi opens it as a guest, and they play their rounds (each picks one in turn) until the
 * result, the tie-break included when the scores are level.
 */
import { expect, test, type Page } from '@playwright/test';
import { newPlayer, pickCategory, playRound } from './helpers';

/** Answers the tie-break if the duel needs one, then shows the result. */
async function finish(page: Page, guess: string) {
  const result = page.getByTestId('result-title');
  const tiebreak = page.getByTestId('tiebreak-guess');
  await expect(result.or(tiebreak)).toBeVisible();
  if (await tiebreak.isVisible()) {
    await tiebreak.fill(guess);
    await page.getByTestId('tiebreak-submit').click();
    await expect(page.getByTestId('tiebreak-result')).toBeVisible();
  }
}

test('two players finish a duel through a link, both in the browser', async ({ browser }) => {
  test.setTimeout(180_000);
  const tolu = await newPlayer(browser);
  const chidi = await newPlayer(browser);

  // Tolu starts as a guest and sends a duel link, playing round 1 first.
  await tolu.goto('/');
  await tolu.getByTestId('start').click();
  await expect(tolu).toHaveURL(/\/taste$/);
  await tolu.goto('/home');
  await tolu.getByTestId('challenge').click();
  // A guest is told friends need an account, with a way to make one (UX audit L30).
  await expect(tolu.getByTestId('challenge-sign-up')).toBeVisible();
  await tolu.getByTestId('send-link').click();
  await expect(tolu).toHaveURL(/\/duel\//);
  const duelPath = new URL(tolu.url()).pathname;
  await pickCategory(tolu);
  // Lifelines sit under the question (step 2.4b); a new guest has no coins for them yet.
  await expect(tolu.getByTestId('lifeline-coins')).toHaveText(/^You have 0 coins/);
  await expect(tolu.getByTestId('lifeline-time')).toBeDisabled();
  // It says why, not only greyed out (UX audit L20).
  await expect(tolu.getByTestId('lifeline-time')).toContainText(/Need \d+ coins/);
  await playRound(tolu);
  await expect(tolu.getByTestId('waiting-title')).toHaveText('Waiting for someone to open your link');
  const invite = new URL((await tolu.getByTestId('invite-url').textContent()) ?? '');

  // Chidi opens the link in another browser: no install, no sign-up.
  await chidi.goto(invite.pathname);
  await expect(chidi.getByTestId('invite-title')).toContainText('don challenge you');
  await chidi.getByTestId('invite-accept').click();
  await expect(chidi).toHaveURL(/\/duel\//);
  await playRound(chidi); // round 1, picked by Tolu
  await pickCategory(chidi);
  await playRound(chidi); // round 2, Chidi's pick
  await expect(chidi.getByTestId('waiting-title')).toBeVisible();

  // Back to Tolu: the duel is on the home screen under "Your turn".
  await tolu.goto('/home');
  await expect(tolu.getByRole('heading', { name: /^Your turn/ })).toBeVisible();
  await tolu.goto(duelPath);
  await playRound(tolu); // round 2
  await pickCategory(tolu);
  await playRound(tolu); // round 3, Tolu's pick
  await expect(tolu.getByTestId('waiting-title')).toHaveText('Your rounds are done');

  // Chidi plays the last round; a level score goes to the tie-break.
  await chidi.reload();
  await playRound(chidi);
  await finish(chidi, '100');
  await tolu.reload();
  await finish(tolu, '200');
  // Whoever answered the tie-break last is still on its reveal; a fresh load shows both the result.
  await chidi.reload();
  await tolu.reload();

  const results = [
    await tolu.getByTestId('result-title').textContent(),
    await chidi.getByTestId('result-title').textContent(),
  ];
  expect(
    [
      ['You win!', 'You lose this one'],
      ['You lose this one', 'You win!'],
      ['Draw!', 'Draw!'],
    ].map(String),
  ).toContain(String(results));
  // Coins and XP for each (step 2.4a): 30 for the win, 10 otherwise.
  const coins = results[0] === 'You win!' ? '+30' : '+10';
  await expect(tolu.getByTestId('duel-coins')).toHaveText(coins);

  // Either player can share the result as a picture for WhatsApp Status.
  const download = tolu.waitForEvent('download');
  await tolu.getByTestId('duel-share-picture').click();
  expect((await download).suggestedFilename()).toMatch(/^sheyyousabi-duel-d_[A-Za-z0-9_-]+\.png$/);

  // Looking back over the rounds, a ✕ goes straight back to the result (UX audit L18).
  await tolu.getByTestId('duel-review').click();
  await expect(tolu.getByTestId('round-review')).toBeVisible();
  await tolu.getByTestId('review-close').click();
  await expect(tolu.getByTestId('result-title')).toBeVisible();

  // The finished duel shows under recent results, with a rematch on offer.
  await expect(tolu.getByTestId('rematch')).toBeVisible();
  await tolu.getByTestId('result-home').click();
  await expect(tolu.getByText('Recent results')).toBeVisible();
  await expect(tolu.getByTestId('coin-balance')).toHaveText(coins.slice(1));
});
