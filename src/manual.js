// Tests that need a person. No program can judge these honestly, so the report gives a short list to work through.
const WEB = [
  ['Usability test', 'Ask 3 to 5 people who do not know the site to do its most important task. Do not help. Note where they stop or go back.'],
  ['Acceptance test', 'Go through the list of requirements with the person who ordered the site, and tick off each one.'],
  ['Exploratory test', 'Use the site for 30 minutes without a plan. Go back in the middle of a form, open two tabs, click twice on Send.'],
  ['Screen reader', 'Do the main task with VoiceOver (Mac, iPhone) or NVDA (Windows) and without looking at the screen.'],
  ['Real phones', 'Open the site on one iPhone and one Android phone. Try the keyboard, swiping, turning the phone and the camera.'],
  ['Text, prices and law', 'Read the main pages aloud. Check facts, prices, translations, terms and the legal notice.'],
  ['Backup', 'Restore the last backup on a test server and check that the site works there.'],
  ['Penetration test', 'If the site has logins, payments or personal data, let a security expert try to break in before the launch. A program only finds known kinds of holes.'],
];
const APP = [
  ['Usability test', 'Ask 3 to 5 people who do not know the app to do its most important task. Do not help. Note where they stop.'],
  ['Acceptance test', 'Go through the list of requirements with the person who ordered the app, and tick off each one.'],
  ['Update test', 'Install the version from the store, log in, then install the new version over it. Everything must still be there.'],
  ['Interruptions', 'Take a call, lock the phone, switch apps and let the battery saver start while you use the main feature.'],
  ['Weak connection', 'Use the app in a lift, on a train and in flight mode, and switch between Wi-Fi and mobile data.'],
  ['Screen reader', 'Do the main task with TalkBack (Android) or VoiceOver (iPhone) and without looking at the screen.'],
  ['Battery and heat', 'Use the app for 30 minutes on a real phone. Check the battery use in the system settings.'],
  ['Penetration test', 'If the app handles money, health or other private data, let a security expert try to break in, also through its server.'],
  ['Notifications and links', 'Tap a push message and a web link while the app is open, in the background and closed.'],
];
const API = [
  ['Right results', 'Call the main functions with data that you know. Compare amounts, dates and texts with what they should be.'],
  ['Data of other users', 'Log in as one user and change the number in the address to ask for the data of another. The answer must be 403 or 404.'],
  ['Writing', 'Create, change and delete a record on a test server. Send the same request twice: there must be only one record.'],
  ['Too many requests', 'Send 100 requests in a few seconds with one key. The API should answer with 429, and stay fast for everybody else.'],
  ['Older programs', 'Use the oldest app or program that people still have with the new version of the API.'],
  ['Backup', 'Restore the last backup on a test server and check that the API works there.'],
  ['Penetration test', 'If the API handles money, health or other private data, let a security expert try to break in.'],
];

function manualChecks(kind, pages = []) {
  if (kind === 'api') return API.map(([name, how]) => ({ name, how }));
  if (kind !== 'web') return APP.map(([name, how]) => ({ name, how }));
  const text = pages.flatMap((p) => p.dom?.texts || []).join(' '), forms = pages.flatMap((p) => p.dom?.forms || []), list = [...WEB];
  if (forms.some((f) => f.fields.some((x) => x.type === 'password'))) list.splice(3, 0, ['Login and access', 'Try a wrong password ten times: it should be slowed down. Reset a password. Log in as one user and change the number in the address to open the page of another user.']);
  if (/\b(cart|basket|checkout|add to bag|price|buy now)\b/i.test(text)) list.splice(3, 0, ['Payment', 'Buy something with the test card of your payment provider. Check the total, the confirmation email, a declined card and a refund.']);
  if (forms.some((f) => f.method === 'post')) list.splice(4, 0, ['Emails', 'Send each form once. Check that the emails arrive, look right on a phone and do not land in spam.']);
  return list.map(([name, how]) => ({ name, how }));
}
module.exports = { manualChecks };
