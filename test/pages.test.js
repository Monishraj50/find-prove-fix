// Checks on a single page: a planted problem must be found, a clean page is covered by clean.test.js.
const test = require('node:test');
const assert = require('node:assert');
const { SAFE, html, good, check, find, show, has, none } = require('./helpers');
const svg = (size) => ({ type: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><!--${'x'.repeat(size)}--></svg>` });

test('sound, video and basic page code', async () => {
  const old = (body) => ({ headers: SAFE, type: 'text/html', body: `<html lang="en"><head><title>Old</title></head><body><main><h1>Old</h1>${body}</main></body></html>` });
  const r = await check({
    '/': good('<p><a href="/old">Old</a> <a href="/films">Films</a></p><video src="/intro.webm" autoplay></video><video autoplay muted loop playsinline src="/quiet.webm"></video>'),
    '/old': old('<p>From 1998</p>'), '/films': good('<video controls preload="none"><source src="/gone.webm" type="video/webm"></video><audio controls preload="none" src="/song.ogg"></audio>'),
    '/intro.webm': { type: 'video/webm', body: 'x' }, '/quiet.webm': { status: 404, body: 'x' }, '/song.ogg': { type: 'audio/ogg', body: 'x' },
  }, { only: ['functional', 'links', 'content'] });
  has(r, /content: Video or sound is set to start by itself with sound http\S+\/intro\.webm$/, /functional: Video or sound does not load \S+\/quiet\.webm \(HTTP 404\)/, /links: Video or sound does not load \S+\/gone\.webm \(HTTP 404\)/, /content: Page has no doctype/, /content: Page is not sent as UTF-8 Browsers read it as windows-1252/);
  assert.equal(find(r, /Video or sound/).length, 3, show(find(r, /Video or sound/))); none(r, /song\.ogg/);
  assert.deepEqual([...new Set(find(r, /doctype|UTF-8/).map((i) => new URL(i.page).pathname))], ['/old']);
});
test('functional: errors on the page are reported once each', async () => {
  const r = await check({ '/': good('<img src="/gone.png" alt="g"><script>console.error("shop is broken")</script><script>nope()</script><script src="/gone.js"></script><p><a href="/crash">Crash</a></p>'), '/crash': { status: 500, body: 'x' } });
  has(r, /Script error on the page nope is not defined/, /Error in the browser console shop is broken/, /functional: Server error HTTP 500/, /Script or style file does not load .*gone\.js/);
  assert.equal(find(r, /gone\.png|Failed to load resource/).length, 1, show(find(r, /gone\.png|Failed to load/)));
  none(r, /^links/);
});
test('content: unfinished and broken text is reported, code examples are not', async () => {
  const r = await check({ '/': good('<p>Lorem ipsum dolor</p><p>Price: <b>undefined</b></p><p>Hello {{ user.name }}</p><p>CafÃ© open</p><p><a href="#nowhere">Jump</a> <a href="mailto:me at home">Mail</a> <a href="/empty">Empty</a> <a href="/docs">Docs</a></p>'), '/empty': { headers: SAFE, body: '<!DOCTYPE html><html lang="en"><title>Empty</title><body></body></html>' }, '/docs': good('<p id="a">In JavaScript, a missing value is undefined.</p><pre>{{ name }} undefined</pre><p><a href="#a">Up</a> <a href="#top">Top</a> <a href="mailto:a@b.com?subject=Hi">Mail</a> <a href="tel:+49 30 1234">Call</a></p>') });
  has(r, /Placeholder text/, /Program value shown as text "undefined"/, /Template code/, /Broken characters/, /does not exist #nowhere/, /Email or phone link is not valid mailto:me at home/, /Page looks empty/);
  assert.equal(show(find(r, /^content/).filter((i) => i.page.endsWith('/docs'))), '');
});
test('speed: slow, heavy, jumping and chatty pages are reported', async () => {
  const many = Array.from({ length: 110 }, (_, i) => `<img src="/i${i}.svg" alt="">`).join('');
  const r = await check({
    '/': { ...good('<p><a href="/heavy">Heavy</a> <a href="/many">Many</a> <a href="/jump">Jump</a> <a href="/busy">Busy</a></p>'), delay: 1000 }, '/heavy': good('<img src="/big.svg" alt="big">'), '/many': good(many),
    '/jump': good('<div id="ad"></div><p style="height:500px">Text that moves down later</p><script>setTimeout(()=>{ad.style.height="450px"},150)</script>'), '/busy': good('<script>addEventListener("load",()=>{});setTimeout(()=>{const t=Date.now();while(Date.now()-t<900);},150)</script>'),
    '/big.svg': svg(3.5e6), '*': (q) => (/\.svg$/.test(q.url) ? svg(1) : undefined),
  });
  has(r, /Slow server response \(TTFB\)/, /Heavy page/, /Many network requests/, /Page jumps while loading/, /Page is frozen while loading/, /Text files are sent uncompressed/);
});
test('accessibility: contrast, missing names and wrong settings are reported in everyday words', async () => {
  const r = await check({ '/': good('<p style="color:#bbb">Faint text</p><button></button><div role="button" tabindex="0" aria-level="2">Go</div>') }, { only: ['accessibility'] });
  has(r, /accessibility: Text is hard to read on its background 1 place: p/, /accessibility: Buttons without a name/, /accessibility: Setting for screen readers does not fit the element/);
  const fix = (title) => find(r, title)[0].fix;
  assert.match(fix(/hard to read/), /^Use a darker text .* The contrast of #bbbbbb on #ffffff is 1\.9\d*\. It should be at least 4\.5\. See https:\S+color-contrast$/);
  assert.match(fix(/does not fit the element/), /ARIA attribute is not allowed: aria-level="2"\. See https:/, 'the exact setting must be named');
  // Every rule has its own words, also after an update of axe-core.
  const rules = require('axe-core').getRules(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).map((x) => x.ruleId).filter((id) => id !== 'target-size'), { WORDS } = require('../src/web/plain-words'), titles = Object.values(WORDS).map(([t]) => t);
  assert.deepEqual(rules.filter((id) => !WORDS[id]), []);
  assert.deepEqual(titles.filter((t, i) => titles.indexOf(t) !== i), [], 'two rules must not share a title');
});
test('seo: missing basics are reported, once', async () => {
  const r = await check({ '/': { headers: { ...SAFE, 'x-robots-tag': 'noindex' }, body: '<!DOCTYPE html><html><head><script type="application/ld+json">{bad}</script></head><body><h1>a</h1><h1>b</h1><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></body></html>' } });
  has(r, /no description/, /several main headings/, /Extra data for search engines cannot be read/, /Start page is hidden from search engines/);
  assert.equal(find(r, /<title>|no title/i).length, 1); // accessibility reports it, so SEO does not
  has(await check({ '/': { headers: SAFE, body: '<!DOCTYPE html><html><head></head><body><h1>a</h1><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></body></html>' } }, { only: ['seo'] }), /Page has no title/, /language is not set/, /Images without a description/);
});
test('seo: the whole site hidden, duplicate titles and dead sitemap entries', async () => {
  const same = (t) => good(`<p>${t}</p>`, { title: 'Same title', desc: 'Same words' });
  const r = await check({ '/': good('<p><a href="/a">A</a> <a href="/b">B</a> <a href="/gone">Gone</a></p>'), '/a': same('a'), '/b': same('b'), '/robots.txt': { type: 'text/plain', body: 'User-agent: *\n# everything\nDisallow: /\n' }, '/sitemap.xml': (q) => ({ type: 'application/xml', body: `<urlset><url><loc>http://${q.headers.host}/gone</loc></url></urlset>` }) });
  has(r, /robots\.txt hides the whole site/, /Several pages have the same title/, /Several pages have the same description/, /Sitemap lists pages that do not work/);
  none(await check({ '/': good(), '/robots.txt': { type: 'text/plain', body: 'User-agent: badbot\nDisallow: /\n\nUser-agent: *\nDisallow: /cart\n' } }), /robots\.txt hides/);
});
test('security: missing protections are reported, and present ones are not', async () => {
  has(await check({ '/': html('<p>x</p>') }), /No Content-Security-Policy/, /placed inside another site/, /X-Content-Type-Options/);
  assert.equal(show(find(await check({ '/': good() }), /^security/).filter((i) => i.severity !== 'info')), '');
});
test('security: untrusted certificate, insecure content and unprotected login cookie', async () => {
  const r = await check({ '/': { headers: { 'set-cookie': 'session=1' }, body: html('<img src="http://insecure.localhost:59997/a.png" alt="a"><script src="http://insecure.localhost:59997/a.js"></script>') } }, {}, { tls: true });
  has(r, /do not trust the certificate It was not issued by an authority/, /Insecure content on a secure page .*insecure\.localhost/, /Login cookie is not protected session is missing HttpOnly and Secure/);
});
test('security: old libraries, leaked keys and public source code', async () => {
  const key = ['AKIA', 'Q3EGRI', 'ABCDEF', '2345'].join('');
  const r = await check({ '/': good('<script src="/jquery.js"></script><script src="/app.js"></script>'), '/jquery.js': { type: 'text/javascript', body: '/*! jQuery v1.8.1 jquery.com | jquery.org/license */var a=1;' }, '/app.js': { type: 'text/javascript', body: `const k="${key}";\n//# sourceMappingURL=app.js.map` }, '/app.js.map': { type: 'application/json', body: '{"version":3,"sources":["src/app.ts"],"sourcesContent":["secret"]}' } });
  has(r, /Library with known security holes: jquery Version 1\.8\.1, CVE-/, /Secret in the code: AWS access key AKIAQ3…345/, /Original source code is public/);
  assert.ok(!JSON.stringify(r).includes(key), 'the key itself must not be in the report');
  none(await check({ '/': good('<script src="/jquery.js"></script>'), '/jquery.js': { type: 'text/javascript', body: '/*! jQuery v3.7.1 | (c) OpenJS Foundation */var a=1;' } }), /Library with known/);
});
test('forms: passwords in the address, plain email fields and blocked pasting', async () => {
  has(await check({ '/': good('<form action="/go"><label>Email <input name="email"></label><label>Password <input type="password" name="p" onpaste="return false"></label><button>Go</button></form>') }), /Password ends up in the page address/, /Email field accepts any text/, /blocks pasting/);
});
test('api: failing, slow and unreadable answers are reported', async () => {
  const r = await check({
    '/': good(`<script>fetch('/api/fail');fetch('/api/slow');fetch('/api/bad')</script>`),
    '/api/fail': { status: 500, type: 'application/json', body: '{}' }, '/api/slow': { delay: 1300, type: 'application/json', body: '{}' }, '/api/bad': { type: 'application/json', body: '<html>' },
  });
  has(r, /API call causes a server error/, /API answers slowly/, /API answer cannot be read/);
  assert.equal(find(r, /api\/fail/).length, 1, show(find(r, /api\/fail/)));
});
test('api: own list and OpenAPI description', async () => {
  const doc = { openapi: '3.0.0', paths: {
    '/items': { get: { responses: { 200: { content: { 'application/json': { schema: { type: 'array', items: { $ref: '#/components/schemas/Item' } } } } } } } }, '/items/{id}': { get: { parameters: [{ name: 'id', in: 'path', required: true, example: 1 }], responses: { 200: {}, 404: {} } } },
    '/secret': { get: { security: [{ key: [] }], responses: { 200: {} } } }, '/ok': { get: { responses: { 200: { content: { 'application/json': { schema: { $ref: '#/components/schemas/Item' } } } } } } },
  }, components: { securitySchemes: { key: { type: 'http', scheme: 'bearer' } }, schemas: { Item: { type: 'object', required: ['price'], properties: { price: { type: 'number' }, note: { type: 'string', nullable: true } } } } } };
  const json = (body, status = 200) => ({ status, type: 'application/json', body: JSON.stringify(body) });
  const r = await check({ '/': good(), '/openapi.json': json(doc), '/items': json([{ price: 'free' }]), '/items/1': json({}), '/items/0': json({}, 500), '/secret': json({ all: 'data' }), '/ok': json({ price: 1, note: null }) }, { api: 'GET /ok -> 200 has price\nGET /ok -> 404\nPOST /nothing {"a":1} -> 201' });
  has(r, /does not match its description GET \/items: \/0\/price must be number/, /API breaks on an unknown id/, /API gives data without a login GET \/secret/, /Your API test failed GET \/ok -> 404: the answer was HTTP 200/, /Your API test failed POST \/nothing/);
  none(r, /GET \/ok: /);
  assert.match(r.methods.find((m) => m.id === 'api').note, /1 of 3 own tests passed; 5 requests from .*openapi\.json/);
});
test('errors: technical details, wrong status and dead ends', async () => {
  has(await check({ '/': good(), '*': good('<p>Welcome</p>') }, { only: ['errors'], maxPages: 1 }), /Missing pages do not answer with 404/);
  has(await check({ '/': good(), '*': { status: 500, body: '<pre>Error: boom\n    at run (/srv/app/server.js:10:5)</pre>' } }, { only: ['errors'] }), /reveals technical details/, /Unusual address causes a server error/);
  has(await check({ '/': good(), '*': { status: 404, body: '<html><body>Cannot GET /x</body></html>' } }, { only: ['errors'] }), /plain page of the server/);
  has(await check({ '/': good(), '*': { status: 404, body: html('<p>Not here</p>') } }, { only: ['errors'] }), /gives no way back/);
});
test('links and forms that a script takes care of are left alone, the others are not', async () => {
  const form = (more) => `<form ${more}><label>Your e-mail <input type="email" name="email" required></label><label>Password <input type="password" name="pw" required></label><button>Sign in</button></form>`;
  const bad = await check({ '/': good(`<a href="#prices">Prices</a><p>Text</p>${form('')}`) }, { only: ['content', 'security'] });
  has(bad, /part of the page that does not exist .*#prices/, /Password ends up in the page address/, /Personal data ends up in the page address/);
  none(await check({ '/': good(`<a href="#prices">Prices</a><p>Text</p>${form('')}<script>addEventListener('hashchange',()=>{});document.forms[0].addEventListener('submit',(e)=>e.preventDefault())</script>`) }, { only: ['content', 'security'] }), /does not exist|page address/);
  none(await check({ '/': good(`<a href="#menu">Menu</a><p>Text</p>${form('')}<script>document.querySelector('a').onclick=()=>false;document.querySelector('main').addEventListener('submit',(e)=>e.preventDefault())</script>`) }, { only: ['content', 'security'] }), /does not exist|page address/);
  has(await check({ '/': good(`${form('method="get"')}<script>document.forms[0].addEventListener('submit',()=>{})</script>`) }, { only: ['security'] }), /Password ends up in the page address/);
});
