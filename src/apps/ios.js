// iPhone checks that need only the app file (.ipa). Starting the app needs a Mac or an iPhone.
const fs = require('fs');
const { issue, some, kb } = require('../util');
const { readZip, once } = require('./open');
const { parsePlist } = require('./plist');
const { readMacho } = require('./binary');
const { atLeast, libraryIssues } = require('../web/libraries');
const show = require('./show');

// App Store rules, checked on 23 December 2026: developer.apple.com/support/upcoming-requirements
const RULES = { sdk: '26.0', minOs: '13.0', next: { from: new Date('2027-04-01'), sdk: '27.0', minOs: '15.0' } };
/** Each protected thing: the text Apple asks for, and functions that show the app uses it. */
const PURPOSE = [
  ['NSCameraUsageDescription', 'camera', /^_OBJC_CLASS_\$_(AVCaptureDevice|UIImagePickerController)$/, 'AVCaptureDevice'], ['NSMicrophoneUsageDescription', 'microphone', /^_OBJC_CLASS_\$_AVAudioRecorder$/], ['NSPhotoLibraryUsageDescription', 'photos', /^_OBJC_CLASS_\$_PHPhotoLibrary$/],
  ['NSLocationWhenInUseUsageDescription', 'location', /^_OBJC_CLASS_\$_CLLocationManager$/], ['NSContactsUsageDescription', 'contacts', /^_OBJC_CLASS_\$_CNContactStore$/], ['NSFaceIDUsageDescription', 'Face ID', /^_OBJC_CLASS_\$_LAContext$/],
  ['NSBluetoothAlwaysUsageDescription', 'Bluetooth', /^_OBJC_CLASS_\$_CB(Central|Peripheral)Manager$/], ['NSSpeechRecognitionUsageDescription', 'speech recognition', /^_OBJC_CLASS_\$_SFSpeechRecognizer$/], ['NSMotionUsageDescription', 'movement', /^_OBJC_CLASS_\$_CMMotionActivityManager$/], ['NSUserTrackingUsageDescription', 'tracking', /^_OBJC_CLASS_\$_ATTrackingManager$/],
];
const REASONS = {
  NSPrivacyAccessedAPICategoryUserDefaults: ['settings (UserDefaults)', /^_OBJC_CLASS_\$_NSUserDefaults$/], NSPrivacyAccessedAPICategorySystemBootTime: ['time since start', /^_mach_absolute_time$/],
  NSPrivacyAccessedAPICategoryDiskSpace: ['free space', /^_(statfs|statvfs|fstatfs|fstatvfs)$/], NSPrivacyAccessedAPICategoryFileTimestamp: ['file dates', /^_(stat|fstat|lstat|fstatat|getattrlist)$/], NSPrivacyAccessedAPICategoryActiveKeyboards: ['active keyboards', /^_UITextInputCurrentInputModeDidChangeNotification$/],
};
const TRACKERS = { 'Google Analytics for Firebase': /FirebaseAnalytics|GoogleAppMeasurement/, 'Google AdMob': /GoogleMobileAds/, 'Facebook SDK': /FBSDKCoreKit|FBAudienceNetwork/, AppsFlyer: /AppsFlyer/, Adjust: /^Adjust/, Branch: /^Branch/, Mixpanel: /Mixpanel/, Amplitude: /Amplitude/, Segment: /^Segment/, 'Unity Ads': /UnityAds/, AppLovin: /AppLovin/, ironSource: /IronSource/, Vungle: /Vungle/, OneSignal: /OneSignal/, Braze: /Braze|Appboy/, CleverTap: /CleverTap/, Singular: /Singular/, Kochava: /Kochava/, 'Microsoft Clarity': /Clarity/, Smartlook: /Smartlook/, UXCam: /UXCam/, TikTok: /TikTokBusiness/ };

