// What the tester must never do on its own: log out, buy, send or delete.
const RISKY_LABEL = /\b(delete|remove|erase|pay|buy|purchase|order|checkout|donate|log ?out|sign ?out|log ?off|unsubscribe|cancel|deactivate|send|publish|submit|confirm|transfer|withdraw|book now)\b/i;
const RISKY_ADDRESS = new RegExp([
  '/(log[-_]?(out|off)|sign[-_]?(out|off)|unsubscribe|deactivate)(?=[/?.#]|$)',
  '/(delete|remove|destroy|cancel)(?=[/?#]|$|[-_](account|user|item|profile|order))',
  '[?&][\\w-]*(action|act|do|op|cmd|task)=(log-?out|delete|del|remove|destroy|cancel|add|buy|clear|unsubscribe)\\b',
  '[?&](logout|delete|remove|del)(=|&|$)',
].join('|'), 'i');

const isRiskyAddress = (url) => { try { const u = new URL(url); return RISKY_ADDRESS.test(u.pathname + u.search + u.hash.replace(/^#!?/, '')); } catch { return false; } };

/** GraphQL sends its reading requests with POST as well, so those are recognised by their content. */
function onlyReads(request) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method())) return true;
  if (request.method() !== 'POST') return false;
  try {
    const body = JSON.parse(request.postData()), calls = Array.isArray(body) ? body : [body];
    return calls.length > 0 && calls.every((c) => typeof c.query === 'string' && /^\s*(#.*\n\s*)*(query\b|\{|fragment\b)/.test(c.query) && !/\bmutation\b/.test(c.query));
  } catch { return false; }
}

module.exports = { RISKY_LABEL, isRiskyAddress, onlyReads };
