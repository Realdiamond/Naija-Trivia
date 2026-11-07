/**
 * The Question bank page against the real API: the bank is synced in as the "Sync question bank"
 * workflow does it, a writer marks a fix but cannot approve, an editor approves, edits and adds
 * the approved question to the game, and only that one goes live.
 */
import { execFileSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const repo = path.resolve(process.cwd(), '../..');

function e2eDatabase() {
  const db = new URL(process.env.TEST_PG_ADMIN_URL ?? 'postgres://postgres@127.0.0.1:5432/postgres');
  db.pathname = '/sheyyousabi_e2e';
  return db.toString();
}

function api(args: string[]) {
  execFileSync('pnpm', ['--filter', '@sheyyousabi/api', ...args], {
    cwd: repo,
    env: { ...process.env, DATABASE_URL: e2eDatabase() },
    stdio: 'ignore',
  });
}

const addStaff = (email: string, roles: string) => api(['admin:add', email, `E2E ${roles}`, roles]);

/** Three questions under their own ids, synced in with one decision from the old review page. */
function syncBank(prefix: string, category = 'food') {
  const dir = mkdtempSync(path.join(tmpdir(), 'bank-'));
  const header =
    'id,category,subcategory,type,difficulty,question,option_a,option_b,option_c,option_d,correct_option,fact,family_safe,valid_until,region_tag,status,source_url,source_title,added_on,review_status,reviewer,review_notes';
  const row = (i: number) =>
    `${prefix}-000${i},${category},soups,mcq4,2,Which soup did the e2e kitchen ${prefix} cook on day ${i}?,Egusi,Ogbono,Banga,Afang,a,Egusi soup is thickened with ground melon seeds.,true,,SS,draft,https://example.com/egusi-${i},Example ${i},2026-11-06,to check,,`;
  writeFileSync(path.join(dir, `${category}.csv`), [header, row(1), row(2), row(3)].join('\n'));
  const reviews = path.join(dir, 'review-page.json');
  writeFileSync(reviews, JSON.stringify({ [`${prefix}-0003`]: { decision: 'fix', notes: 'Check day 3.' } }));
  api(['exec', 'tsx', 'src/scripts/sync-bank.ts', dir, '--reviews', reviews]);
}

async function signIn(page: Page, email: string) {
  await page.goto('/login');
  await page.getByTestId('dev-email').fill(email);
  await page.getByTestId('dev-sign-in').click();
  await expect(page.getByTestId('staff-name')).toBeVisible();
}

test('the question bank: decisions are shared, and only approved questions go into the game', async ({
  page,
}) => {
  const n = randomInt(1e6);
  const prefix = `E2B${n}`;
  const writer = `e2e-bank-writer-${n}@sheyyousabi.app`;
  const editor = `e2e-bank-editor-${n}@sheyyousabi.app`;
  addStaff(writer, 'writer');
  addStaff(editor, 'editor');
  syncBank(prefix);
  const [q1, q2, q3] = [1, 2, 3].map((i) => `${prefix}-000${i}`);

  // A writer: "needs fix" yes, approve no.
  await signIn(page, writer);
  await page.getByRole('link', { name: 'Question bank' }).first().click();
  await expect(page).toHaveURL(/\/bank$/);
  await page.getByTestId('bank-tab-food').click();
  // Search from the Food tab once it has loaded, not from the page it is leaving.
  await expect(page.getByTestId('bank-tab-food')).toHaveAttribute('aria-current', 'page');
  await page.getByTestId('bank-search').fill(prefix);
  await page.getByTestId('bank-search').press('Enter');
  // The old review page's decision came over: only two are left to review.
  await expect(page.locator('.bank-card')).toHaveCount(2);
  await expect(page.getByTestId(`bank-approved-${q1}`)).toBeDisabled();
  await page.getByTestId(`bank-fix-${q2}`).click();
  await expect(page.getByTestId('toast')).toContainText(`Needs fix: ${q2}`);
  await expect(page.getByTestId(`bank-${q2}`)).toHaveCount(0);
  await expect(page.getByTestId('bank-send')).toHaveCount(0);
  await page.getByRole('button', { name: 'Sign out' }).click();

  // An editor approves the first, edits the second and approves it, and adds them to the game.
  await signIn(page, editor);
  await page.goto(`/bank?cat=food&show=all&q=${prefix}`);
  await expect(page.locator('.bank-card')).toHaveCount(3);
  await expect(page.getByTestId(`bank-pill-${q3}`)).toHaveText('Needs fix');
  await expect(page.getByTestId(`bank-${q3}`)).toContainText('Note: Check day 3.');
  await expect(page.getByTestId(`bank-${q3}`)).toContainText('Needs fix by Review page');
  await expect(page.getByTestId(`bank-${q2}`)).toContainText(`Needs fix by E2E writer`);

  await page.getByTestId(`bank-approved-${q1}`).click();
  await expect(page.getByTestId('toast')).toContainText(`Approved: ${q1}`);
  await expect(page.getByTestId(`bank-pill-${q1}`)).toHaveText('Approved');
  await expect(page.getByTestId(`bank-waiting-${q1}`)).toContainText('Goes into the game');

  const card2 = page.getByTestId(`bank-${q2}`);
  await page.getByTestId(`bank-edit-${q2}`).click();
  await card2.locator('input[name="right"]').fill('Egusi soup');
  await card2.locator('textarea[name="note"]').fill('Say soup.');
  await page.getByTestId(`bank-save-${q2}`).click();
  await expect(page.getByTestId('toast')).toContainText(`Saved your changes to ${q2}`);
  await expect(card2.locator('.qcard-opts li.right')).toContainText('Egusi soup');
  await expect(card2).toContainText('Edited on this page');
  await page.getByTestId(`bank-approved-${q2}`).click();
  await expect(page.getByTestId(`bank-pill-${q2}`)).toHaveText('Approved');

  // Tapping the decision that is on takes it back; Undo puts it back.
  await page.getByTestId(`bank-approved-${q2}`).click();
  await expect(page.getByTestId('toast')).toContainText(`Decision taken back: ${q2}`);
  await expect(page.getByTestId(`bank-pill-${q2}`)).toHaveCount(0);
  await page.getByTestId('toast-undo').click();
  await expect(page.getByTestId(`bank-pill-${q2}`)).toHaveText('Approved');

  await expect(page.getByTestId('bank-send')).toContainText('ready to go into the game');
  await page.getByTestId('bank-send-open').click();
  await page.getByTestId('bank-send-confirm').click();
  await expect(page.getByTestId('toast')).toContainText('2 new questions now live');

  await page.goto(`/bank?cat=food&show=all&set=live&q=${prefix}`);
  await expect(page.locator('.bank-card')).toHaveCount(2);
  await expect(page.getByTestId(`bank-${q1}`)).toContainText('Live now');
  await expect(page.getByTestId(`bank-${q2}`).locator('.qcard-opts li.right')).toContainText('Egusi soup');
  await page.goto(`/bank?cat=food&show=all&set=draft&q=${prefix}`);
  await expect(page.locator('.bank-card')).toHaveCount(1);
  await expect(page.getByTestId(`bank-${q3}`)).toContainText('New draft');

  // In the game's questions: the two approved ones, live; the "needs fix" one is not there.
  await page.goto(`/questions?status=all&q=${prefix}`);
  await expect(page.getByTestId('question-list').locator('.qcard')).toHaveCount(2);
  await expect(page.getByTestId(`qcard-${q1}`)).toContainText('Live');
});

test('an owner gives a fact-checker Sport only, and they see Sport only', async ({ page }) => {
  const n = randomInt(1e6);
  const owner = `e2e-bank-owner-${n}@sheyyousabi.app`;
  const checker = `e2e-bank-sport-${n}@sheyyousabi.app`;
  addStaff(owner, 'owner');
  addStaff(checker, 'fact_checker');
  syncBank(`E2S${n}`, 'sport');

  await signIn(page, owner);
  await page.goto('/staff');
  const card = page.getByTestId(`staff-${checker}`);
  await expect(card).toContainText('All categories');
  await card.getByText('Change categories').click();
  await card.locator('input[name="categories_mode"][value="some"]').check();
  await card.locator('input[name="category"][value="sport"]').check();
  await card.getByRole('button', { name: 'Save categories' }).click();
  await expect(card.locator('[data-testid^="categories-adm_"]')).toHaveText('Sport');
  await page.getByRole('button', { name: 'Sign out' }).click();

  await signIn(page, checker);
  // Asking for another category still lands on theirs.
  await page.goto('/bank?cat=food');
  await expect(page.locator('[data-testid^="bank-tab-"]')).toHaveCount(1);
  await expect(page.getByTestId('bank-tab-sport')).toHaveAttribute('aria-current', 'page');
  await page.goto(`/bank?show=all&q=E2S${n}`);
  await expect(page.locator('.bank-card')).toHaveCount(3);
  await expect(page.getByTestId(`bank-approved-E2S${n}-0001`)).toBeEnabled();
  // Every filter is still there for their category.
  for (const f of ['todo', 'approved', 'fix', 'rejected', 'all'])
    await expect(page.getByTestId(`bank-show-${f}`)).toBeVisible();

  await page.goto('/questions?status=live');
  await expect(page.locator('.cat-chips a')).toHaveText(['All my categories', 'Sport']);
});

test('an owner makes the question robot a key; what it adds waits marked 🤖, and a revoked key stops', async ({
  page,
  request,
}) => {
  const owner = `e2e-robot-owner-${randomInt(1e9)}@sheyyousabi.app`;
  addStaff(owner, 'owner');
  await signIn(page, owner);
  await page.goto('/bank?cat=food');
  await page.getByTestId('robot-key-make').click();
  await page.getByTestId('robot-key-reason').fill('E2E: start the robot');
  await page.getByTestId('robot-key-create').click();
  const value = page.getByTestId('robot-key-value');
  await expect(value).toHaveText(/^syr_/);
  const key = (await value.textContent())!.trim();

  // The robot adds one question with the key; staff see it waiting, marked as the robot's.
  const n = randomInt(1e9);
  const text = `Which soup did robot day ${n} research?`;
  const added = await request.post('http://localhost:3100/robot/bank/questions', {
    headers: { authorization: `Bearer ${key}` },
    data: {
      questions: [
        {
          category: 'food',
          type: 'mcq4',
          difficulty: 2,
          question: text,
          options: ['Egusi', 'Ogbono', 'Afang', 'Banga'],
          answer: 0,
          fact: 'Egusi soup is thickened with ground melon seeds.',
          region_tag: 'ALL',
          source_url: 'https://en.wikipedia.org/wiki/Egusi',
        },
      ],
    },
  });
  expect(added.status()).toBe(201);
  const ref = (await added.json()).added[0].ref as string;
  // The key opens nothing on the staff side.
  expect(
    (
      await request.get('http://localhost:3100/admin/me', { headers: { authorization: `Bearer ${key}` } })
    ).status(),
  ).toBe(401);

  await page.goto(`/bank?cat=food&q=${encodeURIComponent(text)}`);
  await expect(page.getByTestId(`bank-${ref}`)).toContainText(text);
  await expect(page.getByTestId(`bank-robot-${ref}`)).toHaveText('🤖 Robot');

  // Revoked: the robot can't add any more.
  const card = page.locator('[data-testid^="robot-key-rk_"]').first();
  const id = ((await card.getAttribute('data-testid')) ?? '').replace('robot-key-', '');
  await page.getByTestId(`robot-key-revoke-${id}`).click();
  await page.getByTestId(`robot-key-revoke-reason-${id}`).fill('E2E: done');
  await page.getByTestId(`robot-key-revoke-go-${id}`).click();
  await expect(page.getByTestId(`robot-key-${id}`)).toContainText('Revoked');
  const after = await request.get('http://localhost:3100/robot/bank/categories', {
    headers: { authorization: `Bearer ${key}` },
  });
  expect(after.status()).toBe(401);
});
