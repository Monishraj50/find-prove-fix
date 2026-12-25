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
test('a journey with an unknown step is refused with its line number', () => {
  assert.throws(() => parseFlows('open /\ndance'), /line 2.*Use for example/);
});
test('written steps become plain sentences for the report', () => {
  const [{ steps }] = parseFlows('open /shop\nfill Email with a@b.com\nfill Name with Bo Smith\nfill Password with green\nchoose Blue in Color\ncheck Terms\nuncheck News\nclick Log in\npress Enter\nwait 1\nexpect text Welcome\nexpect no text Error\nexpect url /home\nexpect title Shop');
  assert.deepEqual(steps.map((s) => sentence(s)), ['Open /shop', 'Type a@b.com into "Email"', 'Type "Bo Smith" into "Name"', 'Type •••• into "Password"', 'Choose "Blue" in "Color"', 'Tick "Terms"', 'Take away the tick from "News"', 'Click "Log in"', 'Press Enter', 'Wait 1 second', 'Look for the text "Welcome"', 'Check that the text "Error" is not there', 'Check that the address contains /home', 'Check that the title contains "Shop"']);
  assert.deepEqual([sentence(steps[7], true), sentence({ action: 'press', target: 'back' }, true)], ['Tap "Log in"', 'Go back']);
});
