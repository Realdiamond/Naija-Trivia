/**
 * The Content module against the real API (doc 04 §3, doc 18 §12, PRD US-9): a writer drafts a
 * question and sends it for review, an editor checks and publishes it, imports a question-bank
 * file, and clears a question that player reports took out of the game.
 */
import { execFileSync } from 'node:child_process';
import { randomBytes, randomInt } from 'node:crypto';
import path from 'node:path';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const API = 'http://localhost:3100';
const repo = path.resolve(process.cwd(), '../..');

function addStaff(email: string, roles: string) {
  const db = new URL(process.env.TEST_PG_ADMIN_URL ?? 'postgres://postgres@127.0.0.1:5432/postgres');
  db.pathname = '/sheyyousabi_e2e';
  execFileSync('pnpm', ['--filter', '@sheyyousabi/api', 'admin:add', email, `E2E ${roles}`, roles], {
    cwd: repo,
    env: { ...process.env, DATABASE_URL: db.toString() },
    stdio: 'ignore',
  });
}

async function signIn(page: Page, email: string) {
  await page.goto('/login');
  await page.getByTestId('dev-email').fill(email);
  await page.getByTestId('dev-sign-in').click();
  await expect(page.getByTestId('staff-name')).toBeVisible();
}

async function report(request: APIRequestContext, qid: string) {
  const guest = await (
    await request.post(`${API}/v1/auth/guest`, {
      data: { device_id: randomBytes(24).toString('base64url'), platform: 'web' },
    })
  ).json();
  const res = await request.post(`${API}/v1/questions/${qid}/reports`, {
    headers: { authorization: `Bearer ${guest.access}` },
    data: { reason: 'wrong_answer', note: 'The answer is Ogbono' },
  });
  expect(res.status()).toBe(202);
}

