// The proof of a problem: what a developer needs to see it with their own eyes and to start at once.
// A check hands over what it knows as the last part of issue(...), all of it is optional:
//   at     places on the page (web/pictures.js finds them and takes the picture)     scene  how the page must look for the picture
//   code   lines of code or of an answer, with the wrong one marked, or a list of them log    [[name, text]]: error, request, measured value ...
//   did    what to do after opening the page, in plain sentences                     see    what happens then
//   hint   it is no mistake of the product, so there are no steps
// In the report it is { picture, size, marks, edge, url, code: [{ name, lines: [[number, text, marked]] }], log, steps, see }. url: the page in the picture, when it is another one.
// edge: how far the screen goes in a picture that is wider than it. Below zero the page goes on to the left, as Arabic pages do, and the screen begins there.
const { stepsOf } = require('./steps');
const { hide } = require('./secrets');

const SHOWN = 3; // so many places of one problem get a proof. More of them would only repeat it
const LINES = 24; // of code in one block
const WIDE = 150; // letters of a line that are shown
const keyOf = (i) => `${i.method}|${i.severity}|${i.title}`;

const cut = (text, max) => { const t = String(text ?? '').trim(); return t.length > max ? `${t.slice(0, max)} …` : t; };

/** A long line around the place that matters. */
function window_(line, column) {
  const text = line.replace(/\t/g, '  ').trimEnd();
  if (text.length <= WIDE) return text;
  const from = column > WIDE * 0.6 ? Math.max(0, column - WIDE / 2) : 0;
  return `${from ? '… ' : ''}${text.slice(from, from + WIDE)}${from + WIDE < text.length ? ' …' : ''}`;
}
/**
 * The lines around a place in a text, with this place marked. at: the number of the line (from 1), or words to look for.
 * Returns undefined when the place is not there, so it can be handed on as it is.
 */
function excerpt(name, text, at, { column = 0, around = 3 } = {}) {
  const all = String(text ?? '').split(/\r?\n/);
  const n = typeof at === 'number' ? at : all.findIndex((l) => at && l.includes(at)) + 1;
  if (!(n >= 1 && n <= all.length)) return undefined;
  const place = typeof at === 'number' ? column : all[n - 1].indexOf(at) + at.length / 2;
  const from = Math.max(1, n - around), lines = hide(all.slice(from - 1, n + around).join('\n')).split('\n'), indent = Math.min(...lines.filter((l) => l.trim()).map((l) => l.match(/^[ ]*/)[0].length), 40);
  return { name: cut(name, 120), lines: lines.map((l, i) => { const shown = window_(l.slice(Number.isFinite(indent) ? indent : 0), from + i === n ? place - indent : 0); return from + i === n ? [from + i, shown, 1] : [from + i, shown]; }) };
}
/** The first of these words that is in the text. */
const lineWith = (name, text, words, more) => words.map((w) => w && excerpt(name, text, w, more)).find(Boolean);

