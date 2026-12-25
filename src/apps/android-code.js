// Android checks that read the program code: security, secrets, privacy and outside libraries.
const { issue, some } = require('../util');
const { findSecrets } = require('../secrets');
const { libraryIssues, atLeast } = require('../web/libraries');
const { findCalls, fixedAnswer, nice } = require('./dex');
const { kids, parseXml, walk } = require('./xml');
const { launcher, short, asks, sdk, certificate } = require('./android');
const { excerpt } = require('../proof');
const show = require('./show');

const WEAK = /^(DES|DESede|RC2|RC4|ARC4|ARCFOUR|Blowfish)(\/|$)/i, NO_MIX = /^AES$|^AES\/ECB\//i;
const OLD_TLS = /^(SSL|SSLv\d.*|TLSv1|TLSv1\.1)$/;
/**
 * [class, function, method, severity, title, how to fix, test(values the function is called with)]
 * The test sees only values that are fixed in the code. It returns what to show, or something false.
 * "own" in the last place: only calls from the app's own code count, not from libraries.
 */
const RULES = [
  ['android/webkit/SslErrorHandler', 'proceed', 'security', 'major', 'Certificate errors are ignored', 'Remove onReceivedSslError or call handler.cancel(). Google Play also refuses such apps.', () => 'Web view shows pages with a wrong certificate'],
  ['android/webkit/WebSettings', 'setAllowUniversalAccessFromFileURLs', 'security', 'major', 'Web pages in the app can read its private files', 'Set it to false.', (a) => a[1] === 1 && 'Access from file addresses is switched on'],
  ['android/webkit/WebSettings', 'setAllowFileAccessFromFileURLs', 'security', 'major', 'Web pages in the app can read its private files', 'Set it to false.', (a) => a[1] === 1 && 'Access from file addresses is switched on'],
  ['android/webkit/WebSettings', 'setMixedContentMode', 'security', 'minor', 'Secure pages in the app may load insecure parts', 'Use MIXED_CONTENT_NEVER_ALLOW.', (a) => a[1] === 0 && 'Mixed content is always allowed'],
  ['android/webkit/WebView', 'setWebContentsDebuggingEnabled', 'security', 'minor', 'Web views can be inspected over USB', 'Switch it on only in test builds.', (a) => a[0] === 1 && 'Debugging is switched on in the code'],
  ['android/webkit/WebView', 'addJavascriptInterface', 'security', 'info', 'Web pages can call functions of the app', 'Load only your own pages in this web view.', () => 'addJavascriptInterface is used', 'own'],
  ['javax/net/ssl/SSLContext', 'getInstance', 'security', 'minor', 'Outdated encryption for connections', 'Use "TLS" and let Android choose the newest version.', (a) => OLD_TLS.test(a[0]) && a[0]],
  ['org/apache/http/conn/ssl/AllowAllHostnameVerifier', '<init>', 'security', 'major', 'Certificate checks are switched off', 'Remove it. Anyone in the same Wi-Fi can read and change the data.', () => 'Accepts certificates of any website'],
  ['javax/crypto/Cipher', 'getInstance', 'security', 'minor', 'Weak encryption', 'Use AES/GCM/NoPadding with a new random start value each time.', (a) => typeof a[0] === 'string' && (WEAK.test(a[0]) || NO_MIX.test(a[0])) && (a[0].toUpperCase() === 'AES' ? 'AES without a mode means ECB' : a[0])],
  ['javax/crypto/spec/SecretKeySpec', '<init>', 'security', 'major', 'Encryption key is written in the code', 'Create the key on the phone in the Android Keystore, or keep it on the server.', (a) => a[1]?.from !== undefined && a[1].from.length > 3 && 'Anyone who opens the app file can read the key'],
  ['javax/crypto/spec/IvParameterSpec', '<init>', 'security', 'minor', 'Encryption always starts with the same value', 'Create a new random start value (IV) each time.', (a) => a[1]?.from !== undefined && 'Fixed IV'],
  ['java/security/KeyPairGenerator', 'initialize', 'security', 'minor', 'Encryption keys are too short', 'Use at least 2048 bits for RSA.', (a) => a[1] >= 512 && a[1] < 2048 && a[1] !== 521 && `${a[1]} bits`],
  ['*', 'openFileOutput', 'security', 'major', 'Files are open to all other apps', 'Use MODE_PRIVATE. Android 7 and newer stop the app here.', (a) => (a[2] === 1 || a[2] === 2) && 'World-readable or world-writable file'],
  ['*', 'getSharedPreferences', 'security', 'major', 'Files are open to all other apps', 'Use MODE_PRIVATE. Android 7 and newer stop the app here.', (a) => (a[2] === 1 || a[2] === 2) && 'World-readable or world-writable settings'],
  ['dalvik/system/DexClassLoader', '<init>', 'security', 'minor', 'App loads program code while it runs', 'Google Play forbids code from outside the store. Ship it in the app.', () => 'DexClassLoader is used', 'own'],
  ['java/security/MessageDigest', 'getInstance', 'security', 'info', 'Old checksum method', 'Fine for file names. Not for passwords, signatures or tokens: use SHA-256 or a password method.', (a) => /^(MD5|SHA-?1)$/i.test(a[0]) && a[0], 'own'],
  ['android/util/Log', 'v', 'security', 'info', 'Writes messages to the system log', 'Check that no personal data is in them, and remove them from the release.', () => 'Log.v', 'own'],
  ['android/util/Log', 'd', 'security', 'info', 'Writes messages to the system log', 'Check that no personal data is in them, and remove them from the release.', () => 'Log.d', 'own'],
  ...['getDeviceId', 'getImei', 'getMeid', 'getSubscriberId', 'getSimSerialNumber', 'getLine1Number'].map((n) => ['android/telephony/TelephonyManager', n, 'privacy', 'minor', 'Reads numbers that identify the phone', 'Android 10 and newer block this for normal apps. Create a random ID instead.', () => n]),
  ['android/net/wifi/WifiInfo', 'getMacAddress', 'privacy', 'minor', 'Reads numbers that identify the phone', 'Android 10 and newer block this for normal apps. Create a random ID instead.', () => 'getMacAddress', 'own'],
  ['android/content/pm/PackageManager', 'getInstalledPackages', 'privacy', 'minor', 'Looks at the list of installed apps', 'Google Play treats this list as personal data. Ask only for the apps you need.', () => 'getInstalledPackages', 'own'],
  ['android/content/pm/PackageManager', 'getInstalledApplications', 'privacy', 'minor', 'Looks at the list of installed apps', 'Google Play treats this list as personal data. Ask only for the apps you need.', () => 'getInstalledApplications', 'own'],
  ['android/content/ClipboardManager', 'getPrimaryClip', 'privacy', 'info', 'Reads the clipboard', 'Android 12 and newer tell the user each time. Read it only after a tap.', () => 'getPrimaryClip', 'own'],
];

