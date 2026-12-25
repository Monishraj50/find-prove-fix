// Keys that must never ship inside a page, a script or an app.
const { issue } = require('./util');
const { HIDE } = require('./settings');

// Google API keys (AIza…) are public by design, so they are a "check the restrictions" note, not a leak.
const SECRETS = [
  ['critical', 'AWS access key', /\bAKIA[0-9A-Z]{16}\b/g],
  ['critical', 'Private key', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----\s*[A-Za-z0-9+/=\\]{20}/g],
  ['critical', 'Stripe secret key', /\b[sr]k_live_[0-9a-zA-Z]{20,}/g],
  ['critical', 'GitHub token', /\bgh[pousr]_[A-Za-z0-9]{36,}\b/g],
  ['critical', 'Slack token', /\bxox[abprs]-[0-9]{8,}-[0-9A-Za-z-]{10,}/g],
  ['critical', 'OpenAI or Anthropic key', /\bsk-(?:proj-|ant-api\d\d-)[A-Za-z0-9_-]{32,}/g],
  ['critical', 'SendGrid key', /\bSG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}\b/g],
  ['major', 'Database address with password', /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^\s:@/'"<>{}$]+:[^\s:@/'"<>{}$]{3,}@[\w.-]+/g],
  ['info', 'Google API key: confirm that it is restricted', /\bAIza[0-9A-Za-z_-]{35}(?![0-9A-Za-z_-])/g],
];
const mask = (s) => (s.length > 12 ? `${s.slice(0, 6)}…${s.slice(-3)}` : '…').replace(/\s+/g, ' ');

// Something secret that is known only by its name: "token": "…" in data, ?key=… in an address, a login that is sent with a request.
const NAMED = [/("(?:[\w-]*(?:token|password|passwd|secret|api_?key)|session_?id|jwt)"\s*:\s*")([^"\n]{4,})/gi, /([?&](?:[\w-]*(?:token|password|passwd|secret|api_?key|signature)|key|sig|auth|session_?id)=)([^&\s'"#<>]{4,})/gi, /(\b(?:Bearer|Basic) )([\w.~+/=-]{8,})/g, /(\b)(eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]*)/g];
/** A text without its secrets. The number of lines stays the same. */
const hide = (text) => NAMED.reduce((t, re) => t.replace(re, (m, name, value) => (value.includes('…') ? m : name + HIDE)), known(String(text)));
// Here a key counts also when other letters stand directly before it, as in texts that a program has put together.
const ANYWHERE = SECRETS.map(([, , re]) => new RegExp(re.source.replace(/^\\b|\\b$/g, ''), 'g'));
const known = (text) => ANYWHERE.reduce((t, re) => t.replace(re, (m) => mask(m) + '\n'.repeat(m.split('\n').length - 1)), text.replace(/(-----BEGIN [A-Z ]*PRIVATE KEY-----)([\s\S]*?)(-----END|$)/g, (_, a, key, b) => a + key.replace(/[^\s"',;]+/g, '…') + b));

/** Findings for one file. The full secret is never written to a report. place(secret): better words for the place than a line of this file, for example the class that uses it. */
function findSecrets(method, text, where, place) {
  const { excerpt } = require('./proof'), found = new Map(); // here, because proof.js needs hide()
  for (const [severity, name, re] of SECRETS)
    for (const m of text.matchAll(re)) if (!/EXAMPLE/.test(m[0]) && !found.has(name + m[0])) { // the well-known sample keys from Amazon's instructions
      const before = text.lastIndexOf('\n', m.index), line = text.slice(0, m.index).split('\n').length;
      found.set(name + m[0], issue(method, severity, `Secret in the code: ${name}`, `${mask(m[0])} in ${where}`, 'Remove it, keep it on the server, and replace the key because it may already be known.', { code: place?.(m[0]) || around(where, text, m.index, m[0].length) || excerpt(where, text, line, { column: m.index - before - 1 }) }));
    }
  return [...found.values()];
}
/** The readable letters around a place in a file that is no text. Nothing, if the file is one. */
function around(where, text, at, length) {
  const near = text.slice(Math.max(0, at - 200), at + length + 200);
  if (!/[\0-\x08\x0e-\x1f]/.test(near)) return null;
  const before = text.slice(Math.max(0, at - 60), at).match(/[\x20-\x7e]*$/)[0], after = text.slice(at + length, at + length + 60).match(/^[\x20-\x7e]*/)[0];
  return { name: where, lines: [['', hide(before + text.slice(at, at + length) + after), 1]] };
}
module.exports = { findSecrets, hide, mask };
