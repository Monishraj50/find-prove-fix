// Personas: different people try the same goals. A careful site must give nothing, every planted problem must be found and explained.
const test = require('node:test');
const assert = require('node:assert');
const { good, check, has, none, problems } = require('./helpers');
const { choosePeople } = require('../src/personas');

const body = (q) => new Promise((f) => { let b = ''; q.on('data', (d) => { b += d; }).on('end', () => f(b)); });
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const run = (routes, who, flows, more = {}) => check(routes, { only: ['personas'], patience: 4000, personas: [].concat(who), flows, ...more });
const cell = (r, i = 0, j = 0) => r.personas.people[i].results[j];

// ---- a careful shop ----
const MENU = '<style>nav a{display:inline-block;padding:10px}#open{display:none}@media(max-width:700px){#open{display:block}nav:not(.on){display:none}}</style><button type="button" id="open" aria-expanded="false" aria-controls="m">Menu</button><nav id="m"><a href="/">Start</a> <a href="/join">Join us</a> <a href="/shop">Shop</a></nav><script>document.getElementById("open").onclick=function(){this.setAttribute("aria-expanded",m.classList.toggle("on"))}</script>';
const JOIN = `<form id="f" novalidate><p><label>Name <input id="n" name="name" required></label></p><p><label>Email <input id="e" name="email"></label></p><p><label>Delivery day <input id="d" type="date"></label></p><p id="err" role="alert"></p><button id="b">Join now</button></form>
<div id="done" role="status"></div><script>f.onsubmit=async(ev)=>{ev.preventDefault();err.textContent='';const mail=e.value.trim();if(!n.value)return err.textContent='Please write your name.';if(!/@/.test(mail))return err.textContent='This e-mail address needs an @ sign.';
b.disabled=true;const r=await fetch('/api/join',{method:'POST',body:JSON.stringify({name:n.value,mail,day:d.value})});const x=await r.json();done.replaceChildren(Object.assign(document.createElement('p'),{textContent:'Welcome '+x.name+'. We come on '+new Date(x.day+'T00:00').toLocaleDateString('en-GB')}))}</script>`;
const careful = () => { const sent = []; return { sent, '/': good(`${MENU}<p>Hello</p>`), '/shop': good(`${MENU}<p>All cups</p>`, { title: 'Shop' }), '/join': good(MENU + JOIN, { title: 'Join us' }), '/api/join': async (q) => { const b = await body(q); sent.push(b); return { type: 'application/json; charset=utf-8', body: b }; } }; };
const FLOW = 'test: Become a member\nclick Join us\nfill Name with Anna\nfill Email with anna@example.com\nfill Delivery day with 2026-12-24\nclick Join now\nexpect text Welcome Anna';

