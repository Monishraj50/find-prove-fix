// The settings of a run are kept with its report, so that "Test again" can fill them in. Passwords and keys are never written down.
const KEPT = ['quick', 'again', 'authorized', 'only', 'skip', 'maxPages', 'minutes', 'devices', 'browsers', 'personas', 'ownPersonas', 'login', 'flows', 'api', 'openapi', 'load', 'stress', 'sample'];
/** Fields for something that nobody else may know. */
const PRIVATE = /pass|secret|token|\bpin\b|cvv|cvc|card|kennwort|contraseña|senha|wachtwoord|parola/i;
const GAP = '???', HIDE = '••••'; // a password that was left out: in the settings, and in the steps that the report shows
const own = (value) => /\$[A-Z_][A-Z0-9_]*/.test(value); // $SHOP_PASSWORD is only a name, so it can stay

const LEAVE_OUT = {
  steps: (text) => text.replace(/^(\s*fill\s+(.+?)\s+with\s+)(\S.*)$/gim, (line, start, field, value) => (PRIVATE.test(field) && !own(value) ? start + GAP : line)),
  calls: (text) => text.replace(/^(\s*header\s+([\w-]+):\s*)(\S.*)$/gim, (line, start, name, value) => (/auth|key|token|cookie|secret|pass|session/i.test(name) && !own(value) ? start + GAP : line))
    .replace(/("((?:[^"\\]|\\.)*)"\s*:\s*)("(?:[^"\\]|\\.)*"|-?\d[\d.]*)/g, (all, start, name, value) => (PRIVATE.test(name) && !own(value) ? `${start}"${GAP}"` : all)),
};
/** What the report keeps. */
function keep(opts) {
  const kept = {};
  for (const name of KEPT) { const v = opts[name]; if (v !== undefined && v !== null && v !== '') kept[name] = v; }
  for (const name of ['login', 'flows']) if (kept[name]) kept[name] = LEAVE_OUT.steps(kept[name]);
  if (kept.api) kept.api = LEAVE_OUT.calls(kept.api);
  return kept;
}
/** A gap must be filled before the next run. */
const refuseGap = (value, where) => { if (value.includes(GAP) || value.includes(HIDE)) throw new Error(`${where}: write the password again. It is not kept with the report`); };

module.exports = { keep, refuseGap, PRIVATE, HIDE, GAP };
