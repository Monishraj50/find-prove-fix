// Static test of an Android app: inspects the APK without running it.
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');
const { parseAxml } = require('./axml');
const { summarize } = require('./scoring');
const { compareWithPrevious } = require('./suites');

const TARGET_SDK_MIN = 35; // Google Play minimum for new apps and updates since Aug 2025; review yearly
const MAX_ENTRY = 200e6;
const DANGEROUS = new Set(['READ_SMS', 'SEND_SMS', 'RECEIVE_SMS', 'READ_CONTACTS', 'WRITE_CONTACTS', 'READ_CALL_LOG', 'RECORD_AUDIO', 'CAMERA',
  'ACCESS_FINE_LOCATION', 'ACCESS_BACKGROUND_LOCATION', 'READ_PHONE_STATE', 'READ_EXTERNAL_STORAGE', 'WRITE_EXTERNAL_STORAGE',
  'SYSTEM_ALERT_WINDOW', 'REQUEST_INSTALL_PACKAGES', 'QUERY_ALL_PACKAGES', 'MANAGE_EXTERNAL_STORAGE']);
// Google API keys (AIza…) ship in most apps by design, so they are a "check restrictions" note, not a leak.
const SECRETS = [
  ['critical', 'AWS access key in app', /\bAKIA[0-9A-Z]{16}\b/g],
  ['critical', 'Private key in app', /-----BEGIN (?:RSA |EC )?PRIVATE KEY-----/g],
  ['critical', 'Stripe live secret key in app', /\bsk_live_[0-9a-zA-Z]{20,}/g],
  ['minor', 'Google API key in app: confirm it is restricted', /\bAIza[0-9A-Za-z_-]{35}/g],
];
const mask = (s) => (s.length > 12 ? s.slice(0, 6) + '…' + s.slice(-3) : s);

function signingInfo(buf, names) {
  const v1 = names.some((n) => /^META-INF\/[^/]+\.(RSA|DSA|EC)$/i.test(n));
  // v2+ signatures live in a block immediately before the zip central directory.
  let block = null;
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  if (eocd >= 0) {
    const cd = buf.readUInt32LE(eocd + 16);
    if (cd >= 32 && cd <= buf.length && buf.toString('latin1', cd - 16, cd) === 'APK Sig Block 42') {
      const size = Number(buf.readBigUInt64LE(cd - 24));
      if (size + 8 <= cd) block = buf.subarray(cd - size - 8, cd);
    }
  }
  return { v1, v2plus: !!block, block };
}

