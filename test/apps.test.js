// Android and iPhone app files. test/apps/README.md says how the two Android apps are made.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');
const { find, show, has, none, tmp, proofOf, markedIn, unproven } = require('./helpers');
const { runAppTest } = require('../src/apps');
const { openAndroid } = require('../src/apps/open');
const { appLinks, version, storeRules } = require('../src/apps/android');
const ios = require('../src/apps/ios');
const { parsePlist } = require('../src/apps/plist');
const APPS = path.join(__dirname, 'apps'), run = async (file, opts) => (await runAppTest(file, { outDir: tmp(), ...opts })).report;

for (const f of ['bad.apk', 'bad.aab']) test(`Android: every planted mistake in ${f} is found`, async () => {
  const r = await run(`${APPS}/${f}`, { skip: ['applinks'] });
  has(r, /does not install on Android 12 .*bad\.Share/, /part is missing application com\.demo\.bad\.Gone/, /Declared parts are missing in the code activity com\.demo\.bad\.NotThere/, /view that is missing in the code LostView/, /Tapping a button crashes the app No function for: notWritten/,
    /App crashes on Android 12 or newer PendingIntent/, /Exact alarms crash/, /Notifications never appear/, /FOREGROUND_SERVICE is missing/, /No type for com\.demo\.bad\.Player/, /FOREGROUND_SERVICE_LOCATION for/, /Storage permission does nothing/, /Bluetooth needs a new permission/,
    /Buttons without a name 1 found: cart/, /fields without a label 1 found: email/, /too small to tap safely 1 found: cart in main \(24 x 24 dp\)/, /does not grow with the phone setting/, /Very small text 1 found: tiny/, /translation can crash the app .*hello \(de\)/, /wrong way round Offered: ar/, /incomplete de: 1 of 4/, /directly into the layout "Welcome to the shop"/,
    /Screens cannot be turned/, /refuses split screen/, /open for debugging/, /Certificate checks are switched off .*AnyHost, com\.demo\.bad\.TrustAll/, /Certificate errors are ignored/, /open to all other apps/, /key is written in the code .*2 places/, /can read its private files/, /Unencrypted connections are allowed/, /pins have expired 2020-01-01/,
    /read or change data of the app/, /shared with every app/, /run from data memory/, /Weak encryption DES\/ECB/, /same value/, /Outdated encryption for connections TLSv1/, /keys are too short 1024/, /insecure parts/, /inspected over USB/, /user or a company installed/, /phone backup/, /start parts of the app activity com\.demo\.bad\.Share, service com\.demo\.bad\.Player/, /dangerous websites is off/,
    /http:\/\/api\.bad-shop\.test/, /Private key/, /AWS access key AKIAQA…001/, /Private files inside the app assets\/server\.key/, /personal data messages, contacts, exact location, microphone/, /watch users are built in AppsFlyer/, /No link to a privacy policy/, /security holes: okhttp Version 4\.2\.1/, /security holes: jquery/,
    /made for Android 15 \(targetSdkVersion 35\)\. Google Play asks for Android 16 \(36\)/, /16 KB memory pages libcount\.so/, /marked as a test build/, /has no icon/, /debug information libcount\.so/);
  if (f === 'bad.apk') has(r, /Signed with a test certificate/, /Signing key is too short 1024/);
  assert.ok(!JSON.stringify(r).includes('AKIAQADEMO0000000001'), 'the full key must not be in the report');
  // The proof names the place as the source code has it: test/apps/bad/src/Main.java
  assert.deepEqual(unproven(r), []);
  const lines = fs.readFileSync(`${APPS}/bad/src/Main.java`, 'utf8').split('\n'), shown = (re) => markedIn(proofOf(r, re));
  for (const [re, name, part] of [[/Weak encryption/, 'Main', 'Cipher.getInstance("DES/ECB/PKCS5Padding")'], [/Outdated encryption for connections/, 'Main', 'SSLContext.getInstance("TLSv1")'], [/Files are open to all other apps/, 'Main', 'openFileOutput("open.txt", 1)'], [/Certificate errors are ignored/, 'Careless', 'proceed()'], [/crashes on Android 12 or newer PendingIntent/, 'Main', '']]) {
    const [file, n, text] = shown(re)[0];
    assert.equal(file, `Main.java (com.demo.bad.${name})`); assert.ok(text.includes(part), text);
    assert.ok(part ? lines[n - 1].includes(part.replace('proceed()', '.proceed(')) : /PendingIntent\.getActivity/.test(lines[n - 1]), `${re}: line ${n} is "${lines[n - 1]}"`);
  }
  assert.deepEqual(shown(/AWS access key/)[0], ['Main.java (com.demo.bad.Main)', '', 'static final String KEY = "AKIAQA…001"']);
  assert.deepEqual(shown(/key is written in the code/)[0][2].match(/"[^"]*"/g), ['"ge…"', '"DE…"'], 'a key is never shown');
  assert.deepEqual(shown(/does not install on Android 12/), [['AndroidManifest.xml', '', 'android:exported  (missing)']]);
  assert.deepEqual(shown(/Unencrypted connections are allowed/), [['res/xml/net.xml', '', '<base-config cleartextTrafficPermitted="true">']]);
  assert.deepEqual(shown(/too small to tap safely/), [['res/layout/main.xml', '', 'android:layout_width="24dp"'], ['res/layout/main.xml', '', 'android:layout_height="24dp"']]);
  assert.deepEqual(shown(/translation can crash the app/), [['res/values-de/strings.xml', '', '<string name="hello">Hallo %1$s, Sie haben %2$s Nachrichten</string>']]);
  assert.deepEqual(proofOf(r, /Weak encryption/).steps, ['Open the app file in Android Studio, menu Build, Analyze APK', 'Look at classes.dex, and there at the class com.demo.bad.Main']);
  assert.equal(r.grade, 'F');
});
for (const f of ['good.apk', 'good.aab']) test(`Android: ${f} has no mistakes, so nothing may be reported`, async () => {
  const r = await run(`${APPS}/${f}`, { skip: ['applinks'] });
  assert.equal(show(find(r, /./).filter((i) => i.severity !== 'info')), '');
  assert.deepEqual([r.grade, r.app.Identifier, r.pages[0].title], ['A', 'com.demo.good', 'Good demo 2.1 (12)']);
  assert.match(r.app['Android versions'], /^from 8\.0, made for 16$/, 'the names that people know, not the numbers in the code'); assert.deepEqual([1, 23, 28, 32, 33, 37].map(version), ['1.0', '6', '9', '12L', '13', '17']);
});
test('Android: split packages are put together', async () => {
  const dir = tmp(), file = `${dir}/good.apks`, base = new AdmZip(`${APPS}/good.apk`), split = new AdmZip(), set = new AdmZip();
  split.addFile('AndroidManifest.xml', base.readFile('AndroidManifest.xml')); split.addFile('lib/arm64-v8a/libcount.so', base.readFile('lib/arm64-v8a/libcount.so')); base.deleteFile('lib/arm64-v8a/libcount.so');
  set.addFile('splits/base-arm64_v8a.apk', split.toBuffer()); set.addFile('splits/base-master.apk', base.toBuffer()); set.addFile('toc.pb', Buffer.from('x')); set.writeZip(file);
  const app = openAndroid(file);
  assert.deepEqual([app.format, app.parts, app.pkg, app.libraries().map((l) => l.abi)], ['Split APK package', 2, 'com.demo.good', ['arm64-v8a']]);
});
test('Android: web links are confirmed by the website', async () => {
  const app = openAndroid(`${APPS}/bad.apk`), answer = (status, body) => async (url) => { assert.equal(url, 'https://shop.example/.well-known/assetlinks.json'); return { status, text: async () => body }; }, text = async (...a) => show(await appLinks(app, { get: answer(...a), single: true }));
  const entry = (pkg, print) => JSON.stringify([{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: pkg, sha256_cert_fingerprints: [print] } }]);
  assert.match(await text(404, ''), /open the browser instead of the app .*HTTP 404/); assert.match(await text(200, entry('other.app', 'x')), /does not name com\.demo\.bad/); assert.match(await text(200, entry('com.demo.bad', 'AA')), /another certificate/);
  assert.equal(await text(200, entry('com.demo.bad', app.signature().cert.fingerprint256)), '');
  assert.equal(await appLinks(openAndroid(`${APPS}/good.apk`), { get: answer(500, '') }), null);
  let n = 0;
  assert.doesNotMatch(show(await appLinks(app, { get: async (url) => answer(...(++n === 1 ? [503, ''] : [200, '[]']))(url) })), /HTTP 503/, 'a website that was busy for a moment is asked again');
});

