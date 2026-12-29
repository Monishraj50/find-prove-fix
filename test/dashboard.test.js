// The dashboard as a person uses it: with mouse and keyboard in a real browser.
const test = require('node:test');
const assert = require('node:assert');
const { good, serve, dashboard } = require('./helpers');
const { launch } = require('../src/web/browser');

test('a second test waits for its turn and says so, also on a small screen', { timeout: 180000 }, async () => {
  const site = await serve({ '/': { ...good('<p>Hello</p>'), delay: 1500 } }), browser = await launch();
  try {
    await dashboard(async ({ base }) => {
      const start = async (width) => { const p = await browser.newPage({ viewport: { width, height: 800 } }); p.setDefaultTimeout(15000); await p.goto(base); await p.fill('#address', site.url); await p.click('label:has([name=depth][value=quick])'); await p.click('#go'); await p.waitForURL(/#run-/); return p; };
      const says = (p, q, text) => p.waitForFunction(([sel, t]) => document.querySelector(sel).textContent.startsWith(t), [q, text]), first = await start(1280); await says(first, '#run-name', 'The test is running');
      const second = await start(390); await says(second, '#now-doing', 'Waiting for the running test');
      assert.deepEqual(await second.evaluate(() => { const end = (q) => document.querySelector(q).getBoundingClientRect().bottom; return [document.getElementById('run-name').textContent, [...new Set([...document.querySelectorAll('#run-pile [data-say]')].map((e) => e.textContent))], end('.run .show') > end('#run-pile'), document.documentElement.scrollWidth <= innerWidth]; }), ['The test is waiting', ['Still to come'], true, true]);
      const high = await second.evaluate(() => ['window', 'handset'].map((what) => { const live = document.getElementById('live'), log = document.getElementById('log'); live.className = what; live.hidden = false; log.innerHTML = '<li>Trying every screen of the app</li>'.repeat(40); const h = document.querySelector('.run .show').getBoundingClientRect().height; live.hidden = true; log.replaceChildren(); return Math.round(h); }));
      assert.ok(high.every((h) => h < 520), `a long list of finished steps does not push the tests away: ${high}`);
      await first.click('#stop'); await says(second, '#run-name', 'The test is running'); await second.click('#stop'); await says(second, '#run-name', 'The test was stopped');
    });
  } finally { await browser.close(); await site.close(); }
});

test('problems are filtered and marked as fine, new looks are approved, and reports are deleted', { timeout: 510000 }, async () => {
  let colour = 'teal';
  const site = await serve({ '/': () => good(`<p>Lorem ipsum dolor sit amet</p><p><a href="/gone">Old page</a> <a href="/about">About us</a></p><div style="height:300px;background:${colour}"></div>`), '/about': good('<p>Who we are</p>', { title: 'About us' }) });
  const browser = await launch();
  try {
    await dashboard(async ({ base, get }) => {
      const p = await browser.newPage({ viewport: { width: 1280, height: 800 } }), bad = [];
      p.on('pageerror', (e) => bad.push(e.message)); p.setDefaultTimeout(15000);
      const row = (title) => p.locator('#problems .problem', { has: p.locator('h4', { hasText: title }) }), shown = () => p.locator('#problems .problem:visible h4').allTextContents(), news = () => p.locator('#news span').textContent();
      const id = () => p.url().match(/#report-(.+)$/)[1], saved = async () => (await get(`/api/reports/${id()}`)).json;
      const run = async () => { const before = p.url(); await p.click('#go'); await p.waitForURL((u) => /#report-/.test(u.href) && u.href !== before, { timeout: 60000 }); await p.waitForSelector('#test-again'); };
      const again = async () => { await p.click('#test-again'); await p.waitForSelector('#address:visible'); await p.waitForFunction(() => /filled in as before/.test(document.getElementById('news').textContent)); await run(); };
      const fits = async (where) => { for (const width of [1280, 390]) { await p.setViewportSize({ width, height: 800 }); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${where} scrolls sideways at ${width}`); } await p.setViewportSize({ width: 1280, height: 800 }); };

      await p.emulateMedia({ colorScheme: 'dark' }); await p.goto(base); await fits('the start page');
      assert.equal(await p.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(255, 255, 255)', 'the page stays light on a computer that is set to dark');
      await p.fill('#address', site.url); await p.click('label:has([name=depth][value=own])'); await p.click('#nothing');
      for (const t of ['functional', 'links', 'content', 'seo', 'regression']) await p.check(`[data-test=${t}]`);
      assert.match(await p.textContent('#plan .total'), /^5of 29 tests will run/);
      await run(); await fits('the report');
      const all = await shown(), first = await saved();
      assert.ok(all.includes('Broken link') && all.includes('Placeholder text left on the page'), all.join());

      // Levels and search
      await p.click('[data-f=major]');
      assert.deepEqual((await shown()).sort(), first.problems.filter((x) => x.severity === 'major').map((x) => x.title).sort());
      await p.click('[data-f=""]'); await p.fill('.filters input', 'placeholder');
      assert.deepEqual(await shown(), ['Placeholder text left on the page']);
      await p.fill('.filters input', '');

      // "This is fine" with the mouse, and back with "Undo"
      await row('Broken link').locator('summary').first().click(); await row('Broken link').getByRole('button', { name: 'This is fine' }).click();
      await p.fill('[name=why]', 'Planned for March'); await p.getByRole('button', { name: 'Mark as fine' }).click();
      await p.waitForSelector('#fine'); assert.match(await news(), /^Marked as fine\. The points (went from \d+ to \d+|stay at \d+)$/);
      assert.equal(await row('Broken link').count(), 0); assert.match(await p.textContent('#fine'), /Broken link[\s\S]*Planned for March/);
      const fine = await saved(); assert.deepEqual([fine.accepted.length, fine.problems.length, fine.score >= first.score], [1, first.problems.length - 1, true]);
      await p.locator('#news button').click(); await row('Broken link').waitFor();
      assert.match(await news(), /^It counts again/); assert.equal(await p.locator('#fine').count(), 0); assert.deepEqual((await saved()).score, first.score);

      // The same with the keyboard only
      await row('Broken link').locator('summary').first().focus();
      if (await row('Broken link').getAttribute('open') === null) await p.keyboard.press('Enter');
      for (let i = 0; i < 12 && await p.evaluate(() => document.activeElement.textContent.trim() !== 'This is fine'); i++) await p.keyboard.press('Tab');
      await p.keyboard.press('Enter'); assert.equal(await p.evaluate(() => document.activeElement.name), 'where'); // the first question: only here, or everywhere?
      await p.keyboard.press('ArrowDown'); await p.keyboard.press('Tab'); await p.keyboard.type('Known'); await p.keyboard.press('Enter');
      await p.waitForSelector('#fine'); const [mark] = (await saved()).accepted; assert.deepEqual([mark.why, mark.places], ['Known', null]);

      // The page gets another colour. The mark stays, and the new look is shown until it is approved
      colour = 'orange'; await again();
      assert.equal(await row('Broken link').count(), 0); assert.match(await p.textContent('#fine'), /Broken link/);
      assert.match(await p.textContent('#report'), /Pages that look different: 1/);
      await p.getByRole('button', { name: 'The new look is right' }).click(); await p.waitForFunction(() => /compares with the new look/.test(document.getElementById('news').textContent));
      await fits('the report with a new look'); await again();
      assert.doesNotMatch(await p.textContent('#report'), /look different: /);
      await p.locator('#fine summary').click(); await p.getByRole('button', { name: 'Count it again' }).click(); await row('Broken link').waitFor(); assert.equal((await saved()).accepted.length, 0);

      // The list of reports: one product with two older tests. Deleting asks once more
      await p.click('#to-earlier'); await p.waitForSelector('.tested'); await fits('the list of reports');
      assert.deepEqual([await p.locator('.tested > li').count(), await p.textContent('.older summary')], [1, '2 older tests']);
      const bin = p.locator('.tested > li > .bin'); await bin.click(); assert.equal(await bin.textContent(), 'Really delete?');
      await bin.blur(); assert.equal(await bin.textContent(), ''); assert.equal((await get('/api/reports')).json.length, 3);
      await bin.click(); await bin.click(); await p.waitForFunction(() => document.querySelector('.older summary')?.textContent === '1 older test'); assert.equal((await get('/api/reports')).json.length, 2);
      assert.deepEqual(bad, []);
    });
  } finally { await browser.close(); await site.close(); }
});
