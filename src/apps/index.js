// Tests an Android or iPhone app: first the file, then (Android) on a connected phone.
const fs = require('fs');
const path = require('path');
const { METHODS, choose, planned } = require('../methods');
const { finish, newRun } = require('../finish');
const { manualChecks } = require('../manual');
const { issue, attempt, kb, number } = require('../util');
const { parseFlows } = require('../web/journeys');
const { choosePeople } = require('../personas');
const { openAndroid, kindOfFile } = require('./open');
const { readCode, security, secrets, privacy, outsideLibraries } = require('./android-code');
const android = require('./android');
const ios = require('./ios');
const { runOnPhone, pickPhone } = require('./phone');

const count = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;

/** For each method: what to run, and what to write next to it in the report. null means "does not apply". */
const FILE_TESTS = {
  android: {
    package: [android.installing, (a) => `${a.format}, ${count(a.files.length, 'file')} inside`],
    compatibility: [android.newVersions, (a) => `Made for Android ${android.version(a.targetSdk)}, runs from Android ${android.version(a.minSdk)}`],
    applinks: [android.appLinks, () => 'The websites were asked', 'The app has no confirmed web links'],
    size: [android.size, (a) => kb(a.buf.length)],
    accessibility: [android.accessibility, (a) => `${count(a.layouts().length, 'screen layout')} read`, 'The screens are drawn in code, so they can only be checked on a phone'],
    languages: [android.languages, (a) => (a.languages.length ? `${count(a.languages.length, 'translation')}: ${a.languages.slice(0, 8).join(', ')}${a.languages.length > 8 ? ' …' : ''}` : 'One language')],
    screens: [android.screens, (a) => count(a.components.filter((c) => c.tag === 'activity').length, 'screen')],
    security: [security, (a) => `${a.dex().reduce((n, d) => n + d.classes.length, 0).toLocaleString('en')} classes and ${count(a.libraries().length, 'native library').replace('librarys', 'libraries')} read`],
    secrets: [(a) => secrets(a.files, a), (a) => `${count(a.files.length, 'file')} searched`],
    privacy: [privacy, (a) => `${count(a.permissions.length, 'permission')}, ${count(readCode(a).trackers.length, 'tracker')} found`],
    libraries: [outsideLibraries, (a) => `${Object.keys(a.versions).length} with a known version`],
    store: [android.storeRules, () => 'Rules of 23 December 2026'],
  },
  ios: {
    package: [ios.installing, (a) => `${count(a.files.length, 'file')} inside`],
    size: [ios.size, (a) => kb(a.buf.length)],
    languages: [ios.languages, (a) => (a.languages.length > 1 ? a.languages.slice(0, 8).join(', ') : 'One language')],
    screens: [ios.screens, () => ''],
    security: [ios.security, () => ''],
    secrets: [(a) => secrets(a.files, a), (a) => `${count(a.files.length, 'file')} searched`],
    privacy: [ios.privacy, (a) => count(a.trackers.length, 'tracker') + ' found'],
    libraries: [ios.libraries, () => ''],
    store: [ios.storeRules, () => 'Rules of 23 December 2026'],
  },
};

function facts(app, kind) {
  if (kind === 'ios') return { Identifier: app.pkg, Version: app.version, 'Lowest iOS version': app.minOs, 'Built with': `iOS ${app.sdk} kit`, Size: kb(app.buf.length), Frameworks: app.frameworks.join(', ') || 'none' };
  const screens = app.components.filter((c) => c.tag === 'activity').length;
  return { Identifier: app.pkg, Version: app.version, 'Android versions': `from ${android.version(app.minSdk)}, made for ${android.version(app.targetSdk)}`, Format: app.format, Size: kb(app.buf.length), Screens: screens, 'Parts that run in the background': app.components.length - screens, Processors: [...new Set(app.libraries().map((l) => l.abi))].join(', ') || 'all (no native code)', Signature: app.signature().schemes.join(', ') || 'none' };
}

