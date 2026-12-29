// What could not be tested must not look as if it were fine: not in the points, not in the report, and not for a build.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { check, good, serve, tmp } = require('./helpers');
const { runTest } = require('../src/web');
const site = require('../src/web/site');
const playwright = require('playwright');
const { runCodeTest } = require('../src/code');
const { toJUnit } = require('../src/save');
const { renderHtml } = require('../src/report');

/** Something in the program breaks while fn runs. */
async function broken(object, name, fn) { const real = object[name]; object[name] = () => { throw new Error('Something broke'); }; try { return await fn(); } finally { object[name] = real; } }
const of = (r, id) => { const { ran, blocked, note, score } = r.methods.find((m) => m.id === id); return { ran, blocked, note, score }; };

test('a check that breaks off gets no points, and what it found until then still counts', { timeout: 180000 }, async () => {
  const page = { '/': good('<p>Hello</p>', { desc: '' }) }; // no description: a minor problem for search engines
  const r = await broken(site, 'errorPages', () => broken(site, 'seo', () => check(page, { only: ['errors', 'seo', 'content', 'accessibility'] })));
  assert.deepEqual(of(r, 'errors'), { ran: false, blocked: true, note: 'Not finished. Something broke', score: undefined });
  assert.deepEqual([of(r, 'seo').ran, of(r, 'seo').blocked, of(r, 'seo').note], [true, true, 'Not complete. Something broke']); assert.ok(of(r, 'seo').score < 100);
  assert.deepEqual(of(r, 'content'), { ran: true, blocked: undefined, note: '1 page checked', score: 100 });
  assert.ok(!r.problems.some((p) => p.method === 'errors'), 'it is said once, at the top');

  const html = renderHtml(r), top = html.slice(html.indexOf('id="gap"'), html.indexOf('class="board"'));
  assert.match(top, /1 test could not run, and 1 is not complete/); assert.match(top, /<li><b class="wrap">Something broke<\/b><span>Error handling<\/span><span>Not complete: Search engines<\/span><\/li>/); assert.match(top, /The points only count the 3 tests that did run/);
  const xml = toJUnit(r);
  assert.match(xml, /errors="1"/); assert.match(xml, /name="Error handling"><error message="Could not run\. Not finished\. Something broke"\/>/); assert.match(xml, /name="Links"><skipped message="Not chosen"\/>/);
});

test('a missing browser is said at the top. Nothing is said when all went well, or when the person left something out', { timeout: 180000 }, async () => {
  const page = { '/': good() }, r = await broken(playwright.firefox, 'launch', () => check(page, { only: ['browsers', 'content'], browsers: ['firefox'] }));
  assert.equal(of(r, 'browsers').blocked, true); assert.match(of(r, 'browsers').note, /^Firefox not installed \(run: npx playwright install firefox\)/);
  assert.match(renderHtml(r), /<h1>1 test could not run<\/h1>/); // one of two: then the rest says little
  const all = await check(page, { only: ['content', 'links'], browsers: [] });
  assert.doesNotMatch(renderHtml(all).split('<script')[0], /id="gap"|could not run/i);
});

test('a page that does not open is only a note when nobody asked for that test', { timeout: 180000 }, async () => {
  const pages = { '/': good('<a href="/broken">More</a>'), '/broken': { status: 500, body: 'Oops' } }, [some, all] = [await check(pages, { only: ['seo'] }), await check(pages, { only: ['seo', 'functional'] })], of500 = (r) => r.problems.find((p) => p.title === 'Server error').severity;
  assert.deepEqual([of500(some), some.totals.critical, of500(all), all.totals.critical], ['info', 0, 'critical', 1]);
});

test('without any result there are no points: nothing is known then, which is not the same as bad', { timeout: 180000 }, async () => {
  const dir = tmp(), real = process.env.QA_REPORTS, title = (r) => renderHtml(r).match(/<h1>(.*?)<\/h1>/)[1];
  process.env.QA_REPORTS = dir;
  try {
    let color = '#fff';
    const shop = await serve({ '/': () => good(`<div style="background:${color};height:300px"></div>`) }), run = async (only) => (await runTest(shop.url, { only, devices: ['desktop'], browsers: [], outDir: fs.mkdtempSync(path.join(dir, 'r')) })).report;
    try {
      // Only the look: the first run has nothing to compare with, and later ones say what is different.
      assert.equal(title(await run(['regression'])), 'The next test is compared with this one');
      assert.equal(title(await run(['regression'])), 'Nothing looks different');
      color = '#063';
      const other = await run(['regression']);
      assert.deepEqual([other.score, title(other)], [null, '1 page looks different']); assert.match(renderHtml(other), /<h2>Since the last test<\/h2>/);
      const none = await run(['pwa']), html = renderHtml(none).split('<script')[0];
      assert.deepEqual([none.score, none.grade, title(none)], [null, null, 'Nothing was tested']);
      assert.match(html, /Why there is no result<\/h2><ul><li><b class="wrap">.+?<\/b><span>Installable web app/); assert.doesNotMatch(html, /Grade|of 100 points|Nothing to fix|Everything passed/);
      assert.ok((await run(['content', 'regression'])).score > 90);
    } finally { await shop.close(); }
  } finally { if (real === undefined) delete process.env.QA_REPORTS; else process.env.QA_REPORTS = real; fs.rmSync(dir, { recursive: true, force: true }); }
});

test('tests of a project that cannot be started are missing, and a build stops with code 1', { timeout: 180000 }, async () => {
  const dir = tmp(), out = tmp();
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'x', version: '1.0.0', scripts: { test: 'no-such-program' }, dependencies: { nothing: '1.0.0' } }));
  fs.writeFileSync(path.join(dir, 'a.js'), 'module.exports = 1;\n');
  const { report: r } = await runCodeTest(dir, { authorized: true, only: ['owntests', 'syntax', 'secrets'], outDir: tmp() });
  assert.deepEqual([of(r, 'owntests').ran, of(r, 'owntests').blocked], [false, true], of(r, 'owntests').note);
  const run = (...more) => spawnSync(process.execPath, ['cli.js', dir, '--authorized', '--only', 'owntests,syntax,secrets', '--out', out, ...more], { cwd: path.join(__dirname, '..'), encoding: 'utf8' });
  const a = run();
  assert.equal(a.status, 1, a.stdout + a.stderr); assert.match(a.stdout, /Could not run, or not complete\n {2}\S.*\n {4}The project's own tests|Could not run, or not complete/);
  assert.equal(run('--fail-on', 'never').status, 0);
  fs.rmSync(path.join(dir, 'package.json'));
  assert.equal(run().status, 0, 'a project without tests of its own is not a gap');
});