// Companies whose code watches how people use an app or shows them advertising, found by the start of their class names.
const TRACKERS = {
  'Google Analytics for Firebase': /^com\/google\/(firebase\/analytics|android\/gms\/measurement)\//, 'Firebase Crashlytics': /^com\/google\/firebase\/crashlytics\//, 'Google AdMob': /^com\/google\/android\/gms\/ads\/(AdView|MobileAds|interstitial|rewarded)/,
  'Facebook App Events': /^com\/facebook\/appevents\//, 'Facebook Audience Network': /^com\/facebook\/ads\//, AppsFlyer: /^com\/appsflyer\//, Adjust: /^com\/adjust\/sdk\//, Branch: /^io\/branch\/referral\//, Mixpanel: /^com\/mixpanel\//, Amplitude: /^com\/amplitude\//,
  Segment: /^com\/segment\/analytics\//, Flurry: /^com\/flurry\//, 'Unity Ads': /^com\/unity3d\/(ads|services\/ads)\//, AppLovin: /^com\/applovin\//, ironSource: /^com\/ironsource\//, Vungle: /^com\/vungle\//, Chartboost: /^com\/chartboost\//, InMobi: /^com\/inmobi\//,
  Mintegral: /^com\/mbridge\//, Pangle: /^com\/bytedance\/sdk\//, 'TikTok Business': /^com\/tiktok\/(appevents|TikTokBusinessSdk)/, Criteo: /^com\/criteo\//, Taboola: /^com\/taboola\//, OneSignal: /^com\/onesignal\//, Braze: /^com\/(braze|appboy)\//, CleverTap: /^com\/clevertap\//,
  MoEngage: /^com\/moengage\//, Airship: /^com\/urbanairship\//, Leanplum: /^com\/leanplum\//, Localytics: /^com\/localytics\//, Kochava: /^com\/kochava\//, Singular: /^com\/singular\/sdk\//, Comscore: /^com\/comscore\//, 'New Relic': /^com\/newrelic\//, Sentry: /^io\/sentry\//,
  Bugsnag: /^com\/bugsnag\//, Instabug: /^com\/instabug\//, 'Yandex AppMetrica': /^(com\/yandex\/metrica|io\/appmetrica)\//, MyTracker: /^com\/my\/tracker\//, 'Huawei Analytics': /^com\/huawei\/hms\/analytics\//, Umeng: /^com\/umeng\//, 'Tencent Bugly': /^com\/tencent\/bugly\//, Hotjar: /^com\/hotjar\//, 'Microsoft Clarity': /^com\/microsoft\/clarity\//, Smartlook: /^com\/smartlook\//, UXCam: /^com\/uxcam\//,
};
const CRASH_ONLY = ['Firebase Crashlytics', 'Sentry', 'Bugsnag', 'Instabug', 'New Relic'];

