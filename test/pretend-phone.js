// A phone that does not exist (fake-adb.js), for the tests on a connected phone. The real thing needs a phone or an emulator.
const fs = require('fs');
const path = require('path');
const { find, show, tmp } = require('./helpers');
const { runAppTest } = require('../src/apps');

const JOURNEY = 'test: Log in\nfill Email with bo@example.com\nfill Password with abc\nclick Log in\nexpect text Welcome bo@example.com\ncheck Newsletter\npress back\nclick Products\nclick Hat\nexpect text 20 euros\nexpect no text Umbrella\npress back\nclick Umbrella\nexpect text umbrella\npress back\nclick Red shoes';
async function phone(app, { mode = '', installed, ...opts } = {}) {
  const memory = `${tmp()}/phone.json`, dir = tmp();
  if (installed) fs.writeFileSync(memory, JSON.stringify({ log: [], set: {}, installed: true, t: 0, history: [], leaked: 1 }));
  Object.assign(process.env, { ADB_PATH: path.join(__dirname, 'fake-adb.js'), FAKE_PHONE: memory, FAKE_APP: app, FAKE_MODE: mode, QA_PHONE_PACE: '0.04' });
  const { report } = await runAppTest(path.join(__dirname, 'apps/shop.apk'), { phone: true, seed: 7, outDir: dir, ...(!opts.only && !opts.everything && { skip: ['personas'] }), ...opts });
  return { ...report, dir, phone: JSON.parse(fs.readFileSync(memory, 'utf8')), note: (id) => report.methods.find((m) => m.id === id).note };
}
const onPhone = (r) => show(find(r, /./).filter((i) => i.device && i.severity !== 'info'));
module.exports = { JOURNEY, phone, onPhone };
