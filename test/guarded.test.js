// A protected test server asks for a name and a password before it shows anything (Basic login). They stand in its address: https://name:password@test.example.com
// Everything must be tested there as well. The password belongs to this server alone, and never into a report.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { runTest, prepare } = require('../src/web');
const { bare, secretsOf } = require('../src/settings');
const { parseApiList } = require('../src/web/api');
const { launch } = require('../src/web/browser');
const { serve, good, SAFE, has, none, problems, show, find, tmp, dashboard } = require('./helpers');

const PASSWORD = 'green/leaf 77', WRITTEN = encodeURIComponent(PASSWORD), CODED = Buffer.from(`mia:${PASSWORD}`).toString('base64');
/** Lets only Mia in. got: every login that somebody sent. */
function guard(routes, got = [], coded = CODED) {
  const ask = { status: 401, headers: { 'www-authenticate': 'Basic realm="Test"' }, type: 'text/plain', body: 'Who are you?' };
  const door = (r) => (req, res) => { got.push(req.headers.authorization); return req.headers.authorization === `Basic ${coded}` ? (typeof r === 'function' ? r(req, res) : r) : ask; };
  return Object.fromEntries(Object.entries({ '/favicon.ico': { type: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }, '*': { ...good('<p>Nothing here. <a href="/">To the start</a></p>', { title: 'Not found' }), status: 404 }, ...routes }).map(([at, r]) => [at, door(r)]));
}
const inside = (url, who = `mia:${WRITTEN}`) => url.replace('//', `//${who}@`);
/** Every file of a report that contains one of these words. */
const holds = (dir, ...words) => fs.readdirSync(dir, { recursive: true }).filter((f) => fs.statSync(path.join(dir, f)).isFile() && words.some((w) => fs.readFileSync(path.join(dir, f)).includes(w)));

