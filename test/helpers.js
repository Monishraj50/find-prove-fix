// Small local websites for the tests. Every check needs two kinds of test:
// it must find a planted problem, and it must stay silent on a clean page.
const http = require('http');
const https = require('https');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('node:assert');
const { execFileSync, spawn } = require('child_process');
const { runTest } = require('../src/web');

// Tests never leave this computer: every other address goes to a proxy that does not exist.
process.env.QA_PROXY = 'http://127.0.0.1:9';

const SAFE = {
  'content-security-policy': "default-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'strict-origin-when-cross-origin',
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function html(body, { title = 'Good page', head = '', lang = 'en', desc = 'A page used in the tests' } = {}) {
  return `<!DOCTYPE html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="${desc}"><link rel="canonical" href="/"><title>${title}</title>${head}</head><body><main><h1>${title}</h1>${body}</main></body></html>`;
}
const good = (body = '<p>Hello</p>', opts) => ({ headers: SAFE, body: html(body, opts) });

let cert;
function selfSigned() {
  if (cert) return cert;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-cert-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '5', '-subj', '/CN=localhost', '-keyout', dir + '/k', '-out', dir + '/c'], { stdio: 'ignore' });
  cert = { key: fs.readFileSync(dir + '/k'), cert: fs.readFileSync(dir + '/c') };
  fs.rmSync(dir, { recursive: true });
  return cert;
}

/** routes: path -> html string | { status, type, headers, body, delay } | (req, res) => one of those. '*' catches the rest. */
async function serve(routes, { tls = false } = {}) {
  const hits = [];
  const handler = async (req, res) => {
    hits.push(`${req.method} ${req.url}`);
    const p = req.url.split('?')[0];
    let r = p in routes ? routes[p] : routes['*'];
    if (typeof r === 'function') r = await r(req, res);
    if (res.writableEnded || res.destroyed) return;
    if (r === undefined) r = p === '/favicon.ico' ? { type: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' } : { status: 404, headers: SAFE, body: html('<p>Nothing here</p>', { title: 'Not found' }) };
    if (typeof r === 'string') r = { body: r };
    if (r.delay) await wait(r.delay);
    res.writeHead(r.status || 200, { 'content-type': r.type || 'text/html; charset=utf-8', ...r.headers });
    res.end(req.method === 'HEAD' ? undefined : r.body);
  };
  const server = tls ? https.createServer(selfSigned(), handler) : http.createServer(handler);
  await new Promise((f) => server.listen(0, '127.0.0.1', f));
  return {
    url: `${tls ? 'https' : 'http'}://localhost:${server.address().port}`, hits,
    close: () => new Promise((f) => { server.close(f); server.closeAllConnections(); }),
  };
}

/** The proof of the first problem with these words: { code, log, steps, see, picture ... }. */
const proofOf = (r, re) => { const [i] = find(r, re); assert.ok(i, `expected ${re}, got:\n${show(find(r, /./))}`); assert.ok(r.proofs[i.proof], `no proof for ${i.title}`); return r.proofs[i.proof]; };
/** The marked lines of a proof as [file, line, text]. */
const markedIn = (p) => (p.code || []).flatMap((c) => c.lines.filter(([, , wrong]) => wrong).map(([n, text]) => [c.name, n, text.trim()]));
/** Problems without anything that a developer can look at. */
const unproven = (r) => find(r, /./).filter((i) => !['code', 'log', 'picture'].some((k) => r.proofs[i.proof]?.[k])).map((i) => i.title);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'qa-test-'));

// A fast base set for tests that look at one page only. Tests of other methods name them with "only".
const BASE = ['functional', 'links', 'content', 'forms', 'api', 'errors', 'speed', 'accessibility', 'security', 'seo'];

/** Serves the routes, runs the tester on them and returns its report. */
async function check(routes, run = {}, { tls, start = '/', keep } = {}) {
  const site = await serve(routes, { tls });
  const dir = keep || tmp();
  try {
    const { report } = await runTest(site.url + start, { only: BASE, devices: ['desktop'], browsers: [], maxPages: 10, seed: 1, again: false, ...run, outDir: path.join(dir, String(Date.now())) });
    report.hits = site.hits;
    return report;
  } finally {
    await site.close();
    if (!keep) fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** Starts the dashboard on its own port and with its own folder of reports. */
async function dashboard(use) {
  const port = 3900 + Math.floor(Math.random() * 90), dir = tmp(), base = `http://localhost:${port}`;
  const program = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: port, QA_REPORTS: dir, DEMO_PORT: 0, ADB_PATH: path.join(__dirname, 'fake-adb.js'), FAKE_PHONE: path.join(dir, '..', path.basename(dir) + '-phone') } });
  const get = async (p, o) => { const r = await fetch(base + p, o); return { status: r.status, type: r.headers.get('content-type'), text: await r.text(), get json() { return JSON.parse(this.text); } }; };
  const post = (p, b) => get(p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
  const events = async (id) => (await get(`/api/tests/${id}/events`)).text.trim().split('\n\n').map((e) => JSON.parse(e.slice(e.indexOf('data: ') + 6)));
  try {
    for (let i = 0; i < 60 && !(await fetch(base).catch(() => 0)); i++) await wait(100);
    await use({ port, base, dir, get, post, events, send: async (file, name = path.basename(file)) => get(`/api/files?name=${encodeURIComponent(name)}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: fs.readFileSync(file) }) });
  } finally { program.kill('SIGTERM'); await new Promise((r) => { program.on('close', r); setTimeout(r, 3000); }); fs.rmSync(dir, { recursive: true, force: true }); }
}

/** Findings whose "method: title detail" matches. */
const find = (r, re) => r.pages.flatMap((p) => p.issues.map((i) => ({ ...i, page: p.url }))).filter((i) => re.test(`${i.method}: ${i.title} ${i.detail}`));
const show = (list) => list.map((i) => `${i.severity} ${i.method}: ${i.title} | ${String(i.detail).slice(0, 160)} (${i.page})`).join('\n');
const has = (r, ...patterns) => { for (const re of patterns) assert.ok(find(r, re).length, `expected ${re}, got:\n${show(find(r, /./))}`); };
const none = (r, ...patterns) => { for (const re of patterns) assert.equal(show(find(r, re)), ''); };
/** Everything except notes, which are hints and not problems. */
const problems = (r) => show(find(r, /./).filter((i) => i.severity !== 'info'));

module.exports = { SAFE, BASE, html, good, serve, check, find, show, has, none, problems, tmp, proofOf, markedIn, unproven, wait, dashboard };
