// What is new since the last test, and whether it stops a release.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { METHODS } = require('../src/methods');
const { compareWithPrevious } = require('../src/compare');
const { applyFine, fineEntry } = require('../src/fine');
const { verdict } = require('../src/verdict');
const { issue } = require('../src/util');
const { good, serve, tmp } = require('./helpers');

/** Reports of the same shop, one after the other. pages: { address: [findings] }. Returns what is new in the last one, as "method title /page". */
function shop() {
  const dir = tmp(), all = METHODS.web.map((m) => m.id);
  let day = 0;
  const run = (pages, { tests = all, blocked = [], origin = 'https://shop.example', ...more } = {}) => {
    const out = path.join(dir, String(++day)), report = { kind: 'web', target: origin, finalUrl: `${origin}/`, startedAt: `2026-12-${10 + day}T00:00:00.000Z`, score: 50, grade: 'C', methods: all.map((id) => ({ id, ran: tests.includes(id), ...(blocked.includes(id) && { blocked: true, ran: false }) })), pages: Object.entries(pages).map(([url, issues]) => ({ url: origin + url, issues, screenshots: {}, ...(issues.unseen && { unseen: true }) })), ...more };
    Object.assign(report, compareWithPrevious(report, out));
    fs.mkdirSync(out); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report));
    return report;
  };
  const fresh = (...a) => { const { comparison: c } = run(...a); return c && c.added.map((i) => `${i.title}${i.was ? ` (was ${i.was})` : ''} ${i.page.replace(/^https?:\/\/[^/]+/, '')}`).sort(); };
  return { run, fresh, end: () => fs.rmSync(dir, { recursive: true, force: true }) };
}
const link = (url, text = 'Old') => ({ what: url, ...issue('links', 'major', 'Broken link', `"${text}" → ${url} (HTTP 404)`) });
const error = (text) => issue('functional', 'major', 'Script error on the page', text), server = (code) => issue('functional', 'critical', 'Server error', `HTTP ${code}`), call = (url) => issue('api', 'critical', 'API call causes a server error', `HTTP 500: GET ${url}`);

