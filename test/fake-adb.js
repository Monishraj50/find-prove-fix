#!/usr/bin/env node
// A pretend Android phone for tests. It answers like adb does, in the formats of Android's own source code.
// FAKE_PHONE names its memory file. FAKE_APP is "buggy" or "clean". FAKE_MODE can block things.
// The mode "old" behaves like a slow phone with Android 8, as seen on the real system in Google's emulator.
const fs = require('fs');
const zlib = require('zlib');
if (/ screenrecord /.test(process.argv.join(' '))) process.exit(); // it runs beside the other commands, so it must not touch the memory file
const PKG = 'com.demo.shop', file = process.env.FAKE_PHONE, bad = process.env.FAKE_APP === 'buggy', mode = process.env.FAKE_MODE || '', old = mode === 'old';
const s = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { log: [], set: { 'system accelerometer_rotation': '1', 'system font_scale': '1.0' }, night: 'no', leaked: 1, t: 0, history: [] };
const out = (t) => process.stdout.write(t), line = (t) => out(`${t}\n`);
const args = process.argv.slice(2), user = args[0] === '-s' ? args.slice(2) : args;
s.history.push(user.join(' '));
/** The mode "flaky" breaks each thing only the first time. */
const first = (what) => mode === 'flaky' && !(s.once ||= {})[what] && (s.once[what] = true);

const stamp = () => { s.t += 1; return `12-23 10:${String(10 + Math.floor(s.t / 60)).padStart(2, '0')}:${String(s.t % 60).padStart(2, '0')}.000`; };
const crash = (error, message, place) => { const t = stamp(), p = `${t}  4321  4321 E AndroidRuntime: `; s.log.push(`${p}FATAL EXCEPTION: main`, `${p}Process: ${PKG}, PID: 4321`, `${p}java.lang.RuntimeException: Unable to do it`, `${p}\tat android.app.ActivityThread.main(ActivityThread.java:8000)`, `${p}Caused by: ${error}: ${message}`, `${p}\tat android.os.Looper.loop(Looper.java:1)`, `${p}\tat ${PKG}.${place}`); s.running = false; s.app = null; };
const open = (screen) => { s.scroll = 0; s.stack = [...(s.stack || []), screen]; };
const start = () => { if (!s.running) { s.running = true; s.fault = false; s.stack = ['Main']; s.fields = {}; if (s.saved) { Object.assign(s, s.saved); s.saved = null; s.app = PKG; return; } if (!bad && !old) { s.keyboard = true; s.focus = 'email'; } } s.app = PKG; }; // the keyboard opens by itself, as in many apps
const wide = () => s.set['system user_rotation'] === '1';

