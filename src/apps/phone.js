// Runs an Android app on a connected phone: install, start, every screen, journeys, interruptions, speed, memory, random use.
// Rules: an app that is already on the phone is never touched, risky controls are never tapped,
// and all settings that were changed are put back.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { createHash } = require('crypto');
const { issue, some, wait, seconds, firstLine } = require('../util');
const { toCheck, judge } = require('../again');
const { METHODS } = require('../methods');
const { RISKY_LABEL } = require('../web/safety');
const { launcher } = require('./android');
const { readZip } = require('./open');
const { tryOnPhone, theirWay } = require('./personas');
const { sentence } = require('../steps');
const { command } = require('./show');
const { phonePictures, image, tapOn, filled, wayTo, controls, short } = require('./phone-proof');
const { ERROR_WORDS, TECHNICAL } = require('../web/walk');
const { how, pickPhone, readCrashes, crashLines, mainThread, readScreen, spoken, called, aim, tapArea, quote } = require('./adb');

const SECRET = 'Qa7391geheim'; // typed into password fields, then looked for in the phone's log
const PERMISSION = /permissioncontroller|packageinstaller/;
const INSTALL = {
  // The first group is about this phone, the second about the app.
  OLDER_SDK: ['phone', 'The phone is too old for this app'], NO_MATCHING_ABIS: ['phone', 'The app is not built for the processor of this phone'], INSUFFICIENT_STORAGE: ['phone', 'The phone has no free space'], USER_RESTRICTED: ['phone', 'The phone blocks installing over USB. Allow it in its developer options'],
  NO_CERTIFICATES: ['app', 'The app is not signed correctly'], DEPRECATED_SDK_VERSION: ['app', 'The app is made for a version that is too old'], MISSING_SHARED_LIBRARY: ['app', 'The app needs a library that the phone does not have'], VERSION_DOWNGRADE: ['phone', 'A newer version is installed'],
};

// Websites are guarded: nothing that changes data gets through. An app is not, so more labels are left alone.
/** Nothing on a phone stops what a button does, so more words count here. "Cancel" alone only closes a window. */
const risky = (label) => !/^cancel$|\bTab \d+ of \d+$/i.test(label.trim()) && (RISKY_LABEL.test(label) || /\b(sign ?up|register|create (an |my )?account|subscribe|post|share|invite|call|upload|install|update|reset|clear|empty|archive|block|leave|follow|unfollow|upgrade)\b|registrier|registrar|inscri|регистр|注册|註冊|登録|가입/i.test(label));
/** What nobody expects in a field. The longest comes last, because clearing it would take too long. */
const ODD = [['leaving the fields empty', '', () => 'Leave all fields empty'], ['typing signs into the fields', '\'"<b>&;%$\\{}'], ['typing a far too large number into the fields', '-99999999999999999999.5'], ['typing a very long text into the fields', 'Averylongtext.'.repeat(32), (text) => `Type a text of ${text.length} letters into the fields`]]; // no spaces: outside of a field, a space presses a button
const TALKBACK = 'Switch on TalkBack, the screen reader of Android', BELOW = 'with the command from the technical details', START = { closed: true, did: ['Open it'] };

