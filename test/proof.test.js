// The proof of a problem: a picture with the exact place marked, the steps to see it again, and the technical details.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { launch } = require('../src/web/browser');
const { proofs, excerpt, command } = require('../src/proof');
const { hide } = require('../src/secrets');
const { SAFE, good, html, check, find, show, tmp, proofOf } = require('./helpers');

/** The first proof of the finding that matches. */
/** The colours of points in the pictures of a run: [file, x, y] in pixels of the page. */
async function colours(dir, r, points) {
  const run = fs.readdirSync(dir).map((d) => path.join(dir, d)).find((d) => fs.existsSync(path.join(d, 'report.json'))), browser = await launch();
  try {
    const page = await browser.newPage();
    return await Promise.all(points.map(([p, x, y]) => page.evaluate(async ([src, w, a, b]) => {
      const img = new Image(); img.src = src; await img.decode();
      const c = document.createElement('canvas'), k = img.naturalWidth / w, g = c.getContext('2d'); c.width = img.naturalWidth; c.height = img.naturalHeight; g.drawImage(img, 0, 0);
      const [red, green, blue] = g.getImageData(a * k, b * k, 1, 1).data;
      return red > 180 && green < 90 && blue < 90 ? 'red' : red > 180 && green > 180 && blue > 180 ? 'white' : `${red},${green},${blue}`;
    }, [`data:image/jpeg;base64,${fs.readFileSync(path.join(run, p.picture)).toString('base64')}`, p.size[0], x, y])));
  } finally { await browser.close(); }
}
/** Every mark must be on something red, and right outside of it the page must be white. */
async function marksAreRed(dir, r, list) {
  const points = list.flatMap((p) => { assert.ok(p.picture && p.marks.length, JSON.stringify(p)); return p.marks.flatMap(([x, y, w, h]) => [[p, x + w / 2, y + h / 2], [p, x + 2, y + 2], [p, x + w - 2, y + h - 2]]); });
  assert.deepEqual([...new Set(await colours(dir, r, points))], ['red']);
  assert.deepEqual([...new Set(await colours(dir, r, list.map((p) => [p, p.marks[0][0] + 5, Math.max(1, p.marks[0][1] - 5)])))], ['white']);
}
const RED = 'background:#e00;color:#e00;border:0;border-radius:0;outline:0';

