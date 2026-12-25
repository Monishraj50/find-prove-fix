// How to see a problem with your own eyes: short steps for a person, and what they will see.
// A check can hand over its own steps: did (after the page is open) and see. The rest is known from the kind of test.
const DEVICES = require('./devices');
const { HIDE } = require('./settings');

const TOOLS = 'Open the developer tools (F12)', NETWORK = `${TOOLS}, tab Network, and load the page again`, SOURCE = 'Show the source of the page (Ctrl + U)', HEADERS = `${TOOLS}, tab Network, load the page again and click its first entry`;
const SCREENS = { Tablet: 'a tablet', 'iPhone size': 'an iPhone', 'Small Android': 'a small Android phone', 'Phone sideways': 'a phone that is turned sideways' };
const LOOK = { zoom: ['Make the window 1280 pixels wide and zoom to 400%'], spread: ['Set lines and letters further apart, as people with dyslexia do (WCAG 1.4.12 names the values)'], long: ['Make the texts longer, as a translation would'], mirror: [`${TOOLS} and write dir="rtl" into the <html> tag`] };
/** What to do on a page when the check did not say it itself. */
const USUAL = {
  functional: [`${TOOLS}, tab Console and tab Network, and load the page again`], security: [HEADERS], speed: [`${TOOLS}, tab Performance, and record while the page loads`], privacy: [`${TOOLS}, tab Network`], api: [NETWORK], accessibility: [SOURCE], seo: [SOURCE], memory: [`${TOOLS}, tab Memory`],
};
const SAME = 'Run the same test again', SAID = { load: SAME, stress: SAME };

/** A step of a written journey in plain words. finger: it is done on a phone. */
function sentence({ action, target, value, secret, line }, finger) {
  const text = secret ? HIDE : /\s/.test(value) ? `"${value}"` : value, said = {
    open: `Open ${target}`, fill: value === '' ? `Leave "${target}" empty` : `Type ${text} into "${target}"`, choose: `Choose "${target}" in "${value}"`, check: `Tick "${target}"`, uncheck: `Take away the tick from "${target}"`,
    click: `${finger ? 'Tap' : 'Click'} "${target}"`, press: finger && /^back$/i.test(target) ? 'Go back' : `Press ${target}`, wait: `Wait ${target} ${target === '1' ? 'second' : 'seconds'}`,
    text: `Look for the text "${target}"`, noText: `Check that the text "${target}" is not there`, url: `Check that the address contains ${target}`, title: `Check that the title contains "${target}"`,
  };
  return said[action] || line[0].toUpperCase() + line.slice(1);
}

function web(r, page, i) {
  const f = i.proof || {}, url = f.page || page.url, steps = [], screen = Object.values(DEVICES).find((d) => d.name === i.device), size = screen?.options.viewport;
  if (SAID[i.method]) return { steps: [SAID[i.method]], see: f.see };
  if (f.send) return { steps: [`Send this request, for example with the command below: ${f.send}`], see: f.see };
  if (f.login || f.people || i.method === 'journeys') return { steps: [...(f.login ? [] : [`Open ${r.finalUrl || r.pages[0].url}`]), ...(f.did || [])], see: f.see };
  if (r.login?.passed && !f.fresh && !r.onlyApi) steps.push('Log in, as in your login steps');
  if (f.region) steps.push(`Set the browser to the ${f.region}`);
  if (size) steps.push(`Use ${SCREENS[i.device] || 'this kind of screen'}, or make the window ${size.width} pixels wide and ${size.height} high`);
  steps.push(f.fresh ? `Open ${url} in a private window${r.login ? ', without logging in' : ''}` : `Open ${url}${i.device && !size ? ` in ${/safari/i.test(i.device) ? 'Safari' : i.device}` : ''}`);
  if (f.console) steps.push(`${TOOLS}, tab Console`);
  steps.push(...(LOOK[f.scene] || []));
  if (i.method === 'accessibility' && f.marks?.length) f.did ||= ['Click the marked place with the right mouse button and choose "Inspect"'];
  const own = f.did || f.scene || size || f.region || f.page || (f.picture && !/^(functional|security|api|accessibility)$/.test(i.method)) ? [] : USUAL[i.method] || [];
  return { steps: [...steps, ...own, ...(f.did || [])], see: f.see };
}
// How to look into an app file. The program for Android is free and runs on every computer.
const INSIDE = { android: 'Open the app file in Android Studio, menu Build, Analyze APK', ios: 'Make a copy of the app file, let its name end in .zip and open it' };
/** An app: on a phone it is installed and opened, and then comes what was done. A finding in the file has a place in the file. */
function app(r, page, i) {
  const f = i.proof || {}, inside = [].concat(f.code || []).find((c) => c?.open)?.open;
  if (f.phone) return { steps: f.did ? [`Install the app on ${f.phone}`, ...(f.closed ? [] : ['Open it']), ...f.did] : [], see: f.see }; // closed: something is done before it is opened
  return { steps: f.did || (inside ? [INSIDE[r.kind], `Look at ${inside}`] : (f.log || []).some(([name]) => name === 'Command') ? [`${r.kind === 'ios' ? 'On a Mac, open' : 'Open'} a terminal in the folder with the app file`, 'Run the command from the technical details'] : []), see: f.see };
}
/** Source code: a command to run, or the line to look at. */
function code(r, page, i) {
  const f = i.proof || {}, first = [].concat(f.code || []).filter(Boolean)[0], line = first?.lines.find(([, , wrong]) => wrong)?.[0];
  return { steps: f.did || (first ? [`Open ${first.name}${line ? ` and go to line ${line}` : ''}`] : []), see: f.see };
}

/** A hint, such as a check that could not finish, is no mistake of the product. There is nothing to see again. */
const stepsOf = (r, page, i) => (!i.proof?.hint && { web, android: app, ios: app, code }[r.kind]?.(r, page, i)) || { steps: [] };
module.exports = { stepsOf, sentence, NETWORK };
