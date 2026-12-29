// Android checks that need only the app file: installing, new Android versions, store rules, size, screens, languages, accessibility.
const { issue, some, kb, wait, inTime } = require('../util');
const { kids, walk, parseXml } = require('./xml');
const { findCalls, nice } = require('./dex');
const show = require('./show');

// Google Play rules, checked on 23 December 2026: developer.android.com/google/play/requirements/target-sdk and /guide/practices/page-sizes
const PLAY_TARGET = 36, PLAY_VISIBLE = 35, INSTALL_TARGET = 24, PAGE = 16384, KEY_UNTIL = new Date('2033-10-22');
const OLD = ['1.0', '1.1', '1.5', '1.6', '2.0', '2.0', '2.1', '2.2', '2.3', '2.3', '3.0', '3.1', '3.2', '4.0', '4.0', '4.1', '4.2', '4.3', '4.4', '4.4', '5.0', '5.1', '6', '7.0', '7.1', '8.0', '8.1', '9', '10', '11', '12', '12L'];
/** The name of an Android version as people know it. In code it is only a number: 26 is Android 8.0. */
const version = (level) => OLD[level - 1] || `${level - 20}`;
const short = (p) => p.replace(/^android\.permission\./, '');
const has = (app, ...names) => names.some((n) => app.permissions.some((p) => short(p.name) === n));
const launcher = (c) => c.tag.startsWith('activity') && kids(c, 'intent-filter').some((f) => kids(f, 'category').some((x) => /category\.(LEANBACK_)?LAUNCHER$/.test(x.attrs.name)));
const label = (n, res) => n.attrs.id ? (res.find(n.attrs.id)?.key || n.tag) : n.tag.split('.').pop();

// ---- the proof: where a developer finds the place ----
const asks = (app, test) => [...kids(app.manifest, 'uses-permission'), ...kids(app.manifest, 'uses-permission-sdk-23')].filter((n) => test(short(String(n.attrs.name)), n));
/** The line of the manifest that names the Android versions. */
const sdk = (app, key) => { const [n] = kids(app.manifest, 'uses-sdk'); return { code: n?.attrs[key] !== undefined ? show.manifest(app, n, { wrong: [key] }) : show.manifest(app, n || app.manifest, { missing: [n ? key : 'uses-sdk'], also: 2 }) }; };
const permission = (...names) => names.map((n) => `<uses-permission android:name="android.permission.${n}" />`).join('\n');
const calls = (list, ...log) => ({ code: show.classes(list.map((c) => ({ place: c.place, text: show.call(c) }))), log });
const actions = (c) => kids(c, 'intent-filter').flatMap((f) => kids(f, 'action')).slice(0, 2);
const certificate = (app, schemes) => { const { cert } = app.signature(); return { log: [['Signature', schemes || app.signature().schemes.join(', ') || 'none'], ['Certificate', cert && [cert.subject.replace(/\n/g, ', '), `Valid from ${cert.validFrom} to ${cert.validTo}`, `Key: ${cert.publicKey.asymmetricKeyType.toUpperCase()}${cert.publicKey.asymmetricKeyDetails?.modulusLength ? `, ${cert.publicKey.asymmetricKeyDetails.modulusLength} bits` : ''}`, `Fingerprint (SHA-256) ${cert.fingerprint256}`].join('\n')], command(app, 'apksigner verify --verbose --print-certs FILE')] }; };
const { files, command } = show;

/** Calls in the app's own code, collected in one go for all checks below. */
function ownCalls(app) {
  if (app.calls) return app.calls;
  const names = ['getActivity', 'getActivities', 'getBroadcast', 'getService', 'getForegroundService', 'startForeground', 'notify', 'setExact', 'setExactAndAllowWhileIdle', 'setAlarmClock'];
  app.calls = [];
  for (const d of app.dex()) findCalls(d, new Map(names.map((n) => [n, true])), (c) => app.calls.push(c));
  return app.calls;
}

