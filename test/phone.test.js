// The tests on a connected phone, with a pretend phone (fake-adb.js). The real thing needs a phone or an emulator.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { find, show, has, tmp, proofOf, markedIn, unproven } = require('./helpers');
const { runAppTest } = require('../src/apps');
const { PNG } = require('pngjs');
const { readCrashes, crashLines, mainThread, readScreen, called, pickPhone, aim } = require('../src/apps/adb');
const { checkScreen, underBars, tooLarge, signature, risky, visible, belowZero } = require('../src/apps/phone');
const { phonePictures, tapOn } = require('../src/apps/phone-proof');

const JOURNEY = 'test: Log in\nfill Email with bo@example.com\nfill Password with abc\nclick Log in\nexpect text Welcome bo@example.com\ncheck Newsletter\npress back\nclick Products\nclick Hat\nexpect text 20 euros\nexpect no text Umbrella\npress back\nclick Umbrella\nexpect text umbrella\npress back\nclick Red shoes';
async function phone(app, { mode = '', installed, ...opts } = {}) {
  const memory = `${tmp()}/phone.json`, dir = tmp();
  if (installed) fs.writeFileSync(memory, JSON.stringify({ log: [], set: {}, installed: true, t: 0, history: [], leaked: 1 }));
  Object.assign(process.env, { ADB_PATH: path.join(__dirname, 'fake-adb.js'), FAKE_PHONE: memory, FAKE_APP: app, FAKE_MODE: mode, QA_PHONE_PACE: '0.04' });
  const { report } = await runAppTest(path.join(__dirname, 'apps/shop.apk'), { phone: true, seed: 7, outDir: dir, ...(!opts.only && !opts.everything && { skip: ['personas'] }), ...opts });
  return { ...report, dir, phone: JSON.parse(fs.readFileSync(memory, 'utf8')), note: (id) => report.methods.find((m) => m.id === id).note };
}
const onPhone = (r) => show(find(r, /./).filter((i) => i.device && i.severity !== 'info'));

