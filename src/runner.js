// Core test engine: crawls a site in a real browser and runs every check on each page.
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const devices = require('./devices');
const checks = require('./checks');

const SEVERITY_WEIGHT = { critical: 10, major: 4, minor: 1, info: 0 };
const SKIP_EXT = /\.(pdf|zip|png|jpe?g|gif|svg|webp|mp4|mp3|docx?|xlsx?|pptx?|exe|dmg)$/i;

function normalize(u) {
  const x = new URL(u);
  x.hash = '';
  return x.toString();
}

async function launchBrowser() {
  const opts = {};
  if (process.env.CHROMIUM_PATH) opts.executablePath = process.env.CHROMIUM_PATH;
  return chromium.launch(opts);
}

/**
 * Run a full test.
 * @param {string} startUrl
 * @param {object} opts { maxPages, outDir, devices: ['desktop','mobile','tablet'], onProgress }
 */
async function runTest(startUrl, opts = {}) {
  const maxPages = opts.maxPages || 20;
  const deviceKeys = opts.devices || ['desktop', 'tablet', 'mobile'];
  const log = opts.onProgress || (() => {});
  const runId = new Date().toISOString().replace(/[:.]/g, '-');
  const outDir = opts.outDir || path.join(__dirname, '..', 'reports', runId);
  const shotDir = path.join(outDir, 'screenshots');
  fs.mkdirSync(shotDir, { recursive: true });

  const origin = new URL(startUrl).origin;
  const browser = await launchBrowser();
  const started = Date.now();
  const pages = [];
  const allLinks = new Map(); // url -> Set(source pages)
  const queue = [normalize(startUrl)];
  const seen = new Set(queue);

  try {
    const desktopCtx = await browser.newContext({ ...devices.desktop, ignoreHTTPSErrors: true });

    // ---------- Phase 1: crawl + desktop checks ----------
    while (queue.length && pages.length < maxPages) {
      const url = queue.shift();
      log({ phase: 'crawl', message: `Testing ${url}`, done: pages.length, total: Math.min(maxPages, seen.size) });
      const result = await testPage(desktopCtx, url, origin, shotDir, pages.length);
      pages.push(result);
      for (const link of result.links) {
        if (!allLinks.has(link)) allLinks.set(link, new Set());
        allLinks.get(link).add(url);
        if (link.startsWith(origin) && !seen.has(link) && !SKIP_EXT.test(new URL(link).pathname)) {
          seen.add(link);
          queue.push(link);
        }
      }
    }
    await desktopCtx.close();

    // ---------- Phase 2: other devices (responsive) ----------
    for (const key of deviceKeys.filter((d) => d !== 'desktop')) {
      const dev = devices[key];
      const ctx = await browser.newContext({ ...dev, ignoreHTTPSErrors: true });
      for (const [i, p] of pages.entries()) {
        if (!p.status || p.status >= 400) continue;
        log({ phase: 'devices', message: `${dev.name}: ${p.url}`, done: i, total: pages.length });
        const page = await ctx.newPage();
        try {
          await page.goto(p.url, { waitUntil: 'load', timeout: 30000 });
          await page.waitForTimeout(300);
          const shot = `p${i}-${key}.png`;
          await page.screenshot({ path: path.join(shotDir, shot), fullPage: false });
          p.screenshots[key] = 'screenshots/' + shot;
          const iss = await checks.responsive(page, dev.name);
          p.issues.push(...iss.map((x) => ({ ...x, device: dev.name })));
        } catch (e) {
          p.issues.push({ category: 'Mobile', severity: 'major', title: `Failed to load on ${dev.name}`, detail: e.message.split('\n')[0] });
        }
        await page.close();
      }
      await ctx.close();
    }

    // ---------- Phase 3: broken link check ----------
    log({ phase: 'links', message: `Checking ${allLinks.size} links`, done: 0, total: allLinks.size });
    const tested = new Map(pages.map((p) => [p.url, p.status]));
    const linkResults = await checkLinks(browser, [...allLinks.keys()], tested, log);
    const brokenLinks = [];
    for (const [url, status] of linkResults) {
      if (status === null || status >= 400) brokenLinks.push({ url, status, foundOn: [...allLinks.get(url)] });
    }
    for (const bl of brokenLinks) {
      for (const src of bl.foundOn) {
        const p = pages.find((x) => x.url === src);
        if (p)
          p.issues.push({
            category: 'Links',
            severity: bl.url.startsWith(origin) ? 'major' : 'minor',
            title: `Broken link (${bl.status ?? 'unreachable'})`,
            detail: bl.url,
          });
      }
    }
  } finally {
    await browser.close();
  }

  // ---------- Scoring ----------
  const allIssues = pages.flatMap((p) => p.issues.map((i) => ({ ...i, page: p.url })));
  const categories = {};
  for (const i of allIssues) {
    categories[i.category] ??= { critical: 0, major: 0, minor: 0, info: 0 };
    categories[i.category][i.severity]++;
  }
  const penalty = allIssues.reduce((s, i) => s + SEVERITY_WEIGHT[i.severity], 0) / Math.max(pages.length, 1);
  const score = Math.max(0, Math.round(100 - penalty * 2));

  const report = {
    target: startUrl,
    runId,
    startedAt: new Date(started).toISOString(),
    durationMs: Date.now() - started,
    devices: deviceKeys.map((k) => devices[k].name),
    pagesTested: pages.length,
    linksChecked: allLinks.size,
    score,
    grade: score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : score >= 40 ? 'D' : 'F',
    totals: ['critical', 'major', 'minor', 'info'].reduce((o, s) => ((o[s] = allIssues.filter((i) => i.severity === s).length), o), {}),
    categories,
    pages: pages.map(({ links, ...rest }) => rest),
  };
  fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
  fs.writeFileSync(path.join(outDir, 'index.html'), require('./report').renderHtml(report));
  log({ phase: 'report', message: 'Writing report', done: 1, total: 1 });
  return { report, outDir };
}

