/**
 * Report and block (doc 10 §1) against the real API: a player reports another from their
 * profile, blocks them from the thank-you, finds them under Blocked in Friends and unblocks them.
 * A guest can report but not block, and nobody sees either on their own profile.
 */
import { expect, test } from '@playwright/test';
import { newPlayer, randomPhone, signUp, uniqueName } from './helpers';

test('a player reports and blocks another, then unblocks them from Friends', async ({ browser }) => {
  test.setTimeout(150_000);
  const ada = await newPlayer(browser);
  const femi = await newPlayer(browser);
  const adaName = uniqueName('ada');
  const femiName = uniqueName('femi');
  await signUp(ada, randomPhone(), adaName);
  await signUp(femi, randomPhone(), femiName);

  // On her own profile, Ada has neither.
  await ada.goto(`/u/${adaName}`);
  await expect(ada.getByTestId('friend-card')).toContainText(adaName);
  await expect(ada.getByTestId('player-report')).toHaveCount(0);

  // Femi reports Ada's name, with a note.
  await femi.goto(`/u/${adaName}`);
  await femi.getByTestId('player-report').click();
  const sheet = femi.getByTestId('player-report-sheet');
  await expect(sheet).toContainText(`Report ${adaName}`);
  await expect(femi.getByTestId('player-report-send')).toBeDisabled();
  await femi.getByTestId('player-reason-username').click();
  await sheet.getByRole('textbox').fill('Rude username');
  const sent = femi.waitForResponse(
    (r) => /\/v1\/players\/[^/]+\/reports$/.test(r.url()) && r.request().method() === 'POST',
  );
  await femi.getByTestId('player-report-send').click();
  const res = await sent;
  expect(res.status()).toBe(202);
  expect(res.request().postDataJSON()).toEqual({
    reason: 'username',
    place: 'profile',
    note: 'Rude username',
  });
  await expect(femi.getByTestId('player-report-thanks')).toHaveText(
    `Thanks. Our team will look at it, and ${adaName} won't know it was you.`,
  );

  // He blocks her too: asked first, then the add and challenge buttons go.
  await femi.getByTestId('player-block-too').click();
  await expect(femi.getByTestId('block-dialog')).toContainText(`Block ${adaName}?`);
  await femi.getByTestId('block-dialog-confirm').click();
  await expect(femi.getByTestId('player-blocked')).toHaveText(
    `You blocked ${adaName}. You can unblock them in Friends.`,
  );
  await expect(femi.getByTestId('friend-add')).toHaveCount(0);

  // A blocked player's profile no longer opens for him; Friends lists her to unblock.
  await femi.goto(`/u/${adaName}`);
  await expect(femi.getByTestId('friend-missing')).toBeVisible();
  await femi.goto('/friends');
  await femi.getByTestId(`unblock-${adaName}`).click();
  await expect(femi.getByTestId(`unblock-${adaName}`)).toHaveCount(0);
  await femi.goto(`/u/${adaName}`);
  await expect(femi.getByTestId('friend-card')).toContainText(adaName);

  // A guest can report, not block.
  const guest = await newPlayer(browser);
  await guest.goto(`/u/${adaName}`);
  await expect(guest.getByTestId('friend-card')).toContainText(adaName);
  await expect(guest.getByTestId('player-report')).toBeVisible();
  await expect(guest.getByTestId('player-block')).toHaveCount(0);
});
