// One door to all tests: finds out what was given and starts the right one.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { reportsFolder } = require('./finish');

/** check() finds wrong settings before anything starts. run() gives { report, outDir }. */
const TESTS = {
  web: { check: (t, o) => require('./web').prepare(t, o), run: (t, o) => require('./web').runTest(t, o) },
  app: { check: (t, o) => require('./apps').prepareApp(t, o), run: (t, o) => require('./apps').runAppTest(t, o) },
  code: { check: (t, o) => require('./code').prepareCode(t, o), run: (t, o) => require('./code').runCodeTest(t, o) },
};
const APP_FILE = /\.(apk|aab|apks|xapk|ipa)$/i;
const withHome = (p) => String(p || '').trim().replace(/^~(?=$|[\\/])/, os.homedir());

/** What somebody typed on the command line: a website, an app file or a folder with source code. */
function kindOf(target) {
  if (/^https?:\/\//i.test(target)) return 'web';
  const file = withHome(target);
  if (fs.existsSync(file)) return fs.statSync(file).isDirectory() ? 'code' : 'app';
  if (APP_FILE.test(target)) return 'app';
  return /^[.~\\/]|^[a-z]:\\/i.test(target) ? 'code' : 'web';
}

module.exports = { TESTS, APP_FILE, kindOf, withHome, reportsFolder };
