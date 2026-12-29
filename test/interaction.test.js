// Clicking, forms, random use and journeys. Nothing may be changed on the server unless the user wrote the step.
const test = require('node:test');
const assert = require('node:assert');
const { launch, reopen } = require('../src/web/browser');
const { explore } = require('../src/web/interact');
const { good, check, find, show, has, none } = require('./helpers');
const click = { only: ['clicking'] };
const writes = (r) => r.hits.filter((h) => !/^(GET|HEAD|OPTIONS)/.test(h)).join();

test('clicking finds script errors, server errors and dead or covered controls', async () => {
  const r = await check({ '/': good(`<button onclick="boom()">Open cart</button><button onclick="fetch('/crash')">Offers</button><button>Nothing</button><select aria-label="Size" onchange="alsoBroken()"><option>S<option>M</select><div style="position:relative"><button onclick="document.title='x'">Menu</button><div style="position:absolute;inset:0;background:#fff"></div></div>`), '/crash': { status: 500, body: '' } }, click);
  has(r, /script error "Open cart": boom is not defined/, /server error "Offers"/, /nothing visible "Nothing"/, /script error "Size"|alsoBroken/, /cannot be clicked "Menu" is covered by <div/);
  assert.equal(find(r, /^clicking/).length, 5, show(find(r, /^clicking/)));
});
test('buttons without a name are told apart and all tried', async () => {
  const icon = (d, js) => `<button onclick="${js}"><svg width="20" height="20"><path d="${d}"/></svg></button>`;
  const r = await check({ '/': good(icon('M0 0h9', "fetch('/one')") + icon('M1 1h8', "fetch('/two')") + icon('M2 2h7', 'lost()') + `<button class="icon-heart" onclick="fetch('/four')"><i></i></button><button id="star" style="width:30px;height:30px"></button>`) }, click);
  assert.deepEqual([...new Set(r.hits.filter((h) => /one|two|four/.test(h)))].length, 3, r.hits.join());
  has(r, /script error "\(no label\)": lost is not defined/, /nothing visible "\(no label, #star\)"/);
});
test('a page with very many controls: the first ones are tried, and the others are counted', async () => {
  const browser = await launch(), buttons = ['One', 'Two', 'Three', 'Four', 'Five'].map((x) => `<button onclick="this.after('!')">${x}</button>`).join(''), p = { url: `data:text/html,<title>Many</title>${buttons}`, metrics: {}, issues: [] };
  try {
    assert.equal(await explore({ ctx: await browser.newContext(), blocked: () => 0 }, p, new Map(), 3), 2);
    assert.deepEqual(p.actions, ['One', 'Two', 'Three'].map((label) => ({ label, result: 'works' })));
  } finally { await browser.close(); }
});
test('buttons that react late are all tried, and only the one without any effect is called dead', async () => {
  const late = [380, 395, 410, 425, 440, 455, 470, 900], r = await check({ '/': good(`${late.map((ms, i) => `<button type="button" onclick="setTimeout(() => { location.href = '/next?${i}' }, ${ms})">Go ${i}</button>`).join(' ')} <button type="button">Nothing</button>`), '/next': good('<p>Next page</p>') }, click);
  assert.deepEqual(r.pages[0].actions, [...late.map((_, i) => ({ label: `Go ${i}`, result: 'works' })), { label: 'Nothing', result: 'no effect' }]);
  assert.equal(show(find(r, /^clicking/)), show(find(r, /nothing visible "Nothing"/)));
});
test('a page is opened again with patience when another one still gets in the way', async () => {
  const page = (...errors) => { const p = { rests: [], title: async () => '', goto: async () => { const e = errors.shift(); if (e) throw new Error(e); return 'open'; }, waitForTimeout: async (ms) => { p.rests.push(ms); } }; return p; };
  const other = 'page.goto: Navigation to "http://a/" is interrupted by another navigation to "http://a/b"', soon = page(other, 'page.goto: net::ERR_ABORTED at http://a/', other), never = page(...Array(9).fill(other));
  assert.deepEqual([await reopen(soon, 'http://a/'), soon.rests], ['open', [100, 400, 900]]);
  await assert.rejects(reopen(never, 'http://a/'), /interrupted/); assert.equal(never.rests.length, 4);
  await assert.rejects(reopen(page('page.goto: net::ERR_CONNECTION_REFUSED'), 'http://a/'), /REFUSED/);
});
test('clicking never changes data and never touches risky buttons', async () => {
  const r = await check({ '/': good(`<button onclick="fetch('/save',{method:'POST'})">Save</button><button onclick="fetch('/x?del')">Delete account</button><button onclick="fetch('/me?action=delete')">Tidy up</button><form action="/order" method="post"><button>Go</button></form><form action="/find"><input aria-label="q" name="colour"><button>Find</button></form><button onclick="fetch('/graphql',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({query:'query { a }'})})">Filter</button><button onclick="fetch('/graphql',{method:'POST',body:JSON.stringify({query:'mutation { a }'})})">Like</button>`), '/graphql': { type: 'application/json', body: '{}' } }, { only: ['clicking', 'forms', 'monkey'] });
  assert.equal(r.hits.filter((h) => /save|x\?del|action=delete|order|find/.test(h)).join(), '');
  assert.ok(new Set(r.hits.filter((h) => /graphql/.test(h))).size === 1, 'the reading request passes, the writing one does not');
  none(r, /script error|causes an error/);
});
test('a cookie banner does not hide the page from the tester', async () => {
  const r = await check({ '/': good(`<button onclick="boom()">Open cart</button><div id="cc" role="dialog" aria-label="Cookies" style="position:fixed;inset:0;background:#fff;z-index:9"><p>We use cookies</p><button onclick="cc.remove()">Accept all</button></div>`) }, click);
  has(r, /script error "Open cart"/);
  none(r, /cannot be clicked/);
});
test('controls that open a tab, a dialog or a file window are not called dead, and menus are clicked once', async () => {
  const head = '<header><button onclick="console.log(1);fetch(\'/seen\')">Menu</button></header>';
  const r = await check({ '/': good(`${head}<button onclick="window.open('/two')">Help</button><button onclick="alert(1)">Info</button><button onclick="f.click()">Choose file</button><input type="file" id="f" hidden><p><a href="/two">Two</a></p>`), '/two': good(`${head}<p>Second</p>`), '/seen': 'x' }, click);
  none(r, /nothing visible/);
  assert.equal(r.hits.filter((h) => /seen/.test(h)).length, 1);
});
test('forms: empty and wrong input is refused, or reported, and never sent', async () => {
  const form = (id, attrs, body) => `<form id="${id}" action="/${id}" method="post" ${attrs}>${body}<button>Send ${id}</button></form>`;
  const r = await check({ '/': good(form('bad', '', '<label>Email <input name="email"></label>') + form('good', '', '<label>Email <input name="email" type="email" required></label>') + form('script', 'novalidate onsubmit="event.preventDefault();if(/@/.test(this.email.value))fetch(\'/script\',{method:\'POST\'})"', '<label>Email <input name="email"></label>') + '<form action="/search" role="search"><label>Search <input name="q" type="search"></label><button>Search</button></form>'), '/search': (q) => (/%27|'/.test(q.url) ? { status: 500, body: 'x' } : good('<p>1 result</p>')) }, { only: ['forms'] });
  has(r, /sent empty Form "Send bad"/, /wrong email address .*"Send bad"/, /Search fails .*O'Neil/);
  none(r, /Send good/, /sent empty Form "Send script"|wrong email.*"Send script"/);
  assert.equal(writes(r), '');
});
test('random use finds hidden errors, survives navigation, and repeats with the same seed', async () => {
  const site = () => ({ '/': good(`<label>Name <input id="n" oninput="if(this.value.includes('<'))crashy()"></label><button onclick="location.href='/two'">Go</button><p><a href="/two">Two</a></p>`), '/two': good('<p>Second</p>') });
  const [a, b] = await Promise.all([1, 2].map(() => check(site(), { only: ['monkey'], seed: 6 })));
  has(a, /Random use causes an error crashy is not defined, after typing .*seed 6/);
  assert.equal(show(find(a, /^monkey/)).replace(/:\d+/g, ''), show(find(b, /^monkey/)).replace(/:\d+/g, ''));
  none(a, /stopped early/);
});
test('random use reports a page that freezes', async () => {
  has(await check({ '/': good('<button onclick="for(;;);">Calculate</button>') }, { only: ['monkey'] }), /Page stops responding After click on "Calculate"/);
});
test('controls in a closed section are not visible, so they are not tested', async () => {
  const r = await check({ '/': good('<details><summary>More</summary><button onclick="n.textContent++">Hidden one</button></details><p>Count <b id="n">0</b></p>') }, click);
  none(r, /Hidden one/); assert.deepEqual(r.pages[0].actions.map((a) => a.label), ['More']);
});
