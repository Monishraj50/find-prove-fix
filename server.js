// Web dashboard: submit a URL, watch live progress, open the report.
const express = require('express');
const path = require('path');
const fs = require('fs');
const { runTest } = require('./src/runner');

const app = express();
app.use(express.json());
const REPORTS = path.join(__dirname, 'reports');
fs.mkdirSync(REPORTS, { recursive: true });
app.use('/reports', express.static(REPORTS));
app.use(express.static(path.join(__dirname, 'public')));

const jobs = new Map(); // id -> { status, events[], listeners:Set, result }
let running = 0;
const MAX_CONCURRENT = 2;

app.post('/api/tests', (req, res) => {
  const { url, maxPages = 15, devices = ['desktop', 'tablet', 'mobile'] } = req.body || {};
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) throw 0;
  } catch {
    return res.status(400).json({ error: 'Enter a valid http(s) URL' });
  }
  if (running >= MAX_CONCURRENT) return res.status(429).json({ error: 'Too many tests running, try again shortly' });

  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const job = { id, url, status: 'running', events: [], listeners: new Set() };
  jobs.set(id, job);
  const emit = (ev) => {
    job.events.push(ev);
    for (const l of job.listeners) l.write(`data: ${JSON.stringify(ev)}\n\n`);
  };
  running++;
  runTest(url, { maxPages: Math.min(+maxPages || 15, 100), devices, outDir: path.join(REPORTS, id), onProgress: emit })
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
  res.json({ id });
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
      return { id: d, target: r.target, startedAt: r.startedAt, score: r.score, grade: r.grade, totals: r.totals, pages: r.pagesTested, url: `/reports/${d}/index.html` };
    })
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  res.json(list);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`QA Tester dashboard on http://localhost:${PORT}`));