const HEADERS = ['location', 'content-type', 'content-encoding', 'cache-control', 'server', 'x-powered-by', 'set-cookie', 'content-security-policy', 'x-frame-options', 'x-content-type-options', 'strict-transport-security', 'referrer-policy', 'x-robots-tag', 'access-control-allow-origin', 'access-control-allow-credentials', 'retry-after'];
const TEXT = /text|json|xml|javascript|graphql|message|^$/;
/** The answer of a server. missing: headers that should be there. wrong: headers with a wrong value. find: words in the body that are the problem. Values of cookies stay secret. */
function answer(address, status, headers = {}, { missing = [], wrong = [], body = '', find } = {}) {
  const shown = HEADERS.filter((h) => headers[h] !== undefined || wrong.includes(h)), lines = [['', `HTTP ${status}`, ...(wrong.includes('status') ? [1] : [])]];
  for (const h of shown) for (const v of String(headers[h] ?? '').split('\n')) lines.push(['', cut(`${h}: ${h === 'set-cookie' ? v.replace(/=[^;]*/, '=••••') : v}`, WIDE), ...(wrong.includes(h) ? [1] : [])]);
  for (const h of missing) lines.push(['', `${h}: (missing)`, 1]);
  if (body.trim() && TEXT.test(headers['content-type'] || '')) lines.push(['', ''], ...((find && excerpt('', body, find, { around: 2 })?.lines.map(([, ...l]) => ['', ...l])) || hide(body.trim()).split(/\r?\n/).slice(0, 8).map((l) => ['', window_(l, 0)])));
  return { name: cut(`Answer of ${address}`, 120), lines };
}
/** The same for an answer that is still at hand, together with a command that asks again. asked: method, headers and body of the question. */
async function answered(r, asked = {}, marks = {}) {
  const { method = r.request?.().method() || 'GET', body = r.request?.().postData?.() || undefined } = asked;
  return { code: answer(`${method} ${r.url()}`, r.status(), r.headers(), { wrong: r.status() >= 400 ? ['status'] : [], body: await r.text().catch(() => ''), ...marks }), log: [['Command', command(r.url(), { ...asked, method, body })]] };
}
/** A command that asks the same again. $NAME stands for a key that is not written down. */
const command = (address, { method = 'GET', headers = {}, body, only } = {}) => `curl ${only ? '-sI ' : '-i '}${method === 'GET' ? '' : `-X ${method} `}${Object.entries(headers).map(([k, v]) => `-H '${k}: ${v}' `).join('')}${body ? `-d '${cut(typeof body === 'string' ? body : JSON.stringify(body), 300).replace(/'/g, `'\\''`)}' ` : ''}'${address}'`;

/** Where an error happened: the first place in a file that is named in the text of an error. */
function placeIn(stack) {
  const m = String(stack || '').match(/((?:https?|file):\/\/[^\s()]+?):(\d+)(?::(\d+))?(?=[\s)]|$)/);
  return m && { url: m[1], line: +m[2], column: +(m[3] || 0) };
}

/**
 * Collects the proof of the first places of each problem in one list, r.proofs. A finding then holds only the number of its proof. The other places are listed with their words only.
 * secrets: Map from passwords and keys of this run to what is shown in their place (settings.js).
 */
function proofs(r, secrets = new Map()) {
  const bare = (u) => u.replace(/#.*$|\/$/, ''), count = new Map(), hidden = [...secrets].filter(([value]) => !r.target?.includes(value)); // the password "test" of test.my-shop.com would only break this address
  const own = r.settings?.guard && r.finalUrl && `'${new URL(r.finalUrl).origin}`, login = (line) => (own && /^curl /.test(line) && line.includes(own) && !/-H 'authorization:/i.test(line) ? line.replace('curl', 'curl -u name:password') : line); // on a protected server a command needs the login too
  const clean = (text) => hidden.reduce((t, [value, name]) => t.split(value).join(name), hide(text));
  r.proofs = [];
  for (const page of r.pages) for (const i of page.issues) {
    const key = keyOf(i) + (i.once ? ' once' : ''), n = count.get(key) || 0, { picture, url, size, marks, edge, code = [], log = [] } = i.proof || {}, blocks = [].concat(code).filter((c) => c?.lines.length).slice(0, SHOWN + 1);
    count.set(key, n + 1);
    const { steps, see } = n < SHOWN ? stepsOf(r, page, i) : {};
    delete i.proof;
    if (n >= SHOWN) continue;
    const proof = { ...(picture && { picture, size, marks, ...(edge && { edge }), ...(url && bare(url) !== bare(page.url) && { url: clean(url) }) }), ...(blocks.length && { code: blocks.map((c) => ({ name: clean(c.name), lines: c.lines.slice(0, LINES).map(([n, text, ...wrong]) => [n, clean(text), ...wrong]) })) }), ...(log.length && { log: log.filter(([, t]) => t).slice(0, 8).map(([name, t]) => [name, cut(login(clean(t)), 1200)]) }), ...(steps.length && { steps: steps.map(clean) }), ...(see && { see: clean(see) }) };
    if (Object.keys(proof).length) i.proof = r.proofs.push(proof) - 1;
  }
  return r;
}

module.exports = { excerpt, lineWith, answer, answered, command, placeIn, proofs, cut, keyOf, SHOWN };