test('a second broken thing on the same page is new, but the same one is not, also when numbers or file names changed', () => {
  const s = shop();
  try {
    s.run({ '/': [link('https://a.example/1', '3 comments'), error('x is null at https://shop.example/main-3f2a1bcd.js'), call('https://shop.example/api/list?time=1700000001'), server(500)] });
    assert.deepEqual(s.fresh({ '/': [link('https://a.example/1', '4 comments'), error('x is null at https://shop.example/main-DfGhJkLm.js'), call('https://shop.example/api/list?time=1700000999'), server(503)] }), []);
    assert.deepEqual(s.fresh({ '/': [link('https://a.example/1'), link('https://a.example/2'), error('x is null at https://shop.example/main-aaaa1bbb.js'), error('y is null'), call('https://shop.example/api/list?time=1'), call('https://shop.example/api/basket'), server(500)] }), ['API call causes a server error /', 'Broken link /', 'Script error on the page /']);
    // Texts that only give numbers or examples say nothing about the place.
    const slow = (ms, level = 'minor') => issue('speed', level, 'Slow page', `${ms} ms, such as image ${ms}.png`), flow = (at) => issue('journeys', 'critical', 'User journey fails: Buy', `At "${at}": not found`);
    s.run({ '/': [slow(3000), flow('click Buy')] });
    assert.deepEqual(s.fresh({ '/': [slow(3900), flow('click Pay')] }), []);
    assert.deepEqual(s.fresh({ '/': [slow(4900, 'major'), flow('click Pay')] }), ['Slow page (was minor) /'], 'it got worse');
    assert.deepEqual(s.fresh({ '/': [slow(3000), flow('click Pay')] }), [], 'it got better');
  } finally { s.end(); }
});
test('a problem on a new page is new, unless the last test did not see all pages', () => {
  const s = shop();
  try {
    s.run({ '/': [], '/a': [link('https://a.example/1')] });
    assert.deepEqual(s.fresh({ '/': [], '/a': [link('https://a.example/1')], '/b': [link('https://a.example/1'), link('https://a.example/2'), server(500)] }, { untested: 7 }), ['Broken link /b', 'Server error /b']);
    // Now it is known that 7 pages were left out. Another choice of pages is no news, only another kind of problem is.
    assert.deepEqual(s.fresh({ '/': [], '/c': [link('https://a.example/1'), server(500)], '/d': [error('x')] }), ['Script error on the page /d']);
  } finally { s.end(); }
});
test('a new page is not blamed for what is wrong everywhere: the menu, and what nearly every page has', () => {
  const s = shop(), menu = link('https://shop.example/gone', 'In the menu'), header = issue('security', 'minor', 'No header', ''), label = issue('accessibility', 'major', 'No label', '1 field');
  try {
    s.run({ '/': [menu, header, label], '/a': [menu, header], '/b': [menu, header], '/c': [menu, header], '/d': [menu] });
    assert.deepEqual(s.fresh({ '/': [menu, header, label], '/a': [menu, header], '/b': [menu, header], '/c': [menu, header], '/d': [menu], '/new': [menu, header, label, link('https://shop.example/other')] }), ['Broken link /new', 'No label /new']);
  } finally { s.end(); }
});
test('a server error on a new page is always new, and one page alone does not say what is wrong everywhere', () => {
  const s = shop(), broken = Object.assign([server(500)], { unseen: true }), label = issue('accessibility', 'major', 'No label', '1 field');
  try {
    s.run({ '/': [], '/a': broken, '/b': broken });
    assert.deepEqual(s.fresh({ '/': [], '/a': broken, '/b': broken, '/c': broken }), ['Server error /c']);
    s.run({ '/': [label] });
    assert.deepEqual(s.fresh({ '/': [label], '/new': [label] }), ['No label /new']);
  } finally { s.end(); }
});
test('fixed is said for each thing, also when another one of its kind is still there', () => {
  const s = shop(), fixed = (pages) => s.run(pages).comparison.fixed.map((i) => [i.title, new URL(i.page).pathname, i.detail]);
  try {
    s.run({ '/': [link('https://a.example/1'), link('https://a.example/2'), link('https://a.example/3')], '/a': [link('https://a.example/1'), link('https://a.example/2')], '/b': [error('x is null at main-3f2a1bcd.js, 3 times')] });
    assert.deepEqual(fixed({ '/': [link('https://a.example/3', '4 comments')], '/a': [], '/b': [error('x is null at main-DfGhJkLm.js, 5 times')] }), [['Broken link', '/', link('https://a.example/1').detail], ['Broken link', '/', link('https://a.example/2').detail], ['Broken link', '/a', undefined]]);
  } finally { s.end(); }
});
test('a page that only gives an error hides its other problems: they are not fixed, and not new when it works again', () => {
  const s = shop(), broken = Object.assign([server(500)], { unseen: true }), a = link('https://a.example/1'), b = link('https://a.example/2'), titles = (l) => l.map((i) => `${i.title} ${new URL(i.page).pathname}`).sort();
  try {
    s.run({ '/': [error('x')], '/a': [a, error('x')], '/b': [a], '/never': broken });
    const { comparison: broke } = s.run({ '/': [], '/a': broken, '/b': [a], '/never': broken }, { score: 60 });
    assert.deepEqual([titles(broke.added), titles(broke.fixed), broke.previousScore], [['Server error /a'], ['Script error on the page /'], null], 'more points, although something broke');
    const { comparison: still } = s.run({ '/': [], '/a': broken, '/b': [a], '/never': broken }, { score: 60 });
    assert.deepEqual([still.added, still.fixed, still.previousScore], [[], [], 60]);
    // The first link was there before the page broke, the second one was not. And a page that never worked is like a new one.
    const { comparison: works } = s.run({ '/': [], '/a': [a, b], '/b': [a], '/never': [a, error('y')] }, { score: 70 });
    assert.deepEqual([works.added.map((i) => [new URL(i.page).pathname, i.detail]), titles(works.fixed), works.previousScore], [[['/a', b.detail], ['/never', 'y']], ['Script error on the page /a', 'Server error /a', 'Server error /never'], 60]);
    const { comparison: again } = s.run({ '/': [], '/a': broken, '/b': [a], '/never': [a, error('y')] }, { score: 20 });
    assert.deepEqual([titles(again.added), again.fixed, again.previousScore], [['Server error /a'], [], 70]);
  } finally { s.end(); }
});
test('what several pages have together is not fixed while one of them cannot be looked at, and not new afterwards', () => {
  const s = shop(), broken = Object.assign([server(500)], { unseen: true }), same = (detail) => ({ site: true, ...issue('seo', 'minor', 'Several pages have the same title', detail) }), said = ({ comparison: c }) => [c.added, c.fixed].map((l) => l.map((i) => i.title));
  try {
    s.run({ '/': [same('"Plants" on /a, /b')], '/a': [], '/b': [], '/c': [] });
    assert.deepEqual(said(s.run({ '/': [], '/a': broken, '/b': [], '/c': [] })), [['Server error'], []]);
    assert.deepEqual(said(s.run({ '/': [], '/a': broken, '/b': [], '/c': [] })), [[], []]);
    assert.deepEqual(said(s.run({ '/': [same('"Plants" on /a, /b')], '/a': [], '/b': [], '/c': [] })), [[], ['Server error']]);
    assert.deepEqual(said(s.run({ '/': [], '/a': [], '/b': [], '/c': broken })), [['Server error'], ['Several pages have the same title']], 'the broken page has nothing to do with it');
    s.run({ '/': [same('"Plants" on /a, /b, /d and 1 more')], '/a': [], '/b': [], '/c': [], '/d': [] });
    assert.deepEqual(said(s.run({ '/': [], '/a': [], '/b': [], '/c': broken, '/d': [] })), [['Server error'], []], 'the list was cut, so nobody knows');
  } finally { s.end(); }
});
test('what was seen only once, what is fine and what is only a note are not new', () => {
  const s = shop();
  try {
    s.run({ '/': [{ ...link('https://a.example/1'), once: true }, { ...link('https://a.example/2'), fine: 'x' }] });
    assert.deepEqual(s.fresh({ '/': [link('https://a.example/1'), link('https://a.example/2'), { ...error('x'), once: true }, { ...error('y'), fine: 'x' }, issue('functional', 'info', 'Note')] }), []);
  } finally { s.end(); }
});
test('the copies of a product have different addresses. Its name says that they belong together', () => {
  const s = shop(), pages = (origin) => ({ '/': [error(`x is null at ${origin}/main.js`)], '/a': [link(`${origin}/gone`)] }), live = 'https://shop.example', copy = 'http://localhost:3000';
  try {
    s.run(pages(live), { product: 'shop', origin: live });
    assert.deepEqual(s.fresh(pages(copy), { product: 'shop', origin: copy }), []);
    assert.deepEqual(s.fresh({ ...pages(copy), '/b': [server(500)] }, { product: 'shop', origin: copy }), ['Server error /b']);
    assert.equal(s.fresh(pages(live), { product: 'blog', origin: live }), null, 'another product');
    assert.equal(s.fresh(pages(live), { origin: live }), null, 'without a name, the address decides, and tests with a name are not meant');
    // It stands in a folder, for example a preview for one change.
    assert.deepEqual(s.fresh({ '/pr-12/': [error('x is null at https://pages.example/pr-12/main.js')], '/pr-12/a': [link('https://pages.example/pr-12/gone')] }, { product: 'shop', origin: 'https://pages.example', finalUrl: 'https://pages.example/pr-12/' }), []);
  } finally { s.end(); }
});
test('what is fine is fine in every copy of the product', () => {
  const at = (origin, text) => ({ kind: 'web', target: origin, finalUrl: `${origin}/`, pages: [{ url: `${origin}/a`, issues: [{ ...link(`${origin}/${text}`) }] }] }), what = { method: 'links', title: 'Broken link' };
  const list = [fineEntry(at('https://shop.example', 'gone'), what)], open = (r) => applyFine(r, list).pages[0].issues.filter((i) => !i.fine).length;
  assert.deepEqual([open(at('http://localhost:3000', 'gone')), open(at('https://shop.example', 'gone')), open(at('http://localhost:3000', 'other'))], [0, 0, 1]);
  list[0].places = ['/a |  | "Old" → https://shop.example/gone (HTTP #)']; // an older list has the whole address
  assert.deepEqual([open(at('https://shop.example', 'gone')), open(at('http://localhost:3000', 'gone'))], [0, 1]);
});

