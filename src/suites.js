// Site-level test methods that run once per site rather than once per page.
const fs = require('fs');
const path = require('path');
const { PNG } = require('pngjs');
const pixelmatch = require('pixelmatch');

const issue = (category, severity, title, detail = '') => ({ category, severity, title, detail });

/** Runs fn over items with limited parallelism. */
async function pool(items, size, fn) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) { const i = next++; await fn(items[i], i); }
  }));
}

/** API: grades the background calls (fetch/XHR) the pages really made. */
function apiChecks(calls) {
  const out = [];
  for (const c of calls) {
    if (c.status >= 400) out.push(issue('API', c.status >= 500 ? 'critical' : 'major', `API call failed (HTTP ${c.status})`, `${c.method} ${c.url}`));
    else if (c.ms > 1000) out.push(issue('API', 'minor', 'Slow API call', `${c.ms} ms: ${c.method} ${c.url}`));
    if (c.badJson) out.push(issue('API', 'major', 'API says JSON but returns something else', `${c.method} ${c.url}`));
  }
  return out;
}

/** User journeys written one step per line. Unlike the explorer, these really submit data. */
function parseFlows(text) {
  const flows = [];
  String(text || '').split('\n').forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    let m;
    if ((m = line.match(/^test:\s*(.+)$/i))) return flows.push({ name: m[1], steps: [] });
    if (!flows.length) flows.push({ name: 'Journey 1', steps: [] });
    const step = (m = line.match(/^open\s+(\S+)$/i)) ? { do: 'open', target: m[1] }
      : (m = line.match(/^fill\s+(.+?)\s+with\s+(.*)$/i)) ? { do: 'fill', target: m[1], value: m[2] }
      : (m = line.match(/^click\s+(.+)$/i)) ? { do: 'click', target: m[1] }
      : (m = line.match(/^expect text\s+(.+)$/i)) ? { do: 'text', target: m[1] }
      : (m = line.match(/^expect url\s+(.+)$/i)) ? { do: 'url', target: m[1] } : null;
    if (!step) throw new Error(`Journey line ${i + 1} is not understood: "${line}"`);
    flows[flows.length - 1].steps.push({ ...step, line });
  });
  return flows;
}

async function runFlows(ctxFactory, startUrl, flows, shotDir) {
  const results = [];
  for (const [i, flow] of flows.entries()) {
    const ctx = await ctxFactory();
    const page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    const r = { name: flow.name, passed: true, steps: flow.steps.length };
    let current = '';
    try {
      await page.goto(startUrl);
      for (const s of flow.steps) {
        current = s.line;
        if (s.do === 'open') {
          const resp = await page.goto(new URL(s.target, startUrl).href);
          if (resp && resp.status() >= 400) throw new Error(`HTTP ${resp.status()}`);
        } else if (s.do === 'fill') {
          await page.getByLabel(s.target).or(page.getByPlaceholder(s.target)).or(page.locator(`[name=${JSON.stringify(s.target)}]`)).first().fill(s.value);
        } else if (s.do === 'click') {
          await page.getByRole('button', { name: s.target }).or(page.getByRole('link', { name: s.target })).or(page.getByText(s.target, { exact: true })).first().click();
        } else if (s.do === 'text') await page.getByText(s.target).first().waitFor();
        else await page.waitForURL((u) => u.href.includes(s.target));
      }
    } catch (e) {
      Object.assign(r, { passed: false, failedAt: current, error: e.message.split('\n')[0] });
    }
    const shot = `flow${i}.png`;
    await page.screenshot({ path: path.join(shotDir, shot) }).then(() => (r.screenshot = 'screenshots/' + shot)).catch(() => {});
    await ctx.close();
    results.push(r);
  }
  return results;
}

/** Load: many users requesting the start page at once. Only run with the owner's permission. */
async function loadTest(url, { users = 10, seconds = 5 } = {}) {
  users = Math.min(users, 50); seconds = Math.min(seconds, 15);
  const times = [];
  let errors = 0;
  const end = Date.now() + seconds * 1000;
  await Promise.all(Array.from({ length: users }, async () => {
    while (Date.now() < end) {
      const t = performance.now();
      try {
        const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
        await r.arrayBuffer();
        if (r.status >= 400) errors++;
      } catch { errors++; await new Promise((r) => setTimeout(r, 100)); }
      times.push(performance.now() - t);
    }
  }));
  times.sort((a, b) => a - b);
  const at = (q) => Math.round(times[Math.min(times.length - 1, Math.floor(times.length * q))]);
  const stats = { users, seconds, requests: times.length, perSecond: Math.round(times.length / seconds), p50: at(0.5), p95: at(0.95), errors };
  const issues = [];
  if (errors / times.length > 0.01) issues.push(issue('Load', 'critical', 'Requests fail under load', `${errors} of ${times.length} failed with ${users} users`));
  if (stats.p95 > 2000) issues.push(issue('Load', 'major', 'Slow under load', `95% of requests finish within ${stats.p95} ms (target < 2000 ms)`));
  return { stats, issues };
}

