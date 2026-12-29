// The set-up page: the file that it writes for GitHub, and the page itself in a real browser.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const YAML = require('yaml');
const { dashboard, tmp } = require('./helpers');
const { workflow, repository, open, FILE } = require('../public/pipeline');
const { plan } = require('../github/plan');
const { PRIVATE } = require('../src/settings');
const { launch } = require('../src/web/browser');

const ACTION = YAML.parse(fs.readFileSync(path.join(__dirname, '..', 'action.yml'), 'utf8'));
const LOGIN = 'open /login\nfill Email with me@example.com\n# fill Password with an-old-one\nfill Password with green leaf 77\nclick Log in';
/** The step of a job that starts the test. */
const step = (job) => job.steps.find((s) => /find-prove-fix/.test(s.uses));
/** What the first step of the action makes of these settings. */
async function planned({ with: settings, env = {} }, when = {}) {
  const dir = tmp(), names = Object.fromEntries(Object.entries(ACTION.inputs).map(([k, v]) => [`QA_${k.toUpperCase().replace(/-/g, '_')}`, String(settings[k] ?? v.default ?? '').replace(/^\$\{\{.*/, '')]));
  fs.writeFileSync(path.join(dir, 'event.json'), JSON.stringify({ repository: { default_branch: 'main', private: true, full_name: 'me/shop' } }));
  try { return await plan({ ...names, ...Object.fromEntries(Object.keys(env).map((n) => [n, 'secret'])), RUNNER_TEMP: dir, GITHUB_REPOSITORY: 'me/shop', GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/main', GITHUB_RUN_ID: '1', GITHUB_RUN_ATTEMPT: '1', GITHUB_EVENT_PATH: path.join(dir, 'event.json'), ...when }); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test('the file for GitHub has everything that was chosen, and the action understands it', async () => {
  const { text, names } = workflow({ branch: 'main', stop: 'major', code: true, live: 'www.my-shop.com', web: { build: 'npm ci\n\nnpm run build -- --mode=test && echo ready', start: 'npm start', address: 'http://localhost:3000', login: LOGIN, journeys: 'test: Buy\nopen /shop\nclick Put in cart: "Tea"' }, app: { build: './gradlew assembleDebug', file: 'app/build/outputs/apk/debug/*.apk', phone: true } }, PRIVATE);
  const { on, jobs, permissions } = YAML.parse(text);
  assert.deepEqual([Object.keys(jobs), names, on.push.branches, permissions], [['website', 'app', 'code', 'live'], ['QA_PASSWORD'], ['main'], { contents: 'read', 'pull-requests': 'write', issues: 'write' }]);
  assert.match(on.schedule[0].cron, /^[1-5]\d 3 \* \* \*$/); assert.equal(on.workflow_dispatch.inputs.accept.type, 'boolean');
  // Only settings that the action has, and each job fits what it tests.
  for (const [name, job] of Object.entries(jobs)) for (const k of Object.keys(step(job).with)) assert.ok(k in ACTION.inputs, `${name}: ${k}`);
  assert.deepEqual(jobs.website.steps.map((s) => s.run || s.uses), ['actions/checkout@v7', 'npm ci', 'npm run build -- --mode=test && echo ready', 'Monishraj50/find-prove-fix@main']);
  assert.deepEqual([step(jobs.website).env, step(jobs.website).with.login], [{ QA_PASSWORD: '${{ secrets.QA_PASSWORD }}' }, 'open /login\nfill Email with me@example.com\nfill Password with $QA_PASSWORD\nclick Log in\n']);
  assert.equal(step(jobs.website).with.journeys, 'test: Buy\nopen /shop\nclick Put in cart: "Tea"\n');
  assert.equal(step(jobs.app).with.phone, 'yes', 'YAML must not read it as something else');
  // At night the live site is tested, and not the copy. By hand, everything is.
  assert.deepEqual([jobs.website.if, jobs.live.if, jobs.live.steps.length], ["github.event_name != 'schedule'", "github.event_name == 'schedule' || github.event_name == 'workflow_dispatch'", 1]);

  const [web, live, code] = [await planned(step(jobs.website)), await planned(step(jobs.live), { GITHUB_EVENT_NAME: 'schedule' }), await planned(step(jobs.code))];
  assert.deepEqual([web.kind, web.name, web.start, web.level, web.when, live.kind, live.name, live.when, code.kind], ['web', 'shop', 'npm start', 'major', 'push', 'web', 'Live website', 'night', 'code']);
});

test('a password never gets into the file, and one password has one name', () => {
  const { text, names } = workflow({ web: { login: `${LOGIN}\nfill PIN with 4711\nlogin: Zoë B.\nfill Contraseña with rot-1\nlogin: Admin\nfill Password with rot-2`, journeys: 'test: New password\nfill Password with green leaf 77\n  Fill New password with blue$LEAF\r\nfill Card number with $CARD\nfill Name with $NAME_OF_USER\nfill Email with a$RANDOM@example.com\nfill Token with $RANDOM' } }, PRIVATE);
  for (const secret of ['green', 'an-old-one', '4711', 'blue', 'rot-']) assert.ok(!text.includes(secret), secret);
  assert.deepEqual(names, ['QA_PASSWORD', 'QA_PIN', 'QA_ZOE_B_CONTRASENA', 'QA_ADMIN_PASSWORD', 'QA_NEW_PASSWORD', 'CARD', 'NAME_OF_USER']);
  assert.deepEqual(workflow({ web: { login: 'fill Password with one\nfill Password with two\nfill пароль (token) with three' } }, PRIVATE).names, ['QA_PASSWORD', 'QA_PASSWORD_2', 'QA_TOKEN']);
  const { with: w, env } = step(YAML.parse(text).jobs.website);
  assert.equal(w.journeys, 'test: New password\nfill Password with $QA_PASSWORD\n  Fill New password with $QA_NEW_PASSWORD\nfill Card number with $CARD\nfill Name with $NAME_OF_USER\nfill Email with a$RANDOM@example.com\nfill Token with $RANDOM\n');
  assert.deepEqual(Object.keys(env), names);
});

test('the login of a protected server does not get into the file either', async () => {
  const { text, names } = workflow({ web: { address: 'https://mia:green%2Fleaf%2077@test.my-shop.com/start', login: 'fill Password with green/leaf 77\nfill PIN with 4711' }, live: 'k-9988@www.my-shop.com', stop: 'never' }, PRIVATE), { website, live } = YAML.parse(text).jobs;
  assert.deepEqual([step(website).with.target, step(live).with.target, names], ['https://mia:$QA_SERVER_PASSWORD@test.my-shop.com/start', '$QA_SERVER_KEY@www.my-shop.com', ['QA_SERVER_PASSWORD', 'QA_PIN', 'QA_SERVER_KEY']], 'the same password has the same name');
  assert.deepEqual([Object.keys(step(website).env), Object.keys(step(live).env)], [['QA_SERVER_PASSWORD', 'QA_PIN'], ['QA_SERVER_KEY']]);
  assert.ok(!/green|leaf|4711|9988/.test(text));
  assert.equal((await planned(step(website))).target, 'https://mia:$QA_SERVER_PASSWORD@test.my-shop.com/start');
  const step2 = workflow({ web: { journeys: 'test: Look\nopen https://mia:x-9988@admin.my-shop.com/orders\nopen /a@b\nexpect text Orders' } }, PRIVATE), { with: w, env } = step(YAML.parse(step2.text).jobs.website);
  assert.deepEqual([w.journeys, env], ['test: Look\nopen https://mia:$QA_SERVER_PASSWORD@admin.my-shop.com/orders\nopen /a@b\nexpect text Orders\n', { QA_SERVER_PASSWORD: '${{ secrets.QA_SERVER_PASSWORD }}' }]);
  const keys = (address) => { const { text: file, names: saved } = workflow({ live: address }, PRIVATE); return [step(YAML.parse(file).jobs.live).with.target, saved]; };
  assert.deepEqual(keys('https://key-5511:@api.my-shop.com'), ['https://$QA_SERVER_KEY:@api.my-shop.com', ['QA_SERVER_KEY']], 'some services want a key as the name');
  assert.deepEqual(keys('https://key-5511:x@api.my-shop.com'), ['https://$QA_SERVER_KEY:$QA_SERVER_PASSWORD@api.my-shop.com', ['QA_SERVER_KEY', 'QA_SERVER_PASSWORD']]);
  const own = workflow({ web: { address: 'https://$WHO:$SHOP@test.my-shop.com/?mail=a@b.example' } }, PRIVATE);
  assert.deepEqual([step(YAML.parse(own.text).jobs.website).with.target, own.names], ['https://$WHO:$SHOP@test.my-shop.com/?mail=a@b.example', ['WHO', 'SHOP']]);
});

test('words that YAML could take for something else stay as they are', () => {
  const odd = ['yes', '3.10', '*.apk', "it's: here", '# not a note', '"quoted"', '{a: b}', '- x', '!x', 'a, b', '1e3', '0x10', '~', 'null'];
  for (const word of odd) {
    const { jobs, on } = YAML.parse(workflow({ branch: word, web: { build: word, start: word, address: word }, app: { file: word }, code: true, live: word }).text), web = jobs.website;
    assert.deepEqual([on.push.branches, web.steps[1].run, step(web).with.start, step(web).with.target, step(jobs.app).with.target, step(jobs.live).with.target], [[word], word, word, word, word, word]);
  }
  assert.deepEqual(Object.keys(YAML.parse(workflow({ code: true }).text).jobs), ['code']);
});

test('the address of a repository is understood however it is written', () => {
  for (const text of ['me/shop', ' https://github.com/me/shop ', 'http://www.github.com/me/shop.git', 'github.com/me/shop/tree/main/src', 'git@github.com:me/shop.git', 'https://github.com/me/shop?tab=readme', 'https://github.com/me/shop#readme']) assert.equal(repository(text), 'me/shop', text);
  for (const text of ['', 'shop', 'https://gitlab.com/me/shop', 'https://evil.example/github.com/me/shop', 'me/shop" onclick="x']) assert.equal(repository(text), '', text);
  const { address, full } = open('me/shop', 'release/1.0', 'a: b & c\n');
  assert.deepEqual([address, full], [`https://github.com/me/shop/new/release/1.0?filename=${encodeURIComponent(FILE)}&value=a%3A%20b%20%26%20c%0A`, true]);
  assert.deepEqual(open('me/shop', '', 'x'.repeat(9000)), { address: `https://github.com/me/shop/new/main?filename=${encodeURIComponent(FILE)}`, full: false }, 'too long for an address');
});

test('the README shows the file that the page writes, names every setting of the action, and its examples work', () => {
  const [, part] = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8').match(/\n## In a pipeline on GitHub\n([^]*?)\n## /), [, shown] = part.match(/```yaml\n([^]*?)```/), { website, live } = YAML.parse(shown).jobs, { start, target, login } = step(website).with;
  assert.equal(shown, workflow({ web: { build: website.steps[1].run, start, address: target, login }, live: step(live).with.target }, PRIVATE).text);
  assert.deepEqual(Object.keys(ACTION.inputs).filter((k) => !new RegExp(`\\|[^|]*\`${k}\`[^|]*\\|`).test(part)), []);
  const examples = [...part.matchAll(/```yaml\n([^]*?)```/g)].map(([, text]) => YAML.parse(text)), uses = examples.flatMap((e) => (e.jobs ? Object.values(e.jobs).flatMap((j) => j.steps) : e)).filter((s) => /find-prove-fix/.test(s.uses));
  assert.equal(uses.length, 4); for (const s of uses) assert.deepEqual(Object.keys(s.with).filter((k) => !ACTION.inputs[k]), []);
  const release = examples.find((e) => e.on?.push?.tags); assert.equal(release.jobs.publish.needs, 'test', 'the release waits for the test');
});

test('the page writes the file while somebody chooses, and shows no password in it', { timeout: 180000 }, async () => {
  const browser = await launch();
  try {
    await dashboard(async ({ base }) => {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] }), p = await context.newPage(), bad = [];
      p.on('pageerror', (e) => bad.push(e.message)); p.on('console', (m) => m.type() === 'error' && bad.push(m.text())); p.setDefaultTimeout(10000);
      const file = () => p.locator('#file-text span').allTextContents().then((l) => l.join('\n')), steps = () => p.locator('#auto-steps li').allTextContents(), jobs = async () => Object.keys(YAML.parse(await file()).jobs || {});
      // What was written for a test here is taken over.
      await p.goto(base); await p.click('#more>summary'); await p.fill('#login', LOGIN);
      await p.click('.bar a[href="#automatic"]'); await p.waitForSelector('#automatic:visible');
      const current = () => p.locator('.bar [aria-current]').allTextContents(); assert.deepEqual(await current(), ['Automatic']);
      assert.equal(await p.inputValue('#web-login'), LOGIN); assert.deepEqual(await jobs(), ['website', 'code']);
      assert.ok(!(await file()).includes('green')); assert.equal(await p.locator('#to-github').isVisible(), false, 'nobody knows yet where to open it');
      assert.match((await steps()).join('\n'), /Settings, Secrets and variables, Actions, with the name QA_PASSWORD[^]*\.github\/workflows\/qa-tester\.yml/);

      await p.fill('#repository', 'https://github.com/me/shop'); await p.fill('#branch', 'trunk');
      const link = new URL(await p.getAttribute('#to-github', 'href'));
      assert.deepEqual([link.origin + link.pathname, link.searchParams.get('filename'), link.searchParams.get('value').trimEnd()], ['https://github.com/me/shop/new/trunk', FILE, await file()]);
      assert.equal(await p.getAttribute('#auto-steps a', 'href'), 'https://github.com/me/shop/settings/secrets/actions/new');
      const lock = async () => (await p.locator('#lock').isVisible()) && p.textContent('#checks');
      assert.equal(await lock(), 'the names Website and Source code');

      await p.check('#has-app'); await p.check('#has-live'); assert.deepEqual(await jobs(), ['website', 'app', 'code'], 'an address is still missing');
      await p.fill('#live-address', 'https://www.my-shop.com'); await p.uncheck('#has-code'); assert.deepEqual(await jobs(), ['website', 'app', 'live']);
      await p.uncheck('#has-web'); assert.equal(await p.locator('#web-start').isVisible(), false); assert.deepEqual([await jobs(), (await steps()).length], [['app', 'live'], 2]);
      assert.equal(await lock(), 'the name Android app', 'the live website is not tested with a change');
      await p.selectOption('#level', 'never'); assert.match(await file(), /stop-at: never/); assert.equal(await lock(), false, 'nothing gets red');
      await p.click('#copy-file'); await p.waitForFunction(() => document.getElementById('copy-file').textContent.trim() === 'Copied');
      assert.equal((await p.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n').trimEnd(), await file()); // Windows writes the ends of lines in its own way

      await p.uncheck('#has-app'); await p.uncheck('#has-live');
      assert.deepEqual([await steps(), await p.isDisabled('#copy-file'), await p.locator('#to-github').isVisible()], [['Choose what is in your repository.'], true, false]);
      await p.check('#has-web'); await p.check('#has-app'); await p.click('#inside>summary').catch(() => {});
      for (const width of [1280, 1000, 700, 390]) {
        await p.setViewportSize({ width, height: 900 });
        const [wide, small] = await p.evaluate(() => [document.documentElement.scrollWidth > innerWidth, [...document.querySelectorAll('#automatic :is(button,a.button,select,input:not([type=checkbox]),label:has(>input[type=checkbox]))')].filter((e) => e.checkVisibility() && e.getBoundingClientRect().height < 40).map((e) => e.id || e.textContent.trim())]);
        assert.deepEqual([wide, small], [false, []], `at ${width}`);
        const file = await p.locator('#file-text').boundingBox(); assert.ok(file.height > 300, `the file can be read at ${width}`);
      }
      await p.click('.bar a[href="#start"]'); await p.waitForSelector('#start:visible'); assert.equal(await p.locator('#automatic').isVisible(), false); assert.deepEqual(await current(), ['New test']);
      assert.deepEqual(bad, []);
    });
  } finally { await browser.close(); }
});