test('the answer: go on, stop, or not complete', () => {
  const m = (blocked) => [{ id: 'links', ran: true }, { id: 'scan', ran: !blocked, ...(blocked && { blocked: true }) }], p = (severity) => ({ severity, title: severity }), r = (more) => ({ score: 80, methods: m(), problems: [], ...more }), code = (x, o) => verdict(x, o).code;
  assert.equal(code(r()), 0); assert.equal(code(r({ problems: [p('major')] })), 0); assert.equal(code(r({ problems: [p('major')] }), { level: 'major' }), 2); assert.equal(code(r({ problems: [p('critical')] }), { level: 'never' }), 0);
  assert.equal(code(r({ methods: m(true) })), 1, 'nothing passes only because a test was missing'); assert.equal(code(r({ methods: m(true), problems: [p('critical')] })), 2);
  const old = r({ problems: [p('critical'), p('minor')], comparison: { added: [p('minor')] } });
  assert.equal(code(old, { onlyNew: true }), 0); assert.equal(code(old, { onlyNew: true, level: 'minor' }), 2); assert.equal(code(old), 2);
  assert.equal(code(r({ methods: m(true), comparison: { added: [] } }), { onlyNew: true }), 0, 'it could not run last time either'); assert.equal(code(r({ methods: m(true), comparison: { added: [], blocked: ['scan'] } }), { onlyNew: true }), 1);
  // The first test has nothing to compare with. But the product must be there.
  const first = r({ problems: [p('critical')], comparison: null });
  assert.deepEqual([code(first, { onlyNew: true }), verdict(first, { onlyNew: true }).first], [0, true]);
  assert.equal(code({ ...first, opened: false, score: 0 }, { onlyNew: true }), 2); assert.equal(code({ ...first, problems: [], score: null, methods: m(true) }, { onlyNew: true }), 1);
});
test('a test that could run last time and cannot run now is named, and so is one that ran for the first time', () => {
  const s = shop();
  try {
    s.run({ '/': [] }, { tests: ['links', 'scan'] });
    const { comparison: c } = s.run({ '/': [error('x')] }, { tests: ['links', 'functional'], blocked: ['scan'] });
    assert.deepEqual([c.blocked, c.first, c.added], [['scan'], ['functional'], []]);
  } finally { s.end(); }
});

