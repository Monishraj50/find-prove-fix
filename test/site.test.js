// Privacy, installable app, comparison with the last run, and exports.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const { good, serve, check, find, show, has, none, tmp } = require('./helpers');
const { runTest } = require('../src/web');

test('privacy: trackers and cookies before consent, and no policy', async () => {
  // Nothing leaves the computer: the tracker address is only named, the test browser has no route to it.
  const js = 'document.cookie="_ga=1";new Image().src="https://www.google-analytics.com/collect?v=1"';
  const r = await check({ '/': { body: good(`<form action="/x" method="post"><label>Email <input type="email" name="e"></label><button>Go</button></form><script>${js}</script>`).body } }, { only: ['privacy'] });
  has(r, /Tracking starts before the visitor agrees Services: Google Analytics\. Cookies: _ga\. The site does not ask/, /No link to a privacy policy/);
  none(await check({ '/': { body: good(`<p><a href="/privacy">Privacy</a></p><div id="c" class="cookie-box">Cookies? <button onclick='${js}'>Accept</button></div>`).body }, '/privacy': good('<p>We store nothing</p>') }, { only: ['privacy'] }), /^privacy/);
});
test('installable app: broken manifest and no offline start; not applicable without a manifest', async () => {
  const r = await check({ '/': good('<p>App</p>', { head: '<link rel="manifest" href="/m.json">' }), '/m.json': { type: 'application/json', body: JSON.stringify({ icons: [{ src: '/no.png', sizes: '192x192' }] }) } }, { only: ['pwa'] });
  has(r, /manifest has no name/, /no start address/, /opens like a normal web page/, /icons are missing Sizes found: 192x192/, /icon does not load/, /does not work offline/);
  assert.equal((await check({ '/': good() }, { only: ['pwa'] })).methods.find((m) => m.id === 'pwa').ran, false);
});
test('regression: the second run is compared with the first, by problems and by look', async () => {
  const keep = tmp(), s = { v: 1 }, opts = { only: ['functional', 'accessibility', 'regression'] };
  const site = await serve({ '/': () => (s.v === 1 ? good('<img src="/gone.png" alt="g">') : good('<p style="font-size:60px">Big news</p><button></button>')) });
  try {
    const first = (await runTest(site.url, { ...opts, outDir: `${keep}/1` })).report;
    assert.equal(first.methods.find((m) => m.id === 'regression').ran, false);
    s.v = 2;
    const { comparison: c } = (await runTest(site.url, { ...opts, outDir: `${keep}/2` })).report;
    assert.deepEqual(c.fixed.map((x) => x.title), ['Broken image']);
    assert.match(c.added.map((x) => x.title).join(), /Buttons must have/);
    assert.equal(c.visual.length, 1);
    assert.ok(fs.existsSync(`${keep}/2/${c.visual[0].diff}`));
    const again = (await runTest(site.url, { ...opts, outDir: `${keep}/3` })).report.comparison;
    assert.deepEqual([again.added, again.fixed, again.visual], [[], [], []], 'nothing changed, so nothing may be reported');
  } finally { await site.close(); fs.rmSync(keep, { recursive: true }); }
});
test('reports are saved as web page, table, test result and data, and text from the site cannot break them', async () => {
  const keep = tmp(), nasty = '</script><script>alert(1)</script>=1+1"&<b>';
  await check({ '/': good(`<script>console.error(${JSON.stringify(nasty).replace(/</g, '\\u003c')})</script>`, { title: 'A &lt;b&gt;title&lt;/b&gt;' }) }, { only: ['functional', 'links'] }, { keep });
  const dir = `${keep}/${fs.readdirSync(keep)[0]}`, read = (f) => fs.readFileSync(`${dir}/${f}`, 'utf8');
  assert.ok(!read('index.html').includes('<script>alert(1)'));
  assert.match(read('problems.csv'), /"Error in the browser console"/);
  assert.match(read('junit.xml'), /<testcase classname="web" name="Links">/);
  assert.equal(JSON.parse(read('report.json')).kind, 'web');
  fs.rmSync(keep, { recursive: true });
});
test('scoring: one page of many weighs less, critical problems limit the grade', () => {
  const { summarize } = require('../src/scoring'), { issue } = require('../src/util');
  const pages = (bad) => Array.from({ length: 10 }, (_, i) => ({ url: `p${i}`, issues: bad(i) })), m = () => [{ id: 'a', ran: true }, { id: 'b', ran: true }];
  const score = (bad) => summarize(pages(bad), m()).score, major = issue('a', 'major', 'x');
  assert.equal(score(() => []), 100);
  assert.ok(score((i) => (i ? [] : [major])) > score(() => [major]));
  const one = summarize(pages((i) => (i ? [] : [issue('a', 'critical', 'x')])), m());
  assert.ok(one.score < 75 && one.totals.critical === 1, `${one.score}`);
  assert.equal(score(() => [issue('a', 'info', 'x')]), 100);
  assert.equal(summarize(pages((i) => (i > 1 ? [] : [major])), m()).problems[0].pages, 2);
  // Also with very many problems, each one that is fixed raises the score.
  const many = (n) => summarize(pages((i) => (i ? [] : Array.from({ length: n }, (_, k) => issue(k % 2 ? 'a' : 'b', 'critical', `x${k}`)))), Array.from({ length: 20 }, (_, k) => ({ id: 'abcdefghijklmnopqrst'[k], ran: true }))).score;
  assert.ok([1, 2, 3, 4, 5, 6, 7].every((n) => many(n) > many(n + 1)), [1, 2, 3, 4, 5, 6, 7, 8].map(many).join());
});
