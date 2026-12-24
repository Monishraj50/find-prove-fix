// "This is fine": what somebody marked stays hidden, but only where and as long as it is the same.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const { applyFine, fineEntry, targetOf } = require('../src/fine');
const { summarize } = require('../src/scoring');
const { issue } = require('../src/util');
const { good, serve, tmp } = require('./helpers');
const { runTest } = require('../src/web');

const base = tmp();
process.env.QA_REPORTS = base; // the list is kept next to the reports
const { markFine, unmarkFine, approveLook } = require('../src/finish');
test.after(() => fs.rmSync(base, { recursive: true, force: true }));

const report = (pages, more) => ({ kind: 'web', target: 'http://shop.example', finalUrl: 'https://www.shop.example/', pages: Object.entries(pages).map(([url, issues]) => ({ url: `https://www.shop.example${url}`, issues })), ...more });
const open = (r) => r.pages.flatMap((p) => p.issues.filter((i) => !i.fine).map((i) => `${new URL(p.url).pathname} ${i.detail}`));

test('a mark counts for the same thing in the same place, also when numbers change', () => {
  const link = (u) => issue('links', 'minor', 'Broken link', `"Old" → ${u} (HTTP 404)`), slow = (ms) => issue('speed', 'major', 'Slow', `${ms} ms`);
  const first = report({ '/': [link('https://a.example/1'), slow(4100)], '/b': [link('https://a.example/1')] });
  const list = [fineEntry(first, { method: 'links', title: 'Broken link', why: ' old partner ' }), fineEntry(first, { method: 'speed', title: 'Slow' })];
  assert.deepEqual([list[0].why, list[0].severity, list[0].places.length], ['old partner', 'minor', 2]);
  assert.deepEqual(open(applyFine(first, list)), []);
  assert.equal(first.accepted.length, 2);
  // Other numbers are still fine. Another address, another page or something worse is not.
  assert.deepEqual(open(applyFine(report({ '/': [slow(9000), link('https://a.example/1')] }), list)), []);
  assert.deepEqual(open(applyFine(report({ '/': [link('https://a.example/2')], '/c': [slow(4100)] }), list)), ['/ "Old" → https://a.example/2 (HTTP 404)', '/c 4100 ms']);
  assert.deepEqual(open(applyFine(report({ '/': [{ ...slow(9000), severity: 'critical' }] }), list)), ['/ 9000 ms']);
  assert.equal(open(applyFine(report({ '/': [{ ...slow(3100), severity: 'minor' }] }), list)).length, 0, 'something milder is fine too');
  // "Everywhere" also covers new places.
  const all = [fineEntry(report({ '/': [slow(1)] }), { method: 'speed', title: 'Slow', everywhere: true })];
  assert.equal(all[0].places, null);
  assert.deepEqual(open(applyFine(report({ '/new': [slow(2)], '/': [link('x')] }), all)), ['/ "Old" → x (HTTP 404)']);
  // Taking a mark away makes it count again.
  assert.equal(open(applyFine(first, [])).length, 3);
  assert.deepEqual(first.accepted, []);
  assert.equal(fineEntry(first, { method: 'links', title: 'Not there' }), null);
});

test('things of the whole site, screens and apps are recognised too', () => {
  const header = { ...issue('security', 'minor', 'No header', 'x-frame-options'), site: true }, phone = { ...issue('phones', 'major', 'Too wide', '30 pixels'), device: 'iPhone' };
  const r = report({ '/': [header, phone] }), list = ['No header', 'Too wide'].map((title, i) => fineEntry(r, { method: ['security', 'phones'][i], title }));
  assert.deepEqual(open(applyFine(report({ '/start': [{ ...header }] }), list)), [], 'it belongs to the site, not to the page it is listed under');
  assert.deepEqual(open(applyFine(report({ '/': [{ ...phone, detail: '44 pixels' }, { ...phone, device: 'Android' }] }), list)), ['/ 30 pixels']);
  assert.equal(targetOf(r), targetOf({ kind: 'web', target: 'shop.example', finalUrl: 'http://shop.example/' }));
  assert.equal(targetOf({ kind: 'android', target: 'shop-1.2.apk', app: { Identifier: 'com.shop' } }), targetOf({ kind: 'android', target: 'shop-1.3.apk', app: { Identifier: 'com.shop' } }));
  assert.notEqual(targetOf({ kind: 'code', target: 'shop', folder: '/a/shop' }), targetOf({ kind: 'code', target: 'shop', folder: '/b/shop' }));
  // A screen of an app is known by its title, because its number only says when it was found.
  const app = (url, title) => ({ kind: 'android', target: 'a.apk', app: { Identifier: 'a' }, pages: [{ url, title, issues: [issue('accessibility', 'minor', 'Small buttons', 'menu')] }] });
  const e = [fineEntry(app('Main (2)', 'Settings'), { method: 'accessibility', title: 'Small buttons' })];
  assert.equal(applyFine(app('Main (3)', 'Settings'), e).pages[0].issues[0].fine, e[0].id);
  assert.equal(applyFine(app('Main (2)', 'Basket'), e).pages[0].issues[0].fine, undefined);
});

