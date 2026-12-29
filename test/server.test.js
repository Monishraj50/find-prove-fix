// The command line and the dashboard's server, used from outside like a person or a script would.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const { good, serve, wait, tmp, dashboard } = require('./helpers');
const ROOT = path.join(__dirname, '..'), APPS = path.join(__dirname, 'apps');
const reports = tmp();
test.after(() => fs.rmSync(reports, { recursive: true, force: true }));

const cli = (...args) => node('cli.js', ...args), node = (...args) => new Promise((done) => {
  const p = spawn(process.execPath, args, { cwd: ROOT, env: { ...process.env, QA_REPORTS: reports } });
  let out = '';
  p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
  p.on('close', (code) => done({ code, out }));
});

test('command line: wrong input gets a clear answer and code 1', async () => {
  const cases = [
    [[], /Usage/], [['nope'], /"nope" is not a web address/], [['http://localhost:1', '--screens', 'fridge'], /Unknown screen: fridge/], [['http://localhost:1', '--browsers', 'ie'], /Unknown browser: ie/],
    [['missing.apk'], /File not found: missing\.apk/], [['./missing'], /Folder not found/], [['a.example', '--only', 'dance'], /Unknown test method: dance/], [['a.example', '--fly'], /Unknown option '--fly'[\s\S]*--help/],
    [['a.example', '--pages', '0'], /Pages must be a number/], [['a.example', 'b.example'], /one target/], [['a.example', '--journeys', 'none.txt'], /--journeys cannot be read/], [['a.example', '--fail-on', 'all'], /--fail-on must be/],
  ];
  const all = await Promise.all(cases.map(([args]) => cli(...args)));
  all.forEach(({ code, out }, i) => { assert.equal(code, 1, cases[i][0].join(' ')); assert.match(out, cases[i][1]); assert.doesNotMatch(out, /\n\s+at /, 'shows a program error'); });
});
test('a test that ends before it has a result is not a good one, and a time limit keeps the program awake', async () => {
  const lost = path.join(tmp(), 'lost.js');
  fs.writeFileSync(lost, `require(${JSON.stringify(path.join(ROOT, 'src', 'run.js'))}).TESTS.web.run = () => new Promise(() => {});`); // it waits for something that never comes, and then there is nothing left to do
  const [ended, late] = await Promise.all([node('-r', lost, 'cli.js', 'http://localhost:1'), node('-e', "require('./src/util').inTime(200, () => new Promise(() => {})).catch((e) => console.log(e.message))")]);
  assert.deepEqual([ended, late], [{ code: 1, out: 'The test ended before it had a result. Please start it again.\n' }, { code: 0, out: 'No answer within 0.2 seconds\n' }]);
  fs.rmSync(path.dirname(lost), { recursive: true, force: true });
});

test('command line: exit codes, choice of tests and output folder', async () => {
  const out = path.join(reports, 'mine');
  const [bad, never, fine, list] = await Promise.all([cli(path.join(APPS, 'bad.apk'), '--out', out), cli(path.join(APPS, 'bad.apk'), '--fail-on', 'never', '--only', 'store'), cli(path.join(APPS, 'good.apk'), '--fail-on', 'minor'), cli('--list')]);
  assert.equal(bad.code, 2); assert.match(bad.out, /grade F/); assert.match(bad.out, /critical/); assert.ok(fs.existsSync(path.join(out, 'index.html')) && fs.existsSync(path.join(out, 'junit.xml')));
  assert.equal(never.code, 0); assert.match(never.out, /Not run\n +Not chosen\n +App file, /); assert.match(bad.out, /\n +Needs a connected Android phone or emulator\n +Install and start, /);
  assert.equal(fine.code, 0, fine.out); assert.match(fine.out, /grade A, 100/);
  assert.equal(list.code, 0); assert.match(list.out, /iPhone app[\s\S]*Source code/);
  // QA_REPORTS decides where reports go: "mine" and one folder for each of the other two.
  assert.equal(fs.readdirSync(reports).filter((d) => fs.existsSync(path.join(reports, d, 'report.json'))).length, 3);
});

