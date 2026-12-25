// "Test again" fills in everything as it was. A password must never be written down for that.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { good, serve, wait, tmp } = require('./helpers');
const { keep } = require('../src/settings');
const { parseFlows } = require('../src/web/journeys');
const { parseApiList } = require('../src/web/api');
const { launch } = require('../src/web/browser');

test('passwords and keys are left out, and everything else is kept', () => {
  const s = keep({
    quick: false, only: undefined, maxPages: 5, openapi: '', phone: 'abc', outDir: '/tmp/x', env: { A: 1 },
    login: 'login: Mia\nopen /account\nfill User with mia\nfill Password with green leaf 77\n  Fill Neues Passwort with a$b\nfill PIN with $SHOP_PIN\nclick Log in',
    api: 'header Authorization: Bearer abc123\nheader X-Api-Key: $KEY\nheader Accept: text/html\nPOST /login {"user": "mia", "password": "a\\"b", "pin": 1234, "remember": true} -> 200 has ok\nGET /orders -> 200',
  });
  assert.deepEqual(Object.keys(s), ['quick', 'maxPages', 'login', 'api']);
  assert.equal(s.login, 'login: Mia\nopen /account\nfill User with mia\nfill Password with ???\n  Fill Neues Passwort with ???\nfill PIN with $SHOP_PIN\nclick Log in');
  assert.equal(s.api, 'header Authorization: ???\nheader X-Api-Key: $KEY\nheader Accept: text/html\nPOST /login {"user": "mia", "password": "???", "pin": "???", "remember": true} -> 200 has ok\nGET /orders -> 200');
});

test('a run does not start while a password is missing', () => {
  assert.throws(() => parseFlows('fill User with mia\nfill Password with ???'), /line 2: write the password again/);
  assert.throws(() => parseFlows('fill Password with ••••'), /write the password again/); // copied from a report
  assert.throws(() => parseApiList('header Authorization: ???\nGET /x -> 200'), /API line 1: write the password again/);
  assert.throws(() => parseApiList('POST /login {"password": "???"} -> 200'), /API line 1: write the password again/);
  assert.equal(parseFlows('fill Question with What???')[0].steps[0].value, 'What???');
});

test('"Test again" in the dashboard', { timeout: 120000 }, async () => {
  const site = await serve({ '/': good('<a href="/account">Account</a>'), '/account': good('<form><label>User <input name="u"></label><label>Password <input type="password" name="p"></label><button>Log in</button></form>') });
  const port = 3800 + Math.floor(Math.random() * 90), dir = tmp(), program = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: port, QA_REPORTS: dir } }), browser = await launch();
  try {
    const base = `http://localhost:${port}`, p = await browser.newPage(), bad = [];
    p.on('pageerror', (e) => bad.push(e.message)); p.setDefaultTimeout(15000);
    for (let i = 0; i < 60 && !(await fetch(base).catch(() => 0)); i++) await wait(100);
    await p.goto(base);
    const login = `open /account\nfill User with mia\nfill Password with green-leaf-77\nclick Log in`, now = () => p.evaluate(() => { const v = (id) => document.getElementById(id).value, on = (q) => [...document.querySelectorAll(q)].filter((i) => i.checked).map((i) => i.value); return { address: v('address'), login: v('login'), flows: v('flows'), pages: v('most-pages'), depth: on('[name=depth]')[0], tests: [...document.querySelectorAll('[data-test]')].filter((i) => i.checked).map((i) => i.dataset.test).sort(), screens: on('#screens input'), people: on('#crowd input'), again: document.getElementById('again').checked }; });
    await p.fill('#address', site.url); await p.click('#more > summary'); await p.fill('#login', login); await p.fill('#flows', 'open /\nexpect text Account'); await p.fill('#most-pages', '3'); await p.uncheck('#screens [value=tablet]'); await p.uncheck('#crowd [value=blind]'); await p.uncheck('#again');
    await p.check('[name=depth][value=own]', { force: true }); await p.click('#nothing'); await p.check('[data-test=seo]'); await p.check('[data-test=journeys]');
    const before = await now();
    await p.click('#go'); await p.waitForURL(/#report-/, { timeout: 60000 });
    // On the same page nothing has to be written again, also when something else was filled in since then.
    await p.waitForSelector('#test-again'); const report = p.url();
    await p.evaluate(() => { location.hash = 'start'; }); await p.waitForSelector('#address:visible'); await p.fill('#login', 'open /other'); await p.fill('#address', 'http://localhost:1'); await p.check('[name=depth][value=quick]', { force: true });
    await p.goto(report); await p.click('#test-again'); await p.waitForSelector('#address:visible');
    assert.deepEqual(await now(), before);
    // After the page was closed, only the password is missing.
    await p.reload(); await p.goto(report); await p.reload(); await p.click('#test-again'); await p.waitForSelector('#address:visible');
    assert.deepEqual(await now(), { ...before, login: login.replace('green-leaf-77', '???') });
    assert.match(await p.textContent('#news'), /filled in as before, except the password/);
    await p.click('#go');
    assert.deepEqual(await p.evaluate(() => { const a = document.activeElement; return [a.id, a.value.slice(a.selectionStart, a.selectionEnd), document.getElementById('more').open]; }), ['login', '???', true]);
    await p.keyboard.type('green-leaf-77'); await p.click('#go'); await p.waitForURL((u) => /#report-/.test(u.href) && u.href !== report, { timeout: 60000 });
    assert.deepEqual(bad, []);
    const files = fs.readdirSync(dir, { recursive: true }).filter((f) => /\.(json|html|csv|xml)$/.test(f));
    assert.ok(files.length >= 8); for (const f of files) assert.ok(!fs.readFileSync(path.join(dir, f), 'utf8').includes('green-leaf-77'), f);
  } finally { await browser.close(); program.kill('SIGTERM'); await new Promise((r) => { program.on('close', r); setTimeout(r, 3000); }); await site.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