test('a question goes from a writer to live, an import lands, and reports get an answer', async ({
  page,
  request,
}) => {
  const n = randomInt(1e9);
  const writer = `e2e-writer-${n}@sheyyousabi.app`;
  const editor = `e2e-editor-${n}@sheyyousabi.app`;
  addStaff(writer, 'writer');
  addStaff(editor, 'editor');

  // The writer lands on the questions (no player search for writers) and drafts one.
  await signIn(page, writer);
  await expect(page).toHaveURL(/\/questions/);
  // The question team's own section heads the menu (UX audit L36).
  await expect(page.locator('#console-nav .nav-heading').first()).toHaveText('Questions');
  await page.getByTestId('new-question').click();
  const text = `Which state is the e2e dish number ${n} from?`;
  await page.getByTestId('field-text').fill(text);
  for (const [i, option] of ['Cross River', 'Lagos', 'Kano', 'Enugu'].entries()) {
    await page.getByTestId(`field-option${i}`).fill(option);
  }
  await page.getByTestId('field-source').fill('https://example.com/e2e-dish');
  await page.getByTestId('trending').check();
  await page.getByTestId('save-question').click();
  await expect(page).toHaveURL(/\/questions\/q_[0-9A-Z]+\?saved=1/);
  const questionUrl = page.url().replace(/\?.*$/, '');
  await expect(page.getByTestId('question-status')).toHaveText('Draft');
  await expect(page.getByTestId('checks')).toContainText('Meets the Question Bible');
  await page.getByTestId('action-submit').click();
  await expect(page.getByTestId('question-status')).toHaveText('In review');
  await page.getByRole('button', { name: 'Sign out' }).click();

  // The editor fact-checks it from the review list and publishes it.
  await signIn(page, editor);
  await page.goto('/questions?status=in_review');
  await page.getByRole('link', { name: text }).click();
  // One filled button in the box, the step forward (UX audit L44).
  await expect(page.locator('[data-testid^="action-"].primary')).toHaveCount(1);
  await expect(page.getByTestId('action-approve')).toHaveClass('primary');
  await page.getByTestId('action-approve').click();
  await expect(page.getByTestId('question-status')).toHaveText('Approved');
  // The result is named, not just "Done."
  await expect(page.getByText('Approved.', { exact: true })).toBeVisible();
  await expect(page.locator('[data-testid^="action-"].primary')).toHaveCount(1);
  await page.getByTestId('action-publish').click();
  await expect(page.getByTestId('question-status')).toHaveText('Live');
  // Trending: 90 days in the game from going live, and the editor can renew it.
  await expect(page.getByTestId('trending-badge')).toContainText('Trending · in the game until');
  await page.getByTestId('renew').click();
  await expect(page.getByText('Renewed for 90 days.')).toBeVisible();
  await expect(page.getByTestId('history')).toContainText('Published');
  await expect(page.getByTestId('history')).toContainText('Sent for review');

  // An import from the question bank: check first, then import.
  const ref = `E2E-${n}`;
  const csv = [
    'id,category,subcategory,type,difficulty,question,option_a,option_b,option_c,option_d,correct_option,fact,family_safe,valid_until,region_tag,status,source_url,source_title,added_on,review_status,reviewer,review_notes',
    `${ref},food,,mcq4,2,Which soup is the e2e import ${n} about?,Egusi,Ogbono,Afang,Banga,a,Egusi is made from melon seeds.,true,,ALL,draft,https://example.com/egusi,,,approved,Ada,`,
  ].join('\n');
  await page.goto('/import');
  await page.getByTestId('import-file').setInputFiles({
    name: 'food.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csv),
  });
  await page.getByTestId('import-check').click();
  await expect(page.getByTestId('import-result')).toContainText('Would add 1: 1 approved');
  await page.getByTestId('import-run').click();
  await expect(page.getByTestId('import-result')).toContainText('Added 1: 1 approved');
  await page.goto('/questions?status=approved');
  await expect(page.getByText(`Which soup is the e2e import ${n} about?`)).toBeVisible();
  // Difficulty in words on the card (UX audit L43).
  await expect(page.getByTestId(`difficulty-${ref}`)).toHaveText('Difficulty 2/5');

  // Five players say the live question's answer is wrong: it leaves the game until an editor decides.
  const qid = questionUrl.split('/').at(-1)!;
  for (let i = 0; i < 5; i++) await report(request, qid);
  await page.goto('/reports');
  const card = page.getByTestId(`report-${qid}`);
  await expect(card).toContainText('Taken out automatically');
  await expect(card).toContainText('Wrong answer: 5');
  await expect(card).toContainText('The answer is Ogbono');
  // The one main button says it puts the question back in the game.
  await expect(page.getByTestId(`keep-${qid}`)).toHaveText('Close the reports and put it back in the game');
  await page.getByTestId(`keep-${qid}`).click();
  await expect(card).toHaveCount(0);
  await page.goto(questionUrl);
  await expect(page.getByTestId('question-status')).toHaveText('Live');
  await expect(page.getByTestId('history')).toContainText('Reports closed: nothing wrong');
});

test('a refused save keeps everything the writer chose, the right answer included', async ({ page }) => {
  const writer = `e2e-writer-keep-${randomInt(1e9)}@sheyyousabi.app`;
  addStaff(writer, 'writer');
  await signIn(page, writer);
  await page.goto('/questions/new');
  await page.getByTestId('field-category').selectOption('music');
  // Longer than the server takes, so the save is refused.
  await page.getByTestId('field-text').fill(`Which song ${'is very long '.repeat(16)}?`);
  for (const [i, option] of ['One', 'Two', 'Three', 'Four'].entries()) {
    await page.getByTestId(`field-option${i}`).fill(option);
  }
  await page.getByTestId('field-correct2').check();
  await page.getByTestId('field-source').fill('https://example.com/song');
  await page.getByTestId('trending').check();
  await page.getByTestId('save-question').click();

  await expect(page.getByTestId('question-form').locator('.error')).toBeVisible();
  await expect(page.getByTestId('field-category')).toHaveValue('music');
  await expect(page.getByTestId('field-correct2')).toBeChecked();
  await expect(page.getByTestId('field-source')).toHaveValue('https://example.com/song');
  await expect(page.getByTestId('trending')).toBeChecked();
});