function installing(app) {
  const out = [], add = (severity, title, detail, fix, proof) => out.push(issue('package', severity, title, detail, fix, proof)), { targetSdk, application } = app;
  const starters = app.components.filter(launcher), meta = kids(application, 'meta-data');
  if (!starters.length && !app.components.some((c) => /BIND_(INPUT_METHOD|WALLPAPER|DREAM|QUICK_SETTINGS)/.test(c.attrs.permission))) add('major', 'No start screen', 'The app will not show an icon on the home screen.', 'Give one activity the actions MAIN and LAUNCHER.', { code: show.manifest(app, app.components.find((c) => c.tag === 'activity') || application, { missing: ['<intent-filter> with MAIN and LAUNCHER'], also: 1 }) });
  const unclear = app.components.filter((c) => c.attrs.exported === undefined && kids(c, 'intent-filter').length);
  if (targetSdk >= 31 && unclear.length) add('critical', 'App does not install on Android 12 or newer', `Without android:exported: ${some(unclear.map((c) => c.name))}`, 'Write android:exported="true" or "false" on each of these parts.', { code: show.manifest(app, unclear.slice(0, 3), (c) => ({ missing: ['exported'], also: 1, inside: actions(c) })) });
  if (targetSdk < INSTALL_TARGET) add('critical', 'App does not install on Android 15 or newer', `It is made for Android ${version(targetSdk)} (targetSdkVersion ${targetSdk}). The lowest that still installs is Android ${version(INSTALL_TARGET)} (${INSTALL_TARGET}).`, `Set targetSdkVersion to ${PLAY_TARGET}.`, sdk(app, 'targetSdkVersion'));
  const { schemes, cert } = app.signature();
  if (!app.bundle) {
    if (!schemes.length) add('critical', 'App is not signed', 'Phones refuse to install it.', 'Sign the release build.', certificate(app));
    else if (schemes.join() === 'v1' && targetSdk >= 30) add('critical', 'App does not install on Android 11 or newer', 'It has only the old v1 signature.', 'Sign it with signature scheme v2 or higher.', certificate(app));
    const table = app.get('resources.arsc');
    if (targetSdk >= 30 && table && (!table.stored || table.start() % 4)) add('critical', 'App does not install on Android 11 or newer', 'Its resource table is compressed or not aligned.', 'Build with a current Android Gradle Plugin, or run zipalign.', { log: [['resources.arsc', table.stored ? `Starts at byte ${table.start()}, which cannot be divided by 4` : 'Is compressed'], command(app, 'zipalign -c -v 4 FILE')] });
  }
  if (cert && new Date(cert.validTo) < new Date()) add('minor', 'Signing certificate has expired', `Valid until ${cert.validTo}`, 'Updates still install, but some stores refuse the file.', certificate(app));
  if (app.format === 'APK' && (app.manifest.attrs.isSplitRequired === true || meta.some((m) => /splits\.required$/.test(m.attrs.name) && m.attrs.value === true) || app.manifest.attrs.split)) add('critical', 'This is only one part of the app', 'It was taken from a phone or a store that splits apps, so it will not start alone.', 'Test the App Bundle (.aab), a universal APK or the whole package (.apks, .xapk).', { code: show.manifest(app, [app.manifest, ...meta.filter((m) => /splits\.required$/.test(m.attrs.name))], { wrong: ['isSplitRequired', 'split', 'value'], also: 0 }) });
  const abis = [...new Set(app.libraries().map((l) => l.abi))];
  if (abis.length && !abis.includes('arm64-v8a')) add(abis.some((a) => a.startsWith('arm')) ? 'major' : 'critical', 'App does not run on new phones', `Program parts only for: ${abis.join(', ')}. New phones need arm64-v8a.`, 'Build the native code for arm64-v8a too.', { log: [['Native libraries', files(app.libraries())]] });

  // Everything the manifest and the layouts name must exist in the code, or the app crashes at that point.
  if (app.dex().length) {
    const classes = new Set(), methods = new Map(), screens = new Map();
    // Android itself, and libraries that are part of the phone, are not in the file.
    const builtIn = /^(android\.|java\.|com\.google\.android\.maps\.|com\.android\.)/;
    for (const d of app.dex()) for (const c of d.classes) { classes.add(nice(c.name)); }
    const missing = app.components.filter((c) => c.tag !== 'activity-alias' && c.attrs.enabled !== false && c.name && !builtIn.test(c.name) && !classes.has(c.name)), names = (list) => some(list.map((c) => `${c.tag} ${c.name}`)), at = (list) => ({ code: show.manifest(app, list.slice(0, 4), { wrong: ['name'], also: 1 }) });
    if (app.applicationClass && !builtIn.test(app.applicationClass) && !classes.has(app.applicationClass)) missing.unshift({ ...application, name: app.applicationClass });
    const fatal = missing.filter((c) => /^(application|provider)$/.test(c.tag));
    if (fatal.length) add('critical', 'App crashes at the start: a part is missing', names(fatal), 'The manifest names a class that is not in the code. Check the spelling and the shrinking rules.', at(fatal));
    const [own, others] = [true, false].map((mine) => missing.filter((c) => !fatal.includes(c) && app.own(c.name) === mine));
    if (own.length) add('major', 'Declared parts are missing in the code', names(own), 'Opening them crashes the app. Remove them from the manifest or keep them when shrinking the code.', at(own));
    if (others.length) add('minor', 'Parts of a library are missing in the code', names(others), 'If the library opens them, the app crashes. Keep them when shrinking the code, or remove them from the manifest.', at(others));
    for (const l of app.layouts()) walk(l.root, (n) => {
      if (n.tag.includes('.') && !builtIn.test(n.tag) && !classes.has(n.tag)) screens.set(`${n.tag.split('.').pop()} in ${l.name}`, { l, n, bad: true });
      if (typeof n.attrs.onClick === 'string' && /^\w+$/.test(n.attrs.onClick)) methods.set(`${n.attrs.onClick}|${l.name}`, { l, n, wrong: ['onClick'] });
    });
    if (screens.size) add('major', 'A layout uses a view that is missing in the code', some([...screens.keys()]), 'Showing this screen crashes the app. Keep the class when shrinking the code.', { code: show.layouts(app, [...screens.values()]) });
    if (methods.size) {
      const known = new Set();
      for (const d of app.dex()) for (const c of d.classes) for (const m of c.methods) known.add(d.method(m.id).name);
      const dead = [...methods].filter(([m]) => !known.has(m.split('|')[0]));
      if (dead.length) add('major', 'Tapping a button crashes the app', `No function for: ${some(dead.map(([m]) => m.replace('|', ' in ')))}`, 'Add the function named in android:onClick, or keep it when shrinking the code.', { code: show.layouts(app, dead.map(([, x]) => x)) });
    }
  }
  const nowhere = app.res.all('string').filter((s) => !s.values.some((v) => !v.lang));
  if (nowhere.length) add('major', 'Texts exist only in some languages', some(nowhere.map((s) => s.key)), 'In every other language the app crashes when it shows them. Add them to the default language.', { code: show.strings(nowhere.slice(0, 4).flatMap((s) => [{ lang: '', key: s.key, wrong: true }, ...s.values.slice(0, 1).map((v) => ({ lang: v.lang, key: s.key, value: String(v.value ?? '') }))])) });
  return out;
}