test('dashboard: wrong input is refused before anything starts', () => dashboard(async ({ get, post, send, dir }) => {
  const web = { kind: 'web', target: 'http://localhost:1' };
  const cases = [[{}, /address/], [{ target: 'nope' }, /not a web address/], [{ target: 'file:///etc/passwd' }, /not a web address/], [{ kind: 'x', target: 'y' }, /Choose/], [{ ...web, browsers: ['ie'] }, /browser: ie/], [{ ...web, devices: ['fridge'] }, /screen: fridge/], [{ ...web, flows: 'dance' }, /line 1/],
    [{ ...web, api: 'dance' }, /API line 1/], [{ ...web, only: 'links' }, /only/], [{ ...web, only: ['dance'] }, /dance/], [{ ...web, maxPages: '20; rm' }, /maxPages/], [{ ...web, maxPages: 9999 }, /Pages/], [{ kind: 'code', target: '/no/such/folder' }, /Folder not found/], [{ kind: 'app', target: '../../etc/passwd' }, /no longer here/]];
  for (const [body, text] of cases) { const r = await post('/api/tests', body); assert.equal(r.status, 400, JSON.stringify(body)); assert.match(r.json.error, text); }
  assert.equal((await send(__filename, 'notes.txt')).status, 400);
  const fake = (await send(__filename, 'fake.apk')).json.id, odd = await post('/api/tests', { kind: 'app', target: fake });
  assert.equal(odd.status, 400); assert.match(odd.json.error, /not .*(app|APK|ZIP)/i);
  assert.equal((await get('/api/tests/none/events')).status, 404); assert.equal((await post('/api/tests/none/stop', {})).status, 404);
  assert.deepEqual((await get('/api/reports')).json, []); assert.deepEqual(fs.readdirSync(dir), []);
}));
test('dashboard: other websites and other computers cannot use it', () => dashboard(async ({ port, dir, get }) => {
  const raw = (method, p, headers) => new Promise((done) => { const q = http.request({ port, host: '127.0.0.1', path: p, method, headers }, (r) => { r.resume(); r.on('end', () => done(r)); }); q.end(method === 'POST' ? '{"kind":"web","target":"http://localhost:1"}' : undefined); });
  const here = { host: `localhost:${port}` }, json = { 'content-type': 'application/json' };
  assert.equal((await raw('GET', '/api/reports', { host: 'evil.example' })).statusCode, 403);
  assert.equal((await raw('POST', '/api/tests', { ...here, ...json, origin: 'https://evil.example' })).statusCode, 403);
  assert.equal((await raw('POST', '/api/tests', { ...here, ...json, origin: 'null' })).statusCode, 403);
  assert.equal((await raw('GET', '/api/reports', { ...here, 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'no-cors' })).statusCode, 403);
  assert.equal((await raw('POST', '/api/tests', { ...here, 'content-type': 'text/plain' })).statusCode, 400);
  fs.writeFileSync(path.join(dir, '..', 'qa-secret.txt'), 'secret');
  for (const p of ['/reports/../qa-secret.txt', '/reports/..%2fqa-secret.txt', '/api/reports/..%2f..', '/api/reports/%2e%2e/zip']) assert.ok([403, 404].includes((await raw('GET', p, here)).statusCode), p);
  fs.rmSync(path.join(dir, '..', 'qa-secret.txt'));
  const page = await raw('GET', '/', here);
  assert.match(page.headers['content-security-policy'], /default-src 'none'.*frame-ancestors 'none'/); assert.equal(page.headers['x-content-type-options'], 'nosniff');
  const lost = await get('/nothing-here', { headers: { accept: 'text/html,*/*' } }); assert.equal(lost.status, 404); assert.match(lost.text, /This page does not exist.*href="\/"/s);
  assert.equal((await get('/')).status, 200);
}));
test('dashboard: runs tests one after the other, shows progress, stops them and keeps reports', () => dashboard(async ({ dir, get, post, send, events }) => {
  const site = await serve({ '/': good('<p>Hello</p><a href="/slow">Slow</a>'), '/slow': { ...good(), delay: 1500 } });
  try {
    const settings = { kind: 'web', target: site.url, only: ['functional', 'links', 'content'], devices: ['desktop'], browsers: [], maxPages: 2 };
    const app = (await send(path.join(APPS, 'bad.apk'))).json.id;
    const first = (await post('/api/tests', settings)).json.id, second = (await post('/api/tests', { kind: 'app', target: app })).json.id, third = (await post('/api/tests', settings)).json.id;
    assert.deepEqual((await get('/api/tests')).json.map((j) => j.status), ['running', 'waiting', 'waiting']);
    assert.equal((await post(`/api/tests/${third}/stop`, {})).status, 200);
    assert.equal((await events(third)).at(-1).phase, 'stopped');
    const seen = await events(first), app2 = await events(second);
    assert.equal(seen.at(-1).phase, 'done', JSON.stringify(seen.at(-1)));
    assert.ok(seen.length > 3 && seen.every((e, i) => !i || !e.percent || e.percent >= (seen[i - 1].percent || 0)), 'the progress goes back');
    assert.match(app2[0].message, /Waiting/); assert.equal(app2.at(-1).phase, 'done');
    const list = (await get('/api/reports')).json;
    assert.deepEqual(list.map((r) => [r.kind, r.target]), [['android', 'bad.apk'], ['web', site.url]]);
    assert.equal((await get(`/reports/${first}/index.html`)).status, 200);
    assert.equal((await get(`/api/reports/${first}`)).json.kind, 'web');
    assert.match((await get(`/api/reports/${second}/csv`)).text, /critical/);
    assert.match((await get(`/api/reports/${second}/zip`)).text, /^PK/);
    const pdf = await get(`/api/reports/${second}/pdf`);
    assert.equal(pdf.status, 200); assert.match(pdf.text, /^%PDF/);

    // A running test stops within a moment, and leaves nothing behind.
    const long = (await post('/api/tests', { ...settings, only: undefined })).json.id;
    await wait(1500);
    const t = Date.now();
    await post(`/api/tests/${long}/stop`, {});
    assert.equal((await events(long)).at(-1).phase, 'stopped'); assert.ok(Date.now() - t < 3000);
    assert.equal(fs.existsSync(path.join(dir, long)), false);
    assert.equal((await get(`/api/reports/${first}`, { method: 'DELETE' })).status, 200);
    assert.deepEqual((await get('/api/reports')).json.map((r) => r.id), [second]);
  } finally { await site.close(); }
}));
test('dashboard: the sample shop starts when somebody asks for it, and ends with the dashboard', async () => {
  let shop;
  await dashboard(async ({ get, post }) => {
    const [one, two] = await Promise.all([post('/api/sample', {}), post('/api/sample', {})]);
    assert.equal(one.status, 200, one.text); assert.equal(one.text, two.text, 'there is only one shop');
    shop = one.json;
    assert.match(await (await fetch(shop.target)).text(), /Fern &amp; Fig/);
    // What comes with it is accepted by the tests, so that one click is enough.
    const { id } = (await post('/api/tests', { kind: 'web', target: shop.target, login: shop.login, flows: shop.flows, api: shop.api, authorized: true })).json;
    assert.ok(id); assert.equal((await post(`/api/tests/${id}/stop`, {})).status, 200);
    assert.equal((await get('/sample-shop.webp')).status, 200);
  });
  await assert.rejects(fetch(shop.target), 'the shop still runs');
});
test('dashboard and command line: "This is fine", and taking it back', () => dashboard(async ({ dir, get, post, send, events }) => {
  const app = (await send(path.join(APPS, 'bad.apk'))).json.id, id = (await post('/api/tests', { kind: 'app', target: app, again: false })).json.id, one = async () => (await get('/api/reports')).json[0];
  assert.equal((await events(id)).at(-1).phase, 'done');
  const before = (await get(`/api/reports/${id}`)).json, first = before.problems[0], what = { method: first.method, title: first.title, everywhere: true, why: 'only a test' };
  const marked = await post(`/api/reports/${id}/fine`, what);
  assert.equal(marked.status, 200); assert.deepEqual([marked.json.fine[0].title, marked.json.accepted[0].why, marked.json.problems.length], [first.title, 'only a test', before.problems.length - 1]);
  assert.deepEqual((await one()).totals, marked.json.totals, 'the list of reports shows the new numbers');
  assert.ok((await get(`/reports/${id}/index.html`)).text.includes('only a test'), 'the saved page is new too');
  assert.deepEqual([(await post(`/api/reports/${id}/fine`, what)).status, (await post(`/api/reports/${id}/fine`, {})).status, (await post(`/api/reports/${id}/look`, {})).status, (await post('/api/reports/none/fine', what)).status], [400, 400, 400, 404]);
  // The list also works on the command line, for example for automatic checks on another computer.
  const list = path.join(dir, 'fine.json'), mine = path.join(dir, '..', `${path.basename(dir)}-list.json`), count = (out) => Number(out.match(/(\d+) critical/)?.[1] || 0);
  fs.copyFileSync(list, mine);
  const [with1, without, missing] = await Promise.all([cli(path.join(APPS, 'bad.apk'), '--once', '--fine', mine), cli(path.join(APPS, 'bad.apk'), '--once'), cli(path.join(APPS, 'bad.apk'), '--fine', 'none.json')]);
  fs.rmSync(mine);
  assert.match(with1.out, /1 marked as fine\n/); assert.equal(count(with1.out), count(without.out) - 1); assert.doesNotMatch(without.out, /marked as fine/); assert.equal(missing.code, 1); assert.match(missing.out, /--fine cannot be read/);
  const back = await get(`/api/reports/${id}/fine/${marked.json.accepted[0].id}`, { method: 'DELETE' });
  assert.deepEqual([back.json.fine, back.json.score, back.json.problems.length], [[], before.score, before.problems.length]);
}));
test('dashboard: takes the next port when one is in use, does not start twice, and opens in the browser', async () => {
  const port = 3500 + Math.floor(Math.random() * 90), dir = tmp(), bin = tmp(), other = require('net').createServer((s) => s.destroy()), running = [], opened = path.join(bin, 'opened');
  for (const name of ['xdg-open', 'open']) fs.writeFileSync(path.join(bin, name), `#!/bin/sh\necho "$*" >> '${opened}'\n`, { mode: 0o755 }); // stand in for the programs that open an address on Linux and Mac
  const windows = process.platform === 'win32', show = windows && !process.env.CI ? '' : 1; // Windows has no stand-in. So the real browser opens there, but only on a computer that nobody sits at
  await new Promise((done) => other.listen(port, '127.0.0.1', done));
  const start = () => { const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: port, QA_REPORTS: dir, QA_OPEN: show, DISPLAY: ':9', PATH: `${bin}${path.delimiter}${process.env.PATH}` } }), r = { p, text: '', end: new Promise((done) => p.on('close', done)) }; for (const s of [p.stdout, p.stderr]) s.on('data', (d) => { r.text += d; }); running.push(r); return r; };
  try {
    const one = start();
    for (let i = 0; i < 100 && !/ready/.test(one.text); i++) await wait(100);
    const [address] = one.text.match(/http:\/\/localhost:\d+/) || [];
    assert.ok(address && !address.endsWith(`:${port}`), one.text || `it says nothing. Its end: ${one.p.exitCode}`);
    assert.equal((await fetch(address)).status, 200);
    const two = start();
    assert.equal(await two.end, 0); assert.match(two.text, new RegExp(`already running: open ${address} in`));
    const pages = () => (fs.existsSync(opened) ? fs.readFileSync(opened, 'utf8').trim().split('\n') : []);
    if (!windows) { for (let i = 0; i < 50 && pages().length < 2; i++) await wait(100); assert.deepEqual(pages(), [address, address], 'also when it was running already'); }
  } finally { for (const r of running) { r.p.kill('SIGTERM'); await r.end; } other.close(); for (const d of [dir, bin]) fs.rmSync(d, { recursive: true, force: true }); }
});