test('suspending from a card can be undone, and retiring asks first', async ({ page }) => {
  const editor = `e2e-editor-out-${randomInt(1e9)}@sheyyousabi.app`;
  addStaff(editor, 'editor');
  await signIn(page, editor);
  await page.goto('/questions?status=live');
  const card = page.getByTestId('question-list').locator('article').first();
  const id = (await card.getByTestId(/^card-more-/).getAttribute('data-testid'))!.replace('card-more-', '');

  // Retire is behind More and asks first; "Keep it" changes nothing.
  await page.getByTestId(`card-more-${id}`).click();
  await page.getByTestId(`card-retire-${id}`).click();
  await expect(page.getByRole('alertdialog')).toContainText('leaves the game for good');
  await page.getByRole('button', { name: 'Keep it' }).click();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);

  // Suspend acts at once; the notice stays after the card leaves the Live tab, with Undo.
  await page.getByTestId(`card-suspend-${id}`).click();
  await expect(page.getByTestId('toast')).toContainText('Suspended');
  await expect(page.getByTestId(`card-more-${id}`)).toHaveCount(0);
  await page.getByTestId('toast-undo').click();
  await expect(page.getByTestId('toast')).toContainText('back live');
  await expect(page.getByTestId(`card-more-${id}`)).toBeVisible();
});

test('on a phone, a question shows what to do with it before the editor', async ({ page }) => {
  const editor = `e2e-editor-phone-${randomInt(1e9)}@sheyyousabi.app`;
  addStaff(editor, 'editor');
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, editor);
  await page.goto('/questions?status=live');
  await page.getByTestId('question-list').locator('article h3 a').first().click();
  await expect(page.getByTestId('question-form')).toBeVisible();
  const flow = await page.getByTestId('action-suspend').boundingBox();
  const form = await page.getByTestId('question-form').boundingBox();
  expect(flow!.y).toBeLessThan(form!.y);
  // The first screen already shows the workflow buttons.
  expect(flow!.y + flow!.height).toBeLessThan(844);
});

test('workflow buttons wait for unsaved edits, and leaving asks first', async ({ page }) => {
  const writer = `e2e-writer-unsaved-${randomInt(1e9)}@sheyyousabi.app`;
  addStaff(writer, 'writer');
  await signIn(page, writer);
  await page.goto('/questions/new');
  await page.getByTestId('field-text').fill('Which city is the e2e unsaved test about?');
  for (const [i, option] of ['Ibadan', 'Kano', 'Aba', 'Jos'].entries()) {
    await page.getByTestId(`field-option${i}`).fill(option);
  }
  await page.getByTestId('field-source').fill('https://example.com/unsaved');
  await page.getByTestId('save-question').click();
  await expect(page).toHaveURL(/\/questions\/q_[0-9A-Z]+\?saved=1/);
  await expect(page.getByTestId('action-submit')).toBeEnabled();

  // An edit not saved yet: Send for review would send the saved version, so it waits.
  await page.getByTestId('field-text').fill('Which city is the e2e unsaved test about, really?');
  await expect(page.getByTestId('unsaved-note')).toBeVisible();
  await expect(page.getByTestId('action-submit')).toBeDisabled();

  // Leaving asks first; saying no stays on the page with the edit.
  page.once('dialog', (dialog) => void dialog.dismiss());
  await page.getByRole('link', { name: '← Questions' }).click();
  await expect(page.getByTestId('field-text')).toHaveValue(
    'Which city is the e2e unsaved test about, really?',
  );

  await page.getByTestId('save-question').click();
  await expect(page.getByTestId('unsaved-note')).toHaveCount(0);
  await expect(page.getByTestId('action-submit')).toBeEnabled();
});