test('a buggy app: everything planted is found, risky buttons stay untouched, settings are put back', async () => {
  const r = await phone('buggy', { flows: 'test: Wrong\nclick Products\nexpect text Unicorn' });
  has(r, /App crashes: NullPointerException While tapping "menu" on Main\. Attempt to read from null at com\.demo\.shop\.Menu\.show\(Menu\.java:42\)/, /App crashes: SecurityException While refusing a permission/, /App crashes: IllegalStateException While using the battery saver\. sync not allowed/, /App crashes: ArithmeticException While random use \(seed 7\)/, /App crashes: ArithmeticException While tapping "Fewer" on Product until the number is below zero/, /Button shows no reaction "Offers"/, /User journey fails: Wrong .*"Unicorn" did not appear/,
    /App crashes: IndexOutOfBoundsException While typing a very long text into the fields on Main and tapping "Log in"\. length 200/, /Password is written to the phone log/, /Typed text is lost when the phone is turned/, /Texts do not fit with the largest text size .*"Terms and conditions" \(not visible\), "Open daily" \(cut off\)/, /App freezes While tapping "Check stock" on Product\. It did not answer for \d+ seconds/, /Empty screen without a connection/, /Closed screens stay in memory/, /App starts too slowly 6\.2 seconds/, /Movement is not smooth 60% of 900 pictures came too late while scrolling on Products/, /fields without a label password/, /Buttons without a name menu/, /too small to tap safely menu \(24 x 24 dp\)/);
  const { phone: p } = r;
  assert.ok(!p.history.some((h) => /input tap 540 1035/.test(h)), '"Buy now" must never be tapped');
  assert.equal(p.pushed, false, 'the reader is deleted from the phone');
  assert.deepEqual([p.installed, p.night, p.airplane, p.saver, p.battery, p.set['system font_scale'], p.set['system accelerometer_rotation'], p.set['system user_rotation'], p.set['global animator_duration_scale']], [false, 'no', false, false, 'reset', '1.0', '1', undefined, undefined]);
  assert.match(r.pages.map((x) => x.url).join(), /Main,Home,Products,Product/);
  assert.ok(r.pages[1].screenshots.phone);
  // Every problem has its proof: the way there, the marked place, and what Android wrote down.
  assert.deepEqual(unproven(r).filter((t) => t !== 'Say which data the app collects'), []);
  const begin = ['Install the app on Pretend Phone, Android 16', 'Open it'], fields = 'Type test@example.com into "Email", any password into "password"', way = (re) => { const p = proofOf(r, re); return [p.steps.slice(begin.length), p.see]; }, menu = proofOf(r, /clicking: App crashes: NullPointerException/);
  assert.deepEqual([menu.steps, menu.see, menu.size, menu.marks], [[...begin, fields, 'Tap the button without a name (menu)'], 'The app closes by itself', [360, 720], [[310, 30, 24, 24]]]);
  assert.deepEqual(markedIn(menu), [['Crash log (adb logcat)', '', 'at com.demo.shop.Menu.show(Menu.java:42)']]); assert.deepEqual(menu.log, [['Full log', 'adb logcat -d -b crash']]);
  assert.deepEqual(way(/Product until the number is below zero/), [[fields, 'Tap "Products"', 'Tap "Red shoes"', 'Tap "Fewer" 3 times, until the number is below zero'], 'The app closes by itself']);
  assert.deepEqual(way(/While refusing a permission/)[0], [fields, 'Tap "Take photo"', 'Refuse what the app asks for: "Allow Shop to take pictures?"']);
  assert.deepEqual(way(/While typing a very long text/)[0], ['Type a text of 448 letters into the fields', 'Tap "Log in"']);
  assert.deepEqual(way(/App freezes/), [[fields, 'Tap "Products"', 'Tap "Red shoes"', 'Tap "Check stock"'], 'It does not react any more']);
  assert.deepEqual(markedIn(proofOf(r, /App freezes/)), [['What the app was busy with (adb shell dumpsys dropbox)', '', 'at com.demo.shop.Product.onClick(Product.java:26)']]);
  assert.deepEqual(way(/Typed text is lost/), [['Type Turned42 into "Email"', 'Turn the phone sideways'], '"Email" is empty again']);
  assert.deepEqual(way(/User journey fails/), [['Tap "Products"', 'Look for the text "Unicorn"'], 'The text "Unicorn" did not appear']);
  assert.deepEqual(proofOf(r, /battery saver/).steps, [begin[0], 'Switch on the battery saver of the phone', 'Open the app']); assert.match(JSON.stringify(proofOf(r, /random use/).log), /adb shell monkey -p com\.demo\.shop -s 7 .* 600"/);
  assert.match(markedIn(proofOf(r, /written to the phone log/))[0][2], /login with test@example\.com ••••$/); assert.match(markedIn(proofOf(r, /Buttons without a name/))[0][2], /<ImageButton resource-id="menu" text="" content-desc=""> +24 x 24 dp$/);
  assert.deepEqual(proofOf(r, /largest text size/).marks, [[16, 690, 328, 30]]); assert.ok(!['report.json', 'index.html', 'problems.csv'].some((f) => fs.readFileSync(path.join(r.dir, f), 'utf8').includes('geheim')), 'the typed password is nowhere in the report');
  const used = r.proofs.map((p) => p.picture).filter(Boolean);
  assert.ok(used.length > 12 && used.every((f) => fs.existsSync(path.join(r.dir, f)))); assert.deepEqual(fs.readdirSync(path.join(r.dir, 'proof')).filter((f) => !used.includes(`proof/${f}`)), [], 'no picture is left over');
});
test('what happens only once: a crash still counts, everything else does not', async () => {
  const r = await phone('clean', { mode: 'flaky', flows: JOURNEY }), list = (l) => l.map((p) => `${p.method}: ${p.title}`).sort(), open = r.problems.filter((p) => p.severity !== 'info' && p.where[0].device);
  assert.deepEqual(list(open), ['clicking: App crashes: NullPointerException', 'monkey: App crashes: ArithmeticException', 'start: App crashes: IllegalStateException']);
  assert.ok(open.every((p) => p.rare), 'Android has recorded these crashes, although they did not come back');
  assert.deepEqual(list(r.unsure), ['clicking: App freezes', 'interruptions: Typed text is lost when the phone is turned', 'journeys: User journey fails: Log in']);
  assert.deepEqual([r.opened, r.again, r.flows[0].passed, r.flows[0].again], [true, { checked: 6, once: 3 }, false, 'passed']);
  assert.match(r.note('journeys'), /^1 of 1 passed on .*, 1 only in the second try$/); assert.ok(!r.pages.some((p) => /again/.test(JSON.stringify(p.screenshots))));
});
test('without the second look, an app is tried once', async () => {
  const r = await phone('buggy', { again: false, only: ['start', 'interruptions', 'monkey'] });
  assert.equal(r.again, undefined); assert.equal(r.phone.history.filter((h) => /monkey -p/.test(h)).length, 1); assert.ok(find(r, /./).every((i) => !i.twice && !i.once && !i.rare));
});
test('a clean app: a journey passes and nothing is reported', async () => {
  const r = await phone('clean', { flows: JOURNEY, everything: true, personas: ['careless'] });
  assert.equal(onPhone(r), '');
  assert.deepEqual(r.pages[1].actions.filter((a) => /Coupon|Like/.test(a.label)).map((a) => a.result), ['works', 'works'], 'a short message or a changed picture is an answer too');
  assert.equal(r.pages[1].actions.find((a) => a.label === 'Behind the panel').result, 'hidden behind something else', 'nobody can press what nobody can see');
  const menu = r.pages.find((x) => /^Menu: About us, Opening hours/.test(x.title));
  assert.deepEqual(menu.actions.map((a) => `${a.label}: ${a.result}`).sort(), ['About us: works', 'Delete account: skipped, could change something', 'Help: works', 'Opening hours: works'], 'a menu is opened again for each of its entries');
  assert.deepEqual([r.flows[0].passed, r.flows[0].steps.length, r.grade], [true, 15, 'A'], r.flows[0].error);
  assert.ok(!JSON.stringify(r).includes('with abc'), 'passwords are not shown');
});
test('unusual input: every kind is really typed, and a weak connection is tried on an emulator', async () => {
  const r = await phone('clean', { mode: 'emulator', only: ['forms', 'offline'] }), pieces = r.phone.history.map((h) => h.match(/^shell input text '(.*)'$/)?.[1]);
  // Long texts are sent in pieces, because Android throws away letters that wait for more than ten seconds.
  const typed = pieces.reduce((all, p) => { if (p !== undefined && all.at(-1) !== undefined) all.push(all.pop() + p); else all.push(p); return all; }, []).filter(Boolean);
  assert.ok(pieces.every((p) => !p || p.replaceAll('%s', ' ').length <= 90), 'pieces are short');
  assert.equal(onPhone(r), ''); assert.match(r.note('forms'), /very long text on 1 screen$/); assert.match(r.note('offline'), /slow connection and in flight mode/);
  for (const x of [/<b>&;%\$\\\{\}/, /-99999999999999999999\.5/, /(Averylongtext\.){32}/]) assert.equal(typed.filter((h) => x.test(h)).length, 2, `${x}\n${typed.join('\n').slice(0, 600)}`);
  assert.deepEqual([r.phone.net, r.phone.airplane, r.phone.installed], ['full', false, false]);
  has(await phone('buggy', { mode: 'emulator', only: ['offline'] }), /Empty screen on a weak connection/);
});
test('a short time is enough for unusual input too', async () => {
  const { now } = Date, begin = now();
  Date.now = () => begin + (now() - begin) * 12; // the shortest time is a minute. Here it lasts five seconds
  const r = await phone('clean', { only: ['clicking', 'forms'], minutes: 1 }).finally(() => { Date.now = now; });
  assert.match(r.note('clicking'), /minutes were over before everything was tried/); assert.match(r.note('forms'), /very long text on 1 screen$/); assert.equal(onPhone(r), '');
});
test('a slow phone with an old Android is no reason for false alarms', async () => {
  // Such a phone gives no hints of fields, takes Escape as "back" when no keyboard is open, gives up waiting for the start,
  // and says that other programs do not respond. All of this was seen on the real Android 8.
  const r = await phone('clean', { mode: 'old', flows: JOURNEY });
  assert.match(onPhone(r), /^major speed: App starts too slowly \| more than 10 seconds after a full stop[^\n]*$/, 'nothing else'); assert.equal(r.flows[0].passed, true, r.flows[0].error);
  assert.match(r.note('start'), /Android 8\.0\.0/); assert.match(r.note('speed'), /^First screen after more than 10 s/); assert.match(r.note('offline'), /does not let a program switch off its connection/);
  assert.ok(!r.phone.killed, 'other programs are never closed'); assert.ok(r.phone.history.some((h) => /input text 'test@example\.com'/.test(h)), 'the field with a hint is filled in');
});
test('an app that crashes at the start, or cannot be installed, is named as such', async () => {
  const r = await phone('buggy', { mode: 'crash-at-start' });
  has(r, /App crashes: IllegalStateException While starting\. no config/); assert.equal(r.grade, 'F'); assert.match(r.note('monkey'), /does not stay open/); assert.equal(r.phone.installed, false);
  const blocked = await phone('clean', { mode: 'no-taps' });
  assert.equal(onPhone(blocked), ''); assert.match(blocked.note('clicking'), /does not let this program tap.*Security settings/); assert.equal(blocked.phone.installed, undefined, 'nothing is installed then');
  has(await phone('clean', { mode: 'refuse' }), /App cannot be installed The app is not signed correctly \(NO_CERTIFICATES\)/);
});
test('when a tap on a field gets lost, the letters do not land in the field before', async () => {
  const flows = 'test: Log in\nfill Email with bo@example.com\nfill Password with abc\nclick Log in\nexpect text Welcome bo@example.com', r = await phone('clean', { mode: 'lost-tap', flows, everything: true, only: ['clicking', 'journeys', 'personas', 'security'], personas: ['impatient', 'careless'] });
  assert.equal(onPhone(r), ''); assert.equal(r.flows[0].passed, true, r.flows[0].error); assert.deepEqual(r.personas.people.map((p) => p.results[0].state), ['reached', 'reached']);
  assert.ok(!JSON.stringify(r).includes('exampleabc') && !JSON.stringify(r).includes('.comabc'), 'the password is in no other field');
  // A field that never takes the cursor is a real problem, also for people.
  const never = await phone('clean', { mode: 'lost-taps', flows, only: ['clicking', 'journeys'], again: false });
  assert.match(never.flows[0].error, /^"Password" could not be selected\. Another field keeps the cursor$/); assert.ok(!JSON.stringify(never.phone.fields).includes('abc'), 'nothing was typed elsewhere');
});
test('the keyboard is closed after typing, so that the next step reaches the button below it', async () => {
  // "Back" closes it on every Android, Escape does not on Android 11. A keyboard that says nothing about itself gets Escape, because "back" could leave the screen.
  for (const mode of ['', 'old', 'mute-keyboard']) {
    const r = await phone('clean', { mode, only: ['journeys'], flows: 'test: Like it\nfill Email with bo@example.com\nclick Like\nexpect text Coupon' });
    assert.deepEqual([r.flows[0].passed, r.phone.liked], [true, true], `${mode || 'an ordinary phone'}: ${r.flows[0].error || 'the tap did not reach the button'}`);
  }
});
test('an app with a login: the steps run first, then everything behind it is tested', async () => {
  const login = 'fill Email with bo@example.com\nfill Password with abc\nclick Log in\nexpect text Welcome bo@example.com', only = ['clicking', 'journeys'], r = await phone('clean', { mode: 'login', login, flows: 'test: Shop\nclick Products\nexpect text Hat', only });
  assert.equal(onPhone(r), ''); assert.deepEqual([r.login.passed, r.flows[0].passed], [true, true], r.login.error || r.flows[0].error);
  assert.match(r.pages.map((x) => x.url).join(), /Products,Product/); assert.ok(!r.pages.some((x) => x.title === 'Hello'), 'the login page is not needed any more');
  assert.equal(r.phone.history.filter((h) => /pm clear/.test(h)).length, 1, 'later journeys stay logged in'); assert.ok(!JSON.stringify(r).includes('with abc'), 'passwords are not shown');
  const wrong = await phone('clean', { mode: 'login', login: login.replace('click Log in', 'click Enter'), only });
  has(wrong, /Login steps failed At "click Enter": "Enter" was not found on the screen\. Screens behind the login were not tested/); assert.ok(!wrong.pages.some((x) => x.url === 'Products'));
});
test('an app that draws everything itself, like a game, is said to be one', async () => {
  const r = await phone('clean', { mode: 'game', only: ['clicking', 'accessibility', 'monkey'] });
  assert.match(onPhone(r), /^major accessibility: Screen readers find nothing in this app[^\n]*$/); assert.match(r.note('clicking'), /draws its screens itself, as games do/); assert.match(r.note('monkey'), /600 random actions/);
});
test('an app that is already on the phone is not touched without permission', async () => {
  const r = await phone('clean', { installed: true });
  assert.match(r.note('start'), /already on the phone/); assert.equal(r.phone.installed, true); assert.ok(!r.phone.history.some((h) => /install|uninstall|clear/.test(h)));
  assert.match((await phone('clean', { installed: true, replace: true, only: ['start'] })).note('start'), /^Started on Pretend Phone/);
});
test('stopping a test in the middle gives the phone its settings back', async () => {
  const stop = new AbortController(), memory = `${tmp()}/phone.json`;
  Object.assign(process.env, { ADB_PATH: path.join(__dirname, 'fake-adb.js'), FAKE_PHONE: memory, FAKE_APP: 'clean', FAKE_MODE: '', QA_PHONE_PACE: '0.04' });
  await assert.rejects(runAppTest(path.join(__dirname, 'apps/shop.apk'), { phone: true, seed: 7, outDir: tmp(), signal: stop.signal, onProgress: (e) => { if (/Largest text/.test(e.message)) setTimeout(() => stop.abort(), 300); } }), /Stopped/);
  const p = JSON.parse(fs.readFileSync(memory, 'utf8'));
  assert.deepEqual([p.installed, p.night, !!p.airplane, p.set['system font_scale'], p.set['system accelerometer_rotation']], [false, 'no', false, '1.0', '1']);
  assert.ok(!p.history.some((h) => /monkey -p/.test(h)), 'nothing more is tested after the stop');
});
test('problems with the connection are explained', async () => {
  Object.assign(process.env, { ADB_PATH: path.join(__dirname, 'fake-adb.js'), FAKE_PHONE: `${tmp()}/phone.json`, FAKE_MODE: '' });
  assert.match(await (await pickPhone()).shell('wm size', { timeout: 24612 * 2.5 - 1e-11 }), /1080x2160/, 'a calculated waiting time may have decimals');
  await assert.rejects(phone('clean', { mode: 'none' }), /No Android phone was found\. Connect it/); await assert.rejects(phone('clean', { mode: 'unauthorized' }), /tap "Allow"/); await assert.rejects(phone('clean', { phone: 'XYZ' }), /Phone XYZ is not connected/);
});
test('formats of older and newer phones', () => {
  const log = ['12-23 10:00:01.123  900  920 E ActivityManager: ANR in com.a.b (com.a.b/.Main)', '12-23 10:00:01.123  900  920 E ActivityManager: PID: 77', '12-23 10:00:01.123  900  920 E ActivityManager: Reason: Input dispatching timed out', '12-23 10:00:02.000  500  500 F DEBUG   : pid: 77, tid: 77, name: com.a.b  >>> com.a.b <<<', '12-23 10:00:02.000  500  500 F DEBUG   : signal 11 (SIGSEGV), code 1 (SEGV_MAPERR), fault addr 0x0', '12-23 10:00:02.000  500  500 F DEBUG   :       #00 pc 0000000000012345  /data/app/com.a.b/lib/arm64/libgame.so (draw+12)', '12-23 10:00:03.000  12  12 E AndroidRuntime: FATAL EXCEPTION: main', '12-23 10:00:03.000  12  12 E AndroidRuntime: Process: com.other, PID: 12', '12-23 10:00:03.000  12  12 E AndroidRuntime: java.lang.Error: x'].join('\n');
  assert.deepEqual(readCrashes(log, 'com.a.b').map((c) => `${c.title}: ${c.text}`), ['App freezes: Input dispatching timed out', 'App crashes in its native code: signal 11 (SIGSEGV) in libgame.so (draw+12)']);
  assert.deepEqual(crashLines(readCrashes(log, 'com.a.b')[1], 'com.a.b'), [['', 'signal 11 (SIGSEGV), code 1 (SEGV_MAPERR), fault addr 0x0'], ['', '    #00 pc 0000000000012345  libgame.so (draw+12)', 1]]);
  // What a real phone answers after the second freeze of this app. Its first one was in another place, and a third one belongs to another app.
  const kept = fs.readFileSync(`${__dirname}/apps/freeze.txt`, 'utf8'), stuck = (pkg, pid) => mainThread(kept, pkg, pid);
  assert.deepEqual([stuck('com.demo.shop', '5446').mark, stuck('com.demo.shop', '9962').mark], ['at com.demo.shop.Product.onClick(Product.java:26)', 'at com.demo.shop.Cart.open(Cart.java:12)']);
  assert.deepEqual([stuck('com.demo.shop', '77'), stuck('com.other', '5446')].map((t) => t.lines.length), [0, 0]); assert.match(stuck('org.nsh07.pomodoro', '7477').mark, /^at androidx\.compose\.runtime/);
  assert.deepEqual(crashLines(stuck('com.demo.shop', '5446'), 'com.demo.shop').map((l) => l.slice(1)), [['"main" prio=5 tid=1 Sleeping'], ['    at java.lang.Thread.sleep(Native method)'], ['    - sleeping on <0x037fce3b> (a java.lang.Object)'], ['    …'], ['    at com.demo.shop.Product.onClick(Product.java:26)', 1], ['    …']]);
  const said = (reason) => readCrashes(['ANR in com.a.b (com.a.b/.Main)', 'PID: 77', `Reason: ${reason}`].map((l) => `12-23 10:00:01.123  900  920 E ActivityManager: ${l}`).join('\n'), 'com.a.b').map((c) => [c.pid, c.text])[0];
  assert.deepEqual([said('Input dispatching timed out (4a11f2c com.a.b/com.a.b.Main (server) is not responding. Waited 5005ms for MotionEvent(deviceId=-1))'), said('Input dispatching timed out (Waiting to send non-key event because the touched window has not finished processing. Wait queue length: 2. Wait queue head age: 7503.3ms.)'), said('executing service com.a.b/.Player')], [['77', 'It did not answer for 5 seconds'], ['77', 'It did not answer for 8 seconds'], ['77', 'executing service com.a.b/.Player']]);
  const ui = readScreen(`<hierarchy rotation="0"><node text="" resource-id="a:id/row" class="android.widget.LinearLayout" package="a" content-desc="" clickable="true" enabled="true" bounds="[0,0][100,90]"><node text="Tom &amp; &quot;Jo&quot; &#10;x" class="android.widget.TextView" package="a" bounds="[0,-5][100,50]" /></node></hierarchy>`);
  assert.deepEqual([ui.length, called(ui[0]), ui[1].box], [2, 'Tom & "Jo" x', [0, -5, 100, 50]]); assert.equal(readScreen('ERROR: could not get idle state.'), null);
  assert.deepEqual(readScreen('<hierarchy><node text="a > b/>" class="x.EditText" bounds="[0,0][1,1]" /><node text="c" /></hierarchy>').map((n) => n.text), ['a > b/>', 'c']);
});
test('buttons that delete, buy, send or log out are left alone in many languages', () => {
  const is = (l, yes) => assert.deepEqual(l.filter((x) => risky(x) !== yes), []);
  is(['Delete list', 'Buy now', 'Log out', 'Send', 'Share', 'Cancel order', 'Clear history', 'Konto löschen', 'Jetzt kaufen', 'Abmelden', 'Eliminar', 'Comprar ahora', 'Cerrar sesión', 'Supprimer', "J'achète", 'Se déconnecter', 'Cancella', 'Paga', 'Excluir conta', 'Sair', 'Verwijderen', 'Usuń', 'Kup teraz', 'Hesabı sil', 'Satın al', 'Удалить', 'Купить', 'حذف الحساب', 'खाता हटाएं', 'अभी खरीदें', 'Hapus', 'Beli', '删除账户', '立即购买', '削除する', 'ログアウト', '삭제', '로그아웃'], true);
  is(['Cancel', 'Settings', 'Silver', 'Believe', 'Ordinary', 'Compare', 'Kupfer', 'Einstellungen', 'Buscar', 'Suche', 'Paramètres', 'Настройки', 'सेटिंग', '设置', '設定', '검색'], false);
});
const sample = (file) => fs.readFileSync(path.join(__dirname, 'phone-samples', file), 'utf8');
test('controls without a name, or with the same name, are told apart', () => {
  const names = (file) => readScreen(sample(file)).filter((n) => n.tap || n.field).map(called), flutter = names('android-11-flutter.xml');
  assert.deepEqual(flutter, ['System (next to "Theme")', 'LocalSend', 'System (next to "Language")', 'Switch (next to "Animations")', 'Switch (bottom right)', 'Switch (bottom right, number 2)', 'Receive Tab 1 of 3', 'Send Tab 2 of 3', 'Settings Tab 3 of 3']);
  assert.equal(new Set(flutter).size, flutter.length); assert.ok(!risky('Send Tab 2 of 3') && risky('Send'), 'a tab only shows another part of the app');
  assert.deepEqual(names('android-11-start.xml').slice(0, 3), ['menu', 'Email', 'password'], 'an own name or id is enough');
  const row = (text, y) => `<node text="${text}" class="android.widget.TextView" bounds="[10,${y}][200,${y + 40}]" /><node text="" class="android.widget.Switch" clickable="true" checkable="true" bounds="[260,${y}][340,${y + 40}]" />`;
  assert.deepEqual(readScreen(`<node class="android.widget.FrameLayout" bounds="[0,0][360,720]">${row('News', 100)}${row('Sound', 160)}</node>`).filter((n) => n.tap).map(called), ['Switch (next to "News")', 'Switch (next to "Sound")']);
});
test('an app that forbids pictures of its screens is still tested completely', async () => {
  const r = await phone('clean', { mode: 'secret', only: ['clicking'] }), way = (x) => x.pages.slice(1).flatMap((p) => p.actions.map((a) => `${a.label}: ${a.result}`));
  assert.match(r.methods.find((m) => m.id === 'clicking').note, /forbids pictures of its screens/);
  assert.ok(way(r).length > 5); assert.ok(!way(r).some((x) => /hidden|no reaction/.test(x)), way(r).join('; '));
});
test('an app that forbids pictures gets no black ones as a proof, but the way and the log', async () => {
  const p = proofOf(await phone('buggy', { mode: 'secret', only: ['clicking'], again: false }), /App crashes: NullPointerException/);
  assert.equal(p.picture, undefined); assert.match(p.steps.at(-1), /^Tap the button without a name \(menu\)$/); assert.equal(markedIn(p).length, 1);
});
test('pictures for the proof: large ones become smaller, equal ones are kept once, places are in the units of the app', () => {
  const dir = tmp(), film = phonePictures(dir, [1080, 2160], 3), png = (w, h, [r, g, b]) => { const p = new PNG({ width: w, height: h }); for (let i = 0; i < p.data.length; i += 4) p.data.set([r, g, b, 255], i); return PNG.sync.write(p); }, seen = (f) => { const p = PNG.sync.read(fs.readFileSync(path.join(dir, f))); return [p.width, p.height, ...p.data.subarray(0, 3)]; };
  const red = film.view({ png: png(1080, 2160, [200, 10, 20]), boxes: [[0, 90, 540, 240], [-30, 0, 60, 60], [0, 0, 1080, 2160], [0, 3000, 90, 3090]] });
  assert.deepEqual([red.size, red.marks], [[360, 720], [[0, 30, 180, 50], [0, 0, 20, 20]]], 'a mark around everything, or outside of the screen, says nothing'); assert.deepEqual(seen(red.picture), [540, 1080, 200, 10, 20]);
  assert.equal(film.view({ png: png(1080, 2160, [200, 10, 20]) }).picture, red.picture); assert.deepEqual(fs.readdirSync(path.join(dir, 'proof')).length, 1);
  assert.deepEqual(film.view({ png: png(1080, 2160, [0, 0, 0]) }), {}, 'black: the app forbids pictures');
  film.has('screenshots/sideways.png', png(2160, 1080, [9, 9, 9])); assert.deepEqual(film.view({ file: 'screenshots/sideways.png', boxes: [[300, 300, 600, 600]] }), { picture: 'screenshots/sideways.png', size: [720, 360], marks: [[100, 100, 100, 100]] });
  assert.deepEqual(film.view({ file: 'screenshots/unknown.png' }), {});
});
test('taps are described the way a person sees them', () => {
  const says = (label, more) => tapOn({ label, ...more });
  assert.deepEqual([says('Log in'), says('Offers', { low: 2 }), says('System (next to "Theme")'), says('menu', { nameless: true }), says('Switch (bottom right, number 2)', { nameless: true }), says('Size (large)')], ['Tap "Log in"', 'Scroll down and tap "Offers"', 'Tap "System" (next to "Theme")', 'Tap the button without a name (menu)', 'Tap the button without a name (Switch, bottom right, number 2)', 'Tap "Size (large)"']);
});
test('a control counts only if there is something to see at its place', () => {
  const at = (paint, box, size = [100, 200]) => { const png = new PNG({ width: 200, height: 400 }); for (let y = 0; y < 400; y++) for (let x = 0; x < 200; x++) png.data.set([...paint(x, y), 255], (y * 200 + x) * 4); return visible(PNG.sync.write(png), box, size); }; // the picture has twice as many dots
  const white = [255, 255, 255], red = [255, 0, 0], inside = (x, y, [a, b, c, d]) => x >= a * 2 && y >= b * 2 && x < c * 2 && y < d * 2, box = [60, 20, 84, 44];
  assert.equal(at((x, y) => (inside(x, y, box) ? red : white), box), true, 'a plain red square');
  assert.equal(at((x, y) => (inside(x, y, [70, 30, 74, 34]) ? red : white), box), true, 'a small sign');
  assert.equal(at(() => white, box), false, 'nothing');
  assert.equal(at((x, y) => (inside(x, y, [40, 46, 100, 60]) || y < 30 ? red : white), box), false, 'hidden behind a panel, with other things nearby');
  assert.equal(at((x, y) => (inside(x, y, [0, 0, 100, 60]) ? red : white), [0, 0, 100, 60]), true, 'a coloured area at the edge');
});
test('a swipe that opens something by mistake does not mix up two screens', async () => {
  const r = await phone('clean', { mode: 'swipe-opens', only: ['clicking'] }), on = (name) => r.pages.find((p) => p.url === name).actions.map((a) => a.label).sort().join();
  assert.equal(r.phone.slipped, true); assert.equal(on('Product'), 'Fewer,More'); assert.match(on('Products'), /^[^M]*Red shoes[^M]*$/);
});
test('a counter is taken down to zero and one further', () => {
  const screen = (...texts) => [...texts.map((text, i) => ({ type: 'TextView', id: `t${i}`, text, desc: '', box: [0, i * 50, 300, i * 50 + 40] })), { type: 'Button', id: 'less', text: '-', desc: '', box: [0, 600, 300, 650] }], button = screen()[0];
  const left = (before, after) => belowZero(screen(...before), after && screen(...after), button);
  assert.equal(left(['Pieces: 7'], ['Pieces: 6']), 7); assert.equal(left(['Hat', '10'], ['Hat', '5']), 2, 'steps of five');
  assert.equal(left(['Pieces: 1'], ['Pieces: 2']), 0, 'going up'); assert.equal(left(['Pieces: 1'], ['Pieces: 1']), 0, 'the end is reached');
  assert.equal(left(['Pieces: 900'], ['Pieces: 899']), 0, 'too far'); assert.equal(left(['0:12 left'], ['0:11 left']), 0, 'a clock');
  assert.equal(left(['3 new', '4 old'], ['2 new', '3 old']), 0, 'unclear which one counts'); assert.equal(left(['3 new'], ['Nothing new']), 0, 'another text');
  assert.equal(belowZero(screen('3'), screen('2').slice(0, 1), button), 0, 'the button is gone');
});
test('a larger invisible area over a small picture takes its taps', () => {
  const node = (type, id, [a, b, c, d], layer, tap, inside = '') => `<node class="android.${type}" resource-id="com.demo:id/${id}" package="com.demo" bounds="[${a},${b}][${c},${d}]" drawing-order="${layer}" enabled="true" clickable="${tap}">${inside}</node>`;
  const screen = (area, other = '') => readScreen(`<hierarchy>${node('widget.FrameLayout', 'root', [0, 0, 360, 720], 0, false, node('widget.ImageView', 'back', [16, 18, 40, 42], 1, true) + other + node('view.View', 'area', area, 3, true))}</hierarchy>`);
  const look = (ui) => [aim(ui.find((n) => n.id === 'back')), checkScreen(ui, 1, [360, 720]).filter((i) => /small/.test(i.title)).map((i) => i.detail)], small = ['back (24 x 24 dp)'];
  assert.deepEqual(look(screen([4, 4, 84, 64])), [[28, 30], []]);
  assert.deepEqual(checkScreen(screen([4, 4, 84, 64]), 1, [360, 720]).map((i) => `${i.title}: ${i.detail}`), ['Buttons without a name: back'], 'the area is no button of its own');
  assert.deepEqual(look(screen([0, 0, 360, 720])), [null, small], 'a dark layer over the whole screen is something else');
  assert.deepEqual(look(screen([4, 4, 104, 64], node('widget.ImageView', 'more', [50, 18, 100, 66], 2, true)))[0], [28, 30], 'it may touch another button');
  assert.deepEqual(look(screen([4, 4, 104, 68], node('widget.ImageView', 'more', [50, 18, 100, 66], 2, true))), [null, small], 'but it cannot belong to two');
});
test('screens are told apart, also in apps that do not name their parts', () => {
  const screen = (...parts) => signature('Main', parts.map(([type, id, text]) => ({ type, id, text, desc: '' })));
  const [home, settings, later] = [['Home', 'Welcome', '3 new'], ['Settings', 'Language', '3 new'], ['Home', 'Welcome', '4 new']].map((l) => screen(['FrameLayout', 'content', ''], ...l.map((t) => ['View', '', t]))); // Flutter, Compose
  assert.notEqual(home, settings); assert.equal(home, later, 'numbers may change');
  const named = (t) => screen(['TextView', 'title', t], ['Button', 'buy', 'Buy'], ['ImageView', 'photo', '']); assert.equal(named('Red shoes'), named('Hat'), 'one product page is like the next');
});
test('answers of the real Android 8, 11 and 16 are read correctly', () => {
  // Recorded with the practice apps in Google's emulator.
  const real = (name) => fs.readFileSync(path.join(__dirname, 'phone-samples', name), 'utf8'), found = (ui) => checkScreen(ui, 1, [360, 720]).map((i) => `${i.title}: ${i.detail}`);
  assert.deepEqual(readCrashes(real('android-11-crash.log'), 'com.demo.shop').map((c) => `${c.title} | ${c.text}`), ['App crashes: NullPointerException | Attempt to get length of null array at com.demo.shop.Main.onClick(Main.java:35)']);
  const start = readScreen(real('android-11-start.xml')), email = start.find((n) => n.id === 'email');
  assert.deepEqual([email.text, email.field, email.maybeHint, start.find((n) => n.id === 'password').password], ['Email', true, true, true]);
  assert.deepEqual(found(start), ['Buttons without a name: menu', 'Input fields without a label: password', 'Buttons are too small to tap safely: menu (24 x 24 dp)']);
  assert.deepEqual(underBars(start, [{ top: true, box: [0, 0, 360, 24] }, { top: false, box: [0, 672, 360, 720] }]), []);
  assert.deepEqual(underBars(readScreen(real('android-16-title-under-bar.xml')), []), ['Shop (under the title bar)']);
  const rows = readScreen(real('android-16-row-behind-bar.xml')); // the last row has a text, but it is behind the bar of the phone, so Android leaves it out
  assert.equal(rows.filter((n) => n.id === 'row' && !called(n).includes(' ') && called(n) === 'row').length, 1); assert.deepEqual(found(rows), []);
  // The lowest row lies half behind the buttons of the phone. A tap in its middle would press "Home".
  const low = rows.find((n) => called(n) === 'row'), keys = { box: [0, 672, 360, 720] };
  assert.deepEqual([aim(low)[1] > 672, aim(low, [keys])[1] < 672, aim(low, [{ box: [0, 600, 360, 720] }])], [true, true, null]);
  const title = readScreen(real('android-16-title-under-bar.xml')).find((n) => n.id === 'title'); // the title bar ends at 56 and is drawn later, so it lies on top
  assert.deepEqual([aim({ ...title, box: [32, 10, 328, 50] }), aim({ ...title, box: [32, 10, 328, 70] })], [null, [180, 58]]);
  const [normal, large] = ['normal', 'large'].map((x) => readScreen(real(`android-8-${x}-text.xml`)));
  assert.deepEqual([tooLarge(normal, large), tooLarge(normal, normal)], [['"Terms and conditions" (cut off)'], []]);
  assert.deepEqual(tooLarge(...['normal', 'large'].map((x) => readScreen(real(`android-16-${x}-text.xml`)))), [], 'a text that just fits is not cut off');
  assert.deepEqual(readScreen(real('android-8-menu.xml')).filter((n) => n.tap).map(called), ['Create new list', 'Share', 'Delete list', 'About', 'Settings'], 'rows of a menu can be tapped, although Android does not say so');
  assert.equal(readScreen(real('android-8-quotation-marks.xml')).find((n) => n.id === 'email').text, 'say "hi" & <b>');
  assert.ok(readScreen(real('android-8-other-program-frozen.xml')).some((n) => n.id === 'aerr_wait'));
});

const PEOPLE = 'test: Log in\nfill Email with bo@example.com\nfill Password with abc\nclick Log in\nexpect text Welcome bo@example.com\ntest: Look at a hat\nclick Products\nclick Hat\nexpect text 20 euros';
const only = { only: ['personas'] }, ends = (r) => Object.fromEntries(r.personas.people.map((p) => [p.id, p.results.map((c) => c.state)]));
test('personas in a clean app: everybody arrives, nothing is reported, and the phone gets everything back', async () => {
  const r = await phone('clean', { ...only, mode: 'emulator', flows: PEOPLE });
  assert.equal(onPhone(r), ''); assert.deepEqual(ends(r), { newcomer: ['reached', 'reached'], impatient: ['reached', 'reached'], older: ['reached', 'reached'], blind: ['reached', 'reached'], careless: ['reached', 'skipped'], abroad: ['reached', 'reached'] }, JSON.stringify(r.personas));
  const { phone: p } = r;
  assert.deepEqual([p.set['system font_scale'], p.zone, p.net, p.installed], ['1.0', 'Europe/Berlin', 'full', false]);
});
test('personas in a buggy app: double screens, lost text, silence after a mistake, buttons without a name', async () => {
  const r = await phone('buggy', { ...only, flows: `${PEOPLE}\ntest: Menu\nclick login\nclick stock` });
  has(r, /personas: A double tap opens the same screen twice Impatient person, "Look at a hat", At "click Products"/, /Typed text is lost after leaving the app for a while Older person, "Log in", Empty again: Email, Password/, /Login works with a wrong password Careless person/, /spoken names alone Blind person, "Log in", at "fill Password/);
  const away = proofOf(r, /Typed text is lost after leaving/), wrong = proofOf(r, /Login works with a wrong password/), stuck = proofOf(r, /spoken names alone/);
  assert.deepEqual([away.marks, away.see], [[[16, 80, 328, 50], [16, 140, 328, 50]], 'Typed text is lost. Empty again: Email, Password']); assert.match(away.steps[2], /^Leave the app before the last step/);
  assert.deepEqual(wrong.steps.slice(2), ['Type bo@example.com into "Email"', 'Type a wrong password into "Password"', 'Tap "Log in"']); assert.ok(wrong.picture);
  assert.deepEqual([stuck.steps.slice(2), stuck.see], [['Switch on TalkBack, the screen reader of Android', 'Type bo@example.com into "Email"', 'Type •••• into "Password"'], '"Password" was not found on the screen']); assert.ok(fs.existsSync(path.join(r.dir, stuck.picture)));
  has(await phone('buggy', { ...only, mode: 'login', personas: ['careless'], flows: PEOPLE.split('\ntest')[0] }), /A mistake gets no message Careless person, "Log in", After a wrong password/);
  assert.match(r.personas.people[1].results[1].notes.join(), /only on an emulator/);
});
test('personas without journeys look for screens, and a phone that keeps its time zone is explained', async () => {
  const r = await phone('clean', { only: ['clicking', 'personas'], mode: 'no-zone', personas: ['abroad', 'blind'] });
  assert.ok(r.personas?.auto, r.note('personas')); assert.ok(r.personas.goals.includes('Find "Products"'), r.personas.goals.join());
  assert.deepEqual(new Set(ends(r).blind), new Set(['reached'])); assert.match(r.personas.people.find((p) => p.id === 'abroad').results[0].why, /does not allow another time zone/);
  assert.equal(onPhone(r), '');
});
test('personas with a login: the newcomer has no account, one wrong password is refused', async () => {
  const r = await phone('clean', { ...only, mode: 'login', login: 'fill Email with bo@example.com\nfill Password with abc\nclick Log in\nexpect text Welcome', flows: 'test: Hat\npress back\nclick Products\nclick Hat\nexpect text 20 euros', personas: ['newcomer', 'careless', 'older'] });
  assert.equal(onPhone(r), '');
  assert.deepEqual(r.personas.people[0].results.map((c) => c.why), ['Has no account', 'Needs an account']); assert.equal(r.personas.people[1].results[0].state, 'reached');
});
test('when Android itself crashes, the app is not blamed, and the report says what is missing', async () => {
  for (const mode of ['android-down', 'android-restart']) { // the system stays away, or it comes back and has closed every app
    const r = await phone('clean', { mode }), of = (id) => { const { ran, blocked } = r.methods.find((m) => m.id === id); return [ran, blocked]; };
    assert.equal(onPhone(r), '', mode); assert.match(r.note('monkey'), /^Not finished\. Android itself stopped working on the phone, while tapping "Products" on Main\. Restart the phone, then test again$/);
    assert.deepEqual([of('monkey'), of('start'), of('security')], [[false, true], [true, undefined], [true, undefined]]); assert.equal(r.opened, true);
  }
  const r = await phone('buggy', { mode: 'android-late', only: ['start', 'clicking'] }); // what was found before that is true all the same
  has(r, /App crashes: NullPointerException While tapping "menu" on Main/); assert.match(r.note('clicking'), /^Not complete\. Android itself stopped working/);
});
test('a phone that is still starting is not the fault of the app', async () => {
  await assert.rejects(phone('clean', { mode: 'booting' }), /The phone is still starting\. Wait until you see its start screen/);
  const [a, b] = [await phone('clean', { only: ['start'], mode: 'starting' }), await phone('clean', { only: ['start'], mode: 'starting-long' })];
  assert.match(a.note('start'), /^Started on/); assert.equal(onPhone(b), ''); assert.match(b.note('start'), /still starting/); assert.equal(b.methods.find((m) => m.id === 'start').blocked, true);
});
