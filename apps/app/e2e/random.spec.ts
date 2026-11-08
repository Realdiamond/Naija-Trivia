/**
 * Random opponents (build plan step 2.3; the screens of the owner's ask of 7 Nov 2026): Ada asks
 * for a random opponent and sees the search, with a timer, while she starts round 1; Bola asks a
 * moment later and lands in Ada's duel, met by "Opponent found!", then plays round 1 at the same
 * time as her. Ada, mid-round, gets a note
 * that someone joined, and the big screen once her round is done. The Sabi Bot, a minute later,
 * needs the worker: the API's tests cover it.
 */
import { expect, test } from '@playwright/test';
import { newPlayer, pickCategory, playRound } from './helpers';

test('a random opponent near your rating joins your duel', async ({ browser }) => {
  test.setTimeout(150_000);
  const ada = await newPlayer(browser);
  const bola = await newPlayer(browser);
  for (const page of [ada, bola]) {
    await page.goto('/');
    await page.getByTestId('start').click();
    await expect(page).toHaveURL(/\/taste$/);
    await page.goto('/home');
  }

  await ada.getByTestId('random').click();
  await expect(ada).toHaveURL(/\/duel\//);
  const duelPath = new URL(ada.url()).pathname;
  // Searching, face to face, with the clock running; she can start meanwhile.
  await expect(ada.getByTestId('matchup-searching')).toBeVisible();
  await expect(ada.getByTestId('search-card')).toContainText('Looking for a player');
  await expect(ada.getByTestId('search-card')).toContainText('Sabi Bot plays you');
  await pickCategory(ada);
  await expect(ada.getByTestId('question-text')).toBeVisible();

  // Bola goes straight into Ada's duel and is told who it is, then round 1 starts: they play it
  // at the same time.
  await bola.getByTestId('random').click();
  await expect(bola).toHaveURL(new RegExp(`${duelPath}$`));
  await expect(bola.getByTestId('opponent-found')).toContainText('Opponent found!');
  await expect(bola.getByTestId('question-text')).toHaveCount(0);
  await bola.getByTestId('opponent-found-go').click();
  await expect(bola.getByTestId('opponent-found')).toHaveCount(0);
  await expect(bola.getByTestId('question-text')).toBeVisible();

  // Ada, mid-round, gets a small note, never in the way of the question.
  await expect(ada.getByTestId('joined-toast')).toContainText('joined your duel!', { timeout: 15_000 });
  for (let i = 0; i < 3; i++) {
    await expect(ada.getByTestId('question-text')).toBeVisible();
    await ada.getByTestId(`option-${i % 2}`).click();
    await expect(ada.getByTestId('reveal')).toBeVisible();
    await ada.getByTestId('next').click();
  }
  // Round done: now the big screen.
  await expect(ada.getByTestId('opponent-found')).toBeVisible();
  await ada.getByTestId('opponent-found-go').click();
  await ada.getByTestId('review-continue').click();
  await expect(ada.getByTestId('waiting-title')).toHaveText('Guest player is picking round 2');
  await expect(ada.getByTestId('matchup-them')).toContainText('Guest player');

  // Bola plays round 1 (Ada's pick) and picks round 2, then waits for Ada's pick of round 3.
  await expect(bola.getByTestId('question-text')).toBeVisible({ timeout: 20_000 });
  await playRound(bola);
  await pickCategory(bola);
  await playRound(bola);
  await expect(bola.getByTestId('waiting-title')).toHaveText('Guest player is picking round 3');

  // Ada's home now has the duel under "Your turn", and it was shown once only.
  await ada.goto('/home');
  await expect(ada.getByRole('heading', { name: /^Your turn/ })).toBeVisible();
  await ada.goto(duelPath);
  await expect(ada.getByTestId('question-text').or(ada.getByTestId('intro-play'))).toBeVisible();
  await expect(ada.getByTestId('opponent-found')).toHaveCount(0);
});
