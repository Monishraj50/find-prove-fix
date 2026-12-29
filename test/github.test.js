// The ready-made Action for GitHub, on a pretend GitHub: what a change, a push, a night and a click do, and what people read afterwards.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { good, serve, tmp } = require('./helpers');
const { github } = require('./pretend-github');
const { plan, split } = require('../github/plan');
const { open, keep, shelf } = require('../github/memory');
const { message } = require('../github/words');

const ROOT = path.join(__dirname, '..');
const FEW = '--once --screens desktop --only functional,links,regression'; // enough to find something, and fast
const titleOf = (text) => text.match(/^## (.*)$/m)?.[1];
/** A shop whose pages can be changed between two runs. */
async function shop() {
  const pages = {}, clean = () => Object.assign(pages, { '/': good('<p><a href="/buy">Buy</a></p>'), '/buy': good('<p>Buy</p>', { title: 'Buy' }) });
  clean();
  const site = await serve({ '*': (req) => pages[req.url] });
  return { pages, clean, url: site.url, close: site.close, input: (more) => ({ target: site.url, more: FEW, 'stop-at': 'major', ...more }) };
}

test('changes and pushes: only what is new stops them, and there is one comment that stays up to date', async () => {
  const s = await shop(), box = await github(), run = (what, more) => box.run(what, s.input(), more);
  try {
    let r = await run('pull');
    assert.ok(r.green, r.log); assert.equal(titleOf(r.summary), 'First test of shop'); assert.match(r.summary, /nothing counts as new\. Once main is tested, changes are compared with it/);
    assert.equal(box.cache.length, 0, 'a change writes nothing into the memory of the main branch');
    r = await run('push');
    assert.ok(r.green, r.log); assert.equal(box.cache.length, 1); assert.equal(r.files[0].name, 'QA-Tester-shop-1234567.html'); assert.equal(r.files[0].days, '14'); assert.equal(box.comments.length, 1, 'a push has no pull request');

    s.pages['/'] = good('<p><a href="/buy">Buy</a> <a href="/gone">See [us](http://evil.example) @anna</a></p>'); s.pages['/buy'] = { status: 500, body: 'Oh no' };
    r = await run('pull');
    assert.ok(!r.green); assert.match(r.log, /^::error title=QA Tester::2 new problems stop this change\. The summary of this run says more\.$/m);
    assert.deepEqual([r.outputs.new, r.outputs.fixed, r.outputs.stopped, r.outputs.report], ['2', '0', 'yes', 'https://github.example/files/QA-Tester-shop-change-7.html']);
    assert.equal(box.comments.length, 1); const [{ body }] = box.comments;
    assert.match(body, /^<!-- qa-tester web shop -->\n## 2 new problems stop this change\n\n\*\*\d+ of 100 points, grade [A-F]\.\*\* Before: 100\.\n\n\[\*\*Open the report\*\*\]\(https:\/\/github\.example\/files\//);
    assert.match(body, /### New\n- \*\*Critical: Server error\*\* on `\/buy` {2}\n {2}`HTTP 500` {2}\n {2}Check the server log for this address\.\n- \*\*Major: Broken link\*\* on `\/` {2}\n {2}`"See \[us\]\(http:\/\/evil\.example\) @anna" → http/, 'words of the product stay words');
    assert.match(body, /Quick test of 2 pages in \d+ seconds?, commit abcdef1, compared with the test of main on \d/);

    r = await run('push');
    assert.ok(!r.green, 'the same problems reach the main branch'); assert.equal(titleOf(r.summary), '2 new problems in shop');
    r = await run('pull', { number: 8 });
    assert.ok(r.green, 'a change is not blamed for what others broke'); assert.equal(box.comments.length, 2); assert.match(box.comments[1].body, /## No new problems in this change[\s\S]*Still there from before: 1 critical, 1 major\. They stop nothing\./);
    r = await run('push');
    assert.ok(!r.green, 'the main branch is stopped until it is repaired'); assert.match(r.summary, /compared with the last good test/);

    s.clean();
    r = await run('pull');
    assert.ok(r.green); assert.match(box.comments[0].body, /## No new problems in this change[\s\S]*### Fixed\n- Critical: Server error on `\/buy`\n- Major: Broken link on `\/`/);
    r = await run('push');
    assert.ok(r.green); assert.equal(titleOf(r.summary), 'No new problems in shop');
    // What is kept for the next test is small, and holds nothing that a comparison does not need.
    const { copy } = box.cache.at(-1), kept = fs.readdirSync(copy, { recursive: true }).filter((f) => fs.statSync(path.join(copy, f)).isFile()).map((f) => f.split(path.sep).slice(1).join('/') || f);
    assert.deepEqual([...new Set(kept)].filter((f) => !/^screenshots\/[\w-]+\.png$/.test(f)).sort(), ['good', 'known.json', 'report.json']); assert.equal(kept.filter((f) => f === 'report.json').length, 4);
  } finally { await box.end(); await s.close(); }
});

test('nights: a message only when something is new, and "accept" makes the result the new standard', async () => {
  const s = await shop(), box = await github(), run = (what, more) => box.run(what, s.input({ test: 'full' }), more);
  try {
    assert.ok((await run('night')).green); assert.equal(box.issues.length, 0);
    s.pages['/buy'] = { status: 500, body: 'Oh no' };
    let r = await run('night');
    assert.ok(!r.green); const [issue] = box.issues; assert.equal(issue.title, 'QA Tester: 1 new problem in shop'); assert.match(issue.body, /Server error[\s\S]*Full test of 2 pages[\s\S]*This closes by itself when a later test finds everything repaired\./);
    r = await run('night');
    assert.ok(r.green, 'it was told already'); assert.equal(titleOf(r.summary), 'Still open: 1 problem in shop'); assert.deepEqual([box.issues.length, box.comments.length, r.outputs.stopped], [1, 0, 'no']);
    s.pages['/'] = good('<p><a href="/buy">Buy</a> <a href="/gone">Old</a></p>');
    r = await run('night');
    assert.ok(!r.green); assert.deepEqual([box.issues.length, box.comments.length], [1, 1]); assert.match(box.comments[0].body, /^1 new problem: Broken link\. \[See the test\]/); assert.equal(issue.title, 'QA Tester: 2 new problems in shop');
    r = await run('hand', { accept: true });
    assert.ok(r.green, r.log); assert.equal(titleOf(r.summary), 'This result is the new standard'); assert.match(r.summary, /2 problems count as known from now on/); assert.equal(issue.state, 'closed'); assert.match(box.comments[1].body, /^Somebody took the result as it is/);
    r = await run('push');
    assert.ok(r.green); assert.match(r.summary, /No new problems in shop[\s\S]*Still there from before: 1 critical, 1 major/);
    s.pages['/buy'] = good('<p>Buy <a href="/away">Away</a></p>', { title: 'Buy' });
    assert.ok(!(await run('night')).green); assert.equal(box.issues.length, 2);
    s.clean();
    assert.ok((await run('night')).green); assert.equal(box.issues[1].state, 'closed'); assert.match(box.comments.at(-1).body, /^Everything that was listed here is repaired\./);
  } finally { await box.end(); await s.close(); }
});

test('a public repository shows only numbers, unless somebody wants more', async () => {
  const s = await shop(), box = await github({ hidden: false }), words = /Server error|Broken link|\/buy|\/gone|HTTP 500/;
  try {
    await box.run('push', s.input());
    s.pages['/'] = good('<p><a href="/buy">Buy</a> <a href="/gone">Old</a></p>'); s.pages['/buy'] = { status: 500, body: 'Oh no' };
    let r = await box.run('pull', s.input());
    assert.ok(!r.green); assert.equal(r.files.length, 0); const seen = r.summary + box.comments[0].body + r.log.replace(/^ *\d+% .*$/gm, '');
    assert.doesNotMatch(seen, words); assert.match(seen, /New: 1 critical, 1 major\. Fixed: nothing\.[\s\S]*This repository is public[\s\S]*share-report: yes/);
    r = await box.run('night', s.input());
    assert.ok(!r.green); assert.equal(box.issues.length, 0); assert.doesNotMatch(r.summary, words);
    r = await box.run('pull', s.input({ 'share-report': 'yes' }));
    assert.match(r.summary, words); assert.equal(r.files.length, 1); assert.match(r.files[0].text, words);
  } finally { await box.end(); await s.close(); }
});

test('a change from a copy of the repository gets no passwords and writes nothing, but is tested', async () => {
  const s = await shop(), box = await github(), login = 'open /buy\nfill Password with $SHOP_PASSWORD';
  try {
    let r = await box.run('pull', s.input({ login }), { from: 'stranger/shop' });
    assert.ok(r.green, r.log); assert.match(r.summary, /GitHub gives no passwords to this change, because it comes from outside\. So this was left out: login\./); assert.match(r.log, /result is only on the page of this run/); assert.deepEqual(box.calls, []);
    r = await box.run('pull', s.input({ login }));
    assert.ok(!r.green); assert.match(r.log, /::error title=QA Tester::"login" uses \$SHOP_PASSWORD, but it is empty\. Add SHOP_PASSWORD to the secrets/);
    // The key may write nothing. The test itself still counts.
    box.rights = [];
    r = await box.run('pull', s.input());
    assert.ok(r.green); assert.match(r.log, /::notice title=QA Tester::The comment in the pull request could not be written\..*"pull-requests: write"/);
    box.issues.push({ number: 100, state: 'open', user: { type: 'User', login: 'stranger' }, author_association: 'NONE', title: 'x', body: '<!-- qa-tester web shop -->' });
    box.rights = ['issues']; s.pages['/buy'] = { status: 500 }; await box.run('push', s.input({ 'stop-for': 'all' })); await box.run('night', s.input({ 'stop-for': 'all' }));
    assert.deepEqual([box.issues.length, box.issues[0].title], [2, 'x'], 'a stranger cannot take the place of the message');
  } finally { await box.end(); await s.close(); }
});

test('the command that starts the product: waited for, stopped afterwards, and shown when it fails', async () => {
  const box = await github(), folder = tmp(), port = 4400 + Math.floor(Math.random() * 90), url = `http://localhost:${port}`, more = FEW;
  try {
    fs.writeFileSync(path.join(folder, 'site.js'), `setTimeout(() => require('http').createServer((q, s) => { s.writeHead(q.url === '/' ? 200 : 404, { 'content-type': 'text/html' }); s.end('<title>Shop</title><h1>Shop</h1>'); }).listen(${port}), 700)`);
    fs.writeFileSync(path.join(folder, 'fail.js'), "console.log('::add-mask::a\\nPort is taken'); process.exitCode = 3;");
    let r = await box.run('push', { target: url, start: 'echo Starting\nnode site.js', more }, { folder });
    assert.ok(r.green, r.log); assert.equal(titleOf(r.summary), 'First test of shop'); await assert.rejects(fetch(url), 'it was stopped');
    r = await box.run('pull', { target: url, start: 'node fail.js', more }, { folder });
    assert.ok(!r.green); assert.match(r.log, /::stop-commands::[\s\S]*Port is taken[\s\S]*::error title=QA Tester::"node fail\.js" ended with the code 3 before http:\/\/localhost:\d+ answered/); assert.match(box.comments[0].body, /## shop could not be tested\n\n\*\*"node fail\.js"/);
    r = await box.run('push', { target: url, wait: '1', more }, { folder });
    assert.ok(!r.green); assert.match(r.log, /did not answer within 1 seconds \(ECONNREFUSED\)\. Is there something that starts it\? The setting "start" can do that\./); assert.equal(box.cache.length, 1, 'nothing to remember');
  } finally { await box.end(); fs.rmSync(folder, { recursive: true, force: true }); }
});

test('the browsers: more programs are only fetched on Linux, or when a browser does not start', () => {
  const folder = tmp(), asked = path.join(folder, 'asked.txt'), sh = (file) => (process.platform === 'win32' ? file.replace(/\\/g, '/').replace(/^(\w):/, (_, disk) => `/${disk.toLowerCase()}`) : file); // as the shell on Windows writes it, and as node.sh gives it
  try {
    fs.writeFileSync(path.join(folder, 'npx'), '#!/bin/sh\necho "$@" >> "$ASKED"\necho "words of npx"\n[ "$4" != "$NOT" ]\n', { mode: 0o755 });
    fs.writeFileSync(path.join(folder, 'broken'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    const get = (system, { node = process.execPath, not = '-' } = {}) => {
      fs.rmSync(asked, { force: true });
      const r = spawnSync('bash', [path.join(ROOT, 'github', 'browsers.sh')], { cwd: folder, encoding: 'utf8', env: { ...process.env, RUNNER_TEMP: folder, RUNNER_OS: system, QA_NODE: sh(node), QA_FOLDER: sh(folder), QA_BROWSERS: 'chromium', ASKED: sh(asked), NOT: not } });
      return [r.status, r.stdout, fs.readFileSync(asked, 'utf8').trim().split('\n').map((l) => l.replace('playwright install ', ''))];
    };
    const plain = '--only-shell chromium', all = '--only-shell --with-deps chromium', ready = 'Ready: chromium\n', broken = path.join(folder, 'broken');
    assert.deepEqual(get('Linux'), [0, ready, [all]]);
    assert.deepEqual(get('Linux', { not: '--with-deps' }), [0, ready, [all, plain]], 'a machine on which nothing more may be installed');
    for (const system of ['Windows', 'macOS']) assert.deepEqual(get(system), [0, ready, [plain]], 'the browser starts, so nothing more is needed');
    assert.deepEqual(get('Windows', { node: broken }), [0, ready, [plain, all]]);
    const [code, log, tried] = get('Windows', { node: broken, not: '--with-deps' });
    assert.equal(code, 1); assert.deepEqual(tried, [plain, all]); assert.match(log, /words of npx[\s\S]*::error::The browsers for the test could not be fetched: chromium/);
  } finally { fs.rmSync(folder, { recursive: true, force: true }); }
});

test('the plan: what is tested, how, and with what it is compared', async () => {
  const dir = tmp(), at = process.cwd(), event = (e) => { fs.writeFileSync(path.join(dir, 'event.json'), JSON.stringify({ repository: { default_branch: 'main', private: true }, ...e })); return path.join(dir, 'event.json'); };
  const of = (name, ref, e, more) => plan({ GITHUB_EVENT_NAME: name, GITHUB_REF: ref, GITHUB_EVENT_PATH: event(e), GITHUB_REPOSITORY: 'me/shop', GITHUB_RUN_ID: '1', GITHUB_RUN_ATTEMPT: '1', GITHUB_SERVER_URL: 'https://github.com', RUNNER_TEMP: dir, RUNNER_OS: 'Linux', QA_TARGET: 'http://localhost:3000', ...more }), pick = ({ when, main, quick, save }) => [when, main, quick, save];
  try {
    process.chdir(dir);
    assert.deepEqual(pick(await of('pull_request', 'refs/pull/1/merge', { pull_request: { number: 1, head: { repo: { full_name: 'me/shop' } } } })), ['change', false, true, false]);
    assert.deepEqual(pick(await of('push', 'refs/heads/main')), ['push', true, true, true]);
    assert.deepEqual(pick(await of('push', 'refs/heads/idea')), ['change', false, true, false]);
    assert.deepEqual(pick(await of('merge_group', 'refs/heads/gh-readonly-queue/main/pr-1')), ['change', false, true, false]);
    assert.deepEqual(pick(await of('schedule', 'refs/heads/main')), ['night', true, false, true]);
    assert.deepEqual(pick(await of('workflow_dispatch', 'refs/heads/main', { inputs: { accept: 'true' } })), ['hand', true, false, true]);
    assert.deepEqual(pick(await of('release', 'refs/tags/v1')), ['push', false, false, false], 'a release is compared with the last good test');
    assert.equal((await of('workflow_dispatch', 'refs/heads/idea', { inputs: { accept: 'true' } })).accept, false, 'only the main branch sets a standard');
    // Only the browsers that are needed.
    const browsers = async (more) => (await of('push', 'refs/heads/main', {}, more)).browsers.join();
    assert.deepEqual([await browsers(), await browsers({ QA_TEST: 'full' }), await browsers({ QA_TEST: 'full', QA_MORE: '--browsers firefox' }), await browsers({ QA_TEST: 'full', QA_MORE: '--skip "browsers"' }), await browsers({ QA_TARGET: '.' })], ['chromium', 'chromium,firefox,webkit', 'chromium,firefox', 'chromium', '']);
    // Files of apps have new names in every version.
    fs.mkdirSync('build'); for (const [n, t] of [['shop-1.apk', 1000], ['shop-2.apk', 2000], ['notes.txt', 3000]]) { fs.writeFileSync(`build/${n}`, 'x'); fs.utimesSync(`build/${n}`, t, t); }
    const app = await of('push', 'refs/heads/main', {}, { QA_TARGET: 'build/shop-*.apk', QA_PHONE: 'yes' });
    assert.deepEqual([app.target, app.kind, app.name, app.android, app.phone], [path.join('build', 'shop-2.apk'), 'app', 'shop app', 34, true]);
    const [one, two] = await Promise.all(['shop', 'Shop!'].map((QA_NAME) => of('push', 'refs/heads/main', {}, { QA_NAME }))); assert.notEqual(one.memory, two.memory);
    assert.equal(fs.readFileSync((await of('push', 'refs/heads/main', {}, { QA_JOURNEYS: 'open /\nclick Buy' })).journeys, 'utf8'), 'open /\nclick Buy');
    for (const [more, words] of [[{ QA_TARGET: '' }, /"target" is missing/], [{ QA_STOP_AT: 'high' }, /"stop-at" must be one of: critical, major, minor, never\. It is: high/], [{ QA_JOURNEYS: 'tests/journeys.txt' }, /"journeys": there is no file tests\/journeys\.txt/], [{ QA_TARGET: 'build/*.aab' }, /there is no file like build\/\*\.aab/], [{ QA_TARGET: '*/shop.apk' }, /not in the names of folders/], [{ QA_PHONE: 'yes' }, /"phone" is for Android apps/], [{ QA_PHONE: '7' }, /"phone" must be one of/], [{ QA_MORE: '--out x' }, /are set by this action/], [{ QA_WAIT: 'long' }, /"wait" must be a number/], [{ QA_MORE: '--only nothing' }, /Unknown test method: nothing/], [{ QA_TARGET: 'https://mia:$SERVER_PASSWORD@test.my-shop.com', SERVER_PASSWORD: '' }, /^Error: "target" uses \$SERVER_PASSWORD, but it is empty\. Add SERVER_PASSWORD to the secrets of the repository/]]) await assert.rejects(of('push', 'refs/heads/main', {}, more), words);
    // A protected server gets its password from the secrets. Somebody else's change has none, so it is not tested, and that is said.
    const guarded = { QA_TARGET: 'https://mia:a*$b@test.my-shop.com' }, password = { QA_TARGET: 'https://mia:$SERVER_PASSWORD@test.my-shop.com' };
    assert.deepEqual([(await of('push', 'refs/heads/main', {}, guarded)).kind, (await of('push', 'refs/heads/main', {}, { ...password, SERVER_PASSWORD: 'x' })).target], ['web', password.QA_TARGET]);
    await assert.rejects(of('pull_request', 'refs/pull/1/merge', { pull_request: { number: 1, head: { repo: { full_name: 'you/shop' } } } }, password), /GitHub gives no passwords to this change, so the protected server cannot be tested/);
    const steps = await of('pull_request', 'refs/pull/1/merge', { pull_request: { number: 1, head: { repo: { full_name: 'you/shop' } } } }, { QA_JOURNEYS: 'open https://mia:$SERVER_PASSWORD@admin.my-shop.com/orders\nexpect text Orders' });
    assert.deepEqual([steps.without, steps.journeys], [['journeys'], undefined]);
    assert.deepEqual(split('--pages 50 --only "links, scan" --screens=\'desktop\''), ['--pages', '50', '--only', 'links, scan', '--screens=desktop']);
  } finally { process.chdir(at); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the memory: quick and full tests each keep their last one, and a quick test does not clear what only a full one finds', () => {
  const dir = tmp(), memory = path.join(dir, 'memory'); let day = 0;
  const after = (quick, stops = [], when = 'push') => {
    const id = String(++day).padStart(3, '0'), p = { id, memory, folder: path.join(dir, `run${id}`), when, onlyNew: true }, methods = [{ id: 'links', ran: true }, { id: 'scan', ran: !quick }, { id: 'regression', ran: true }];
    fs.mkdirSync(p.folder, { recursive: true }); open(p); const seen = shelf(memory).map((x) => `${path.basename(x.dir)}${x.good ? '' : ' bad'}`);
    fs.mkdirSync(path.join(memory, id, 'screenshots'), { recursive: true }); for (const f of ['screenshots/0.png', 'index.html']) fs.writeFileSync(path.join(memory, id, f), 'x');
    fs.writeFileSync(path.join(memory, id, 'report.json'), JSON.stringify({ kind: 'web', startedAt: new Date(day * 1e9).toISOString(), quick, methods, comparison: null, proofs: [1], login: { passed: true, steps: ['fill User with mia'] }, accounts: ['Mia'], load: { users: 50, seconds: 5, p95: 9 }, stress: { peak: 40, steps: [] }, settings: { login: 'fill User with mia' }, pages: [{ url: 'http://localhost/', title: 'Shop', screenshots: { desktop: 'screenshots/0.png', tablet: 'screenshots/1.png' }, issues: [{ method: 'links', severity: 'info', title: 'Note' }, { method: 'scan', severity: 'major', title: 'Hole', detail: 'x', fix: 'y' }] }] }));
    if (when !== 'change') keep(p, { code: stops.length ? 2 : 0, stops: stops.map((method) => ({ method, title: 'T', page: 'http://localhost/' })) });
    const known = fs.existsSync(path.join(p.folder, 'known.json')) ? JSON.parse(fs.readFileSync(path.join(p.folder, 'known.json'), 'utf8')) : [];
    return { seen, known, left: shelf(memory).map((x) => path.basename(x.dir)) };
  };
  try {
    after(false); after(false, ['scan']);
    let r = after(true); assert.deepEqual(r.seen, ['001'], 'the main branch is compared with good tests only'); assert.deepEqual(r.known, ['scan|T|/']);
    r = after(false, ['scan']); assert.deepEqual(r.known, ['scan|T|/'], 'the quick test in between knew nothing about it');
    r = after(true, [], 'change'); assert.deepEqual(r.seen, ['004 bad', '003', '002 bad', '001'], 'a change is compared with the newest one, good or bad');
    fs.rmSync(path.join(memory, '005'), { recursive: true });
    for (let i = 0; i < 12; i++) r = after(true);
    assert.equal(r.left.length, 12); assert.ok(r.left.includes('004') && r.left.includes('001'), 'the last full ones, good and bad');
    assert.deepEqual(after(false).known, ['scan|T|/']); assert.deepEqual(after(true).known, [], 'a full test found it repaired');
    const files = fs.readdirSync(memory, { recursive: true }).filter((f) => /png|html/.test(f)); assert.deepEqual(files.map((f) => f.split(path.sep)[0]), ['004', '019'], 'pictures only of the newest good and the newest bad test');
    const kept = JSON.parse(fs.readFileSync(path.join(memory, '019', 'report.json'), 'utf8')); assert.deepEqual([kept.proofs, kept.settings, kept.pages[0].issues], [undefined, undefined, [{ method: 'scan', severity: 'major', title: 'Hole', detail: 'x' }]]);
    assert.deepEqual([kept.login, kept.accounts, kept.load, kept.stress], [{ passed: true }, ['Mia'], { users: 50, seconds: 5 }, { peak: 40 }], 'so much was asked, which decides what can be called fixed');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the words for an app, for source code, and for a test that is not complete', () => {
  const p = { name: 'Shop', kind: 'app', when: 'change', onlyNew: true, shared: true, without: [], days: 14, branch: 'main', run: 'https://github.example/run', sha: 'abcdef1234', quick: true }, problem = (method, title, page, more) => ({ method, severity: 'major', title, fix: 'Fix it.', where: [{ page, detail: `${title} here` }], pages: 1, ...more });
  const report = (kind, more) => ({ kind, target: 'shop.apk', score: 70, grade: 'C', durationMs: 100000, pagesTested: 3, pages: [{ url: 'Main', title: 'Welcome' }, { url: 'Main (2)', title: 'Cart' }], problems: [problem('looks', 'Text is cut off', 'Main (2)'), problem('security', 'Password in the log', 'Main', { whole: true })], comparison: { previousRun: '2026-12-29T01:00:00.000Z', previousScore: 70, added: [], fixed: [], visual: [] }, ...more });
  const app = report('android'); app.comparison.added = [{ method: 'looks', severity: 'major', title: 'Text is cut off', page: 'Main (2)', detail: 'Total', was: 'minor' }, { method: 'security', severity: 'major', title: 'Password in the log', page: 'Main', detail: 'x' }];
  const { text, title, all } = message(p, { code: 0, reached: true, stops: [], gaps: [] }, app, {});
  assert.equal(title, '2 new problems, but nothing that stops this change'); assert.match(text, /\*\*Major: Text is cut off\*\* on Cart, was minor before {2}\n {2}`Total`/); assert.match(text, /\*\*Major: Password in the log\*\* {2}\n/, 'it belongs to the whole app'); assert.match(text, /70 of 100 points, grade C\.\*\* As before\.[\s\S]*The report could not be kept[\s\S]*Quick test of shop\.apk in 2 minutes/); assert.match(all, /All problems: 2 major/);
  const both = report('web'); both.comparison.added = [{ method: 'looks', severity: 'major', title: 'Text is cut off', page: 'http://a/x' }, { method: 'functional', severity: 'critical', title: 'Server error', page: 'http://a/y' }];
  assert.match(message(p, { code: 2, reached: true, stops: [problem('functional', 'Server error', 'http://a/y', { severity: 'critical' })], gaps: [] }, both, {}).text, /### Must be repaired\n- \*\*Critical: Server error\*\* on `\/y`[^]*### Also new\n- \*\*Major: Text is cut off\*\* on `\/x`/, 'one of two stops the change');
  const gone = report('web'), link = (page, detail) => ({ method: 'links', severity: 'major', title: 'Broken link', page: `http://a${page}`, detail }), text2 = (fixed) => { gone.comparison.fixed = fixed; return message(p, { code: 0, reached: true, stops: [], gaps: [] }, gone, {}).text; };
  assert.match(text2([link('/x', '"Old" → http://a/1')]), /### Fixed\n- Major: Broken link on `\/x`: `"Old" → http:\/\/a\/1`/, 'another broken link may still be there, so it says which one is gone'); assert.match(text2([link('/x', 'one'), link('/x', 'two'), link('/y', 'two')]), /### Fixed\n- Major: Broken link on `\/x` and `\/y`: `one` and `two`\n/); assert.match(text2([link('/x'), link('/y')]), /### Fixed\n- Major: Broken link on `\/x` and `\/y`\n/, 'nothing of this kind is left');
  const gap = message(p, { code: 1, reached: true, stops: [], gaps: [{ name: 'Security scan', note: 'The website did not answer' }] }, report('web'), { link: 'x' });
  assert.equal(gap.title, 'A test could not run'); assert.match(gap.text, /### Could not be tested\nThis ran last time, so the result is not complete\.\n- Security scan: The website did not answer/);
  const every = message({ ...p, onlyNew: false, when: 'push', main: true, kind: 'code' }, { code: 2, reached: true, stops: [problem('secrets', 'Secret in the code', 'Project')], gaps: [] }, report('code', { problems: [problem('secrets', 'Secret in the code', 'Project')] }), { link: 'x' });
  assert.equal(every.title, '1 problem in Shop'); assert.match(every.text, /### Problems\n- \*\*Major: Secret in the code\*\* {2}\n/); assert.doesNotMatch(every.text, /Still there|### New/);
  assert.equal(message(p, { code: 2, reached: false, stops: [problem('functional', 'Page cannot be opened', 'Main')], gaps: [] }, report('web', { score: 0, grade: 'F', comparison: null }), {}).title, 'Shop could not be opened');
  for (const [n, s] of [[1, 'stops'], [3, 'stop']]) assert.equal(message(p, { code: 2, reached: true, gaps: [], stops: Array.from({ length: n }, (_, i) => problem('a', `T${i}`, 'Main')) }, report('web'), {}).title, `${n} new problem${n > 1 ? 's' : ''} ${s} this change`);
});
