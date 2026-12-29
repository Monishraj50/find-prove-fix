// Talks to an Android phone or emulator through adb, the official tool from Google.
// The formats read here were taken from Android's source code (Monkey, ActivityManagerShellCommand, AccessibilityNodeInfoDumper, ...)
// and checked with Android 8, 11 and 16 in Google's emulator.
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

function findAdb() {
  const home = os.homedir(), exe = process.platform === 'win32' ? 'adb.exe' : 'adb', win = process.env.LOCALAPPDATA;
  const kits = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT, path.join(home, 'Library/Android/sdk'), path.join(home, 'Android/Sdk'), win && path.join(win, 'Android', 'Sdk')].filter(Boolean);
  return [process.env.ADB_PATH, ...kits.map((d) => path.join(d, 'platform-tools', exe)), ...(process.env.PATH || '').split(path.delimiter).map((d) => path.join(d, exe))].find((f) => f && fs.existsSync(f));
}

/** How a program starts. The pretend phone of the tests is a script, and Windows does not start those by itself. */
const how = (program, args) => (/\.js$/.test(program) ? [process.execPath, [program, ...args]] : [program, args]);
const run = (adb, args, { timeout = 60000, binary, signal } = {}) => new Promise((resolve, reject) => {
  execFile(...how(adb, args), { timeout: Math.round(timeout), signal, maxBuffer: 3e8, encoding: binary ? 'buffer' : 'utf8', windowsHide: true }, (e, out, err) => {
    if (e?.name === 'AbortError') reject(new Error('Stopped'));
    else if (e?.killed) reject(Object.assign(new Error('The phone did not answer in time. Restart it, then test again'), { late: true }));
    else if (e && /device .*not found|device offline|no devices|closed$/m.test(String(err))) reject(Object.assign(new Error('The connection to the phone was lost. Check the cable, then test again'), { lost: true }));
    else resolve(binary ? out : `${out}${err}`); // many phone commands end with an error code although they worked
  });
});

/** All phones and emulators that are connected, also those that are not ready. */
async function listPhones() {
  const adb = findAdb();
  if (!adb) throw new Error('To test on a phone, the free program "adb" is needed. Install the "Android SDK Platform-Tools" from developer.android.com and start again.');
  return (await run(adb, ['devices', '-l'], { timeout: 20000 })).split('\n').map((l) => l.match(/^(\S+)\s+(device|unauthorized|offline|authorizing|no permissions|recovery|sideload)\b(.*)$/)).filter(Boolean).map(([, serial, state, more]) => ({ serial, state, model: (more.match(/model:(\S+)/)?.[1] || serial).replace(/_/g, ' ') }));
}

/** Finds the phone to use. choice: true for the only one, or its serial number. Errors say what to do. */
async function pickPhone(choice = true) {
  const all = await listPhones(), adb = findAdb();
  const wanted = typeof choice === 'string' && choice !== 'true' ? all.filter((d) => d.serial === choice) : all, ready = wanted.filter((d) => d.state === 'device');
  if (!all.length) throw new Error('No Android phone was found. Connect it with a cable and switch on "USB debugging" in its developer options, or start an emulator.');
  if (!wanted.length) throw new Error(`Phone ${choice} is not connected. Connected: ${all.map((d) => `${d.serial} (${d.model})`).join(', ')}`);
  if (!ready.length) throw new Error(wanted[0].state === 'unauthorized' ? 'The phone does not trust this computer yet. Unlock it and tap "Allow" for USB debugging.' : `The phone is connected but not ready (${wanted[0].state}). Unplug it and connect it again.`);
  if (ready.length > 1) throw new Error(`More than one phone is connected. Choose one: ${ready.map((d) => `${d.serial} (${d.model})`).join(', ')}`);
  const { serial, model } = ready[0];
  const phone = {
    adb, serial, raw: (args, o) => run(adb, ['-s', serial, ...args], o), shell: (cmd, o) => run(adb, ['-s', serial, 'shell', cmd], o),
    /** Through Wi-Fi, switching off the connection would also cut off this program. */
    wireless: /^[\d.]+:\d+$|_adb-tls-connect/.test(serial),
  };
  const [release, sdk, emulator, abi, started, installer] = (await phone.shell('getprop ro.build.version.release; getprop ro.build.version.sdk; getprop ro.boot.qemu; getprop ro.product.cpu.abilist; getprop sys.boot_completed; service check package')).split('\n').map((l) => l.trim());
  if (started !== '1' || /not found/.test(installer)) throw new Error('The phone is still starting. Wait until you see its start screen, then test again.');
  return Object.assign(phone, { sdk: Number(sdk), release, abis: (abi || '').split(','), emulator: emulator === '1' || /^emulator-/.test(serial), name: `${model}, Android ${release}${/^emulator-/.test(serial) ? ' (emulator)' : ''}` });
}