// ---- the app: [type, id, text, description, box in dp, more] ----
function screen() {
  const huge = Number(s.set['system font_scale']) > 1.5, f = s.fields || {}, top = (s.stack || ['Main']).at(-1), title = (t) => ['TextView', 'title', t, '', [16, 30, 300, 70]];
  if ((s.airplane || s.net === 'edge') && bad) return [];
  if (mode === 'game') return [['SurfaceView', '', '', '', [0, 0, 360, 720]]]; // draws everything itself
  if (s.loading > 0) return [['ProgressBar', '', '', '', [160, 340, 200, 380]]];
  if (s.ask) return [['TextView', 'permission_message', 'Allow Shop to take pictures?', '', [20, 200, 340, 260]], ['Button', 'permission_allow_foreground_only_button', 'While using the app', '', [20, 300, 340, 350], { tap: 1 }], ['Button', 'permission_deny_button', "Don't allow", '', [20, 360, 340, 410], { tap: 1 }]];
  if (top === 'Main' && mode === 'login' && !s.session) return [title('Hello'), ['EditText', 'email', f.email || 'Email', '', [16, 80, 344, 130], { tap: 1, hint: 'Email' }], ['EditText', 'password', '•'.repeat((f.password || '').length) || 'Password', '', [16, 140, 344, 190], { tap: 1, password: 1, hint: 'Password' }], ['Button', 'login', 'Log in', '', [16, 200, 344, 250], { tap: 1 }], ...(s.wrong && !bad ? [['TextView', 'fault', 'Wrong password', '', [16, 260, 344, 290]]] : [])];
  if (top === 'Main') return [title('Shop'), 
    ['EditText', 'email', f.email || 'Email', '', [16, 80, 344, 130], { tap: 1, hint: 'Email' }], ['EditText', 'password', f.password ? '•'.repeat(f.password.length) : bad ? '' : 'Password', '', [16, 140, 344, 190], { tap: 1, password: 1, ...(!bad && { hint: 'Password' }) }],
    ['Button', 'login', 'Log in', '', [16, 200, 344, 250], { tap: 1 }], ['Button', 'products', 'Products', '', [16, 260, 344, 310], { tap: 1 }], ['Button', 'buy', 'Buy now', '', [16, 320, 344, 370], { tap: 1 }],
    ['ImageButton', 'menu', '', bad ? '' : 'Menu', bad ? [310, 30, 334, 54] : [296, 20, 344, 70], { tap: 1 }], ['Button', 'photo', 'Take photo', '', [16, 380, 344, 430], { tap: 1 }],
    ...(bad ? [['Button', 'nothing', 'Offers', '', [16, 440, 344, 490], { tap: 1 }]] : []), ...(bad && huge ? [] : [['TextView', 'terms', 'Terms and conditions', '', [16, 560, 344, 590]]]), ['TextView', 'daily', 'Open daily', '', bad && huge ? [16, 690, 344, 720] : [16, 600, 344, 630]],
    // Two buttons whose answer is not on the list of controls: a short message, and a change that only the picture shows.
    ['Button', 'covered', 'Behind the panel', '', [16, 636, 344, 686], { tap: 1, unseen: 1 }], // Android lists it, but nobody can see or press it
    ['Button', 'coupon', 'Coupon', '', [16, 500, 170, 550], { tap: 1 }], ['ImageButton', 'like', '', 'Like', [180, 500, 344, 550], { tap: 1 }]];
  if (top === 'Home') return [title(`Welcome ${f.email}`), ['CheckBox', 'news', 'Newsletter', '', [16, 100, 344, 150], { tap: 1, check: 1, checked: s.news }]];
  if (top === 'Products') return [title('Products'), ['ListView', 'list', '', '', [0, 90, 360, 340], { scroll: 1 }], ...['Red shoes', 'Blue shoes', 'Hat', 'Scarf', 'Gloves', 'Belt', 'Coat', 'Socks', 'Shirt', 'Bag', 'Tie', 'Umbrella'].slice((s.scroll || 0) * 4).slice(0, 4).map((t, i) => ['LinearLayout', 'row', '', '', [0, 100 + i * 60, 360, 155 + i * 60], { tap: 1, inner: t }])];
  if (top === 'Product') return [title(s.product), ['TextView', 'price', '20 euros', '', [16, 100, 344, 130]], ...(bad ? [['Button', 'stock', 'Check stock', '', [16, 200, 344, 250], { tap: 1 }]] : []),
    ['TextView', 'pieces', `Pieces: ${s.pieces}`, '', [16, 140, 344, 170]], ['Button', 'more', 'More', '', [16, 260, 344, 310], { tap: 1 }], ['Button', 'fewer', 'Fewer', '', [16, 440, 344, 490], { tap: 1 }]];
  // A menu closes after every choice, and its rows do not say that they can be tapped.
  if (top === 'Menu') return [['ListView', 'items', '', '', [160, 90, 356, 290], { rows: ['About us', 'Opening hours', 'Delete account', 'Help'] }]];
  return [title(top), ['TextView', 'text', `Everything about ${top}`, '', [16, 100, 344, 130]]];
}
const rows = (n) => (n[5]?.rows || []).map((t, i) => ['LinearLayout', '', t, '', [n[4][0], n[4][1] + i * 50, n[4][2], n[4][1] + i * 50 + 48]]);
const xml = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function dump() {
  const node = ([type, id, text, desc, b, m = {}], pkg, inner = '') => `<node index="0" text=${text.includes('"') ? `'${xml(text).replace(/&quot;/g, '"').replace(/'/g, '&apos;')}'` : `"${xml(text)}"`} resource-id="${pkg}:id/${id}" class="android.widget.${type}" package="${pkg}" content-desc="${xml(desc)}" checkable="${!!m.check}" checked="${!!m.checked}" clickable="${!!m.tap}" enabled="true" focusable="true" focused="${!!id && s.focus === id}" scrollable="${!!m.scroll}" long-clickable="false" password="${!!m.password}" selected="false"${m.hint && !old ? ` hint="${m.hint}"` : ''} bounds="[${b[0] * 3},${b[1] * 3}][${b[2] * 3},${b[3] * 3}]"${inner ? `>${inner}</node>` : ' />'}`;
  if (s.window) return `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">${node(['FrameLayout', 'content', '', '', [0, 200, 360, 500]], 'android', [['TextView', 'alertTitle', "System UI isn't responding", '', [40, 210, 320, 260]], ['Button', 'aerr_close', 'Close app', '', [40, 300, 320, 370], { tap: 1 }], ['Button', 'aerr_wait', 'Wait', '', [40, 430, 320, 490], { tap: 1 }]].map((n) => node(n, 'android')).join(''))}</hierarchy>`;
  const pkg = s.ask ? 'com.google.android.permissioncontroller' : s.app || 'com.android.launcher3';
  const list = pkg === 'com.android.launcher3' ? [['TextView', 'icon', 'Shop', '', [10, 10, 90, 90], { tap: 1 }]] : screen();
  return `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="${wide() ? 1 : 0}">${node(['FrameLayout', 'root', '', '', [0, 0, 360, 720]], pkg, list.map((n) => node(n, pkg, n[5]?.inner ? node(['TextView', 'name', n[5].inner, '', n[4]], pkg) : rows(n).map((r) => node([r[0], r[1], '', '', r[4]], pkg, node(['TextView', 'title', r[2], '', r[4]], pkg))).join(''))).join('') || ' ')}</hierarchy>`;
}
function tap(x, y) {
  if (s.window) { if (y >= 1290) s.window = false; else s.killed = true; return; }
  if (!s.app && !s.ask) return;
  if (s.keyboard && y > 480 * 3) return; // the keyboard lies there
  const entry = screen().flatMap(rows).find(([, , , , b]) => x >= b[0] * 3 && x <= b[2] * 3 && y >= b[1] * 3 && y <= b[3] * 3);
  if (entry) { s.stack.pop(); return open(entry[2].split(' ')[0]); }
  const hit = screen().filter((n) => !n[5]?.scroll).find(([, , , , b]) => x >= b[0] * 3 && x <= b[2] * 3 && y >= b[1] * 3 && y <= b[3] * 3), id = hit?.[1];
  if (/^lost-tap/.test(mode) && id === 'password' && (mode === 'lost-taps' || (s.missed = (s.missed || 0) + 1) % 2)) return; // busy phones miss a tap, and the cursor stays in the field before
  s.focus = null; s.toast = id === 'coupon';
  if (id === 'like') s.liked = !s.liked;
  if (/^android-/.test(mode) && id === (mode === 'android-late' ? 'like' : 'products')) { s.system = 901; s.down = mode !== 'android-restart'; s.running = false; s.app = null; s.keyboard = false; return; } // Android crashes, and with it every app
  if (id === 'stock' || (id === 'coupon' && first('freeze'))) s.mute = 5; // busy: Android cannot read the screen for a while
  if (id === 'email' || id === 'password') s.keyboard = true;
  if (id === 'permission_deny_button') { s.ask = false; if (bad) crash('java.lang.SecurityException', 'camera not allowed', 'Camera.open(Camera.java:9)'); } else if (/^permission_allow/.test(id)) { s.ask = false; s.allowed = true; }
  else if (id === 'email' || id === 'password') s.focus = id;
  else if (id === 'login') { if (s.fields.email === 'bo@example.com' && first('login')) return; if (bad && (s.fields.email || '').length > 200) return crash('java.lang.IndexOutOfBoundsException', 'length 200', 'Login.check(Login.java:31)'); if (bad && s.fields.password) s.log.push(`${stamp()}  4321  4321 D Shop: login with ${s.fields.email} ${s.fields.password}`); if (s.fields.email && s.fields.password && mode !== 'login' && !bad && !/^(abc|Qa7391geheim)$/.test(s.fields.password)) s.toast = true; s.fault = !!s.fields.email && !s.fields.email.includes('@'); if (s.fault) { if (bad) s.fields = {}; else s.toast = true; return; } if (s.fields.email && s.fields.password && (s.wrong = (mode === 'login' || !bad) && !['abc', ...(mode === 'login' ? [] : ['Qa7391geheim'])].includes(s.fields.password)) === false) { s.session = true; open('Home'); } else if (!s.wrong) open('Menu'); else if (!bad) s.toast = true; }
  else if (id === 'products') open('Products');
  else if (id === 'menu') { if (bad || first('menu')) crash('java.lang.NullPointerException', 'Attempt to read from null', 'Menu.show(Menu.java:42)'); else open('Menu'); }
  else if (id === 'photo') { if (!s.allowed) s.ask = true; else open('Menu'); }
  else if (id === 'row') { s.product = hit[5].inner; s.pieces = 1; open('Product'); } else if (id === 'more') s.pieces++;
  else if (id === 'fewer') { if (bad && s.pieces === 1) crash('java.lang.ArithmeticException', 'divide by zero', 'Product.price(Product.java:28)'); else s.pieces = Math.max(1, s.pieces - 1); } else if (id === 'news') s.news = !s.news;
}
function shell(cmd) {
  const w = cmd.trim().replace(/'/g, '').split(/\s+/), c = w.join(' ');
  let m;
  if (/^echo \$\(pidof system_server\)$/.test(c)) return line(String(s.system || 900));
  if (/^logcat -d -v threadtime /.test(c)) return log(true);
  if (/^service check/.test(c)) return line(`Service ${w[2]}: ${mode === 'booting' ? 'not found' : 'found'}`);
  if (s.down && /^(am|pm|cmd|settings|wm|input|dumpsys) /.test(c)) return line(`cmd: Can't find service: ${{ am: 'activity', pm: 'package', wm: 'window' }[w[0]] || w[0]}`); // Android itself has crashed
  if (/^\[ -n "\$p" \] && dumpsys meminfo \$\{p%% \*\}$/.test(c)) { if (!s.running) return undefined; const open = s.leaked + (s.closed || 0); s.closed = 0; return line(`        TOTAL PSS:    ${80000 + s.leaked * 4000}            TOTAL RSS:   150000\n\n Objects\n               Views:       47         ViewRootImpl:        1\n         AppContexts:        5           Activities: ${String(open).padStart(8)}`); } // closed screens are still counted once, as on the real Android 16
  if (mode === 'no-taps' && /^input/.test(c)) return line('java.lang.SecurityException: Injecting input events requires the caller (or the source of the instrumentation, if any) to have the INJECT_EVENTS permission.');
  if (/^getprop/.test(c)) return line({ 'ro.build.version.release': old ? '8.0.0' : '16', 'ro.build.version.sdk': old ? '26' : '36', 'ro.product.cpu.abilist': 'arm64-v8a,armeabi-v7a', 'persist.sys.timezone': s.zone || 'Europe/Berlin', 'sys.boot_completed': mode === 'booting' ? '' : '1' }[w[1]] || '');
  if (/^pm path/.test(c)) return s.installed ? line(`package:/data/app/${PKG}/base.apk`) : undefined;
  if (/^pm clear/.test(c)) { s.saved = null; Object.assign(s, { running: false, app: null, allowed: false, news: false, ask: false, session: false }); return line('Success'); }
  if ((m = c.match(/^settings get (\w+ \w+)/))) return line(s.set[m[1]] ?? 'null');
  if ((m = c.match(/^settings put (\w+ \w+) (\S+)/))) { const was = wide(); s.set[m[1]] = m[2]; if (was !== wide() && s.app) { if (bad) { s.leaked++; s.fields = {}; } else if (first('turn')) s.fields = {}; else s.closed = (s.closed || 0) + 1; } return undefined; }
  if ((m = c.match(/^settings delete (\w+ \w+)/))) { delete s.set[m[1]]; return undefined; }
  if (/^cmd uimode night/.test(c)) { if (w[3]) s.night = w[3]; return line(`Night mode: ${s.night}`); }
  if (/^cmd alarm set-timezone/.test(c)) { if (mode !== 'no-zone') s.zone = w[3]; return undefined; }
  if (/^wm density/.test(c)) return line('Physical density: 480');
  if (/^wm size/.test(c)) return line('Physical size: 1080x2160');
  if (/^am start/.test(c)) { if (mode === 'crash-at-start' || first('start')) { crash('java.lang.IllegalStateException', 'no config', 'Main.onCreate(Main.java:7)'); return line('Status: ok\nTotalTime: 300\nWaitTime: 310\nComplete'); } const cold = !s.running; start(); if (bad && s.saver) crash('java.lang.IllegalStateException', 'sync not allowed', 'Sync.start(Sync.java:12)'); if (old && cold) { s.window = true; s.mute = 1; s.loading = 3; return line(`Starting: Intent { cmp=${PKG}/.Main }\nStatus: timeout\nActivity: ${PKG}/.Main\nWaitTime: 12388\nComplete`); } return line(`Starting: Intent { cmp=${PKG}/.Main }\nStatus: ok\nLaunchState: ${cold ? 'COLD' : 'HOT'}\nActivity: ${PKG}/.Main\nTotalTime: ${cold ? (bad ? 6200 : 640) : 90}\nWaitTime: ${cold ? 6210 : 95}\nComplete`); }
  if (/^am force-stop/.test(c)) { s.saved = null; s.running = false; s.app = null; s.ask = false; return undefined; }
  if (/^am kill/.test(c)) { if (!s.app && s.running) { s.running = false; if (!bad) s.saved = { stack: s.stack, fields: s.fields }; } return undefined; }
  if (/^dumpsys dropbox --print data_app_anr$/.test(c)) return line(fs.readFileSync(`${__dirname}/apps/freeze.txt`, 'utf8').replaceAll('5446', '4321'));
  if (/^pidof/.test(c)) return s.running ? line('4321') : undefined;
  if (/^dumpsys activity/.test(c)) return s.app ? line(`    topResumedActivity=ActivityRecord{5a1 u0 ${PKG}/.${s.stack.findLast((x) => x !== 'Menu')} t12}`) : line('    topResumedActivity=ActivityRecord{1 u0 com.android.launcher3/.Launcher t1}');
  if (/^dumpsys gfxinfo/.test(c)) return /reset/.test(c) ? undefined : line(`Total frames rendered: 900\nJanky frames: ${bad ? '540 (60.00%)' : '9 (1.00%)'}\nJanky frames (legacy): ${bad ? '540 (60.00%)' : '9 (1.00%)'}\n50th percentile: 8ms`);
  if (/ app_process .* Reader \d+ \d+/.test(c)) { // the own reader. The old phone does not allow it
    if (old || !s.pushed) return line('Error: java.lang.ClassNotFoundException: Reader');
    if (s.mute > 0) { s.mute--; return line('ERROR: null root node'); }
    if (s.loading > 0) s.loading--;
    return out(dump());
  }
  if (/^rm -f .*qa-reader\.dex/.test(c)) { s.pushed = false; return undefined; }
  if (/^uiautomator dump/.test(c) && !old) return line('ERROR: could not get idle state.'); // something on the screen never stands still
  if (/^uiautomator dump/.test(c)) { s.unread = s.mute > 0; if (s.unread) s.mute--; else if (s.loading > 0) s.loading--; return line(s.unread ? 'ERROR: null root node returned by UiTestAutomationBridge.' : 'UI hierchary dumped to: /data/local/tmp/qa.xml'); }
  if (/^cat .*qa\.xml/.test(c)) return s.unread ? line('cat: /data/local/tmp/qa.xml: No such file or directory') : out(dump());
  if ((m = c.match(/^logcat -d -v brief \| grep -F (\S+)$/))) return line(s.log.filter((l) => l.includes(m[1])).map((l) => l.replace(/^\S+ \S+\s+(\d+)\s+\d+ (\w) (\S+?)\s*: /, '$2/$3( $1): ')).join('\n'));
  if (/^dumpsys connectivity/.test(c)) return line(`Active default network: ${s.airplane ? 'none' : 101}`);
  if (/^dumpsys window windows/.test(c)) return line(s.toast ? '1' : '0');
  if ((m = c.match(/^input tap (\d+) (\d+) & input tap/))) { const was = s.stack?.length; tap(Number(m[1]), Number(m[2])); if (bad && s.stack?.length > was) s.stack.push(s.stack.at(-1)); return undefined; } // two taps at once open a screen twice
  if ((m = c.match(/^input tap (\d+) (\d+)/))) return tap(Number(m[1]), Number(m[2]));
  if (/^input swipe/.test(c) && mode === 'swipe-opens' && !s.slipped && s.stack?.at(-1) === 'Products') { s.slipped = true; s.product = 'Hat'; s.pieces = 1; return void open('Product'); } // slow phones take a swipe as a tap
  if ((m = c.match(/^input swipe \d+ (\d+) \d+ (\d+)/))) { s.scroll = Math.max(0, Math.min(2, (s.scroll || 0) + (Number(m[1]) > Number(m[2]) ? 1 : -1))); return undefined; }
  if ((m = c.match(/^input text (.*)$/))) { if (s.focus) s.fields[s.focus] = (s.fields[s.focus] || '') + m[1].replace(/%s/g, ' '); return undefined; }
  if ((m = c.match(/^input keyevent 123((?: 67)+)$/))) { if (s.focus) s.fields[s.focus] = (s.fields[s.focus] || '').slice(0, -m[1].length / 3); return undefined; }
  if (/^dumpsys input_method/.test(c)) { // the keyboard first says that it is wanted, and a moment later that it can be seen
    if (s.keyboard && mode !== 'mute-keyboard') { const seen = !old || (s.asked = !s.asked) === false; for (const w of old ? ['mWindowVisible'] : ['mDecorViewVisible', 'mWindowVisible']) line(`${w}=${seen}`); }
    return s.keyboard ? line('mInputShown=true') : line('mWindowVisible=false');
  }
  if (/^dumpsys window/.test(c)) return line(`  mCurrentFocus=Window{9f57597 u0 ${s.window ? 'Application Not Responding: com.android.systemui' : `${PKG}/${PKG}.Main`}}`);
  if (c === 'input keyevent 111' && !old && mode !== 'mute-keyboard') return undefined; // Escape: "back" on Android 8, and nothing at all on Android 11
  if (/^input keyevent (4|111|KEYCODE_BACK)$/.test(c)) { if (s.keyboard) s.keyboard = false; else if (s.ask) s.ask = false; else if (s.app) { s.stack.pop(); if (!s.stack.length) { s.app = null; s.running = false; } } return undefined; }
  if (/KEYCODE_HOME/.test(c)) { s.app = null; return undefined; }
  if (/^cmd power set-mode/.test(c)) { s.saver = w[3] === '1' && s.battery === 'unplug'; return undefined; }
  if (/^dumpsys battery/.test(c)) { s.battery = w[2]; if (w[2] === 'reset') s.saver = false; return undefined; }
  if (/^cmd connectivity airplane-mode/.test(c)) { s.airplane = w[3] === 'enable'; return undefined; }
  if (/^monkey/.test(c)) { if (bad || first('monkey')) { crash('java.lang.ArithmeticException', 'divide by zero', 'Cart.total(Cart.java:88)'); return line(`:Monkey: seed=7 count=600\n// CRASH: ${PKG} (pid 4321)\n// Short Msg: java.lang.ArithmeticException\n** Monkey aborted due to error.\nEvents injected: 214`); } return line(':Monkey: seed=7 count=600\nEvents injected: 600\n// Monkey finished'); }
  return undefined; // wm dismiss-keyguard, svc, pkill, rm ...
}

const log = (few) => line(s.log.filter((l) => !few || /AndroidRuntime|ActivityManager|DEBUG/.test(l)).join('\n'));
/** A small picture of the screen: every control that can be seen is a dark frame. */
const drawing = () => { const p = Array.from({ length: 180 }, () => Array(90).fill(200)); if (mode === 'secret') return Buffer.concat(p.map((r, y) => Buffer.from([0, ...r.map((v) => (y < 6 ? v : 0))]))); for (const [, id, , , b, m] of [...(s.ask || s.app ? screen() : []), ...screen().flatMap(rows)]) { if (m?.unseen) continue; const [x0, y0, x1, y1] = b.map((v) => Math.round(v / 4)); for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (p[y]?.[x] !== undefined && (y === y0 || x === x0 || (id === 'like' && s.liked))) p[y][x] = 60; } return Buffer.concat(p.map((r) => Buffer.from([0, ...r]))); };
const PNG = () => { const crc = (b) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return ~c >>> 0; }, part = (t, d) => { const h = Buffer.alloc(4), e = Buffer.alloc(4), b = Buffer.concat([Buffer.from(t), d]); h.writeUInt32BE(d.length); e.writeUInt32BE(crc(b)); return Buffer.concat([h, b, e]); }, head = Buffer.from([0, 0, 0, 90, 0, 0, 0, 180, 8, 0, 0, 0, 0]); return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', head), part('tEXt', Buffer.alloc(1200, 'x')), part('IDAT', zlib.deflateSync(drawing())), part('IEND', Buffer.alloc(0))]); };
if (user[0] === 'devices') line(`List of devices attached\n${mode === 'none' ? '' : mode === 'unauthorized' ? 'R5CT1\tunauthorized usb:1-1 transport_id:1' : `${mode === 'emulator' ? 'emulator-5554' : 'R5CT1'}                  device usb:1-1 product:demo model:Pretend_Phone device:demo transport_id:1`}\n`);
else if (user[0] === 'install' || user[0] === 'install-multiple') { if (/^starting/.test(mode) && (s.waits = (s.waits || 0) + 1) < (mode === 'starting' ? 3 : 99)) line("Performing Streamed Install\nadb: failed to install x.apk: cmd: Can't find service: package"); else if (mode === 'refuse') line('Performing Streamed Install\nadb: failed to install x.apk: Failure [INSTALL_PARSE_FAILED_NO_CERTIFICATES: Failed collecting certificates]'); else { s.installed = true; line('Performing Streamed Install\nSuccess'); } }
else if (user[0] === 'uninstall') { s.installed = false; s.app = null; line('Success'); }
else if (user[0] === 'logcat') { if (user[1] === '-c') s.log = []; else log(user.includes('*:S')); }
else if (user[0] === 'exec-out') process.stdout.write(PNG());
else if (user[0] === 'emu') { if (user[2] === 'speed') s.net = user[3]; line('OK'); }
else if (user[0] === 'pull') line('1 file pulled');
else if (user[0] === 'push') { s.pushed = true; line('reader.dex: 1 file pushed, 0 skipped.'); }
else if (user[0] === 'shell') for (const part of user.slice(1).join(' ').split(/;|>\/dev\/null 2>&1/)) shell(part);
fs.writeFileSync(`${file}.new`, JSON.stringify(s));
fs.renameSync(`${file}.new`, file);