test('taking a role away asks first, naming the person and the role', async ({ page }) => {
  const n = randomInt(1e9);
  const owner = `e2e-owner-${n}@sheyyousabi.app`;
  const writer = `e2e-writer-role-${n}@sheyyousabi.app`;
  addStaff(owner, 'owner');
  addStaff(writer, 'writer');
  await signIn(page, owner);
  await page.goto('/staff');
  const card = page.getByTestId(`staff-${writer}`);

  await card.getByTestId('remove-writer').click();
  await expect(card.getByRole('alertdialog')).toContainText('Take Writer away from E2E writer?');
  await card.getByRole('button', { name: 'Keep it' }).click();
  await expect(card.getByRole('alertdialog')).toHaveCount(0);

  await card.getByTestId('remove-writer').click();
  await card.getByTestId('remove-writer-confirm').click();
  await expect(page.getByTestId('toast')).toHaveText(/Writer taken away from E2E writer\./);
  await expect(card.getByTestId('remove-writer')).toHaveCount(0);
});

test('on a phone, buttons, fields, chips, menu links and the right-answer pick are at least 44 px', async ({
  page,
}) => {
  const writer = `e2e-writer-taps-${randomInt(1e9)}@sheyyousabi.app`;
  addStaff(writer, 'writer');
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, writer);
  await page.goto('/questions');
  const tall = async (locator: ReturnType<typeof page.locator>) =>
    expect((await locator.boundingBox())!.height, String(locator)).toBeGreaterThanOrEqual(44);
  await tall(page.locator('.cat-chips a').first());
  await tall(page.getByRole('button', { name: 'Search' }));
  await page.getByRole('button', { name: /Menu/ }).click();
  await tall(page.locator('#console-nav a').first());
  // The open menu has its own Close button, and focus goes back to Menu (UX audit L37).
  await expect(page.getByTestId('nav-close')).toBeFocused();
  await tall(page.getByTestId('nav-close'));
  await page.getByTestId('nav-close').click();
  await expect(page.locator('#console-nav')).toBeHidden();
  await expect(page.getByRole('button', { name: /Menu/ })).toBeFocused();
  await page.getByRole('button', { name: /Menu/ }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#console-nav')).toBeHidden();
  await page.goto('/questions/new');
  await tall(page.getByTestId('field-text'));
  await tall(page.locator('label.pick').first());
  await tall(page.getByTestId('save-question'));
});

test("a page that can't load says so in plain words, with Try again and the menu still there", async ({
  page,
}) => {
  const editor = `e2e-editor-err-${randomInt(1e9)}@sheyyousabi.app`;
  addStaff(editor, 'editor');
  await signIn(page, editor);
  // The API refuses this id as malformed (400, not 404), so the page can't load.
  await page.goto('/questions/q');
  await expect(page.getByTestId('page-error')).toContainText("This page didn't load");
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect(page.getByTestId('staff-name')).toBeVisible();
});

test('after the session ends, signing in again comes back to the same page', async ({ page, context }) => {
  const editor = `e2e-editor-back-${randomInt(1e9)}@sheyyousabi.app`;
  addStaff(editor, 'editor');
  await signIn(page, editor);
  await page.goto('/questions?status=live');
  await expect(page.getByTestId('question-list')).toBeVisible();

  // The session ends (as it does 12 hours after sign-in).
  await context.clearCookies({ name: 'wsa_session' });
  await page.reload();
  await expect(page).toHaveURL(/\/login\?expired=1/);
  await expect(page.getByTestId('session-ended')).toHaveText('Your session ended. Sign in again.');
  await page.getByTestId('dev-email').fill(editor);
  await page.getByTestId('dev-sign-in').click();
  await expect(page).toHaveURL(/\/questions\?status=live$/);
});