// ---- iPhone: a tiny program file is put together here, because it can only be compiled on a Mac ----
const u32 = (...n) => { const b = Buffer.alloc(n.length * 4); n.forEach((x, i) => b.writeUInt32LE(x >>> 0, i * 4)); return b; }, big = (...n) => { const b = Buffer.alloc(n.length * 4); n.forEach((x, i) => b.writeUInt32BE(x >>> 0, i * 4)); return b; };
function program({ cpu = 0x0100000c, pie = true, minOs = 0x100000, sdk = 0x1a0000, imports = [], libraries = [], rights, text = '', encrypted = 0 }) {
  const names = Buffer.from(`\0${imports.join('\0')}\0`), symbols = Buffer.concat(imports.map((_, i) => Buffer.concat([u32(1 + imports.slice(0, i).join('\0').length + (i ? 1 : 0)), Buffer.from([1, 0, 0, 0]), Buffer.alloc(8)])));
  const plist = Buffer.from(`<?xml version="1.0"?><plist version="1.0"><dict>${rights ? `<key>${rights}</key><true/>` : ''}</dict></plist>`), sign = Buffer.concat([big(0xfade0cc0, 20 + 8 + plist.length, 1, 5, 20), big(0xfade7171, 8 + plist.length), plist]);
  const libs = libraries.map((l) => { const n = Buffer.from(l.padEnd(Math.ceil((l.length + 1) / 8) * 8, '\0')); return Buffer.concat([u32(0xc, 24 + n.length, 24, 0, 0, 0), n]); });
  const size = 24 + 24 + 16 + 24 + libs.reduce((s, l) => s + l.length, 0), body = Buffer.concat([Buffer.from(`\0${text}\0`), Buffer.alloc(1200)]), at = 32 + size + body.length;
  return Buffer.concat([u32(0xfeedfacf, cpu, 0, 2, 4 + libs.length, size, pie ? 0x200000 : 0, 0), u32(0x32, 24, 2, minOs, sdk, 0), u32(2, 24, at, imports.length, at + symbols.length, names.length), u32(0x1d, 16, at + symbols.length + names.length, sign.length), u32(0x2c, 24, 0, 0, encrypted, 0), ...libs, body, symbols, names, sign]);
}
const xml = (v) => (v === true || v === false ? `<${v}/>` : typeof v === 'number' ? `<integer>${v}</integer>` : v instanceof Date ? `<date>${v.toISOString()}</date>` : Array.isArray(v) ? `<array>${v.map(xml).join('')}</array>` : typeof v === 'object' ? `<dict>${Object.entries(v).map(([k, x]) => `<key>${k}</key>${xml(x)}`).join('')}</dict>` : `<string>${String(v).replace(/&/g, '&amp;')}</string>`);
const plist = (v) => `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0">${xml(v)}</plist>`;
function ipa(info, prog, files = {}) {
  const zip = new AdmZip(), file = `${tmp()}/Demo.ipa`, put = (n, c) => zip.addFile(`Payload/Demo.app/${n}`, Buffer.from(c));
  put('Info.plist', plist({ CFBundleExecutable: 'Demo', CFBundleName: 'Demo & Co', CFBundleIdentifier: 'com.demo.ios', CFBundleVersion: '1.2.3', CFBundleShortVersionString: '1.2', ...info }));
  if (prog) put('Demo', program(prog));
  for (const [n, c] of Object.entries(files)) put(n, c);
  zip.writeZip(file);
  return file;
}
const RIGHT = { MinimumOSVersion: '16.0', DTPlatformVersion: '27.0', UILaunchScreen: {}, UIApplicationSceneManifest: { a: true }, ITSAppUsesNonExemptEncryption: false, CFBundleIcons: { a: 'b' }, UIDeviceFamily: [1, 2], UISupportedInterfaceOrientations: ['UIInterfaceOrientationPortrait', 'UIInterfaceOrientationLandscapeLeft', 'UIInterfaceOrientationLandscapeRight', 'UIInterfaceOrientationPortraitUpsideDown'] };
test('iPhone: every planted mistake is found', async () => {
  const r = await run(ipa({ MinimumOSVersion: '12.0', DTPlatformVersion: '18.2', CFBundleVersion: '1.2-beta', CFBundleDevelopmentRegion: 'en', UIFileSharingEnabled: true, UIRequiresFullScreen: true, UIDeviceFamily: [1, 2], CFBundleURLTypes: [{ CFBundleURLSchemes: ['demoapp'] }], NSLocationWhenInUseUsageDescription: 'location', NSAppTransportSecurity: { NSAllowsArbitraryLoads: true, NSExceptionDomains: { 'old.example': { NSExceptionAllowsInsecureHTTPLoads: true, NSExceptionMinimumTLSVersion: 'TLSv1.0' } } } },
    // The key is made up, and put together here so that GitHub does not take it for a real one
    { pie: false, rights: 'get-task-allow', imports: ['_OBJC_CLASS_$_UIWebView', '_OBJC_CLASS_$_NSUserDefaults', '_OBJC_CLASS_$_CNContactStore', '_strcpy', '_CC_MD5', '_mach_absolute_time'], libraries: ['@rpath/Missing.framework/Missing'], text: 'http://api.demo-shop.test/v1\0sk_live_' + 'abcdefghijklmnopqrstuvwx' },
    { 'embedded.mobileprovision': `junk${plist({ Name: 'x', ExpirationDate: new Date('2020-01-01') })}junk`, 'PrivacyInfo.xcprivacy': plist({ Wrong: true }), 'Frameworks/AppsFlyerLib.framework/Info.plist': plist({ a: 1 }), 'en.lproj/Localizable.strings': plist({ hi: 'Hello %@', bye: 'Bye' }), 'de.lproj/Localizable.strings': plist({ hi: 'Hallo %d' }), 'config.p12': 'x' }));
  has(r, /Signing profile has expired Since 2020-01-01/, /part is missing Frameworks\/Missing/, /Version number is not valid 1\.2-beta/, /App Store refuses this build Built with the iOS 18\.2/, /newer lowest iOS version Now 12\.0/, /apps with UIWebView/, /no start picture/, /has no icon/, /Privacy file is not valid/, /Privacy file is probably incomplete .*UserDefaults.*time since start/,
    /Unencrypted connections are allowed App Transport/, /allowed for some addresses old\.example/, /Outdated encryption/, /open for debugging/, /opened with a cable/, /no protection against attacks on its memory/, /old functions that can overflow/, /Old checksum method/, /http:\/\/api\.demo-shop\.test/, /open this app Address: demoapp/,
    /crashes when it asks for access .*contacts/, /empty or too short NSLocation/, /watch users are built in AppsFlyer/, /Tracking without asking/, /refuses split screen on iPads/, /Translations are incomplete de: 1/, /translation can crash the app .*hi \(de/, /Stripe secret key/, /Private files inside the app config\.p12/);
  assert.equal(r.methods.find((m) => m.id === 'start').ran, false);
  assert.deepEqual(unproven(r), []);
  assert.deepEqual(markedIn(proofOf(r, /allowed for some addresses/)), [['Info.plist', '', '<key>NSExceptionAllowsInsecureHTTPLoads</key> <true/>']]);
  assert.deepEqual(markedIn(proofOf(r, /crashes when it asks for access/)), [['Info.plist', '', '<key>NSContactsUsageDescription</key>  (missing)']]);
  assert.deepEqual(markedIn(proofOf(r, /translation can crash the app/)), [['de.lproj/Localizable.strings', '', '"hi" = "Hallo %d";']]);
  assert.match(proofOf(r, /apps with UIWebView/).log.map(([, t]) => t).join(' '), /Demo: _OBJC_CLASS_\$_UIWebView .*unzip -qo 'Demo\.ipa' && nm -u 'Payload\/Demo\.app\/Demo' \| grep UIWebView/);
});
test('iPhone: a clean app gives no false alarm', async () => {
  const r = await run(ipa(RIGHT, { rights: 'aps-environment', imports: ['_OBJC_CLASS_$_NSUserDefaults', '___stack_chk_fail'], text: 'https://api.demo.example' }, { 'PrivacyInfo.xcprivacy': plist({ NSPrivacyTracking: false, NSPrivacyAccessedAPITypes: [{ NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryUserDefaults', NSPrivacyAccessedAPITypeReasons: ['CA92.1'] }] }), 'en.lproj/Localizable.strings': plist({ hi: 'Hello %@' }), 'de.lproj/Localizable.strings': plist({ hi: 'Hallo %1$@' }) }));
  assert.equal(show(find(r, /./)), '');
  assert.deepEqual([r.kind, r.grade, r.pages[0].title], ['ios', 'A', 'Demo & Co 1.2 (1.2.3)']);
  has(await run(ipa(RIGHT, { cpu: 0x01000007 })), /does not run on current iPhones Built for x86_64/);
  has(await run(ipa(RIGHT, null)), /program is missing/);
});
test('rules of the stores that start later are announced first', async () => {
  const phone = ios.openIos(ipa({ ...RIGHT, MinimumOSVersion: '14.0', DTPlatformVersion: '26.0' }, { imports: [] })), old = ios.openIos(ipa({ ...RIGHT, DTPlatformVersion: '18.2' }, { imports: [] })), android = openAndroid(`${APPS}/bad.apk`);
  const say = (list, what) => list.filter((i) => what.test(i.title)).map((i) => `${i.severity}: ${i.detail} ${i.fix}`), before = { now: new Date('2026-12-25') }, after = { now: new Date('2027-05-01') };
  assert.deepEqual(say(ios.storeRules(phone, before), /App Store/), ['info: Then the iOS 27.0 kit and iOS 15.0 as the lowest version are needed. Plan the update.']);
  assert.deepEqual(say(ios.storeRules(phone, after), /App Store/), ['major: Built with the iOS 26.0 kit. Apple asks for 27.0 or newer. Build it with Xcode 27 or newer.', 'major: Now 14.0. Apple asks for 15.0 or higher. Raise the deployment target to 15.0.']);
  assert.match(say(ios.storeRules(old, before), /refuses this build/)[0], /Apple asks for 26\.0 or newer\. Build it with Xcode 26/);
  assert.match(say(storeRules(android, before), /16 KB/)[0], /From 1 February 2027 Google Play blocks/); assert.doesNotMatch(say(storeRules(android, after), /16 KB/)[0], /From 1 February/);
  // The whole test uses the date of today.
  const { report: r } = await runAppTest(ipa({ ...RIGHT, DTPlatformVersion: '18.2' }, { imports: [] }), { outDir: tmp() }), asks = new Date() < new Date('2027-04-01') ? '26.0' : '27.0';
  has(r, new RegExp(`Apple asks for ${asks.replace('.', '\\.')} or newer`));
});
test('iPhone: property lists in the compact form', () => {
  // Written by Python's plistlib, so this program does not check itself.
  const file = Buffer.from('YnBsaXN0MDDWAQIDBAUGBwgNDg8UUWFRYlFkVGxvbmdRblNyYXcJpAkKCwwQA1N4eXoT//////////sjP/gAAAAAAAAzQcHeDEAAAABvEBQA/AD8APwA/AD8APwA/AD8APwA/AD8APwA/AD8APwA/AD8APwA/AD80hAREhNReFF5EQEsEgABEXBCAQIIFRcZGyAiJicsLjI7RE14fX+BhIkAAAAAAAABAQAAAAAAAAAVAAAAAAAAAAAAAAAAAAAAjA==', 'base64'), got = parsePlist(file);
  assert.deepEqual({ ...got, raw: [...got.raw] }, { a: true, b: [3, 'xyz', -5, 1.5], d: new Date('2020-01-01'), long: 'ü'.repeat(20), raw: [1, 2], n: { x: 300, y: 70000 } });
  assert.throws(() => parsePlist(file.subarray(0, 60)));
});

test('files that are no apps are refused with a clear message', async () => {
  const dir = tmp(), make = (n, c) => { fs.writeFileSync(`${dir}/${n}`, c); return `${dir}/${n}`; }, zip = new AdmZip(), apk = fs.readFileSync(`${APPS}/good.apk`);
  zip.addFile('word/document.xml', Buffer.from('<x/>'));
  await assert.rejects(run(make('a.apk', 'hello')), /not a valid app file/); await assert.rejects(run(make('b.apk', zip.toBuffer())), /This file is not an app/); await assert.rejects(run(make('c.apk', apk.subarray(0, 9000))), /not a valid app file.*partly downloaded/); await assert.rejects(run(`${dir}/none.apk`), /File not found/);
  await assert.rejects(run(`${APPS}/good.apk`, { only: ['seo'] }), /Unknown test method: seo/);
  // The name does not matter, only the content.
  assert.equal((await run(make('app.zip', apk))).kind, 'android');
});
