// Finding pages and links on websites that are not tidy.
const test = require('node:test');
const assert = require('node:assert');
const { good, serve, check, find, show, has, none, problems, tmp } = require('./helpers');
const { runTest, prepare } = require('../src/web');
const { clean } = require('../src/web/crawl');
const { isRiskyAddress } = require('../src/web/safety');
const BAD = '<p>x</p><img src="/gone.png" alt="gone">';

test('a start address that redirects to another host is still tested', async () => {
  const target = await serve({ '/': good(BAD) });
  try { has(await check({ '/': { status: 302, headers: { location: `${target.url}/` }, body: '' } }), /Broken image/); } finally { await target.close(); }
});
test('a malformed link does not stop the other checks, and is reported', async () => {
  has(await check({ '/': good(`<a href="http://[bad">bad</a>${BAD}`) }), /Broken image/, /links: Link address is not valid/);
});
test('feeds, data files and downloads are not graded as pages', async () => {
  const r = await check({
    '/': good('<p><a href="/feed">Feed</a> <a href="/data">Data</a> <a href="/file">File</a></p>'),
    '/feed': { type: 'application/rss+xml', body: '<?xml version="1.0"?><rss><channel><title>x</title></channel></rss>' }, '/data': { type: 'application/json', body: '{"a":1}' },
    '/file': { type: 'application/octet-stream', headers: { 'content-disposition': 'attachment; filename=a.bin' }, body: 'abc' },
  });
  assert.equal(r.pagesTested, 1);
  none(r, /^links/);
});
test('links that only dislike HEAD requests are not reported as broken', async () => {
  none(await check({ '/': good('<p><a href="/doc.pdf">Doc</a></p>'), '/doc.pdf': (q) => (q.method === 'HEAD' ? { status: 404 } : { type: 'application/pdf', body: '%PDF' }) }), /^links/);
});
test('broken links are reported once, on the page where they are', async () => {
  const r = await check({ '/': good('<p><a href="/doc.pdf">Doc</a> <a href="/gone">Old page</a> <a href="http://localhost:1/x">Partner</a></p>') });
  assert.equal(find(r, /links: Broken link/).length, 2, show(find(r, /./)));
  has(r, /links: Broken link "Old page"/, /links: Link does not answer "Partner"/);
});
test('log-out and delete links are never opened, not even to check them', async () => {
  const r = await check({ '/': good('<p><a href="/logout">Log out</a> <a href="/item?action=delete&amp;id=3">Remove item</a> <a href="/#/logout">Bye</a> <a href="/ok">Fine</a></p>'), '*': (q) => good(`<p>${q.url}</p>`) }, { only: ['functional', 'links', 'clicking', 'monkey'] });
  assert.equal(r.hits.filter((h) => /logout|delete/.test(h)).join(), '');
  assert.ok(r.hits.some((h) => h.includes('/ok')));
});
test('addresses that change something are recognised, normal ones are not', () => {
  for (const a of ['/logout', '/user/sign-out', '/log_off?x=1', '/cart?action=add&id=1', '/post/3/delete', '/index.php?do=logout', '/wp-login.php?action=logout', '/?add-to-cart=5&remove=1', '/account/delete-account']) assert.ok(isRiskyAddress(`https://a.b${a}`), a);
  for (const a of ['/', '/blog/logout-explained-simply', '/products/remover', '/delete-your-debt', '/news?category=orders', '/removed-items', '/cancel-culture', '/buy']) assert.ok(!isRiskyAddress(`https://a.b${a}`), a);
});
test('pages of a single-page app with # addresses are tested', async () => {
  const js = `<div id="v"></div><script>const go=()=>{v.innerHTML=location.hash==='#/b'?'<p>Second</p><img src="/gone.png" alt="g">':'<a href="#/b">B page</a>'};addEventListener('hashchange',go);go()</script>`;
  const r = await check({ '/': good(js) });
  has(r, /Broken image/);
  assert.equal(r.pagesTested, 2);
});
test('the page limit is respected on an endless site, and different kinds of pages come first', async () => {
  const r = await check({ '/': good('<p><a href="/day/1">1</a> <a href="/day/2">2</a> <a href="/day/3">3</a> <a href="/about">About</a></p>'), '/about': good('<p>About us</p>'), '*': (q) => good(`<p>${q.url} <a href="/day/${Number(q.url.split('/')[2] || 0) + 9}">Next day</a></p>`) }, { maxPages: 3 });
  assert.equal(r.pagesTested, 3);
  assert.ok(r.pages.some((p) => p.url.endsWith('/about')), r.pages.map((p) => p.url).join());
});
test('pages that only the sitemap knows are found', async () => {
  let origin;
  const site = await serve({ '/': good(), '/hidden': good(BAD), '/robots.txt': () => ({ type: 'text/plain', body: `Sitemap: ${origin}/map.xml` }), '/map.xml': () => ({ type: 'application/xml', body: `<urlset><url><loc>${origin}/hidden</loc></url></urlset>` }) });
  origin = site.url;
  try { has((await runTest(origin, { only: ['functional'], outDir: `${tmp()}/a` })).report, /Broken image/); } finally { await site.close(); }
});
test('the same page under several addresses is tested once', async () => {
  const r = await check({ '/': good('<p><a href="/a">A</a> <a href="/a?utm_source=x">A</a> <a href="/b">B</a></p>'), '/a': good('<p>Same text</p>'), '/b': good('<p>Same text</p>') });
  assert.equal(r.pagesTested, 2);
  assert.equal(clean('https://a.b/x?utm_source=1&id=2#part'), 'https://a.b/x?id=2');
});
test('a site that cannot be reached gives one clear failure, quickly', async () => {
  const t = Date.now(), { report } = await runTest('http://localhost:59998/', { outDir: `${tmp()}/a` });
  assert.match(problems(report), /^critical functional: Site cannot be opened \| The server does not answer[^\n]*$/);
  assert.equal(report.grade, 'F');
  assert.ok(report.methods.filter((m) => m.ran).length === 1);
  assert.ok(Date.now() - t < 15000);
});
test('a site that refuses the test browser says so', async () => {
  const r = await check({ '*': { status: 403, body: 'Access denied' } });
  assert.match(problems(r), /^critical functional: Site refuses the test browser \| HTTP 403[^\n]*$/);
});
test('typing mistakes are explained before a test starts', () => {
  assert.equal(prepare('example.com').startUrl, 'https://example.com/');
  assert.equal(prepare('localhost:3000/x').startUrl, 'http://localhost:3000/x');
  for (const [a, o, re] of [['nope', {}, /not a web address/], ['file:///etc/passwd', {}, /not a web address/], ['', {}, /not a web address/], ['a.com', { devices: ['fridge'] }, /Unknown screen: fridge/], ['a.com', { browsers: ['ie'] }, /Unknown browser: ie/], ['a.com', { only: ['magic'] }, /Unknown test method: magic/], ['a.com', { maxPages: -1 }, /Pages must be/], ['a.com', { load: { users: 1e6 } }, /Visitors must be/], ['a.com', { flows: 'open /\ndance' }, /line 2/], ['a.com', { api: 'GET /x' }, /API line 1/], ['a.com', { login: 'fill Password with $NOT_SET' }, /NOT_SET/]]) assert.throws(() => prepare(a, o), re);
});
test('an error without any text is reported by its status, and only once', async () => {
  const r = await check({ '/': good('<a href="/gone">Gone</a><a href="/crash">Crash</a>'), '/gone': { status: 404, body: '' }, '/crash': { status: 500, body: '' } }, { only: ['functional', 'links'] });
  has(r, /links: Broken link .*\/gone/, /functional: Server error HTTP 500/);
  none(r, /does not open/, /Broken link .*\/crash/);
});
