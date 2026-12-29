// The second look: a problem that comes back counts, one that came up by chance does not.
const test = require('node:test');
const assert = require('node:assert');
const { toCheck, judge } = require('../src/again');
const { issue } = require('../src/util');
const { good, html, check, serve, find, has, none } = require('./helpers');

const TWO = { again: true, patience: 1500 };
const titles = (list) => (list || []).map((p) => p.title);
/** Answers wrongly the first n times, then well. */
const atFirst = (n, bad, well) => { let left = n; return (req, res) => { const r = left > 0 ? bad : well; if (req.method !== 'HEAD' || r === bad) left--; return typeof r === 'function' ? r(req, res) : r; }; };
const PNG = { type: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>' };

test('what comes back counts, what does not is shown apart and costs no points', async () => {
  const r = await check({
    '/': good('<img src="/late.svg" alt="late" width="10" height="10"><img src="/gone.svg" alt="gone" width="10" height="10"><a href="/shop">Shop</a>'),
    '/shop': good('<p>Shop</p>', { title: 'Shop' }),
    '/late.svg': atFirst(1, { status: 404, body: '' }, PNG),
  }, { ...TWO, only: ['functional', 'links'] });
  const broken = find(r, /Broken image/);
  assert.deepEqual(broken.map((i) => [/gone/.test(i.detail), !!i.twice, !!i.once]).sort(), [[false, false, true], [true, true, false]], JSON.stringify(broken));
  assert.deepEqual([titles(r.problems), titles(r.unsure)], [['Broken image'], ['Broken image']]);
  assert.match(r.problems[0].where.map((w) => w.detail).join(), /gone/);
  assert.equal(r.problems[0].twice, true);
  assert.equal(r.again.checked, 1);
  assert.equal(r.totals.critical + r.totals.major + r.totals.minor, 1);
});

test('without the second look nothing is marked, and nothing is asked twice', async () => {
  const routes = { '/': good('<img src="/gone.svg" alt="gone" width="10" height="10">') };
  const [one, two] = [await check(routes, { only: ['functional'] }), await check(routes, { ...TWO, only: ['functional'] })], asked = (r) => r.hits.filter((h) => h === 'GET /').length;
  assert.equal(one.again, undefined);
  assert.ok(find(one, /Broken image/).every((i) => !i.once && !i.twice));
  assert.ok(asked(two) > asked(one), `${asked(two)} and ${asked(one)}`);
  const clean = await check({ '/': good() }, { ...TWO, only: ['functional'] });
  assert.equal(asked(clean), 1, 'a page without problems is not opened again, neither for a second look nor for a picture');
  assert.equal(clean.again, undefined);
});

test('a page that did not open the first time is tested after all', async () => {
  const shop = good('<p>Shop</p><a href="/deep">More</a><button></button>', { title: 'Shop' });
  const r = await check({ '/': good('<a href="/shop">Shop</a><a href="/bad">Bad</a>'), '/shop': atFirst(1, { status: 503, body: 'busy' }, shop), '/bad': { status: 500, body: 'no' }, '/deep': good('<p>Deep</p>', { title: 'Deep' }) }, { ...TWO, only: ['functional', 'accessibility'] });
  assert.deepEqual(r.pages.map((p) => p.title).sort(), ['', 'Deep', 'Good page', 'Shop']); assert.deepEqual(r.pages.filter((p) => p.unseen).map((p) => new URL(p.url).pathname), ['/bad'], 'only this one could not be looked at');
  assert.deepEqual(find(r, /Server error/).map((i) => [new URL(i.page).pathname, !!i.once, !!i.twice]).sort(), [['/bad', false, true], ['/shop', true, false]]);
  has(r, /accessibility: Buttons without a name/);
  assert.deepEqual([titles(r.problems).includes('Server error'), titles(r.unsure)], [true, ['Server error']]);
});

test('a site that is restarting is tried again after a few seconds', async () => {
  const back = await check({ '/': atFirst(1, { status: 502, body: 'restarting' }, good('<p>Hello</p>')) }, { ...TWO, only: ['functional', 'accessibility'] });
  assert.equal(back.opened, true);
  assert.deepEqual([titles(back.problems), titles(back.unsure)], [[], ['Start page gives an error']]);
  const gone = await check({ '/': { status: 502, body: 'down' } }, { ...TWO, only: ['functional'] });
  assert.equal(gone.opened, false);
  assert.deepEqual([titles(gone.problems), gone.unsure, gone.score, gone.pages[0].unseen], [['Start page gives an error'], [], 0, true]);
});

test('login and journeys get their second try at once', async () => {
  let n = 0;
  const form = html('<form action="/in"><label>Name <input name="n"></label><button>Log in</button></form>', { title: 'Log in' });
  const r = await check({
    '/': good('<a href="/login">Log in</a>'), '/login': form,
    '/in': () => (++n === 1 ? { status: 200, body: html('<p>Please wait</p>') } : { status: 302, headers: { location: '/home', 'set-cookie': 'in=1' } }),
    '/home': good('<p>Welcome</p>', { title: 'Home' }),
    '/cart': atFirst(1, good('<p>Empty</p>', { title: 'Cart' }), good('<p>One item</p>', { title: 'Cart' })),
  }, { ...TWO, patience: 800, only: ['functional', 'journeys'], login: 'open /login\nfill Name with a\nclick Log in\nexpect text Welcome', flows: 'test: Cart\nopen /cart\nexpect text One item\ntest: Never\nopen /cart\nexpect text Two items' });
  assert.equal(r.login.passed, true);
  assert.equal(r.login.again, 'passed');
  assert.deepEqual(r.flows.map((f) => [f.name, f.passed, f.again]), [['Cart', false, 'passed'], ['Never', false, 'failed']]);
  assert.deepEqual([titles(r.problems), titles(r.unsure)], [['User journey fails: Never'], ['Login steps failed', 'User journey fails: Cart']]);
  assert.match(r.methods.find((m) => m.id === 'journeys').note, /1 of 2 passed, 1 only in the second try/);
});

test('links and own API tests: only the failed ones are asked again', async () => {
  const seen = {}, count = (name, bad, times) => (req) => { seen[name] = (seen[name] || 0) + 1; return seen[name] <= times ? bad : { type: 'application/json', body: '{"ok":true}' }; };
  const r = await check({
    '/': good('<a href="/flaky">Flaky</a><a href="/dead">Dead</a><a href="/fine">Fine</a>'),
    '/flaky': count('flaky', { status: 404, body: '' }, 1), '/dead': { status: 404, body: '' }, '/fine': good('<p>x</p>', { title: 'Fine' }),
    '/once': count('once', { status: 500, body: '{}' }, 1), '/good': count('good', {}, 0), '/never': count('never', { status: 500, body: '{}' }, 99),
  }, { ...TWO, only: ['functional', 'links', 'api'], api: 'GET /once -> 200\nGET /good -> 200\nGET /never -> 200' });
  assert.deepEqual(find(r, /links: /).map((i) => [/dead/.test(i.detail), !!i.once]).sort(), [[false, true], [true, false]], JSON.stringify(find(r, /links: /)));
  assert.deepEqual(find(r, /api: Your API test/).map((i) => [/never/.test(i.detail), !!i.once]).sort(), [[false, true], [true, false]], JSON.stringify(find(r, /api: /)));
  assert.equal(seen.good, 1, 'a passed API test is not sent again, because it may write data');
  assert.equal(seen.never, 2);
});

test('clicking, phones and other browsers: the second look goes to the same place', async () => {
  let n = 0;
  const r = await check({
    '/': good(`<button onclick="fetch('/count').then((r) => r.json()).then((d) => { if (d.n === 1) throw new Error('once only'); })">Now and then</button>
      <button onclick="missing()">Always</button><div style="width:900px">wide</div>`),
    '/count': () => ({ type: 'application/json', body: JSON.stringify({ n: ++n }) }),
  }, { ...TWO, only: ['clicking', 'phones'], devices: ['desktop', 'mobile'] });
  const clicks = find(r, /clicking: /);
  assert.deepEqual(clicks.map((i) => [/once only/.test(i.detail), !!i.once, !!i.twice]).sort(), [[false, false, true], [true, true, false]], JSON.stringify(clicks));
  assert.ok(find(r, /phones: /).length && find(r, /phones: /).every((i) => i.twice), JSON.stringify(find(r, /phones: /)));
});

test('when the site goes away during the second look, nothing is taken back', async () => {
  let gone = false, opened = 0;
  const page = () => (gone ? { status: 503, body: 'down' } : (opened++, good('<button></button><img src="/x.svg" alt="x" width="9" height="9">')));
  const site = await serve({ '/': page, '/x.svg': { status: 404, body: '' } });
  const { runTest } = require('../src/web'), { tmp } = require('./helpers'), fs = require('fs'), dir = tmp();
  try {
    const { report: r } = await runTest(site.url, { ...TWO, only: ['functional', 'accessibility'], devices: ['desktop'], browsers: [], outDir: `${dir}/1`, onProgress: (e) => { if (e.phase === 'again') gone = true; } });
    assert.ok(opened > 0);
    has(r, /Broken image/, /Buttons without a name/);
    assert.ok(titles(r.problems).includes('Broken image') && titles(r.problems).some((t) => /Buttons/.test(t)), titles(r.problems).join());
    none({ pages: r.pages.map((p) => ({ ...p, issues: p.issues.filter((i) => i.once && i.title !== 'Server error') })) }, /./);
  } finally { await site.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('judging: places, numbers, other words and tests that broke', () => {
  const page = (url, ...issues) => ({ url, issues }), run = (first, later, exact) => { const todo = toCheck(first, { all: ['links'] }), r = judge(first, later, todo, { exact }); return [r, first.flatMap((p) => p.issues.map((i) => (i.twice ? 'twice' : i.once ? 'once' : '-'))).join(' ')]; };
  const slow = (ms) => issue('speed', 'major', 'Slow', `${ms} ms`), err = (t) => issue('functional', 'major', 'Script error', t);
  // Other numbers are the same problem.
  assert.equal(run([page('a', slow(5000))], [page('a', slow(6100))])[1], 'twice');
  // Five pages: three are looked at again. If none of them comes back, all five were chance. If one does, the others still count.
  const five = () => 'abcde'.split('').map((u) => page(u, slow(4000)));
  assert.deepEqual(run(five(), 'abc'.split('').map((u) => page(u))), [{ checked: 1, once: 1 }, 'once once once once once']);
  assert.deepEqual(run(five(), [page('a', slow(1)), page('b'), page('c')]), [{ checked: 1, once: 0 }, 'twice once once - -']);
  // The same error on another page, or other words on the same page, is still the same problem.
  assert.equal(run([page('a', err('x is not defined')), page('b')], [page('a'), page('b', err('x is not defined'))])[1], 'twice');
  assert.equal(run([page('a', err('x is not defined at 1'))], [page('a', err('y is null'))])[1], 'twice');
  // Two errors, and only one of them comes back.
  assert.equal(run([page('a', err('x is not defined'), err('y is null'))], [page('a', err('y is null'))])[1], 'once twice');
  // Links are known by their address only.
  const link = (u) => issue('links', 'major', 'Broken link', u);
  assert.equal(run([page('a', link('/x'), link('/y'))], [page('a', link('/y'))], ['links'])[1], 'once twice');
  assert.equal(run([page('a', link('/x'))], [page('a', link('/z'))], ['links'])[1], 'once');
  // A test that broke, or a page that did not open: nobody can say, so it stays a problem.
  assert.equal(run([page('a', slow(5000))], [page('a', issue('speed', 'info', 'This check could not finish', ''))])[1], '-');
  assert.equal(run([page('a', slow(5000))], [{ ...page('a'), closed: true }])[1], '-');
  assert.equal(run([page('a', slow(5000))], [])[1], '-');
  // Something new in the second look was seen only once too. Notes are never judged.
  const first = [page('a', issue('seo', 'info', 'A hint'))], r = run(first, [page('a', err('late'))]);
  assert.deepEqual(r, [{ checked: 0, once: 1 }, '- once']);
});
