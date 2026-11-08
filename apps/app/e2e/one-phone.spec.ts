/**
 * One phone (the owner's ask of 8 Nov 2026): a party game on a single phone passed round the
 * room. Yarn Am from Party with named players, a turn on the clock, the turn's cards changed after
 * an argument, the winners with XP and a picture; Pass the Phone Quiz with a steal; and the word
 * games starting with no network once the cards have loaded.
 */
import { expect, test, type Page } from '@playwright/test';
import { newPlayer } from './helpers';

async function guest(page: Page) {
  await page.goto('/');
  await page.getByTestId('start').click();
  await expect(page).toHaveURL(/\/taste$/);
}

test('Yarn Am on one phone: teams, turns on the clock, the winners and their picture', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const page = await newPlayer(browser);
  await page.clock.install();
  await guest(page);
  await page.goto('/home');
  await page.getByTestId('party').click();
  await expect(page.getByTestId('party-one-phone')).toContainText('Only this phone needs the game');
  await page.getByTestId('party-one-phone-play').click();
  await page.getByTestId('one-phone-yarn').click();

  await page.getByTestId('one-phone-team-name-0').fill('Lagos Lions');
  for (const [team, name] of [
    [0, 'Ada'],
    [0, 'Tunde'],
    [1, 'Bisi'],
  ] as const) {
    await page.getByTestId(`one-phone-player-${team}`).fill(name);
    await page.getByTestId(`one-phone-add-player-${team}`).click();
  }
  await page.getByTestId('one-phone-turns-2').click();
  await page.getByTestId('one-phone-seconds-45').click();
  await page.getByTestId('one-phone-start').click();

  // Turn 1: Ada explains for Lagos Lions; Team White mustn't look.
  await expect(page.getByTestId('one-phone-give-to')).toHaveText('Ada');
  await expect(page.getByTestId('one-phone-handover')).toContainText('Team White: no peeping');
  await page.getByTestId('one-phone-begin').click();
  await expect(page.getByTestId('one-phone-card')).toContainText("DON'T SAY");
  const first = await page.getByTestId('one-phone-word').innerText();
  await page.getByTestId('one-phone-correct').click();
  await expect(page.getByTestId('one-phone-word')).not.toHaveText(first);
  await page.getByTestId('one-phone-pass').click();
  await page.getByTestId('one-phone-correct').click();
  await expect(page.getByTestId('one-phone-so-far')).toHaveText('2 so far');
  // Paused, the clock stops.
  await page.getByTestId('one-phone-pause').click();
  await page.clock.fastForward(60_000);
  await expect(page.getByTestId('one-phone-paused')).toBeVisible();
  await page.getByTestId('one-phone-resume-turn').click();
  await page.getByTestId('one-phone-foul').click();
  await page.clock.fastForward(46_000);

  // Time up: what the turn got; the team argues the passed card was right.
  await expect(page.getByTestId('one-phone-turn-score')).toHaveText('Lagos Lions got 2 this turn');
  await expect(page.getByTestId('one-phone-turn-card-1')).toContainText('Passed');
  await page.getByTestId('one-phone-turn-card-1').click(); // pass → foul
  await page.getByTestId('one-phone-turn-card-1').click(); // foul → correct
  await expect(page.getByTestId('one-phone-turn-score')).toHaveText('Lagos Lions got 3 this turn');
  await expect(page.getByTestId('one-phone-next')).toHaveText('Next: give the phone to Bisi');
  await page.getByTestId('one-phone-next').click();

  // Bisi, then Tunde (the explainers take turns), then Bisi again.
  for (const name of ['Bisi', 'Tunde', 'Bisi']) {
    await expect(page.getByTestId('one-phone-give-to')).toHaveText(name);
    await page.getByTestId('one-phone-begin').click();
    if (name === 'Tunde') await page.getByTestId('one-phone-correct').click();
    await page.clock.fastForward(46_000);
    await page.getByTestId('one-phone-next').click();
  }

  await expect(page.getByTestId('one-phone-winner')).toHaveText('Lagos Lions wins!');
  await expect(page.getByTestId('one-phone-star')).toContainText('Star of the game: Ada');
  await expect(page.getByTestId('one-phone-xp')).toHaveText('+30 XP');
  const download = page.waitForEvent('download');
  await page.getByTestId('one-phone-share').click();
  expect((await download).suggestedFilename()).toMatch(/^sheyyousabi-one-phone-[0-9a-f]{8}\.png$/);

  // The teams are remembered for next time.
  await page.getByTestId('one-phone-new-teams').click();
  await expect(page.getByTestId('one-phone-team-name-0')).toHaveValue('Lagos Lions');
  await expect(page.getByTestId('one-phone-team-0')).toContainText('Tunde');
});

test('Pass the Phone Quiz: a team runs out of time and the next one steals it', async ({ browser }) => {
  const page = await newPlayer(browser);
  await page.clock.install();
  await guest(page);
  await page.goto('/one-phone?screen=setup&game=quiz');
  await page.getByTestId('one-phone-turns-3').click();
  await page.getByTestId('one-phone-start').click();

  await expect(page.getByTestId('one-phone-give-to')).toHaveText('Team Green');
  await page.getByTestId('one-phone-begin').click();
  await expect(page.getByTestId('one-phone-question')).toBeVisible();
  await page.clock.fastForward(21_000);
  await expect(page.getByTestId('one-phone-steal')).toContainText('Time up! Team White, you fit steal am?');
  await page.getByTestId('one-phone-steal-yes').click();
  await page.getByTestId('one-phone-option-0').click();
  await expect(page.getByTestId('one-phone-verdict')).toContainText(
    /Team White stole it! \+50|Nobody got it/,
  );
  await page.getByTestId('one-phone-next').click();
  await expect(page.getByTestId('one-phone-give-to')).toHaveText('Team White');

  // Leaving asks first.
  await page.getByTestId('one-phone-close').click();
  await expect(page.getByTestId('one-phone-leave')).toContainText('End this game?');
  await page.getByTestId('one-phone-leave').getByRole('button', { name: 'Keep playing' }).click();
  await expect(page.getByTestId('one-phone-give-to')).toHaveText('Team White');
});

test('the word games start with no network once the cards have loaded', async ({ browser }) => {
  const page = await newPlayer(browser);
  await guest(page);
  await page.goto('/one-phone');
  await page.getByTestId('one-phone-show').click();
  await expect(page.getByTestId('one-phone-cat-food')).toBeVisible();
  await page.context().setOffline(true);
  await page.getByTestId('one-phone-start').click();
  await expect(page.getByTestId('one-phone-handover')).toBeVisible();
  await page.getByTestId('one-phone-begin').click();
  await expect(page.getByTestId('one-phone-card')).toContainText('Act it. No talking!');
  await page.context().setOffline(false);
});
