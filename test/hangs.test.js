// Pages whose script never comes to an end. The test must end all the same, and the report must say where it happened.
const test = require('node:test');
const assert = require('node:assert');
const { check, good, has, show } = require('./helpers');

const LOOP = 'for (;;);', later = (script) => `<script>setTimeout(() => { ${script} }, 300)</script>`;
const issuesOf = (r, path) => r.pages.find((p) => new URL(p.url).pathname === path).issues.filter((i) => i.severity !== 'info');

test('a page that hangs is reported, and all other pages are tested', async () => {
  const r = await check({
    '/': good('<nav><a href="/after">After</a> <a href="/always">Always</a> <a href="/fine">Fine</a> <a href="/late">Late</a></nav>'),
    '/after': good(`<p>Some text</p><button>Buy</button>${later(LOOP)}`),
    '/always': good('<p>Some text</p><script>setInterval(() => { for (;;); }, 100)</script>'), // stopping the script does not help here
    '/fine': good('<p>Some text</p>'), '/late': { ...good('<p>Other text</p>'), delay: 26000 }, // a slow server is something else
  }, { only: ['functional', 'clicking', 'content'] });
  for (const path of ['/after', '/always']) assert.deepEqual(issuesOf(r, path).map((i) => `${i.severity} ${i.title}: ${i.detail}`), ['critical Page stops responding: Its script did not come to an end within 20 seconds, so it was stopped'], path);
  assert.deepEqual([...issuesOf(r, '/'), ...issuesOf(r, '/fine')], []); assert.doesNotMatch(show(issuesOf(r, '/late')), /stops responding|does not open/);
  assert.deepEqual(r.pages.filter((p) => p.unseen).map((p) => new URL(p.url).pathname).sort(), ['/after', '/always'], 'the other tests leave these pages out');
});
test('a page that hangs again at the second try counts, and a start page that hangs is the only thing in the report', async () => {
  const [some, start] = await Promise.all([
    check({ '/': good('<p>Some text</p><a href="/care">Care</a>'), '/care': good(`<p>Water them once a week.</p>${later(LOOP)}`) }, { only: ['functional', 'content', 'seo'], again: true }),
    check({ '/': good(`<p>Some text</p><script>${LOOP}</script>`) }, { only: ['functional', 'clicking'] }),
  ]);
  assert.deepEqual(issuesOf(some, '/care').map((i) => [i.severity, i.title, i.once, i.twice]), [['critical', 'Page stops responding', undefined, true]]);
  assert.doesNotMatch(show(some.pages.flatMap((p) => p.issues)), /several addresses|same title/);
  assert.deepEqual(start.pages.map((p) => p.issues.map((i) => `${i.severity} ${i.title}`)), [['critical Page stops responding']]);
});
test('the click, the form and the step after which a page hangs are named', async () => {
  const r = await check({ '/': good(`<button onclick="${LOOP}">At once</button> <button onclick="this.after('!'); setTimeout(() => { ${LOOP} }, 60)">Shortly after</button>
<button onclick="const end = Date.now() + 3500; while (Date.now() < end); this.after('!')">Slow</button> <button onclick="this.after('!')">Next</button>
<form action="/send" method="post" onsubmit="${LOOP}"><label>Name <input name="n"></label><button>Send</button></form>`) },
  { only: ['clicking', 'forms', 'journeys'], patience: 1500, flows: 'test: Buy\nclick Shortly after\nclick Next\ntest: Last step\nclick At once' });
  const page = r.pages[0], hangs = page.issues.filter((i) => i.title === 'Page stops responding');
  assert.deepEqual(hangs.map((i) => `${i.method} ${i.severity}: ${i.detail}`).sort(), ['clicking critical: After a click on "At once"', 'clicking critical: After a click on "Shortly after"', 'forms critical: After form "Send" was sent']);
  assert.deepEqual(hangs.map((i) => r.proofs[i.proof].steps.at(-1)).sort(), ['Click "At once"', 'Click "Shortly after"', 'Press "Send"']);
  assert.deepEqual(page.actions.map((a) => [a.label, a.result]), [['At once', 'the page hangs'], ['Shortly after', 'the page hangs'], ['Slow', 'works'], ['Next', 'works'], ['Send', 'skipped, could change something']]);
  assert.deepEqual(r.flows.map((f) => f.error), Array(2).fill('The page does not react any more'));
  assert.match(r.flows[0].failedAt, /^click (Shortly after|Next)$/); assert.equal(r.flows[1].failedAt, 'click At once'); // on a slow computer it hangs before the first click has ended
});
test('a page that is waiting for a slow server does not hang', async () => {
  let asked = 0;
  const r = await check({ '/': good(`<p>${'<button onclick="this.after(1)">More</button> '.repeat(9)}</p><a href="/late">Late</a>`), '/late': () => { asked++; return { ...good('<p>Late</p>'), delay: 9000 }; } }, { only: ['monkey'], maxPages: 1, seed: 63 });
  assert.equal(asked, 1, 'this seed presses the link once'); assert.doesNotMatch(show(r.pages[0].issues), /stops responding|stopped early/);
});
test('a page that hangs when its API fails', async () => {
  const page = good(`<p>${'Some text about the things in this shop. '.repeat(3)}</p><ul id="l"></ul><script>fetch('/api').then((r) => r.json()).then((d) => { for (let i = 0; i != d.length; i++) if (d[i]) l.append(d[i].name); })</script>`);
  const r = await check({ '/': page, '/api': { type: 'application/json', body: '[{"name":"Cup"}]' } }, { only: ['functional', 'recovery'] });
  assert.deepEqual(issuesOf(r, '/').map((i) => `${i.method} ${i.severity} ${i.title}`), ['recovery critical Page stops responding when its API fails']);
});
test('a page that hangs only on a phone is reported for the phone', async () => {
  const r = await check({ '/': good(`<p>Some text</p>${later(`if (innerWidth < 500) ${LOOP}`)}`) }, { only: ['functional', 'phones'], devices: ['desktop', 'mobile'] });
  const hangs = r.pages[0].issues.filter((i) => i.severity !== 'info');
  assert.deepEqual(hangs.map((i) => [i.method, i.severity, i.title, !!i.device]), [['phones', 'critical', 'Page stops responding', true]]); has(r, /phones: Page stops responding/);
});