test('command line: old problems let a release pass, a new one stops it', async () => {
  const reports = tmp(), pages = { '/': good('<p><a href="/gone">Old</a> <a href="/buy">Buy</a></p>'), '/buy': good('<p>Buy</p>', { title: 'Buy' }) };
  const one = await serve({ '*': (req) => pages[req.url] }), two = await serve({ '*': (req) => pages[req.url] });
  const cli = (site, ...more) => new Promise((done) => { const p = spawn(process.execPath, ['cli.js', site.url, '--only', 'functional,links,regression', '--once', '--screens', 'desktop', '--fail-on', 'major', ...more], { cwd: path.join(__dirname, '..'), env: { ...process.env, QA_REPORTS: reports } }); let out = ''; for (const s of [p.stdout, p.stderr]) s.on('data', (d) => { out += d; }); p.on('close', (code) => done({ code, out })); });
  try {
    assert.equal((await cli(one)).code, 2, 'the normal way: every problem counts');
    const first = await cli(one, '--name', 'shop', '--only-new');
    assert.equal(first.code, 0, first.out); assert.match(first.out, /shop, http:\/\/localhost[\s\S]*This was the first test/);
    const same = await cli(two, '--name', 'shop', '--only-new');
    assert.equal(same.code, 0, same.out); assert.match(same.out, /Since the last test, \d+ \w+ \d{4}[\s\S]*Nothing new\nNothing fixed/);
    pages['/buy'] = { status: 500, body: 'Oh no' };
    pages['/'] = good('<p><a href="/buy">Buy</a></p>');
    const worse = await cli(two, '--name', 'shop', '--only-new');
    assert.equal(worse.code, 2, worse.out); assert.match(worse.out, /1 new\n {2}Server error, critical\n1 fixed\n {2}Broken link, major/);
    assert.match((await cli(one, '--only-new', '--only', 'links')).out, /--only-new needs the test "regression"/);
  } finally { await one.close(); await two.close(); fs.rmSync(reports, { recursive: true, force: true }); }
});
