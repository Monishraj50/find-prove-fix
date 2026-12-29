// "npm start" on a computer where nothing is installed yet. npm and npx are stand-ins here, so nothing is downloaded.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { tmp } = require('./helpers');

/** A folder with start.js, a small server and stand-ins for npm and npx. works: what they really install. */
function folder({ npm = true, npx = true } = {}) {
  const dir = fs.realpathSync(tmp()), at = (f) => path.join(dir, f), put = (f, text, mode) => { fs.mkdirSync(path.dirname(at(f)), { recursive: true }); fs.writeFileSync(at(f), text, { mode }); };
  fs.copyFileSync(path.join(__dirname, '../start.js'), at('start.js'));
  put('package.json', JSON.stringify({ dependencies: { playwright: '1.2.3' } }));
  put('package-lock.json', JSON.stringify({ packages: { 'node_modules/playwright': { version: '1.2.3' } } }));
  put('server.js', "console.log('the server runs')");
  put('bin/npm', `#!/bin/sh\necho "npm $*"\n${npm ? `mkdir -p node_modules/playwright; echo '{"version":"1.2.3"}' > node_modules/playwright/package.json; echo 'exports.chromium = { executablePath: () => "${at('chrome')}" }' > node_modules/playwright/index.js` : 'exit 1'}\n`, 0o755);
  put('bin/npx', `#!/bin/sh\necho "npx $*"\n${npx ? `touch '${at('chrome')}'` : ''}\n${npx === 'only Chrome' || !npx ? 'exit 1' : ''}\n`, 0o755);
  const start = (more = [], env = {}) => { const r = spawnSync(process.execPath, [...more, at('start.js')], { encoding: 'utf8', cwd: '/', env: { PATH: `${at('bin')}:/usr/bin:/bin`, ...env } }); return { code: r.status, says: r.stdout + r.stderr }; };
  return { at, put, start };
}

test('the first start installs what is missing, the second one just starts', { skip: process.platform === 'win32' }, () => {
  const { put, start } = folder(), first = start();
  assert.equal(first.code, 0, first.says); assert.match(first.says, /First start: installing.*\nnpm install --no-audit --no-fund\nFirst start: downloading Chrome.*\nnpx playwright install\nthe server runs/);
  assert.equal(start().says, 'the server runs\n');
  put('node_modules/playwright/package.json', '{"version":"1.0.0"}');
  assert.match(start().says, /^First start: installing.*\nnpm install.*\nthe server runs\n$/, 'a newer QA Tester in the same folder brings newer parts');
});
test('when something cannot be installed, the start says what to do', { skip: process.platform === 'win32' }, () => {
  const offline = folder({ npm: false }).start(); assert.equal(offline.code, 1); assert.match(offline.says, /The installation did not work\. Check the internet connection, then start again\.$/m); assert.doesNotMatch(offline.says, /the server runs/);
  const without = folder({ npx: false }).start(); assert.equal(without.code, 1); assert.match(without.says, /Chrome could not be downloaded/); assert.doesNotMatch(without.says, /the server runs/);
  const partly = folder({ npx: 'only Chrome' }).start(); assert.equal(partly.code, 0); assert.match(partly.says, /Not every browser could be downloaded\..*\nthe server runs/);
  const { put, at, start } = folder(); put('old.js', "Object.defineProperty(process, 'versions', { value: { ...process.versions, node: '18.20.1' } });");
  const old = start(['-r', at('old.js')]); assert.equal(old.code, 1); assert.match(old.says, /^QA Tester needs Node\.js 22 or newer\. This is 18\.20\.1\. Get the new one from https:\/\/nodejs\.org, then start again\.$/m); assert.doesNotMatch(old.says, /npm install/);
});
