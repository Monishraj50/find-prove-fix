// Web dashboard: submit a URL, watch live progress, open the report.
const express = require('express');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { pipeline } = require('stream/promises');
const { runTest } = require('./src/runner');
const { runApkTest } = require('./src/apk');
const { parseFlows } = require('./src/suites');

const app = express();
app.use(express.json());
const REPORTS = path.join(__dirname, 'reports');
fs.mkdirSync(REPORTS, { recursive: true });
app.use('/reports', express.static(REPORTS));
app.use(express.static(path.join(__dirname, 'public')));

const jobs = new Map(); // id -> { status, events[], listeners:Set, result }
let running = 0;
const MAX_CONCURRENT = 2;
const MAX_APK = 300e6;

// Runs a test in the background and streams its progress. `run` gets (outDir, emit).
function startJob(target, run) {
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const job = { id, target, status: 'running', events: [], listeners: new Set() };
  jobs.set(id, job);
  const emit = (ev) => {
    job.events.push(ev);
    for (const l of job.listeners) l.write(`data: ${JSON.stringify(ev)}\n\n`);
  };
  running++;
  run(path.join(REPORTS, id), emit)
    .then(({ report }) => {
      job.status = 'done';
      emit({ phase: 'done', message: 'Report ready', reportUrl: `/reports/${id}/index.html`, score: report.score, grade: report.grade, totals: report.totals });
    })
    .catch((e) => {
      job.status = 'failed';
      emit({ phase: 'error', message: e.message });
    })
    .finally(() => {
      running--;
      for (const l of job.listeners) l.end();
    });
  return id;
}
const busy = (res) => running >= MAX_CONCURRENT && res.status(429).json({ error: 'Too many tests running, try again shortly' });

app.post('/api/tests', (req, res) => {
  const { url, maxPages = 15, devices = ['desktop', 'tablet', 'mobile'], explore = true, authorized = false, flows = '', browsers = [] } = req.body || {};
  try {
    if (!/^https?:$/.test(new URL(url).protocol)) throw 0;
  } catch {
    return res.status(400).json({ error: 'Enter a valid http(s) URL' });
  }
  if (!Array.isArray(browsers) || browsers.some((b) => !['firefox', 'webkit'].includes(b))) return res.status(400).json({ error: 'Unknown browser' });
  try { parseFlows(flows); } catch (e) { return res.status(400).json({ error: e.message }); }
  if (busy(res)) return;
  const max = Math.min(Math.max(+maxPages || 15, 1), 100);
  res.json({ id: startJob(url, (outDir, onProgress) => runTest(url, { maxPages: max, devices, explore, authorized: authorized === true, flows, browsers, outDir, onProgress })) });
});

// The APK is sent as the raw request body.
app.post('/api/apps', async (req, res) => {
  const name = path.basename(String(req.query.name || ''));
  if (!/\.apk$/i.test(name)) return res.status(400).json({ error: 'Only Android .apk files are supported so far' });
  if (+req.headers['content-length'] > MAX_APK) return res.status(413).json({ error: 'APK is larger than 300 MB' });
  if (busy(res)) return;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-apk-'));
  const file = path.join(dir, 'app.apk');
  const cleanup = () => fs.rmSync(dir, { recursive: true, force: true });
  let size = 0;
  try {
    await pipeline(req, async function* (src) {
      for await (const chunk of src) {
        if ((size += chunk.length) > MAX_APK) throw new Error('APK is larger than 300 MB');
        yield chunk;
      }
    }, fs.createWriteStream(file));
  } catch (e) {
    cleanup();
    if (!res.destroyed) res.status(400).json({ error: e.message });
    return;
  }
  res.json({ id: startJob(name, (outDir, onProgress) => runApkTest(file, { name, outDir, onProgress }).finally(cleanup)) });
});

// Server-sent events stream of progress
app.get('/api/tests/:id/events', (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) return res.status(404).end();
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  res.flushHeaders();
  for (const ev of job.events) res.write(`data: ${JSON.stringify(ev)}\n\n`);
  if (job.status !== 'running') return res.end();
  job.listeners.add(res);
  req.on('close', () => job.listeners.delete(res));
});

// History of past runs
app.get('/api/reports', (req, res) => {
  const list = fs.readdirSync(REPORTS)
    .filter((d) => fs.existsSync(path.join(REPORTS, d, 'report.json')))
    .map((d) => {
      const r = JSON.parse(fs.readFileSync(path.join(REPORTS, d, 'report.json'), 'utf8'));
      return { id: d, kind: r.kind, target: r.target, startedAt: r.startedAt, score: r.score, grade: r.grade, totals: r.totals, pages: r.pagesTested, url: `/reports/${d}/index.html` };
    })
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  res.json(list);
});

const PORT = process.env.PORT || 3000;
// Local only: there are no user accounts yet, so do not expose this to a network.
app.listen(PORT, '127.0.0.1', () => console.log(`QA Tester dashboard on http://localhost:${PORT}`));
