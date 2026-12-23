// Runs an Android app on a connected phone: install, start, every screen, journeys, interruptions, speed, memory, random use.
// Rules: an app that is already on the phone is never touched, risky controls are never tapped,
// and all settings that were changed are put back.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { issue, some, wait, firstLine } = require('../util');
const { METHODS } = require('../methods');
const { RISKY_LABEL } = require('../web/safety');
const { launcher } = require('./android');
const { readZip } = require('./open');
const { pickPhone, readCrashes, readScreen, spoken, called, quote } = require('./adb');

const SECRET = 'Qa7391geheim'; // typed into password fields, then looked for in the phone's log
const PERMISSION = /permissioncontroller|packageinstaller/;
const INSTALL = {
  // The first group is about this phone, the second about the app.
  OLDER_SDK: ['phone', 'The phone is too old for this app'], NO_MATCHING_ABIS: ['phone', 'The app is not built for the processor of this phone'], INSUFFICIENT_STORAGE: ['phone', 'The phone has no free space'], USER_RESTRICTED: ['phone', 'The phone blocks installing over USB. Allow it in its developer options'],
  NO_CERTIFICATES: ['app', 'The app is not signed correctly'], DEPRECATED_SDK_VERSION: ['app', 'The app is made for a version that is too old'], MISSING_SHARED_LIBRARY: ['app', 'The app needs a library that the phone does not have'], VERSION_DOWNGRADE: ['phone', 'A newer version is installed'],
};

// Websites are guarded: nothing that changes data gets through. An app is not, so more labels are left alone.
const risky = (label) => RISKY_LABEL.test(label) || /\b(sign ?up|register|create (an |my )?account|subscribe|post|share|invite|call|upload|install|update|reset)\b/i.test(label);
/** What nobody expects in a field. The longest comes last, because clearing it would take too long. */
const ODD = [['leaving the fields empty', ''], ['typing signs into the fields', '\'"<b>&;%$\\{}'], ['typing a far too large number into the fields', '-99999999999999999999.5'], ['typing a very long text into the fields', 'A very long text. '.repeat(25)]];