/** Reads all program code once and collects findings, trackers and class facts. */
function readCode(app) {
  if (app.code) return app.code;
  const found = new Map(), trackers = new Map(), own = { total: 0, renamed: 0, names: [] }, wanted = new Map(RULES.flatMap((r) => [[r[1] === '<init>' ? `L${r[0]};` : r[1], true]]));
  const byName = new Map();
  for (const r of RULES) { const k = r[1]; if (!byName.has(k)) byName.set(k, []); byName.get(k).push(r); }
  const add = (method, severity, title, fix, detail, caller, hit) => {
    const k = `${method}|${title}`;
    if (!found.has(k)) found.set(k, { method, severity, title, fix, details: new Set(), callers: new Set(), hits: [], n: 0 });
    const f = found.get(k); f.details.add(detail); f.callers.add(nice(caller)); f.n++; f.hits.push({ ...hit, own: app.own(caller) });
  };
  for (const d of app.dex()) {
    for (const c of d.classes) {
      const name = c.name.slice(1);
      if (c.name.startsWith('L')) for (const [t, re] of Object.entries(TRACKERS)) if (!trackers.has(t) && re.test(name)) trackers.set(t, nice(c.name).split('.').slice(0, 4).join('.'));
      if (app.own(c.name)) { own.total++; if (/\/[a-z]{1,2}\d?(\$\w+)?;$/.test(c.name)) own.renamed++; else if (own.names.length < 8 && !/\$|\/(R|BuildConfig);/.test(c.name)) own.names.push(nice(c.name)); }
      const trusts = c.interfaces.some((i) => i === 'Ljavax/net/ssl/X509TrustManager;') || c.parent === 'Ljavax/net/ssl/X509ExtendedTrustManager;', verifies = c.interfaces.includes('Ljavax/net/ssl/HostnameVerifier;');
      if (trusts || verifies) for (const m of c.methods) {
        const n = d.method(m.id).name, answer = fixedAnswer(d, m.code), hit = { place: { dex: d, c, m }, note: answer === 1 ? ' { return true; }' : ' { }' };
        if (trusts && n === 'checkServerTrusted' && answer === 'nothing') add('security', 'major', 'Certificate checks are switched off', 'Remove it. Anyone in the same Wi-Fi can read and change the data. Google Play also refuses such apps.', 'Accepts any certificate', c.name, hit);
        if (verifies && n === 'verify' && answer === 1) add('security', 'major', 'Certificate checks are switched off', 'Remove it. Anyone in the same Wi-Fi can read and change the data. Google Play also refuses such apps.', 'Accepts certificates of any website', c.name, hit);
      }
    }
    findCalls(d, wanted, (call) => {
      for (const [owner, , method, severity, title, fix, test, scope] of byName.get(call.name) || []) {
        if (owner !== '*' && call.owner !== `L${owner};`) continue;
        if (scope === 'own' ? !app.own(call.caller) : /^L(androidx|android\/support)\//.test(call.caller)) continue;
        const detail = test(call.args);
        if (detail) add(method, severity, title, fix, detail, call.caller, { place: call.place, text: show.call(call, /^javax\/crypto\/spec\//.test(owner)) }); // keys stay secret
      }
    });
  }
  app.code = { issues: [...found.values()].map((f) => issue(f.method, f.severity, f.title, `${[...f.details].slice(0, 3).join(', ')}. ${f.n > 1 ? `${f.n} places, such as ` : 'In '}${some([...f.callers], 2)}`, f.fix, { code: show.classes(f.hits.sort((a, b) => b.own - a.own)) })), trackers: [...trackers.keys()], packages: trackers, own };
  return app.code;
}

/** The network rules file of the app: which certificates and unencrypted addresses it accepts. */
function networkRules(app) {
  const ref = app.application.attrs.networkSecurityConfig, file = ref && app.res.value(ref), known = ref && app.res.find(ref), entry = typeof file === 'string' && app.get(file);
  if (!entry) return null;
  const out = { name: known ? `res/${known.type}/${known.key}.xml` : file, clear: [], userCerts: false, pins: false, oldPins: [], at: { clear: [], user: [], old: [] } };
  walk(parseXml(entry.data()), (n, parent) => {
    const domains = kids(n, 'domain').map((d) => d.text || '').filter(Boolean), where = n.tag === 'base-config' ? 'all addresses' : domains.join(', ') || 'some addresses';
    if (/^(base|domain)-config$/.test(n.tag) && String(n.attrs.cleartextTrafficPermitted) === 'true') { out.clear.push(where); out.at.clear.push(n); }
    if (n.tag === 'certificates' && n.attrs.src === 'user' && parent?.tag === 'trust-anchors' && !n.debugOnly) { out.userCerts = true; out.at.user.push(n); }
    if (n.tag === 'debug-overrides') walk(n, (x) => { x.debugOnly = true; });
    if (n.tag === 'pin-set') { out.pins = true; if (n.attrs.expiration && new Date(n.attrs.expiration) < new Date()) { out.oldPins.push(String(n.attrs.expiration)); out.at.old.push(n); } }
  });
  return out;
}

function security(app) {
  const code = readCode(app), out = code.issues.filter((i) => i.method === 'security'), add = (severity, title, detail, fix, proof) => out.push(issue('security', severity, title, detail, fix, proof)), a = app.application.attrs, { targetSdk } = app;
  const onApp = (key) => ({ code: show.manifest(app, app.application, { [a[key] === undefined ? 'missing' : 'wrong']: [key], also: 1 }) }), rules = (list, wrong) => ({ code: show.parts(net.name, app, list, (n) => ({ wrong, inside: kids(n, 'domain').slice(0, 3) })) });
  if (a.debuggable === true) add('critical', 'App is open for debugging', 'Anyone who holds the phone can read all data of the app.', 'Build a release version. android:debuggable must be off.', onApp('debuggable'));
  const net = networkRules(app);
  if (!app.permissions.some((p) => short(p.name) === 'INTERNET')) { /* this app cannot send anything */ }
  else if (net ? net.clear.includes('all addresses') : a.usesCleartextTraffic === true || (a.usesCleartextTraffic === undefined && targetSdk < 28)) add('major', 'Unencrypted connections are allowed', 'The app may send data over http://', 'Set android:usesCleartextTraffic="false", and allow single addresses only if there is no other way.', net ? rules(net.at.clear, ['cleartextTrafficPermitted']) : onApp('usesCleartextTraffic'));
  else if (net?.clear.length) add('minor', 'Unencrypted connections are allowed for some addresses', some(net.clear), 'Use HTTPS there too.', rules(net.at.clear, ['cleartextTrafficPermitted']));
  if (net?.userCerts || targetSdk < 24) add('minor', 'App trusts certificates that a user or a company installed', 'Others can read along on such phones.', 'Trust only system certificates in the release.', net?.userCerts ? rules(net.at.user, ['src']) : sdk(app, 'targetSdkVersion'));
  if (net?.oldPins.length) add('major', 'Certificate pins have expired', net.oldPins.join(', '), 'The extra protection is off. Add the new pins and a new date.', rules(net.at.old, ['expiration']));
  // Android 12 and newer read dataExtractionRules, older versions fullBackupContent.
  if (a.allowBackup !== false && !a.fullBackupContent && !a.dataExtractionRules) add('minor', 'All app data goes into the phone backup', 'No backup rules are set.', 'Exclude logins and private data with android:dataExtractionRules and android:fullBackupContent.', { code: show.manifest(app, app.application, { wrong: a.allowBackup === undefined ? [] : ['allowBackup'], missing: ['dataExtractionRules', 'fullBackupContent'], also: 0 }) });
  const levels = new Map(kids(app.manifest, 'permission').map((p) => [String(p.attrs.name), Number(p.attrs.protectionLevel || 0) & 15]));
  const open = app.components.filter((c) => {
    const exported = c.attrs.exported ?? (kids(c, 'intent-filter').length > 0 || (c.tag === 'provider' && targetSdk < 17));
    const guard = c.attrs.permission || (c.tag === 'provider' && c.attrs.readPermission && c.attrs.writePermission);
    // A permission that every app may simply ask for is no protection.
    const weak = guard && levels.has(String(guard)) && levels.get(String(guard)) < 2;
    const browsable = kids(c, 'intent-filter').some((f) => kids(f, 'category').some((x) => x.attrs.name === 'android.intent.category.BROWSABLE'));
    return exported && c.attrs.enabled !== false && (!guard || weak) && !launcher(c) && !browsable && app.own(c.name);
  });
  const data = open.filter((c) => c.tag === 'provider'), rest = open.filter((c) => c.tag !== 'provider'), shown = (list) => ({ code: show.manifest(app, list.slice(0, 4), (c) => ({ [c.attrs.exported === undefined ? 'missing' : 'wrong']: ['exported'], also: 2, inside: kids(c, 'intent-filter').flatMap((f) => kids(f, 'action')).slice(0, 2) })) });
  if (data.length) add('major', 'Other apps can read or change data of the app', some(data.map((c) => c.name)), 'Set android:exported="false" on this provider, or protect it with a permission of level "signature".', shown(data));
  if (rest.length) add('minor', 'Other apps can start parts of the app', some(rest.map((c) => `${c.tag} ${c.name}`)), 'Set android:exported="false" if only your own app uses them. Otherwise check everything they receive.', shown(rest));
  const taking = app.components.filter((c) => c.tag === 'provider' && c.attrs.grantUriPermissions === true && c.attrs.exported === true);
  if (taking.length) add('major', 'Files of the app are shared with every app', some(taking.map((c) => c.name)), 'A FileProvider must have android:exported="false".', { code: show.manifest(app, taking.slice(0, 3), { wrong: ['exported', 'grantUriPermissions'], also: 1 }) });
  const unsafe = kids(app.application, 'meta-data').filter((m) => m.attrs.name === 'android.webkit.WebView.EnableSafeBrowsing' && m.attrs.value === false);
  if (unsafe.length) add('minor', 'Protection against dangerous websites is off', 'EnableSafeBrowsing is false.', 'Remove this setting.', { code: show.manifest(app, unsafe, { wrong: ['value'] }) });
  const { cert } = app.signature(), bits = cert?.publicKey.asymmetricKeyDetails?.modulusLength;
  if (bits && bits < 2048) add('major', 'Signing key is too short', `${bits} bits`, 'Move to a key of at least 2048 bits with key rotation.', certificate(app));
  const libs = app.libraries().filter((l) => l.elf && l.abi === (app.libraries().some((x) => x.abi === 'arm64-v8a') ? 'arm64-v8a' : l.abi)), file = (l) => l.name.split('/').pop();
  const run = libs.filter((l) => l.elf.runnableStack), bare = libs.filter((l) => !l.elf.relro || !l.elf.guarded);
  if (run.length) add('major', 'Native code may run from data memory', some(run.map(file)), 'Build without an executable stack (-Wl,-z,noexecstack).', { log: [['Native libraries', show.files(run, () => 'Its stack (GNU_STACK) may be executed')], show.command(app, `unzip -qoj FILE '${run[0].name}' && readelf -lW ${file(run[0])} | grep GNU_STACK`)] });
  if (bare.length) add('info', 'Native code without the usual protection', some(bare.map(file)), 'Build with -fstack-protector-strong and -Wl,-z,relro,-z,now. Very small libraries may not need it.', { log: [['Native libraries', show.files(bare, (l) => [!l.elf.relro && 'no read-only tables (RELRO)', !l.elf.guarded && 'no stack protector'].filter(Boolean).join(', '))]] });
  if (code.own.total > 30 && code.own.renamed < code.own.total * 0.2) add('info', 'Code is easy to read for others', `${code.own.total - code.own.renamed} of ${code.own.total} own classes have their real names`, 'Switch on R8 (minifyEnabled) for the release. It also makes the app smaller.', { log: [['Names in the program code', code.own.names.join('\n')]] });
  const http = new Set();
  for (const f of app.files) if (/(^|\/)classes\d*\.dex$/.test(f.name)) {
    // Only texts that start with the address. Links in the middle of a sentence are documentation.
    const code = f.data().toString('latin1');
    for (const m of code.matchAll(/http:\/\/(?!schemas?\.|www\.w3\.org|w3\.org|(?:www\.)?apache\.org|xml\.|xmlpull|example\.|www\.example|localhost|127\.|10\.0\.2\.2|ns\.adobe|java\.sun|purl\.org|www\.slf4j|logback|javax\.|json-schema|ibm\.com|www\.openuri|relaxng|exslt|iptc|cipa\.jp|www\.google\.com|maps\.google\.com|goo\.gl|g\.co|developer\.android|play\.google|market\.android|hostname\/|www\.unicode|publicsuffix|dashif\.org|(?:www\.)?youtube\.com\/streaming)[a-z0-9-]+(?:\.[a-z0-9-]+)+[\w./-]*/gi)) if (code.charCodeAt(m.index - 1) === code.indexOf('\0', m.index) - m.index) http.add(m[0]);
  }
  if (http.size) add('minor', 'Unencrypted addresses in the code', some([...http]), 'Use https:// so that nobody can read or change the data on the way.', { code: show.used(app, (s) => s.startsWith('http://') && [...http].slice(0, 6).some((h) => s.startsWith(h))) });
  return out;
}

const PRIVATE_FILES = /(^|\/)(\.env(\.\w+)?|\.git\/|\.npmrc|id_[dr]sa|[^/]+\.(jks|keystore|p12|pfx|bks|key|sql|bak|map)|keystore\.properties|local\.properties|docker-compose\.yml|serviceaccount[^/]*\.json)$/i;
/** app: with it, a key in the program code is shown with the class that uses it. */
function secrets(files, app) {
  const method = 'secrets', out = new Map(), add = (i) => { const k = i.title + i.detail.split(' in ')[0]; if (!out.has(k)) out.set(k, i); };
  for (const f of files) {
    if (f.size > 60e6 || !f.size || /\.(png|jpe?g|webp|gif|mp3|mp4|ogg|ttf|otf|woff2?|kotlin_\w+|version|RSA|SF|MF)$/i.test(f.name)) continue;
    let text; try { text = f.data().toString('latin1'); } catch { continue; }
    const place = app && ((secret) => { const at = /\.dex$/.test(f.name) ? show.used(app, (s) => s.includes(secret), secret) : /^resources\.(arsc|pb)$/.test(f.name) ? show.withText(app, secret) : []; return at.length ? at : null; });
    for (const i of show.inFile(app, f.name, findSecrets(method, text, f.name, place))) add(i);
    // Texts inside compiled tables are often stored with two bytes per letter.
    if (/\.(arsc|xml|strings|plist)$/.test(f.name) && text.includes('A\0')) for (const i of show.inFile(app, f.name, findSecrets(method, text.replace(/\0/g, ''), f.name, place))) add(i);
    if (/service_account"/.test(text) && /"private_key"/.test(text)) add(issue(method, 'critical', 'Secret in the code: Google service account', f.name, 'Delete this key in the Google Cloud console and keep it on the server only.', { code: excerpt(f.name, text, 'service_account"', { around: 2 }) }));
  }
  const odd = files.filter((f) => PRIVATE_FILES.test(f.name));
  if (odd.length) add(issue(method, odd.some((f) => /\.(jks|keystore|p12|pfx|key)$|id_[dr]sa|service/i.test(f.name)) ? 'major' : 'minor', 'Private files inside the app', some(odd.map((f) => f.name)), 'Everyone can open the app file and read them. Leave them out of the build.', { log: [['Files', odd.slice(0, 12).map((f) => f.name).join('\n')]] }));
  return [...out.values()];
}

const PERSONAL = { READ_CONTACTS: 'contacts', WRITE_CONTACTS: 'contacts', ACCESS_FINE_LOCATION: 'exact location', ACCESS_COARSE_LOCATION: 'location', ACCESS_BACKGROUND_LOCATION: 'location while closed', RECORD_AUDIO: 'microphone', CAMERA: 'camera', READ_SMS: 'messages', RECEIVE_SMS: 'messages', SEND_SMS: 'sending messages', READ_CALL_LOG: 'call list', WRITE_CALL_LOG: 'call list', CALL_PHONE: 'phone calls', READ_PHONE_STATE: 'phone state', READ_PHONE_NUMBERS: 'phone number', READ_CALENDAR: 'calendar', WRITE_CALENDAR: 'calendar', BODY_SENSORS: 'body sensors', ACTIVITY_RECOGNITION: 'movement', READ_MEDIA_IMAGES: 'photos', READ_MEDIA_VIDEO: 'videos', READ_EXTERNAL_STORAGE: 'files', WRITE_EXTERNAL_STORAGE: 'files', MANAGE_EXTERNAL_STORAGE: 'all files', SYSTEM_ALERT_WINDOW: 'drawing over other apps', QUERY_ALL_PACKAGES: 'list of installed apps', GET_ACCOUNTS: 'accounts', NEARBY_WIFI_DEVICES: 'devices nearby', BLUETOOTH_SCAN: 'devices nearby' };
function privacy(app) {
  const code = readCode(app), out = code.issues.filter((i) => i.method === 'privacy'), add = (severity, title, detail, fix, proof) => out.push(issue('privacy', severity, title, detail, fix, proof));
  const kinds = [...new Set(app.permissions.map((p) => PERSONAL[short(p.name)]).filter(Boolean))], watching = code.trackers.filter((t) => !CRASH_ONLY.includes(t));
  if (kinds.length) add(kinds.length > 6 ? 'major' : kinds.length > 2 ? 'minor' : 'info', 'App asks for personal data', kinds.join(', '), 'Remove permissions the app does not need, and explain the others at the moment you ask.', { code: show.manifest(app, asks(app, (n) => PERSONAL[n]), { wrong: ['name'] }) });
  if (watching.length) add(watching.length > 4 ? 'major' : 'minor', 'Companies that watch users are built in', watching.join(', '), 'Name them in the data safety form and the privacy policy, and start them only after consent.', { log: [['Found by these packages', watching.map((t) => `${t}: ${code.packages.get(t)}`).join('\n')]] });
  if (app.targetSdk >= 33 && watching.length && app.permissions.some((p) => /\.AD_ID$/.test(p.name))) add('info', 'App reads the advertising ID', 'com.google.android.gms.permission.AD_ID', 'Declare it in the Play Console. Apps for children must remove it.', { code: show.manifest(app, asks(app, (n) => n === 'AD_ID' || /\.AD_ID$/.test(n)), { wrong: ['name'] }) });
  if (kinds.length || watching.length) {
    const policy = app.files.some((f) => (/(^|\/)classes\d*\.dex$|resources\.(arsc|pb)$|assets\/.*\.(html|js|json)$/.test(f.name)) && f.size < 60e6 && /https?:[^\s"'<>\0]{4,80}(privacy|datenschutz|legal)/i.test(f.data().toString('latin1')));
    if (!policy) add('minor', 'No link to a privacy policy found', 'Google Play requires it inside the app and in the store.', 'Add a link in the settings or the "About" screen.', { log: [['Searched', 'All texts in the program code, in resources and in web pages inside the app, for an address with "privacy", "datenschutz" or "legal"']] });
  }
  return out;
}

// Smallest versions without known serious holes. Checked with the OSV database, see data/README.md.
const NATIVE = [[/OpenSSL (\d+\.\d+\.\d+[a-z]*) +\d+ \w+ \d{4}/, 'OpenSSL', '3.5.0', 'Versions before 3.5 get no more security fixes.'], [/libpng version (\d+\.\d+\.\d+)/, 'libpng', '1.6.56', 'Serious holes were closed after it.']];
function outsideLibraries(app) {
  const out = [], versions = new Map(), name = (f) => f.name.split('/').pop(), gradle = (id) => ['In build.gradle', `implementation "${id}"`];
  for (const f of app.files) {
    const m = f.name.match(/META-INF\/([\w.-]+)_([\w.-]+)\.version$/) || f.name.match(/(?:^|\/)((?:play-services|firebase|billing|core-ktx)[\w-]*)\.properties$/);
    if (m && f.size < 2000) { const v = f.data().toString('utf8').match(/^(?:version=)?(\d[\w.-]*)\s*$/m)?.[1]; if (v) versions.set(m[2] ? `${m[1]}:${m[2]}` : m[1], v); }
    if (/\.js$/.test(f.name) && f.size < 8e6 && f.size > 500) for (const i of show.inFile(app, f.name, libraryIssues('libraries', f.name, f.data().toString('utf8')))) if (!out.some((x) => x.title === i.title)) out.push(i);
    if (/\.so$/.test(f.name) && f.size < 60e6) { const t = f.data().toString('latin1'); for (const [re, lib, safe, why] of NATIVE) { const v = t.match(re)?.[1]; if (v) { versions.set(lib, v); if (!atLeast(v.replace(/[a-z]+$/, ''), safe) && !out.some((x) => x.title.endsWith(lib))) out.push(issue('libraries', 'major', `Outdated library: ${lib}`, `Version ${v} in ${name(f)}. ${why}`.trim(), `Update to ${safe} or newer.`, { log: [['File', f.name], ['Text in this file', t.match(re)[0]]] })); } } }
    if (/(^|\/)classes\d*\.dex$/.test(f.name) && !versions.has('okhttp')) { const v = f.data().toString('latin1').match(/okhttp\/(\d+\.\d+\.\d+)/)?.[1]; if (v) versions.set('okhttp', v); }
  }
  const ok = versions.get('okhttp'), base = versions.get('play-services-basement');
  if (ok && !atLeast(ok, '4.9.2')) out.push(issue('libraries', 'major', 'Library with known security holes: okhttp', `Version ${ok}, CVE-2021-0341`, 'Update okhttp to 4.9.2 or newer.', { code: show.used(app, (s) => s.includes(`okhttp/${ok}`)), log: [['Known security hole', 'CVE-2021-0341, solved in 4.9.2'], gradle('com.squareup.okhttp3:okhttp:4.9.2')] }));
  if (base && !atLeast(base, '18.0.2')) out.push(issue('libraries', 'minor', 'Library with known security holes: play-services-basement', `Version ${base}, CVE-2022-2390`, 'Update to 18.0.2 or newer.', { log: [['Known security hole', 'CVE-2022-2390, solved in 18.0.2'], gradle('com.google.android.gms:play-services-basement:18.0.2')] }));
  app.versions = Object.fromEntries([...versions].sort());
  return out;
}
module.exports = { security, secrets, privacy, outsideLibraries, readCode, TRACKERS };
