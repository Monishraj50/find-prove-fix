// Privacy, installable app, comparison with the last run, and exports.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const { good, serve, check, find, show, has, none, tmp } = require('./helpers');
const { runTest } = require('../src/web');
const { approveLook } = require('../src/finish');

test('privacy: trackers and cookies before consent, and no policy', async () => {
  // Nothing leaves the computer: the tracker address is only named, the test browser has no route to it.
  const js = 'document.cookie="_ga=1";new Image().src="https://www.google-analytics.com/collect?v=1"';
  const r = await check({ '/': { body: good(`<form action="/x" method="post"><label>Email <input type="email" name="e"></label><button>Go</button></form><script>${js}</script>`).body } }, { only: ['privacy'] });
  has(r, /Tracking starts before the visitor agrees Services: Google Analytics\. Cookies: _ga\. The site does not ask/, /No link to a privacy policy/);
  none(await check({ '/': { body: good(`<p><a href="/privacy">Privacy</a></p><div id="c" class="cookie-box">Cookies? <button onclick='${js}'>Accept</button></div>`).body }, '/privacy': good('<p>We store nothing</p>') }, { only: ['privacy'] }), /^privacy/);
});
test('privacy: tracking after "no", banners without a "no", in other languages and inside a component', async () => {
  const GA = 'document.cookie="_ga=1;path=/";new Image().src="https://www.google-analytics.com/collect?v=1"', PING = 'new Image().src="https://www.google-analytics.com/collect?v=1"';
  const banner = (buttons) => `<div id="cookies" role="dialog" aria-label="Cookies" style="position:fixed;inset:auto 0 0;height:200px;background:#fff">We use cookies. ${buttons}</div>`, policy = '<p><a href="/p">Privacy</a></p>';
  const press = (label, answer, then = '') => `<button onclick="localStorage.a='${answer}';cookies.remove();${then}">${label}</button>`;
  const site = (buttons, script, wrap = (x) => x) => ({ '/': { body: good(`${policy}${wrap(banner(buttons))}<script>if(localStorage.a)cookies.remove();${script}</script>`).body }, '/p': good('<p>We store nothing</p>') });
  const run = (...a) => check(site(...a), { only: ['privacy'] }), both = press('Accept all', 'yes', 'ga()') + press('Reject all', 'no'), ga = (when) => `function ga(){${GA}}if(${when})ga()`;
  const [bad, ping, obeys, german, only, honest] = await Promise.all([
    run(both, ga('true')), run(both, `function ga(){${GA}}${PING}`), run(both, ga('localStorage.a=="yes"')),
    run(press('Alle akzeptieren', 'yes', 'ga()') + press('Alle ablehnen', 'no'), ga('localStorage.a')), run(press('Accept', 'yes', 'ga()'), ga('localStorage.a=="yes"')), run(press('OK', 'yes'), ''),
  ]);
  has(bad, /Tracking starts before/, /Tracking goes on after the visitor said no After "Reject all"\. Services: Google Analytics\. Cookies: _ga/); assert.equal(find(bad, /said no/)[0].severity, 'major');
  assert.equal(find(ping, /said no/)[0].severity, 'minor');
  has(german, /After "Alle ablehnen"/); none(german, /Tracking starts before/);
  has(only, /no button to say no The first choice is "Accept"\. After it: Services: Google Analytics/); none(only, /said no/);
  none(obeys, /^privacy/); none(honest, /^privacy/);
  // A "no" to something else is not a "no" to cookies.
  const news = (x) => `<div role="dialog" aria-label="News" id="news" style="position:fixed;inset:0 0 auto;height:200px;background:#fff">Our newsletter <button onclick="news.remove()">No thanks</button></div>${x}`;
  const [letter, obeysToo] = await Promise.all([run(press('Accept all', 'yes', 'ga()'), ga('localStorage.a=="yes"'), news), run(both, ga('localStorage.a=="yes"'), news)]);
  has(letter, /no button to say no The first choice is "Accept all"/); none(letter, /said no/); none(obeysToo, /^privacy/);
  const inside = { '/': { body: good(`${policy}<div id="cookie-host"></div><script>const r=document.getElementById('cookie-host').attachShadow({mode:'open'});if(!localStorage.a)r.innerHTML='<div style="position:fixed;inset:auto 0 0;height:200px;background:#fff">Cookies <button>Reject all</button></div>';r.querySelector('button')?.addEventListener('click',()=>{localStorage.a=1;r.innerHTML=''});${GA}</script>`).body }, '/p': good() };
  has(await check(inside, { only: ['privacy'] }), /After "Reject all"/);
});
test('privacy: questions for a permission before the visitor did anything', async () => {
  const r = await check({ '/': good('<p><a href="/ok">Shops</a></p><script>navigator.geolocation.getCurrentPosition(()=>{},()=>{});Notification.requestPermission()</script>'), '/ok': good('<button onclick="navigator.geolocation.getCurrentPosition(()=>{},()=>{})">Near me</button>') }, { only: ['privacy', 'clicking'] });
  has(r, /asks for a permission as soon as it opens It wants: location, notifications/);
  assert.deepEqual(find(r, /asks for a permission/).map((i) => new URL(i.page).pathname), ['/']);
});
test('certificate: issuers whose keys browsers will refuse from March 2027', async () => {
  const { chainOf, oldIssuer } = require('../src/web/site'), { execFileSync } = require('child_process'), https = require('https'), dir = tmp(), f = (n) => `${dir}/${n}`;
  const ssl = (...a) => execFileSync('openssl', a, { stdio: 'ignore' });
  fs.writeFileSync(f('ca.ext'), 'basicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign\n'); fs.writeFileSync(f('own.ext'), 'subjectAltName=DNS:localhost\n');
  ssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '900', '-subj', '/CN=Test root', '-addext', 'keyUsage=critical,keyCertSign', '-keyout', f('root.key'), '-out', f('root.pem'));
  const chain = async (curve, days) => {
    const n = `${curve}-${days}`;
    ssl('req', '-newkey', 'ec', '-pkeyopt', `ec_paramgen_curve:${curve}`, '-nodes', '-subj', `/CN=Issuer ${curve}`, '-keyout', f(`${n}.ca.key`), '-out', f(`${n}.ca.csr`));
    ssl('x509', '-req', '-in', f(`${n}.ca.csr`), '-CA', f('root.pem'), '-CAkey', f('root.key'), '-CAcreateserial', '-days', '800', '-extfile', f('ca.ext'), '-out', f(`${n}.ca.pem`));
    ssl('req', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-subj', '/CN=localhost', '-keyout', f(`${n}.key`), '-out', f(`${n}.csr`)); // the site's own key may be P-256
    ssl('x509', '-req', '-in', f(`${n}.csr`), '-CA', f(`${n}.ca.pem`), '-CAkey', f(`${n}.ca.key`), '-CAcreateserial', '-days', String(days), '-extfile', f('own.ext'), '-out', f(`${n}.pem`));
    const server = https.createServer({ key: fs.readFileSync(f(`${n}.key`)), cert: fs.readFileSync(f(`${n}.pem`), 'utf8') + fs.readFileSync(f(`${n}.ca.pem`), 'utf8') }, (_, res) => res.end());
    await new Promise((go) => server.listen(0, '127.0.0.1', go));
    const url = `https://localhost:${server.address().port}`, list = await chainOf(url, [fs.readFileSync(f('root.pem'), 'utf8')]), unknown = await chainOf(url);
    server.close(); server.closeAllConnections();
    assert.deepEqual([list.length, unknown.length], [3, 0], 'a private chain that browsers do not know is left alone');
    return oldIssuer(list);
  };
  const long = await chain('P-256', Math.ceil((Date.UTC(2027, 2, 15) - Date.now()) / 864e5) + 90);
  assert.match(`${long.severity} ${long.title} ${long.detail}`, /^major .*15 March 2027 .*"Issuer P-256"/);
  assert.equal(await chain('P-384', 90), null);
  assert.equal((await chain('P-256', 1)).severity, Date.now() + 864e5 > Date.UTC(2027, 2, 15) ? 'major' : 'info');
  assert.deepEqual(await chainOf('https://localhost:9'), []);
  fs.rmSync(dir, { recursive: true });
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
    assert.match(c.added.map((x) => x.title).join(), /Buttons without a name/);
    assert.equal(c.visual.length, 1);
    assert.ok(fs.existsSync(`${keep}/2/${c.visual[0].diff}`));
    const [w, h] = c.visual[0].size, page = fs.readFileSync(`${keep}/2/index.html`, 'utf8');
    assert.ok(w > 1000 && h > 500 && page.includes(`loading="lazy" width="${w}" height="${h}"`), 'the space for the pictures is kept free');
    assert.match(page, /Compared with the test of \d+ \w+ 20\d\d at \d\d:\d\d</);
    approveLook(`${keep}/2`);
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