const SERVICE_TYPES = { 1: 'DATA_SYNC', 2: 'MEDIA_PLAYBACK', 4: 'PHONE_CALL', 8: 'LOCATION', 16: 'CONNECTED_DEVICE', 32: 'MEDIA_PROJECTION', 64: 'CAMERA', 128: 'MICROPHONE', 256: 'HEALTH', 512: 'REMOTE_MESSAGING', 1024: 'SYSTEM_EXEMPTED', 8192: 'MEDIA_PROCESSING', 1073741824: 'SPECIAL_USE' };
/** Changes in newer Android versions that break apps. */
function newVersions(app) {
  const out = [], add = (severity, title, detail, fix, proof) => out.push(issue('compatibility', severity, title, detail, fix, proof)), { targetSdk } = app, all = ownCalls(app);
  const at = (list) => some([...new Set(list.map((c) => nice(c.caller)))]);
  const pending = targetSdk < 31 ? [] : all.filter((c) => c.owner === 'Landroid/app/PendingIntent;' && typeof c.args[3] === 'number' && !(c.args[3] & 0x06000000));
  if (pending.length) add('major', 'App crashes on Android 12 or newer', `PendingIntent without a "mutable" or "immutable" mark in ${at(pending)}`, 'Add PendingIntent.FLAG_IMMUTABLE.', calls(pending));
  const alarms = all.filter((c) => c.owner === 'Landroid/app/AlarmManager;' && app.own(c.caller));
  if (targetSdk >= 31 && alarms.length && !has(app, 'SCHEDULE_EXACT_ALARM', 'USE_EXACT_ALARM')) add('major', 'Exact alarms crash on Android 12 or newer', `Permission missing. Used in ${at(alarms)}`, 'Declare SCHEDULE_EXACT_ALARM, or use an inexact alarm.', calls(alarms, ['Missing in the manifest', permission('SCHEDULE_EXACT_ALARM')]));
  const notes = all.filter((c) => /NotificationManager(Compat)?;$/.test(c.owner) && c.name === 'notify' && app.own(c.caller));
  if (targetSdk >= 33 && notes.length && !has(app, 'POST_NOTIFICATIONS')) add('major', 'Notifications never appear on Android 13 or newer', `Permission missing. Used in ${at(notes)}`, 'Declare POST_NOTIFICATIONS and ask the user for it.', calls(notes, ['Missing in the manifest', permission('POST_NOTIFICATIONS')]));
  const front = all.filter((c) => c.name === 'startForeground' && app.own(c.caller));
  if (targetSdk >= 28 && front.length && !has(app, 'FOREGROUND_SERVICE')) add('major', 'Background service crashes on Android 9 or newer', 'The permission FOREGROUND_SERVICE is missing.', 'Declare it in the manifest.', calls(front, ['Missing in the manifest', permission('FOREGROUND_SERVICE')]));
  if (targetSdk >= 34) {
    const foreground = new Set(all.filter((c) => c.name === 'startForeground').map((c) => nice(c.caller)));
    const services = app.components.filter((c) => c.tag === 'service');
    const untyped = services.filter((s) => foreground.has(s.name) && !Number(s.attrs.foregroundServiceType));
    if (untyped.length) add('major', 'Background service crashes on Android 14 or newer', `No type for ${some(untyped.map((s) => s.name))}`, 'Add android:foregroundServiceType and the matching permission.', { code: show.manifest(app, untyped.slice(0, 3), { missing: ['foregroundServiceType'], also: 2 }) });
    const lacking = services.flatMap((s) => Object.entries(SERVICE_TYPES).filter(([bit, name]) => Number(s.attrs.foregroundServiceType) & Number(bit) && !has(app, `FOREGROUND_SERVICE_${name}`)).map(([, name]) => ({ s, name: `FOREGROUND_SERVICE_${name}` })));
    if (lacking.length) add('major', 'Background service has no permission for its type', some(lacking.map((x) => `${x.name} for ${x.s.name}`)), 'Declare the permission in the manifest. Without it Android 14 stops the app.', { code: show.manifest(app, [...new Set(lacking.map((x) => x.s))].slice(0, 3), { wrong: ['foregroundServiceType'], also: 1 }), log: [['Missing in the manifest', permission(...new Set(lacking.map((x) => x.name)))]] });
  }
  if (targetSdk >= 36 && app.application.attrs.enableOnBackInvokedCallback !== false) {
    const back = app.dex().flatMap((dex) => dex.classes.filter((c) => app.own(c.name) && /Activity;$/.test(c.parent)).flatMap((c) => c.methods.filter((m) => dex.method(m.id).name === 'onBackPressed').map((m) => ({ place: { dex, c, m } }))));
    if (back.length) add('major', 'Own back button handling no longer runs on Android 16', some(back.map((x) => nice(x.place.c.name))), 'Replace onBackPressed() with an OnBackPressedCallback.', { code: show.classes(back) });
  }
  if (targetSdk >= 33 && app.permissions.some((p) => short(p.name) === 'READ_EXTERNAL_STORAGE' && !(p.max < 33)) && !has(app, 'READ_MEDIA_IMAGES', 'READ_MEDIA_VIDEO', 'READ_MEDIA_AUDIO', 'MANAGE_EXTERNAL_STORAGE')) add('minor', 'Storage permission does nothing on Android 13 or newer', 'READ_EXTERNAL_STORAGE is ignored there.', 'Use the photo picker, or the READ_MEDIA permissions.', { code: show.manifest(app, asks(app, (n) => n === 'READ_EXTERNAL_STORAGE'), { wrong: ['name'] }) });
  if (targetSdk >= 31 && app.permissions.some((p) => /\.BLUETOOTH(_ADMIN)?$/.test(p.name) && !(p.max < 31)) && !has(app, 'BLUETOOTH_CONNECT', 'BLUETOOTH_SCAN', 'BLUETOOTH_ADVERTISE')) add('minor', 'Bluetooth needs a new permission since Android 12', 'Only the old BLUETOOTH permission is declared.', 'Declare BLUETOOTH_CONNECT or BLUETOOTH_SCAN and ask the user for it.', { code: show.manifest(app, asks(app, (n) => /^BLUETOOTH(_ADMIN)?$/.test(n)), { wrong: ['name'] }) });
  if (app.minSdk >= 33) add('minor', 'Many phones are too old for this app', `It needs Android ${version(app.minSdk)} or newer.`, 'Check in the Play Console how many of your users this excludes.', sdk(app, 'minSdkVersion'));
  return out;
}

