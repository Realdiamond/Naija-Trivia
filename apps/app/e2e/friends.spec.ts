/**
 * Friends and direct challenges (doc 09 §2.3, §2.5): two accounts become friends by username,
 * one challenges the other, who declines before playing.
 */
import { expect, test } from '@playwright/test';
import { newPlayer, pickCategory, playRound, randomPhone, signUp, uniqueName } from './helpers';

test('friends by username, a direct challenge, and a decline', async ({ browser }) => {
  test.setTimeout(120_000);
  const tolu = await newPlayer(browser);
  const chidi = await newPlayer(browser);
  const toluName = uniqueName('tolu');
  const chidiName = uniqueName('chidi');
  await signUp(tolu, randomPhone(), toluName);
  await signUp(chidi, randomPhone(), chidiName);

  // Tolu asks; Chidi accepts.
  await tolu.getByTestId('tab-profile').click();
  await tolu.getByTestId('me-link-friends').click();
  await tolu.getByTestId('friend-username').fill(chidiName);
  await tolu.getByTestId('friend-send').click();
  await expect(tolu.getByTestId('friends-message')).toHaveText(`Request sent to ${chidiName}`);

  await chidi.getByTestId('tab-profile').click();
  await chidi.getByTestId('me-link-friends').click();
  await chidi.getByTestId(`accept-${toluName}`).click();
  await expect(chidi.getByTestId('friends-message')).toHaveText(`You and ${toluName} are friends now`);

  // Friends can challenge each other straight, no link needed.
  await tolu.reload();
  await tolu.getByTestId(`friend-challenge-${chidiName}`).click();
  await expect(tolu).toHaveURL(/\/duel\//);
  // The challenger is told the friend hears of it at once and plays round 1 at the same time.
  await expect(tolu.getByTestId('challenge-note')).toContainText(`${chidiName} hears of it now`);
  await pickCategory(tolu);
  await playRound(tolu);
  // Round 2 is Chidi's pick.
  await expect(tolu.getByTestId('waiting-title')).toHaveText(`${chidiName} is picking round 2`);

  // Chidi, still in the game without notifications, gets a banner: the game looks every 30 s.
  await expect(chidi.getByTestId('turn-banner')).toContainText(`${toluName} challenged you!`, {
    timeout: 40_000,
  });
  await chidi.getByTestId('turn-banner-play').click();
  await expect(chidi).toHaveURL(/\/duel\//);
  await expect(chidi.getByTestId('turn-banner')).toHaveCount(0);
  // And may still decline it.
  await expect(chidi.getByTestId('intro-play')).toBeVisible();
  // Declining asks first, since it can't be undone.
  await chidi.getByTestId('intro-decline').click();
  await expect(chidi.getByTestId('decline-dialog')).toBeVisible();
  await chidi.getByTestId('decline-dialog').getByRole('button', { name: 'Decline' }).click();
  await expect(chidi.getByTestId('result-title')).toHaveText('You declined this duel');
  await expect(chidi.getByTestId('start-new-duel')).toBeVisible();

  await tolu.goto('/home');
  await expect(tolu.getByText(`Duel with ${chidiName} ended`)).toBeVisible();

  // On Start a duel, tapping anywhere on a friend's row challenges them, not only the button.
  await tolu.goto('/challenge');
  await tolu.getByTestId(`challenge-${chidiName}`).getByText(chidiName, { exact: true }).click();
  await expect(tolu).toHaveURL(/\/duel\//);
});
