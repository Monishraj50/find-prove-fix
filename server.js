// The dashboard: starts tests, shows their progress and keeps the reports. It works for this computer only.
const express = require('express');
const fs = require('fs');
const os = require('os');
const path = require('path');
const AdmZip = require('adm-zip');
const { fork, spawn } = require('child_process');
const { pipeline } = require('stream/promises');
const { GROUPS, METHODS } = require('./src/methods');
const { builtIn } = require('./src/personas');
const DEVICES = require('./src/devices');
const { TESTS, APP_FILE, withHome, reportsFolder } = require('./src/run');
const { markFine, unmarkFine, approveLook } = require('./src/finish');
const { listPhones } = require('./src/apps/adb');
const { renderPdf } = require('./src/report');
const { PRIVATE, bare } = require('./src/settings');
const { firstLine, inTime } = require('./src/util');
const { cover } = require('./public/view');

const PORT = Number(process.env.PORT) || 3000, REPORTS = reportsFolder(), MAX_FILE = 1e9;
const FILES = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-files-')); // apps that were sent to the dashboard
fs.mkdirSync(REPORTS, { recursive: true });
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const refuse = (res, status, error) => res.status(status).json({ error });
const LOST = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Not found - QA Tester</title><link rel="stylesheet" href="/style.css"></head>
<body><main class="stage"><div class="say"><h1>This page does not exist</h1><p>It may have been deleted. <a href="/">Go to the start page</a></p></div></main></body></html>`;

const app = express();
app.disable('x-powered-by');

// ---- Only pages of this dashboard may use it. Other websites that are open in the same browser may not. ----
const HERE = new Set(); // its own addresses, known as soon as it has a port
app.use((req, res, next) => {
  const from = req.headers.origin;
  if (!HERE.has(req.headers.host) || (from && !HERE.has(from.replace(/^http:\/\//, ''))) || /cross-site|same-site/.test(req.headers['sec-fetch-site'] || '') && !(req.method === 'GET' && req.headers['sec-fetch-mode'] === 'navigate')) return refuse(res, 403, 'The dashboard only answers to this computer');
  const inReport = req.path.startsWith('/reports/');
  res.set({
    'Content-Security-Policy': `default-src 'none'; script-src ${inReport ? "'unsafe-inline'" : "'self'"}; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; media-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
    'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'Cross-Origin-Resource-Policy': 'same-origin',
  });
  next();
});
app.use(express.static(path.join(__dirname, 'public'), { redirect: false }));
app.use('/reports', express.static(REPORTS, { redirect: false }));
app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }, express.json({ limit: '1mb' }));