async function testPage(ctx, url, origin, shotDir, idx) {
  const page = await ctx.newPage();
  const consoleErrors = [], pageErrors = [], failedRequests = [], mixedContent = [];
  page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text().slice(0, 300)));
  page.on('pageerror', (e) => pageErrors.push(e.message.slice(0, 300)));
  page.on('requestfailed', (r) => failedRequests.push({ url: r.url(), reason: r.failure()?.errorText || 'failed', type: r.resourceType() }));
  page.on('response', (r) => {
    if (r.status() >= 400 && r.request().resourceType() !== 'document')
      failedRequests.push({ url: r.url(), reason: 'HTTP ' + r.status(), type: r.request().resourceType() });
  });
  page.on('request', (r) => {
    if (url.startsWith('https:') && r.url().startsWith('http:')) mixedContent.push(r.url());
  });

  const ctxData = { url, status: null, headers: {}, consoleErrors, pageErrors, failedRequests, mixedContent };
  const result = { url, title: '', status: null, issues: [], links: [], screenshots: {}, metrics: {} };
  try {
    const resp = await page.goto(url, { waitUntil: 'load', timeout: 30000 });
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
    ctxData.status = resp ? resp.status() : null;
    ctxData.headers = resp ? resp.headers() : {};
    result.status = ctxData.status;
    result.finalUrl = page.url();
    result.title = await page.title();

    const shot = `p${idx}-desktop.png`;
    await page.screenshot({ path: path.join(shotDir, shot), fullPage: false });
    result.screenshots.desktop = 'screenshots/' + shot;

    // Only analyse pages that stayed on the same site (redirects off-site are not ours to grade).
    if (page.url().startsWith(origin) && ctxData.status < 400) {
      result.links = await page.evaluate(() =>
        [...document.querySelectorAll('a[href]')].map((a) => a.href).filter((h) => /^https?:/.test(h))
      );
      result.links = [...new Set(result.links.map(normalize))];
      const runs = [
        checks.performance(page, ctxData),
        checks.seo(page),
        checks.insecureForms(page),
        checks.accessibility(page),
      ];
      for (const r of await Promise.allSettled(runs)) {
        if (r.status === 'fulfilled') result.issues.push(...r.value);
      }
      result.metrics = ctxData.metrics || {};
    }
  } catch (e) {
    ctxData.loadError = e.message.split('\n')[0];
  }
  result.issues.unshift(...checks.functional(ctxData), ...checks.security(ctxData));
  await page.close();
  return result;
}

async function checkLinks(browser, urls, known, log) {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true });
  const results = new Map();
  let done = 0;
  const work = urls.slice();
  async function worker() {
    while (work.length) {
      const u = work.shift();
      if (known.has(u)) { results.set(u, known.get(u)); done++; continue; }
      let status = null;
      try {
        let r = await ctx.request.head(u, { timeout: 10000, maxRedirects: 5 });
        if (r.status() === 405 || r.status() === 403) r = await ctx.request.get(u, { timeout: 10000, maxRedirects: 5 });
        status = r.status();
      } catch { status = null; }
      results.set(u, status);
      if (++done % 10 === 0) log({ phase: 'links', message: `Checked ${done}/${urls.length} links`, done, total: urls.length });
    }
  }
  await Promise.all(Array.from({ length: 8 }, worker));
  await ctx.close();
  return results;
}

module.exports = { runTest };
