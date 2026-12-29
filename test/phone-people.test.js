// The tests on a connected phone, with a pretend phone: personas, and what happens when Android itself stops working.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { has, proofOf } = require('./helpers');
const { phone, onPhone } = require('./pretend-phone');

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