async function runApkTest(file, opts = {}) {
  const log = opts.onProgress || (() => {});
  const started = Date.now();
  const name = opts.name || path.basename(file);
  const outDir = opts.outDir || path.join(__dirname, '..', 'reports', new Date().toISOString().replace(/[:.]/g, '-'));
  const step = (message, done) => log({ phase: 'app', message, done, total: 4 });
  const issues = [];
  const add = (category, severity, title, detail = '') => issues.push({ category, severity, title, detail });

  step('Opening APK', 0);
  const buf = fs.readFileSync(file);
  let zip;
  try { zip = new AdmZip(buf); } catch { throw new Error('This file is not a valid APK (cannot be opened as a zip)'); }
  const entries = zip.getEntries().filter((e) => !e.isDirectory);
  const names = entries.map((e) => e.entryName);
  const manifestEntry = zip.getEntry('AndroidManifest.xml');
  if (!manifestEntry) throw new Error('This file is not an APK: it has no AndroidManifest.xml');

  step('Checking the manifest', 1);
  const man = parseAxml(manifestEntry.getData());
  const kids = (n, tag) => n.children.filter((c) => c.tag === tag);
  const app = kids(man, 'application')[0] || { attrs: {}, children: [] };
  const sdk = kids(man, 'uses-sdk')[0]?.attrs || {};
  const minSdk = Number(sdk.minSdkVersion ?? 1);
  const targetSdk = Number(sdk.targetSdkVersion ?? minSdk);
  const a = app.attrs;
  if (a.debuggable === true) add('Security', 'critical', 'App is debuggable', 'Anyone with the phone can attach a debugger and read app data. Release builds must turn this off.');
  if (a.allowBackup !== false) add('Security', 'minor', 'App data backup is allowed', 'Set android:allowBackup="false" or define backup rules if the app stores private data.');
  if (!a.networkSecurityConfig && (a.usesCleartextTraffic === true || (a.usesCleartextTraffic === undefined && targetSdk < 28)))
    add('Security', 'major', 'Unencrypted HTTP traffic is allowed', 'Set android:usesCleartextTraffic="false".');
  if (targetSdk < TARGET_SDK_MIN) add('Compatibility', 'major', 'Target Android version is too old for Google Play', `targetSdkVersion is ${targetSdk}; Google Play requires ${TARGET_SDK_MIN} or higher for new apps and updates.`);

  const perms = [...new Set(kids(man, 'uses-permission').map((p) => String(p.attrs.name)))];
  const risky = perms.map((p) => p.replace('android.permission.', '')).filter((p) => DANGEROUS.has(p));
  if (risky.length) add('Privacy', risky.length > 5 ? 'major' : 'minor', 'Sensitive permissions requested', risky.join(', ') + '. Confirm that each one is needed.');

  const components = app.children.filter((c) => ['activity', 'activity-alias', 'service', 'receiver', 'provider'].includes(c.tag));
  const isLauncher = (c) => kids(c, 'intent-filter').some((f) => kids(f, 'category').some((x) => x.attrs.name === 'android.intent.category.LAUNCHER'));
  for (const c of components) {
    const filters = kids(c, 'intent-filter').length > 0;
    if (c.attrs.exported === undefined && filters && targetSdk >= 31)
      add('Compatibility', 'critical', 'App will not install on Android 12+', `${c.attrs.name} has an intent filter but does not declare android:exported.`);
    const exported = c.attrs.exported ?? (filters || (c.tag === 'provider' && targetSdk < 17));
    if (exported && !c.attrs.permission && !isLauncher(c))
      add('Security', c.tag === 'provider' ? 'major' : 'minor', `Other apps can open this ${c.tag} without permission`, String(c.attrs.name));
  }
  if (!components.some(isLauncher)) add('Functional', 'major', 'No launcher screen', 'The app will not show an icon on the home screen.');

  step('Checking signing, size and processors', 2);
  const sig = signingInfo(buf, names);
  if (!sig.v1 && !sig.v2plus) add('Security', 'critical', 'APK is not signed', 'Android refuses to install unsigned apps.');
  else if (!sig.v2plus) add('Security', 'major', 'Only the old v1 signature is used', 'Sign with APK Signature Scheme v2 or later. Apps targeting Android 11+ will not install without it.');
  const certs = [sig.block, ...entries.filter((e) => /^META-INF\/[^/]+\.(RSA|DSA|EC)$/i.test(e.entryName)).map((e) => e.getData())].filter(Boolean);
  if (certs.some((c) => c.includes('Android Debug'))) add('Security', 'major', 'Signed with a debug certificate', 'Google Play rejects debug-signed apps.');
  const abis = [...new Set(names.map((n) => n.match(/^lib\/([^/]+)\//)?.[1]).filter(Boolean))];
  if (abis.includes('armeabi-v7a') && !abis.includes('arm64-v8a')) add('Compatibility', 'major', 'No 64-bit version of native code', `Found only ${abis.join(', ')}. Google Play requires arm64-v8a.`);
  if (buf.length > 100e6) add('Performance', 'minor', 'Large download', `${(buf.length / 1e6).toFixed(0)} MB`);

  step('Scanning code and files for secrets', 3);
  const found = new Map();
  const http = new Set();
  let skipped = 0;
  for (const e of entries) {
    if (!/\.(dex|json|xml|properties|js|txt|html|pem|key|env|arsc)$/i.test(e.entryName)) continue;
    if (e.header.size > MAX_ENTRY) { skipped++; continue; }
    const text = e.getData().toString('latin1');
    for (const [severity, title, re] of SECRETS)
      for (const m of text.matchAll(re)) found.set(title + m[0], [severity, title, `${mask(m[0])} in ${e.entryName}`]);
    if (e.entryName.endsWith('.dex'))
      for (const m of text.matchAll(/http:\/\/[a-z0-9.-]+\.[a-z]{2,}[\w./-]*/gi))
        if (!/schemas\.|w3\.org|apache\.org|xml\.org|example\.|xmlpull|localhost/.test(m[0])) http.add(m[0]);
  }
  for (const f of found.values()) add('Security', ...f);
  if (http.size) add('Security', 'minor', 'Unencrypted http:// addresses in code', [...http].slice(0, 5).join(', '));
  if (skipped) add('Functional', 'info', 'Some files were too large to scan', `${skipped} file(s)`);

  const page = { url: name, title: String(man.attrs.package || name), status: 'APK', issues, screenshots: {}, metrics: {} };
  const report = {
    kind: 'android',
    methods: [
      ...['Security', 'Privacy', 'Compatibility', 'Functional'].map((c) => ({ name: c === 'Functional' ? 'Package structure' : c, category: c, ran: true, note: 'Static' })),
      { name: 'Download size', category: 'Performance', ran: true, note: 'Static' },
      ...['Crashes and freezes', 'Screens and taps', 'CPU, memory and battery', 'Accessibility on screen'].map((name) => ({ name, category: name, ran: false, note: 'Needs an emulator or phone (next phase)' })),
    ],
    target: name, startedAt: new Date(started).toISOString(), durationMs: Date.now() - started,
    devices: ['Static analysis (app was not run)'], pagesTested: 1, linksChecked: 0,
    app: {
      Package: man.attrs.package, Version: `${man.attrs.versionName ?? '?'} (${man.attrs.versionCode ?? '?'})`,
      'Android versions': `min SDK ${minSdk}, target SDK ${targetSdk}`, Size: `${(buf.length / 1e6).toFixed(2)} MB`,
      Screens: components.filter((c) => c.tag === 'activity').length, Components: components.length,
      Permissions: perms.length, Processors: abis.join(', ') || 'no native code',
      Signature: [sig.v1 && 'v1', sig.v2plus && 'v2 or later'].filter(Boolean).join(' + ') || 'none',
    },
    ...summarize([page], 1), pages: [page],
  };
  fs.mkdirSync(outDir, { recursive: true });
  report.comparison = compareWithPrevious(report, outDir);
  fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
  fs.writeFileSync(path.join(outDir, 'index.html'), require('./report').renderHtml(report));
  return { report, outDir };
}
module.exports = { runApkTest };
