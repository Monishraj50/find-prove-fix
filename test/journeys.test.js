// User journeys and login. These steps are written by the user, so they really submit data.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const { good, check, has, show, tmp } = require('./helpers');
const { parseFlows } = require('../src/web/journeys');
const { sentence } = require('../src/steps');

const login = { '/': good('<form action="/in" method="post"><label>User <input name="u"></label><label>Password <input name="p" type="password"></label><label>Color <select name="c"><option>Red<option>Blue</select></label><label><input type="checkbox" name="t"> Terms</label><button>Log in</button></form>'), '/in': { ...good('<p>Welcome back</p><p><a href="/home">Home</a></p>'), headers: { 'set-cookie': 'id=7; HttpOnly' } }, '/home': (q) => (/id=7/.test(q.headers.cookie || '') ? good('<p>Your orders</p><p><a href="/inside">Inside</a></p>', { title: 'Home' }) : good('<p>Please log in</p>', { title: 'Login' })), '/inside': good('<button onclick="secretBug()">Try me</button>', { title: 'Inside' }) };
test('journeys: every kind of step works, failures are explained, passwords stay secret', async () => {
  const keep = tmp();
  const r = await check(login, { only: ['journeys'], env: { PW: 'hunter2secret' }, patience: 2000, flows: 'test: ok\nfill User with bob\nfill Password with $PW\nchoose Blue in Color\ncheck Terms\nuncheck Terms\ncheck Terms\nclick Log in\nexpect text Welcome back\nexpect no text Error\nexpect url /in\nexpect title Good\nwait 1\npress Tab\nopen /home\nexpect text Your orders\ntest: bad\nfill Password with visible-secret\nclick Log in\nexpect text Goodbye\ntest: lost\nclick Nowhere' }, { keep });
  assert.deepEqual(r.flows.map((f) => f.passed), [true, false, false], JSON.stringify(r.flows));
  has(r, /journeys: User journey fails: bad At "expect text Goodbye": The text "Goodbye" did not appear/, /fails: lost At "click Nowhere": "Nowhere" was not found/);
  assert.ok(!/hunter2secret|visible-secret/.test(JSON.stringify(r)), 'passwords must not be in the report');
  assert.equal(r.flows[0].steps.length, 15);
  const dir = `${keep}/${fs.readdirSync(keep)[0]}`;
  assert.ok(r.flows[0].video && fs.statSync(`${dir}/${r.flows[0].video}`).size > 1000, 'a video is recorded');
});
test('a step that fails on an error page names this page', async () => {
  const r = await check({ '/': good('<p><a href="/broken">Cactus</a> <a href="/gone">Fern</a> <a href="/shut">Palm</a> <a href="/fine">Lily</a></p>'), '/broken': { status: 500, body: 'Internal Server Error', headers: { 'content-type': 'text/plain' } }, '/gone': { ...good('<p>Sorry</p>'), status: 404 }, '/shut': { ...good('<p>Sorry</p>'), status: 403 }, '/fine': good('<p>Lily</p>') }, { only: ['journeys'], patience: 1200, flows: ['Cactus', 'Fern', 'Palm', 'Lily'].map((x) => `test: ${x}\nclick ${x}\nclick Put in cart`).join('\n') });
  assert.deepEqual(r.flows.map((f) => f.error), ['"Put in cart" was not found. The page /broken has a server error (HTTP 500)', '"Put in cart" was not found. The page /gone does not exist (HTTP 404)', '"Put in cart" was not found. The page /shut was refused (HTTP 403)', '"Put in cart" was not found']);
});
test('a journey starts as soon as the page can be used, and says in plain words why a page did not open', async () => {
  const r = await check({
    '/': good('<p>Welcome</p><img src="/picture" alt="A cup" width="40" height="40">'), '/picture': { delay: 5000, type: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' },
    '/late': { ...good('<p>Here it is</p>'), delay: 1600 }, '/none': () => new Promise(() => {}), '/cut': (q) => { q.socket.destroy(); return ''; },
  }, { only: ['journeys'], patience: 1000, flows: 'test: Slow\nexpect text Welcome\nopen /late\nexpect text Here it is\ntest: Silent\nopen /none\ntest: Cut\nopen /cut' });
  assert.deepEqual(r.flows.map((f) => [f.passed, f.error]), [[true, undefined], [false, 'The page did not open in time'], [false, 'The server does not answer (net::ERR_EMPTY_RESPONSE)']]);
});
test('the next step waits for what the click before it has called', async () => {
  const later = (r) => new Promise((done) => { setTimeout(done, 500, r); }), steps = (last) => `open /\nclick Log in\n${last}\nexpect text Hello mia`;
  const r = await check({
    '/': good(`<p>Welcome</p><p><a href="/account">Account</a></p><button type="button" onclick="fetch('/login', { method: 'POST' }).then(() => { location.href = '/home' })">Log in</button>`), '/home': good('<p>Your start page</p><p><a href="/account">Account</a></p>'),
    '/login': () => later({ headers: { 'set-cookie': 'who=mia; Path=/' }, body: 'ok' }), '/account': (q) => good(/who=mia/.test(q.headers.cookie) ? '<p>Hello mia</p>' : '<p>Please log in</p>'),
  }, { only: ['journeys'], flows: `test: By address\n${steps('open /account')}\n\ntest: By link\n${steps('click Account')}` });
  assert.deepEqual(r.flows.map((f) => [f.name, f.passed]), [['By address', true], ['By link', true]], show(r.pages[0].issues));
});
test('login steps open the pages behind the login for all tests', async () => {
  const r = await check(login, { only: ['functional', 'clicking'], login: 'open /\nfill User with bob\nfill Password with x\nclick Log in\nexpect text Welcome' }, { start: '/home' });
  has(r, /script error "Try me": secretBug/);
  has(await check(login, { only: ['functional'], patience: 2000, login: 'click Sign in now' }), /Login steps failed At "click Sign in now"/);
});
/** A browser that draws nothing for a while when the page writes "stop 2500" into its console. Its script goes on. That is how a computer at its limit looks. */
async function withStops(job) {
  const { chromium } = require('playwright'), launch = chromium.launch.bind(chromium);
  chromium.launch = async (...a) => {
    const browser = await launch(...a), open = browser.newContext.bind(browser);
    browser.newContext = async (o) => {
      const ctx = await open(o);
      ctx.on('page', (p) => p.on('console', async (m) => {
        const [, ms] = m.text().match(/^stop (\d+)$/) || []; if (!ms) return;
        const cdp = await ctx.newCDPSession(p), time = (policy) => cdp.send('Emulation.setVirtualTimePolicy', { policy }).catch(() => {});
        await time('pause'); setTimeout(time, +ms, 'advance').unref();
      }));
      return ctx;
    };
    return browser;
  };
  try { return await job(); } finally { delete chromium.launch; }
}
test('when the computer is at its limit and draws nothing for a while, the page is not blamed', async () => {
  const stop = (ms) => `console.log('stop ${ms}')`, form = (ms) => good(`<label>User <input oninput="${stop(ms)}"></label><label><input type="checkbox" onchange="${stop(ms)}"> Terms</label><button onclick="this.after('Welcome')">Log in</button>`), flows = 'test: In\nfill User with bob\nwait 1\ncheck Terms\nwait 1\nclick Log in\nexpect text Welcome';
  const run = (ms) => check({ '/': form(ms) }, { only: ['journeys'], patience: 1000, flows });
  const [short, long, busy, all] = await withStops(() => Promise.all([
    run(3500), run(60000),
    check({ '/': good(`<label>User <input oninput="setTimeout(() => { const end = Date.now() + 7000; while (Date.now() < end); }, 100)"></label><button>Log in</button>`) }, { only: ['journeys'], patience: 1000, flows: 'test: In\nfill User with bob\nwait 1\nclick Log in' }),
    check({ '/': good(`<button onclick="this.after('!');${stop(4000)}">One</button><p><button onclick="this.after('!')">Two</button></p>`) }, { only: ['clicking'] }),
  ]));
  assert.deepEqual([short.flows[0].passed, short.flows[0].error], [true, undefined], 'it waits until the browser draws again');
  assert.equal(long.flows[0].error, '"Terms" could not be used, because the browser drew the page too slowly. This computer may be at its limit, or the page is very heavy');
  assert.match(busy.flows[0].error, /^The page (did not react in time|does not react any more)$/); // a page whose own script is busy is something else
  assert.equal(show(all.pages[0].issues.filter((i) => i.method === 'clicking' && i.severity !== 'info')), ''); assert.deepEqual(all.pages[0].actions.map((a) => [a.label, a.result]), [['One', 'works'], ['Two', 'works']]); // times mean nothing here: stopping the drawing mixes up the clocks of the page
});
test('a slow reaction to a click is blamed on the page only when the computer draws an empty page quickly', async () => {
  const run = () => check({ '/': good(`<button onclick="const end = Date.now() + 1200; while (Date.now() < end); this.after('!')">Show</button>`) }, { only: ['clicking', 'speed'] }), of = (r, title) => r.pages[0].issues.filter((i) => title.test(i.title)).map((i) => i.severity);
  const { chromium } = require('playwright'), launch = chromium.launch.bind(chromium), usual = await run();
  chromium.launch = async (...a) => { const browser = await launch(...a), open = browser.newContext.bind(browser); browser.newContext = async (o) => { const ctx = await open(o); await ctx.addInitScript(() => { const draw = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (f) => setTimeout(() => draw(f), 200); }); return ctx; }; return browser; };
  try {
    const slow = await run();
    assert.deepEqual([usual, slow].map((r) => [of(r, /^Slow reaction to a click/), of(r, /^Reactions to clicks could not be timed/)]), [[['major'], []], [[], ['info']]]);
  } finally { delete chromium.launch; }
});
test('a button that opens a slow page was pressed all the same, and the page gets its own time to open', async () => {
  const after = (ms) => () => new Promise((done) => { setTimeout(done, ms, good('<p>Welcome</p>')); });
  const run = (ms, more) => check({ '/': good('<form action="/in"><button>Log in</button></form><button onclick="location.href=\'/in?x\'">More</button>'), '/in': after(ms) }, { maxPages: 1, flows: 'test: In\nclick Log in\nexpect text Welcome', ...more });
  const [soon, late] = await Promise.all([run(3500, { only: ['journeys'], patience: 3000 }), run(7000, { only: ['journeys', 'clicking'], patience: 1500 })]);
  assert.deepEqual([soon.flows[0].passed, soon.flows[0].error], [true, undefined]);
  assert.equal(late.flows[0].error, '"Log in" was pressed, but the next page did not open in time');
  assert.deepEqual(late.pages[0].actions.filter((a) => a.label === 'More').map((a) => a.result), ['works']); assert.equal(show(late.pages[0].issues.filter((i) => i.method === 'clicking' && i.severity !== 'info')), '');
});
test('a journey with an unknown step is refused with its line number', () => {
  assert.throws(() => parseFlows('open /\ndance'), /line 2.*Use for example/);
});
test('written steps become plain sentences for the report', () => {
  const [{ steps }] = parseFlows('open /shop\nfill Email with a@b.com\nfill Name with Bo Smith\nfill Password with green\nchoose Blue in Color\ncheck Terms\nuncheck News\nclick Log in\npress Enter\nwait 1\nexpect text Welcome\nexpect no text Error\nexpect url /home\nexpect title Shop');
  assert.deepEqual(steps.map((s) => sentence(s)), ['Open /shop', 'Type a@b.com into "Email"', 'Type "Bo Smith" into "Name"', 'Type •••• into "Password"', 'Choose "Blue" in "Color"', 'Tick "Terms"', 'Take away the tick from "News"', 'Click "Log in"', 'Press Enter', 'Wait 1 second', 'Look for the text "Welcome"', 'Check that the text "Error" is not there', 'Check that the address contains /home', 'Check that the title contains "Shop"']);
  assert.deepEqual([sentence(steps[7], true), sentence({ action: 'press', target: 'back' }, true)], ['Tap "Log in"', 'Go back']);
});