test('the marks are exactly on the place that is meant, wherever it is on the page', async () => {
  const dir = tmp(), below = '<div style="height:2600px"></div>';
  try {
    const r = await check({
      '/': good(`<button style="${RED};width:90px;height:40px"></button>${below}<button onclick="boom()" style="${RED};width:120px;height:50px">Cart</button><a href="/gone" style="display:inline-block;${RED};width:80px;height:30px">Old</a><a href="/in">In</a>`),
      '/in': good('<shop-box></shop-box><iframe title="Help" src="/help" width="400" height="300" style="border:0"></iframe>', { title: 'In', head: `<script>customElements.define('shop-box',class extends HTMLElement{connectedCallback(){this.attachShadow({mode:'open'}).innerHTML='<p style="height:900px">Text</p><button style="${RED};width:60px;height:44px"></button>'}})</script>` }),
      '/help': html(`<p style="height:120px">Help</p><input style="${RED};width:150px;height:40px;padding:0">`, { title: 'Help' }),
    }, { only: ['functional', 'links', 'accessibility', 'clicking'] }, { keep: dir });
    const buttons = find(r, /Buttons without a name/), field = proofOf(r, /Input fields without a label/), click = proofOf(r, /Clicking causes a script error/), link = proofOf(r, /Broken link .*\/gone/);
    assert.equal(buttons.length, 2, 'on the page and inside a component');
    await marksAreRed(dir, r, [...buttons.map((i) => r.proofs[i.proof]), field, click, link]);
    assert.ok(click.size[1] === 900 && click.marks[0][1] < 900, 'the page was scrolled to the place');
    // What a developer needs besides the picture.
    assert.deepEqual(click.steps, [`Open ${r.pages[0].url}`, 'Open the developer tools (F12), tab Console', 'Click "Cart"']);
    assert.match(click.see, /console shows this error/);
    assert.match(click.log.find(([name]) => name === 'Console')[1], /ReferenceError: boom is not defined\n\s+at HTMLButtonElement\.onclick \(http.*:\d+:\d+\)/);
    assert.match(click.code[0].lines.find(([, , wrong]) => wrong)[1], /boom\(\)/);
    assert.match(link.log.find(([name]) => name === 'Element')[1], /<a href="\/gone"/);
    assert.match(link.code[0].lines.find(([, , wrong]) => wrong)[1], /href="\/gone"/);
    assert.match(field.log.find(([name]) => name === 'Place in the page')[1], /iframe|input/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('when the first place is hidden, the picture shows the next one', async () => {
  const dir = tmp();
  try {
    const r = await check({ '/': good(`<h1 style="display:none">Hidden</h1><div style="height:1500px"></div><h1 style="${RED};width:200px;height:40px">Seen</h1>`).body.replace('<h1>Good page</h1>', '') }, { only: ['seo'] }, { keep: dir });
    const p = proofOf(r, /several main headings/); assert.equal(p.marks.length, 1);
    await marksAreRed(dir, r, [p]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('the ring lies around the words that people see, not around the whole column', async () => {
  const p = proofOf(await check({ '/': good('<p style="color:#ccc">Pale words</p><p style="color:#ccc;background:#f8f8f8">Pale words</p>') }, { only: ['accessibility'] }), /Text is hard to read/), [words, box] = p.marks;
  assert.ok(words[2] < 120 && words[3] < 40 && box[2] > 600 && words[0] === box[0], JSON.stringify(p.marks));
});
test('what is only good to know has a picture too, and a hint has no steps', async () => {
  const r = await check({ '/': good(`<button>Help</button><h1>Second heading</h1><form action="/x" method="post"><label>Name <input name="n" style="font-size:12px"></label></form><p style="background:linear-gradient(#777,#888);color:#999">On a picture</p><div style="position:absolute;right:1300px;width:300px">Only made for English</div>`), '/favicon.ico': { status: 404, body: '' } }, { only: ['clicking', 'forms', 'seo', 'accessibility', 'phones', 'languages', 'functional'], devices: ['mobile'] });
  const seen = (re) => { const p = proofOf(r, re); assert.ok(p.picture && p.marks.length, `${re} ${JSON.stringify(p)}`); return p; };
  const help = seen(/Control does nothing visible "Help"/); assert.deepEqual([help.steps.at(-1), help.see], ['Click "Help"', 'Nothing on the page changes']);
  seen(/Form has no send button/); seen(/iPhones zoom in/); assert.match(seen(/Layout breaks for right-to-left/).steps.at(-1), /write dir="rtl" into the <html> tag/); assert.equal(seen(/several main headings/).marks.length, 2);
  assert.match(seen(/need a human look .*hard to read/).steps.at(-1), /^Look at these places yourself/);
  assert.match(JSON.stringify(proofOf(r, /No site icon/).code), /<title>/);
  const [hint] = find(await check({ '/': good('<a href="/a">A</a>'), '/a': { status: 429, body: 'Too many' } }, { only: ['functional', 'links'] }), /need a login or refuse/);
  assert.ok(hint && hint.proof === undefined, `a hint is no mistake, so there are no steps: ${JSON.stringify(hint)}`);
});
test('a page that builds itself after loading gets its pictures too, with images that load late', async () => {
  const dir = tmp(), late = `<div style="height:2200px"></div><img src="/red.svg" loading="lazy" width="300" height="100" alt=""><button style="${RED};width:90px;height:40px"></button>`;
  try {
    const r = await check({
      '/': good('<div id="shop">Loading</div><script>fetch("/shop").then((a)=>a.text()).then((t)=>{shop.innerHTML=t})</script>'), '/shop': { delay: 1200, body: late },
      '/red.svg': { delay: 900, type: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="100"><rect width="300" height="100" fill="#e00"/></svg>' },
    }, { only: ['accessibility'] }, { keep: dir }), p = proofOf(r, /Buttons without a name/);
    await marksAreRed(dir, r, [p]);
    assert.deepEqual(await colours(dir, r, [[p, p.marks[0][0] - 50, p.marks[0][1] + 5]]), ['red'], 'the image beside it has loaded');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('zoomed, sideways and on phones the picture shows the page as it was, with the edge of the screen', async () => {
  const dir = tmp();
  try {
    const r = await check({ '/': good(`<div style="${RED};width:600px;height:60px">Wide</div>`) }, { only: ['zoom', 'phones'], devices: ['desktop', 'mobile'] }, { keep: dir });
    const zoom = proofOf(r, /sideways at 400% zoom/), phone = proofOf(r, /phones: Page scrolls sideways/);
    await marksAreRed(dir, r, [zoom, phone]);
    for (const [p, edge] of [[zoom, 320], [phone, 390]]) assert.ok(p.edge === edge && p.size[0] > 600 && p.marks[0][2] === 600, JSON.stringify([p.size, p.edge, p.marks]));
    assert.match(zoom.steps.join(), /zoom to 400%/); assert.match(phone.steps.join(), /Use an iPhone, or make the window 390 pixels wide/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('pages that are read from right to left: what lies outside on the left is found, seen and marked', async () => {
  const dir = tmp(), ARABIC = { lang: 'ar" dir="rtl' }, part = (style) => `<div style="${RED};${style};height:60px">Wide</div>`;
  try {
    const r = await check({
      '/': good(`<p>مرحبا</p>${part('width:600px')}<a href="/cut">Cut</a> <a href="/english">English</a>`, ARABIC),
      '/cut': good(`<style>html{overflow-x:hidden}</style><p style="width:700px">هذا النص أطول بكثير من الشاشة ولا يمكن قراءته كله على الهاتف</p>`, { title: 'Cut', ...ARABIC }),
      '/english': good(`${part('position:absolute;right:1500px;width:200px')}`, { title: 'English' }),
    }, { only: ['phones', 'languages', 'zoom'], devices: ['desktop', 'mobile'] }, { keep: dir });
    const phone = proofOf(r, /phones: Page scrolls sideways 218 pixels too wide: <div> Wide/), zoom = proofOf(r, /sideways at 400% zoom/), english = proofOf(r, /Layout breaks for right-to-left languages <div> Wide/);
    await marksAreRed(dir, r, [phone, zoom, english]);
    // The screen, 390 pixels wide, begins where the outside ends.
    assert.deepEqual([phone.edge, phone.size[0], phone.marks[0][0], phone.marks[0][2]], [-218, 608, 0, 600]);
    assert.ok(english.edge < -200 && english.marks[0][0] + english.marks[0][2] < -english.edge + 1, JSON.stringify([english.size, english.edge, english.marks]));
    assert.ok(find(r, /Text is cut off at the edge/).length, 'text that is cut off on the left');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('three places of a problem get a proof, pictures are shared, and nothing is left over', async () => {
  const dir = tmp(), two = `<button style="width:50px;height:50px"></button><img src="/none.png" width="50" height="50">`;
  try {
    const pages = Object.fromEntries(['a', 'b', 'c', 'd', 'e'].map((n) => [`/${n}`, good(`${two}<p>${n}</p>`, { title: n })]));
    const r = await check({ '/': good(Object.keys(pages).map((u) => `<a href="${u}">${u}</a> `).join('')), ...pages }, { only: ['accessibility'] }, { keep: dir });
    const run = path.join(dir, fs.readdirSync(dir)[0]), list = find(r, /Buttons without a name/), files = fs.readdirSync(path.join(run, 'proof')).map((f) => `proof/${f}`).sort();
    assert.equal(list.length, 5);
    assert.deepEqual(list.map((i) => i.proof !== undefined), [true, true, true, false, false]);
    assert.deepEqual([...new Set(r.proofs.map((p) => p.picture).filter(Boolean))].sort(), files, 'every picture is used, and every used one exists');
    const of = (re) => find(r, re).slice(0, 3).map((i) => r.proofs[i.proof].picture);
    assert.deepEqual(of(/Buttons without a name/), of(/without a text alternative|Pictures? without|Images? without/), 'one picture per page is enough for both');
    assert.deepEqual(r.problems[0].where.map((w) => w.proof), list.map((i) => i.proof), 'the list of problems points to the same proofs');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('what came up only once has no picture taken later, but keeps its words', async () => {
  let n = 0;
  const r = await check({ '/': good('<img src="/late.svg" alt="late" width="40" height="40">'), '/late.svg': () => (n++ ? { type: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' } : { status: 404, headers: SAFE, body: '' }) }, { only: ['functional'], again: true });
  assert.equal(r.unsure.length, 1);
  const p = r.proofs[r.unsure[0].where[0].proof];
  assert.ok(!p.picture && p.steps.length, JSON.stringify(p));
});

test('passwords and keys never get into a proof', async () => {
  const page = (say) => good(`<form action="/login" method="post"><label>User <input name="u"></label><label>Password <input type="password" name="p"></label><button>Log in</button></form><p>${say}</p>`);
  const body = (q) => new Promise((done) => { let t = ''; q.on('data', (d) => { t += d; }).on('end', () => done(new URLSearchParams(t))); });
  const r = await check({ '/': page(''), '/login': async (q) => (q.method === 'POST' ? page(`Wrong password: ${(await body(q)).get('p')}`) : page('')) }, { only: ['journeys'], flows: 'fill User with mia\nfill Password with green-leaf-7\nclick Log in\nexpect text Hello' });
  const p = proofOf(r, /User journey fails/);
  assert.ok(!JSON.stringify({ ...r, hits: null }).includes('green-leaf-7'));
  assert.ok(p.picture && p.steps.some((s) => s === 'Type •••• into "Password"'), JSON.stringify(p));
  assert.equal(hide('{"access_token":"abc123","name":"Mia"} /x?key=secret1&a=2 Authorization: Bearer abcdefgh12'), '{"access_token":"••••","name":"Mia"} /x?key=••••&a=2 Authorization: Bearer ••••');
  assert.equal(hide('password: document.getElementById("p")'), 'password: document.getElementById("p")');
});

test('pieces of code: the wrong line is marked, long lines are cut around the place, and nothing is made up', () => {
  const text = ['one', 'two', '  three', 'four', 'five'].join('\n');
  assert.deepEqual(excerpt('a.js', text, 3, { around: 1 }), { name: 'a.js', lines: [[2, 'two'], [3, '  three', 1], [4, 'four']] });
  assert.deepEqual(excerpt('a.js', text, 'four', { around: 0 }).lines, [[4, 'four', 1]]);
  assert.equal(excerpt('a.js', text, 9), undefined);
  assert.equal(excerpt('a.js', text, 'nothing'), undefined);
  const [[, long]] = excerpt('min.js', `${'x'.repeat(5000)}HERE${'y'.repeat(5000)}`, 'HERE', { around: 0 }).lines;
  assert.ok(long.length < 200 && long.includes('HERE'), long);
  assert.equal(command('http://x/a', { method: 'POST', headers: { a: '$KEY' }, body: "it's" }), `curl -i -X POST -H 'a: $KEY' -d 'it'\\''s' 'http://x/a'`);
});

test('a finding without any proof still gets the way to its page', () => {
  const r = proofs({ kind: 'web', finalUrl: 'http://x/', pages: [{ url: 'http://x/', issues: [{ method: 'content', severity: 'minor', title: 'T', detail: 'd' }] }] });
  assert.deepEqual(r.proofs, [{ steps: ['Open http://x/'] }]);
  assert.equal(r.pages[0].issues[0].proof, 0);
});
