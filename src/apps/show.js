// Shows a place inside an app file the way its developers know it: the manifest, a layout, a class with its line, a text, a property list.
// Every function returns blocks for a proof (see ../proof.js): { name, lines: [[number, text, marked]], open: what to click to find it }.
const { cut } = require('../proof');
const { kb } = require('../util');
const { hide, mask } = require('../secrets');
const { sourceOf, lineAt, constants, textsOf, nice } = require('./dex');

const MOST = 3, LONG = 130;
const mark = (yes) => (yes ? [1] : []);
/** One text on one line, without secrets. Secrets go first, because a part of one would not be recognised any more. */
const short = (text, max = LONG) => cut(hide(String(text)).replace(/\s*\n\s*/g, ' '), max);

// ---- manifest and layouts ----
const SIZE = { '-1': 'match_parent', '-2': 'wrap_content' };
const SERVICE = { 1: 'dataSync', 2: 'mediaPlayback', 4: 'phoneCall', 8: 'location', 16: 'connectedDevice', 32: 'mediaProjection', 64: 'camera', 128: 'microphone', 256: 'health', 512: 'remoteMessaging', 1024: 'systemExempted', 2048: 'shortService', 8192: 'mediaProcessing', 1073741824: 'specialUse' };
const WORDS = {
  layout_width: SIZE, layout_height: SIZE, orientation: { 0: 'horizontal', 1: 'vertical' }, protectionLevel: { 0: 'normal', 1: 'dangerous', 2: 'signature' }, importantForAccessibility: { 0: 'auto', 1: 'yes', 2: 'no', 4: 'noHideDescendants' },
  screenOrientation: { 0: 'landscape', 1: 'portrait', 6: 'sensorLandscape', 7: 'sensorPortrait', 8: 'reverseLandscape', 9: 'reversePortrait', 11: 'userLandscape', 12: 'userPortrait', 14: 'locked' },
};
function said(app, key, v) {
  if (WORDS[key]?.[v]) return WORDS[key][v];
  if (key === 'foregroundServiceType' && Number(v)) return Object.keys(SERVICE).filter((bit) => Number(v) & Number(bit)).map((bit) => SERVICE[bit]).join('|');
  if (/^[@?]0x/.test(v)) { const r = app.res.find(String(v).replace('?', '@')); return r ? `${v[0]}${r.type}/${r.key}` : ''; }
  return typeof v !== 'number' || /sdk|version|priority|max|min/i.test(key) ? String(v) : ''; // other numbers stand for words that nobody would recognise
}
/** An element with its attributes. wrong: attributes to mark. missing: what should be there. bad: the element itself is the problem. also: so many others are shown. inside: elements in it that matter. */
function element(app, node, { wrong = [], missing = [], bad, also = 4, inside = [] } = {}) {
  const all = Object.entries(node.attrs).map(([k, v]) => [k, said(app, k, v)]).filter(([k, v]) => v !== '' || wrong.includes(k)), named = ([k]) => /^(name|id|package)$/.test(k), rest = all.filter((x) => !named(x) && !wrong.includes(x[0])).slice(0, also);
  const attribute = ([k, v]) => [`${node.ns?.[k] ?? 'android:'}${k}="${short(v, 90)}"`, wrong.includes(k)], names = all.filter(named).map(attribute), others = all.filter((x) => !named(x) && (wrong.includes(x[0]) || rest.includes(x))).map(attribute);
  const deep = inside.flatMap((n) => element(app, n, { also: 2 }).map(([, text]) => ['', `    ${text}`])), end = node.children.length ? '>' : '/>', list = [...names, ...missing.map((k) => [`${/[^\w]/.test(k) ? '' : 'android:'}${k}  (missing)`, true]), ...others];
  if (node.text && !node.children.length) return [['', `<${node.tag}${list.map(([t]) => ` ${t}`).join('')}>${short(node.text)}</${node.tag}>`, ...mark(bad || list.some(([, wrong]) => wrong))]];
  if (list.length <= 2 && !missing.length) return [['', `<${node.tag}${list.map(([t]) => ` ${t}`).join('')}${end === '>' ? end : ` ${end}`}`, ...mark(bad || list.some(([, wrong]) => wrong))], ...deep];
  return [['', `<${node.tag}`, ...mark(bad)], ...list.map(([t, wrong]) => ['', `    ${t}`, ...mark(wrong)]), ['', end], ...deep];
}
/** Elements of one file. marks: what element() takes, or a function that gives it for each element. */
const parts = (name, app, nodes, marks) => ({ name, open: name, lines: [].concat(nodes).slice(0, 8).flatMap((n) => element(app, n, typeof marks === 'function' ? marks(n) : marks)) });
const manifest = (app, nodes, marks) => parts('AndroidManifest.xml', app, nodes, marks);
/** places: [{ l: the layout, n: the element in it, wrong, missing }] */
function layouts(app, places) {
  const by = new Map();
  for (const x of places) by.set(x.l.name, [...(by.get(x.l.name) || []), x]);
  return [...by].slice(0, MOST).map(([name, list]) => ({ name: `res/layout/${name}.xml`, open: `res/layout/${name}.xml`, lines: list.slice(0, MOST).flatMap(({ n, ...marks }) => element(app, n, marks)) }));
}