// ---- What can be tested ----
app.get('/api/methods', (req, res) => res.json({ groups: GROUPS, methods: METHODS, screens: Object.entries(DEVICES).map(([id, d]) => ({ id, name: d.name })), browsers: [{ id: 'firefox', name: 'Firefox' }, { id: 'webkit', name: 'Safari engine' }], personas: { web: builtIn('web'), android: builtIn('android') }, private: PRIVATE.source }));
/** A small shop with planted mistakes, to see a report without a product of your own. It starts when somebody asks for it. */
let shop = null;
const openShop = () => (shop ||= new Promise((ready, fail) => {
  const p = fork(path.join(__dirname, 'demo-site', 'serve.js'), { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
  p.on('message', (port) => ready(`http://localhost:${port}`));
  p.on('exit', () => { shop = null; fail(new Error('The sample shop could not start')); });
}));
app.post('/api/sample', async (req, res) => {
  try { const text = (name) => fs.readFileSync(path.join(__dirname, 'demo-site', `${name}.txt`), 'utf8'); res.json({ target: await openShop(), login: text('login'), flows: text('journeys'), api: text('api') }); } catch (e) { refuse(res, 500, firstLine(e)); }
});
app.get('/api/phones', async (req, res) => { try { res.json({ phones: await listPhones() }); } catch (e) { res.json({ phones: [], why: firstLine(e) }); } });

// ---- Tests: one at a time, because speed and memory are only measured correctly on a quiet computer ----
const jobs = new Map(), line = [];
let current = null;
const tell = (job, event) => { job.events.push(event); for (const l of job.listeners) l.write(`id: ${job.events.length - 1}\ndata: ${JSON.stringify(event)}\n\n`); };
function end(job, event) {
  Object.assign(job, { status: event.phase, worker: null });
  if (event.phase !== 'done') fs.rmSync(job.outDir, { recursive: true, force: true }); // without a result there is no report
  tell(job, event);
  for (const l of job.listeners) l.end();
  job.listeners.clear();
  for (const old of [...jobs.values()].filter((j) => !/waiting|running/.test(j.status)).slice(0, -30)) jobs.delete(old.id);
}
function next() {
  if (current || !line.length) return;
  const job = current = line.shift();
  let last, trouble = '';
  job.status = 'running';
  job.worker = fork(path.join(__dirname, 'src', 'worker.js'), { stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
  job.worker.stderr.on('data', (d) => { trouble = (trouble + d).slice(-3000); });
  job.worker.on('message', (event) => { if (/^(done|error)$/.test(event.phase)) last = event; else tell(job, event); });
  job.worker.on('error', (e) => { trouble += e.message; });
  job.worker.on('close', () => {
    current = null;
    end(job, job.stopped ? { phase: 'stopped', message: 'The test was stopped' } : last || { phase: 'error', message: `The test ended unexpectedly. ${trouble.match(/^\w*Error: .*$/m)?.[0] || ''}`.trim() });
    next();
  });
  job.worker.send({ kind: job.kind, target: job.target, opts: { ...job.opts, outDir: job.outDir } });
}

/** Takes over only known settings of the right type. The tests check their values. */
const SETTINGS = { product: 'string', sample: 'boolean', quick: 'boolean', again: 'boolean', authorized: 'boolean', replace: 'boolean', maxPages: 'number', minutes: 'number', seed: 'number', login: 'string', flows: 'string', ownPersonas: 'string', api: 'string', openapi: 'string', phone: 'string', only: 'list', skip: 'list', devices: 'list', browsers: 'list', personas: 'list', load: 'object', stress: 'object' };
function settings(body) {
  const opts = {};
  for (const [name, type] of Object.entries(SETTINGS)) {
    const v = body[name];
    if (v === undefined || v === null || v === '') continue;
    const fits = type === 'list' ? Array.isArray(v) && v.every((x) => typeof x === 'string') : type === 'object' ? typeof v === 'object' && !Array.isArray(v) : typeof v === type;
    if (!fits) throw new Error(`The setting "${name}" is not understood`);
    opts[name] = v;
  }
  return opts;
}
app.post('/api/tests', async (req, res) => {
  const { kind = 'web', target } = req.body || {};
  try {
    if (!TESTS[kind]) throw new Error('Choose a website, an app or source code');
    if (typeof target !== 'string' || !target.trim()) throw new Error({ web: 'Enter the address of the website or API', app: 'Choose an app file', code: 'Enter the folder of the project' }[kind]);
    const opts = settings(req.body);
    let where = target.trim(), name = kind === 'web' ? bare(where) : where;
    if (kind === 'app') { const f = files.get(where); if (!f) throw new Error('The file is no longer here. Choose it again'); where = f.path; opts.name = name = f.name; }
    if (kind === 'code') where = withHome(where);
    await TESTS[kind].check(where, { ...opts, env: process.env });
    const id = newId(), job = { id, kind, name, target: where, opts, outDir: path.join(REPORTS, id), status: 'waiting', events: [], listeners: new Set() };
    jobs.set(id, job);
    line.push(job);
    tell(job, { ...(current ? { phase: 'waiting', message: `Waiting for ${line.length === 1 ? 'the running test' : `${line.length} other tests`}. Only one runs at a time, so that speed is measured correctly` } : { phase: 'start', message: 'Starting' }), percent: 0, kind, name });
    next();
    return res.json({ id });
  } catch (e) { return refuse(res, 400, firstLine(e)); }
});
app.get('/api/tests', (req, res) => res.json([...jobs.values()].filter((j) => /waiting|running/.test(j.status)).map(({ id, kind, name, status, events }) => ({ id, kind, name, status, percent: events.at(-1)?.percent || 0 }))));
app.get('/api/tests/:id/events', (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) return refuse(res, 404, 'This test does not exist');
  res.set({ 'Content-Type': 'text/event-stream', Connection: 'keep-alive' });
  res.flushHeaders();
  const from = Number(req.headers['last-event-id'] ?? -1) + 1; // after a short break only the news are sent again
  job.events.slice(from).forEach((e, i) => res.write(`id: ${from + i}\ndata: ${JSON.stringify(e)}\n\n`));
  if (!/waiting|running/.test(job.status)) return res.end();
  job.listeners.add(res);
  return req.on('close', () => job.listeners.delete(res));
});
app.post('/api/tests/:id/stop', (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job || !/waiting|running/.test(job.status)) return refuse(res, 404, 'This test is not running');
  job.stopped = true;
  if (job.worker) job.worker.send('stop'); else { line.splice(line.indexOf(job), 1); end(job, { phase: 'stopped', message: 'The test was stopped' }); }
  return res.json({ ok: true });
});

// ---- App files: sent as they are, kept until the dashboard ends, at most three ----
const files = new Map();
app.post('/api/files', async (req, res) => {
  const name = path.basename(String(req.query.name || '')), type = name.match(APP_FILE)?.[0].toLowerCase(), id = newId(), file = path.join(FILES, id + type);
  if (!type) return refuse(res, 400, 'Choose an Android app (.apk, .aab, .apks, .xapk) or an iPhone app (.ipa)');
  if (Number(req.headers['content-length']) > MAX_FILE) return refuse(res, 413, 'The file is larger than 1 GB');
  let size = 0;
  try {
    await pipeline(req, async function* (parts) { for await (const p of parts) { if ((size += p.length) > MAX_FILE) throw new Error('The file is larger than 1 GB'); yield p; } }, fs.createWriteStream(file));
  } catch (e) { fs.rmSync(file, { force: true }); return res.destroyed ? undefined : refuse(res, 400, firstLine(e)); }
  files.set(id, { path: file, name });
  for (const [old, f] of [...files].slice(0, -3)) if (![current, ...line].some((j) => j?.target === f.path)) { files.delete(old); fs.rmSync(f.path, { force: true }); }
  return res.json({ id });
});
process.on('exit', () => fs.rmSync(FILES, { recursive: true, force: true }));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(0));

// ---- Reports ----
const known = new Map(); // folder -> { time, summary }, so that large reports are read only once
function summaries() {
  return fs.readdirSync(REPORTS).map((id) => {
    try {
      const file = path.join(REPORTS, id, 'report.json'), time = fs.statSync(file).mtimeMs;
      if (known.get(id)?.time !== time) { const r = JSON.parse(fs.readFileSync(file, 'utf8')); known.set(id, { time, summary: r.groups && { id, kind: r.kind, onlyApi: r.onlyApi, target: r.target, product: r.product, key: r.product ? `name ${r.product}` : r.app?.Identifier || r.folder || r.target, startedAt: r.startedAt, score: r.score, grade: r.grade, totals: r.totals, quick: r.quick, held: r.methods.filter((m) => m.blocked && !m.ran).length, ran: r.methods.filter((m) => m.ran && m.id !== 'regression').map((m) => m.id), picture: cover(r) } }); }
      return known.get(id).summary; // reports of the first version have no groups and can only be opened as files
    } catch { return null; }
  }).filter(Boolean).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}
app.get('/api/reports', (req, res) => res.json(summaries()));
app.param('report', (req, res, go, id) => { req.dir = path.join(REPORTS, id); if (/^[\w-]{1,80}$/.test(id) && fs.existsSync(path.join(req.dir, 'report.json'))) go(); else refuse(res, 404, 'This report does not exist'); });
const nameIn = (dir) => { const r = JSON.parse(fs.readFileSync(path.join(dir, 'report.json'), 'utf8')); return r.product || r.target; };
const fileName = (dir) => nameIn(dir).replace(/^https?:\/\//, '').replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'report';
app.get('/api/reports/:report', (req, res) => res.sendFile(path.join(req.dir, 'report.json'), { dotfiles: 'allow' }));
app.get('/api/reports/:report/zip', (req, res) => { const zip = new AdmZip(); zip.addLocalFolder(req.dir); res.attachment(`${fileName(req.dir)}.zip`).send(zip.toBuffer()); });
app.get('/api/reports/:report/pdf', async (req, res) => {
  try { const file = path.join(req.dir, 'report.pdf'); if (!fs.existsSync(file)) await renderPdf(req.dir); res.download(file, `${fileName(req.dir)}.pdf`, { dotfiles: 'allow' }); } catch (e) { refuse(res, 500, firstLine(e)); }
});
app.get('/api/reports/:report/csv', (req, res) => res.download(path.join(req.dir, 'problems.csv'), `${fileName(req.dir)}.csv`, { dotfiles: 'allow' }));
// ---- What somebody decides about a report. The answer is always the report as it is now ----
const decide = (change) => (req, res) => { try { res.json(change(req.dir, req.body || {}, req.params)); } catch (e) { refuse(res, 400, firstLine(e)); } };
app.post('/api/reports/:report/fine', decide((dir, { method, title, everywhere, why }) => markFine(dir, { method, title, everywhere: !!everywhere, why })));
app.delete('/api/reports/:report/fine/:id', decide((dir, _, { id }) => unmarkFine(dir, id)));
app.post('/api/reports/:report/look', decide((dir, { url, screen, undo }) => approveLook(dir, { url, screen, undo: !!undo })));
app.delete('/api/reports/:report', (req, res) => { fs.rmSync(req.dir, { recursive: true, force: true }); res.json({ ok: true }); });

app.use((req, res) => (req.accepts(['json', 'html']) === 'html' ? res.status(404).send(LOST) : refuse(res, 404, 'Not found')));
app.use((e, req, res, _) => refuse(res, e.status || 500, e.status ? 'The request is not understood' : firstLine(e)));

/** Opens the start page in the browser of the person who started QA Tester (start.js). Without a screen, the address is all they need. */
function show(address) {
  if (!process.env.QA_OPEN) return;
  const [name, ...args] = { win32: ['cmd', '/c', 'start', '""', address], darwin: ['open', address] }[process.platform] || (process.env.DISPLAY || process.env.WAYLAND_DISPLAY ? ['xdg-open', address] : []);
  if (name) spawn(name, args, { stdio: 'ignore', detached: true, windowsVerbatimArguments: true }).on('error', () => {}).unref();
}
/** Takes the next free port when another program has this one. When that is QA Tester itself, there is nothing to start. */
function listen(port, left = 20) {
  app.listen(port, '127.0.0.1', () => {
    for (const name of ['localhost', '127.0.0.1', '[::1]']) HERE.add(`${name}:${port}`);
    console.log(`QA Tester is ready: open http://localhost:${port} in your browser. Press Ctrl+C to end it.`);
    show(`http://localhost:${port}`);
  }).on('error', async (e) => {
    if (!/^(EADDRINUSE|EACCES)$/.test(e.code) || !left) { process.stderr.write(`${e.message}\n`, () => process.exit(1)); return; } // Windows says EACCES when a port is taken, or kept for itself
    const same = await inTime(3000, (signal) => fetch(`http://127.0.0.1:${port}/api/methods`, { signal }).then((r) => r.json())).then((x) => !!(x.groups && x.personas), () => false);
    if (same) { show(`http://localhost:${port}`); process.stdout.write(`QA Tester is already running: open http://localhost:${port} in your browser.\n`, () => process.exit(0)); return; }
    listen(port + 1, left - 1);
  });
}
listen(PORT);
