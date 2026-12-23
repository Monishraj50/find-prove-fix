// Keys that must never ship inside a page, a script or an app.
const { issue } = require('./util');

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

/** Findings for one file. The full secret is never written to a report. */
function findSecrets(method, text, where) {
  const found = new Map();
  for (const [severity, name, re] of SECRETS)
    for (const m of text.matchAll(re)) if (!/EXAMPLE/.test(m[0])) // the well-known sample keys from Amazon's instructions
      found.set(name + m[0], issue(method, severity, `Secret in the code: ${name}`, `${mask(m[0])} in ${where}`, 'Remove it, keep it on the server, and replace the key because it may already be known.'));
  return [...found.values()];
}
module.exports = { findSecrets };
