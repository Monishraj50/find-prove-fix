// The settings of a run are kept with its report, so that "Test again" can fill them in. Passwords and keys are never written down.
const KEPT = ['product', 'quick', 'again', 'authorized', 'guard', 'only', 'skip', 'maxPages', 'minutes', 'devices', 'browsers', 'personas', 'ownPersonas', 'login', 'flows', 'api', 'openapi', 'load', 'stress', 'sample'];
/** Fields for something that nobody else may know. */
const PRIVATE = /pass|secret|token|\bpin\b|cvv|cvc|card|kennwort|contraseña|senha|wachtwoord|parola/i;
const LOGIN_HEADER = /auth|key|token|cookie|secret|pass|session/i;
const GAP = '???', HIDE = '••••'; // a password that was left out: in the settings, and in the steps that the report shows
const own = (value) => /\$[A-Z_][A-Z0-9_]*/.test(value); // $SHOP_PASSWORD is only a name, so it can stay
const onlyName = (value) => /^\$[A-Z_][A-Z0-9_]*$/.test(value.trim()); // in steps the name must stand alone. pa$SWORD is a password

/** A protected server asks for a name and a password before it shows anything. They stand in its address: https://name:password@test.example.com */
const GUARD = /^((?:[a-z][a-z\d+.-]*:)?\/\/)?((?:[^/?#]|\?\?\?)*)@/i;
/** An address without them. */
const bare = (address) => String(address || '').replace(GUARD, '$1');
/** What the report keeps of a login: nothing, because for some services the name is the key. Unless the password is only a name such as $SHOP_PASSWORD. */
const keptOf = (login) => (onlyName(login.slice(login.indexOf(':') + 1)) ? login : GAP);
const LOGINS = /(\bhttps?:\/\/)((?:[^\s/?#]|\?\?\?)+)@/gi, hideLogins = (text) => text.replace(LOGINS, (all, start, login) => `${start}${keptOf(login)}@`);

const LEAVE_OUT = {
  steps: (text) => hideLogins(text).replace(/^(\s*fill\s+(.+?)\s+with\s+)(\S.*)$/gim, (line, start, field, value) => (PRIVATE.test(field) && !onlyName(value) ? start + GAP : line)),
  calls: (text) => hideLogins(text).replace(/^(\s*header\s+([\w-]+):\s*)(\S.*)$/gim, (line, start, name, value) => (LOGIN_HEADER.test(name) && !own(value) ? start + GAP : line))
    .replace(/("((?:[^"\\]|\\.)*)"\s*:\s*)("(?:[^"\\]|\\.)*"|-?\d[\d.]*)/g, (all, start, name, value) => (PRIVATE.test(name) && !own(value) ? `${start}"${GAP}"` : all)),
};
/** A line of the API tests, as the report shows it. */
const shownCall = (line) => LEAVE_OUT.calls(line).split(GAP).join(HIDE);
/** What the report keeps. */
function keep(opts) {
  const kept = {};
  for (const name of KEPT) { const v = opts[name]; if (v !== undefined && v !== null && v !== '') kept[name] = v; }
  for (const name of ['login', 'flows']) if (kept[name]) kept[name] = LEAVE_OUT.steps(kept[name]);
  if (kept.api) kept.api = LEAVE_OUT.calls(kept.api);
  if (kept.openapi) kept.openapi = hideLogins(kept.openapi);
  return kept;
}
/** A gap must be filled before the next run. */
const refuseGap = (value, where) => { if (value.includes(GAP) || value.includes(HIDE)) throw new Error(`${where}: write the password again. It is not kept with the report`); };

/** Reads the login of an address: { username, password, origin, kept }, or null. */
function guardOf(address, env = {}, where = 'The address') {
  const text = String(address || '').match(GUARD)?.[2];
  if (!text) return null;
  refuseGap(text, where);
  const [username, password] = [text.split(':')[0], text.split(':').slice(1).join(':')].map((part) => {
    if (onlyName(part)) { const missing = part.slice(1); if (!env[missing]) throw Object.assign(new Error(`${where} uses ${part}, but this environment variable is not set`), { missing }); return env[missing]; }
    try { return decodeURIComponent(part); } catch { return part; } // a % that was not meant as a sign for something else
  });
  return { username, password, kept: keptOf(text) };
}
/** For an address that somebody wrote into a step or an API test: the address without its login, and the login for its server alone. */
function split(address, env, where) {
  const guard = /^https?:/i.test(address) && guardOf(address, env, where), target = guard ? bare(address) : address;
  return { target, door: guard ? { username: guard.username, password: guard.password, origin: new URL(target).origin } : undefined };
}
/** The logins for a browser. Everybody else who asks gets an empty one: without any, the page waits until somebody writes something into the window of the browser. */
const loginsFor = (door) => door && [...door, { username: '', password: '' }];

/** Everything secret in the settings of a run: a Map from the value to what the report shows in its place. */
function secretsOf({ login, flows, api, door, env = {} } = {}) {
  const found = new Map(), steps = [login, flows].join('\n'), calls = String(api || '');
  const add = (value, name = HIDE) => { for (const v of [value, encodeURIComponent(value), JSON.stringify(value).slice(1, -1)]) if (v.length > 3 && !found.has(v)) found.set(v, name); }; // shorter ones would also be found in the middle of other words
  for (const { username, password } of door || []) add(password.length > 3 ? password : /\d/.test(username) ? username : ''); // some services want a key as the name, with any password
  for (const [, name] of `${steps}\n${calls}`.matchAll(/\$([A-Z_][A-Z0-9_]*)/g)) if (name !== 'RANDOM' && env[name]) add(String(env[name]), `$${name}`);
  for (const [, field, value] of steps.matchAll(/^\s*fill\s+(.+?)\s+with\s+(\S.*)$/gim)) if (PRIVATE.test(field) && !onlyName(value)) add(value.trim());
  for (const [, name, value] of calls.matchAll(/^\s*header\s+([\w-]+):\s*(\S.*)$/gim)) if (LOGIN_HEADER.test(name) && !own(value)) { add(value.trim()); add(value.trim().split(/\s+/).pop()); }
  for (const [, name, value] of calls.matchAll(/"((?:[^"\\]|\\.)*)"\s*:\s*"((?:[^"\\]|\\.)*)"/g)) if (PRIVATE.test(name) && !own(value)) add(value);
  return new Map([...found].sort((a, b) => b[0].length - a[0].length));
}

module.exports = { keep, refuseGap, secretsOf, shownCall, guardOf, split, bare, loginsFor, PRIVATE, HIDE, GAP };
