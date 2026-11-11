/**
 * The level-up celebration, against the real API: a new guest practises until the XP reaches
 * level 2, and "Level up!" shows over the result with the coins the level paid. Closed, it stays
 * closed, and Home shows the new level.
 */
import { expect, test, type Page } from '@playwright/test';
import { playTasteTest } from './helpers';

async function playPractice(page: Page) {
  for (let i = 0; i < 10; i++) {
    await expect(page.getByTestId('question-text')).toBeVisible();
    await page.getByTestId(`option-${i % 2}`).click();
    await expect(page.getByTestId('reveal')).toBeVisible();
    await page.getByTestId('next').click();
  }
  // A third game can reach the daily practice cap (practice.xp_daily_cap), which the line says.
  await expect(page.getByTestId('practice-xp')).toHaveText(/^\+\d+ XP(: that's today's practice XP done)?$/);
}

test('a new level is celebrated over the result, once', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('start').click();
  await playTasteTest(page);
  await page.getByTestId('later').click();
  await expect(page.getByTestId('greeting')).toBeVisible();
  await expect(page.getByText('Level 1', { exact: false })).toBeVisible();
  const celebration = page.getByTestId('level-up');
  // A player's first level is only remembered, never celebrated.
  await expect(celebration).toHaveCount(0);

  // A practice game pays 70 to 150 XP and level 2 takes 200: three games always get there.
  await page.getByTestId('practice').click();
  await page.getByTestId('pack-food').click();
  let games = 0;
  for (;;) {
    await playPractice(page);
    games++;
    const shown = await celebration
      .waitFor({ timeout: 5_000 })
      .then(() => true)
      .catch(() => false);
    if (shown) break;
    expect(games, 'level 2 within three practice games').toBeLessThan(3);
    await page.getByTestId('practice-again').click();
  }

  await expect(page.getByTestId('level-up-title')).toHaveText('Level up!');
  await expect(page.getByTestId('level-up-level')).toHaveText('2');
  await expect(page.getByTestId('level-up-body')).toHaveText("You've reached level 2. Your sabi is growing!");
  // The level's own reward (econ.level_up_coins).
  await expect(page.getByTestId('level-up-coins')).toHaveText('+100 coins');
  await page.getByTestId('level-up-ok').click();
  await expect(celebration).toHaveCount(0);

  await page.getByTestId('practice-back').click();
  await expect(page.getByTestId('pack-food')).toBeVisible();
  await page.goto('/');
  await expect(page.getByTestId('greeting')).toBeVisible();
  await expect(page.getByText('Level 2', { exact: false })).toBeVisible();
  // Shown once: the level is remembered on this device.
  await page.waitForTimeout(1_500);
  await expect(celebration).toHaveCount(0);
});