/** Texts for the phone's command line. Everything stays inside single quotes. */
const quote = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;

/** Crashes and freezes of one app in the phone's log (logcat -v threadtime). */
function readCrashes(log, pkg) {
  const out = [];
  let now = null;
  for (const line of log.split('\n')) {
    const m = line.match(/^(\d\d-\d\d \d\d:\d\d:\d\d\.\d+)\s+(\d+)\s+\d+\s+[A-Z]\s+(\S+)\s*: ?(.*?)\r?$/);
    if (!m) continue;
    const [, time, pid, tag, text] = m;
    if (tag === 'AndroidRuntime') {
      if (/^FATAL EXCEPTION/.test(text)) out.push(now = { kind: 'crash', key: `${time}/${pid}`, lines: [] });
      else if (now?.kind === 'crash') { const p = text.match(/^Process: ([\w.]+)/); if (p) [, now.process] = p; else if (!/^PID: /.test(text)) now.lines.push(text.trim()); }
    } else if (tag === 'ActivityManager') {
      const p = text.match(/^ANR in ([\w.]+)/);
      if (p) out.push(now = { kind: 'freeze', key: `${time}/${p[1]}`, process: p[1], lines: [] });
      else if (now?.kind === 'freeze' && /^PID: \d+/.test(text)) now.pid = text.match(/\d+/)[0];
      else if (now?.kind === 'freeze' && /^Reason: /.test(text)) now.message = text.slice(8);
    } else if (tag === 'DEBUG') {
      const p = text.match(/>>> ([\w.]+)\S* <<</);
      if (p) out.push(now = { kind: 'native', key: `${time}/${pid}`, process: p[1], lines: [] });
      else if (now?.kind === 'native') {
        if (/^\s*(signal \d|Cause: |Abort message: |#\d\d pc )/.test(text)) now.lines.push(text.trim().replace(/ \/\S*\/(?=[^/\s]+)/, ' ')); // without the long folder of the app on the phone
        if (/^signal \d+/.test(text)) now.message = text.split(',')[0];
        else if (!now.at && /#00 pc/.test(text)) { now.at = text.replace(/^\s*#00 pc \w+\s+/, '').split('/').pop(); now.mark = now.lines.at(-1); }
      }
    }
  }
  return out.filter((c) => c.process === pkg).map((c) => {
    if (c.kind === 'freeze') { const waited = c.message?.match(/Waited (\d+)ms|head age: ([\d.]+)ms/); return { ...c, title: 'App freezes', text: waited ? `It did not answer for ${Math.round((waited[1] || waited[2]) / 1000)} seconds` : c.message || 'No answer for several seconds', lines: [c.message].filter(Boolean) }; }
    if (c.kind === 'native') return { ...c, title: 'App crashes in its native code', text: `${c.message || ''}${c.at ? ` in ${c.at}` : ''}` };
    // The last "Caused by" names the real reason. The first line of the app's own code shows the place.
    const from = Math.max(0, c.lines.findLastIndex((l) => /^Caused by: /.test(l))), [, error = 'unknown error', message = ''] = (c.lines[from] || '').match(/^(?:Caused by: )?([\w.$]+)(?::\s*(.*))?$/) || [];
    const frames = c.lines.slice(from + 1).filter((l) => /^at /.test(l)), mark = frames.find((l) => l.startsWith(ownCode(pkg))) || c.lines.find((l) => l.startsWith(ownCode(pkg))) || frames[0] || '', at = mark.slice(3);
    return { ...c, mark: mark || c.lines[from], title: `App crashes: ${error.split('.').pop()}`, text: `${message}${at ? ` at ${at}` : ''}` };
  });
}
/** How a place in the app's own code begins. Its parts often have names of their own below the first two words. */
const ownCode = (pkg) => `at ${pkg.split('.').slice(0, 2).join('.')}`;
/** What an app was doing when it froze, from "dumpsys dropbox --print data_app_anr": the part about its main thread. The phone keeps older freezes too,
    so the number of the process must be the same. Returns { lines, mark }, the marked one is in the app's own code. */
function mainThread(text, pkg, pid) {
  const own = new RegExp(`^-+ pid ${pid} at `, 'm'), last = text.split(/^={20,}\r?$/m).filter((t) => t.split(/\r?\n/).includes(`Process: ${pkg}`) && own.test(t)).at(-1) || '', part = last.slice(Math.max(0, last.search(own))), from = part.search(/^"main" /m);
  const lines = from < 0 ? [] : part.slice(from).split(/\r?\n\r?\n/)[0].split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('|'));
  return { lines, mark: lines.find((l) => l.startsWith(ownCode(pkg))) || lines.find((l) => /^at /.test(l)) };
}
/** What a developer reads first, line by line: each error with the places right below it, and every place in the app's own code. The place that the report names is marked. */
function crashLines({ lines, mark }, pkg) {
  const marked = lines.lastIndexOf(mark), out = [];
  let below = 0, left = false;
  for (const [i, l] of lines.entries()) {
    const place = /^(at |- |native: |#\d\d pc |\.\.\. \d+ more)/.test(l);
    below = place ? below + 1 : 0;
    if (below > 2 && i !== marked && !l.startsWith(ownCode(pkg)) && !(l.startsWith('#') && below < 9)) { if (!left) out.push(['', '    …']); left = true; continue; }
    left = false;
    out.push(['', `${place ? '    ' : ''}${l.slice(0, 220)}`, ...(i === marked ? [1] : [])]);
  }
  if (out.length <= 22) return out;
  const from = Math.max(3, Math.min(out.findIndex(([, , wrong]) => wrong) - 8, out.length - 18)); // the marked place must be among the lines that are shown
  return [...out.slice(0, 3), ...(from > 3 ? [['', '    …']] : []), ...out.slice(from, from + 18)];
}

const plain = (s) => s.replace(/&#x?([\da-f]+);/gi, (m, n) => String.fromCodePoint(parseInt(n, /x/i.test(m) ? 16 : 10))).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
/** What is on the screen now, from "uiautomator dump". Returns a flat list, outermost first, or null. */
function readScreen(xml) {
  const nodes = [], open = [];
  // A text that contains double quotes stands between single quotes.
  for (const m of String(xml).matchAll(/<node\b((?:\s+[\w:-]+=(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|<\/node>/g)) {
    if (m[0] === '</node>') { open.pop(); continue; }
    const a = Object.fromEntries([...m[1].matchAll(/([\w-]+)=(?:"([^"]*)"|'([^']*)')/g)].map(([, k, v, w]) => [k, plain(v ?? w)])), yes = (k) => a[k] === 'true';
    const n = { text: (a.text || '').trim(), desc: (a['content-desc'] || '').trim(), hint: (a.hint || '').trim(), id: (a['resource-id'] || '').split('/').pop(), type: (a.class || '').split('.').pop(), pkg: a.package || '', box: (a.bounds?.match(/-?\d+/g) || [0, 0, 0, 0]).map(Number),
      tap: yes('clickable'), checkable: yes('checkable'), checked: yes('checked'), selected: yes('selected'), focused: yes('focused'), enabled: a.enabled !== 'false', scrolls: yes('scrollable'), password: yes('password'), layer: Number(a['drawing-order']) || 0, inside: [], parent: open.at(-1) };
    if (m[2] && /^(status|navigation)BarBackground$/.test(n.id)) continue; // coloured areas of the phone itself, which come and go
    n.field = /EditText$|AutoComplete/.test(n.type);
    n.maybeHint = n.field && a.hint === undefined && !!n.text; // older Android versions show a hint like typed text
    nodes.push(n);
    n.parent?.inside.push(n);
    if (!m[2]) open.push(n);
  }
  // Rows of menus and classic lists do not say that they can be tapped, because Android adds this only while a screen reader is on.
  for (const n of nodes) if (/(List|Grid)View$/.test(n.parent?.type) && !everything(n).some((x) => x.tap || x.field)) n.tap = true;
  if (nodes.length) tellApart(nodes);
  return nodes.length ? nodes : null;
}
/** Controls without a name, and controls with the same name, are told apart by the words beside them, or by their place on the screen. */
function tellApart(nodes) {
  const same = new Map(), [, , width, height] = nodes[0].box, words = nodes.filter((n) => !n.inside.length && /\p{L}{2}/u.test(n.text || n.desc));
  for (const n of nodes) if (n.tap || n.field) { const k = `${n.type}|${n.id}|${spoken(n)}`; same.set(k, [...(same.get(k) || []), n]); }
  for (const l of same.values()) {
    if (l.length === 1 && (spoken(l[0]) || l[0].id)) continue;
    const times = {};
    for (const n of l) {
      const [a, b, c, d] = n.box, row = words.filter((x) => Math.min(d, x.box[3]) - Math.max(b, x.box[1]) > Math.min(d - b, x.box[3] - x.box[1]) / 2), third = (v, all) => Math.max(0, Math.min(2, Math.floor((3 * v) / all)));
      const beside = row.filter((x) => x.box[2] <= a + 1).sort((x, y) => y.box[2] - x.box[2])[0] || row.filter((x) => x.box[0] >= c - 1).sort((x, y) => x.box[0] - y.box[0])[0];
      // Flutter puts the titles of all rows into one description of the box around them, sometimes with a heading before them.
      const lines = (n.parent?.desc || '').split('\n'), rows = n.parent ? n.parent.inside.filter((x) => x.tap || x.field) : [], more = lines.length - rows.length, title = rows.length > 1 && (more === 0 || more === 1) ? lines[rows.indexOf(n) + more] : beside && spoken(beside);
      const at = title ? `next to "${title.slice(0, 30)}"` : `${['top', 'middle', 'bottom'][third((b + d) / 2, height)]} ${['left', 'centre', 'right'][third((a + c) / 2, width)]}`;
      times[at] = (times[at] || 0) + 1;
      n.where = times[at] > 1 ? `${at}, number ${times[at]}` : at;
    }
  }
}
const everything = (n) => [n, ...n.inside.flatMap(everything)];
/** What a person or a screen reader calls this control: its own text or the texts inside it. */
const spoken = (n) => (n.text || n.desc || n.hint || everything(n).slice(1).map((x) => x.text || x.desc).filter(Boolean).join(' ').slice(0, 60)).replace(/\s+/g, ' ');
const called = (n) => `${spoken(n) || n.id.replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2') || n.type}${n.where ? ` (${n.where})` : ''}`;

/** Small pictures often lie under a larger invisible area that takes the taps for them. A dark layer over the whole screen is no such area. */
function tapArea(n) {
  let top = n;
  while (top.parent) top = top.parent;
  const holds = (x, y) => x.box[0] <= y.box[0] && x.box[1] <= y.box[1] && x.box[2] >= y.box[2] && x.box[3] >= y.box[3], size = ([a, b, c, d]) => (c - a) * (d - b);
  const all = everything(top), taps = all.filter((x) => x.tap || x.field);
  return taps.find((x) => x !== n && x.type === 'View' && !x.inside.length && !spoken(x) && x.layer > n.layer && x.parent === n.parent && holds(x, n) && size(x.box) < size(top.box) / 6 && !taps.some((y) => y !== x && y !== n && holds(x, y)));
}

/** A place where a finger really meets this control. A bar or another control may lie over a part of it. null: it is hidden completely. */
function aim(n, bars = []) {
  const line = (x) => { const l = []; for (; x; x = x.parent) l.unshift(x); return l; }, mine = line(n), [a, b, c, d] = n.box;
  const over = (x) => { const other = line(x), i = other.findIndex((p, k) => p !== mine[k]); return i > 0 && !!mine[i] && other[i].layer > mine[i].layer; }; // newer versions of Android tell what is drawn later
  const area = tapArea(n), above = [...everything(mine[0]).filter((x) => x !== area && (x.tap || x.field || x.scrolls || x.id === 'action_bar_container') && over(x)), ...bars].map((x) => x.box);
  return [[5, 5], [5, 8], [5, 2], [2, 5], [8, 5], [2, 8], [8, 8], [5, 9.5], [5, 0.5]].map(([x, y]) => [a + (c - a) * x / 10, b + (d - b) * y / 10]).find(([x, y]) => !above.some((o) => x >= o[0] && x <= o[2] && y >= o[1] && y <= o[3])) || null;
}

module.exports = { how, listPhones, pickPhone, readCrashes, crashLines, mainThread, readScreen, spoken, called, aim, tapArea, quote };
