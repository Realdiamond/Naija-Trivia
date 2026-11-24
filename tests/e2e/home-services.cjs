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