/** Checks the file and the settings before the test starts. Errors are written for people. */
async function prepareApp(file, opts = {}) {
  if (!fs.existsSync(file)) throw new Error(`File not found: ${file}`);
  const kind = kindOfFile(file);
  const phone = kind === 'android' && opts.phone ? await pickPhone(opts.phone) : null;
  return { kind, phone, minutes: number(opts.minutes, 'Minutes', 1, 240, 0), seed: number(opts.seed, 'Seed', 0, 4294967295), chosen: choose(kind, { ...opts, phone: !!phone }), login: parseFlows(opts.login, opts.env)[0], flows: parseFlows(opts.flows, opts.env), people: kind === 'android' ? choosePeople(kind, opts.personas, opts.ownPersonas) : [] };
}

async function runAppTest(file, opts = {}) {
  const { kind, phone, minutes, seed, chosen, login, flows, people } = await prepareApp(file, opts), on = (id) => chosen.get(id).on, name = opts.name || path.basename(file);
  const { started, runId, outDir } = newRun(opts.outDir), tell = opts.onProgress || (() => {}), todo = Object.entries(FILE_TESTS[kind]).filter(([id]) => on(id)), share = phone ? 25 : 95;
  fs.mkdirSync(path.join(outDir, 'screenshots'), { recursive: true });
  tell({ phase: 'file', message: `Opening ${name}`, percent: 1, plan: planned(chosen) });
  const app = (kind === 'ios' ? ios.openIos : openAndroid)(file), issues = [], extra = {};
  app.given = name; // the dashboard keeps the file under another name
  for (const [i, [id, [run, note, none]]] of todo.entries()) {
    tell({ phase: 'file', message: `Checking: ${METHODS[kind].find((m) => m.id === id).name}`, percent: Math.round(2 + (share * i) / todo.length), tests: [id] });
    await new Promise(setImmediate); // lets the dashboard show the progress
    const broke = await attempt(id, issues, async () => {
      const r = await run(app, { single: opts.again === false });
      if (r === null) { if (phone && id === 'accessibility') chosen.get(id).note = 'Checked on the phone'; else chosen.set(id, { on: false, note: none }); return []; }
      chosen.get(id).note = note(app);
      return r;
    });
    if (broke && !(phone && id === 'accessibility')) { issues.pop(); chosen.set(id, { on: false, blocked: true, note: `Not finished. ${broke.detail}` }); } // no result, so no points either
  }
  const page = { url: 'App file', title: `${app.label} ${app.version}`, status: app.format, issues: issues.map((i) => ({ ...i, site: true })), screenshots: {}, metrics: {} }, pages = [page];
  if (phone) await runOnPhone(app, phone, { file, on, chosen, login, flows, people, page, pages, extra, outDir, seed, again: opts.again, screens: opts.maxPages, minutes, replace: opts.replace, signal: opts.signal, log: (message, part, tests) => tell({ phase: 'phone', message, percent: Math.round(share + (98 - share) * part), tests }), show: (picture, page) => tell({ phase: 'phone', picture, page }) });
  if (opts.signal?.aborted) throw new Error('Stopped');
  const trackers = kind === 'ios' ? app.trackers || [] : on('privacy') || on('security') ? readCode(app).trackers : [];
  return finish({
    kind, target: opts.name || path.basename(file), runId, startedAt: new Date(started).toISOString(), durationMs: Date.now() - started, quick: !!opts.quick,
    devices: phone ? [phone.name] : [], pagesTested: pages.length, app: facts(app, kind), parts: (kind === 'ios' ? ios : android).parts(app), permissions: kind === 'ios' ? [] : app.permissions.map((p) => p.name.replace(/^android\.permission\./, '')), trackers, versions: app.versions || {}, ...extra,
    manual: manualChecks(kind), pages,
  }, chosen, outDir, { settings: opts, opened: !page.issues.some((i) => i.method === 'start' && i.severity === 'critical' && !i.once && !i.rare) });
}
module.exports = { runAppTest, prepareApp, issue };