function openIos(file) {
  const buf = fs.readFileSync(file), files = readZip(buf, 'iPhone app'), root = files.map((f) => f.name.match(/^Payload\/[^/]+\.app\//)?.[0]).find(Boolean);
  if (!root) throw new Error('This file is not an iPhone app: it has no Payload folder');
  for (const f of files) f.name = f.name.startsWith(root) ? f.name.slice(root.length) : `../${f.name}`;
  const get = (n) => files.find((f) => f.name === n), read = (f) => { try { return f && parsePlist(f.data()); } catch { return null; } };
  const info = read(get('Info.plist'));
  if (!info) throw new Error('This iPhone app has no readable Info.plist');
  const main = get(String(info.CFBundleExecutable || '')), profile = get('embedded.mobileprovision')?.data().toString('latin1');
  const programs = once(() => files.filter((f) => f === main || /^(Frameworks|PlugIns)\/.*(\.dylib|\/[^/.]+)$/.test(f.name)).map((f) => ({ name: f.name, main: f === main, slices: f.size > 1000 ? readMacho(f.data()) : null })).filter((p) => p.slices));
  return {
    file, buf, files, root, get, read, info, main, programs, format: 'IPA', label: String(info.CFBundleDisplayName || info.CFBundleName || root.slice(8, -5)), pkg: String(info.CFBundleIdentifier || ''), version: `${info.CFBundleShortVersionString || '?'} (${info.CFBundleVersion || '?'})`,
    minOs: String(info.MinimumOSVersion || ''), sdk: String(info.DTPlatformVersion || info.DTSDKName || '').replace(/^\D+/, ''),
    profile: profile && read({ data: () => Buffer.from(profile.slice(profile.indexOf('<?xml'), profile.indexOf('</plist>') + 8), 'latin1') }),
    manifests: files.filter((f) => /PrivacyInfo\.xcprivacy$/.test(f.name)).map((f) => ({ name: f.name, data: read(f) })),
    frameworks: [...new Set(files.map((f) => f.name.match(/^Frameworks\/([^/]+)\.(framework|dylib)/)?.[1]).filter(Boolean))],
  };
}
/** The part of the main program for real iPhones. */
const core = (app) => { const s = app.programs().find((p) => p.main)?.slices || []; return s.find((x) => x.cpu === 'arm64') || s[0]; };

// ---- the proof: where a developer finds the place ----
const inInfo = (app, marks) => ({ code: show.plist(app, 'Info.plist', app.info, marks) });
/** A key of Info.plist that is wrong, or that should be there. */
const key = (app, ...names) => inInfo(app, { wrong: names.filter((k) => app.info[k] !== undefined), missing: names.filter((k) => app.info[k] === undefined) });
/** A command that looks into the program, after the app file was unpacked. */
const look = (app, line, name = app.main?.name) => show.command(app, `unzip -qo FILE && ${line.replace('PROGRAM', `'${app.root}${name}'`)}`);
/** The functions of the iPhone that a program uses, found by their names. */
function uses(app, test) {
  const hits = app.programs().map((p) => [p.name, [...new Set(p.slices.flatMap((s) => [...s.imports].filter(test)))]]).filter(([, s]) => s.length);
  return { log: [['Found in the program', hits.map(([name, s]) => `${name}: ${s.slice(0, 8).join(', ')}`).join('\n')], ...(hits.length ? [look(app, `nm -u PROGRAM | grep ${hits[0][1][0].replace(/^_OBJC_CLASS_\$_|^_/, '')}`, hits[0][0])] : [])] };
}

function installing(app) {
  const out = [], add = (severity, title, detail, fix, proof) => out.push(issue('package', severity, title, detail, fix, proof)), { info, profile } = app, program = core(app);
  if (!program) add('critical', 'App does not start: the program is missing', String(info.CFBundleExecutable || 'CFBundleExecutable is not set'), 'Export the app again from Xcode.', { ...key(app, 'CFBundleExecutable'), log: [['Files in the app', app.files.filter((f) => !f.name.includes('/')).slice(0, 15).map((f) => f.name).join('\n')]] });
  else if (!app.programs().find((p) => p.main).slices.some((s) => s.cpu === 'arm64')) add('critical', 'App does not run on current iPhones', `Built for ${app.programs().find((p) => p.main).slices.map((s) => s.cpu).join(', ')}. iPhones need arm64.`, 'Build a release for real devices, not for the simulator.', { log: [look(app, 'lipo -info PROGRAM')] });
  if (program && !program.signed) add('critical', 'App is not signed', 'iPhones refuse to install it.', 'Sign it with your Apple developer account.', { log: [show.command(app, `unzip -qo FILE && codesign -dv --verbose=4 '${app.root.slice(0, -1)}'`)] });
  if (program?.encrypted) add('info', 'Program is locked by the App Store', 'Its code cannot be read, so some security checks are not possible.', 'Test the file that you export from Xcode.', { log: [look(app, 'otool -l PROGRAM | grep crypt')] });
  if (profile?.ExpirationDate && profile.ExpirationDate < new Date()) add('major', 'Signing profile has expired', `Since ${profile.ExpirationDate.toISOString().slice(0, 10)}. The app no longer installs or starts.`, 'Create a new profile and sign the app again.', { log: [['Signing profile', [profile.Name && `Name: ${profile.Name}`, `Valid until: ${profile.ExpirationDate.toISOString()}`].filter(Boolean).join('\n')], show.command(app, `unzip -qo FILE && security cms -D -i '${app.root}embedded.mobileprovision'`)] });
  const missing = app.programs().flatMap((p) => p.slices.flatMap((s) => s.libraries)).filter((l) => /^@rpath\//.test(l) && !/libswift|XCTest/.test(l)).map((l) => l.replace('@rpath/', 'Frameworks/')).filter((l) => !app.get(l) && !app.files.some((f) => f.name.endsWith(l.replace('Frameworks/', '/'))));
  if (missing.length) add('critical', 'App crashes at the start: a part is missing', some([...new Set(missing)]), 'Set the framework to "Embed & Sign" in Xcode.', { log: [['Asked for, but not in the app', [...new Set(missing)].slice(0, 12).join('\n')], look(app, 'otool -L PROGRAM')] });
  if (!/^\d+(\.\d+){0,2}$/.test(String(info.CFBundleVersion || ''))) add('major', 'Version number is not valid', String(info.CFBundleVersion || 'missing'), 'Use one to three whole numbers with points, such as 1.4.2.', key(app, 'CFBundleVersion'));
  if (!app.pkg) add('critical', 'App has no identifier', 'CFBundleIdentifier is missing.', 'Set the bundle identifier in Xcode.', key(app, 'CFBundleIdentifier'));
  return out;
}

function storeRules(app, { now = new Date() } = {}) {
  const out = [], add = (severity, title, detail, fix, proof) => out.push(issue('store', severity, title, detail, fix, proof)), { info } = app, imports = new Set(app.programs().flatMap((p) => p.slices.flatMap((s) => [...s.imports])));
  const old = (v, min) => /^\d/.test(v) && !atLeast(v, min), rule = now < RULES.next.from ? RULES : RULES.next;
  if (old(app.sdk, rule.sdk)) add('major', 'App Store refuses this build', `Built with the iOS ${app.sdk} kit. Apple asks for ${rule.sdk} or newer.`, `Build it with Xcode ${parseInt(rule.sdk)} or newer.`, key(app, info.DTPlatformVersion ? 'DTPlatformVersion' : 'DTSDKName'));
  if (old(app.minOs, rule.minOs)) add('major', 'App Store asks for a newer lowest iOS version', `Now ${app.minOs}. Apple asks for ${rule.minOs} or higher.`, `Raise the deployment target to ${rule.minOs}.`, key(app, 'MinimumOSVersion'));
  if (rule === RULES && !old(app.sdk, RULES.sdk) && !old(app.minOs, RULES.minOs) && (old(app.sdk, RULES.next.sdk) || old(app.minOs, RULES.next.minOs))) add('info', 'New App Store rules from April 2027', `Then the iOS ${RULES.next.sdk} kit and iOS ${RULES.next.minOs} as the lowest version are needed.`, 'Plan the update.', key(app, info.DTPlatformVersion ? 'DTPlatformVersion' : 'DTSDKName', 'MinimumOSVersion'));
  if (imports.has('_OBJC_CLASS_$_UIWebView')) add('major', 'App Store refuses apps with UIWebView', some(app.programs().filter((p) => p.slices.some((s) => s.imports.has('_OBJC_CLASS_$_UIWebView'))).map((p) => p.name)), 'Use WKWebView, and update libraries that still use the old one.', uses(app, (s) => s === '_OBJC_CLASS_$_UIWebView'));
  if (!info.UILaunchScreen && !info.UILaunchScreens && !info.UILaunchStoryboardName && !info.UILaunchStoryboards) add('major', 'App has no start picture', 'Without it the app is shown small with black bars, and Apple refuses it.', 'Add a launch screen.', key(app, 'UILaunchScreen'));
  const scenes = info.UIApplicationSceneManifest;
  if (!scenes) add('info', 'App does not use scenes yet', 'Apps built with the iOS 27 kit do not start without them.', 'Move to the UIKit scene life cycle before you update Xcode.', key(app, 'UIApplicationSceneManifest'));
  if (info.ITSAppUsesNonExemptEncryption === undefined) add('info', 'Apple will ask about encryption at every upload', 'ITSAppUsesNonExemptEncryption is not set.', 'Set it to NO if the app uses only HTTPS.', key(app, 'ITSAppUsesNonExemptEncryption'));
  if (!info.CFBundleIcons && !info.CFBundleIconFile && !info.CFBundleIconName && !info.CFBundleIconFiles) add('major', 'App has no icon', 'Apple refuses it.', 'Add an app icon.', key(app, 'CFBundleIcons'));
  const total = app.files.reduce((s, f) => s + f.size, 0);
  if (total > 4e9) add('major', 'App is larger than Apple allows', kb(total), 'The limit is 4 GB.', { log: [['Largest files', show.files([...app.files].sort((a, b) => b.size - a.size), (f) => kb(f.size))]] });
  const allowed = /^(NSPrivacyTracking|NSPrivacyTrackingDomains|NSPrivacyCollectedDataTypes|NSPrivacyAccessedAPITypes)$/, broken = app.manifests.filter((m) => !m.data || Object.keys(m.data).some((k) => !allowed.test(k)));
  if (broken.length) add('major', 'Privacy file is not valid', some(broken.map((m) => m.name)), 'Apple refuses files with other or unreadable entries (ITMS-91056).', { code: broken.slice(0, 3).map((m) => (m.data ? show.plist(app, m.name, m.data, { wrong: Object.keys(m.data).filter((k) => !allowed.test(k)) }) : { name: m.name, open: app.root + m.name, lines: [['', 'This file cannot be read', 1]] })) });
  const declared = new Set(app.manifests.flatMap((m) => (m.data?.NSPrivacyAccessedAPITypes || []).map((t) => t.NSPrivacyAccessedAPIType)));
  const silent = Object.entries(REASONS).filter(([k, [, re]]) => !declared.has(k) && [...imports].some((s) => re.test(s)));
  if (silent.length && !core(app)?.encrypted) add(app.manifests.length ? 'minor' : 'major', app.manifests.length ? 'Privacy file is probably incomplete' : 'Privacy file is missing', `The code uses: ${silent.map(([, [n]]) => n).join(', ')}`, 'Add PrivacyInfo.xcprivacy with a reason for each of them. Apple refuses new versions without it.', { code: { name: 'PrivacyInfo.xcprivacy', lines: [['', '<key>NSPrivacyAccessedAPITypes</key>'], ...silent.map(([k]) => ['', `    <string>${k}</string>  (missing)`, 1])] }, ...uses(app, (s) => silent.some(([, [, re]]) => re.test(s))) });
  return out;
}

function security(app) {
  const out = [], add = (severity, title, detail, fix, proof) => out.push(issue('security', severity, title, detail, fix, proof)), { info } = app, ats = info.NSAppTransportSecurity || {}, program = core(app);
  if (ats.NSAllowsArbitraryLoads === true) add('major', 'Unencrypted connections are allowed', 'App Transport Security is switched off for all addresses.', 'Remove NSAllowsArbitraryLoads. Apple also asks for a reason.', inInfo(app, { wrong: ['NSAppTransportSecurity NSAllowsArbitraryLoads'] }));
  else if (ats.NSAllowsArbitraryLoadsInWebContent || ats.NSAllowsArbitraryLoadsForMedia) add('minor', 'Unencrypted connections are allowed for some content', Object.keys(ats).filter((k) => /Arbitrary/.test(k) && ats[k]).join(', '), 'Use HTTPS there too.', inInfo(app, { wrong: Object.keys(ats).filter((k) => /Arbitrary/.test(k) && ats[k]).map((k) => `NSAppTransportSecurity ${k}`) }));
  const domains = Object.entries(ats.NSExceptionDomains || {}), open = domains.filter(([, d]) => d.NSExceptionAllowsInsecureHTTPLoads).map(([n]) => n), weak = domains.filter(([, d]) => /1\.[01]$/.test(d.NSExceptionMinimumTLSVersion || '')).map(([n]) => n);
  if (open.length) add('minor', 'Unencrypted connections are allowed for some addresses', some(open), 'Use HTTPS there too.', inInfo(app, { wrong: open.slice(0, 5).map((d) => `NSAppTransportSecurity NSExceptionDomains ${d} NSExceptionAllowsInsecureHTTPLoads`) }));
  if (weak.length) add('minor', 'Outdated encryption for connections', some(weak), 'Use TLS 1.2 or newer.', inInfo(app, { wrong: weak.slice(0, 5).map((d) => `NSAppTransportSecurity NSExceptionDomains ${d} NSExceptionMinimumTLSVersion`) }));
  const rights = program?.entitlements || app.profile?.Entitlements || {};
  if (rights['get-task-allow'] === true) add('critical', 'App is open for debugging', 'Anyone who holds the phone can read all data of the app.', 'Export a release build (get-task-allow must be off).', { code: { ...show.plist(app, 'Rights in the signature (entitlements)', rights, { wrong: ['get-task-allow'] }), open: '' }, log: [show.command(app, `unzip -qo FILE && codesign -d --entitlements - '${app.root.slice(0, -1)}'`)] });
  if (info.UIFileSharingEnabled === true) add('minor', 'Files of the app can be opened with a cable', 'UIFileSharingEnabled is on.', 'Switch it off, or keep private data out of the Documents folder.', key(app, 'UIFileSharingEnabled'));
  if (program) {
    const mine = app.programs(), names = (test) => mine.filter((p) => p.slices.some(test)).map((p) => p.name.split('/').pop());
    if (!program.movable) add('major', 'Program has no protection against attacks on its memory', 'It is not built as position independent (PIE).', 'Build with the default settings of Xcode.', { log: [look(app, 'otool -hv PROGRAM')] });
    const OLD = ['_strcpy', '_strcat', '_sprintf', '_gets', '_vsprintf'], bare = names((s) => s.imports.size > 20 && !s.imports.has('___stack_chk_fail') && !s.encrypted), risky = names((s) => OLD.some((f) => s.imports.has(f)));
    if (bare.length) add('info', 'Program without protection against overlong input', some(bare), 'Build with -fstack-protector-strong. Programs written only in Swift do not need it.', { log: [look(app, 'nm -u PROGRAM | grep stack_chk_fail')] });
    if (risky.length) add('info', 'Uses old functions that can overflow', some(risky), 'Replace strcpy, strcat and sprintf with their safe versions.', uses(app, (s) => OLD.includes(s)));
    const weakCode = names((s) => ['_CC_MD5', '_CC_SHA1'].some((f) => s.imports.has(f)));
    if (weakCode.length) add('info', 'Old checksum method', some(weakCode), 'Fine for file names. Not for passwords, signatures or tokens.', uses(app, (s) => s === '_CC_MD5' || s === '_CC_SHA1'));
    if (program.local > 500) add('info', 'Program contains names of its inner functions', `${program.local} names`, 'Switch on "Strip Swift Symbols" and "Strip Linked Product" for the release.', { log: [['Some of these names', program.symbols.filter((s) => !s[1]).slice(0, 8).map((s) => s[0]).join('\n')], look(app, 'nm PROGRAM | head')] });
    const text = program.encrypted ? '' : program.bytes.toString('latin1'), http = new Set();
    for (const m of text.matchAll(/\0(http:\/\/(?!www\.apple\.com|ns\.adobe|www\.w3|schemas|localhost|127\.|example)[a-z0-9-]+(?:\.[a-z0-9-]+)+[\w./-]*)\0/gi)) http.add(m[1]);
    if (http.size) add('minor', 'Unencrypted addresses in the code', some([...http]), 'Use https:// so that nobody can read or change the data on the way.', { log: [['Found in the program', [...http].slice(0, 12).join('\n')], look(app, 'strings PROGRAM | grep http://')] });
  }
  const schemes = (info.CFBundleURLTypes || []).flatMap((t) => t.CFBundleURLSchemes || []).filter((s) => !/^(fb\d+|com\.googleusercontent|msal|db-|twitterkit)/.test(s));
  if (schemes.length) add('info', 'Other apps and websites can open this app', `Address: ${schemes.map((s) => `${s}://`).join(', ')}`, 'Check everything that arrives this way. For web links use universal links, because another app can claim the same address.', inInfo(app, { wrong: (info.CFBundleURLTypes || []).map((t, i) => t.CFBundleURLSchemes && `CFBundleURLTypes ${i} CFBundleURLSchemes`).filter(Boolean) }));
  return out;
}

function privacy(app) {
  const out = [], add = (severity, title, detail, fix, proof) => out.push(issue('privacy', severity, title, detail, fix, proof)), { info } = app, imports = app.programs().find((p) => p.main)?.slices.flatMap((s) => [...s.imports]) || [];
  const silent = PURPOSE.filter(([key, , re, sure]) => !String(info[key] || '').trim() && imports.some((s) => re.test(s) && (!sure || s.endsWith(sure)))).filter(([key]) => key !== 'NSLocationWhenInUseUsageDescription' || !info.NSLocationAlwaysAndWhenInUseUsageDescription);
  if (silent.length) add('major', 'App crashes when it asks for access', `The code uses ${silent.map((s) => s[1]).join(', ')}, but ${silent.map((s) => s[0]).join(', ')} is missing.`, 'Add a short text to Info.plist that says why the app needs it.', { ...key(app, ...silent.map((s) => s[0])), ...uses(app, (s) => silent.some(([, , re]) => re.test(s))) });
  const texts = Object.entries(info).filter(([k]) => /^NS\w+UsageDescription$/.test(k)), poor = texts.filter(([, v]) => String(v).trim().length < 12 || /^(this app|the app)? ?(needs|requires|uses)? ?(access|permission|camera|location)\.?$/i.test(String(v).trim()));
  if (poor.length) add('minor', 'Reason for a permission is empty or too short', some(poor.map(([k, v]) => `${k}: "${v}"`)), 'Say what the user gets from it. Apple refuses vague texts.', key(app, ...poor.map(([k]) => k)));
  if (texts.length) add(texts.length > 6 ? 'minor' : 'info', 'App asks for personal data', texts.map(([k]) => k.replace(/^NS|UsageDescription$/g, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()).join(', '), 'Ask only at the moment when it is needed.', key(app, ...texts.map(([k]) => k)));
  const watching = Object.entries(TRACKERS).filter(([, re]) => app.frameworks.some((f) => re.test(f)) || app.files.some((f) => /\.bundle\//.test(f.name) && re.test(f.name.split('/')[0]))).map(([n]) => n), where = (t) => app.frameworks.filter((f) => TRACKERS[t].test(f)).map((f) => `Frameworks/${f}`).concat(app.files.map((f) => f.name.split('/')[0]).filter((n) => /\.bundle$/.test(n) && TRACKERS[t].test(n)))[0];
  app.trackers = watching;
  if (watching.length) add(watching.length > 4 ? 'major' : 'minor', 'Companies that watch users are built in', watching.join(', '), 'Name them in the privacy details of the App Store, and start them only after consent.', { log: [['Found by these parts', watching.map((t) => `${t}: ${where(t)}`).join('\n')]] });
  if (watching.some((w) => /AdMob|Facebook|AppsFlyer|Adjust|AppLovin|Unity|ironSource|Vungle/.test(w)) && !info.NSUserTrackingUsageDescription) add('minor', 'Tracking without asking', 'Advertising code is built in, but the app never asks for permission to track.', 'Use App Tracking Transparency, or switch tracking off in these libraries.', key(app, 'NSUserTrackingUsageDescription'));
  return out;
}

function size(app) {
  const out = [], add = (severity, title, detail, fix, proof) => out.push(issue('size', severity, title, detail, fix, proof)), mb = app.buf.length / 1e6;
  if (mb > 100) add(mb > 200 ? 'major' : 'minor', 'App is a large download', `${mb.toFixed(0)} MB${mb > 200 ? '. iPhones ask before they load this over the mobile network.' : ''}`, 'Look at the largest parts first.', { log: [['Largest files', show.files([...app.files].sort((a, b) => b.packed - a.packed))]] });
  const groups = new Map();
  for (const f of app.files) if (f.size > 4096) groups.set(`${f.crc}-${f.size}`, [...(groups.get(`${f.crc}-${f.size}`) || []), f]);
  const double = [...groups.values()].filter((g) => g.length > 1), waste = double.reduce((s, g) => s + g.slice(1).reduce((x, f) => x + f.packed, 0), 0);
  if (waste > 100e3) add('minor', 'The same files are stored more than once', `${kb(waste)} wasted, such as ${some(double.map((g) => g[0].name), 2)}`, 'Keep one copy.', { log: [['Same content', double.slice(0, 6).map((g) => `${kb(g[0].packed)}: ${g.slice(0, 4).map((f) => f.name).join(' = ')}`).join('\n')]] });
  const pictures = app.files.filter((f) => /\.(png|jpe?g)$/i.test(f.name) && f.packed > 400e3).sort((a, b) => b.packed - a.packed);
  if (pictures.length) add('minor', 'Large pictures', some(pictures.map((f) => `${f.name} (${kb(f.packed)})`)), 'Put them in the asset catalog or save them as HEIC.', { log: [['Pictures', show.files(pictures)]] });
  return out;
}

function screens(app) {
  const out = [], add = (severity, title, detail, fix, proof) => out.push(issue('screens', severity, title, detail, fix, proof)), { info } = app, family = [].concat(info.UIDeviceFamily || [1]).map(Number), turned = info.UISupportedInterfaceOrientations || [], pad = info['UISupportedInterfaceOrientations~ipad'] || turned;
  if (turned.length && !turned.some((o) => /Landscape/.test(o))) add('info', 'App cannot be turned sideways on iPhones', '', 'People who mount their phone need it (WCAG 1.3.4).', key(app, 'UISupportedInterfaceOrientations'));
  if (family.includes(2) && (info.UIRequiresFullScreen === true || pad.length < 4)) add('minor', 'App refuses split screen on iPads', info.UIRequiresFullScreen ? 'UIRequiresFullScreen is on.' : 'Not all four directions are allowed.', 'Allow all directions and test the app in split view.', key(app, info.UIRequiresFullScreen === true ? 'UIRequiresFullScreen' : info['UISupportedInterfaceOrientations~ipad'] ? 'UISupportedInterfaceOrientations~ipad' : 'UISupportedInterfaceOrientations'));
  if (!family.includes(2)) add('info', 'App is made only for iPhones', 'On iPads it runs in a small window. Apple tests it there too.', 'Check that it works on an iPad.', key(app, 'UIDeviceFamily'));
  if (info.UIUserInterfaceStyle === 'Light') add('info', 'No dark theme', 'UIUserInterfaceStyle is Light.', 'Allow the dark theme if the design permits it.', key(app, 'UIUserInterfaceStyle'));
  return out;
}

function languages(app) {
  const out = [], add = (severity, title, detail, fix, proof) => out.push(issue('languages', severity, title, detail, fix, proof));
  const sets = new Map();
  for (const f of app.files) { const m = f.name.match(/^([\w-]+)\.lproj\/([\w-]+\.strings)$/); if (m) { const t = app.read(f); if (t && typeof t === 'object') sets.set(m[2], new Map([...(sets.get(m[2]) || []), [m[1], t]])); } }
  const base = String(app.info.CFBundleDevelopmentRegion || 'en'), langs = new Set(), missing = new Map(), at = [], wrong = [], marks = (t) => [...String(t).matchAll(/%(?:\d+\$)?[-+ 0#]*\d*(?:\.\d+)?(?:l{0,2}[dux]|@|\.?\d*f|s)/g)].map((m) => m[0].replace(/\d+\$|l/g, '')).sort().join();
  for (const [file, byLang] of sets) {
    const main = byLang.get(base) || byLang.get('en') || byLang.get('Base');
    for (const [l, t] of byLang) {
      langs.add(l);
      if (!main || t === main || l === 'Base') continue;
      const gone = Object.keys(main).filter((k) => !(k in t)), here = `${l}.lproj/${file}`, first = [...byLang].find(([, x]) => x === main)[0];
      if (gone.length) { missing.set(l, (missing.get(l) || 0) + gone.length); at.push({ name: here, open: app.root + here, lines: gone.slice(0, 6).map((k) => ['', `"${show.short(k, 60)}"  (missing)`, 1]) }); }
      for (const k of Object.keys(t)) if (k in main && marks(main[k]) !== marks(t[k])) wrong.push({ me: `${k} (${l}, ${file})`, code: [[`${first}.lproj/${file}`, main[k]], [here, t[k], 1]].map(([name, text, ...bad]) => ({ name, open: app.root + here, lines: [['', `"${show.short(k, 60)}" = "${show.short(text)}";`, ...bad]] })) });
    }
  }
  app.languages = [...new Set([...langs, ...app.files.map((f) => f.name.match(/^([\w-]+)\.lproj\//)?.[1]).filter(Boolean)])].filter((l) => l !== 'Base');
  if (missing.size) add('minor', 'Translations are incomplete', some([...missing].map(([l, n]) => `${l}: ${n} texts missing`)), 'These texts appear as codes or in another language.', { code: at });
  if (wrong.length) add('major', 'A translation can crash the app', `Placeholders such as %@ differ from the original: ${some(wrong.map((w) => w.me))}`, 'Use the same placeholders in every language.', { code: wrong.slice(0, 2).flatMap((w) => w.code) });
  return out;
}

const parts = (app) => {
  const sum = { 'Program code': 0, Frameworks: 0, Pictures: 0, 'Own files': 0 };
  for (const f of app.files) sum[f === app.main ? 'Program code' : /^(Frameworks|PlugIns)\//.test(f.name) ? 'Frameworks' : /\.(car|png|jpe?g|heic|pdf)$/.test(f.name) ? 'Pictures' : 'Own files'] += f.packed;
  return Object.fromEntries(Object.entries(sum).filter(([, v]) => v));
};
const libraries = (app) => app.files.filter((f) => /\.js$/.test(f.name) && f.size > 500 && f.size < 8e6).flatMap((f) => show.inFile(app, f.name, libraryIssues('libraries', f.name, f.data().toString('utf8'))));
module.exports = { openIos, installing, storeRules, security, privacy, size, screens, languages, libraries, parts, core };