test('a careful site: all six people reach the goal, and nobody notices a problem', { timeout: 300000 }, async () => {
  const r = await check(careful(), { only: ['personas'], flows: FLOW });
  assert.equal(problems(r), '');
  assert.deepEqual(r.personas.people.map((p) => `${p.name}: ${p.results[0].state} ${p.results[0].why || ''}`), ['First-time visitor', 'Impatient person', 'Older person', 'Blind person', 'Careless person', 'Person abroad'].map((n) => `${n}: reached `));
});
test('without journeys, people look for the pages of the menu, and nothing is sent', { timeout: 180000 }, async () => {
  const site = careful(), r = await check(site, { only: ['personas'] });
  assert.equal(problems(r), '');
  assert.deepEqual(r.personas.goals, ['Find "Join us"', 'Find "Shop"']);
  assert.equal(site.sent.length, 0);
  assert.match(cell(r, 4).why, /Nothing to type/);
  assert.equal(r.personas.people.flatMap((p) => p.results).filter((c) => c.state === 'stuck').length, 0);
});
test('phone: a button that is missing there, long ways and a covered button', { timeout: 180000 }, async () => {
  const page = (css, more = '') => ({ '/': good(`<style>${css}</style>${more}<button onclick="t.textContent='Ordered'">Buy cup</button><p id="t"></p>`) }), flow = 'click Buy cup\nexpect text Ordered';
  const [a, b, c] = await Promise.all([run(page('@media(max-width:600px){button{display:none}}'), 'newcomer', flow), run(page('.x{height:4000px}', '<div class="x"></div>'), 'newcomer', flow), run(page('@media(max-width:600px){#chat{position:fixed;inset:0;background:#fff}}', '<div id="chat">Chat</div>'), 'newcomer', flow)]);
  has(a, /personas: Goal cannot be reached on a phone First-time visitor, "Journey 1", at "click Buy cup": "Buy cup" is on the page, but it cannot be seen/);
  assert.equal(cell(a).reason, 'phone');
  assert.ok(cell(a).video, 'a film shows where the person got stuck');
  has(b, /far down the page/); assert.equal(cell(b).state, 'reached');
  has(c, /on a phone .*is covered by <div id="chat">/);
});
test('impatient: a double order, a form that forgets, and a page that needs too long', { timeout: 180000 }, async () => {
  const order = { '/': good('<button onclick="fetch(\'/api/order\',{method:\'POST\',body:\'1\'}).then(()=>t.textContent=\'Thank you\')">Order now</button><p id="t"></p>'), '/api/order': { type: 'application/json', body: '{}', delay: 100 } };
  const steps = { '/': good(`<div id="a"></div><script>const one='<p><label>City <input id="c"></label></p><button id="b">Next</button>',two='<p>Step two</p><button id="b">Finish</button>';const draw=()=>{a.innerHTML=location.pathname==='/two'?two:one;b.onclick=()=>{if(location.pathname==='/two')a.innerHTML='<p>All done</p>';else{history.pushState(0,'','/two');draw()}}};addEventListener('popstate',draw);draw()</script>`), '/two': good('<p>x</p>') };
  const never = { '/': good('<a href="/big">Prices</a>'), '/big': good('<p id="t">Wait</p><img src="/x.bmp" alt="Cup" onload="t.textContent=\'Price list\'">'), '/x.bmp': { type: 'image/bmp', body: (() => { const w = 1100, h = 800, b = Buffer.alloc(54 + w * h * 3, 90); b.fill(0, 0, 54); b.write('BM'); b.writeUInt32LE(b.length, 2); b.writeUInt32LE(54, 10); b.writeUInt32LE(40, 14); b.writeInt32LE(w, 18); b.writeInt32LE(h, 22); b.writeUInt16LE(1, 26); b.writeUInt16LE(24, 28); return b; })() } };
  const [a, b, c] = await Promise.all([run(order, 'impatient', 'click Order now\nexpect text Thank you'), run(steps, 'impatient', 'fill City with Rome\nclick Next\nexpect text Step two\nclick Finish\nexpect text All done'), run(never, 'impatient', 'click Prices\nexpect text Price list')]);
  has(a, /double tap sends the same request twice .*POST \/api\/order at "click Order now"/);
  has(b, /Input is lost after going back .*Empty again: City/); assert.equal(cell(b).state, 'reached');
  has(c, /cannot be reached on a slow connection .*"Price list" did not appear/);
});
test('older: input that is lost, a login that ends, and a bar in the way', { timeout: 180000 }, async () => {
  const page = (script, css = '') => ({ '/': good(`<style>${css}</style><div class="bar">Big sale today</div><label>City <input id="c"></label><button onclick="t.textContent=c.value+' saved'">Save city</button><p id="t"></p><script>${script}</script>`), '/login': good('<p>Log in again</p>', { title: 'Log in' }) }), flow = 'fill City with Rome\nclick Save city\nexpect text Rome saved';
  const [a, b, c, d] = await Promise.all([run(page('setTimeout(()=>{c.value=""},200000)'), 'older', flow), run(page('setTimeout(()=>{location="/login"},240000)'), 'older', flow), run(page('', '@media(max-height:500px){.bar{position:fixed;inset:0;background:#fff}}'), 'older', flow),
    run(page('let end=setTimeout(()=>{location="/login"},240000);setTimeout(()=>{const q=document.createElement("dialog");q.innerHTML="<button>Stay logged in</button>";document.body.append(q);q.showModal();q.firstChild.onclick=()=>{clearTimeout(end);q.remove()}},180000)'), 'older', flow)]);
  has(a, /Input is lost during a break .*Empty again: City/);
  has(b, /after a break of 5 minutes .*During the break the page changed to \/login/);
  has(c, /with large text .*is covered by <div class="bar">/);
  assert.equal(problems(d), '', 'a page that asks first is fine');
});
test('blind: controls for the mouse only, fields without a name, silent results', { timeout: 180000 }, async () => {
  const page = (html) => ({ '/': good(html) });
  const [a, b, c, d] = await Promise.all([run(page('<div onclick="t.textContent=\'Open\'">Show prices</div><p id="t"></p>'), 'blind', 'click Show prices\nexpect text Open'), run(page('<div role="button" tabindex="0" onclick="t.textContent=\'Open\'">Show prices</div><p id="t"></p>'), 'blind', 'click Show prices\nexpect text Open'),
    run(page('<input name="city"><button onclick="t.textContent=\'Saved\'">Save</button><p id="t"></p>'), 'blind', 'fill city with Rome\nclick Save\nexpect text Saved'),
    run(page('<div role="tablist"><button role="tab" id="x" aria-selected="true">One</button><button role="tab" id="y" tabindex="-1">Two</button></div><p id="t" aria-live="polite"></p><script>x.onkeydown=e=>{if(e.key==="ArrowRight")y.focus()};y.onclick=()=>{t.textContent="Second"}</script>'), 'blind', 'click Two\nexpect text Second')]);
  has(a, /keyboard alone .*"Show prices" cannot be reached with the Tab key/);
  has(b, /keyboard alone .*does not react to Enter or Space/);
  has(c, /Field has no spoken name .*"city"/, /Result is not read out .*"Saved"/);
  assert.equal(problems(d), '');
});
test('careless: silence, lost input, technical messages and a login for everybody', { timeout: 180000 }, async () => {
  const form = '<label>City <input id="c" name="c"></label><label>Email <input id="e" name="e"></label><button id="b">Send it</button><p id="t"></p>', page = (js) => ({ '/': good(`<form id="f">${form}</form><script>f.onsubmit=(v)=>{v.preventDefault();const ok=/^\\S+@\\S+$/.test(e.value);${js};if(ok)t.textContent='Thanks'}</script>`) }), flow = 'fill City with Rome\nfill Email with a@example.com\nclick Send it\nexpect text Thanks';
  const login = { '/': good('<form action="/in" method="post"><label>User <input name="u"></label><label>Password <input name="p" type="password"></label><button>Log in</button></form>'), '/in': good('<p>Welcome back</p>') }, enter = 'fill User with mia\nfill Password with right\nclick Log in\nexpect text Welcome back';
  const [a, b, c] = await Promise.all([run(page(''), 'careless', flow), run(page("if(!ok){t.textContent='TypeError: undefined at line 4';f.reset()}"), 'careless', flow), run(login, 'careless', enter)]);
  has(a, /A mistake gets no message/); assert.equal(cell(a).state, 'reached');
  has(b, /Input is lost after a mistake .*City/, /not understandable .*TypeError/, /space after the e-mail address is refused/); none(b, /gets no message/);
  has(c, /critical|Login works with a wrong password/);
  assert.ok(!/right/.test(JSON.stringify(c.personas)), 'passwords stay secret');
});
test('abroad: a moved date, a broken name, and a page that a translation breaks', { timeout: 180000 }, async () => {
  const day = { '/': good('<label>Day <input id="d" type="date"></label><button onclick="t.textContent=\'We come on \'+new Date(d.value).toLocaleDateString(\'en-GB\')">Book it</button><p id="t"></p>') };
  const name = { '/': good('<form action="/hi" method="post"><label>First name <input name="n"></label><button>Say hello</button></form>'), '/hi': async (q) => good(`<p>Hello ${esc(Buffer.from(new URLSearchParams(await body(q)).get('n'), 'utf8').toString('latin1'))}</p>`) };
  const react = { '/': good('<button id="b">Load more</button><p id="t"></p><script>const n=document.createTextNode("Waiting for data");t.append(n);b.onclick=()=>{t.removeChild(n);t.append("Ready now")}</script>') };
  const [a, b, c] = await Promise.all([run(day, 'abroad', 'fill Day with 2026-12-24\nclick Book it\nexpect text We come on'), run(name, 'abroad', 'fill First name with Anna\nclick Say hello\nexpect text Hello'), run(react, 'abroad', 'click Load more\nexpect text Ready now')]);
  has(a, /Date changes in another time zone .*2026-12-24 was typed, 23/);
  has(b, /accent or apostrophe is shown wrong/);
  has(c, /when the browser translates the page .*"Ready now" did not appear/);
});
test('what is not the fault of the site is no finding: one-time journeys, accounts, broken journeys', { timeout: 180000 }, async () => {
  let used = 0;
  const once = { '/': good('<button onclick="location=\'/new\'">Join</button>'), '/new': () => (used++ ? good('<p>Name is taken</p>') : good('<p>Welcome</p>')) };
  const members = { '/': good('<form action="/in" method="post"><label>User <input name="u"></label><button>Log in</button></form><a href="/orders">My orders</a>'), '/in': { ...good('<p>Hi</p>'), headers: { 'set-cookie': 'id=1' } }, '/orders': (q) => (/id=1/.test(q.headers.cookie || '') ? good('<p>Two orders</p>') : good('<p>Please log in</p>')) };
  const [a, b] = await Promise.all([run(once, 'newcomer', 'click Join\nexpect text Welcome', { only: ['journeys', 'personas'] }), run(members, ['newcomer', 'older'], 'test: Orders\nclick My orders\nexpect text Two orders', { login: 'fill User with mia\nclick Log in' })]);
  assert.equal(problems(a), ''); assert.match(a.methods.find((m) => m.id === 'personas').note, /can be repeated/);
  assert.equal(problems(b), ''); assert.equal(cell(b, 0, 0).why, 'Has no account'); assert.equal(cell(b, 0, 1).why, 'Needs an account');
});
test('own personas are understood, and wrong ones are explained', () => {
  assert.deepEqual(choosePeople('web', [], 'Rosa: phone, large text, Slow internet\n# note\nTim: dark mode').map((p) => `${p.name} ${p.habits}`), ['Rosa phone,large,slow', 'Tim dark']);
  assert.throws(() => choosePeople('web', [], 'Rosa: flies'), /"flies" .*Possible: phone/);
  assert.throws(() => choosePeople('web', [], 'Rosa'), /not understood/);
  assert.throws(() => choosePeople('web', ['nobody']), /Unknown persona: nobody/);
  assert.throws(() => choosePeople('android', [], 'Rosa: phone'), /Possible/);
});
test('an ordinary form that loads a new page is sent twice, unless its button is switched off', { timeout: 180000 }, async () => {
  const site = (off) => ({ '/': good(`<form action="/book" method="post"${off ? ' onsubmit="b.disabled=true"' : ''}><p><label>Name <input name="n"></label></p><button id="b">Book</button></form>`), '/book': { ...good('<p>Thank you</p>', { title: 'Booked' }), delay: 600 } }), flow = 'fill Name with Anna\nclick Book\nexpect text Thank you';
  const [a, b] = await Promise.all([run(site(false), 'impatient', flow), run(site(true), 'impatient', flow)]);
  has(a, /sends the same request twice .*POST \/book/); assert.equal(problems(b), '');
});