/** What Android answers while its own system is down. Then nothing that is seen says anything about the app. */
const DOWN = /^(?:cmd: )?(?:Can't find service: (?:activity|package|window|settings|input)\b|Failure calling service \w+: (?:Broken pipe|Failed transaction))|^(?:java\.lang\.RuntimeException: )?android\.os\.DeadSystem\w*Exception/m;

async function runOnPhone(app, phone, t) {
  const { on, chosen, page, pages, extra, outDir } = t, mine = METHODS.android.filter((m) => m.phone).map((m) => m.id);
  let far = 0;
  let busy = [];
  const log = (message, part = far, tests = busy) => { far = part; busy = tests; t.log(message, part, tests.filter(on)); };
  // "Stop" ends the running command, and then the phone gets its settings back.
  let ending = false;
  const down = () => Object.assign(new Error(`Android itself stopped working on the phone, while ${doing}. Restart the phone, then test again`), { lost: true });
  const go = (how) => async (what, o) => {
    if (t.signal?.aborted && !ending) throw new Error('Stopped');
    const out = await phone[how](what, { timeout: 60000 * Math.max(1, pace / 2), ...o, signal: ending ? undefined : t.signal });
    if (how === 'shell' && !ending && DOWN.test(out)) throw down();
    return out;
  }, sh = go('shell'), raw = go('raw');
  const did = (id, note) => { if (on(id)) chosen.get(id).note = note; }, none = (id, note) => chosen.set(id, { on: false, note }), noneOf = (note, ids = mine) => ids.filter(on).forEach((id) => none(id, note));
  /** These tests were wanted, but something is in the way. The report says so at the top. */
  const held = (note, ids = mine) => ids.filter(on).forEach((id) => chosen.set(id, { on: false, blocked: true, note }));
  let second = null; // while a test is repeated, its findings are collected here
  let pictures = null, scene = START; // how a person can do what is done now: { did, closed, log } and a view of the screen, { png or file, boxes }. closed: something is done before the app is opened
  /** Adds what a developer needs to see the same: the scene, what happens then (see), code, log. Notes do without a picture. */
  const prove = (i, { png, file, boxes, ...more }) => Object.assign(i, { proof: { phone: phone.name, ...more, ...((png || file) && i.severity !== 'info' && pictures?.room(i) && pictures.view({ png, file, boxes })) } });
  const add = (method, severity, title, detail, fix, where = page, proof = {}) => { const i = prove({ ...issue(method, severity, title, detail, fix), device: phone.name, ...(where === page && { site: true }) }, proof); (second || where.issues).push(i); return i; };
  const seen = new Set(), known = new Map(), single = t.again === false, tally = { checked: 0, once: 0 }, facts = new Set(), replays = [];
  let places = new Set(), redo = null; // where the app broke, and how to do again what was just done: { s: the screen, act }
  const quick = Number(process.env.QA_PHONE_PACE) || 1; // only the tests of this program make the waits shorter
  let android, doing = 'starting', pace = quick, shots = 0, typedSecret = false, leaked = false, frozen = null, life = 0, loggedIn = false;
  /** What is done now, in words for the report, and how a person can do the same. */
  const doNow = (text, more = {}) => { doing = text; scene = more; };
  /** The way to a screen in sentences, after the app was opened. */
  const opened = () => [...known.values()][0], login = () => (loggedIn ? ['Log in, as in your login steps'] : []), route = (s) => [...login(), ...wayTo(s, opened())];
  const settle = (ms = 700) => wait(ms * pace), key = (k) => sh(`input keyevent ${k}`);
  /** Closes the keyboard, if it is open. "Back" does this on every Android, but only while the keyboard itself says that it can be seen. Otherwise it would leave the screen. Escape does nothing on Android 11. */
  const hideKeyboard = async () => {
    for (let i = 0; i < 3; i++) {
      const said = await sh("dumpsys input_method | grep -oE 'mInputShown=true|m(Window|DecorView)Visible=[a-z]+'");
      if (!/mInputShown/.test(said)) return false;
      if (/Visible=true/.test(said)) { await key(4); return true; }
      if (!/Visible=/.test(said)) { await key(111); return true; } // a keyboard that says nothing about itself
      await settle(300); // it is only just opening
    }
    return false;
  };

  if (app.bundle) return held('An App Bundle cannot be installed directly. Test an APK that was made from it');
  if (/^package:/m.test(await sh(`pm path ${quote(app.pkg)}`))) {
    if (!t.replace) return held('This app is already on the phone. Testing would delete its data, so nothing was done. Use a test phone, or remove the app first');
    await raw(['uninstall', app.pkg], { timeout: 120000 });
  }

  /** New crashes since the last look. Each place in the code is reported once, with what was being done. Returns all of them, or null. */
  const crashes = async (method, where) => {
    const answer = await sh("echo $(pidof system_server); logcat -d -v threadtime -b crash -b system AndroidRuntime:E DEBUG:V ActivityManager:E '*:S'"), system = answer.split('\n', 1)[0].trim();
    if (system !== (android ??= system)) throw down(); // Android has started again and closed every app. That is not the fault of this one
    const found = readCrashes(answer, app.pkg).filter((c) => !seen.has(c.key));
    if (frozen && !found.some((c) => c.kind === 'freeze')) found.push({ ...frozen, kind: 'freeze', title: 'App freezes', text: `It did not answer for ${Math.round(frozen.ms / 1000)} seconds` });
    frozen = null;
    for (const c of found) {
      const hang = c.kind === 'freeze', weak = hang && (c.unsure || c.process) && lame(), place = hang ? doing : `${c.title} ${c.text.split(' at ').at(-1)}`; // Android's own limit does not care how slow the phone is
      seen.add(c.key);
      c.known = places.has(place);
      places.add(place);
      if (!method || c.known) continue;
      const from = c.scene || scene, lines = crashLines(hang ? await stuckAt(c) : c, app.pkg), i = add(method, weak ? 'info' : 'critical', c.title, `While ${c.doing || doing}. ${c.text}${weak ? '. This emulator is very slow, so check it on a real phone' : ''}`, hang ? 'Move slow work, such as network and database access, away from the main thread.' : 'Give the crash log to the developers. It names the place in the code that broke.', where,
        { ...from, see: hang ? 'It does not react any more' : 'The app closes by itself', ...(lines.length && { code: { name: hang ? 'What the app was busy with (adb shell dumpsys dropbox)' : 'Crash log (adb logcat)', lines } }), log: [...(from.log || []), ...(hang && c.ms ? [['No answer for', `${Math.round(c.ms / 1000)} seconds`]] : []), ['Full log', hang ? 'adb shell dumpsys dropbox --print data_app_anr' : 'adb logcat -d -b crash']] });
      if (!hang) facts.add(i); // Android wrote down where the app broke, so this counts even if it does not happen again
      if (redo && !second && i.severity !== 'info') replays.push({ i, method, where, text: c.text, ...redo });
    }
    return found.length ? found : null;
  };
  /** Where the app was stuck. Android writes this down a moment after it has noticed the freeze, together with everything that the app was doing. */
  const stuckAt = async (c) => {
    const pid = c.pid || (await sh(`pidof ${app.pkg}`)).trim().split(' ')[0];
    for (let i = 0; ; i++) {
      const t = mainThread(await sh('dumpsys dropbox --print data_app_anr', { timeout: 60000 * Math.max(pace, 1) }).catch((e) => { if (e.lost) throw e; return ''; }), app.pkg, pid);
      if (t.lines.length || !c.pid || i === 2) return { lines: [...(c.lines || []), ...t.lines], mark: t.mark };
      await wait(2000 * Math.max(pace, 1));
    }
  };
  const lame = () => phone.emulator && pace > 2; // so slow that times say nothing about the app
  /** Does something while its findings are collected apart. Returns them. */
  const apart = async (fn) => { const old = places; second = []; places = new Set(); try { await fn(); return second; } finally { second = null; places = old; } };
  /** Runs one test, and once more when it found something. What does not come back does not count. */
  const sure = async (id, name, run) => {
    const before = new Set(page.issues);
    await run();
    const found = page.issues.filter((i) => !before.has(i) && i.method === id && !i.once && !i.twice), first = [{ url: page.url, issues: [...found] }], todo = toCheck(first);
    if (single || !todo.issues.size) return;
    log(`Second look: ${name}`);
    const kept = { ...chosen.get(id) }, { memory } = extra, r = judge(first, [{ url: page.url, issues: await apart(run) }], todo, { facts });
    chosen.set(id, kept);
    if (memory) extra.memory = memory;
    page.issues.push(...first[0].issues.slice(found.length)); // what only the second look has met
    tally.checked += r.checked; tally.once += r.once;
  };
  /** The own small reader (reader/Reader.java) also reads screens that never stand still. Android's command is there for phones that do not allow the reader. */
  const READER = '/data/local/tmp/qa-reader.dex';
  let reader = 0;
  const read = async () => {
    if (reader > 0) {
      const answer = await sh(`CLASSPATH=/system/framework/uiautomator.jar:${READER} app_process /system/bin Reader ${Math.round(500 * Math.min(pace, 2))} ${Math.round(3000 * Math.min(pace, 2))} 2>&1`, { timeout: 120000 });
      if (/<hierarchy|null root node/.test(answer)) { reader = 3; return answer; }
      if (--reader > 0) return '';
    }
    return sh('uiautomator dump /data/local/tmp/qa.xml 2>&1; cat /data/local/tmp/qa.xml; rm -f /data/local/tmp/qa.xml', { timeout: 120000 });
  };
  /** What is on the screen now. While an app is frozen, Android cannot read its screen. */
  const look = async () => {
    const since = Date.now();
    let mute = 0, tries = 0;
    // Android itself calls 5 seconds without an answer a freeze. On a slow emulator nobody can be sure, so there it becomes a hint.
    const note = () => { const sure = mute > 5000 * pace; if (tries > 1 && (sure || (lame() && mute > 15000))) frozen = { ms: mute, doing, scene, unsure: !sure }; };
    for (let i = 0; i < 4 || (mute && Date.now() - since < 40000 * pace); i++) {
      const answer = await read(), s = readScreen(answer);
      if (/null root node/.test(answer)) { mute = Date.now() - since; tries++; }
      // Slow phones say that some other program does not respond. This window covers the app, so it is told to wait.
      const window = s?.find((n) => n.id === 'aerr_wait') || s?.find((n) => n.id === 'aerr_close'), about = window && (await sh('dumpsys window | grep -m 1 mCurrentFocus')).match(/Application (?:Not Responding|Error): ([\w.]+)/)?.[1];
      if (about && about !== app.pkg) await tap(window); else if (s) { note(); return s; }
      await settle(800);
    }
    note();
    return null; // games and videos never stand still
  };
  const main = app.components.find(launcher), startName = `${app.pkg}/${main?.name}`;
  let longest = 0; // the slowest good start so far
  const start = async () => {
    // Android gives up waiting after ten seconds, although the app may still be on its way. If the app crashes at the start, Android 8 never answers.
    const begin = Date.now(), limit = 25000 * Math.max(pace, 1), out = await sh(`am start -W -n ${quote(startName)}`, { timeout: longest ? Math.min(limit, 10000 + 3 * longest) : limit }).catch((e) => { if (!e.late) throw e; return 'Status: timeout'; }), late = /Status: timeout/.test(out);
    let ok = /Status: ok/.test(out);
    for (let i = 0; late && !ok && i < 10 && (await sh(`pidof ${quote(app.pkg)}`)).trim(); i++) { ok = await inFront(); if (!ok) await settle(1500); }
    const ms = Number(out.match(late ? /WaitTime: (\d+)/ : /TotalTime: (\d+)/)?.[1]);
    if (ok) longest = Math.max(longest, Date.now() - begin);
    return { ok, ms: Number.isFinite(ms) ? ms : null, out };
  };
  const front = async () => (await sh("dumpsys activity activities | grep -m 1 -E 'ResumedActivity'")).match(/ u\d+ ([\w.]+)\/([\w.$]+)/) || [];
  const activity = async () => (await front())[2]?.split('.').pop() || 'Screen', inFront = async () => (await front())[1] === app.pkg;
  let edges = []; // the bars of the phone, as last seen
  const free = (n) => !!aim(n, edges), tap = (n, times = 1) => { const [a, b, c, d] = n.box, [x, y] = aim(n, edges) || [(a + c) / 2, (b + d) / 2]; return sh(Array(times).fill(`input tap ${Math.round(x)} ${Math.round(y)}`).join('; ')); };
  /** Android types "%s" as a space, so the two signs themselves are sent one after the other. Letters that wait for more than ten seconds get lost, so long texts are sent in pieces. */
  const type = async (text) => { if (/[^\x20-\x7e]/.test(text)) throw new Error('Only plain letters, digits and signs can be typed on the phone'); for (const part of text.split(/(?<=%)(?=s)/).flatMap((x) => x.match(/.{1,90}/g))) await sh(`input text ${quote(part.replace(/ /g, '%s'))}`); };
  /**
   * Taps a field until it is selected. On a slow phone a tap can get lost, and then the letters would land in the field before.
   * find: the same field on a new look at the screen. Some apps do not say which field is selected. There, two taps must do.
   * Returns the field, or null when another one keeps the cursor.
   */
  const select = async (n, find) => {
    for (let i = 0; ; i++) {
      await tap(n);
      await settle(300);
      const ui = await look(), now = ui && find(ui), other = ui?.some((x) => x.field && x.focused);
      if (!now || now.focused || (i && !other)) return now || n;
      if (i === 3) return null;
      n = now;
    }
  };
  /** How to find the same field again: by its number among the fields, or by its id. */
  const sameField = (n, ui) => { const all = ui.filter((x) => x.field), k = all.indexOf(n); return (now) => { const l = now.filter((x) => x.field); return l.length === all.length ? l[k] : (n.id && l.find((x) => x.id === n.id)) || null; }; };
  const clear = (n) => sh(`input keyevent 123${' 67'.repeat(Math.min(80, Math.max(20, n.text.length + 1)))}`); // to the end, then delete
  const picture = async () => { const png = await raw(['exec-out', 'screencap', '-p'], { binary: true, timeout: 40000 * Math.max(pace, 1) }); return png.toString('latin1', 1, 4) === 'PNG' ? png : null; };
  const shot = async (name) => { const file = `screenshots/${name}.png`, png = await picture(); if (!png) return null; fs.writeFileSync(path.join(outDir, file), png); pictures?.has(file, png); t.show?.(file); return file; };
  /** A password that was typed into the app must not appear in the log of the phone. */
  const leak = async (from = { did: ['Type a password into the app and go on'] }) => {
    if (!typedSecret || leaked || !on('security')) return;
    const lines = (await sh(`logcat -d -v brief | grep -F ${SECRET}`)).split('\n').filter((l) => l.includes(SECRET) && !/InputDispatcher|adbd|input/i.test(l.split(':')[0]));
    leaked = lines.length > 0;
    if (leaked) add('security', 'critical', 'Password is written to the phone log', 'A password typed into the app appeared in the system log.', 'Never write what the user types to the log.', page, { ...from, did: [...from.did, `Read the log of the phone, ${BELOW}`], see: 'The password is in the log', code: { name: 'Log of the phone (adb logcat)', lines: lines.slice(0, 4).map((l) => ['', short(l.split(SECRET).join('••••'), 200), 1]) }, log: [['Command', 'adb logcat -d']] });
  };
  /** The visible bars of the phone. Android 10 and older do not name them. */
  const bars = async () => [...(await sh('dumpsys window | grep -E "(STATUS_BAR|NAVIGATION_BAR|statusBars|navigationBars) frame=.* visible=true"')).matchAll(/(STATUS|status|NAV|nav)\w* frame=\[(\d+),(\d+)\]\[(\d+),(\d+)\]/g)].map(([, what, ...box]) => ({ top: /status/i.test(what), box: box.map(Number) })).filter((x, i, all) => x.box[3] > x.box[1] && all.findIndex((y) => `${y.box}` === `${x.box}`) === i);
  const print = (ui) => ui.map((n) => `${n.type}|${n.id}|${n.text}|${n.desc}|${n.checked}|${n.selected}|${n.box}`).join('\n');

  // ---- settings: remembered now, put back at the end ----
  const kept = {};
  for (const [space, name] of [['system', 'accelerometer_rotation'], ['system', 'user_rotation'], ['system', 'font_scale'], ['system', 'show_password'], ['global', 'window_animation_scale'], ['global', 'transition_animation_scale'], ['global', 'animator_duration_scale'], ['global', 'stay_on_while_plugged_in'], ['global', 'auto_time_zone']]) kept[`${space} ${name}`] = (await sh(`settings get ${space} ${name}`)).trim();
  const night = (await sh('cmd uimode night')).match(/Night mode: (\w+)/)?.[1];
  const homeZone = (await sh('getprop persist.sys.timezone')).trim(), setZone = async (z) => { await sh(`settings put global auto_time_zone 0; cmd alarm set-timezone ${quote(z)}`); moved = z !== homeZone; return (await sh('getprop persist.sys.timezone')).trim() === z; };
  let moved = false;
  const connect = (yes) => sh(phone.sdk >= 30 ? `cmd connectivity airplane-mode ${yes ? 'disable' : 'enable'}` : `svc wifi ${yes ? 'enable' : 'disable'}; svc data ${yes ? 'enable' : 'disable'}`);
  const saver = async (yes) => { await sh(yes ? 'dumpsys battery unplug; cmd power set-mode 1' : 'cmd power set-mode 0; dumpsys battery reset'); saving = yes; }; // there is no battery saver while a phone is charging
  let offline = false, weak = false, saving = false, installed = false, oddScreens = 0;
  const slow = async (yes) => { const out = await raw(['emu', 'network', 'speed', yes ? 'edge' : 'full']); await raw(['emu', 'network', 'delay', yes ? 'edge' : 'none']); weak = yes; return /\bOK\b/.test(out); };
  const putBack = async () => {
    ending = true;
    for (const [k, v] of Object.entries(kept)) await sh(v === 'null' || v === '' ? `settings delete ${k}` : `settings put ${k} ${quote(v)}`).catch(() => {});
    if (moved) await sh(`cmd alarm set-timezone ${quote(homeZone)}`).catch(() => {});
    if (night) await sh(`cmd uimode night ${night}`).catch(() => {});
    if (offline) await connect(true).catch(() => {});
    if (weak) await slow(false).catch(() => {});
    if (saving) await saver(false).catch(() => {});
    await sh(`cmd statusbar send-disable-flag none; rm -f ${READER} /data/local/tmp/qa.xml /data/local/tmp/oat/*/qa-reader.*; rmdir /data/local/tmp/oat/* /data/local/tmp/oat 2>/dev/null`).catch(() => {}); // Android makes a faster copy of the reader there
    if (installed) await raw(['uninstall', app.pkg], { timeout: 120000 }).catch(() => {});
  };

  /** Shows a screen for the first time: takes a picture, checks it, and lists what can be tapped. */
  const remember = async (ui, name, sign, via) => {
    const up = (n, test) => { for (let x = n.parent; x; x = x.parent) if (test(x)) return true; return false; }, menu = ui.find((n) => /(List|Grid)View$/.test(n.type) && n.box[2] - n.box[0] < size[0] * 0.9);
    const texts = ui.filter((n) => (n.text || n.desc) && !n.field && !n.tap && !up(n, (x) => x.tap)), bar = (n) => up(n, (x) => /toolbar|action_?bar/i.test(x.id)); // a heading says more than the bar, which often only names the app
    const title = texts.find((n) => /title/i.test(n.id) && !bar(n)) || texts.find(bar) || (!menu && texts.find((n) => n.box[1] < size[1] * 0.25)), many = [...known.values()].filter((s) => s.name === name).length;
    const s = { name, via, parts: [...new Set(ui.map((n) => n.type))].slice(0, 8).join(', '), page: { key: createHash('sha1').update(sign).digest('hex').slice(0, 10), url: many ? `${name} (${many + 1})` : name, title: title ? spoken(title) : menu ? `Menu: ${menu.inside.map(spoken).filter(Boolean).slice(0, 4).join(', ')}` : '', status: 'Screen', issues: [], screenshots: {}, metrics: {}, actions: [] }, done: new Set(), hidden: new Map(), todo: [], rows: {}, leads: {}, scrolls: 0 };
    known.set(sign, s);
    pages.push(s.page);
    const file = await shot(`screen-${++shots}`);
    if (file) s.page.screenshots.phone = file;
    edges = await bars();
    list(s, ui);
    if (on('accessibility')) for (const { proof: { nodes, did, see }, ...i } of checkScreen(ui, density, size)) s.page.issues.push(prove({ ...i, device: phone.name }, { did: [...route(s), ...did], see, file, boxes: nodes.map((n) => (tapArea(n) || n).box), code: controls(nodes, density) }));
    const hit = [], covered = on('clicking') ? underBars(ui, edges, hit) : [];
    if (covered.length) add('clicking', 'major', 'Content lies under a bar', some(covered), 'Android 15 and later draw apps from edge to edge. Keep a distance with window insets, or with android:fitsSystemWindows.', s.page, { did: route(s), see: 'A bar lies over the marked places', file, boxes: hit.map((n) => n.box), code: controls(hit, density) });
    return s;
  };
  const id = (n) => `${n.type}#${n.id}|${called(n)}`;
  const list = (s, ui) => {
    const area = (n) => /Layout|Group$|^View$/.test(n.type) && !n.parent?.scrolls && !/(List|Grid|Recycler)View$/.test(n.parent?.type), areas = tapAreas(ui); // real buttons first: a large area often opens a panel over them
    for (const n of [...ui].sort((a, b) => area(a) - area(b))) {
      if (!n.tap || !n.enabled || n.pkg !== app.pkg || n.field || areas.has(n) || n.box[2] - n.box[0] < 4 || s.done.has(id(n)) || s.todo.some((x) => x.id === id(n)) || (!spoken(n) && halfHidden(n, ui))) continue;
      if (risky(called(n))) { s.done.add(id(n)); s.page.actions.push({ label: called(n), result: 'skipped, could change something' }); continue; }
      if (!free(n)) { s.hidden.set(id(n), called(n)); continue; } // perhaps it can be reached after scrolling
      // Rows of a list share their id. Many modern apps have no ids at all: there, rows are equally wide neighbours in a list.
      const kind = n.id ? `${n.type}#${n.id}` : n.parent?.scrolls && n.parent.inside.filter((x) => x.type === n.type && x.box[0] === n.box[0] && x.box[2] === n.box[2]).length >= 3 ? `${n.type} in a list` : id(n);
      s.rows[kind] = (s.rows[kind] || 0) + 1;
      if (s.rows[kind] <= 12) s.todo.push({ id: id(n), kind, label: called(n), low: s.scrolls, nameless: !spoken(n) });
    }
  };
  /** Fills in what is empty. Returns [[name of the field, what was typed]]. */
  const fillFields = async (ui) => {
    const typed = [];
    for (const n of ui.filter((x) => x.field && x.enabled && free(x) && (!x.text || x.text === x.hint || x.password || x.maybeHint)).slice(0, 6)) {
      const what = `${n.text} ${n.hint} ${n.desc} ${n.id}`.toLowerCase(), text = n.password ? SECRET : /mail/.test(what) ? 'test@example.com' : /phone|mobile/.test(what) ? '5551234567' : /number|amount|age|zip|quantity|pin/.test(what) ? '12' : 'Test';
      if (n.password) { if (!(await select(n, sameField(n, ui)))) continue; typedSecret = true; } // a password must not land in another field, where the app may write it down
      else { await tap(n); await settle(300); }
      await type(text);
      typed.push([called(n), n.password ? 'any password' : text]);
      // The old text is still there: it was no hint but real content. So the new letters are taken away again.
      if (n.maybeHint && !n.password && (await look())?.some((x) => x.field && x.id === n.id && x.text.length > text.length && x.text.includes(text))) await sh(`input keyevent${' 67'.repeat(text.length)}`);
      await hideKeyboard();
    }
    return typed;
  };

  let density = 2, size = [1080, 2000], times = '';
  const moves = []; // how smoothly each tried screen scrolled
  try {
    // ---- install and start ----
    log('Installing on the phone', 0.02, ['start']);
    if (/INJECT_EVENTS/.test(await key('KEYCODE_WAKEUP'))) return held('The phone does not let this program tap and type. Switch on "USB debugging (Security settings)" too. It is next to "USB debugging" in the developer options, for example on phones from Xiaomi');
    await sh('wm dismiss-keyguard; svc power stayon usb; settings put global window_animation_scale 0; settings put global transition_animation_scale 0; settings put global animator_duration_scale 0; settings put system show_password 0'); // the last typed letter of a password must not appear in a video
    density = Number((await sh('wm density')).match(/(\d+)\s*$/)?.[1] || 320) / 160;
    size = (await sh('wm size')).match(/(\d+)x(\d+)\s*$/)?.slice(1).map(Number) || size;
    pictures = phonePictures(outDir, size, density);
    const files = await installFiles(t.file, app, phone), notReady = /Can't find service|Can't connect to|Broken pipe|DeadSystem|DeadObject/;
    let out = '';
    for (let i = 0; i < 6; i++) { // a phone that is still starting has no installer yet
      if (i) await wait(10000 * quick);
      out = await raw([files.length > 1 ? 'install-multiple' : 'install', '-t', ...files], { timeout: 300000 });
      if (!notReady.test(out)) break;
    }
    if (!/^Success/m.test(out)) {
      const code = out.match(/INSTALL_(?:PARSE_)?FAILED_(\w+)/)?.[1] || '', [who, text] = notReady.test(out) ? ['phone', 'The phone is still starting. Wait until it is ready, then test again'] : INSTALL[code] || ['app', out.match(/Failure \[(.*)\]/)?.[1] || firstLine(out.replace(/^Performing .*\n/m, '').trim()) || 'The phone gave no reason'];
      if (who === 'app' && on('start')) add('start', 'critical', 'App cannot be installed', `${text} (${code || 'no code'})`, 'Fix this first. Nobody can install the app like this.', page, { closed: true, did: [], see: 'The phone refuses the app', log: [['Answer of the phone', out.replace(/^Performing .*\n/m, '').trim()], ...(files.length > 1 ? [] : [command(app, 'adb install -t FILE')])] });
      if (who === 'phone') return held(`Not installed. ${text}`);
      noneOf(`Not installed. ${text}`, mine.filter((x) => x !== 'start'));
      return did('start', 'The phone refused the app');
    }
    installed = true;
    if (/\b1 file pushed/.test(await raw(['push', path.join(__dirname, 'reader', 'reader.dex'), READER]))) reader = 2;
    if (!main) return noneOf('The app has no start screen');
    await raw(['logcat', '-c']);
    await crashes(); // remembers which Android system this is
    log('Starting the app', 0.05, ['start']);
    const first = await start();
    await settle(2500);
    const alive = async () => !!(await sh(`pidof ${quote(app.pkg)}`)).trim(), running = await alive(), crashed = await crashes('start');
    if (crashed || !first.ok || !running) {
      if (!crashed) add('start', 'critical', first.ok ? 'App closes by itself after the start' : 'App does not start', first.out.split('\n').find((l) => /^Error/.test(l)) || 'It is not running any more after 3 seconds.', 'Start it with adb logcat running and look at the last lines.', page, { ...scene, see: first.ok ? 'It closes again after a moment' : 'It does not open', code: { name: 'Answer of Android', lines: first.out.trim().split('\n').slice(0, 12).map((l) => ['', l.trimEnd(), ...(/^Error/.test(l) ? [1] : [])]) }, log: [['Command', `adb shell am start -W -n ${startName}`]] });
      let better = false;
      if (!single) { // perhaps the phone was still busy with the installation. If it works now, all other tests can go on
        log('Starting the app once more', 0.07);
        const again = await apart(async () => { await sh(`am force-stop ${quote(app.pkg)}`); await settle(1500); const x = await start(); await settle(2500); better = !(await crashes('start')) && x.ok && (await alive()); });
        const found = page.issues.filter((i) => i.method === 'start' && i.severity === 'critical');
        for (const i of found) i[!better || again.length ? 'twice' : facts.has(i) ? 'rare' : 'once'] = true;
        tally.checked += found.length; if (better) tally.once += found.filter((i) => i.once).length;
      }
      did('start', `Tried on ${phone.name}`);
      if (!better) return noneOf('Not possible, because the app does not stay open', mine.filter((x) => x !== 'start'));
    }
    if (!on('start')) { /* the other tests still need the app */ } else did('start', `Started on ${phone.name}`);
    const t0 = Date.now(), here = await look();
    const speedOf = (since) => quick * Math.min(20, Math.max(1, (Date.now() - since) / (reader ? 1500 : 2500))); // slow emulators get more time everywhere
    pace = speedOf(t0);
    if (pace > 2 * quick) { await wait(4000 * quick); const t1 = Date.now(); await look(); pace = Math.min(pace, speedOf(t1)); } // the first look can meet a phone that is still busy with the start
    if (here && /systemui|keyguard/.test(here[0].pkg)) return held('The phone is locked. Unlock it and keep it awake', mine.filter((x) => x !== 'start'));

    // ---- speed: before anything else runs ----
    if (on('speed')) {
      log('Measuring the start time', 0.1, ['speed']);
      const cold = [], warm = [];
      for (let i = 0; i < 3; i++) { await sh(`am force-stop ${quote(app.pkg)}`); await settle(800); const r = await start(); if (r.ms) cold.push(r.ms); await settle(1200); }
      for (let i = 0; i < 3; i++) { await key('KEYCODE_HOME'); await settle(800); const r = await start(); if (r.ms) warm.push(r.ms); await settle(600); }
      const middle = (l) => l.sort((a, b) => a - b)[Math.floor(l.length / 2)], [c, w] = [middle(cold), middle(warm)];
      extra.startTime = { cold: c, warm: w };
      const long = (ms) => (ms >= 10000 ? 'more than 10' : (ms / 1000).toFixed(1)); // Android stops counting there
      // The limits are those of Android vitals in the Play Console: 5 seconds cold, 1.5 seconds hot.
      const all = (l) => ['Measured', `${l.map((ms) => (ms / 1000).toFixed(1)).join(', ')} seconds`], open = `am start -W -n ${startName}`;
      if (seconds(c) > 5) add('speed', phone.emulator ? 'info' : 'major', 'App starts too slowly', `${long(c)} seconds after a full stop${phone.emulator ? ', on an emulator' : ''}`, 'Do less work before the first screen. Google counts more than 5 seconds as bad behaviour.', page, { ...START, see: `The first screen comes after ${long(c)} seconds`, log: [all(cold), ['Command', `adb shell "am force-stop ${app.pkg}; ${open}"`]] });
      if (seconds(w) > 1.5) add('speed', phone.emulator ? 'info' : 'minor', 'Coming back to the app is slow', `${long(w)} seconds${phone.emulator ? ', on an emulator' : ''}`, 'Keep what is on the screen, and load new data afterwards.', page, { did: ['Go to the home screen', 'Open the app again'], see: `Its screen comes after ${long(w)} seconds`, log: [all(warm), ['Command', `adb shell "input keyevent KEYCODE_HOME; ${open}"`]] });
      times = c ? `First screen after ${long(c)} s, coming back ${w ? `after ${long(w)} s` : 'not measured'}` : 'The phone gave no times';
      did('speed', times);
      await crashes('speed');
    }

    // ---- login ----
    if (t.login) {
      log('Logging in', 0.14, ['journeys']);
      const id = on('journeys') ? 'journeys' : 'start';
      await sure(id, 'Login steps', async () => {
        const { proof, ...r } = await journey({ ...t.login, name: 'Login steps' }, 'login');
        extra.login = extra.login ? { ...r, again: r.passed ? 'passed' : 'failed' } : r;
        loggedIn = r.passed;
        if (!r.passed) add(id, 'critical', 'Login steps failed', `At "${r.failedAt}": ${r.error}`, 'Correct the login steps and run the test again.', page, proof);
      });
      if (!loggedIn) for (const i of page.issues) if (i.title === 'Login steps failed') i.detail += '. Screens behind the login were not tested';
    }

    // ---- every screen ----
    if (on('clicking') || on('accessibility') || on('forms')) {
      const walk = await explore();
      await replay();
      const taps = [...known.values()].reduce((n, s) => n + s.page.actions.filter((a) => !/skipped|hidden/.test(a.result)).length, 0);
      if (walk.blank) {
        if (on('accessibility')) add('accessibility', 'major', 'Screen readers find nothing in this app', 'Android knows no text and no button on its screens.', 'Describe texts and buttons for TalkBack. Apps that draw everything themselves, such as games, need extra code for this.', page, { did: [`${TALKBACK}, and touch the screen`], see: 'It says nothing', file: opened().page.screenshots.phone, log: [['Android knows only', opened().parts], ['Command', 'adb shell uiautomator dump /dev/tty']] });
        held('The app draws its screens itself, as games do, and does not tell Android about its buttons. Only random use can try it', ['clicking']);
      } else if (on('clicking')) { if (known.size) did('clicking', `${known.size} ${known.size === 1 ? 'screen' : 'screens'}, ${taps} controls tapped on ${phone.name}${walk.rest}`); else held('The screens could not be read, because something on them never stops moving', ['clicking']); }
      if (on('forms')) { if (oddScreens) did('forms', `Empty fields, signs, too large numbers and very long text on ${oddScreens} ${oddScreens === 1 ? 'screen' : 'screens'}`); else if (walk.fields) held('The time was over before the fields could be tried', ['forms']); else none('forms', 'No screen with a field was found'); }
      const worst = moves.sort((a, b) => b.slow - a.slow)[0];
      if (worst) {
        extra.frames = { total: worst.total, slow: worst.slow };
        did('speed', `${times}. ${worst.slow.toFixed(0)}% of the pictures were late while scrolling`);
        if (worst.slow > 25) add('speed', phone.emulator ? 'info' : worst.slow > 50 ? 'major' : 'minor', 'Movement is not smooth', `${worst.slow.toFixed(0)}% of ${worst.total} pictures came too late while scrolling on ${worst.name}${phone.emulator ? ', on an emulator' : ''}`, 'Move slow work away from the main thread, and simplify the layouts.', page, { did: [...route(worst.s), 'Scroll quickly down and up again'], see: 'The movement is jerky', file: worst.s.page.screenshots.phone, log: [['Measured', `${Math.round(worst.total * worst.slow / 100)} of ${worst.total} pictures came too late`], ['Command', `adb shell dumpsys gfxinfo ${app.pkg}`]] });
      } else if (on('speed')) did('speed', `${times}. ${lame() ? 'This emulator is too slow to judge scrolling' : 'No screen that scrolls was found'}`);
    }
    await leak();

    // ---- journeys ----
    if (on('journeys')) {
      if (!t.flows?.length) none('journeys', t.login ? 'Only the login steps were run' : 'No steps were written');
      else {
        extra.flows = [];
        for (const [i, f] of t.flows.entries()) {
          log(`Journey: ${f.name}`, 0.55 + 0.05 * (i / t.flows.length), ['journeys']);
          await sure('journeys', f.name, async () => {
            const { proof, ...r } = await journey(f, second ? 'again' : i);
            if (second) extra.flows[i].again = r.passed ? 'passed' : 'failed'; else extra.flows.push(r);
            if (!r.passed) add('journeys', 'critical', `User journey fails: ${f.name}`, `At "${r.failedAt}": ${r.error}`, 'Watch the video in the report, then repeat the step by hand.', page, proof);
          });
        }
        fs.rmSync(path.join(outDir, 'screenshots', 'journey-again.png'), { force: true });
        const late = extra.flows.filter((f) => f.again === 'passed').length;
        did('journeys', `${extra.flows.filter((f) => f.passed).length + late} of ${extra.flows.length} passed on ${phone.name}${late ? `, ${late} only in the second try` : ''}`);
      }
    }
    if (on('personas')) {
      await personas();
    }
    if (on('interruptions')) { log('Turning the phone, leaving and coming back', 0.64, ['interruptions']); await sure('interruptions', 'turning the phone, leaving and coming back', interruptions); }
    if (on('textsize')) { log('Largest text and dark theme', 0.72, ['textsize']); await sure('textsize', 'largest text and dark theme', textSize); }
    if (on('offline')) { log('Switching off the connection', 0.79, ['offline']); await sure('offline', 'without a connection', noConnection); }
    if (on('memory')) { log('Measuring memory', 0.85, ['memory']); await sure('memory', 'memory', memory); }
    if (on('monkey')) { log('Random use', 0.92, ['monkey']); await monkey(); }
  } catch (e) {
    const why = firstLine(e), left = mine.filter((x) => on(x) && !chosen.get(x).note), some = left.filter((x) => pages.some((p) => p.issues.some((i) => i.method === x && i.severity !== 'info')));
    for (const x of some) Object.assign(chosen.get(x), { blocked: true, note: `Not complete. ${why}` }); // what was found until then counts
    held(`Not finished. ${why}`, left.filter((x) => !some.includes(x)));
  } finally { if (tally.checked) extra.again = tally; pictures?.tidy(pages); await putBack(); }

  async function fresh(clear) {
    life++;
    await sh(clear ? `pm clear ${quote(app.pkg)}` : `am force-stop ${quote(app.pkg)}`);
    await settle(500);
    await start();
    await settle(1800);
  }

  /** Walks through the app like a curious user: taps what is new, goes back when everything was tried. */
  async function explore() {
    const begin = Date.now(), long = 60000 * (t.minutes || 15 * Math.min(Math.max(pace, 1), 2)), most = { taps: 400, screens: t.screens || 40 }, asked = new Set(), blame = ['clicking', 'forms', 'accessibility'].find(on);
    // Three rows of a list that lead to the same screen are enough. Rows that lead to different screens are all tried.
    const left = (x) => x.todo.filter(({ kind }) => { const l = x.leads[kind]; return !(l?.length >= 3 && new Set(l).size === 1 && l[0] !== x.sign); });
    let secret = false, taps = 0, stuck = 0, blind = 0, empty = 0, from = null, ready = null, last = null, stay = null; // stay: it only scrolled, so it is still the same screen
    const scrolled = new Map();
    while (taps < most.taps && stuck < 10 && blind < 3 && Date.now() - begin < long) {
      log(`Trying every screen: ${known.size} found, ${taps} taps`, 0.15 + 0.4 * Math.max(taps / most.taps, (Date.now() - begin) / long), ['clicking', 'forms', 'accessibility', 'speed']);
      let ui = ready || await look(); // what was seen after the last tap is good enough for the next one
      ready = null;
      if (!ui) { blind++; await key(4); await settle(); continue; }
      if (PERMISSION.test(ui[0].pkg)) {
        // Refuse the first time, allow the second time: both must work.
        const text = ui.find((n) => /message/.test(n.id))?.text || ui.map((n) => n.text).join(' '), no = ui.find((n) => /^permission_deny/.test(n.id)), yes = ui.find((n) => /^permission_allow/.test(n.id)), refuse = !asked.has(text) && no;
        asked.add(text);
        const ask = refuse || yes;
        doNow(refuse ? 'refusing a permission' : 'allowing a permission', { did: [...(from ? [...route(from.s), ...filled(from.s.typed), tapOn(from.next)] : []), `${refuse ? 'Refuse' : 'Allow'} what the app asks for: "${short(text, 80)}"`], png: ask && (await picture()), boxes: ask ? [ask.box] : [] });
        redo = null; // Android asks only once
        if (ask) await tap(ask); else await key(4);
        if (refuse && from) { from.s.done.delete(from.next.id); from.s.todo.unshift(from.next); } // the same control again: this time it is allowed
        await settle();
        if (await crashes(refuse && on('interruptions') ? 'interruptions' : blame)) await fresh();
        continue;
      }
      if (ui[0].pkg !== app.pkg) {
        if (known.size && [...known.values()].every((x) => x.over)) break; // everything was tried, and "back" has left the app
        const close = ui.find((n) => n.id === 'aerr_close');
        if (close) await tap(close); else await key(4);
        await settle();
        ui = await look();
        if (!ui || ui[0].pkg !== app.pkg) { await start(); await settle(1500); }
        stuck++;
        continue;
      }
      const blank = !ui.some((n) => n.pkg === app.pkg && (n.tap || n.field || n.text || n.desc));
      if (blank && empty++ < 4) { await settle(2000); continue; } // still loading?
      empty = 0;
      if (ui.some((n) => n.field && n.focused) && (await hideKeyboard())) { await settle(); ui = (await look()) || ui; } // a keyboard lies over the lower buttons
      const name = await activity(), sign = signature(name, ui.filter((n) => n.pkg === app.pkg));
      const other = known.get(sign), lists = ui.filter((n) => n.scrolls).map((n) => `${n.type}#${n.id}`);
      let s = (stay && (other === stay || (!other && name === stay.name && lists.some((x) => stay.lists.includes(x)))) ? stay : null) || other || scrolled.get(sign); // a swipe can also open something by mistake
      if (stay && s === stay) {
        if (!other) scrolled.set(sign, s);
        list(s, ui); // what has come into view
        if (s.scrolls >= 3 && !s.todo.length) s.bottom = true; // only more of the same
      }
      stay = null;
      const came = from;
      from = null;
      if (came) { (came.s.leads[came.kind] ||= []).push(s ? s.sign : sign); if ((s ? s.sign : sign) !== came.s.sign) (came.s.ways ||= []).push({ label: came.next.label, to: s ? s.sign : sign }); }
      if (!s) {
        if (known.size >= most.screens) { stuck++; await key(4); await settle(); continue; }
        s = Object.assign(await remember(ui, name, sign, came), { sign, visits: 0, blank });
        stuck = 0;
      }
      if (s.life !== life && !s.breaks && ui.some((n) => n.field)) { // on the first visit, and after every restart, because then the fields are empty again
        s.life = life;
        doNow(`filling in the fields on ${s.page.url}`, { did: [], file: s.page.screenshots.phone, boxes: ui.filter((n) => n.field && n.enabled).map((n) => n.box) });
        redo = { s, act: () => {} }; // the way to a screen fills in its fields anyway
        s.typed = await fillFields(ui);
        scene.did = [...route(s), ...filled(s.typed)];
        ui = (await look()) || ui;
        if (await crashes(blame, s.page)) { s.breaks = true; await fresh(); continue; }
      }
      s.lists = lists;
      const field = ui.some((n) => n.field && n.enabled);
      if (field) s.fields = true;
      if (on('forms') && field && !oddScreens && Date.now() - begin > long * 0.7) { s.odd = true; oddScreens++; await oddInput(s); continue; } // before the time is over
      s.todo = left(s);
      const next = s.todo.shift(), target = next && ui.find((n) => id(n) === next.id);
      const down = async () => { await sh(`input swipe ${size[0] / 2 | 0} ${size[1] * 0.75 | 0} ${size[0] / 2 | 0} ${size[1] * 0.3 | 0} 300`); await settle(); };
      if (next && !target) { // it is further down, and the screen starts at the top again
        if (next.low && !next.sought) { next.sought = true; s.todo.unshift(next); for (let i = 0; i < next.low; i++) await down(); stay = s; } else s.done.add(next.id);
        continue;
      }
      if (next && !free(target)) { s.hidden.set(next.id, next.label); ready = ui; continue; }
      if (!next) {
        if (s.scrolls < 8 && !s.bottom && ui.some((n) => n.scrolls)) { // look further down before leaving
          if (!s.scrolls++ && on('speed') && !lame() && moves.length < 3) await smooth(s);
          await down();
          const more = await look();
          s.bottom = !more || print(more) === print(ui);
          if (more && more[0].pkg === app.pkg) { ready = more; stay = s; }
          continue;
        }
        if (on('forms') && !s.odd && oddScreens < 6 && field) { s.odd = true; oddScreens++; await oddInput(s); continue; }
        // A crash leads back to the first screen. Screens that are not finished are opened again, the same way as the first time.
        const way = (x) => { const l = []; for (; x.via && !l.includes(x); x = x.via.s) l.push(x); return l; }, step = [...known.values()].filter((x) => x !== s && x.visits < 6 && left(x).length).map((x) => [x, way(x).find((y) => y.via.s === s)]).find(([, y]) => y);
        if (step) {
          const [goal, { via }] = step, n = ui.find((x) => id(x) === via.next.id);
          goal.visits++;
          doNow(`going back to ${goal.page.url}`, { did: [...route(s), ...filled(s.typed), tapOn(via.next)], ...(n && !via.next.low && { file: s.page.screenshots.phone, boxes: [n.box] }) });
          redo = { s, act: () => tapAgain(via.next) };
          if (n) { from = via; await tap(n); await settle(); if (await crashes(blame, s.page)) { from = null; await fresh(); } }
          continue;
        }
        stuck++;
        s.over = true;
        doNow(`going back from ${s.page.url}`, { did: [...route(s), ...filled(s.typed), 'Go back'], file: s.page.screenshots.phone });
        redo = { s, act: () => key(4) };
        await key(4);
        await settle();
        if (await crashes(blame, s.page)) await fresh();
        continue;
      }
      const before = print(ui), button = on('clicking') && /Button|Image/.test(target.type), was = button || last?.before !== before ? await picture() : last.was;
      last = { before, was };
      // Banking apps, for example, forbid pictures of their screens. Then nothing at all can be seen, and the picture says nothing about this control.
      const words = ui.filter((n) => n.pkg === app.pkg && !n.inside.length && (n.text || n.desc) && n.box[1] > size[1] * 0.06); // below the bar with the clock
      if (was && words.length && !words.some((n) => visible(was, n.box, size))) secret = true;
      else if (!visible(was, target.box, size)) { s.hidden.set(next.id, next.label); ready = ui; continue; }
      s.done.add(next.id);
      taps++;
      stuck = s.visits = 0;
      from = { s, kind: next.kind, next };
      doNow(`tapping "${next.label}" on ${s.page.url}`, { did: [...route(s), ...filled(s.typed), tapOn(next)], png: was, boxes: [target.box] });
      redo = { s, act: () => tapAgain(next) };
      const broken = async (now) => {
        const l = await crashes(blame, s.page), hang = l?.every((c) => c.kind === 'freeze');
        if (!l) return false;
        s.page.actions.push({ label: next.label, result: !hang ? 'crash' : l.every((c) => c.unsure) ? 'answers very slowly' : 'freezes' });
        if (hang && now) ready = now; else { from = null; await fresh(); }
        return true;
      };
      await tap(target);
      await settle();
      if (await broken()) continue;
      if (ui.some((n) => n.password)) await leak(scene);
      let after = await look(), seen = false;
      if (frozen && await broken(after)) continue;
      const same = () => !seen && after && print(after) === before && !target.checkable && !target.selected && !target.inside.some((n) => n.selected);
      if (same()) { // maybe only slow: wait, then tap once more
        await settle(1500);
        after = await look();
        seen = button && different(was, await picture());
        if (same()) {
          await tap(target);
          // A short message is a window of its own, and some signs show only in the picture.
          seen = button && (/[1-9]/.test(await sh("dumpsys window windows | grep -cE ' (Toast|PopupWindow:[0-9a-f]+)}'")) || (await settle(800), different(was, await picture())));
          await settle(700);
          after = await look();
        }
      }
      const more = button && after ? belowZero(ui, after, target) : 0;
      if (more) { // a counter, for example the number of pieces: at zero there is often a mistake
        doNow(`${doing} until the number is below zero`, { ...scene, did: [...scene.did.slice(0, -1), `${tapOn(next)} ${more + 1} times, until the number is below zero`] });
        redo = { s, act: async () => { for (let i = 0; i <= more; i++) await tapAgain(next); } };
        await tap(target, more);
        await settle();
        if (await broken()) continue;
        after = await look();
      }
      ready = after;
      s.page.actions = s.page.actions.filter((a) => a.label !== next.label || a.result !== 'asks for a permission'); // it was tapped again to allow what was refused before
      s.page.actions.push({ label: next.label, result: same() ? (secret ? 'unclear without pictures' : 'no reaction') : !after || after[0].pkg === app.pkg ? 'works' : PERMISSION.test(after[0].pkg) ? 'asks for a permission' : 'opened another app' });
      if (button && same() && !secret) add('clicking', 'minor', 'Button shows no reaction', `"${next.label}" was tapped twice, and nothing changed on the screen`, 'Connect it to an action, or show that something happened.', s.page, { ...scene, see: 'Nothing changes on the screen' });
    }
    const typing = [...known.values()].find((s) => s.fields);
    if (on('forms') && typing && !oddScreens) { // the time was over first
      await fresh();
      if ((await look())?.some((n) => n.field && n.enabled && n.pkg === app.pkg)) { oddScreens++; await oddInput(typing); }
    }
    for (const s of known.values()) for (const [n, label] of s.hidden) if (![...known.values()].some((x) => x.done.has(n) || x.todo.some((y) => y.id === n))) s.page.actions.push({ label, result: 'hidden behind something else' });
    const over = Date.now() - begin >= long, rest = [...known.values()].reduce((n, s) => n + left(s).length, 0);
    return { fields: !!typing, blank: known.size > 0 && [...known.values()].every((s) => s.blank), rest: `${over ? `. The ${Math.round(long / 60000)} minutes were over before everything was tried` : rest ? `. ${rest} more could not be reached again` : ''}${secret ? '. The app forbids pictures of its screens, so they are empty in this report' : ''}` };
  }

  /** Finds a control again, further down if necessary, and taps it. */
  async function tapAgain({ id: wanted, low = 0 }) {
    for (let i = 0; i <= low; i++) {
      const n = (await look())?.find((x) => id(x) === wanted && x.pkg === app.pkg && free(x));
      if (n) { await tap(n); await settle(); return true; }
      await sh(`input swipe ${size[0] / 2 | 0} ${size[1] * 0.75 | 0} ${size[0] / 2 | 0} ${size[1] * 0.3 | 0} 300`);
      await settle();
    }
    return false;
  }
  /** Opens a screen again on the same way as the first time. Returns false when it cannot be reached. */
  async function goTo(s) {
    const way = [], fill = async () => { const ui = await look(); if (ui?.some((n) => n.field)) await fillFields(ui); };
    for (let x = s; x.via && !way.includes(x); x = x.via.s) way.unshift(x);
    await fresh();
    await fill();
    for (const { via } of way) { if (!(await tapAgain(via.next))) return false; await fill(); }
    const ui = await look();
    return !!ui && signature(await activity(), ui.filter((n) => n.pkg === app.pkg)) === s.sign;
  }
  /** Does again what led to a crash or a freeze. Developers want to know first whether it happens every time. */
  async function replay() {
    redo = null;
    if (single) return;
    for (const { i, method, where, text, s, act } of replays.splice(0).slice(0, 5)) {
      log(`Second look: ${i.title}`);
      let there = false;
      const sure = facts.has(i), again = await apart(async () => { there = await goTo(s); if (there) { await act(); await settle(); await look(); } await crashes(method, where); }), back = again.some((x) => x.title === i.title && (!sure || x.detail.includes(text)));
      if (!back && !there) continue; // the way there is no longer the same
      i[back ? 'twice' : sure ? 'rare' : 'once'] = true;
      tally.checked++;
      if (i.once) tally.once++;
    }
    if (life) await fresh();
  }

  /** Scrolls quickly down and up again. Android counts the pictures that came too late. */
  async function smooth(s) {
    const swipe = (from, to) => Array(3).fill(`input swipe ${size[0] / 2 | 0} ${size[1] * from | 0} ${size[0] / 2 | 0} ${size[1] * to | 0} 120`).join('; ');
    doNow(`scrolling quickly on ${s.page.url}`, { did: [...route(s), 'Scroll quickly down and up again'], file: s.page.screenshots.phone });
    redo = { s, act: () => smooth(s) };
    const measure = async () => {
      await sh(`dumpsys gfxinfo ${quote(app.pkg)} reset >/dev/null`);
      await sh(swipe(0.72, 0.32));
      await settle(800);
      await sh(swipe(0.32, 0.72));
      await settle(1200);
      const g = await sh(`dumpsys gfxinfo ${quote(app.pkg)}`), total = Number(g.match(/Total frames rendered: (\d+)/)?.[1] || 0), slow = Number((g.match(/Janky frames \(legacy\): \d+ \(([\d.]+)%\)/) || g.match(/Janky frames: \d+ \(([\d.]+)%\)/))?.[1] || 0);
      return { s, name: s.page.url, total, slow };
    };
    let m = await measure();
    if (m.total >= 60 && m.slow > 25 && !single) { const x = await measure(); if (x.total >= 60 && x.slow < m.slow) m = x; } // the phone may have been busy with something else
    if (m.total >= 60 && !second) moves.push(m);
    await crashes('speed', s.page);
  }

  /** Every round fills all fields of the screen and taps its button. The app may refuse, but it must not crash. */
  async function oddInput(s) {
    redo = { s, act: () => oddInput(s) };
    for (const [what, text, said = (x) => `Type ${x} into the fields`] of ODD) {
      const ui = await look(), fields = (ui || []).filter((n) => n.field && n.enabled && n.pkg === app.pkg && free(n)).slice(0, 5);
      if (!fields.length) return; // the app has moved on
      doNow(`${what} on ${s.page.url}`, { did: [...route(s), said(text)], file: s.page.screenshots.phone, boxes: fields.map((n) => n.box) });
      log(`Unusual input: ${doing}`); // on a slow emulator this takes minutes
      for (const n of fields) { await tap(n); await settle(300); await clear(n); if (text) await type(text); await hideKeyboard(); await settle(200); }
      if (await crashes('forms', s.page)) return void await fresh();
      const below = ui.filter((n) => n.tap && n.enabled && free(n) && !n.field && !n.checkable && n.box[1] >= fields.at(-1).box[3] - 2 && !risky(called(n))), button = below.find((n) => /Button$/.test(n.type)) || below[0];
      if (!button) continue;
      doNow(`${doing} and tapping "${called(button)}"`, { did: [...scene.did, tapOn({ label: called(button), nameless: !spoken(button) })], png: await picture(), boxes: [button.box] });
      await tap(button);
      await settle(1200);
      if (await crashes('forms', s.page)) return void await fresh();
      if (!(await look())?.some((n) => n.field && n.id === fields[0].id)) { await key(4); await settle(); }
    }
  }

  async function interruptions() {
    const tried = [];
    doNow('turning the phone sideways', { did: ['Turn the phone sideways'] });
    await fresh();
    let ui = await look(), find = null, field = ui?.find((n) => n.field && n.enabled && !n.password && n.pkg === app.pkg);
    if (field) {
      find = sameField(field, ui);
      scene.did.unshift(`Type Turned42 into "${short(called(field))}"`);
      await tap(field); await settle(400); await type('Turned42'); await hideKeyboard(); await settle(400);
      if (!(await look())?.some((n) => n.text.includes('Turned42'))) { field = null; scene.did.shift(); } // it did not get there, so it cannot get lost
    }
    await sh('settings put system accelerometer_rotation 0; settings put system user_rotation 1');
    await settle(2000);
    if (!(await crashes('interruptions'))) {
      const file = await shot('sideways');
      if (file) page.screenshots.sideways = file;
      ui = await look();
      if (field && ui && ui[0].pkg === app.pkg && !ui.some((n) => n.text.includes('Turned42'))) add('interruptions', 'major', 'Typed text is lost when the phone is turned', `Field "${called(field)}"`, 'Keep the text, for example with android:id on the field or a ViewModel.', page, { ...scene, see: `"${short(called(field))}" is empty again`, file, boxes: [find(ui)?.box].filter(Boolean) });
    }
    await sh('settings put system user_rotation 0');
    await settle(1200);
    await crashes('interruptions');
    tried.push('turned');
    doNow('leaving the app and coming back', { did: ['Go to the home screen', 'Open the app again'] });
    await key('KEYCODE_HOME'); await settle(1200); await start(); await settle(1500); await crashes('interruptions');
    doNow('coming back after Android closed the app in the background', { did: ['Go to the home screen', `Let Android close the app, ${BELOW}`, 'Open the app again'], log: [['Command', `adb shell am kill ${app.pkg}`]] });
    await key('KEYCODE_HOME'); await settle(1500); await sh(`am kill ${quote(app.pkg)}`); await settle(800); await start(); await settle(2000); await crashes('interruptions');
    tried.push('left and came back', 'closed by the system');
    doNow('the phone runs out of memory', { did: [`Tell the app that memory is running out, ${BELOW}`], log: [['Command', `adb shell am send-trim-memory ${app.pkg} RUNNING_CRITICAL`]] });
    await sh(`am send-trim-memory ${quote(app.pkg)} RUNNING_CRITICAL`); await settle(1200); await crashes('interruptions');
    tried.push('low memory');
    doNow('using the battery saver', { closed: true, did: ['Switch on the battery saver of the phone', 'Open the app'] });
    await saver(true);
    await fresh(); await settle(1000); await crashes('interruptions');
    await saver(false);
    await key('KEYCODE_WAKEUP');
    tried.push('battery saver');
    did('interruptions', `Tried: ${tried.join(', ')}`);
  }

  async function textSize() {
    await fresh();
    const normal = await look();
    doNow('using the largest text size', { closed: true, did: ['Choose the largest text size in the settings of the phone', 'Open the app'] });
    await sh('settings put system font_scale 2.0');
    await settle(1500);
    await fresh();
    if (!(await crashes('textsize'))) {
      const file = await shot('large-text'), ui = await look(), hit = [], lost = normal && ui && ui[0].pkg === app.pkg && !ui.some((n) => n.scrolls) ? tooLarge(normal, ui, hit) : [];
      if (file) page.screenshots['large text'] = file;
      if (lost.length) add('textsize', 'major', 'Texts do not fit with the largest text size', `The screen does not scroll. ${some(lost)}`, 'Put the content into a scrolling view and avoid fixed heights.', page, { ...scene, see: `${hit.length ? 'The marked texts are cut off' : 'Texts are missing'}, and the screen does not scroll`, file, boxes: hit.map((n) => n.box), log: [['Texts', lost.slice(0, 12).join('\n')]] });
    }
    await sh(kept['system font_scale'] === 'null' ? 'settings delete system font_scale' : `settings put system font_scale ${quote(kept['system font_scale'])}`);
    doNow('using the dark theme', { closed: true, did: ['Switch on the dark theme of the phone', 'Open the app'] });
    await sh('cmd uimode night yes');
    await settle(1500);
    await fresh();
    if (!(await crashes('textsize'))) { const file = await shot('dark'); if (file) page.screenshots.dark = file; }
    if (night) await sh(`cmd uimode night ${night}`);
    did('textsize', 'Text at 200% and the dark theme were tried');
  }

  async function noConnection() {
    let tried = '';
    const online = async () => /Active default network: \d/.test(await sh("dumpsys connectivity | grep -m 1 'Active default network'"));
    if (phone.wireless) return held('The phone is connected over Wi-Fi, so its connection cannot be switched off. Use a cable', ['offline']);
    await fresh();
    const inTitle = (n) => !!n && (/^(action_bar_container|toolbar)$/i.test(n.id) || inTitle(n.parent));
    const count = (ui) => (ui || []).filter((n) => n.pkg === app.pkg && (n.text || n.desc).length > 1 && !inTitle(n)).length, normal = count(await look());
    if (/^emulator-/.test(phone.serial) && await slow(true)) { // a real phone does not let a program slow down its connection
      doNow('starting on a weak connection', { closed: true, did: ['Give the phone a slow connection (in the emulator: Extended controls, Cellular, EDGE)', 'Open the app'] });
      await fresh();
      await settle(4000);
      if (!(await crashes('offline'))) {
        const file = await shot('weak-connection'), ui = await look();
        if (file) page.screenshots['weak connection'] = file;
        if (ui && ui[0].pkg === app.pkg && !count(ui) && !ui.some((n) => /Progress/.test(n.type))) add('offline', 'minor', 'Empty screen on a weak connection', 'Nothing to read and no loading sign after 6 seconds with a slow mobile connection (EDGE)', 'Show the frame of the screen and a loading sign at once.', page, { ...scene, see: 'The screen stays empty for more than 6 seconds', file });
      }
      await slow(false);
      tried = 'Started with a slow connection';
    }
    doNow('starting without a connection', { closed: true, did: ['Switch on flight mode', 'Open the app'] });
    offline = true;
    await connect(false);
    for (let i = 0; i < 4; i++) { await settle(2500); if (!(await online())) break; }
    if (await online()) { // Android 8 and some makers do not allow it
      await connect(true);
      offline = false;
      const why = 'This phone does not let a program switch off its connection. Switch on flight mode by hand and open the app';
      return tried ? did('offline', `${tried}. ${why}`) : held(why, ['offline']);
    }
    await fresh();
    await settle(2500);
    if (!(await crashes('offline'))) {
      const file = await shot('offline'), ui = await look(), words = (ui || []).map((n) => `${n.text} ${n.desc}`).join(' ');
      if (file) page.screenshots.offline = file;
      if (normal && ui && ui[0].pkg === app.pkg && !count(ui)) add('offline', 'major', 'Empty screen without a connection', 'The app shows no text at all.', 'Say that there is no connection and offer "Try again".', page, { ...scene, see: 'The screen stays empty', file });
      else if (ui && count(ui) < normal * 0.6 && !/offline|connect|internet|network|try again|retry/i.test(words)) add('offline', 'minor', 'App does not say that there is no connection', `${normal} texts with a connection, ${count(ui)} without`, 'Tell the user, and offer "Try again".', page, { ...scene, see: 'A part of the screen is missing, and no words say why', file });
    }
    await connect(true);
    offline = false;
    await settle(2500);
    did('offline', tried ? `${tried} and in flight mode` : 'Started in flight mode');
  }

  async function memory() {
    // Android clears unused memory before it counts open screens, so a rising count is a real leak. Asked by name, Android 11 sometimes answers about all apps.
    const read = async (again = 3) => { const m = await sh(`p=$(pidof ${quote(app.pkg)}); [ -n "$p" ] && dumpsys meminfo \${p%% *}`, { timeout: 60000 * Math.max(pace, 1) }); if (again && !/Activities:\s+\d/.test(m)) { await settle(3000); return read(again - 1); } return { screens: Number(m.match(/Activities:\s+(\d+)/)?.[1]), mb: Math.round(Number(m.match(/TOTAL(?: PSS:)?\s+(\d+)/)?.[1]) / 1024) }; };
    doNow('turning the phone ten times', { did: ['Turn the phone ten times'] });
    await fresh();
    await sh('settings put system accelerometer_rotation 0');
    const before = await read();
    for (let i = 1; i <= 10; i++) { await sh(`settings put system user_rotation ${i % 2}`); await settle(900); }
    await settle(2500);
    let after = await read();
    for (let i = 0; i < 4 && after.screens - before.screens >= 6; i++) { await settle(3000); after = await read(); } // Android needs a moment to clear away closed screens
    await crashes('memory');
    if (!Number.isFinite(before.screens) || !Number.isFinite(after.screens)) return held('The phone gave no memory numbers', ['memory']);
    extra.memory = { before, after };
    if (after.screens - before.screens >= 6) add('memory', 'major', 'Closed screens stay in memory', `${before.screens} before and ${after.screens} after turning the phone ten times (${before.mb} to ${after.mb} MB)`, 'Something still points to the old screen, such as a static variable, a timer or a listener. LeakCanary shows the exact place.', page, { ...scene, see: `${after.screens} screens of the app are still in memory`, log: [['Open screens (Activities)', `${before.screens} before, ${after.screens} after`], ['Memory', `${before.mb} MB before, ${after.mb} MB after`], ['Command', `adb shell dumpsys meminfo ${app.pkg}`]] });
    did('memory', `${before.mb} to ${after.mb} MB after ten turns, ${after.screens} ${after.screens === 1 ? 'screen' : 'screens'} in memory`);
  }

  async function monkey() {
    const seed = t.seed ?? 1 + Math.floor(Math.random() * 9999), events = 600;
    const same = `monkey -p ${app.pkg} -s ${seed} --throttle 60 --pct-syskeys 0 --pct-anyevent 0 -v ${events}`, go = async () => {
      await fresh();
      // Keeps random swipes away from the phone's own settings.
      await sh('cmd statusbar send-disable-flag statusbar-expansion');
      const out = await sh(`monkey -p ${quote(app.pkg)} -s ${seed} --throttle 60 --pct-syskeys 0 --pct-anyevent 0 --ignore-crashes --ignore-timeouts -v ${events}`, { timeout: 240000 * Math.max(pace, 1) });
      return { done: Number(out.match(/Events injected: (\d+)/)?.[1] || 0), bad: out.split('\n').filter((l) => /^\/\/ (CRASH|NOT RESPONDING|Short Msg|Long Msg)\b/.test(l)) };
    };
    doNow(`random use (seed ${seed})`, { did: [`Let the phone tap the same places again, ${BELOW}`], log: [['Command', `adb shell ${same}`]] });
    const first = await go(), broke = await crashes('monkey'), found = page.issues.filter((i) => i.method === 'monkey');
    if (found.length && !single) { // the same seed taps the same places, so a second time shows whether it repeats
      const again = await apart(async () => { await go(); await crashes('monkey'); });
      for (const i of found.filter((x) => x.severity !== 'info')) { const back = again.some((x) => x.title === i.title && (!facts.has(i) || x.detail === i.detail)); i[back ? 'twice' : facts.has(i) ? 'rare' : 'once'] = true; tally.checked++; if (i.once) tally.once++; }
    } else if (first.bad.length && !broke) add('monkey', 'critical', 'App crashes during random use', `Seed ${seed}`, 'Repeat it with the same seed while adb logcat runs.', page, { ...scene, see: 'The app closes by itself', code: { name: 'Answer of the command', lines: first.bad.slice(0, 12).map((l) => ['', l.trimEnd(), 1]) } });
    extra.seed = seed;
    did('monkey', `${first.done} random actions, seed ${seed}${broke?.some((c) => c.known) ? '. Some met a crash that is already on the list' : ''}`);
  }

  /** Different people try the same goals. */
  async function personas() {
    if (!t.people?.length) return none('personas', 'No persona was chosen');
    const first = [...known.values()][0], goals = (first?.ways || []).map(({ label, to }) => ({ label, title: known.get(to)?.page.title || '' })).filter((w, i, all) => w.label && !/ \(/.test(w.label) && w.title.length > 2 && !/^Menu: |\d/.test(w.title) && w.title !== first.page.title && all.findIndex((x) => x.title === w.title) === i)
      .map(({ label, title }) => ({ name: `Find "${title}"`, auto: true, steps: [{ action: 'click', target: label, value: '', line: `click ${label}` }, { action: 'text', target: title, value: '', line: `expect text ${title}` }] }));
    const zoneWorks = homeZone && (await setZone('America/Los_Angeles')); // tried once, because not every phone allows it
    if (homeZone) await setZone(homeZone);
    const can = (h) => (h === 'slow' && !phone.emulator ? 'Slow connection only on an emulator' : h === 'zone' && !zoneWorks ? 'This phone does not allow another time zone' : '');
    const relogin = async () => { loggedIn = false; const r = await journey({ ...t.login, name: 'Login steps' }, 'login-again', { habits: [], clear: true }); loggedIn = r.passed; };
    const r = await tryOnPhone({ flows: loggedIn || !t.login ? t.flows || [] : [], login: loggedIn ? t.login : null, goals, people: t.people, minutes: t.minutes || 20 * Math.min(Math.max(pace, 1), 3) }, { journey, can, relogin, log: (m, part) => log(m, 0.6 + 0.04 * part, ['personas']), add: (severity, title, detail, fix, proof) => add('personas', severity, title, detail, fix, page, proof) });
    for (const f of fs.readdirSync(path.join(outDir, 'screenshots')).filter((x) => /^(try-\d+|login-again)\./.test(x))) fs.rmSync(path.join(outDir, 'screenshots', f));
    if (r.none) return none('personas', r.none);
    extra.personas = r.table;
    return did('personas', r.note);
  }

  /** Runs written steps with the same words as for websites, and films the screen.
      who: a persona with habits, see ../personas.js. normal: how a normal user went the same way. */
  async function journey(flow, i, who) {
    const has = (h) => !!who?.habits.includes(h), r = { name: flow.name, passed: true, steps: [], ...(who && { actions: 0, moved: [], problems: [], erred: false }) }, film = '/data/local/tmp/qa-film.mp4', file = who ? i : `journey-${i}`, filming = who ? who.film : i !== 'again', begin = Date.now();
    const luck = String(Math.floor(1e5 + Math.random() * 9e5)), fill = (x) => (typeof x === 'string' ? x.replaceAll('$RANDOM', luck) : x), steps = flow.steps.map((s) => ({ ...s, target: fill(s.target), value: fill(s.value) }));
    if (has('large')) await sh(`settings put system font_scale ${phone.sdk >= 34 ? 2 : 1.3}`); // the largest size that people can choose
    if (has('dark')) await sh('cmd uimode night yes');
    if (has('slow')) await slow(true);
    if (has('zone')) await setZone('America/Los_Angeles');
    try { return await walk(); } finally {
      if (has('large')) await sh(kept['system font_scale'] === 'null' ? 'settings delete system font_scale' : `settings put system font_scale ${quote(kept['system font_scale'])}`);
      if (has('dark') && night) await sh(`cmd uimode night ${night}`);
      if (has('slow')) await slow(false);
      if (has('zone')) await setZone(homeZone);
    }
    async function walk() {
    await fresh(who ? who.clear : !loggedIn); // every journey starts with an empty app, or logged in
    // Without a graphics chip, filming makes an emulator several times slower. A small film helps.
    const camera = filming && spawn(...how(phone.adb || 'adb', ['-s', phone.serial, 'shell', 'screenrecord', '--time-limit', '170', '--size', lame() ? '360x640' : '720x1280', '--bit-rate', lame() ? '1000000' : '2000000', film]), { stdio: 'ignore', windowsHide: true });
    if (camera) camera.on('error', () => {});
    const norm = (x) => x.trim().toLowerCase(), control = (n) => { for (let x = n; x; x = x.parent) if (x.tap) return x; return null; };
    /** Exact words before parts of words, and things that can be tapped before headings with the same words. Who only hears the names does not know the ids. */
    const hit = (ui, words) => { const same = ui.filter((n) => [n.text, n.desc, n.hint, ...(has('keys') ? [] : [n.id])].some((v) => norm(v) === norm(words))), part = ui.filter((n) => [n.text, n.desc, n.hint].some((v) => norm(v).includes(norm(words)))); return same.find(control) || part.find(control) || same[0] || part[0]; };
    const until = async (test, error) => { const end = Date.now() + (has('slow') ? 15000 : 9000) * Math.max(pace, 0.15); for (;;) { const ui = await look(), x = ui && test(ui); if (x) return x; if (Date.now() > end) throw new Error(error); await settle(400); } };
    /** Like a person: looks at the screen first, then scrolls down to the end, and then once more from the top. */
    const search = async (test, error) => {
      let ui = await look(), before = '', found = ui && test(ui);
      if (!found && !ui?.some((n) => n.scrolls)) return until(test, error);
      if (!found) { await settle(1200); ui = await look(); found = ui && test(ui); } // it may still be loading
      for (const way of ['down', 'up']) for (let i = 0; i < 15 && !found && ui; i++) {
        const area = ui.filter((n) => n.scrolls).sort((a, b) => room(b) - room(a))[0], now = way + print(ui);
        if (!area || now === before) break; // the end of the list
        before = now;
        const [a, b, c, d] = area.box, x = (a + c) >> 1, low = Math.round(b + (d - b) * 0.8), high = Math.round(b + (d - b) * 0.25);
        await sh(way === 'down' ? `input swipe ${x} ${low} ${x} ${high} 600` : `input swipe ${x} ${high} ${x} ${low} 300`); // slowly, so that nothing is skipped
        await settle(500);
        ui = await look();
        found = ui && test(ui);
      }
      if (!found) throw new Error(error);
      return found;
    };
    const room = ({ box: [a, b, c, d] }) => (c - a) * (d - b);
    /** A field is found by its own words, or by the label directly before it. */
    const field = (ui, words) => { const n = hit(ui, words); if (!n) return null; if (n.field) return n; const at = ui.indexOf(n); return ui.slice(at).find((x) => x.field) || null; };
    const missing = (w) => `"${w}" was not found on the screen`, shows = (ui, words) => ui.some((n) => norm(`${n.text} ${n.desc}`).includes(norm(words))); // many buttons show their text in capitals
    // ---- what only personas do ----
    const typed = [], sender = (s) => /^(click|press)$/.test(s.action);
    let at = 0; // the number of the step
    const stepsTo = (n) => [...(who?.clear ? [] : login()), ...steps.slice(0, n).map((s) => sentence(s, true))];
    /** Something that this person notices. nodes: where it is on the screen. The second try takes a picture of it. */
    const problem = async (id, detail, nodes = []) => {
      if (r.problems.some((p) => p.id === id && p.detail === detail)) return;
      const p = { id, detail };
      r.problems.push(p);
      if (who.film || id === 'anyPassword') p.proof = { did: stepsTo(at + 1), png: await picture(), boxes: nodes.filter(Boolean).map((n) => n.box) };
    };
    const lastSend = steps.findLastIndex((s, n) => sender(s) && steps.slice(0, n).some((x) => x.action === 'fill')), restAt = lastSend >= 0 ? lastSend : steps.findLastIndex(sender);
    const where = async () => { const ui = await look(); return ui ? signature(await activity(), ui.filter((n) => n.pkg === app.pkg)) : ''; };
    const enter = async (s, value) => {
      const find = (ui) => field(ui, s.target), n = await search(find, missing(s.target)), now = await select(n, find);
      if (!now) throw new Error(`"${s.target}" could not be selected. Another field keeps the cursor`);
      if (now.text && now.text !== now.hint) await clear(now);
      if (value) await type(value);
      await hideKeyboard();
      return n;
    };
    const tapOn = async (s, times) => { const n = await search((ui) => hit(ui, s.target), missing(s.target)), c = control(n) || n; await (times ? sh(((x) => `${x} & ${x}; wait`)(`input tap ${(aim(c, edges) || [(c.box[0] + c.box[2]) / 2, (c.box[1] + c.box[3]) / 2]).map(Math.round).join(' ')}`)) : tap(c)); return n; };
    const thereNow = (s, ui) => !!ui && (s.action === 'text' ? shows(ui, s.target) : s.action === 'fill' ? !!field(ui, s.target) : !!hit(ui, s.target));
    const lost = async () => { const ui = await look(); return typed.filter((x) => { const n = x.seen = ui && field(ui, x.s.target); return n && (x.password ? !n.text || n.text === n.hint : !n.text.includes(x.value)); }); };
    /** Android closes apps that wait in the background. Coming back must look as if nothing had happened. */
    const leave = async () => {
      await key('KEYCODE_HOME'); await settle(1500); await sh(`am kill ${quote(app.pkg)}`); await settle(800); await start(); await settle(2000);
      const gone = await lost();
      if (gone.length) await problem('lostAway', `Empty again: ${gone.map((x) => x.s.target).join(', ')}`, gone.map((x) => x.seen));
      for (const x of gone) { await enter(x.s, x.value); r.actions++; }
    };
    /** Sends one mistake first. Returns true when it was accepted, so that the way goes on from there. */
    const errFirst = async (s, n) => {
      const next = steps.slice(n + 1).find((x) => !/^(wait|noText|press|open)$/.test(x.action));
      if (!next || (next.action === 'text' && ERROR_WORDS.test(next.target))) return false;
      const pass = typed.length <= 3 && typed.find((x) => x.password), mail = typed.find((x) => !x.password && /^\S+@\S+$/.test(x.value)), [plan, wrong, kind] = pass && who.typos.left > 0 ? [pass, `${pass.value}x`, 'password'] : mail ? [mail, mail.value.replace('@', '.'), 'mail'] : [];
      if (!plan) return false;
      if (kind === 'password') who.typos.left--;
      r.erred = true; r.actions += 2;
      const old = await look(), after = kind === 'mail' && next.target.includes(plan.value) ? { ...next, target: next.target.replace(plan.value, wrong) } : next;
      if (thereNow(after, old)) return false; // the answer could not be recognised
      await enter(plan.s, wrong); await tapOn(s); await settle(700);
      let toast = /[1-9]/.test(await sh("dumpsys window windows | grep -cE ' (Toast|PopupWindow:[0-9a-f]+)}'")), ui = await look(), words = [];
      for (let k = 0; k < 5; k++) {
        if (thereNow(after, ui)) {
          if (kind === 'mail') await problem('accepted', `The e-mail address without "@" in "${plan.s.target}"`); else if (next.action === 'text') await problem('anyPassword', `At "${s.line}"`);
          if (kind === 'mail') for (const x of steps) if (x.action === 'text') x.target = x.target.replace(plan.value, wrong);
          return true;
        }
        words = (ui || []).filter((x) => !x.field && (x.text || x.desc) && !(old || []).some((y) => y.text === x.text && y.desc === x.desc)).map((x) => x.text || x.desc);
        if (toast || words.length) break;
        await settle(700); ui = await look();
      }
      if (!ui || !field(ui, plan.s.target)) { const ok = ui?.find((x) => x.tap && /^(ok|okay|close|got it)$/i.test(spoken(x))); if (ok) await tap(ok); else await key(4); await settle(); } // a message in a window of its own
      else if (!toast && !words.length) await problem('silent', kind === 'mail' ? `After an e-mail address without "@" in "${plan.s.target}"` : 'After a wrong password', [field(ui, plan.s.target)]);
      const told = words.find((w) => TECHNICAL.test(w));
      if (told) await problem('technical', `"${told.slice(0, 120)}"`, [ui?.find((x) => x.text === told || x.desc === told)]);
      const gone = (await lost()).filter((x) => x !== plan);
      if (gone.some((x) => !x.password)) await problem('lostMistake', `Empty again: ${gone.filter((x) => !x.password).map((x) => x.s.target).join(', ')}`, gone.filter((x) => !x.password).map((x) => x.seen));
      for (const x of [...gone, plan]) await enter(x.s, x.value);
      return false;
    };
    let went = false;
    const personClick = async (s, n) => {
      const moves = who.normal?.moved.includes(n), was = who.normal ? '' : await where();
      if (has('mistakes') && typed.length && moves && !r.erred && (await errFirst(s, n))) { typed.length = 0; return; }
      r.actions++;
      await tapOn(s, has('taps') && moves);
      if (!who.normal) { await settle(700); if ((await where()) !== was) r.moved.push(n); return; }
      if (!moves) return;
      const free = !typed.length;
      typed.length = 0;
      if (has('taps') && free) { // after "back", the screen before must be there and not the same one again
        await settle(1200);
        const now = await where(), name = await activity();
        await hideKeyboard(); await key(4); await settle(900);
        if (!(await inFront())) { await start(); await settle(1200); } else if ((await where()) === now && (await activity()) === name) { await problem('double', `At "${s.line}"`); return; }
        if (thereNow(s, await look())) await tapOn(s);
      } else if (has('back') && free && !went) {
        went = true; r.actions += 2;
        await settle(1200); await hideKeyboard(); await key(4); await settle(900);
        if (!(await inFront())) { await start(); await settle(1200); }
        await tapOn(s);
      }
    };
    for (const [n, s] of steps.entries()) {
      const began = Date.now();
      at = n;
      if (!/^(text|noText|wait)$/.test(s.action)) doNow(`the journey "${flow.name}", step "${s.line}"`, theirWay(who?.habits, { did: stepsTo(n + 1) })); // the last step that did something
      try {
        if (has('pause') && n === restAt) await leave();
        if (s.action === 'open') { if (/^https?:|^\w+:\/\//.test(s.target)) await sh(`am start -W -a android.intent.action.VIEW -d ${quote(s.target)} ${quote(app.pkg)}`); else await start(); }
        else if (who && s.action === 'fill') { r.actions++; const f = await enter(s, s.value); if (has('keys') && !f.hint && !f.desc && !(f.text && f.maybeHint)) await problem('nameless', `The field "${s.target}" has no spoken name`, [f]); typed.push({ s, value: s.value, password: f.password || s.secret }); }
        else if (who && s.action === 'click') await personClick(s, n);
        else if (s.action === 'fill') await enter(s, s.value);
        else if (s.action === 'choose') { for (const words of [s.value, s.target]) { const n = await search((ui) => hit(ui, words), missing(words)); await tap(control(n) || n); await settle(); } }
        else if (s.action === 'click') { const n = await search((ui) => hit(ui, s.target), missing(s.target)); await tap(control(n) || n); }
        else if (s.action === 'check' || s.action === 'uncheck') { const n = await search((ui) => { const h = hit(ui, s.target); return h && (h.checkable ? h : ui.slice(ui.indexOf(h)).find((x) => x.checkable) || null); }, missing(s.target)); if (n.checked !== (s.action === 'check')) await tap(n); }
        else if (s.action === 'press') await key({ back: 4, home: 3, enter: 66, tab: 61, escape: 111 }[s.target.toLowerCase()] || s.target);
        else if (s.action === 'wait') await wait(Math.min(Number(s.target), 30) * 1000);
        else if (s.action === 'text') await search((ui) => shows(ui, s.target), `The text "${s.target}" did not appear`);
        else if (s.action === 'noText') await until((ui) => !shows(ui, s.target), `The text "${s.target}" is still there`);
        else throw new Error('This step works only for websites');
        await settle(500);
        const broke = await crashes(who ? 'personas' : 'journeys');
        if (who && broke) r.crashed = true;
        if (broke?.some((c) => c.process)) throw new Error(broke.some((c) => c.kind !== 'freeze') ? 'The app crashed' : 'The app froze');
        r.steps.push({ step: s.line, ms: Date.now() - began, ok: true });
      } catch (e) {
        if (e.lost) throw e;
        r.steps.push({ step: s.line, ms: Date.now() - began, ok: false });
        Object.assign(r, { passed: false, failedAt: s.line, error: s.secret ? firstLine(e).split(s.value).join('••••') : firstLine(e) });
        break;
      }
    }
    if (r.passed) { await look(); if ((await crashes(who ? 'personas' : 'journeys'))?.some((c) => c.process)) Object.assign(r, { passed: false, failedAt: steps.at(-1).line, error: 'The app crashed after the last step' }); }
    const still = await shot(file);
    if (still) r.screenshot = still;
    if (!r.passed) r.proof = { did: stepsTo(r.steps.length), see: r.error, file: still };
    r.ms = Date.now() - begin;
    if (!camera) return r;
    await sh('pkill -2 screenrecord');
    await settle(1500);
    camera.kill();
    const video = path.join(outDir, 'screenshots', `${file}.mp4`);
    await raw(['pull', film, video], { timeout: 90000 }).catch(() => {});
    await sh(`rm -f ${film}`);
    if (fs.existsSync(video) && fs.statSync(video).size > 1000) r.video = `screenshots/${file}.mp4`; else fs.rmSync(video, { force: true });
    return r;
    }
  }
}

/** One APK as it is, or the fitting parts of a split package in a temporary folder. */
async function installFiles(file, app, phone) {
  if (app.format === 'APK') return [file];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-tester-')), out = [];
  const parts = readZip(fs.readFileSync(file), 'Android app').filter((f) => /\.apk$/i.test(f.name));
  const whole = parts.find((p) => /universal\.apk$/i.test(p.name));
  for (const p of whole ? [whole] : parts) {
    const abi = p.name.match(/(arm64_v8a|armeabi_v7a|x86_64|x86)/)?.[1].replace(/^(arm64|armeabi)_/, '$1-');
    if (abi && !phone.abis.includes(abi)) continue;
    const to = path.join(dir, `${out.length}-${path.basename(p.name)}`);
    fs.writeFileSync(to, p.data());
    out.push(to);
  }
  return out;
}

/** Is there anything to see at this place? Android also lists controls that are hidden behind a panel. size: that of the screen, held upright. */
function visible(png, box, size) {
  if (!png) return true;
  const { width, height, data } = image(png), scale = width / (width < height === size[0] < size[1] ? size[0] : size[1]);
  const [a, b, c, d] = box.map((v, i) => Math.max(0, Math.min(i % 2 ? height : width, Math.round(v * scale)))), first = (Math.floor((b + d) / 2) * width + Math.floor((a + c) / 2)) * 4;
  const other = (x, y) => { const i = (y * width + x) * 4; return Math.max(Math.abs(data[i] - data[first]), Math.abs(data[i + 1] - data[first + 1]), Math.abs(data[i + 2] - data[first + 2])) > 12; };
  for (let y = b; y < d; y++) for (let x = a; x < c; x++) if (other(x, y)) return true;
  // One single colour: a filled button differs from what is around it, an empty place does not.
  let all = 0, edge = 0;
  const around = (x, y) => { if (x >= 0 && y >= 0 && x < width && y < height) { all++; if (other(x, y)) edge++; } };
  for (let x = a; x < c; x++) { around(x, b - 3); around(x, d + 2); }
  for (let y = b; y < d; y++) { around(a - 3, y); around(c + 2, y); }
  return edge > all / 2;
}
/** Two pictures of the screen differ if more than a blinking cursor changed. The top is left out, because the clock is there. */
function different(a, b) {
  if (!a || !b) return false;
  const [x, y] = [a, b].map(image), dots = (p) => new Uint32Array(new Uint8Array(p.data).buffer), [p, q] = [dots(x), dots(y)];
  if (x.width !== y.width || x.height !== y.height) return true;
  let n = 0;
  for (let i = Math.round(x.height * 0.06) * x.width; i < p.length; i++) if (p[i] !== q[i]) n++;
  return n > p.length * 0.0005;
}
/** How often a button must still be tapped until the number that it lowers is below zero. 0: it lowers no number, or a large one. */
function belowZero(before, after, button) {
  const same = (n) => after.find((x) => x.type === n.type && x.id === n.id && x.box[0] === n.box[0] && x.box[1] === n.box[1]), numbers = (n) => `${n?.text} ${n?.desc}`.match(/-?\d+/g) || [], words = (n) => `${n?.text} ${n?.desc}`.replace(/-?\d+/g, '#');
  if (!same(button)) return 0;
  const steps = before.filter((n) => !n.field && numbers(n).length === 1 && words(same(n)) === words(n)).map((n) => [Number(numbers(n)[0]), Number(numbers(same(n))[0])]).filter(([a, b]) => a > b && b >= 0 && b <= 20);
  return steps.length === 1 ? Math.floor(steps[0][1] / (steps[0][0] - steps[0][1])) + 1 : 0;
}
/** What makes a screen this screen and not another one. Apps made with Flutter, Compose or web pages do not name their parts, so there the first words count. */
function signature(name, ui) {
  const parts = [...new Set(ui.map((n) => `${n.type}#${n.id}`))].sort(), named = new Set(ui.map((n) => n.id).filter((x) => x && !/^(content|decor_content_parent|action_bar\w*|\w*stub|\w+BarBackground)$/.test(x)));
  return [name, parts, ui.find((n) => n.type === 'WebView')?.text, named.size < 3 ? ui.map((n) => n.text || n.desc).filter((x) => x && !/\d/.test(x)).slice(0, 5) : ''].join('\n');
}
/** Texts that are missing or cut off with large letters. hit: the cut ones are added here. Android gives only the visible part of a text, so a cut text ends exactly where an area ends that did not grow with it. */
function tooLarge(before, now, hit = []) {
  const areas = (n) => { const l = []; for (let a = n.parent; a; a = a.parent) { const margin = Math.min(...a.inside.map((x) => x.box[1])) - a.box[1]; l.push({ height: a.box[3] - a.box[1], full: n.box[3] >= a.box[3] || a.box[3] - margin === n.box[3] }); } return l; };
  const cut = (n, was) => { const [l, old] = [areas(n), areas(was)]; return l.length === old.length && l.some((a, i) => a.full && !old[i].full && Math.abs(a.height - old[i].height) <= 1); };
  const said = (n) => n.text || (/Image/.test(n.type) ? '' : n.desc); // Flutter passes its texts on as descriptions
  return before.filter((n) => said(n).length > 2 && n.pkg === before[0].pkg).flatMap((n) => {
    const same = now.filter((x) => said(x) === said(n) && x.id === n.id);
    if (same.length && !same.every((x) => cut(x, n))) return [];
    hit.push(...same);
    return [`"${said(n).replace(/\s+/g, ' ').slice(0, 40)}" (${same.length ? 'cut off' : 'not visible'})`];
  });
}
/** Invisible areas that only make the buttons under them easier to hit. They are no buttons of their own. */
const tapAreas = (ui) => new Set(ui.filter((n) => n.tap).map(tapArea));
/** A row at the edge of a list, or behind a bar of the phone: its text may be out of sight. Then other rows of the same kind have a name. */
function halfHidden(n, ui) {
  let list = n.parent;
  while (list && !list.scrolls) list = list.parent;
  if (!list) return false;
  return (!/Button|Image/.test(n.type) && ui.some((x) => x !== n && x.type === n.type && x.id === n.id && x.box[0] === n.box[0] && x.box[2] === n.box[2] && spoken(x))) || (n.box[1] <= list.box[1] || n.box[3] >= list.box[3] || n.box[0] <= list.box[0] - 1 || n.box[2] >= list.box[2] + 1);
}
/** Texts and buttons that a bar covers when the screen opens. hit: they are added here. */
function underBars(ui, bars, hit = []) {
  const title = ui.find((n) => n.id === 'action_bar_container'), out = [];
  const within = (n, test) => { for (let x = n; x; x = x.parent) if (test(x)) return true; return false; };
  for (const n of ui) {
    const [a, b, c, d] = n.box;
    if (n.inside.length || !(n.text || n.desc || n.tap) || d - b < 4 || within(n, (x) => x === title)) continue;
    for (const { box, top, name } of [...bars, ...(title ? [{ box: title.box, top: true, name: 'title bar' }] : [])]) {
      const hidden = Math.min(d, box[3]) - Math.max(b, box[1]);
      if (hidden < (d - b) * (name ? 0.25 : 0.4) || Math.min(c, box[2]) <= Math.max(a, box[0]) || (!top && (!n.tap || within(n, (x) => x.scrolls)))) continue; // a list may run on below the lower bar
      out.push(`${called(n)} (under the ${name || (top ? 'status bar' : 'navigation bar')})`);
      hit.push(n);
      break;
    }
  }
  return out;
}
/** What TalkBack users and people with large fingers would notice on this screen. The proof names the controls (nodes). */
function checkScreen(ui, density, [width, height]) {
  const nameless = [], tiny = [], fields = [], out = [], areas = tapAreas(ui);
  for (const n of ui) {
    const [a, b, c, d] = (tapArea(n) || n).box, w = (c - a) / density, h = (d - b) / density;
    if (w < 2 || h < 2 || !n.enabled || /systemui/.test(n.pkg)) continue;
    if (n.field) { if (!n.text && !n.desc && !n.hint) fields.push(n); continue; }
    if (!n.tap || areas.has(n)) continue;
    if (!spoken(n) && !halfHidden(n, ui)) nameless.push(n);
    const cut = a <= 0 || c >= width || b <= 0 || d >= height || n.parent?.scrolls; // partly scrolled away: its real size is unknown
    if (!cut && (w < 47 || h < 47)) tiny.push([n, `${called(n).replace(/\)$/, n.where ? ', ' : ')')}${n.where ? '' : ' ('}${Math.round(w)} x ${Math.round(h)} dp)`]);
  }
  const names = (l) => some(l.map((n) => n.id || called(n))), touch = [`${TALKBACK}, and touch the marked place`];
  if (nameless.length) out.push(issue('accessibility', 'major', 'Buttons without a name', names(nameless), 'Blind people hear only "button". Add android:contentDescription.', { nodes: nameless, did: touch, see: 'It says only "button"' }));
  if (fields.length) out.push(issue('accessibility', 'major', 'Input fields without a label', names(fields), 'Add android:hint, or a label with android:labelFor.', { nodes: fields, did: touch, see: 'It does not say what belongs into the field' }));
  if (tiny.length) out.push(issue('accessibility', 'minor', 'Buttons are too small to tap safely', some(tiny.map(([, text]) => text)), 'Make them at least 48 x 48 dp.', { nodes: tiny.map(([n]) => n), did: ['Tap the marked place with your thumb'], see: 'It is smaller than a fingertip, so many people miss it or hit something else' }));
  return out;
}

module.exports = { runOnPhone, pickPhone, checkScreen, underBars, tooLarge, different, visible, signature, risky, belowZero };