// ---- program code ----
const TYPES = { V: 'void', Z: 'boolean', B: 'byte', S: 'short', C: 'char', I: 'int', J: 'long', F: 'float', D: 'double' };
const type = (t) => (t[0] === '[' ? `${type(t.slice(1))}[]` : TYPES[t] || t.replace(/^L|;$/g, '').split('/').pop().replace(/\$/g, '.'));
function heading(dex, id) {
  const m = dex.method(id), { args, returns } = dex.proto(m.proto);
  return m.name === '<clinit>' ? 'static' : `${m.name === '<init>' ? type(m.owner) : `${type(returns)} ${m.name}`}(${args.map(type).join(', ')})`;
}
/** A call as it stands in the source code, as far as its values are known. secret: only the first letters of texts are shown. */
function call({ owner, name, args, types, fixed }, secret) {
  let at = fixed ? 0 : 1;
  const list = types.map((t) => {
    const v = args[at], text = v?.from ?? v;
    at += /^[JD]$/.test(t) ? 2 : 1;
    if (v?.from !== undefined && !/String;$|^\[B$/.test(t)) return '…'; // some other object that was made from a known text
    if (typeof text === 'string') return `"${secret ? `${text.slice(0, 2)}…` : short(text, 60)}"${v.from === undefined || t === 'Ljava/lang/String;' ? '' : ' as bytes'}`;
    return v === undefined ? '…' : t === 'Z' ? String(!!v) : t[0] === 'L' || t[0] === '[' ? 'null' : String(v);
  });
  return `${name === '<init>' ? `new ${type(owner)}` : `${type(owner)}.${name}`}(${list.join(', ')})`;
}
/** places: [{ place: { dex, c: class, m: method, u: instruction }, text, note }]. Without a text the method itself is the problem, and a note says why. One block for each class, with the lines of its source file if the app still knows them. */
function classes(places) {
  const by = new Map();
  for (const x of places) by.set(x.place.c.name, [...(by.get(x.place.c.name) || []), x]);
  return [...by].slice(0, MOST).map(([name, list]) => {
    const { dex, c } = list[0].place, file = sourceOf(dex, c), lines = [];
    let last;
    for (const { place: { m, u = 0 }, text, note = '' } of list.slice(0, 6)) {
      const n = (file && m?.code && lineAt(dex, m.code, u)) || '';
      if (text === undefined) { lines.push([n, `${heading(dex, m.id)}${note}`, 1]); continue; }
      if (m && m !== last) lines.push(['', heading(dex, m.id)]);
      last = m;
      lines.push([n, `${m ? '    ' : ''}${text}`, 1]);
    }
    return { name: file ? `${file} (${nice(name)})` : nice(name), open: `${dex.file}, and there at the class ${nice(name)}`, lines };
  });
}
/** Where a text stands in the program code: as a constant of a class, or in one of its methods. The app's own classes come first. secret: a part of it that must not be shown. */
function used(app, test, secret) {
  const out = [], text = (s) => `"${short(secret ? s.split(secret).join(mask(secret)) : s)}"`;
  for (const dex of app.dex()) {
    const wanted = new Map();
    for (let i = 0; i < dex.nStrings; i++) { const s = dex.string(i); if (test(s)) wanted.set(i, s); }
    if (wanted.size) for (const c of dex.classes) {
      for (const [name, i] of constants(dex, c)) if (wanted.has(i)) out.push({ place: { dex, c }, text: `static final String ${name} = ${text(wanted.get(i))}` });
      for (const m of c.methods) if (m.code) textsOf(dex, m.code, (i, u) => { if (wanted.has(i)) out.push({ place: { dex, c, m, u }, text: text(wanted.get(i)) }); });
    }
  }
  const own = (x) => (app.own(x.place.c.name) ? 0 : 1);
  return classes(out.sort((a, b) => own(a) - own(b)));
}

// ---- texts ----
/** list: [{ lang, key, value, wrong }]. No value: the text is missing in this language. */
function strings(list) {
  const by = new Map();
  for (const x of list) by.set(x.lang || '', [...(by.get(x.lang || '') || []), x]);
  return [...by].slice(0, MOST + 1).map(([lang, all]) => { const at = `values${lang ? `-${lang}` : ''}`; return { name: `res/${at}/strings.xml`, open: 'resources.arsc, and there at "string"', lines: all.slice(0, 8).map(({ key, value, wrong }) => ['', value === undefined ? `<string name="${key}">  (missing)` : `<string name="${key}">${short(value)}</string>`, ...mark(wrong)]) }; });
}
/** The resource texts that contain something. */
const withText = (app, part) => strings(app.res.all('string').flatMap((r) => r.values.filter((v) => typeof v.value === 'string' && v.value.includes(part)).slice(0, 1).map((v) => ({ lang: v.lang, key: r.key, value: v.value, wrong: true }))));

// ---- files and programs ----
/** Files with what is to know about them, one in each line. */
const files = (list, what = (f) => kb(f.packed)) => list.slice(0, 12).map((f) => `${what(f)}: ${f.name}`).join('\n');
/** Findings in a file that stands in the app as it is: says where it is. */
const inFile = (app, name, issues) => { for (const i of issues) for (const c of [].concat(i.proof?.code || [])) c.open ??= (app?.root || '') + name; return issues; };
/** A command that shows the same again. It starts in the folder of the app file. */
const command = (app, line) => ['Command', line.replace('FILE', `'${app.given || app.file.split(/[\\/]/).pop()}'`)];

// ---- property lists of iPhone apps ----
const xml = (v) => (v === true || v === false ? `<${v}/>` : typeof v === 'number' ? `<integer>${v}</integer>` : v instanceof Date ? `<date>${v.toISOString()}</date>` : Array.isArray(v) ? `<array>${v.every((x) => typeof x !== 'object') ? v.slice(0, 6).map((x) => `<string>${x}</string>`).join('') : ' … '}</array>` : v && typeof v === 'object' ? '<dict> … </dict>' : `<string>${v}</string>`);
/** Entries of a property list. wrong and missing: names, or the way to an entry as "NSAppTransportSecurity.NSAllowsArbitraryLoads" (a space instead of the point, when a name contains one). */
function plist(app, file, data, { wrong = [], missing = [], also = [] } = {}) {
  const lines = [], open = [], tag = (p) => (/^\d+$/.test(p) ? '<dict>' : `<key>${p}</key>`), put = (way, bad, gone) => {
    const parts = way.split(way.includes(' ') ? ' ' : '.');
    parts.slice(0, -1).forEach((p, i) => { const k = parts.slice(0, i + 1).join(' '); if (!open.includes(k)) { open.push(k); lines.push(['', `${'    '.repeat(i)}${tag(p)}`]); } });
    const pad = '    '.repeat(parts.length - 1), v = parts.reduce((x, p) => x?.[p], data);
    lines.push(['', gone ? `${pad}<key>${parts.at(-1)}</key>  (missing)` : `${pad}<key>${parts.at(-1)}</key> ${short(xml(v))}`, ...mark(bad)]);
  };
  also.forEach((k) => put(k)); wrong.slice(0, 6).forEach((k) => put(k, true)); missing.slice(0, 6).forEach((k) => put(k, true, true));
  return { name: file, open: `${app.root}${file}`, lines };
}

module.exports = { parts, manifest, layouts, call, classes, used, strings, withText, files, inFile, command, plist, short };
