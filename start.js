// "npm start": the first time it installs what is missing. Then it starts QA Tester and opens it in the browser.
// This file must also run on old versions of Node.js and before anything is installed, so it needs nothing else.
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const NEEDED = 22;
const stop = (text) => { console.error(text); process.exit(1); };
/** Runs a program of Node.js in this folder and shows what it says. */
const run = (name, ...args) => spawnSync(name, args, { cwd: __dirname, stdio: 'inherit', shell: process.platform === 'win32' }).status === 0;

if (Number(process.versions.node.split('.')[0]) < NEEDED) stop(`QA Tester needs Node.js ${NEEDED} or newer. This is ${process.versions.node}. Get the new one from https://nodejs.org, then start again.`);

/** Is a part not there yet, or still there from an older version of QA Tester? */
const json = (...at) => JSON.parse(fs.readFileSync(path.join(__dirname, ...at), 'utf8')), parts = Object.keys(json('package.json').dependencies), wanted = json('package-lock.json').packages;
const missing = () => parts.some((name) => { try { return json('node_modules', name, 'package.json').version !== wanted[`node_modules/${name}`].version; } catch { return true; } });
if (missing()) {
  console.log('First start: installing the parts of QA Tester.');
  if (!run('npm', 'install', '--no-audit', '--no-fund') || missing()) stop('The installation did not work. Check the internet connection, then start again.');
}

const { chromium } = require('playwright'), hasChrome = () => !!process.env.CHROMIUM_PATH || fs.existsSync(chromium.executablePath());
if (!hasChrome()) {
  console.log('First start: downloading Chrome, Firefox and the engine of Safari for the tests. This takes a few minutes.');
  const all = run('npx', 'playwright', 'install');
  if (!hasChrome()) stop('Chrome could not be downloaded. Check the internet connection, then start again.');
  if (!all) console.log('Not every browser could be downloaded. The report says which tests are left out because of this.');
}

if (process.stdout.isTTY && !process.env.CI) process.env.QA_OPEN = '1'; // somebody is sitting there
require('./server');
