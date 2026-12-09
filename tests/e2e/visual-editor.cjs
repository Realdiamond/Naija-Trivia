// Browser test of the visual page editor: click → edit → live preview → draft → publish → put back.
// Usage: node tests/e2e/visual-editor.cjs   (BASE=http://localhost:8787, ADMIN_EMAIL / ADMIN_PASSWORD, SHOTS=dir for screenshots)
// It publishes a change to the Paint page and then publishes the original words back.
const { chromium, devices } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:8787';
const EMAIL = process.env.ADMIN_EMAIL || 'owner@example.com', PASS = process.env.ADMIN_PASSWORD || 'clay-and-glaze-2027';
const SHOTS = process.env.SHOTS;
let failures = 0;
const ok = (cond, msg, extra = '') => { console.log(`${cond ? 'PASS' : 'FAIL'} | ${msg}${extra ? ' | ' + extra : ''}`); if (!cond) failures++; };
const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png` }); };
const text = async (url) => (await (await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } })).text());

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await p.goto(BASE + '/admin/login'); await p.fill('input[name=email]', EMAIL); await p.fill('input[name=password]', PASS);
  await Promise.all([p.waitForNavigation(), p.click('form.wpa-login-form button')]);

  // --- start clean: no drafts left from earlier runs
  for (const slug of ['classes/paint', 'home']) await p.evaluate((u) => fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }), `/admin/pages/${slug}/discard`);
  // --- open the Paint page
  await p.goto(`${BASE}/admin/pages/classes/paint/visual`);
  await p.waitForSelector('#ve-loading', { state: 'hidden' });
  const frame = () => p.frameLocator('.ve-frame.is-on');
  const settle = () => p.waitForFunction(() => !document.body.dataset.busy && !/Saving/.test(document.querySelector('#ve-status').textContent), null, { timeout: 15000 });
  ok(await p.locator('.ve-item').count() > 5, 'outline lists what can be edited');
  await shot(p, '1-outline');

  // --- click the title on the page, type, see it live
  await frame().locator('h1').first().click();
  ok((await p.textContent('.ve-title')) === 'Title', 'clicking the title opens it in the panel');
  ok(await p.evaluate(() => document.activeElement?.classList.contains('ve-input')), 'the box is ready to type in');
  await p.keyboard.press('End'); await p.keyboard.type(' Night');
  ok((await frame().locator('h1').first().innerHTML()).endsWith('Pottery</em> Night'), 'the page changes while typing', await frame().locator('h1').first().innerHTML());
  await shot(p, '2-title');

  // --- the draft is private: visitors still see the live page, the preview shows the draft
  await p.waitForFunction(() => /Draft saved/.test(document.querySelector('#ve-status').textContent), null, { timeout: 8000 });
  ok(!(await text(`${BASE}/classes/paint`)).includes('Pottery</em> Night'), 'visitors don’t see the draft');
  ok(!(await text(`${BASE}/classes/paint?ve=1`)).includes('Pottery</em> Night'), '?ve=1 without signing in shows the live page');
  const prev = await p.evaluate(async () => (await fetch('/classes/paint?ve=1')).text());
  ok(prev.includes('Pottery</em> Night'), 'the signed-in preview shows the draft');

  // --- paragraphs: click one, add one, remove it
  await frame().locator('.dp-about p').nth(1).click();
  ok((await p.textContent('.ve-title')) === 'About text', 'clicking a paragraph opens the paragraphs');
  const before = await p.locator('.ve-row').count();
  await p.click('[data-act="row-add"]'); await p.keyboard.type('A brand new paragraph.');
  await p.waitForTimeout(2500);
  ok((await frame().locator('.dp-about > p, .dp-about [data-k] p, .dp-about p').allTextContents()).some((t) => t.includes('A brand new paragraph.')), 'a new paragraph appears on the page after saving');
  await p.locator('.ve-row').last().locator('[data-act="row-del"]').click();
  ok((await p.locator('.ve-row').count()) === before, 'removing a paragraph');
  await shot(p, '3-paragraphs');

  // --- locked things explain themselves
  await frame().locator('.bk').first().click();
  ok((await p.textContent('.ve-eyebrow')).includes('Not edited here'), 'the booking box is locked with an explanation');

  // --- photo
  await p.click('[data-act="close"]');
  await frame().locator('.dp-photo img').first().click();
  ok((await p.textContent('.ve-title')) === 'Photo', 'clicking the photo opens the photo');
  await p.click('[data-act="pick"]');
  ok(await p.locator('.ve-lib-grid button').count() > 5, 'the media library opens');
  await shot(p, '4-library');
  await p.keyboard.press('Escape');

  // --- phone view
  await p.click('[data-device="phone"]');
  ok(await p.locator('#ve-sheet.is-phone').count() === 1, 'phone view');
  await p.waitForTimeout(500); await shot(p, '5-phone');
  await p.click('[data-device="desktop"]');

  // --- undo the title change
  while (!(await p.locator('#ve-undo').isDisabled())) await p.click('#ve-undo');
  await p.waitForTimeout(900); await settle();
  ok(!(await frame().locator('h1').first().innerHTML()).includes('Night'), 'undo takes every change back');
  await settle();
  // --- publish a change, check the live page, then put it back
  await frame().locator('h1').first().click();
  await p.fill('.ve-input[data-fp]', 'Paint Your Own *Pottery* Test');
  await p.waitForTimeout(1200);
  await p.click('#ve-publish');
  await p.waitForFunction(() => /up to date/.test(document.querySelector('#ve-status').textContent), null, { timeout: 10000 });
  ok((await text(`${BASE}/classes/paint`)).includes('Pottery</em> Test'), 'publish puts the change on the website');
  await settle();
  await frame().locator('h1').first().click();
  await p.fill('.ve-input[data-fp]', 'Paint Your Own *Pottery*');
  await p.waitForTimeout(1200); await p.click('#ve-publish');
  await p.waitForFunction(() => /up to date/.test(document.querySelector('#ve-status').textContent), null, { timeout: 10000 });
  ok(!(await text(`${BASE}/classes/paint`)).includes('Pottery</em> Test'), 'the original title is published back');

  await settle();
  // --- discard
  await frame().locator('h1').first().click(); await p.keyboard.press('End'); await p.keyboard.type(' X');
  await p.waitForTimeout(1500); await p.click('#ve-discard'); await shot(p, '6-discard');
  await Promise.all([p.waitForNavigation(), p.click('.ve-confirm [data-yes]')]);
  await p.waitForSelector('#ve-loading', { state: 'hidden' });
  ok(/up to date/.test(await p.textContent('#ve-status')), 'discard throws the draft away');

  // --- the homepage: several sections, cards in groups, hiding a section
  await p.goto(`${BASE}/admin/pages/home/visual`);
  await p.waitForSelector('#ve-loading', { state: 'hidden' });
  ok(await p.locator('.ve-card-h input[type=checkbox]').count() > 2, 'homepage sections can be shown or hidden');
  await frame().locator('.svc-title, .way h3, .sc-title').first().click().catch(() => {});
  await shot(p, '7-home');
  await frame().locator('.banner').first().click();
  ok((await p.textContent('.ve-eyebrow')).includes('every page'), 'the announcement bar is a site-wide setting');
  await shot(p, '8-banner');

  // --- hide a box on a class page, see it gone in the preview, put it back
  await p.goto(`${BASE}/admin/pages/classes/paint/visual`);
  await p.waitForSelector('#ve-loading', { state: 'hidden' });
  await p.click('.ve-item:has-text("Show or hide boxes")');
  await p.locator('.ve-switch:has-text("Note under the boxes") input').uncheck({ force: true });
  await p.waitForTimeout(900); await settle();
  ok(await frame().locator('.dp-note').count() === 0, 'a hidden box disappears from the page');
  ok((await text(`${BASE}/classes/paint`)).includes('dp-note'), 'visitors still see the box until it is published');
  await p.locator('.ve-switch:has-text("Note under the boxes") input').check({ force: true });
  await p.waitForTimeout(900); await settle();
  ok(await frame().locator('.dp-note').count() === 1, 'switching it back on shows it again');

  // --- upload a photo from inside the chooser (a tiny PNG made here)
  await p.click('[data-act="close"]'); await p.click('.ve-item:has-text("Photo")'); await p.click('[data-act="pick"]');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR4nGP8z8Dwn4GBgYGJAQoAHxcCAr8/5nUAAAAASUVORK5CYII=', 'base64');
  await p.setInputFiles('.ve-lib [data-file]', { name: 'editor-test.png', mimeType: 'image/png', buffer: png });
  await p.waitForSelector('.ve-lib', { state: 'detached', timeout: 15000 }).catch(() => {});
  ok(await p.locator('.ve-lib').count() === 0 && /uploads\//.test(await p.locator('.ve-photo img').first().getAttribute('src') || ''), 'a photo can be uploaded from the chooser and is used straight away', await p.locator('.ve-lib [data-upmsg]').textContent().catch(() => ''));
  await p.waitForTimeout(900); await settle();
  await p.click('#ve-discard'); await Promise.all([p.waitForNavigation(), p.click('.ve-confirm [data-yes]')]);
  await p.waitForSelector('#ve-loading', { state: 'hidden' });

  // --- menu names: change one, see it in the page, discard
  await p.click('.ve-item:has-text("Menu names")');
  await p.fill('#site-nav_classes', 'Our Classes'); await p.waitForTimeout(300);
  ok((await frame().locator('.site-header nav a').first().textContent()).trim() === 'Our Classes', 'a menu name changes on the page while typing');
  await p.waitForTimeout(1200); await settle();
  ok(!(await text(`${BASE}/`)).includes('>Our Classes<'), 'the new menu name is not live before publishing');
  await p.click('#ve-discard'); await Promise.all([p.waitForNavigation(), p.click('.ve-confirm [data-yes]')]);
  await p.waitForSelector('#ve-loading', { state: 'hidden' });

  // --- two people on the same page: the second one is told, and nothing is overwritten
  const p2 = await ctx.newPage();
  await p2.goto(`${BASE}/admin/pages/classes/paint/visual`); await p2.waitForSelector('#ve-loading', { state: 'hidden' });
  await frame().locator('h1').first().click(); await p.keyboard.press('End'); await p.keyboard.type(' One');
  await p.waitForFunction(() => /Draft saved/.test(document.querySelector('#ve-status').textContent), null, { timeout: 8000 });
  await p2.frameLocator('.ve-frame.is-on').locator('h1').first().click(); await p2.keyboard.press('End'); await p2.keyboard.type(' Two');
  await p2.waitForSelector('.ve-confirm', { timeout: 8000 });
  ok(/editing this page too/.test(await p2.textContent('.ve-confirm h3')), 'the second editor is told someone else is editing', await p2.textContent('.ve-confirm h3'));
  const kept = await p.evaluate(async () => (await fetch('/classes/paint?ve=1')).text());
  ok(kept.includes('Pottery</em> One') && !kept.includes('Two'), 'the first editor’s draft is not overwritten');
  await p2.close();
  await p.evaluate(() => fetch('/admin/pages/classes/paint/discard', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }));

  // --- editing on a phone: with the keyboard open, the box being typed in sits just above it
  const pc = await b.newContext({ ...devices['iPhone 13'], storageState: await ctx.storageState() });
  await pc.addInitScript(() => {
    // stand-in for the phone keyboard: the visible part of the screen gets shorter, as it does when a keyboard opens
    const t = new EventTarget(); let kb = 0;
    Object.defineProperties(t, { height: { get: () => innerHeight - kb }, width: { get: () => innerWidth }, offsetTop: { value: 0 }, offsetLeft: { value: 0 }, scale: { value: 1 } });
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: t });
    window.__kb = (px) => { kb = px; t.dispatchEvent(new Event('resize')); };
  });
  const q = await pc.newPage();
  q.on('pageerror', (e) => errs.push(e.message));
  await q.goto(`${BASE}/admin/pages/home/visual`); await q.waitForSelector('#ve-loading', { state: 'hidden' });
  await q.frameLocator('.ve-frame.is-on').locator('h1').first().click();
  ok(await q.evaluate(() => document.activeElement?.classList.contains('ve-input')), 'phone: tapping the title opens its box');
  const where = () => q.evaluate(() => { const f = document.activeElement.getBoundingClientRect(), pn = document.querySelector('#ve-panel').getBoundingClientRect(); return { field: [Math.round(f.top), Math.round(f.bottom)], panel: [Math.round(pn.top), Math.round(pn.bottom)], visible: visualViewport.height, sheet: document.body.classList.contains('ve-kb'), scrollY }; });
  await q.evaluate(() => window.__kb(340)); await q.waitForTimeout(150);
  let w = await where();
  ok(w.sheet && w.field[0] >= w.panel[0] && w.field[1] <= w.visible && Math.abs(w.panel[1] - w.visible) <= 1 && w.panel[0] > 60, 'phone: keyboard open → the box being typed in sits just above the keyboard, the page still shows above it', JSON.stringify(w));
  await q.keyboard.press('End'); await q.keyboard.type(' Xy');
  w = await where();
  ok(/Xy/.test(await q.frameLocator('.ve-frame.is-on').locator('h1').first().innerText()) && w.field[1] <= w.visible, 'phone: typing still changes the page and the box stays in view', JSON.stringify(w));
  await q.evaluate(() => window.__kb(0)); await q.waitForTimeout(150);
  ok(!(await where()).sheet, 'phone: keyboard closed → the panel goes back under the page');
  await q.waitForFunction(() => !/Saving/.test(document.querySelector('#ve-status').textContent), null, { timeout: 15000 }).catch(() => {});
  await q.evaluate(() => fetch('/admin/pages/home/discard', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }));
  await shot(q, '9-phone-keyboard');
  await pc.close();

  ok(!errs.length, 'no script errors', errs.join(' / '));
  await b.close();
  console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