test('marked problems cost no points and are listed apart', () => {
  const m = () => [{ id: 'speed', ran: true }, { id: 'links', ran: true }], r = report({ '/': [issue('speed', 'critical', 'Slow', '1 ms'), { ...issue('links', 'major', 'Broken link', 'x'), once: true }] });
  assert.ok(summarize(r.pages, m()).score < 75);
  applyFine(r, [fineEntry(r, { method: 'speed', title: 'Slow' })]);
  const s = summarize(r.pages, m());
  assert.deepEqual([s.score, s.totals, s.problems.length, s.fine[0].title, s.fine[0].where[0].fine, s.unsure[0].title], [100, { critical: 0, major: 0, minor: 0, info: 0 }, 0, 'Slow', r.accepted[0].id, 'Broken link']);
});

test('from run to run: marked stays marked, "new" and "fixed" stay true, and it can be taken back', async () => {
  let pages = { '/': good('<img src="/a.png" alt="a"><a href="/b">B</a>'), '/b': good('<p>B</p>', { title: 'B' }) };
  const site = await serve({ '*': (req) => pages[req.url.split('?')[0]] }), run = async (n) => (await runTest(site.url, { only: ['functional', 'regression'], devices: ['desktop'], browsers: [], again: false, outDir: `${base}/${n}` })).report;
  try {
    const one = await run('1');
    assert.deepEqual([one.problems.map((p) => p.title), one.fine], [['Broken image'], []]);
    fs.writeFileSync(`${base}/1/report.pdf`, 'old');
    const marked = markFine(`${base}/1`, { method: 'functional', title: 'Broken image', why: 'comes next week' });
    assert.deepEqual([marked.problems, marked.fine[0].title, marked.accepted[0].why, marked.totals.major], [[], 'Broken image', 'comes next week', 0]);
    assert.ok(marked.score > one.score);
    assert.ok(!fs.existsSync(`${base}/1/report.pdf`), 'the old PDF is wrong now');
    assert.deepEqual(JSON.parse(fs.readFileSync(`${base}/1/report.json`, 'utf8')).fine.length, 1);
    assert.match(fs.readFileSync(`${base}/1/problems.csv`, 'utf8'), /,"Marked as fine"/);
    const two = await run('2');
    assert.deepEqual([two.problems, two.fine.length, two.comparison.added, two.comparison.fixed], [[], 1, [], []]);
    pages = { ...pages, '/b': good('<img src="/b.png" alt="b">', { title: 'B' }) };
    const three = await run('3');
    assert.deepEqual([three.problems[0].where.map((w) => new URL(w.page).pathname), three.fine.length, three.comparison.added.map((x) => x.title)], [['/b'], 1, ['Broken image']], 'the same problem in a new place is new');
    const back = unmarkFine(`${base}/3`, three.accepted[0].id);
    assert.deepEqual([back.problems[0].where.length, back.fine, JSON.parse(fs.readFileSync(`${base}/fine.json`, 'utf8'))], [2, [], {}]);
    assert.deepEqual((await run('4')).comparison.added, [], 'taking a mark back is not a new problem');
    assert.throws(() => markFine(`${base}/1`, { method: 'functional', title: 'Nothing' }), /not in the report/);
    fs.writeFileSync(`${base}/fine.json`, '{ broken');
    const five = await run('5');
    assert.match(JSON.stringify(five.pages[0].issues), /What was marked as fine is shown again/, 'a broken list never stops a test');
    assert.throws(() => markFine(`${base}/5`, { method: 'functional', title: 'Broken image' }), /Correct or delete this file/);
  } finally { await site.close(); fs.rmSync(`${base}/fine.json`, { force: true }); }
});

test('a new look is shown until somebody approves it, always against the last approved one', async () => {
  const dir = `${base}/look`; let size = 20;
  const site = await serve({ '/': () => good(`<p style="font-size:${size}px">Big news of today</p>`) }), run = async (n, more) => (await runTest(site.url, { only: ['functional', 'regression'], devices: ['desktop'], browsers: [], again: false, outDir: `${dir}/${n}`, ...more })).report;
  try {
    const first = await run('1');
    size = 60;
    const two = (await run('2')).comparison.visual, [v] = two, same = (a, b) => fs.readFileSync(a).equals(fs.readFileSync(b));
    assert.deepEqual([two.length, v.since, !!v.fine], [1, first.startedAt, false]);
    assert.ok(same(`${dir}/2/${v.before}`, `${dir}/1/${first.pages[0].screenshots.desktop}`));
    fs.rmSync(`${dir}/1`, { recursive: true }); // an old run may be deleted
    const three = (await run('3')).comparison.visual;
    assert.deepEqual([three.length, three[0].since, same(`${dir}/3/${three[0].before}`, `${dir}/2/${v.before}`)], [1, first.startedAt, true], 'nobody has approved it yet');
    assert.throws(() => approveLook(`${dir}/3`, { url: 'x', screen: 'desktop' }), /not in the report/);
    assert.equal(approveLook(`${dir}/3`, { url: three[0].url, screen: 'desktop' }).comparison.visual[0].fine, true);
    assert.equal(approveLook(`${dir}/3`, { undo: true }).comparison.visual[0].fine, undefined);
    approveLook(`${dir}/3`);
    assert.deepEqual((await run('4')).comparison.visual, []);
    size = 20;
    const five = await run('5', { newLook: true });
    assert.equal(five.comparison.visual[0].fine, true, 'approved in advance');
    // A run without this test must not turn a new look into the normal one.
    size = 60;
    await run('6', { skip: ['regression'], only: ['functional'] });
    assert.equal((await run('7')).comparison.visual.length, 1);
  } finally { await site.close(); }
});