test('a search that finds nothing in this tab offers every status, and names the search', async ({
  page,
}) => {
  const editor = `e2e-editor-search-${randomInt(1e9)}@sheyyousabi.app`;
  addStaff(editor, 'editor');
  await signIn(page, editor);
  await page.goto('/questions?status=live');
  const text = (await page.getByTestId('question-list').locator('article h3').first().innerText()).trim();
  const words = text.split(' ').slice(0, 4).join(' ');

  await page.goto(`/questions?status=in_review&q=${encodeURIComponent(words)}`);
  await expect(page.getByTestId('questions-empty')).toContainText(`match “${words}”`);
  await page.getByTestId('search-all').click();
  await expect(page.getByTestId('question-list')).toContainText(words);
});

test('an editor makes a coins pack and chooses its questions', async ({ page }) => {
  const n = randomInt(1e9);
  const editor = `e2e-packs-${n}@sheyyousabi.app`;
  addStaff(editor, 'editor');
  await signIn(page, editor);

  // A question from the bank to choose: imported, so it has a reference.
  const ref = `PACK-${n}`;
  const csv = [
    'id,category,subcategory,type,difficulty,question,option_a,option_b,option_c,option_d,correct_option,fact,family_safe,valid_until,region_tag,status,source_url,source_title,added_on,review_status,reviewer,review_notes',
    `${ref},food,,mcq4,2,Which soup is pack question ${n} about?,Egusi,Ogbono,Afang,Banga,a,Egusi is made from melon seeds.,true,,ALL,draft,https://example.com/egusi,,,approved,Ada,`,
  ].join('\n');
  await page.goto('/import');
  await page.getByTestId('import-file').setInputFiles({
    name: 'food.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csv),
  });
  await page.getByTestId('import-check').click();
  await expect(page.getByTestId('import-result')).toContainText('Would add 1');
  await page.getByTestId('import-run').click();
  await expect(page.getByTestId('import-result')).toContainText('Added 1');

  // The core packs are there already, one per category.
  await page.goto('/packs');
  await expect(page.getByTestId('packs')).toContainText('Food');
  await page.getByTestId('pack-title').fill(`E2E pack ${n}`);
  await page.getByTestId('pack-access').selectOption('coins');
  await page.getByTestId('pack-price').fill('400');
  await page.getByTestId('save-pack').click();
  await expect(page).toHaveURL(/\/packs\/pk_[0-9A-Z]+$/);
  await expect(page.getByTestId('pack-state')).toHaveText('Needs 10 live questions');

  await page.getByTestId('pack-refs').fill(`${ref}\nNOPE-${n}`);
  await page.getByTestId('add-to-pack').click();
  await expect(page.getByTestId('questions-added')).toHaveText(`1 added; not found: NOPE-${n}.`);
  await expect(page.getByTestId('pack-questions')).toContainText(`Which soup is pack question ${n} about?`);
  await page.getByRole('button', { name: 'Take out' }).click();
  await expect(page.getByText('None chosen yet.')).toBeVisible();

  await page.goto('/packs');
  await expect(page.getByTestId(`pack-e2e-pack-${n}`)).toContainText('400 coins');
});

