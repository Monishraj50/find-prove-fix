// The report: complete, safe to open, and correct when two runs are compared.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { PNG } = require('pngjs');
const { tmp } = require('./helpers');
const { GROUPS, METHODS } = require('../src/methods');
const { summarize } = require('../src/scoring');
const { compareWithPrevious } = require('../src/compare');
const { renderHtml, renderPdf, renderOne } = require('../src/report');
const { save } = require('../src/save');
const { render, cover } = require('../public/view');
const { repeats } = require('../src/web/browser');
const { runAppTest } = require('../src/apps');
const { runCodeTest } = require('../src/code');
const { launch } = require('../src/web/browser');

const EVIL = '<img src=x onerror=alert(1)>"\'&';
/** Two places of one problem with a picture each, the second one on a page that is wider than the screen, and a third one that has only code. */
const PROOFS = [
  { picture: 'proof/1.png', size: [1440, 900], marks: [[1200, 700, 60, 30]], code: [{ name: `app.js ${EVIL}`, lines: [[11, 'const a = 1;'], [12, `  b(a); ${EVIL}`, 1]] }], log: [['Element', EVIL], ['Place in the page', '#buy']], steps: ['Open https://shop.example/', `Click "Buy" ${EVIL}`], see: `Nothing happens ${EVIL}` },
  { picture: 'proof/2.png', size: [700, 640], marks: [[500, 40, 180, 60]], edge: 360, steps: ['Open https://shop.example/about on a small phone'] },
  { code: [{ name: 'Answer', lines: [['', 'HTTP 500', 1], ['', ''], ['', EVIL]] }], steps: ['Open https://shop.example/help'], see: 'The answer is 500' },
];
/** A report with everything in it that a website test can give. */
function full(extra = {}) {
  const url = 'https://shop.example/', issues = METHODS.web.flatMap((m, i) => ({ method: m.id, severity: ['critical', 'major', 'minor', 'info'][i % 4], title: `Problem ${i} ${EVIL}`, detail: `Detail ${EVIL}`, fix: `Fix ${EVIL}`, site: i % 5 === 0, ...(i < 3 && { proof: i }) }));
  const pages = [{ url, title: `Home ${EVIL}`, status: 200, issues, screenshots: { desktop: 'screenshots/a.png', mobile: 'screenshots/b.png' }, metrics: { lcp: 1200, bytes: 250000, requests: 12 }, actions: [{ label: EVIL, result: 'works' }] }, { url: `${url}about?x=${EVIL}`, title: '', status: 404, screenshots: {}, metrics: {}, issues: ['twice', 'rare', 'once', 'fine'].map((mark) => ({ method: 'links', severity: 'major', title: `${mark} ${EVIL}`, detail: EVIL, fix: EVIL, device: 'Desktop', [mark]: mark === 'fine' ? 'f1' : true })) }];
  const methods = METHODS.web.map((m) => ({ ...m, ran: m.id !== 'pwa', note: m.id === 'pwa' ? 'Not chosen' : EVIL }));
  const step = { step: `click ${EVIL}`, ms: 40, ok: true }, goal = (state, more) => ({ goal: EVIL, state, ms: 900, actions: 3, notes: [], ...more });
  return {
    kind: 'web', target: `https://shop.example/${EVIL}`, runId: 'r1', startedAt: '2026-12-23T10:00:00.000Z', durationMs: 61000, finalUrl: url, devices: ['Desktop'], browsers: ['Chrome', 'Firefox'], pagesTested: 2, linksChecked: 1, seed: 7, groups: GROUPS, opened: true, methods, pages, proofs: PROOFS,
    flows: [{ name: EVIL, passed: false, steps: [step, { ...step, ok: false }], failedAt: 'click', error: EVIL, screenshot: 'screenshots/c.png', video: 'screenshots/c.webm' }], login: { passed: true, steps: [step] },
    load: { users: 10, seconds: 5, requests: 1000, perSecond: 200, p50: 20, p95: 40, errors: 0 }, stress: { limit: 40, broke: true, peak: 80, recovered: true, steps: [5, 10, 20, 40].map((users) => ({ users, p50: users, p95: users * 9, perSecond: 100, failed: 0 })) },
    personas: { auto: false, goals: [EVIL, 'Pay'], people: [{ id: 'blind', name: 'Blind person', habits: ['keyboard only'], results: [goal('stuck', { at: EVIL, why: EVIL, reason: EVIL, screenshot: 'screenshots/c.png', video: 'screenshots/c.webm' }), goal('reached', { keys: 12, again: true, notes: [EVIL] })] }, { id: 'own', name: EVIL, habits: [EVIL], results: [goal('skipped', { why: EVIL }), null] }] },
    again: { checked: 9, once: 1, ms: 900 }, accepted: [{ id: 'f1', method: 'links', title: `fine ${EVIL}`, severity: 'major', places: ['/about'], why: EVIL, since: '2026-12-20T10:00:00.000Z' }],
    manual: [{ name: 'Colors', how: EVIL }], history: [{ startedAt: '2026-12-20T10:00:00.000Z', score: 40, grade: 'D' }, { startedAt: '2026-12-21T10:00:00.000Z', score: 50, grade: 'D' }],
    comparison: { previousRun: '2026-12-21T10:00:00.000Z', previousScore: 50, added: [{ severity: 'major', title: EVIL, page: url }], fixed: [], visual: [{ url, screen: 'desktop', percent: 3.2, diff: 'screenshots/d.png', now: 'screenshots/a.png' }, { url, screen: 'mobile', percent: 2, diff: 'screenshots/d.png', now: 'screenshots/b.png', before: 'screenshots/e.png', since: '2026-12-01T10:00:00.000Z', fine: true }] }, ...summarize(pages, methods), ...extra,
  };
}
const body = (html) => html.slice(html.indexOf('<body>'), html.indexOf('<script>'));
const sound = (html, name) => {
  assert.doesNotMatch(body(html).replace(/&#\d+;/g, '').replace(/No placeholder text, undefined/g, ''), /undefined|\bNaN\b|\[object |\bnull\b/, name);
  assert.doesNotMatch(body(html), /<img src=x/, `${name}: text from the target became part of the page`);
  assert.doesNotMatch(body(html), /(?:src|href|poster)="(?:https?:)?\/\//, `${name}: loads something from outside`);
};

test('the report shows every part, and text from a website cannot do anything in it', () => {
  const html = renderHtml(full());
  sound(html, 'web');
  for (const id of ['fix', 'journeys', 'personas', 'load', 'changes', 'pages', 'byhand', 'tests']) assert.match(html, new RegExp(`<section class="band" id="${id}"`));
  // The dashboard shows the report inside its own page, so no name may be used twice.
  const names = [...(fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8') + body(html)).matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(names.filter((n, k) => names.indexOf(n) !== k), []);
  const text = (s) => s.replace(/"/g, '&#34;').replace(/'/g, '&#39;'), rows = body(html).slice(body(html).indexOf('id="tests"'));
  for (const m of METHODS.web) assert.equal(rows.includes(text(m.about)), m.id !== 'pwa', m.name); // only this one was not chosen
  const less = full(), why = { pwa: 'Not chosen', load: 'Needs your confirmation', links: 'Not chosen', stress: 'Needs your confirmation', scan: 'Needs your confirmation' }; for (const m of less.methods) if (why[m.id]) Object.assign(m, { ran: false, note: why[m.id] });
  Object.assign(less.methods.find((m) => m.id === 'api'), { ran: false, blocked: true, note: 'The server did not answer' });
  const end = renderHtml(less).split('</i>Not tested</h3>')[1].split('</section>')[0].replace(/<[^>]+>/g, '|').replace(/\|+/g, '|');
  assert.equal(end, '|Needs your confirmation|Load, Stress and spikes and Security scan|Not chosen|Links and Installable web app|', 'each reason is named once, "Not chosen" last, and what could not run is not among them');
  assert.match(renderHtml(less), /<b>API<\/b>.{0,200}<span>Could not run<\/span><p class="small soft wrap">The server did not answer/);
  for (const id of [...body(html).matchAll(/href="#([\w-]+)"/g)].map((m) => m[1])) assert.ok(html.includes(`id="${id}"`), `link to #${id} leads nowhere`);
  const links = [...body(html).matchAll(/id="([\w-]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(links).size, links.length, 'an id is used twice');
});
test('a problem in several places is one problem, also among the changes since the last test', () => {
  const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '), part = (html, from, to) => text(html.slice(html.indexOf(from), html.indexOf(to, html.indexOf(from))));
  const a = 'https://shop.example/', change = (title, page, severity = 'major') => ({ method: 'links', severity, title, page }), changes = (r) => part(render(r), '<section class="band" id="changes"', '</section>');
  const r = full(), web = { ...r, comparison: { ...r.comparison, visual: [], added: [change('Broken link', a), change('Broken link', `${a}about`), change('Broken link', a), change('No title', `${a}about`, 'critical')], fixed: [change('Slow', a), change('Slow', `${a}about`)] } };
  assert.match(changes(web), /New: 2 .*No title \/about .*Broken link 2 pages .*Fixed: 1 .*Slow 2 pages/, 'the worst first'); assert.match(render(web), /2 new, 1 fixed/);
  // Others of its kind may still be there. Then the comparison says which ones are gone.
  const gone = (list) => changes({ ...web, comparison: { ...web.comparison, added: [], fixed: list.map(([page, detail]) => ({ ...change('Broken link', page), detail })) } });
  assert.match(gone([[a, 'one'], [a, 'two'], [`${a}about`, 'two']]), /Fixed: 1 .*Broken link 2 pages one two Points in/); assert.match(gone(['one', 'two', 'three', 'four', 'five'].map((x) => [a, x])), /Broken link .*one two three and 2 more Points in/); assert.match(gone([[a], [`${a}about`]]), /Broken link 2 pages Points in/);
  // An app: the first "page" is its file, and the others are its screens.
  const page = (url, title, issues) => ({ url, title, issues, screenshots: {}, metrics: {}, actions: [] }), issue = { method: 'clicking', severity: 'major', title: 'No name', detail: 'x', fix: 'y' }, pages = [page('shop.apk', 'Shop', [issue]), page('Main', 'Start', [issue]), page('Menu', 'Menu', [])], methods = METHODS.android.map((m) => ({ ...m, ran: true, note: '' }));
  const app = (added) => ({ ...r, kind: 'android', app: { Format: 'Android app', Size: '1 MB' }, pages, methods, ...summarize(pages, methods), comparison: { ...r.comparison, visual: [], added: added.map((p) => ({ ...change('No name', p), method: 'clicking' })), fixed: [] } });
  assert.match(changes(app(['shop.apk', 'Main'])), /New: 1 .*No name Start .*Nothing fixed/); assert.match(changes(app(['shop.apk'])), /New: 1 .*No name (?!Start|Shop)/); assert.match(changes(app(['Main', 'Menu'])), /New: 1 .*No name 2 screens/);
  assert.match(part(render(app([])), '<details class="problem"', '</summary>'), /No name Start/, 'the file is not counted as a screen');
  const both = [page('shop.apk', 'Shop', [{ ...issue, site: true, detail: '1 found: menu in main' }]), page('Main', 'Start', [{ ...issue, site: true, detail: 'menu', device: 'Pixel 9, Android 16' }])];
  assert.match(part(render({ ...app([]), pages: both, ...summarize(both, methods) }), '<ul class="places">', '</ul>'), /^ ?1 found: menu in main Start Pixel 9, Android 16 menu $/, 'a place on a screen has the name of the screen');
});
test('the address of an explanation is a link, and nothing else in the text can become one', () => {
  const how = (fix) => { const page = { url: 'http://a.example/', title: 'Page', issues: [{ method: 'links', severity: 'major', title: 'One', detail: '', fix }], screenshots: {}, metrics: {} }; return renderHtml({ ...full(), pages: [page], ...summarize([page], METHODS.web.map((m) => ({ ...m, ran: true }))) }).match(/How to fix it<\/b><p class="wrap">(.*?)<\/p>/)[1]; };
  assert.equal(how('Add a label. See https://help.example/label'), 'Add a label. <a href="https://help.example/label" target="_blank" rel="noopener noreferrer">More about this</a>');
  assert.equal(how('See https://a.example/"onclick="x()'), '<a href="https://a.example/&#34;onclick=&#34;x()" target="_blank" rel="noopener noreferrer">More about this</a>');
  for (const text of ['See javascript:alert(1)', 'See https://a.example/ and more', 'Look at https://a.example/']) assert.equal(how(text), text);
});
test('a long list starts with what matters, and a short one is open', () => {
  const problem = (severity, i) => ({ method: 'links', severity, title: `Problem ${severity} ${i}`, detail: 'x', fix: 'y' }), many = (n, severity) => Array.from({ length: n }, (_, i) => problem(severity, i));
  const open = (...issues) => { const page = { url: 'http://a.example/', title: 'Page', issues: issues.flat(), screenshots: {}, metrics: {} }; return [...renderHtml({ ...full(), pages: [page], ...summarize([page], METHODS.web.map((m) => ({ ...m, ran: true }))) }).matchAll(/<details class="level" data-level="(\w+)"( open)?>/g)].map(([, level, is]) => level + (is || '')).join(', '); };
  assert.equal(open(many(3, 'critical'), many(9, 'major'), many(6, 'minor'), many(2, 'info')), 'critical open, major open, minor, info');
  assert.equal(open(many(12, 'minor'), many(6, 'info')), 'minor open, info');
  assert.equal(open(many(2, 'major'), many(4, 'minor'), many(3, 'info')), 'major open, minor open, info open');
});
test('what was seen only once and what is fine are shown apart, and only the dashboard has buttons for them', () => {
  const r = full(), saved = body(renderHtml(r)), live = render(r, { base: '/reports/r1/', live: true });
  sound(`<body>${live}<script>`, 'dashboard');
  const list = saved.slice(saved.indexOf('id="problems"'), saved.indexOf('id="once"'));
  for (const [title, inList] of [['twice', true], ['rare', true], ['once', false], ['fine', false]]) assert.equal(list.includes(`>${title} &#60;`), inList, title);
  assert.match(saved, /Seen only once: 1/); assert.match(saved, /Marked as fine: 1/); assert.match(saved, /9 problems were looked at a second time\. 1 came up only once/);
  assert.doesNotMatch(saved, /data-(?:fine|unfine|look)/);
  for (const button of [/data-fine/, /data-unfine="f1"/, /data-look="0"(?! data-undo)/, /data-look="1" data-undo/]) assert.match(live, button);
  assert.doesNotMatch(render({ ...r, opened: false }, { live: true }), /data-fine/);
  assert.equal(cover(r), 'screenshots/a.png');
  // Reports of older versions have none of this.
  const old = full();
  for (const part of ['again', 'accepted', 'personas', 'next', 'unsure', 'fine', 'proofs']) delete old[part];
  old.comparison.visual.pop();
  sound(renderHtml(old), 'an old report');
});
test('a report without any problem and one of a dead site read well too', () => {
  const clean = full({ flows: undefined, login: undefined, load: undefined, stress: undefined, comparison: null, history: [] });
  clean.pages.forEach((p) => { p.issues = []; });
  Object.assign(clean, summarize(clean.pages, clean.methods));
  const html = renderHtml(clean);
  sound(html, 'clean');
  assert.match(html, /No problems found/); assert.match(html, /Nothing to fix/);
  assert.match(renderHtml({ ...full(), opened: false, score: 0, grade: 'F' }), /The site could not be opened/);
});
test('reports of apps and of source code are complete too', async () => {
  const dir = tmp(), apps = path.join(__dirname, 'apps');
  try {
    for (const file of ['bad.apk', 'good.aab']) {
      const { report, outDir } = await runAppTest(path.join(apps, file), { outDir: path.join(dir, file) }), html = fs.readFileSync(path.join(outDir, 'index.html'), 'utf8');
      sound(html, file); assert.match(html, /About the app/); assert.ok(html.includes(report.app.Identifier));
    }
    const { outDir } = await runCodeTest(path.join(__dirname, '..', 'demo-site'), { outDir: path.join(dir, 'code'), skip: ['dependencies'] });
    sound(fs.readFileSync(path.join(outDir, 'index.html'), 'utf8'), 'code');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('what concerns the whole app stands at the app itself, and only its screens are counted', () => {
  const bug = (title, more) => ({ method: 'clicking', severity: 'critical', title, detail: 'While tapping', ...more }), shot = { phone: 'screenshots/a.png' }, methods = METHODS.android.map((m) => ({ ...m, ran: true, note: '' }));
  const show = (...pages) => { const r = full({ kind: 'android', app: { Format: 'APK', Size: '21 KB' }, methods, pages, ...summarize(pages, methods) }), html = body(renderHtml(r)); return html.slice(html.indexOf('id="pages"'), html.indexOf('id="byhand"')); };
  const app = { url: 'App file', title: 'Shop 1.2', screenshots: shot, metrics: {}, issues: [bug('Password in the log', { site: true })] }, main = { url: 'Main', title: 'Start', screenshots: shot, metrics: {}, issues: [] };
  const both = show(app, main), alone = show(app);
  assert.match(both, /<h2>1 screen<\/h2>/); assert.match(both, /The whole app<\/p><ul class="counts small">.*?1<\/b> critical[\s\S]*Password in the log[\s\S]*Start<\/h3>[\s\S]*No problems/); assert.doesNotMatch(both, /App file/);
  assert.match(alone, /<h2>Pictures of the app<\/h2>/);
});

/** Every area of the page with a dark background, larger than a button. The page is light, whatever the computer is set to. */
const darkest = (p) => p.evaluate(() => [...document.querySelectorAll('body, body *')].filter((e) => { const b = e.getBoundingClientRect(), c = getComputedStyle(e).backgroundColor.match(/[\d.]+/g)?.map(Number) || []; return b.width * b.height > 20000 && c[3] !== 0 && c.length > 2 && !/^color/.test(getComputedStyle(e).backgroundColor) && (c[0] * 299 + c[1] * 587 + c[2] * 114) / 1000 < 170; }).map((e) => e.className || e.tagName));
const picture = (width, height, draw) => { const p = new PNG({ width, height }); for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) p.data.set([...draw(x, y), 255], (y * width + x) * 4); return PNG.sync.write(p); };
const stripes = (x, y) => (x < 20 && y < 30 ? [200, 0, 0] : y % 9 ? [255, 255, 255] : [0, 90, 200]);

test('a full report fits every width, stays light when the computer is set to dark, and passes the accessibility check that it reports on', { timeout: 360000 }, async () => {
  const dir = tmp(), axe = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8'), r = full(), goals = Array.from({ length: 8 }, (_, i) => `Goal ${i + 1}`), browser = await launch();
  fs.mkdirSync(path.join(dir, 'screenshots')); for (const [n, w, h] of [['a', 640, 400], ['b', 195, 422], ['c', 640, 400], ['d', 640, 400], ['e', 195, 422]]) fs.writeFileSync(path.join(dir, 'screenshots', `${n}.png`), picture(w, h, stripes));
  r.personas.goals = goals; r.personas.people.forEach((x) => { x.results = goals.map(() => x.results[0]); }); fs.writeFileSync(path.join(dir, 'index.html'), renderHtml(r));
  try {
    for (const [width, colorScheme] of [[390, 'dark'], [700, 'light'], [1000, 'dark'], [1360, 'light']]) {
      const p = await browser.newPage({ viewport: { width, height: 860 }, colorScheme, reducedMotion: 'reduce' }); await p.goto(`file://${path.join(dir, 'index.html')}`); await p.evaluate(axe);
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `scrolls sideways at ${width}`);
      const found = await p.evaluate(async () => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] })).violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.html.slice(0, 160)).join(' | ')}`));
      assert.deepEqual(found, [], `at ${width}, ${colorScheme}`);
      assert.deepEqual(await darkest(p), [], `dark areas at ${width}, ${colorScheme}`);
      const wide = await p.evaluate(() => [...document.querySelectorAll('.scroll')].filter((b) => b.scrollWidth > b.clientWidth).map((b) => b.tabIndex)); assert.deepEqual(wide, width === 1360 ? [0] : [], `a table that is too wide at ${width}`);
      await p.close();
    }
    // On paper: the blue end gives way to page numbers, and everything else stays
    const p = await browser.newPage(); await p.goto(`file://${path.join(dir, 'index.html')}`); await p.emulateMedia({ media: 'print' });
    assert.deepEqual([await p.locator('footer.end').isVisible(), await p.locator('#load .chart text.end').isVisible(), await p.locator('.parts').isVisible()], [false, true, false]);
    assert.match(fs.readFileSync(await renderPdf(dir), 'latin1'), /^%PDF/);
  } finally { await browser.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
test('the report stays light on a dark computer, and also when the page around it asks for dark', async () => {
  const browser = await launch();
  try {
    const page = await browser.newPage({ colorScheme: 'dark' });
    await page.setContent(renderHtml(full()));
    const seen = await page.evaluate(() => { document.documentElement.style.colorScheme = 'dark'; const field = document.body.appendChild(document.createElement('input')), look = (e, name) => getComputedStyle(e)[name]; return [look(document.documentElement, 'colorScheme'), look(field, 'colorScheme'), look(document.body, 'backgroundColor')]; });
    assert.ok(seen.slice(0, 2).every((x) => /light/.test(x) && !/dark/.test(x)) && seen[2] === 'rgb(255, 255, 255)', JSON.stringify(seen));
  } finally { await browser.close(); }
});
test('no ring and no word is cut off by the side of a proof picture, whatever its form is', { timeout: 180000 }, async () => {
  const sizes = { phone: [360, 720], 'phone turned sideways': [720, 360], computer: [1440, 900], 'flat piece of a page': [1300, 220], 'long page': [360, 3000] };
  const spots = ([W, H]) => [[[16, H / 3, W - 80, 48]], [[2, 2, 40, 40], [W - 42, H - 42, 40, 40]], [[W - 30, H - 30, 24, 24]], [[0, H / 2, W, 40]], [[0, 0, 90, 30]]], wide = [[[700, 640], [[0, 40, 700, 60]], [360, 690, -10, -340]]].flatMap(([size, marks, edges]) => edges.map((edge) => ({ size, marks, edge })));
  const proofs = [...Object.values(sizes).flatMap((size) => spots(size).map((marks) => ({ size, marks }))), ...wide].map((p) => ({ picture: 'proof/1.png', ...p })), methods = METHODS.web.map((m) => ({ ...m, ran: true, note: '' }));
  const pages = [{ url: '/', depth: 0, title: 'Start', screenshots: {}, issues: proofs.map((p, n) => ({ method: 'clicking', severity: 'major', title: `Form ${n}`, detail: '', fix: '', proof: n })) }], browser = await launch();
  try {
    const page = await browser.newPage();
    await page.setContent(renderHtml({ kind: 'web', target: '/', startedAt: '2026-12-25T10:00:00.000Z', durationMs: 1, devices: [], browsers: [], groups: GROUPS, opened: true, pages, methods, proofs, ...summarize(pages, methods) }));
    for (const width of [390, 1200]) {
      await page.setViewportSize({ width, height: 800 });
      const seen = await page.evaluate(() => { document.querySelectorAll('details').forEach((d) => { d.open = true; }); return [...document.querySelectorAll('.problem')].map((p) => { const c = p.querySelector('.cut'), box = c.getBoundingClientRect(), out = (e, more) => { const r = e.getBoundingClientRect(); return Math.max(box.left - r.left, box.top - r.top, r.right - box.right, r.bottom - box.bottom) + more; }, px = (e, name) => parseFloat(getComputedStyle(e)[name]); return { title: p.querySelector('h4').innerText, wide: box.width, rings: [...c.querySelectorAll('i')].map((i) => out(i, px(i, 'outlineOffset') + px(i, 'outlineWidth'))), words: [...c.querySelectorAll('b')].map((b) => out(b, 0)) }; }); });
      assert.equal(seen.length, proofs.length);
      for (const s of seen) { const p = proofs[s.title.slice(5)]; assert.ok(s.wide > 200 && s.rings.length === p.marks.length && s.words.length === (p.edge ? 1 : 0) && [...s.rings, ...s.words].every((x) => x < 0.6), `${width} wide, ${JSON.stringify(p)}: ${JSON.stringify(s)}`); }
    }
  } finally { await browser.close(); }
});

test('the proof of a problem: the ring lies on the place, each place has its own way, and a developer gets everything as text', { timeout: 360000 }, async () => {
  const dir = tmp(), browser = await launch(), at = ([x, y, w, h], W, scale) => (a, b) => (a >= x * scale && a < (x + w) * scale && b >= y * scale && b < (y + h) * scale ? [220, 0, 0] : [230, 240, 255]);
  const spot = (n, more) => ({ method: 'clicking', severity: 'major', title: 'Button does nothing', detail: `Place ${n}`, fix: 'Mend it. See https://help.example/x', ...more }), page = (name, ...issues) => ({ url: `https://shop.example/${name}`, title: '', issues, screenshots: {}, metrics: {} });
  const plain = { method: 'seo', severity: 'major', title: 'On every page', detail: 'Nothing to look at', fix: 'Mend it' }, pages = [page('', plain, spot(3, { proof: 2 }), spot(1, { proof: 0 })), page('about', plain, spot(2, { proof: 1, device: 'Small Android' })), page('more', plain, spot(4)), page('help', plain)], methods = METHODS.web.map((m) => ({ ...m, ran: true, note: '' })), r = full({ pages, methods, ...summarize(pages, methods) });
  fs.mkdirSync(path.join(dir, 'proof')); PROOFS.slice(0, 2).forEach((p, i) => fs.writeFileSync(path.join(dir, 'proof', `${i + 1}.png`), picture(p.size[0], p.size[1], at(p.marks[0], p.size[0], 1)))); save(r, dir);
  try {
    const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'], reducedMotion: 'reduce' }), p = await ctx.newPage(); p.setDefaultTimeout(5000);
    await p.goto(`file://${path.join(dir, 'index.html')}`);
    assert.deepEqual([await p.locator('.problem h4').allInnerTexts(), await p.locator('.problem[open] h4').allInnerTexts()], [['On every page', 'Button does nothing'], ['Button does nothing']], 'one with a picture is open at the start');
    const row = p.locator('.problem[open]'), seen = async (sel) => (await row.locator(`${sel}:visible`).allInnerTexts()).filter((t) => t.trim()).map((t) => t.replace(/\s+/g, ' ').trim());
    /** The colours in the middle of the ring and just outside of it, as they are seen. */
    const ring = async (box) => { const b = await box.locator('i:visible').first().boundingBox(), shot = PNG.sync.read(await p.screenshot()), red = (x, y) => { const k = (Math.round(y) * shot.width + Math.round(x)) * 4; return shot.data[k] > 200 && shot.data[k + 1] < 40; }; return [red(b.x + b.width / 2, b.y + b.height / 2), red(b.x + 3, b.y + 3), red(b.x + b.width - 3, b.y + b.height - 3), red(b.x - 9, b.y + 5), red(b.x + b.width + 9, b.y + b.height - 5)]; };
    const right = [true, true, true, false, false];
    await row.locator('.seen').scrollIntoViewIfNeeded(); assert.deepEqual(await ring(row.locator('figure:visible')), right);
    assert.deepEqual(await seen('.spots button'), ['Start page, Computer', '/about, Small Android'], 'only places with a picture are buttons'); assert.deepEqual(await seen('figcaption'), ['Place 1']);
    assert.equal((await seen('.way'))[0], 'How to see it Open https://shop.example/ Click "Buy" <img src=x onerror=alert(1)>"\'& Nothing happens <img src=x onerror=alert(1)>"\'&');
    await row.locator('.spots button').nth(1).click();
    assert.deepEqual([await seen('.way li'), await seen('figcaption'), await row.locator('.tech:visible').count(), await seen('figure em')], [['Open https://shop.example/about on a small phone'], ['Place 2'], 0, ['Edge of the screen']]);
    const [edge, img] = [await row.locator('figure:visible em').boundingBox(), await row.locator('figure:visible img').boundingBox()]; assert.ok(Math.abs((edge.x - img.x) / img.width - 360 / 700) < 0.01, 'the line stands where the screen ends'); assert.deepEqual(await ring(row.locator('figure:visible')), right);
    // The whole picture opens at the place, and closes again.
    await row.locator('.spots button').first().click(); await row.locator('figure:visible .pic').click();
    const box = p.locator('dialog.zoom'); assert.deepEqual(await ring(box), right); assert.equal(Math.round((await box.locator('img').boundingBox()).width), Math.round(1300 * 0.96)); await box.locator('button').click(); await box.waitFor({ state: 'detached' });
    await row.locator('[data-copy]').click(); await row.getByText('Copied').waitFor();
    const text = (await p.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n'), order = ['## Button does nothing', 'Major, found by the test "Clicking every control"', 'How to fix it: Mend it. See https://help.example/x', '### https://shop.example/\n\nPlace 1', '1. Open https://shop.example/\n2. Click "Buy"', 'What happens: Nothing happens', '  11  const a = 1;\n> 12    b(a);', 'Place in the page:\n```\n#buy', 'Picture: proof/1.png', '### https://shop.example/about, Small Android', '> HTTP 500', 'And in 1 more place:\n- https://shop.example/more: Place 4'].map((x) => text.indexOf(x));
    assert.ok(order.every((n, i) => n > (order[i - 1] ?? -1)), `${order}\n${text}`);
    assert.match(fs.readFileSync(path.join(dir, 'problems.csv'), 'utf8'), /"Place 2",.*"1\. Open https:\/\/shop\.example\/about on a small phone","","proof\/2\.png"/); assert.match(fs.readFileSync(path.join(dir, 'junit.xml'), 'utf8'), /Place 3\n {2}1\. Open https:\/\/shop\.example\/help\n {2}The answer is 500/);
  } finally { await browser.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
test('one file holds the whole report: every picture and film, each only once', { timeout: 180000 }, async () => {
  const dir = tmp(), at = (...p) => path.join(dir, ...p), browser = await launch();
  try {
    // Pictures of two kinds and a film. Two problems share a picture.
    const r = full({ product: 'My shop', flows: [{ name: 'Buy', passed: false, steps: [{ line: 'click Buy', ok: false }], failedAt: 0, error: 'not found', screenshot: 'journeys/stuck.png', video: 'journeys/buy.webm' }], proofs: [{ ...PROOFS[0], picture: 'proof/1.jpg' }, { ...PROOFS[1], picture: 'proof/1.jpg' }, PROOFS[2]] }), json = JSON.stringify(r);
    const pictures = [...new Set([...json.matchAll(/"([\w/-]+\.(?:png|jpg))"/g)].map((m) => m[1]))], page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.setContent('<h1 style="font-size:120px;background:linear-gradient(teal,gold)">Shop</h1>');
    for (const p of pictures) { fs.mkdirSync(path.dirname(at(p)), { recursive: true }); await page.screenshot({ path: at(p) }); }
    fs.writeFileSync(at('journeys/buy.webm'), 'a film'); fs.writeFileSync(at('report.json'), json);
    const file = await renderOne(dir, at('one.html'));
    assert.equal(fs.readFileSync(at('report.json'), 'utf8'), json, 'the report itself stays as it is');
    fs.mkdirSync(at('elsewhere')); fs.renameSync(file, at('elsewhere', 'one.html'));

    const view = await browser.newPage(), asked = [];
    view.on('request', (q) => { if (!/^(blob|data):/.test(q.url())) asked.push(q.url()); }); view.on('pageerror', (e) => asked.push(e.message));
    const address = pathToFileURL(at('elsewhere', 'one.html')).href; await view.goto(address);
    const seen = await view.evaluate(async () => {
      document.querySelectorAll('details').forEach((d) => { d.open = true; });
      const all = [...document.images]; all.forEach((i) => { i.loading = 'eager'; });
      return { broken: (await Promise.all(all.map((i) => i.decode().then(() => '', () => i.outerHTML)))).filter(Boolean), number: all.length, film: document.querySelector('video')?.src.slice(0, 5), title: document.title, kinds: Object.values(JSON.parse(document.getElementById('files').textContent)).map((f) => f[0]).sort() };
    });
    assert.deepEqual(asked, [address], 'nothing else is loaded, and nothing breaks');
    assert.match(await view.textContent('.who'), /^My shop\s*https:\/\/shop\.example/, 'the name of the product, and then its address');
    assert.deepEqual([seen.film, seen.title, seen.broken], ['blob:', 'Test report: My shop', []]);
    assert.ok(seen.number > pictures.length, `${seen.number} places for ${pictures.length} pictures`);
    assert.deepEqual(seen.kinds, [...pictures.map(() => 'image/webp'), 'video/webm'], 'each file is in it once, and the pictures became smaller');
  } finally { await browser.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
test('pictures are compared fairly, also when one is a pixel taller', () => {
  const dir = tmp(), run = (name, startedAt, desktop, mobile, titles) => {
    const out = path.join(dir, name), pages = [{ url: 'https://a.example/', screenshots: { desktop: 'd.png', mobile: 'm.png' }, issues: titles.map((title) => ({ method: 'content', severity: 'major', title })) }];
    fs.mkdirSync(out); fs.writeFileSync(path.join(out, 'd.png'), desktop); fs.writeFileSync(path.join(out, 'm.png'), mobile);
    const report = { kind: 'web', target: 'https://a.example', startedAt, score: 50, grade: 'C', methods: METHODS.web.map((m) => ({ id: m.id, ran: true })), pages };
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report));
    return [report, out];
  };
  try {
    run('one', '2026-12-01T00:00:00.000Z', picture(100, 99, stripes), picture(60, 100, stripes), ['Old', 'Same']);
    const { comparison, history } = compareWithPrevious(...run('two', '2026-12-02T00:00:00.000Z', picture(100, 100, stripes), picture(60, 100, (x, y) => (y > 49 ? [0, 0, 0] : stripes(x, y))), ['Same', 'New']));
    assert.deepEqual(comparison.added.map((i) => i.title), ['New']); assert.deepEqual(comparison.fixed.map((i) => i.title), ['Old']);
    assert.equal(comparison.visual.find((v) => v.screen === 'desktop')?.percent ?? 0, comparison.visual.find((v) => v.screen === 'desktop') ? 1 : 0);
    const mobile = comparison.visual.find((v) => v.screen === 'mobile');
    assert.ok(mobile.percent > 40 && mobile.percent < 55, `${mobile.percent}`);
    assert.equal(history.length, 1);
    // Only earlier runs count, whatever order the folders have.
    assert.equal(compareWithPrevious(JSON.parse(fs.readFileSync(path.join(dir, 'one', 'report.json'))), path.join(dir, 'one')).comparison, null);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('a run is compared with the newest one that had the same tests, and points only when they come from the same tests', () => {
  const dir = tmp(), all = METHODS.web.map((m) => m.id), run = (day, tests, score, titles) => {
    const out = path.join(dir, `${day}`), report = { kind: 'web', target: 'https://a.example', startedAt: `2026-12-0${day}T00:00:00.000Z`, score, grade: 'C', methods: all.map((id) => ({ id, ran: tests.includes(id) })), pages: [{ url: 'https://a.example/', screenshots: {}, issues: titles.map((title) => ({ method: 'content', severity: 'major', title })) }] };
    fs.mkdirSync(out); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report));
    return compareWithPrevious(report, out);
  };
  try {
    run(1, all, 50, ['Old', 'Same']);
    assert.deepEqual(run(2, ['journeys'], 100, []).comparison.previousScore, null); // one test of many
    const { comparison: c, history } = run(3, all, 60, ['Same']); // the small test in between knows nothing about "content"
    assert.deepEqual([c.previousRun.slice(0, 10), c.previousScore, c.fixed.map((i) => i.title), c.added], ['2026-12-01', 50, ['Old'], []]); assert.deepEqual(history.map((h) => h.score), [50]);
    run(4, ['pwa'], 100, []);
    assert.equal(run(5, ['pwa'], 90, []).comparison.previousScore, 100);
    assert.equal(run(6, ['load'], 90, []).comparison.previousRun.slice(0, 10), '2026-12-03', 'the newest one with this test');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('random findings are new only when the error itself is new, and never called fixed', () => {
  const dir = tmp(), run = (name, startedAt, found) => {
    const pages = ['/a', '/b'].map((url) => ({ url, screenshots: {}, issues: found.filter(([at]) => at === url).map(([, detail]) => ({ method: 'monkey', severity: 'major', title: 'Random use causes an error', detail })) }));
    const report = { kind: 'web', target: 'https://a.example', startedAt, methods: METHODS.web.map((m) => ({ id: m.id, ran: true })), pages };
    fs.mkdirSync(path.join(dir, name)); fs.writeFileSync(path.join(dir, name, 'report.json'), JSON.stringify(report));
    return compareWithPrevious(report, path.join(dir, name)).comparison;
  };
  try {
    run('1', '2026-12-01T00:00:00.000Z', [['/a', 'x is not defined, after click on "One" (seed 3)'], ['/a', 'y is null, after a scroll (seed 3)']]);
    const c = run('2', '2026-12-02T00:00:00.000Z', [['/b', 'x is not defined, after click on "Two" (seed 5)'], ['/b', 'z is not a function, after a scroll (seed 5)']]);
    assert.deepEqual([c.added.length, c.fixed.length], [1, 0]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('screens of an app are compared without the clock, and only on the same phone', () => {
  const dir = tmp(), run = (name, day, pictures) => {
    const out = path.join(dir, name), report = { kind: 'android', target: 'a.apk', devices: [day === 3 ? 'Phone B' : 'Phone A'], startedAt: `2026-12-0${day}T00:00:00.000Z`, methods: METHODS.android.map((m) => ({ id: m.id, ran: true })), pages: Object.keys(pictures).map((url) => ({ url, issues: [], screenshots: { phone: `${url}.png` } })) };
    fs.mkdirSync(out); for (const [k, v] of Object.entries(pictures)) fs.writeFileSync(path.join(out, `${k}.png`), v); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report));
    return compareWithPrevious(report, out).comparison;
  };
  const clock = (x, y) => (y < 11 ? [0, 0, 0] : stripes(x, y)), button = (x, y) => (y > 99 && y < 140 ? [0, 0, 0] : stripes(x, y));
  try {
    run('1', 1, { Main: picture(90, 200, stripes), Menu: picture(90, 200, stripes), Other: picture(90, 200, stripes) });
    const { visual } = run('2', 2, { Main: picture(90, 200, clock), Menu: picture(90, 200, button), Other: picture(80, 190, stripes) });
    assert.deepEqual(visual.map((v) => [v.url, v.screen]), [['Menu', 'phone']]);
    assert.deepEqual(run('3', 3, { Main: picture(90, 200, button) }).visual, [], 'another phone of the same size');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('screens of an app with one window are recognised by what is on them, not by their number', () => {
  const dir = tmp(), run = (day, screens) => {
    const out = path.join(dir, `${day}`), slow = { method: 'speed', severity: 'major', title: 'Slow list', detail: '' };
    fs.mkdirSync(out);
    const pages = screens.map(([key, title, look, bad], i) => { fs.writeFileSync(path.join(out, `${i}.png`), picture(90, 200, look)); return { key, title, url: i ? `Main (${i + 1})` : 'Main', issues: bad ? [slow] : [], screenshots: { phone: `${i}.png` } }; });
    const report = { kind: 'android', target: 'a.apk', devices: ['Phone'], startedAt: `2026-12-0${day}T00:00:00.000Z`, methods: METHODS.android.map((m) => ({ id: m.id, ran: true })), pages };
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report));
    return compareWithPrevious(report, out).comparison;
  };
  const dark = () => [30, 30, 30], line = (x, y) => (y === 60 && x < 70 ? [0, 0, 0] : stripes(x, y)), row = (x, y) => (y > 60 && y < 90 ? [0, 0, 0] : stripes(x, y));
  try {
    run(1, [['a', 'Home', stripes], ['b', 'Settings', dark, true], ['c', 'Help', stripes]]);
    const c = run(2, [['a', 'Home', stripes], ['c', 'Help', line], ['n', 'Offers', stripes], ['b', 'Settings', dark, true]]); // found in another order, with one new screen
    assert.deepEqual([c.visual, c.added, c.fixed], [[], [], []]);
    const d = run(3, [['a', 'Home', stripes], ['x', 'Settings', row]]); // it has a new part, so its title decides
    assert.deepEqual([d.visual.map((v) => v.url), d.fixed.map((f) => f.title)], [['Main (2)'], ['Slow list']]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('a picture in which the browser repeated one corner is noticed', () => {
  assert.equal(repeats(picture(80, 60, (x, y) => stripes(x % 40, y % 30))), true);
  assert.equal(repeats(picture(80, 60, stripes)), false);
});
test('times are easy to read, and the films of a phone are narrow', () => {
  const steps = [40, 1500, 89000, 119700, 356400].map((ms) => ({ step: `wait ${ms}`, ms, ok: true })), page = (more) => body(renderHtml(full({ flows: [{ name: 'Buy', passed: true, steps, screenshot: 'screenshots/c.png' }], ...more })));
  assert.deepEqual([...page({}).matchAll(/wait \d+<\/span><time>([^<]+)/g)].map((m) => m[1]), ['40 ms', '1.5 s', '89.0 s', '2 min 0 s', '5 min 56 s']);
  assert.match(page({ durationMs: 59700 }), /1 min 0 s/);
  assert.doesNotMatch(page({}), /class="upright"/); assert.match(page({ kind: 'android', app: { Format: 'APK', Size: '21 KB' }, devices: [] }), /<div class="upright"><article class="journey/);
});