async function runOnPhone(app, phone, t) {
  const { on, chosen, page, pages, extra, outDir, log } = t, mine = METHODS.android.filter((m) => m.phone).map((m) => m.id);
  // "Stop" ends the running command, and then the phone gets its settings back.
  let ending = false;
  const go = (how) => async (what, o) => { if (t.signal?.aborted && !ending) throw new Error('Stopped'); return phone[how](what, { ...o, signal: ending ? undefined : t.signal }); }, sh = go('shell'), raw = go('raw');
  const did = (id, note) => { chosen.get(id).note = note; }, none = (id, note) => chosen.set(id, { on: false, note }), noneOf = (note, ids = mine) => ids.filter(on).forEach((id) => none(id, note));
  const add = (method, severity, title, detail, fix, where = page) => where.issues.push({ ...issue(method, severity, title, detail, fix), device: phone.name, ...(where === page && { site: true }) });
  const seen = new Set(), known = new Map();
  const quick = Number(process.env.QA_PHONE_PACE) || 1; // only the tests of this program make the waits shorter
  let doing = 'starting', pace = quick, shots = 0, typedSecret = false;
  const settle = (ms = 700) => wait(ms * pace), key = (k) => sh(`input keyevent ${k}`);
  /** Escape closes the keyboard. Without an open keyboard, many Android versions take it as "back" and leave the screen. */
  const hideKeyboard = () => sh("dumpsys input_method | grep -q 'mInputShown=true' && input keyevent 111");

  if (app.bundle) return noneOf('An App Bundle cannot be installed directly. Test an APK that was made from it');
  if (/^package:/m.test(await sh(`pm path ${quote(app.pkg)}`))) {
    if (!t.replace) return noneOf('This app is already on the phone. Testing would delete its data, so nothing was done. Use a test phone, or remove the app first');
    await raw(['uninstall', app.pkg], { timeout: 120000 });
  }

  /** New crashes since the last look. Each is reported once, with what was being done. */
  const crashes = async (method, where) => {
    const found = readCrashes(await raw(['logcat', '-d', '-v', 'threadtime', '-b', 'crash', '-b', 'system', 'AndroidRuntime:E', 'DEBUG:V', 'ActivityManager:E', '*:S']), app.pkg).filter((c) => !seen.has(c.key));
    for (const c of found) { seen.add(c.key); if (method) add(method, 'critical', c.title, `While ${doing}. ${c.text}`, 'Give this line to the developers. The full log is on the phone (adb logcat).', where); }
    return found.length > 0;
  };
  const look = async () => {
    for (let i = 0; i < 4; i++) {
      const s = readScreen(await sh('uiautomator dump /data/local/tmp/qa.xml >/dev/null 2>&1; cat /data/local/tmp/qa.xml; rm -f /data/local/tmp/qa.xml', { timeout: 120000 }));
      // Slow phones say that some other program does not respond. This window covers the app, so it is told to wait.
      const window = s?.find((n) => n.id === 'aerr_wait') || s?.find((n) => n.id === 'aerr_close'), about = window && (await sh('dumpsys window | grep -m 1 mCurrentFocus')).match(/Application (?:Not Responding|Error): ([\w.]+)/)?.[1];
      if (about && about !== app.pkg) await tap(window); else if (s) return s;
      await settle(800);
    }
    return null; // games and videos never stand still
  };
  const main = app.components.find(launcher), startName = `${app.pkg}/${main?.name}`;
  const start = async () => {
    // Android gives up waiting after ten seconds, although the app may still be on its way. If the app crashes at the start, Android may never answer.
    const out = await sh(`am start -W -n ${quote(startName)}`, { timeout: 25000 * Math.max(pace, 1) }).catch((e) => { if (!e.late) throw e; return 'Status: timeout'; }), late = /Status: timeout/.test(out);
    let ok = /Status: ok/.test(out);
    for (let i = 0; late && !ok && i < 10 && (await sh(`pidof ${quote(app.pkg)}`)).trim(); i++) { ok = await inFront(); if (!ok) await settle(1500); }
    const ms = Number(out.match(late ? /WaitTime: (\d+)/ : /TotalTime: (\d+)/)?.[1]);
    return { ok, ms: Number.isFinite(ms) ? ms : null, out };
  };
  const front = async () => (await sh("dumpsys activity activities | grep -m 1 -E 'ResumedActivity'")).match(/ u\d+ ([\w.]+)\/([\w.$]+)/) || [];
  const activity = async () => (await front())[2]?.split('.').pop() || 'Screen', inFront = async () => (await front())[1] === app.pkg;
  const tap = ({ box: [a, b, c, d] }) => sh(`input tap ${Math.round((a + c) / 2)} ${Math.round((b + d) / 2)}`);
  /** Android types "%s" as a space. So the two signs themselves have to be sent one after the other. */
  const type = async (text) => { if (/[^\x20-\x7e]/.test(text)) throw new Error('Only plain letters, digits and signs can be typed on the phone'); for (const part of text.split(/(?<=%)(?=s)/)) await sh(`input text ${quote(part.replace(/ /g, '%s'))}`); };
  const clear = (n) => sh(`input keyevent 123${' 67'.repeat(Math.min(80, Math.max(20, n.text.length + 1)))}`); // to the end, then delete
  const shot = async (name) => { const file = `screenshots/${name}.png`, png = await raw(['exec-out', 'screencap', '-p'], { binary: true, timeout: 40000 * Math.max(pace, 1) }); if (png.length < 1000) return null; fs.writeFileSync(path.join(outDir, file), png); return file; };
  /** The visible bars of the phone. Android 10 and older do not name them. */
  const bars = async () => [...(await sh('dumpsys window | grep -E "(STATUS_BAR|NAVIGATION_BAR|statusBars|navigationBars) frame=.* visible=true"')).matchAll(/(STATUS|status|NAV|nav)\w* frame=\[(\d+),(\d+)\]\[(\d+),(\d+)\]/g)].map(([, what, ...box]) => ({ top: /status/i.test(what), box: box.map(Number) })).filter((x, i, all) => x.box[3] > x.box[1] && all.findIndex((y) => `${y.box}` === `${x.box}`) === i);
  const print = (ui) => ui.map((n) => `${n.type}|${n.id}|${n.text}|${n.desc}|${n.checked}|${n.selected}|${n.box}`).join('\n');

  // ---- settings: remembered now, put back at the end ----
  const kept = {};
  for (const [space, name] of [['system', 'accelerometer_rotation'], ['system', 'user_rotation'], ['system', 'font_scale'], ['global', 'window_animation_scale'], ['global', 'transition_animation_scale'], ['global', 'animator_duration_scale'], ['global', 'stay_on_while_plugged_in']]) kept[`${space} ${name}`] = (await sh(`settings get ${space} ${name}`)).trim();
  const night = (await sh('cmd uimode night')).match(/Night mode: (\w+)/)?.[1];
  const connect = (yes) => sh(phone.sdk >= 30 ? `cmd connectivity airplane-mode ${yes ? 'disable' : 'enable'}` : `svc wifi ${yes ? 'enable' : 'disable'}; svc data ${yes ? 'enable' : 'disable'}`);
  const saver = async (yes) => { await sh(yes ? 'dumpsys battery unplug; cmd power set-mode 1' : 'cmd power set-mode 0; dumpsys battery reset'); saving = yes; }; // there is no battery saver while a phone is charging
  let offline = false, weak = false, saving = false, installed = false, oddScreens = 0;
  const slow = async (yes) => { const out = await raw(['emu', 'network', 'speed', yes ? 'edge' : 'full']); await raw(['emu', 'network', 'delay', yes ? 'edge' : 'none']); weak = yes; return /\bOK\b/.test(out); };
  const putBack = async () => {
    ending = true;
    for (const [k, v] of Object.entries(kept)) await sh(v === 'null' || v === '' ? `settings delete ${k}` : `settings put ${k} ${quote(v)}`).catch(() => {});
    if (night) await sh(`cmd uimode night ${night}`).catch(() => {});
    if (offline) await connect(true).catch(() => {});
    if (weak) await slow(false).catch(() => {});
    if (saving) await saver(false).catch(() => {});
    await sh('cmd statusbar send-disable-flag none').catch(() => {});
    if (installed) await raw(['uninstall', app.pkg], { timeout: 120000 }).catch(() => {});
  };

  /** Shows a screen for the first time: takes a picture, checks it, and lists what can be tapped. */
  const remember = async (ui, name, sign) => {
    const title = ui.find((n) => /title|toolbar/i.test(n.id) && spoken(n)), many = [...known.values()].filter((s) => s.name === name).length;
    const s = { name, page: { url: many ? `${name} (${many + 1})` : name, title: title ? spoken(title) : '', status: 'Screen', issues: [], screenshots: {}, metrics: {}, actions: [] }, done: new Set(), todo: [], rows: {}, leads: {}, scrolls: 0 };
    known.set(sign, s);
    pages.push(s.page);
    const file = await shot(`screen-${++shots}`);
    if (file) s.page.screenshots.phone = file;
    list(s, ui);
    if (on('accessibility')) for (const i of checkScreen(ui, density, size)) s.page.issues.push({ ...i, device: phone.name });
    const covered = on('clicking') ? underBars(ui, await bars()) : [];
    if (covered.length) add('clicking', 'major', 'Content lies under a bar', some(covered), 'Android 15 and later draw apps from edge to edge. Keep a distance with window insets, or with android:fitsSystemWindows.', s.page);
    return s;
  };
  const id = (n) => `${n.type}#${n.id}|${called(n)}`;
  const list = (s, ui) => {
    for (const n of ui) {
      if (!n.tap || !n.enabled || n.pkg !== app.pkg || n.field || n.box[2] - n.box[0] < 4 || s.done.has(id(n)) || s.todo.some((x) => x.id === id(n)) || (!spoken(n) && halfHidden(n))) continue;
      if (risky(called(n))) { s.done.add(id(n)); s.page.actions.push({ label: called(n), result: 'skipped, could change something' }); continue; }
      // Rows of a list share their id. Many modern apps have no ids at all: there, rows are equally wide neighbours in a list.
      const kind = n.id ? `${n.type}#${n.id}` : n.parent?.scrolls && n.parent.inside.filter((x) => x.type === n.type && x.box[0] === n.box[0] && x.box[2] === n.box[2]).length >= 3 ? `${n.type} in a list` : id(n);
      s.rows[kind] = (s.rows[kind] || 0) + 1;
      if (s.rows[kind] <= 12) s.todo.push({ id: id(n), kind, label: called(n) });
    }
  };
  const fillFields = async (ui) => {
    for (const n of ui.filter((x) => x.field && x.enabled && (!x.text || x.text === x.hint || x.password || x.maybeHint)).slice(0, 6)) {
      const what = `${n.text} ${n.hint} ${n.desc} ${n.id}`.toLowerCase(), text = n.password ? SECRET : /mail/.test(what) ? 'test@example.com' : /phone|mobile/.test(what) ? '5551234567' : /number|amount|age|zip|quantity|pin/.test(what) ? '12' : 'Test';
      await tap(n);
      await settle(300);
      if (n.password) typedSecret = true;
      await type(text);
      // The old text is still there: it was no hint but real content. So the new letters are taken away again.
      if (n.maybeHint && !n.password && (await look())?.some((x) => x.field && x.id === n.id && x.text.length > text.length && x.text.includes(text))) await sh(`input keyevent${' 67'.repeat(text.length)}`);
      await hideKeyboard();
    }
  };

  let density = 2, size = [1080, 2000];
  try {
    // ---- install and start ----
    log('Installing on the phone', 0.02);
    if (/INJECT_EVENTS/.test(await key('KEYCODE_WAKEUP'))) return noneOf('The phone does not let this program tap and type. Switch on "USB debugging (Security settings)" too. It is next to "USB debugging" in the developer options, for example on phones from Xiaomi');
    await sh('wm dismiss-keyguard; svc power stayon usb; settings put global window_animation_scale 0; settings put global transition_animation_scale 0; settings put global animator_duration_scale 0');
    density = Number((await sh('wm density')).match(/(\d+)\s*$/)?.[1] || 320) / 160;
    size = (await sh('wm size')).match(/(\d+)x(\d+)\s*$/)?.slice(1).map(Number) || size;
    const files = await installFiles(t.file, app, phone), out = await raw([files.length > 1 ? 'install-multiple' : 'install', '-t', ...files], { timeout: 300000 });
    if (!/^Success/m.test(out)) {
      const code = out.match(/INSTALL_(?:PARSE_)?FAILED_(\w+)/)?.[1] || '', [who, text] = INSTALL[code] || ['app', out.match(/Failure \[(.*)\]/)?.[1] || firstLine(out.trim())];
      if (who === 'app' && on('start')) add('start', 'critical', 'App cannot be installed', `${text} (${code || 'no code'})`, 'Fix this first. Nobody can install the app like this.');
      noneOf(`Not installed. ${text}`, who === 'app' ? mine.filter((x) => x !== 'start') : mine);
      if (who === 'app') did('start', 'The phone refused the app');
      return;
    }
    installed = true;
    if (!main) return noneOf('The app has no start screen');
    await raw(['logcat', '-c']);
    log('Starting the app', 0.05);
    const first = await start();
    await settle(2500);
    const running = (await sh(`pidof ${quote(app.pkg)}`)).trim(), crashed = await crashes('start');
    if (crashed || !first.ok || !running) {
      if (!crashed) add('start', 'critical', first.ok ? 'App closes by itself after the start' : 'App does not start', first.out.split('\n').find((l) => /^Error/.test(l)) || 'It is not running any more after 3 seconds.', 'Start it with adb logcat running and look at the last lines.');
      did('start', `Tried on ${phone.name}`);
      return noneOf('Not possible, because the app does not stay open', mine.filter((x) => x !== 'start'));
    }
    if (!on('start')) { /* the other tests still need the app */ } else did('start', `Started on ${phone.name}`);
    const t0 = Date.now(), here = await look();
    pace = quick * Math.min(20, Math.max(1, (Date.now() - t0) / 2500)); // slow emulators get more time everywhere
    if (here && /systemui|keyguard/.test(here[0].pkg)) return noneOf('The phone is locked. Unlock it and keep it awake', mine.filter((x) => x !== 'start'));

    // ---- speed: before anything else runs ----
    if (on('speed')) {
      log('Measuring the start time', 0.1);
      const cold = [], warm = [];
      for (let i = 0; i < 3; i++) { await sh(`am force-stop ${quote(app.pkg)}`); await settle(800); const r = await start(); if (r.ms) cold.push(r.ms); await settle(1200); }
      for (let i = 0; i < 3; i++) { await key('KEYCODE_HOME'); await settle(800); const r = await start(); if (r.ms) warm.push(r.ms); await settle(600); }
      const middle = (l) => l.sort((a, b) => a - b)[Math.floor(l.length / 2)], [c, w] = [middle(cold), middle(warm)];
      extra.startTime = { cold: c, warm: w };
      const long = (ms) => (ms >= 10000 ? 'more than 10' : (ms / 1000).toFixed(1)); // Android stops counting there
      // The limits are those of Android vitals in the Play Console: 5 seconds cold, 1.5 seconds hot.
      if (c > 5000) add('speed', phone.emulator ? 'info' : 'major', 'App starts too slowly', `${long(c)} seconds after a full stop${phone.emulator ? ', on an emulator' : ''}`, 'Do less work before the first screen. Google counts more than 5 seconds as bad behaviour.');
      if (w > 1500) add('speed', phone.emulator ? 'info' : 'minor', 'Coming back to the app is slow', `${long(w)} seconds${phone.emulator ? ', on an emulator' : ''}`, 'Keep what is on the screen, and load new data afterwards.');
      did('speed', c ? `First screen after ${long(c)} s, coming back ${w ? `after ${long(w)} s` : 'not measured'}` : 'The phone gave no times');
      await crashes('speed');
    }

    // ---- every screen ----
    if (on('clicking') || on('accessibility') || on('forms')) {
      await sh(`dumpsys gfxinfo ${quote(app.pkg)} reset`);
      await explore();
      const taps = [...known.values()].reduce((n, s) => n + s.page.actions.filter((a) => !/skipped/.test(a.result)).length, 0);
      if (on('clicking')) { if (known.size) did('clicking', `${known.size} screens, ${taps} controls tapped on ${phone.name}`); else none('clicking', 'The screens could not be read. This is normal for games'); }
      if (on('forms')) { if (oddScreens) did('forms', `Empty fields, signs, too large numbers and very long text on ${oddScreens} ${oddScreens === 1 ? 'screen' : 'screens'}`); else none('forms', 'No screen with a field was found'); }
      if (on('speed')) {
        const g = await sh(`dumpsys gfxinfo ${quote(app.pkg)}`), total = Number(g.match(/Total frames rendered: (\d+)/)?.[1] || 0), slow = Number((g.match(/Janky frames \(legacy\): \d+ \(([\d.]+)%\)/) || g.match(/Janky frames: \d+ \(([\d.]+)%\)/))?.[1] || 0);
        extra.frames = { total, slow };
        if (total >= 200 && slow > 25) add('speed', phone.emulator ? 'info' : slow > 50 ? 'major' : 'minor', 'Movement is not smooth', `${slow.toFixed(0)}% of ${total} pictures came too late${phone.emulator ? ', on an emulator' : ''}`, 'Move slow work away from the main thread, and simplify the layouts.');
      }
    }
    if (typedSecret && on('security') && (await raw(['logcat', '-d', '-v', 'brief'])).split('\n').some((l) => l.includes(SECRET) && !/InputDispatcher|adbd|input/i.test(l.split(':')[0]))) add('security', 'critical', 'Password is written to the phone log', 'A password typed into the app appeared in the system log.', 'Never write what the user types to the log.');

    // ---- journeys ----
    if (on('journeys')) {
      if (!t.flows?.length) none('journeys', 'No steps were written');
      else {
        extra.flows = [];
        for (const [i, f] of t.flows.entries()) { log(`Journey: ${f.name}`, 0.55 + 0.05 * (i / t.flows.length)); extra.flows.push(await journey(f, i)); }
        for (const f of extra.flows.filter((x) => !x.passed)) add('journeys', 'critical', `User journey fails: ${f.name}`, `At "${f.failedAt}": ${f.error}`, 'Watch the video in the report, then repeat the step by hand.');
        did('journeys', `${extra.flows.filter((f) => f.passed).length} of ${extra.flows.length} passed on ${phone.name}`);
      }
    }
    if (on('interruptions')) { log('Turning the phone, leaving and coming back', 0.64); await interruptions(); }
    if (on('textsize')) { log('Largest text and dark theme', 0.72); await textSize(); }
    if (on('offline')) { log('Switching off the connection', 0.79); await noConnection(); }
    if (on('memory')) { log('Measuring memory', 0.85); await memory(); }
    if (on('monkey')) { log('Random use', 0.92); await monkey(); }
  } catch (e) {
    add(mine.find((x) => on(x) && !chosen.get(x).note) || 'package', 'info', 'The test on the phone stopped early', firstLine(e), 'Check the cable and start the test again.');
    noneOf('Not finished, because the test on the phone stopped early', mine.filter((x) => on(x) && !chosen.get(x).note));
  } finally { await putBack(); }

  async function fresh(clear) {
    await sh(clear ? `pm clear ${quote(app.pkg)}` : `am force-stop ${quote(app.pkg)}`);
    await settle(500);
    await start();
    await settle(1800);
  }

  /** Walks through the app like a curious user: taps what is new, goes back when everything was tried. */
  async function explore() {
    const most = { taps: 90, screens: t.screens || 20 }, until = Date.now() + 300000 * Math.min(Math.max(pace, 1), 4), asked = new Set(), blame = ['clicking', 'forms', 'accessibility'].find(on);
    let taps = 0, stuck = 0, blind = 0, from = null;
    while (taps < most.taps && stuck < 6 && blind < 3 && Date.now() < until) {
      log(`Trying every screen: ${known.size} found, ${taps} taps`, 0.15 + 0.4 * (taps / most.taps));
      let ui = await look();
      if (!ui) { blind++; await key(4); await settle(); continue; }
      if (PERMISSION.test(ui[0].pkg)) {
        // Refuse the first time, allow the second time: both must work.
        const text = ui.map((n) => n.text).filter(Boolean).join(' '), no = ui.find((n) => /^permission_deny/.test(n.id)), yes = ui.find((n) => /^permission_allow/.test(n.id)), refuse = !asked.has(text) && no;
        asked.add(text);
        doing = refuse ? 'refusing a permission' : 'allowing a permission';
        if (refuse || yes) await tap(refuse || yes); else await key(4);
        await settle();
        if (await crashes(refuse && on('interruptions') ? 'interruptions' : blame)) await fresh();
        continue;
      }
      if (ui[0].pkg !== app.pkg) {
        const close = ui.find((n) => n.id === 'aerr_close');
        if (close) await tap(close); else await key(4);
        await settle();
        ui = await look();
        if (!ui || ui[0].pkg !== app.pkg) { await start(); await settle(1500); }
        stuck++;
        continue;
      }
      const name = await activity(), sign = `${name}\n${[...new Set(ui.filter((n) => n.pkg === app.pkg).map((n) => `${n.type}#${n.id}`))].sort().join()}\n${ui.some((n) => n.id) ? '' : ui.map((n) => n.text).filter(Boolean).slice(0, 4)}`;
      let s = known.get(sign);
      if (from) { (from.s.leads[from.kind] ||= []).push(sign); from = null; }
      if (!s) {
        if (known.size >= most.screens) { stuck++; await key(4); await settle(); continue; }
        s = await remember(ui, name, sign);
        stuck = 0;
        doing = `filling in the fields on ${s.page.url}`;
        if (ui.some((n) => n.field)) { await fillFields(ui); if (await crashes(blame, s.page)) { await fresh(); continue; } ui = (await look()) || ui; }
      }
      // Three rows of a list that lead to the same screen are enough. Rows that lead to different screens are all tried.
      const alike = (l) => l?.length >= 3 && new Set(l).size === 1 && l[0] !== sign;
      s.todo = s.todo.filter((x) => !alike(s.leads[x.kind]));
      const next = s.todo.shift(), target = next && ui.find((n) => id(n) === next.id);
      if (next && !target) { s.done.add(next.id); continue; }
      if (!next) {
        if (s.scrolls < 2 && ui.some((n) => n.scrolls)) { // look further down before leaving
          s.scrolls++;
          await sh(`input swipe ${size[0] / 2 | 0} ${size[1] * 0.75 | 0} ${size[0] / 2 | 0} ${size[1] * 0.3 | 0} 300`);
          await settle();
          const more = await look();
          if (more && more[0].pkg === app.pkg) list(s, more);
          continue;
        }
        if (on('forms') && !s.odd && oddScreens < 6 && ui.some((n) => n.field && n.enabled)) { s.odd = true; oddScreens++; await oddInput(s); continue; }
        stuck++;
        doing = `going back from ${s.page.url}`;
        await key(4);
        await settle();
        if (await crashes(blame, s.page)) await fresh();
        continue;
      }
      s.done.add(next.id);
      taps++;
      stuck = 0;
      from = { s, kind: next.kind };
      doing = `tapping "${next.label}" on ${s.page.url}`;
      const before = print(ui);
      await tap(target);
      await settle();
      if (await crashes(blame, s.page)) { s.page.actions.push({ label: next.label, result: 'crash' }); await fresh(); continue; }
      let after = await look();
      if (after && print(after) === before && !target.checkable && !target.selected && !target.inside.some((n) => n.selected)) { // maybe only slow: wait, then tap once more
        await settle(1500);
        after = await look();
        if (after && print(after) === before) { await tap(target); await settle(1500); after = await look(); }
      }
      const same = after && print(after) === before && !target.checkable && !target.selected;
      s.page.actions.push({ label: next.label, result: same ? 'no reaction' : after && after[0].pkg !== app.pkg && !PERMISSION.test(after[0].pkg) ? 'opened another app' : 'works' });
      if (on('clicking') && same && /Button|Image/.test(target.type)) add('clicking', 'minor', 'Button does nothing', `"${next.label}" was tapped twice`, 'Connect it to an action, or show it as switched off.', s.page);
    }
  }

  /** Every round fills all fields of the screen and taps its button. The app may refuse, but it must not crash. */
  async function oddInput(s) {
    for (const [what, text] of ODD) {
      const ui = await look(), fields = (ui || []).filter((n) => n.field && n.enabled && n.pkg === app.pkg).slice(0, 5);
      if (!fields.length) return; // the app has moved on
      doing = `${what} on ${s.page.url}`;
      for (const n of fields) { await tap(n); await settle(300); await clear(n); if (text) await type(text); await hideKeyboard(); await settle(200); }
      if (await crashes('forms', s.page)) return void await fresh();
      const below = ui.filter((n) => n.tap && n.enabled && !n.field && !n.checkable && n.box[1] >= fields.at(-1).box[3] - 2 && !risky(called(n))), button = below.find((n) => /Button$/.test(n.type)) || below[0];
      if (!button) continue;
      doing += ` and tapping "${called(button)}"`;
      await tap(button);
      await settle(1200);
      if (await crashes('forms', s.page)) return void await fresh();
      if (!(await look())?.some((n) => n.field && n.id === fields[0].id)) { await key(4); await settle(); }
    }
  }

  async function interruptions() {
    const tried = [];
    doing = 'turning the phone sideways';
    await fresh();
    let ui = await look(), field = ui?.find((n) => n.field && n.enabled && !n.password && n.pkg === app.pkg);
    if (field) { await tap(field); await settle(400); await type('Turned42'); await hideKeyboard(); await settle(400); }
    await sh('settings put system accelerometer_rotation 0; settings put system user_rotation 1');
    await settle(2000);
    if (!(await crashes('interruptions'))) {
      const file = await shot('sideways');
      if (file) page.screenshots.sideways = file;
      ui = await look();
      if (field && ui && ui[0].pkg === app.pkg && !ui.some((n) => n.text.includes('Turned42'))) add('interruptions', 'major', 'Typed text is lost when the phone is turned', `Field "${called(field)}"`, 'Keep the text, for example with android:id on the field or a ViewModel.');
    }
    await sh('settings put system user_rotation 0');
    await settle(1200);
    await crashes('interruptions');
    tried.push('turned');
    doing = 'leaving the app and coming back';
    await key('KEYCODE_HOME'); await settle(1200); await start(); await settle(1500); await crashes('interruptions');
    doing = 'coming back after Android closed the app in the background';
    await key('KEYCODE_HOME'); await settle(1500); await sh(`am kill ${quote(app.pkg)}`); await settle(800); await start(); await settle(2000); await crashes('interruptions');
    tried.push('left and came back', 'closed by the system');
    doing = 'the phone runs out of memory';
    await sh(`am send-trim-memory ${quote(app.pkg)} RUNNING_CRITICAL`); await settle(1200); await crashes('interruptions');
    tried.push('low memory');
    doing = 'using the battery saver';
    await saver(true);
    await fresh(); await settle(1000); await crashes('interruptions');
    await saver(false);
    await key('KEYCODE_WAKEUP');
    tried.push('battery saver');
    did('interruptions', `Tried: ${tried.join(', ')}`);
  }

  async function textSize() {
    const words = (ui) => (ui || []).filter((n) => n.pkg === app.pkg && n.text.length > 2).map((n) => n.text);
    await fresh();
    const normal = words(await look());
    doing = 'using the largest text size';
    await sh('settings put system font_scale 2.0');
    await settle(1500);
    await fresh();
    if (!(await crashes('textsize'))) {
      const file = await shot('large-text'), ui = await look(), now = words(ui);
      if (file) page.screenshots['large text'] = file;
      const gone = normal.filter((w) => !now.includes(w));
      if (gone.length && ui && ui[0].pkg === app.pkg && !ui.some((n) => n.scrolls)) add('textsize', 'major', 'Texts disappear with the largest text size', `Not visible any more, and the screen does not scroll: ${some(gone.map((g) => `"${g.slice(0, 40)}"`))}`, 'Put the content into a scrolling view and avoid fixed heights.');
    }
    await sh(kept['system font_scale'] === 'null' ? 'settings delete system font_scale' : `settings put system font_scale ${quote(kept['system font_scale'])}`);
    doing = 'using the dark theme';
    await sh('cmd uimode night yes');
    await settle(1500);
    await fresh();
    if (!(await crashes('textsize'))) { const file = await shot('dark'); if (file) page.screenshots.dark = file; }
    if (night) await sh(`cmd uimode night ${night}`);
    did('textsize', 'Text at 200% and the dark theme were tried');
  }

  async function noConnection() {
    let tried = 'Started in flight mode';
    if (phone.wireless) return none('offline', 'The phone is connected over Wi-Fi, so its connection cannot be switched off. Use a cable');
    await fresh();
    const count = (ui) => (ui || []).filter((n) => n.pkg === app.pkg && n.text.length > 1).length, online = count(await look());
    if (/^emulator-/.test(phone.serial) && await slow(true)) { // a real phone does not let a program slow down its connection
      doing = 'starting on a weak connection';
      await fresh();
      await settle(4000);
      if (!(await crashes('offline'))) {
        const file = await shot('weak-connection'), ui = await look();
        if (file) page.screenshots['weak connection'] = file;
        if (ui && ui[0].pkg === app.pkg && !count(ui) && !ui.some((n) => /Progress/.test(n.type))) add('offline', 'minor', 'Empty screen on a weak connection', 'Nothing to read and no loading sign after 6 seconds with a slow mobile connection (EDGE)', 'Show the frame of the screen and a loading sign at once.');
      }
      await slow(false);
      tried = 'Started with a slow connection and in flight mode';
    }
    doing = 'starting without a connection';
    offline = true;
    await connect(false);
    await settle(2500);
    await fresh();
    await settle(2500);
    if (!(await crashes('offline'))) {
      const file = await shot('offline'), ui = await look(), words = (ui || []).map((n) => `${n.text} ${n.desc}`).join(' ');
      if (file) page.screenshots.offline = file;
      if (ui && ui[0].pkg === app.pkg && !count(ui)) add('offline', 'major', 'Empty screen without a connection', 'The app shows no text at all.', 'Say that there is no connection and offer "Try again".');
      else if (ui && count(ui) < online * 0.6 && !/offline|connect|internet|network|try again|retry/i.test(words)) add('offline', 'minor', 'App does not say that there is no connection', `${online} texts with a connection, ${count(ui)} without`, 'Tell the user, and offer "Try again".');
    }
    await connect(true);
    offline = false;
    await settle(2500);
    did('offline', tried);
  }

  async function memory() {
    // Android clears unused memory before it counts open screens, so a rising count is a real leak.
    const read = async () => { const m = await sh(`dumpsys meminfo ${quote(app.pkg)}`, { timeout: 60000 * Math.max(pace, 1) }); return { screens: Number(m.match(/Activities:\s+(\d+)/)?.[1]), mb: Math.round(Number(m.match(/TOTAL(?: PSS:)?\s+(\d+)/)?.[1]) / 1024) }; };
    doing = 'turning the phone ten times';
    await fresh();
    await sh('settings put system accelerometer_rotation 0');
    const before = await read();
    for (let i = 1; i <= 10; i++) { await sh(`settings put system user_rotation ${i % 2}`); await settle(900); }
    await settle(2500);
    const after = await read();
    await crashes('memory');
    if (!Number.isFinite(before.screens) || !Number.isFinite(after.screens)) return none('memory', 'The phone gave no memory numbers');
    extra.memory = { before, after };
    if (after.screens - before.screens >= 6) add('memory', 'major', 'Closed screens stay in memory', `${before.screens} before and ${after.screens} after turning the phone ten times (${before.mb} to ${after.mb} MB)`, 'Something still points to the old screen, such as a static variable, a timer or a listener. LeakCanary shows the exact place.');
    did('memory', `${before.mb} to ${after.mb} MB after ten turns, ${after.screens} ${after.screens === 1 ? 'screen' : 'screens'} in memory`);
  }

  async function monkey() {
    const seed = t.seed ?? 1 + Math.floor(Math.random() * 9999), events = 600;
    const go = async () => {
      await fresh();
      // Keeps random swipes away from the phone's own settings.
      await sh('cmd statusbar send-disable-flag statusbar-expansion');
      const out = await sh(`monkey -p ${quote(app.pkg)} -s ${seed} --throttle 60 --pct-syskeys 0 --pct-anyevent 0 -v ${events}`, { timeout: 240000 * Math.max(pace, 1) });
      return { done: Number(out.match(/Events injected: (\d+)/)?.[1] || 0), bad: /^\/\/ (CRASH|NOT RESPONDING): /m.test(out) };
    };
    doing = `random use (seed ${seed})`;
    const first = await go(), broke = await crashes('monkey');
    if (broke || first.bad) {
      const again = await go(), twice = (await crashes(null)) || again.bad; // a second time only shows whether it repeats
      const last = page.issues.filter((i) => i.method === 'monkey').at(-1);
      if (last) last.detail += twice ? ' It happened again with the same seed.' : ' It did not happen again with the same seed.';
      else add('monkey', 'critical', 'App crashes during random use', `Seed ${seed}`, 'Repeat it with the same seed while adb logcat runs.');
    }
    extra.seed = seed;
    did('monkey', `${first.done} random actions, seed ${seed}`);
  }

  /** Runs written steps with the same words as for websites, and films the screen. */
  async function journey(flow, i) {
    const r = { name: flow.name, passed: true, steps: [] }, film = '/data/local/tmp/qa-film.mp4';
    await fresh(true);
    const camera = spawn(phone.adb || 'adb', ['-s', phone.serial, 'shell', 'screenrecord', '--time-limit', '170', '--size', '720x1280', film], { stdio: 'ignore', windowsHide: true });
    camera.on('error', () => {});
    const norm = (x) => x.trim().toLowerCase(), control = (n) => { for (let x = n; x; x = x.parent) if (x.tap) return x; return null; };
    /** Exact words before parts of words, and things that can be tapped before headings with the same words. */
    const hit = (ui, words) => { const same = ui.filter((n) => [n.text, n.desc, n.hint, n.id].some((v) => norm(v) === norm(words))), part = ui.filter((n) => [n.text, n.desc, n.hint].some((v) => norm(v).includes(norm(words)))); return same.find(control) || part.find(control) || same[0] || part[0]; };
    const until = async (test, error) => { const end = Date.now() + 9000 * Math.max(pace, 0.15); for (;;) { const ui = await look(), x = ui && test(ui); if (x) return x; if (Date.now() > end) throw new Error(error); await settle(400); } };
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
    for (const s of flow.steps) {
      const began = Date.now();
      doing = `the journey "${flow.name}", step "${s.line}"`;
      try {
        if (s.action === 'open') { if (/^https?:|^\w+:\/\//.test(s.target)) await sh(`am start -W -a android.intent.action.VIEW -d ${quote(s.target)} ${quote(app.pkg)}`); else await start(); }
        else if (s.action === 'fill') { const n = await search((ui) => field(ui, s.target), missing(s.target)); await tap(n); await settle(300); if (n.text && n.text !== n.hint) await clear(n); await type(s.value); await hideKeyboard(); }
        else if (s.action === 'choose') { for (const words of [s.value, s.target]) { const n = await search((ui) => hit(ui, words), missing(words)); await tap(control(n) || n); await settle(); } }
        else if (s.action === 'click') { const n = await search((ui) => hit(ui, s.target), missing(s.target)); await tap(control(n) || n); }
        else if (s.action === 'check' || s.action === 'uncheck') { const n = await search((ui) => { const h = hit(ui, s.target); return h && (h.checkable ? h : ui.slice(ui.indexOf(h)).find((x) => x.checkable) || null); }, missing(s.target)); if (n.checked !== (s.action === 'check')) await tap(n); }
        else if (s.action === 'press') await key({ back: 4, home: 3, enter: 66, tab: 61, escape: 111 }[s.target.toLowerCase()] || s.target);
        else if (s.action === 'wait') await wait(Math.min(Number(s.target), 30) * 1000);
        else if (s.action === 'text') await search((ui) => shows(ui, s.target), `The text "${s.target}" did not appear`);
        else if (s.action === 'noText') await until((ui) => !shows(ui, s.target), `The text "${s.target}" is still there`);
        else throw new Error('This step works only for websites');
        await settle(500);
        if (await crashes('journeys')) throw new Error('The app crashed');
        r.steps.push({ step: s.line, ms: Date.now() - began, ok: true });
      } catch (e) {
        if (e.lost) throw e;
        r.steps.push({ step: s.line, ms: Date.now() - began, ok: false });
        Object.assign(r, { passed: false, failedAt: s.line, error: s.secret ? firstLine(e).split(s.value).join('••••') : firstLine(e) });
        break;
      }
    }
    const file = await shot(`journey-${i}`);
    if (file) r.screenshot = file;
    await sh('pkill -2 screenrecord');
    await settle(1500);
    camera.kill();
    const video = path.join(outDir, 'screenshots', `journey-${i}.mp4`);
    await raw(['pull', film, video], { timeout: 90000 }).catch(() => {});
    await sh(`rm -f ${film}`);
    if (fs.existsSync(video) && fs.statSync(video).size > 1000) r.video = `screenshots/journey-${i}.mp4`; else fs.rmSync(video, { force: true });
    return r;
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

/** A row at the edge of a list: its text may be out of sight. */
function halfHidden(n) {
  let list = n.parent;
  while (list && !list.scrolls) list = list.parent;
  return !!list && (n.box[1] <= list.box[1] || n.box[3] >= list.box[3] || n.box[0] <= list.box[0] - 1 || n.box[2] >= list.box[2] + 1);
}
/** Texts and buttons that a bar covers when the screen opens. */
function underBars(ui, bars) {
  const title = ui.find((n) => n.id === 'action_bar_container'), out = [];
  const within = (n, test) => { for (let x = n; x; x = x.parent) if (test(x)) return true; return false; };
  for (const n of ui) {
    const [a, b, c, d] = n.box;
    if (n.inside.length || !(n.text || n.desc || n.tap) || d - b < 4 || within(n, (x) => x === title)) continue;
    for (const { box, top, name } of [...bars, ...(title ? [{ box: title.box, top: true, name: 'title bar' }] : [])]) {
      const hidden = Math.min(d, box[3]) - Math.max(b, box[1]);
      if (hidden < (d - b) * (name ? 0.25 : 0.4) || Math.min(c, box[2]) <= Math.max(a, box[0]) || (!top && (!n.tap || within(n, (x) => x.scrolls)))) continue; // a list may run on below the lower bar
      out.push(`${called(n)} (under the ${name || (top ? 'status bar' : 'navigation bar')})`);
      break;
    }
  }
  return out;
}
/** What TalkBack users and people with large fingers would notice on this screen. */
function checkScreen(ui, density, [width, height]) {
  const nameless = [], tiny = [], fields = [], out = [];
  for (const n of ui) {
    const [a, b, c, d] = n.box, w = (c - a) / density, h = (d - b) / density;
    if (w < 2 || h < 2 || !n.enabled || /systemui/.test(n.pkg)) continue;
    const me = n.id || n.type;
    if (n.field) { if (!n.text && !n.desc && !n.hint) fields.push(me); continue; }
    if (!n.tap) continue;
    if (!spoken(n) && !halfHidden(n)) nameless.push(me);
    const cut = a <= 0 || c >= width || b <= 0 || d >= height || n.parent?.scrolls; // partly scrolled away: its real size is unknown
    if (!cut && (w < 47 || h < 47)) tiny.push(`${called(n)} (${Math.round(w)} x ${Math.round(h)} dp)`);
  }
  if (nameless.length) out.push(issue('accessibility', 'major', 'Buttons without a name', some(nameless), 'Blind people hear only "button". Add android:contentDescription.'));
  if (fields.length) out.push(issue('accessibility', 'major', 'Input fields without a label', some(fields), 'Add android:hint, or a label with android:labelFor.'));
  if (tiny.length) out.push(issue('accessibility', 'minor', 'Buttons are too small to tap safely', some(tiny), 'Make them at least 48 x 48 dp.'));
  return out;
}

module.exports = { runOnPhone, pickPhone, checkScreen, underBars };