function storeRules(app, { now = new Date() } = {}) {
  const out = [], add = (severity, title, detail, fix, proof) => out.push(issue('store', severity, title, detail, fix, proof)), { targetSdk, manifest, application } = app;
  if (targetSdk < PLAY_TARGET) add('major', 'Google Play refuses new versions of this app', `It is made for Android ${version(targetSdk)} (targetSdkVersion ${targetSdk}). Google Play asks for Android ${version(PLAY_TARGET)} (${PLAY_TARGET})${targetSdk < PLAY_VISIBLE ? `, and below Android ${version(PLAY_VISIBLE)} new users on newer phones cannot find the app` : ''}.`, `Set targetSdkVersion to ${PLAY_TARGET} and test on Android 16.`, sdk(app, 'targetSdkVersion'));
  const wide = app.libraries().filter((l) => /arm64|x86_64/.test(l.abi) && l.elf), narrow = wide.filter((l) => l.elf.align < PAGE), file = (l) => l.name.split('/').pop();
  const unaligned = app.bundle || narrow.length ? [] : wide.filter((l) => l.stored && !l.part && l.start() % PAGE);
  if (narrow.length || unaligned.length) add(targetSdk >= 35 ? 'major' : 'minor', 'Not ready for phones with 16 KB memory pages', `${some([...new Set([...narrow, ...unaligned].map(file))])}. ${targetSdk < 35 ? 'Required as soon as the app is made for Android 15 or newer.' : now < new Date('2027-02-01') ? 'From 1 February 2027 Google Play blocks updates without it.' : 'Google Play blocks updates without it.'}`, unaligned.length ? 'Run zipalign with -P 16, or use Android Gradle Plugin 8.5.1 or newer.' : 'Build native code with NDK r28 or newer, and update libraries that bring their own.', { log: [['Native libraries', files([...narrow, ...unaligned], (l) => (l.elf.align < PAGE ? `Built for pages of ${l.elf.align / 1024} KB` : `Starts at byte ${l.start()}, which cannot be divided by ${PAGE}`))], ...(app.bundle ? [] : [command(app, 'zipalign -c -P 16 -v 4 FILE')])] });
  const partner = { 'armeabi-v7a': 'arm64-v8a', armeabi: 'arm64-v8a', x86: 'x86_64' }, names = new Set(app.libraries().map((l) => `${l.abi}/${l.name.split('/').pop()}`));
  const alone = app.libraries().filter((l) => partner[l.abi] && !names.has(`${partner[l.abi]}/${l.name.split('/').pop()}`) && app.libraries().some((x) => x.abi === partner[l.abi]));
  if (alone.length) add('major', 'Native code without a 64-bit version', some(alone.map((l) => l.name.replace(/^lib\//, ''))), 'Google Play needs a 64-bit version of every native library.', { log: [['Only as 32-bit version', files(alone)]] });
  const { cert } = app.signature(), sensitive = app.permissions.map((p) => short(p.name)).filter((p) => /^(READ_SMS|SEND_SMS|RECEIVE_(SMS|MMS|WAP_PUSH)|READ_CALL_LOG|WRITE_CALL_LOG|PROCESS_OUTGOING_CALLS|MANAGE_EXTERNAL_STORAGE|QUERY_ALL_PACKAGES|REQUEST_INSTALL_PACKAGES|ACCESS_BACKGROUND_LOCATION|USE_EXACT_ALARM|USE_FULL_SCREEN_INTENT|READ_MEDIA_(IMAGES|VIDEO))$/.test(p));
  if (app.components.some((c) => c.attrs.permission === 'android.permission.BIND_ACCESSIBILITY_SERVICE')) sensitive.push('accessibility service');
  if (cert?.subject.includes('Android Debug')) add('major', 'Signed with a test certificate', 'Google Play refuses it.', 'Sign the release build with your own key.', certificate(app));
  else if (cert && new Date(cert.validTo) < KEY_UNTIL && !app.bundle) add('minor', 'Signing certificate ends too early for Google Play', `Valid until ${cert.validTo}. Google Play asks for 22 October 2033 or later.`, 'New apps need a key that is valid for at least 25 years.', certificate(app));
  if (application.attrs.testOnly === true) add('major', 'App is marked as a test build', 'android:testOnly is on. It cannot be published or installed by tapping it.', 'Build a release version.', { code: show.manifest(app, application, { wrong: ['testOnly'] }) });
  if (Number(manifest.attrs.versionCode) > 2100000000) add('major', 'Version number is too high for Google Play', `${manifest.attrs.versionCode}. The limit is 2,100,000,000.`, 'Use a smaller versionCode.', { code: show.manifest(app, manifest, { wrong: ['versionCode'], also: 1 }) });
  if (manifest.attrs.versionCode === undefined || manifest.attrs.versionCode === 0) add('major', 'Version number is missing', 'Without versionCode no update is possible.', 'Set versionCode and versionName.', { code: show.manifest(app, manifest, { [manifest.attrs.versionCode === 0 ? 'wrong' : 'missing']: ['versionCode'], also: 1 }) });
  if (/^com\.example\b/.test(app.pkg)) add('major', 'Google Play refuses the app name com.example', app.pkg, 'Choose your own application ID before the first release. It can never be changed.', { code: show.manifest(app, manifest, { wrong: ['package'], also: 1 }) });
  if (!application.attrs.icon) add('major', 'App has no icon', 'Phones show a grey standard picture.', 'Set android:icon.', { code: show.manifest(app, application, { missing: ['icon'], also: 2 }) });
  else if (app.minSdk < 33 && targetSdk >= 26 && app.res.size && !app.res.find(application.attrs.icon)?.values.some((v) => /\.xml$/.test(v.value))) add('info', 'No adaptive icon', 'On many phones the icon sits in a white circle.', 'Add an adaptive icon.', { code: show.manifest(app, application, { wrong: ['icon'], also: 1 }) });
  if (sensitive.length) add('minor', 'Google checks these permissions by hand', sensitive.join(', '), 'Remove what is not needed. For the rest, fill in the declaration in the Play Console before the release.', { code: show.manifest(app, [...asks(app, (n) => sensitive.includes(n)), ...app.components.filter((c) => c.attrs.permission === 'android.permission.BIND_ACCESSIBILITY_SERVICE')], (n) => ({ wrong: [n.tag === 'service' ? 'permission' : 'name'], also: 1 })) });
  if (!app.bundle && app.format === 'APK') add('info', 'New apps must be uploaded as an App Bundle', 'This file is an APK. That is fine for testing.', 'Build an .aab file for Google Play.', { log: [['Format of this file', app.format], ['Command that builds an App Bundle', './gradlew bundleRelease']] });
  return out;
}

function size(app) {
  const out = [], add = (severity, title, detail, fix, proof) => out.push(issue('size', severity, title, detail, fix, proof)), total = app.buf.length, mb = total / 1e6;
  if (mb > 60) add(mb > 200 ? 'major' : 'minor', 'App is a large download', `${mb.toFixed(0)} MB`, 'Many people cancel large downloads. Look at the largest parts first.', { log: [['Largest files', files([...app.files].sort((a, b) => b.packed - a.packed))]] });
  const groups = new Map();
  for (const f of app.files) if (f.size > 4096) groups.set(`${f.crc}-${f.size}`, [...(groups.get(`${f.crc}-${f.size}`) || []), f]);
  const double = [...groups.values()].filter((g) => g.length > 1), waste = double.reduce((s, g) => s + g.slice(1).reduce((x, f) => x + f.packed, 0), 0);
  if (waste > 100e3) add('minor', 'The same files are stored more than once', `${kb(waste)} wasted, such as ${some(double.sort((a, b) => b[0].size - a[0].size).map((g) => g[0].name), 2)}`, 'Keep one copy.', { log: [['Same content', double.slice(0, 6).map((g) => `${kb(g[0].packed)}: ${g.slice(0, 4).map((f) => f.name).join(' = ')}`).join('\n')]] });
  const pictures = app.files.filter((f) => /\.(png|jpe?g|bmp)$/i.test(f.name) && f.packed > 400e3).sort((a, b) => b.packed - a.packed);
  if (pictures.length) add('minor', 'Large pictures', some(pictures.map((f) => `${f.name} (${kb(f.packed)})`)), 'Save them as WebP and no larger than they are shown.', { log: [['Pictures', files(pictures)]] });
  const heavy = app.libraries().filter((l) => l.elf?.symbols);
  if (heavy.length) add('minor', 'Native code contains debug information', some([...new Set(heavy.map((l) => l.name.split('/').pop()))]), 'It makes the app larger and easier to take apart. Strip the release libraries.', { log: [['Native libraries', files(heavy)]] });
  const abis = new Set(app.libraries().map((l) => l.abi)), extra = app.libraries().filter((l) => l.abi !== 'arm64-v8a').reduce((s, l) => s + l.packed, 0);
  if (!app.bundle && app.format === 'APK' && abis.size > 1 && extra > 5e6) add('info', 'Contains program parts for other processors', `${kb(extra)} that a phone does not need`, 'An App Bundle sends every phone only its own part.', { log: [['Size for each processor', [...abis].map((a) => `${kb(app.libraries().filter((l) => l.abi === a).reduce((s, l) => s + l.packed, 0))}: ${a}`).join('\n')]] });
  return out;
}

/** What the file consists of, for the report. */
function parts(app) {
  const sum = { 'Program code': 0, 'Native libraries': 0, 'Pictures and screens': 0, 'Own files': 0, Other: 0 };
  for (const f of app.files) sum[/\.dex$/.test(f.name) ? 'Program code' : /\.so$/.test(f.name) ? 'Native libraries' : /(^|\/)res\/|resources\.(arsc|pb)$/.test(f.name) ? 'Pictures and screens' : /(^|\/)assets\//.test(f.name) ? 'Own files' : 'Other'] += f.packed;
  return Object.fromEntries(Object.entries(sum).filter(([, v]) => v));
}

function screens(app) {
  const out = [], add = (severity, title, detail, fix, proof) => out.push(issue('screens', severity, title, detail, fix, proof)), mine = app.components.filter((c) => c.tag === 'activity' && app.own(c.name));
  const FIXED = { 0: 'sideways', 1: 'upright', 6: 'sideways', 7: 'upright', 8: 'sideways', 9: 'upright', 11: 'sideways', 12: 'upright', 14: 'locked', landscape: 'sideways', portrait: 'upright' };
  const fixed = mine.filter((c) => FIXED[c.attrs.screenOrientation]);
  if (fixed.length) add('minor', 'Screens cannot be turned', `${fixed.length} of ${mine.length} are fixed, such as ${some(fixed.map((c) => `${c.name.split('.').pop()} (${FIXED[c.attrs.screenOrientation]})`), 2)}`, app.targetSdk >= 36 ? 'Android 16 ignores this on tablets and foldables, so the screens must work in both directions there.' : 'People who mount their phone or use a tablet need both directions (WCAG 1.3.4).', { code: show.manifest(app, fixed.slice(0, 4), { wrong: ['screenOrientation'], also: 1 }) });
  if (app.application.attrs.resizeableActivity === false || mine.some((c) => c.attrs.resizeableActivity === false)) add('minor', 'App refuses split screen', 'resizeableActivity is off.', 'Android 16 ignores this on large screens. Test the app in split screen and allow it.', { code: show.manifest(app, [app.application, ...mine].filter((c) => c.attrs.resizeableActivity === false).slice(0, 3), { wrong: ['resizeableActivity'], also: 1 }) });
  const small = kids(app.manifest, 'supports-screens')[0]?.attrs || {}, no = Object.keys(small).filter((k) => small[k] === false && /Screens$/.test(k));
  if (no.length) add('minor', 'App is hidden on some screen sizes', no.join(', '), 'Remove these limits if the app also works there.', { code: show.manifest(app, kids(app.manifest, 'supports-screens')[0], { wrong: no }) });
  const pictures = app.res.all('drawable').filter((r) => app.own(app.pkg) && r.values.some((v) => /\.(png|jpe?g|webp)$/.test(v.value)) && !/^(abc|design|mtrl|notification|common_|googleg|ic_call|exo)/.test(r.key));
  const blurry = pictures.filter((r) => Math.max(...r.values.map((v) => (v.density >= 65534 ? 640 : v.density || 160))) < 320);
  if (pictures.length > 4 && blurry.length > pictures.length / 2) add('minor', 'Pictures look blurry on sharp screens', `${blurry.length} of ${pictures.length} pictures have no sharp version`, 'Add xxhdpi versions or use vector pictures.', { log: [['Without a sharp version', blurry.slice(0, 12).map((r) => r.values[0].value).join('\n')]] });
  if (app.res.size && ![app.application, ...mine].some((c) => app.res.dark(c.attrs.theme)) && !['color', 'style', 'drawable'].some((t) => app.res.all(t).some((r) => !/^(abc|design|mtrl|m3|material|cardview|notification|androidx|theme_mtrl|Theme_|Base_|ThemeOverlay|Widget)/i.test(r.key) && r.values.some((v) => v.night)))) add('info', 'No dark theme', 'The app looks the same when the phone is set to dark.', 'Add dark colours, or test that nothing becomes unreadable.', { code: show.manifest(app, app.application, { wrong: ['theme'], also: 1 }) });
  return out;
}

const placeholders = (t) => [...String(t).matchAll(/%(?:(\d+)\$)?[-#+ 0,(]*\d*(?:\.\d+)?([a-zA-Z])/g)].filter((m) => m[2] !== 'n').map((m, i) => `${m[1] || i + 1}${/[dxo]/i.test(m[2]) ? 'd' : /[feg]/i.test(m[2]) ? 'f' : 's'}`);
// Texts that Google's libraries bring into an app. They have their own list of languages.
const BROUGHT = new RegExp(`^(${['abc_', 'mtrl_', 'm3_', 'm3c_', 'material_', 'androidx_', 'exo_', 'com_facebook', 'google_', 'gcm_', 'firebase', 'default_web', 'status_bar_', 'call_notification_', 'appbar_scrolling', 'bottom_?sheet_', 'side_sheet_', 'searchbar_scrolling', 'searchview_', 'character_counter_', 'clear_text_end_icon', 'error_a11y_label', 'error_icon_content', 'exposed_dropdown_menu', 'fab_transformation_', 'hide_bottom_view', 'icon_content_description', 'item_view_role', 'password_toggle_content', 'path_password_',
  'confirm_device_credential_', 'default_error_msg', 'fingerprint_', 'generic_error_', 'screen_lock_prompt', 'use_biometric_', 'expand_button_title', 'preference_copied', 'summary_collapsed_', 'v7_preference_', 'close_(drawer|sheet)$', 'default_(error_message|popup_window_title)$', 'dropdown_menu$', 'in_progress$', 'indeterminate$', 'navigation_menu$', 'not_selected$', 'range_(start|end)$', 'snackbar_pane_title', 'state_(empty|on|off)$', 'switch_role$', 'template_percent$', 'tooltip_(description|label|pane_description)$'].join('|')})`);
function languages(app) {
  const out = [], add = (severity, title, detail, fix, proof) => out.push(issue('languages', severity, title, detail, fix, proof));
  const base = (t) => t.values.find((v) => !v.lang)?.value, count = (t) => new Set(t.values.map((v) => v.lang)).size;
  let texts = app.res.all('string').filter((t) => typeof base(t) === 'string' && /\p{L}{2}/u.test(base(t)) && !/^(https?:|[\w.-]+\.(com|org|net)|[A-Z0-9_:]+$|[\w$]+(\.[\w$]+){2,}$)/.test(base(t)) && !BROUGHT.test(t.key));
  texts.sort((a, b) => count(b) - count(a)); // what most languages have is surely meant to be translated, so it is named first
  // Google's libraries bring up to about 150 texts in 85 languages. Those are not the app's own.
  if (texts.filter((t) => count(t) > 50).length < 150) texts = texts.filter((t) => count(t) <= 50);
  const langs = [...new Set(texts.flatMap((s) => s.values.map((v) => v.lang)))].filter(Boolean), real = langs.filter((l) => texts.filter((s) => s.values.some((v) => v.lang === l)).length >= Math.max(3, texts.length * 0.2));
  // en-GB may leave out what is the same as in "en".
  const incomplete = real.filter((l) => !/-/.test(l)).map((l) => [l, texts.filter((s) => !s.values.some((v) => v.lang === l || v.lang.startsWith(`${l}-`)))]).filter(([, gone]) => gone.length);
  if (incomplete.length) add('minor', 'Translations are incomplete', some(incomplete.map(([l, gone]) => `${l}: ${gone.length} of ${texts.length} texts missing`)), 'These texts appear in the default language. Translate them, or mark them translatable="false".', { code: show.strings(incomplete.slice(0, 3).flatMap(([lang, gone]) => gone.slice(0, 6).map((s) => ({ lang, key: s.key, wrong: true })))), log: [['Texts to translate', incomplete[0][1].slice(0, 8).map((s) => `${s.key}: ${base(s)}`).join('\n')]] });
  const wrong = [];
  for (const s of texts) { const known = placeholders(base(s)); for (const v of s.values) if (v.lang && typeof v.value === 'string' && placeholders(v.value).some((p) => !known.includes(p))) wrong.push({ s, v }); }
  if (wrong.length) add('major', 'A translation can crash the app', `Placeholders such as %1$s differ from the original: ${some(wrong.map(({ s, v }) => `${s.key} (${v.lang})`))}`, 'Use the same placeholders in every language.', { code: show.strings([...new Set(wrong.slice(0, 4).map((x) => x.s))].map((s) => ({ key: s.key, value: base(s) })).concat(wrong.slice(0, 4).map(({ s, v }) => ({ lang: v.lang, key: s.key, value: v.value, wrong: true })))) });
  const written = new Map();
  for (const l of app.layouts()) walk(l.root, (n) => { for (const k of ['text', 'hint', 'contentDescription']) if (typeof n.attrs[k] === 'string' && !/^[@?]/.test(n.attrs[k]) && /\p{L}{3}/u.test(n.attrs[k])) written.set(`"${n.attrs[k].slice(0, 40)}" in ${l.name}`, { l, n, wrong: [k], also: 0 }); });
  if (written.size) add('minor', 'Texts are written directly into the layout', some([...written.keys()]), 'They can never be translated. Move them to strings.xml.', { code: show.layouts(app, [...written.values()]) });
  const rtl = app.application.attrs.supportsRtl === true;
  if (!rtl && real.some((l) => /^(ar|iw|he|fa|ur)\b/.test(l))) add('major', 'Right-to-left languages are shown the wrong way round', `Offered: ${real.filter((l) => /^(ar|iw|he|fa|ur)\b/.test(l)).join(', ')}`, 'Set android:supportsRtl="true" and use start and end instead of left and right.', { code: show.manifest(app, app.application, { [app.application.attrs.supportsRtl === undefined ? 'missing' : 'wrong']: ['supportsRtl'], also: 1 }) });
  if (real.length > 1 && !app.application.attrs.localeConfig) add('info', 'Language cannot be chosen in the phone settings', `${real.length + 1} languages offered`, 'Add android:localeConfig (Android 13).', { code: show.manifest(app, app.application, { missing: ['localeConfig'], also: 1 }) });
  app.languages = real;
  return out;
}

const dp = (v) => (typeof v === 'string' && /^[\d.]+dp$/.test(v) ? parseFloat(v) : null);
/** Reads the app's own screen layouts. Screens drawn in code (Compose, Flutter, React Native, games) can only be tested on a phone. */
function accessibility(app) {
  const layouts = app.layouts(), found = { nameless: [], picture: [], field: [], tiny: [], fixedText: [], smallText: [] };
  if (layouts.length < 1) return null;
  for (const l of layouts) {
    const labelled = new Set();
    walk(l.root, (n) => { if (n.attrs.labelFor) labelled.add(n.attrs.labelFor); });
    walk(l.root, (n, parent) => {
      const { attrs: a } = n, tag = n.tag.split('.').pop(), me = `${label(n, app.res)} in ${l.name}`, at = (missing, wrong, more = '') => ({ me: me + more, l, n, missing, wrong, also: 2 }), value = (k) => (a[k] === undefined ? '' : String(app.res.value(a[k]) ?? ''));
      const hidden = a.importantForAccessibility === 2 || a.importantForAccessibility === 4, named = value('contentDescription').trim(), tappable = a.clickable === true || !!a.onClick || /ImageButton|FloatingActionButton$|^Button$|CheckBox|Switch|RadioButton/.test(tag);
      if (!hidden && !named) {
        if (/ImageButton$|FloatingActionButton$/.test(tag) || (/ImageView$/.test(tag) && tappable)) found.nameless.push(at(['contentDescription']));
        else if (/^(AppCompat)?ImageView$/.test(tag) && a.contentDescription === undefined) found.picture.push(at(['contentDescription']));
      }
      if (/EditText$/.test(tag) && !value('hint').trim() && !named && !labelled.has(a.id) && !(/TextInputLayout$/.test(parent?.tag || '') || (parent && String(app.res.value(parent.attrs.hint) ?? '').trim()))) found.field.push(at(['hint']));
      if (tappable) { const w = dp(app.res.value(a.layout_width)), h = dp(app.res.value(a.layout_height)), low = (x, min) => x !== null && x > 0 && x < 48 && !(dp(app.res.value(min)) >= 48); if (low(w, a.minWidth) || low(h, a.minHeight)) found.tiny.push(at([], ['layout_width', 'layout_height'], ` (${w ?? '?'} x ${h ?? '?'} dp)`)); }
      const text = app.res.value(a.textSize);
      if (typeof text === 'string' && /^[\d.]+(dp|px|pt|mm|in)$/.test(text)) found.fixedText.push(at([], ['textSize'], ` (${text})`));
      if (typeof text === 'string' && /sp$/.test(text) && parseFloat(text) < 12) found.smallText.push(at([], ['textSize'], ` (${text})`));
    });
  }
  const out = [], add = (list, severity, title, fix) => list.length && out.push(issue('accessibility', severity, title, `${list.length} found: ${some(list.map((x) => x.me))}`, fix, { code: show.layouts(app, list) }));
  add(found.nameless, 'major', 'Buttons without a name', 'Blind people hear only "button". Add android:contentDescription, or set it in the code.');
  add(found.field, 'major', 'Input fields without a label', 'Add android:hint, or a label with android:labelFor.');
  add(found.tiny, 'minor', 'Buttons are too small to tap safely', 'Make them at least 48 x 48 dp.');
  add(found.fixedText, 'minor', 'Text does not grow with the phone setting', 'Use sp instead of dp or px for text sizes.');
  add(found.smallText, 'minor', 'Very small text', 'Use at least 12 sp.');
  add(found.picture, 'info', 'Pictures without a description', 'Describe pictures that carry meaning. Mark decoration with importantForAccessibility="no".');
  return out;
}

/** Android opens web links in the app only when the website confirms the app. */
async function appLinks(app, { get = fetch, single } = {}) {
  const out = [], hosts = new Set();
  for (const c of app.components) for (const f of kids(c, 'intent-filter')) if (f.attrs.autoVerify === true) for (const d of kids(f, 'data')) if (d.attrs.host && !String(d.attrs.host).startsWith('*')) hosts.add(String(app.res.value(d.attrs.host)));
  if (!hosts.size) return null;
  const print = app.signature().cert?.fingerprint256;
  await Promise.all([...hosts].slice(0, 10).map(async (h) => {
    const url = `https://${h}/.well-known/assetlinks.json`, proof = (answer) => ({ did: [`Open ${url}`], see: answer, log: [['Expected in this file', JSON.stringify([{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: app.pkg, sha256_cert_fingerprints: [print || '…'] } }], null, 1)], ['Command', `curl -i '${url}'`]] });
    const ask = () => inTime(15000, async (signal) => { const r = await get(url, { redirect: 'manual', signal }); if (r.status !== 200) throw new Error(`HTTP ${r.status}`); return JSON.parse(await r.text()); });
    let list;
    try { list = await ask().catch(async (e) => { if (single) throw e; await wait(2000); return ask(); }); } catch (e) { // the website may have been busy for a moment
      out.push(issue('applinks', 'major', 'Links open the browser instead of the app', `${url}: ${String(e.cause?.code || e.message).slice(0, 80)}`, 'Publish this file on the website. Android reads it when the app is installed.', proof(`The website does not give this file: ${String(e.cause?.code || e.message).slice(0, 80)}`))); return;
    }
    const mine = [].concat(list).filter((x) => x?.target?.package_name === app.pkg);
    if (!mine.length) out.push(issue('applinks', 'major', 'Links open the browser instead of the app', `${url} does not name ${app.pkg}`, 'Add the app to this file.', proof(`The file does not name ${app.pkg}`)));
    else if (print && !mine.some((x) => (x.target.sha256_cert_fingerprints || []).includes(print))) out.push(issue('applinks', 'minor', 'Website confirms the app with another certificate', url, 'This is normal for test builds and when Google signs the app. Otherwise add the fingerprint of this certificate.', proof('The file names the app with another fingerprint')));
  }));
  return out;
}

module.exports = { installing, newVersions, storeRules, size, parts, screens, languages, accessibility, appLinks, launcher, short, version, asks, sdk, certificate, parseXml };