/** Poor connection: opens the start page at roughly slow-3G speed. */
async function slowNetwork(ctx, url) {
  const page = await ctx.newPage();
  try {
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 400, downloadThroughput: 50000, uploadThroughput: 50000 });
    const t = Date.now();
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    const ms = Date.now() - t;
    return ms > 10000 ? [issue('Network', 'major', 'Very slow on a poor connection', `${ms} ms at slow-3G speed`)] : [];
  } catch {
    return [issue('Network', 'major', 'Does not open on a poor connection', 'No page after 30 s at slow-3G speed')];
  } finally { await page.close(); }
}

/** Security scan: files that must never be public, and cookie flags. Needs the owner's permission. */
async function securityScan(ctx, origin) {
  const out = [];
  const probes = [['/.env', /^\s*[A-Z][A-Z0-9_]*\s*=/m], ['/.git/config', /\[core\]/], ['/backup.sql', /CREATE TABLE|INSERT INTO/i], ['/phpinfo.php', /PHP Version/]];
  for (const [p, proof] of probes) {
    const r = await ctx.request.get(origin + p, { timeout: 10000, maxRedirects: 0 }).catch(() => null);
    // The content must match: many sites answer 200 with a normal page for any address.
    if (r && r.status() === 200 && proof.test((await r.text()).slice(0, 20000))) out.push(issue('Security scan', 'critical', 'Private file is public', origin + p));
  }
  for (const c of await ctx.cookies(origin)) {
    if (!/sess|auth|token|sid/i.test(c.name)) continue;
    const miss = [!c.httpOnly && 'HttpOnly', !c.secure && origin.startsWith('https') && 'Secure'].filter(Boolean);
    if (miss.length) out.push(issue('Security scan', 'major', 'Login cookie is not protected', `${c.name} is missing ${miss.join(' and ')}`));
  }
  return out;
}

/** Regression and visual: compares with the last run of the same target in the same reports folder. */
function compareWithPrevious(report, outDir) {
  const parent = path.dirname(outDir);
  let prev = null, prevDir;
  for (const d of fs.readdirSync(parent)) {
    const f = path.join(parent, d, 'report.json');
    if (path.join(parent, d) === outDir || !fs.existsSync(f)) continue;
    let r;
    try { r = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { continue; }
    if (r.target === report.target && r.methods && (!prev || r.startedAt > prev.startedAt)) { prev = r; prevDir = path.join(parent, d); }
  }
  if (!prev) return null;
  // Only compare pages and methods that ran both times, otherwise "fixed" would be false.
  const ran = (r) => new Set(r.methods.filter((m) => m.ran).map((m) => m.category));
  const [ra, rb] = [ran(report), ran(prev)];
  const shared = new Set(prev.pages.map((p) => p.url).filter((u) => report.pages.some((p) => p.url === u)));
  const keys = (r) => new Set(r.pages.filter((p) => shared.has(p.url)).flatMap((p) =>
    p.issues.filter((i) => ra.has(i.category) && rb.has(i.category)).map((i) => `${i.category}: ${i.title} (${p.url})`)));
  const [now, old] = [keys(report), keys(prev)];
  const visual = [];
  for (const p of report.pages) {
    const q = prev.pages.find((x) => x.url === p.url);
    if (!p.screenshots.desktop || !q?.screenshots.desktop) continue;
    try {
      const a = PNG.sync.read(fs.readFileSync(path.join(outDir, p.screenshots.desktop)));
      const b = PNG.sync.read(fs.readFileSync(path.join(prevDir, q.screenshots.desktop)));
      const diff = new PNG({ width: a.width, height: a.height });
      const pct = a.width !== b.width || a.height !== b.height ? 100
        : (pixelmatch(a.data, b.data, diff.data, a.width, a.height, { threshold: 0.1 }) / (a.width * a.height)) * 100;
      if (pct < 0.1) continue;
      const file = p.screenshots.desktop.replace('-desktop', '-diff');
      fs.writeFileSync(path.join(outDir, file), PNG.sync.write(diff));
      visual.push({ url: p.url, percent: +pct.toFixed(1), diff: file });
    } catch { /* an older screenshot was deleted: nothing to compare */ }
  }
  return { previousRun: prev.startedAt, previousScore: prev.score, added: [...now].filter((k) => !old.has(k)), fixed: [...old].filter((k) => !now.has(k)), visual };
}

module.exports = { pool, apiChecks, parseFlows, runFlows, loadTest, slowNetwork, securityScan, compareWithPrevious };
