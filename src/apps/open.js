// Opens an app file and brings all formats into one shape, so every check works on APK, App Bundle and split packages.
const fs = require('fs');
const AdmZip = require('adm-zip');
const { parseXml, kids } = require('./xml');
const { readResources } = require('./resources');
const { readSignature } = require('./signature');
const { readDex } = require('./dex');
const { readElf } = require('./binary');

const MAX_FILE = 300e6;
const once = (fn) => { let v, done; return () => { if (!done) { v = fn(); done = true; } return v; }; };

function readZip(buf, plain) {
  let zip;
  try { zip = new AdmZip(buf); } catch { throw new Error(`This file is not a valid ${plain}. It may be damaged or only partly downloaded.`); }
  return zip.getEntries().filter((e) => !e.isDirectory).map((e) => ({
    name: e.entryName, size: e.header.size, packed: e.header.compressedSize, crc: e.header.crc, stored: e.header.method === 0,
    data: once(() => { if (e.header.size > MAX_FILE) throw new Error(`${e.entryName} is too large to read`); return e.getData(); }),
    /** Where the content starts inside the file. Android wants libraries at round positions. */
    start: () => { const o = e.header.offset; return o + 30 + buf.readUInt16LE(o + 26) + buf.readUInt16LE(o + 28); },
  }));
}

function openAndroid(file) {
  let buf = fs.readFileSync(file), files = readZip(buf, 'Android app'), format = 'APK', parts = 1;
  const inner = files.filter((f) => /\.apk$/i.test(f.name));
  if (!files.some((f) => f.name === 'AndroidManifest.xml') && inner.length && !files.some((f) => /^base\/manifest\//.test(f.name))) {
    // A package of several APKs (.apks, .xapk, .apkm): the main one first, then its parts for languages, screens and processors.
    const rank = (n) => (/(^|\/)(universal|base|base-master)\.apk$/i.test(n) ? 0 : /config\.|split_|(^|\/)[\w]+-(?!master)/i.test(n) ? 2 : 1);
    const sorted = [...inner].sort((a, b) => rank(a.name) - rank(b.name) || b.size - a.size);
    buf = Buffer.from(sorted[0].data());
    files = readZip(buf, 'Android app');
    const known = new Set(files.map((f) => f.name));
    for (const p of sorted.slice(1)) for (const f of readZip(p.data(), 'Android app')) if (!known.has(f.name) || f.name === 'resources.arsc') { known.add(f.name); files.push({ ...f, part: p.name }); }
    [format, parts] = ['Split APK package', inner.length];
  } else if (files.some((f) => f.name === 'base/manifest/AndroidManifest.xml')) {
    format = 'App Bundle (AAB)';
    // base/dex/classes.dex -> classes.dex. Other modules keep their name in front.
    for (const f of files) f.name = f.name.replace(/^base\/(?:manifest|dex|root)\//, '').replace(/^base\//, '').replace(/^([\w]+)\/dex\//, '$1/');
  }
  const get = (name) => files.find((f) => f.name === name);
  if (!get('AndroidManifest.xml')) throw new Error('This file is not an Android app: it has no AndroidManifest.xml');
  const manifest = parseXml(get('AndroidManifest.xml').data()), sdk = kids(manifest, 'uses-sdk')[0]?.attrs || {};
  const application = kids(manifest, 'application')[0] || { tag: 'application', attrs: {}, children: [] };
  const res = readResources(get('resources.arsc')?.data() || get('resources.pb')?.data()), pkg = String(manifest.attrs.package || '');
  const minSdk = Number(sdk.minSdkVersion ?? 1) || 1, targetSdk = Number(sdk.targetSdkVersion ?? minSdk) || minSdk;
  const full = (n) => (!n ? '' : String(n).startsWith('.') ? pkg + n : String(n).includes('.') ? String(n) : `${pkg}.${n}`);
  const app = {
    file, buf, files, get, format, parts, manifest, application, res, pkg, minSdk, targetSdk, bundle: format.includes('AAB'),
    label: String(res.value(application.attrs.label) || pkg), version: `${res.value(manifest.attrs.versionName) ?? '?'} (${manifest.attrs.versionCode ?? '?'})`,
    components: application.children.filter((c) => ['activity', 'activity-alias', 'service', 'receiver', 'provider'].includes(c.tag)).map((c) => ({ ...c, name: full(c.attrs.name) })),
    applicationClass: full(application.attrs.name),
    permissions: [...new Map([...kids(manifest, 'uses-permission'), ...kids(manifest, 'uses-permission-sdk-23')].map((p) => [String(p.attrs.name), p.attrs])).entries()].map(([name, a]) => ({ name, max: a.maxSdkVersion })),
    signature: once(() => readSignature(buf, files)),
    dex: once(() => files.filter((f) => /(^|\/)classes\d*\.dex$/.test(f.name)).map((f) => Object.assign(readDex(f.data()), { file: f.name }))),
    libraries: once(() => files.filter((f) => /\.so$/.test(f.name) && /(^|\/)lib\/[^/]+\//.test(f.name)).map((f) => ({ ...f, abi: f.name.match(/(?:^|\/)lib\/([^/]+)\//)[1], elf: readElf(f.data()) }))),
  };
  /** Classes written by the app's own team share the first two parts of the package name, such as com.company. */
  const owns = new Set([pkg, app.components.find((c) => kids(c, 'intent-filter').length)?.name || pkg].map((n) => n.split('.').slice(0, 2).join('.')).filter((n) => n.includes('.') && !/^(android|androidx|com\.google|com\.android)\b/.test(n)));
  app.own = (name) => [...owns].some((o) => name.replace(/^L/, '').replace(/\//g, '.').startsWith(o));
  /** Screen layouts written by the app's team. Libraries bring many of their own. */
  app.layouts = once(() => res.all('layout').filter((l) => !/^(abc|design|mtrl|m3|material|notification|select_dialog|support|browser_actions|com_facebook|preference|expand_button|image_frame|exo|common_google|custom_dialog|ime_|mbridge|applovin|unity|admob|gmts|test_|amu_|wallet|place_|cardview|leanback|lb_|media3|splash_screen|biometric|fingerprint|dialog_mtrl|tooltip|mr_|brvah|ucrop|zxing|crop_image)/.test(l.key))
    .map((l) => { try { return { name: l.key, root: parseXml(get(l.values[0].value).data()) }; } catch { return null; } }).filter(Boolean));
  return app;
}

/** Android app, iPhone app or something else? Decided by content, because names are often wrong. */
function kindOfFile(file) {
  const names = readZip(fs.readFileSync(file), 'app file').map((f) => f.name);
  if (names.some((n) => n === 'AndroidManifest.xml' || n === 'base/manifest/AndroidManifest.xml' || /\.apk$/i.test(n))) return 'android';
  if (names.some((n) => /^Payload\/[^/]+\.app\//.test(n))) return 'ios';
  throw new Error('This file is not an app. Choose an Android app (.apk, .aab, .xapk, .apks) or an iPhone app (.ipa).');
}
module.exports = { openAndroid, kindOfFile, readZip, once };