test('a protected server is tested completely, nobody else gets its password, and no report contains it', { timeout: 120000 }, async () => {
  const strange = [], other = await serve({ '*': (req) => { strange.push(req.headers.authorization); return { status: 401, headers: { 'www-authenticate': 'Basic realm="Other"' }, type: 'text/plain', body: 'Who?' }; } });
  const site = await serve(guard({
    '/': { ...good(`<a href="/a">One</a> <img src="${other.url}/x.png" alt="From somewhere else">`, { title: 'Shop' }), headers: { ...SAFE, 'content-security-policy': "default-src * 'unsafe-inline'" } }, '/a': good('<p>The first page</p>', { title: 'One', desc: 'Another page' }), '/robots.txt': { type: 'text/plain', body: 'User-agent: *\nDisallow:' },
    '/sitemap.xml': (req) => ({ type: 'text/xml', body: `<urlset><url><loc>http://${req.headers.host}/a</loc></url></urlset>` }), '/api/orders': { type: 'application/json', body: '[]' },
  })), dir = tmp();
  try {
    const { report: r } = await runTest(inside(site.url), { outDir: path.join(dir, '1'), only: ['functional', 'links', 'errors', 'api', 'speed', 'phones', 'seo', 'security', 'journeys', 'load', 'stress'], devices: ['desktop', 'mobile'], again: true, seed: 1, authorized: true, load: { users: 3, seconds: 1 }, stress: { maxUsers: 5 }, api: 'GET /api/orders -> 200\nGET /api/none -> 200', flows: 'test: Look\nclick One\nexpect text The first page' });
    assert.deepEqual(r.pages.map((p) => [p.url, p.status]), [[`${site.url}/`, 200], [`${site.url}/a`, 200]]);
    assert.equal(r.target, site.url); assert.equal(r.settings.guard, '???');
    none(r, /sitemap|robots/i, /^(load|stress): /, /wrong address|error page/i, /certificate/i); has(r, /Your API test failed GET \/api\/none/); // the only thing that is wrong here, apart from the picture from somewhere else
    assert.deepEqual([r.load.errors, r.stress.limit, r.flows[0].passed], [0, 5, true]);
    assert.ok(strange.length && strange.every((x) => !x || x === `Basic ${Buffer.from(':').toString('base64')}`), `somebody else got ${strange}`); // an empty login says nothing
    assert.deepEqual(holds(path.join(dir, '1'), PASSWORD, WRITTEN, CODED), []);
  } finally { await site.close(); await other.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
test('a login in the address of a step, an API test or the description of an API works, and stays out of the report', { timeout: 60000 }, async () => {
  const doc = { openapi: '3.0.0', info: { title: 'x', version: '1' }, paths: { '/a': { get: { responses: { 200: { description: 'ok' } } } } } }, got = [], seen = [], dir = tmp();
  const other = await serve(guard({ '/in': good('<p>Welcome, Mia</p>', { title: 'Inside' }), '/api/orders': { type: 'application/json', body: '[]' }, '/a': { type: 'application/json', body: '{}' }, '/openapi.json': { type: 'application/json', body: JSON.stringify(doc) } }, got));
  const site = await serve({ '/': (req) => { seen.push(req.headers.authorization); return good('<a href="/a">One</a>'); }, '/a': good('<p>One</p>', { title: 'One', desc: 'Another page' }) }), at = inside(other.url);
  try {
    const { report: r } = await runTest(site.url, { outDir: path.join(dir, '1'), only: ['functional', 'api', 'journeys'], again: false, patience: 2000, flows: `test: Look inside\nopen ${at}/in\nexpect text Welcome, Mia`, api: `header X-Api-Key: other-key-1\nGET ${at}/api/orders -> 200\nGET ${at}/api/none -> 200`, openapi: `${at}/openapi.json` });
    assert.deepEqual([r.flows[0].passed, r.flows[0].steps[0].step], [true, `open ${other.url}/in`]);
    assert.equal(problems(r).split('\n').length, 1, problems(r)); has(r, /Your API test failed GET http:\/\/••••@localhost:\d+\/api\/none -> 200: the answer was HTTP 404/);
    assert.ok(got.includes(`Basic ${CODED}`)); assert.deepEqual(seen.filter(Boolean), [], 'the site itself does not get it');
    assert.match(r.methods.find((m) => m.id === 'api').note, new RegExp(`from ${other.url}/openapi\\.json`));
    for (const k of ['flows', 'api', 'openapi']) assert.match(r.settings[k], /http:\/\/\?\?\?@localhost/);
    assert.deepEqual(holds(path.join(dir, '1'), PASSWORD, WRITTEN, CODED, 'other-key-1'), []);
    for (const [k, line] of [['flows', 'Journey line 2'], ['api', 'API line 2'], ['openapi', 'The description of the API']]) assert.throws(() => prepare(site.url, { [k]: r.settings[k].replace('Key: ???', 'Key: 1') }), new RegExp(`${line}: write the password again`));
    // One request can only have one login. The one in its own address wins.
    assert.deepEqual(parseApiList('header authorization: Bearer 1\nheader X-Key: 2\nGET https://mia:x@a.example/b -> 200').map((c) => [c.target, c.headers, c.shown.Authorization]), [['https://a.example/b', { 'X-Key': '2', Authorization: 'Basic bWlhOng=' }, 'Basic ••••']]);
  } finally { await site.close(); await other.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
test('a password that is also a part of the address does not break the addresses in the report', { timeout: 30000 }, async () => {
  const site = await serve(guard({ '/': good('<a href="/gone">Gone</a>') }, [], Buffer.from('mia:localhost').toString('base64'))), dir = tmp();
  try {
    const { report: r } = await runTest(inside(site.url, 'mia:localhost'), { outDir: dir, only: ['functional', 'links'], again: false, patience: 500 });
    has(r, /Broken link .*gone/); assert.ok(r.proofs.length); assert.doesNotMatch(JSON.stringify(r.proofs), /••••/); assert.match(JSON.stringify(r.proofs), new RegExp(`curl -u name:password -sI '${site.url}/gone'`), 'without a login, this command would only be asked for one');
  } finally { await site.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
test('what is hidden in the proofs: the password, or a key that stands in the place of the name', () => {
  const hidden = (username, password) => [...secretsOf({ door: [{ username, password }] }).keys()];
  assert.deepEqual([hidden('mia', 'green-leaf'), hidden('key-5511', ''), hidden('key-5511', 'x')], [['green-leaf'], ['key-5511'], ['key-5511']]);
  assert.deepEqual([hidden('test', '123'), hidden('administrator', 'x')], [[], []], 'an ordinary word stands everywhere in a page');
});
test('without the right name and password, the report says what is missing', { timeout: 60000 }, async () => {
  const site = await serve(guard({ '/': good() })), moved = await serve({ '*': { status: 302, headers: { location: site.url }, body: '' } }), dir = tmp(), run = async (address, n) => (await runTest(address, { outDir: path.join(dir, n), only: ['functional'], again: false, patience: 500 })).report;
  try {
    const [nobody, wrong, elsewhere] = await Promise.all([run(site.url, '1'), run(inside(site.url, 'mia:wrong-leaf-1'), '2'), run(inside(moved.url), '3')]);
    assert.deepEqual([nobody.opened, wrong.opened], [false, false]);
    assert.equal(problems(nobody), `critical functional: Site refuses the test browser | HTTP 401. The server ${site.url.slice(7)} asks for a name and a password (${site.url}/)`, 'the same words in every browser'); assert.ok(find(nobody, /asks for a name/)[0].fix.includes(`: ${inside(site.url, 'name:password')}. `));
    assert.match(problems(wrong), /^critical functional: [^\n]*The server does not accept the name and the password in the address/); assert.match(find(wrong, /does not accept/)[0].fix, /%2F/);
    assert.deepEqual(holds(path.join(dir, '2'), 'wrong-leaf-1'), []);
    // The address led to another server. That one did not get the login, so it is named.
    assert.ok(problems(elsewhere).includes(`The server ${site.url.slice(7)} asks for a name and a password`), problems(elsewhere)); assert.ok(find(elsewhere, /asks for a name/)[0].fix.includes(`: ${inside(site.url, 'name:password')}. `));
  } finally { await site.close(); await moved.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
test('the dashboard shows the address without the password, and "Test again" asks for it', { timeout: 120000 }, async () => {
  const site = await serve(guard({ '/': good() })), browser = await launch();
  try { await dashboard(async ({ base, dir, get }) => {
    const p = await browser.newPage(), short = site.url.replace('http://', ''), run = async () => { const before = p.url(); await p.click('#go'); await p.waitForURL((u) => /#report-/.test(u.href) && u.href !== before, { timeout: 60000 }); await p.waitForSelector('#test-again'); }, again = async () => { await p.click('#test-again'); await p.waitForSelector('#address:visible'); return p.inputValue('#address'); };
    p.setDefaultTimeout(15000); await p.goto(base);
    await p.fill('#address', inside(site.url)); assert.equal(await p.textContent('#plan [data-thing]'), short);
    await p.click('#more > summary'); await p.click('label:has([name=depth][value=own])'); await p.click('#nothing'); await p.check('[data-test=seo]');
    await p.click('#go'); await p.waitForURL(/#run-/); await p.waitForSelector('#run-target:not(:empty)'); const names = [await p.textContent('#run-target'), ...(await get('/api/tests')).json.map((t) => t.name)]; for (const n of names) assert.equal(n, site.url);
    await p.waitForURL(/#report-/, { timeout: 60000 }); await p.waitForSelector('#test-again'); const report = p.url();
    assert.equal(await again(), inside(site.url), 'on the same page, nothing has to be written again');
    await p.goto(report); await p.reload(); // now the page has forgotten it
    assert.equal(await again(), inside(site.url, '???')); assert.match(await p.textContent('#news'), /filled in as before, except the password/);
    await p.click('#go'); assert.deepEqual(await p.evaluate(() => { const a = document.activeElement; return [a.id, a.value.slice(a.selectionStart, a.selectionEnd)]; }), ['address', '???']);
    assert.match(await p.textContent('#news'), /name:password/); await p.keyboard.type(`mia:${WRITTEN}`); await run();
    assert.deepEqual(holds(dir, PASSWORD, WRITTEN, CODED), []);
  }); } finally { await browser.close(); await site.close(); }
});
test('the name and the password are read, also from the environment, and only this server gets them', () => {
  const read = (address, env) => { const o = prepare(address, { env }); return [o.startUrl, o.door?.[0].username, o.door?.[0].password, o.door?.map((d) => d.origin)]; };
  assert.deepEqual(read('https://mia:a%20b@test.example.com/shop'), ['https://test.example.com/shop', 'mia', 'a b', ['https://test.example.com', 'https://www.test.example.com']]);
  assert.deepEqual(read('mia:p@ss:50%off@www.example.com'), ['https://www.example.com/', 'mia', 'p@ss:50%off', ['http://www.example.com', 'http://example.com', 'https://www.example.com', 'https://example.com']], 'it was typed without https, so http may be tried too');
  assert.deepEqual(read('mia:x@localhost:3000').slice(0, 3), ['http://localhost:3000/', 'mia', 'x']);
  assert.deepEqual(read('https://$WHO:$SERVER_PASSWORD@test.example.com', { WHO: 'mia', SERVER_PASSWORD: 'a/b?c#d' }).slice(0, 3), ['https://test.example.com/', 'mia', 'a/b?c#d']);
  assert.deepEqual(read('https://test.example.com/?mail=a@b.example'), ['https://test.example.com/?mail=a@b.example', undefined, undefined, undefined], 'this is no login');
  assert.throws(() => prepare('https://mia:$SERVER_PASSWORD@test.example.com', { env: {} }), /address uses \$SERVER_PASSWORD, but this environment variable is not set/);
  assert.throws(() => prepare('https://mia:???@test.example.com'), /The address: write the password again/);
  assert.throws(() => prepare('https://mia:a/b@test.example.com'), (e) => /%2F/.test(e.message) && !/a\/b/.test(e.message));
  for (const [address, short] of [['https://mia:x@test.example.com/a', 'https://test.example.com/a'], ['mia:???@test.example.com', 'test.example.com'], ['https://test.example.com?mail=a@b.example', 'https://test.example.com?mail=a@b.example'], ['localhost:3000/@me', 'localhost:3000/@me']]) assert.equal(bare(address), short);
});
