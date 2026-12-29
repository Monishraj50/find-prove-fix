// The tests on a connected phone, with a pretend phone: what is found in a buggy app, and that a clean one stays clean.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { find, has, proofOf, markedIn, unproven } = require('./helpers');
const { JOURNEY, phone, onPhone } = require('./pretend-phone');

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