test('the import gives a blank template, refuses a misspelt column, and shows every row before saving', async ({
  page,
}) => {
  const email = `e2e-import-${randomInt(1e9)}@sheyyousabi.app`;
  addStaff(email, 'editor');
  await signIn(page, email);
  await page.goto('/import');

  // The template is our header row and nothing else.
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('import-template').click(),
  ]);
  expect(download.suggestedFilename()).toBe('sheyyousabi-questions-template.csv');
  const template = await (await download.createReadStream()).toArray();
  const header = Buffer.concat(template).toString('utf8').trim();
  expect(header).toBe(
    'id,category,subcategory,type,difficulty,question,option_a,option_b,option_c,option_d,correct_option,fact,family_safe,valid_until,region_tag,status,source_url,source_title,added_on,review_status,reviewer,review_notes',
  );
  await page.getByTestId('import-columns').click();
  await expect(page.getByTestId('import-guide')).toContainText('correct_option');

  // "qustion" for "question": refused at once, with what it meant.
  const n = randomInt(1e9);
  const row = (ref: string, question: string, answer = 'b', review = '') =>
    `${ref},food,,mcq4,2,${question},Egusi,Ogbono,Afang,Banga,${answer},Ogbono draws like okra.,true,,ALL,draft,https://example.com/ogbono,,,${review},,`;
  await page.getByTestId('import-file').setInputFiles({
    name: 'typo.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      [header.replace('question', 'qustion'), row(`PRV-${n}-1`, 'Which soup draws?')].join('\n'),
    ),
  });
  await expect(page.getByTestId('import-header-problems')).toContainText(
    '"qustion" is not a column we take: did you mean "question"?',
  );
  await expect(page.getByTestId('import-check')).toBeDisabled();

  // The right names: every row shown as it will arrive, nothing saved yet.
  await page.getByTestId('import-file').setInputFiles({
    name: 'food.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      [
        header,
        row(`PRV-${n}-1`, `Which soup draws in preview ${n}?`),
        row(`PRV-${n}-2`, `Which soup is rejected in preview ${n}?`, 'a', 'rejected'),
        row(`PRV-${n}-3`, `Which soup has no answer in preview ${n}?`, 'z'),
      ].join('\n'),
    ),
  });
  await expect(page.getByTestId('import-header-problems')).toHaveCount(0);
  await page.getByTestId('import-check').click();
  await expect(page.getByTestId('import-result')).toContainText('Would add 1: 1 in review');
  const first = page.getByTestId(`preview-PRV-${n}-1`);
  await expect(first).toContainText(`Which soup draws in preview ${n}?`);
  await expect(first.locator('li.right')).toHaveText('✓ Ogbono');
  await expect(page.getByTestId(`preview-outcome-PRV-${n}-1`)).toHaveText('In review');
  await expect(page.getByTestId(`preview-outcome-PRV-${n}-2`)).toHaveText('Skipped');
  await expect(page.getByTestId(`preview-PRV-${n}-3`)).toContainText('Mark which option is right.');
  await page.getByTestId('preview-show-error').click();
  await expect(page.getByTestId('import-preview').locator('article')).toHaveCount(1);

  await page.getByTestId('import-run').click();
  await expect(page.getByTestId('import-result')).toContainText('Added 1: 1 in review');
  await page.goto('/questions?status=in_review');
  await expect(page.getByText(`Which soup draws in preview ${n}?`)).toBeVisible();
});

test('an editor adds a One phone word card, changes it and switches it off', async ({ page }) => {
  const n = randomInt(1e9);
  const editor = `e2e-words-${n}@sheyyousabi.app`;
  addStaff(editor, 'editor');
  await signIn(page, editor);
  await page.goto('/word-cards?cat=food');
  // The starter deck is there.
  await expect(page.getByTestId('word-cards')).toContainText('Jollof rice');
  await expect(page.getByTestId('word-cards')).toContainText('Party · Tomato · Ghana');

  const word = `Boiled corn ${n}`;
  const form = page.getByTestId('add-word-card');
  await page.getByTestId('word-card-word').fill(word);
  await form.locator('input[name="banned1"]').fill('Maize');
  await form.locator('input[name="banned2"]').fill('Roadside');
  await form.locator('input[name="banned3"]').fill('Pear');
  await page.getByTestId('word-card-add').click();
  await expect(form.getByText(`Added "${word}"`)).toBeVisible();
  const row = page.locator('tr', { hasText: word });
  await expect(row).toContainText('Maize · Roadside · Pear');
  await expect(row).toContainText('Live');

  // A banned word may not repeat the word.
  await page.getByTestId('word-card-word').fill(`Corn soup ${n}`);
  await form.locator('input[name="banned1"]').fill('Corn');
  await form.locator('input[name="banned2"]').fill('Hot');
  await form.locator('input[name="banned3"]').fill('Bowl');
  await page.getByTestId('word-card-add').click();
  await expect(form.getByText('A banned word repeats the word')).toBeVisible();

  await row.getByRole('button', { name: 'Switch off' }).click();
  await expect(page.locator('tr', { hasText: word })).toContainText('Off');
});
