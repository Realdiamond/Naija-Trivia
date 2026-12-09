// Homepage services layout (client, Nov 24): no "Next start dates"; section 1 without heading; Open Studio alone; then celebrations.
// Run against the local test server:  node tests/e2e/home-services.cjs   (screenshots go to $SHOTS if set)
const { chromium, devices } = require('playwright');
const B = process.env.BASE || 'http://localhost:8787';
const SHOTS = process.env.SHOTS;
const ok = (c, m, n = '') => { console.log(`${c ? 'PASS' : 'FAIL'} | ${m}${n ? ' | ' + n : ''}`); if (!c) process.exitCode = 1; };
(async () => {
  const b = await chromium.launch();
  for (const [name, opts] of [['phone', devices['iPhone 13']], ['desktop', { viewport: { width: 1366, height: 900 } }]]) {
    const p = await (await b.newContext(opts)).newPage();
    const errs = []; p.on('pageerror', (e) => errs.push(String(e)));
    await p.goto(B + '/');
    ok(await p.locator('#upcoming').count() === 0 && !(await p.content()).includes('Next start dates'), `${name}: “Next start dates” is gone from the homepage`);
    const groups = await p.locator('#services .svc-group').evaluateAll((gs) => gs.map((g) => ({ head: g.querySelector('.svc-head h3')?.textContent ?? '', cards: [...g.querySelectorAll('.svc-title')].map((t) => t.textContent) })));
    ok(groups.length === 3, `${name}: three sections`, JSON.stringify(groups));
    ok(groups[0].head === '' && groups[0].cards.join('|') === '6-Week Wheel Throwing|Hand Building Class|Drop-In & One-Off Classes|Paint Your Own Pottery|Kids Pottery', `${name}: section 1 has no heading and starts with the services`);
    ok(groups[1].head === 'Make at your own pace' && groups[1].cards.join('|') === 'Open Studio', `${name}: “Make at your own pace” has only Open Studio`);
    ok(groups[2].head === 'Celebrate & explore' && groups[2].cards.length === 3, `${name}: “Celebrate & explore” has its 3 services`);
    const banner = await p.locator('a', { hasText: 'See start dates' }).first().getAttribute('href').catch(() => null);
    ok(!banner || banner === '/classes/wheel-throwing', `${name}: top banner “See start dates” goes to the class page`, String(banner));
    const ov = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    ok(ov <= 1 && errs.length === 0, `${name}: no sideways scroll, no errors`, errs.join(' | '));
    if (name === 'phone') {
      // the menu opens right under the header (banner and header stay where they are) down to the bottom of the screen,
      // the page behind doesn't move, and closing fades it out and leaves the page where it was
      for (const y of [0, 900]) {
        await p.evaluate((y) => scrollTo(0, y), y); await p.waitForTimeout(150);
        const before = await p.evaluate(() => ({ y: scrollY, head: document.querySelector('.site-header').getBoundingClientRect().top }));
        await p.click('.mobile-nav summary'); await p.waitForTimeout(450);
        const r = await p.evaluate(() => { const n = document.querySelector('.mobile-nav nav').getBoundingClientRect(), h = document.querySelector('.site-header').getBoundingClientRect(); return { top: Math.round(n.top), bottom: Math.round(n.bottom), headTop: h.top, headBottom: Math.round(h.bottom), vh: innerHeight, op: getComputedStyle(document.querySelector('.mobile-nav nav')).opacity }; });
        ok(r.top === r.headBottom && r.bottom === r.vh && r.headTop === before.head && r.op === '1', `phone: open menu fills from just under the header to the bottom (scrolled ${y})`, JSON.stringify(r));
        await p.mouse.wheel(0, 400); await p.waitForTimeout(200);
        ok(await p.evaluate(() => scrollY) === before.y, `phone: the page behind the open menu doesn't scroll (scrolled ${y})`);
        await p.click('.mobile-nav summary'); await p.waitForTimeout(60);
        ok(await p.evaluate(() => document.querySelector('.mobile-nav').classList.contains('is-closing')), `phone: closing fades the menu out (scrolled ${y})`);
        await p.waitForTimeout(300);
        ok(await p.evaluate(() => !document.querySelector('.mobile-nav').open) && await p.evaluate(() => scrollY) === before.y, `phone: the menu closes and the page stays in place (scrolled ${y})`);
      }
      await p.click('.mobile-nav summary'); await p.waitForTimeout(300); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
      ok(await p.evaluate(() => !document.querySelector('.mobile-nav').open), 'phone: Escape closes the menu');
      await p.evaluate(() => scrollTo(0, 0));
    }
    if (SHOTS) {
      for (let y = 0; y < 5000; y += 500) { await p.mouse.wheel(0, 500); await p.waitForTimeout(80); }
      const sec = p.locator('#services'); await sec.scrollIntoViewIfNeeded(); await p.waitForTimeout(700);
      await sec.screenshot({ path: `${SHOTS}/services-${name}.png` });
      await p.goto(B + '/'); await p.waitForTimeout(500); await p.screenshot({ path: `${SHOTS}/home-top-${name}.png`, fullPage: false });
    }
    await p.context().close();
  }
  await b.close();
})();
