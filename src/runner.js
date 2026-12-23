// Core test engine: crawls a site in a real browser and runs every check on each page.
const playwright = require('playwright');
const path = require('path');
const fs = require('fs');
const devices = require('./devices');
const checks = require('./checks');
const { summarize } = require('./scoring');
const { explore } = require('./explorer');
const suites = require('./suites');

const PARALLEL = 4; // pages tested at the same time

const sameSite = (u, origin) => new URL(u).origin === origin;
// These mean "not for robots" or "log in first", not that the link is broken.
const NOT_BROKEN = new Set([401, 403, 429, 999]);
const SKIP_EXT = /\.(pdf|zip|png|jpe?g|gif|svg|webp|mp4|mp3|docx?|xlsx?|pptx?|exe|dmg)$/i;

function normalize(u) {
  const x = new URL(u);
  x.hash = '';
  return x.toString();
}

async function launchBrowser(name = 'chromium') {
  const opts = {};
  if (name === 'chromium' && process.env.CHROMIUM_PATH) opts.executablePath = process.env.CHROMIUM_PATH;
  if (process.env.QA_PROXY) opts.proxy = { server: process.env.QA_PROXY, bypass: 'localhost,127.0.0.1' };
  return playwright[name].launch(opts);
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
  const flows = suites.parseFlows(opts.flows);
  const extra = {}; // results that belong to the site, not to one page
  const notes = {}; // why a method did not run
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
    const crawlOne = async (url, idx) => {
      log({ phase: 'crawl', message: `Testing ${url}`, done: idx, total: Math.min(maxPages, seen.size) });
      const result = await testPage(desktopCtx, url, origin, shotDir, idx);
      pages[idx] = result;
      for (const link of result.links) {
        if (!allLinks.has(link)) allLinks.set(link, new Set());
        allLinks.get(link).add(url);
        if (sameSite(link, origin) && !seen.has(link) && !SKIP_EXT.test(new URL(link).pathname)) {
          seen.add(link);
          queue.push(link);
        }
      }
    };
    let nextIdx = 0;
    const active = new Set();
    while ((queue.length && nextIdx < maxPages) || active.size) {
      while (queue.length && nextIdx < maxPages && active.size < PARALLEL) {
        const job = crawlOne(queue.shift(), nextIdx++).finally(() => active.delete(job));
        active.add(job);
      }
      await Promise.race(active);
    }

    // Parallel pages compete for CPU, so a page that looked slow is timed again on its own.
    for (const p of pages.filter((x) => x.issues.some((i) => i.category === 'Performance'))) {
      const page = await desktopCtx.newPage();
      try {
        await page.goto(p.url, { waitUntil: 'load', timeout: 30000 });
        const c = {};
        const again = await checks.performance(page, c);
        p.issues = p.issues.filter((i) => i.category !== 'Performance').concat(again);
        p.metrics = c.metrics;
      } catch { /* keep the first measurement */ }
      await page.close();
    }
    pages.forEach((p) => p.issues.push(...suites.apiChecks(p.apiCalls)));

    // ---------- Click through controls ----------
    if (opts.explore !== false) {
      await suites.pool(pages, PARALLEL, async (p, i) => {
        if (!p.status || p.status >= 400 || !sameSite(p.finalUrl, origin)) return;
        log({ phase: 'explore', message: `Clicking through ${p.url}`, done: i, total: pages.length });
        const r = await explore(desktopCtx, p.url);
        p.issues.push(...r.issues);
        p.actions = r.actions;
      });
    }
    log({ phase: 'site', message: 'Testing on a slow connection' });
    pages[0].issues.push(...(await suites.slowNetwork(desktopCtx, startUrl)));
    if (opts.authorized) {
      log({ phase: 'site', message: 'Security scan' });
      pages[0].issues.push(...(await suites.securityScan(desktopCtx, origin)));
    }
    await desktopCtx.close();
    if (opts.authorized) {
      log({ phase: 'site', message: 'Load test' });
      const l = await suites.loadTest(startUrl, opts.load);
      extra.load = l.stats;
      pages[0].issues.push(...l.issues);
    }
    if (flows.length) {
      log({ phase: 'site', message: `Running ${flows.length} user journey(s)` });
      extra.flows = await suites.runFlows(() => browser.newContext({ ...devices.desktop, ignoreHTTPSErrors: true }), startUrl, flows, shotDir);
      for (const f of extra.flows.filter((x) => !x.passed))
        pages[0].issues.push({ category: 'Journeys', severity: 'critical', title: `User journey failed: ${f.name}`, detail: `At "${f.failedAt}": ${f.error}` });
    }

    // ---------- Other browsers ----------
    const testedBrowsers = [];
    for (const name of opts.browsers || []) {
      let other;
      try { other = await launchBrowser(name); } catch {
        notes.Compatibility = [notes.Compatibility, `${name} is not installed (npx playwright install ${name})`].filter(Boolean).join('; ');
        continue;
      }
      testedBrowsers.push(name);
      log({ phase: 'site', message: `Testing in ${name}` });
      const ctx = await other.newContext({ viewport: devices.desktop.viewport, ignoreHTTPSErrors: true });
      await suites.pool(pages.filter((p) => p.status && p.status < 400), PARALLEL, async (p) => {
        const page = await ctx.newPage();
        const errs = [];
        page.on('pageerror', (e) => errs.push(e.message.slice(0, 300)));
        try { await page.goto(p.url, { waitUntil: 'load', timeout: 30000 }); } catch (e) { errs.push(e.message.split('\n')[0]); }
        // Errors that Chrome also shows are already reported as functional issues.
        const known = p.issues.filter((i) => i.title === 'Uncaught JavaScript exception').map((i) => i.detail);
        for (const e of errs.filter((x) => !known.includes(x))) p.issues.push({ category: 'Compatibility', severity: 'major', title: `Error only in ${name}`, detail: e });
        await page.close();
      });
      await other.close();
    }
    extra.browsers = ['chromium', ...testedBrowsers];

    // ---------- Phase 2: other devices (responsive) ----------
    for (const key of deviceKeys.filter((d) => d !== 'desktop')) {
      const dev = devices[key];
      const ctx = await browser.newContext({ ...dev, ignoreHTTPSErrors: true });
      await suites.pool(pages, PARALLEL, async (p, i) => {
        if (!p.status || p.status >= 400) return;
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
      });
      await ctx.close();
    }

    // ---------- Phase 3: broken link check ----------
    log({ phase: 'links', message: `Checking ${allLinks.size} links`, done: 0, total: allLinks.size });
    const tested = new Map(pages.map((p) => [p.url, p.status]));
    const linkResults = await checkLinks(browser, [...allLinks.keys()], tested, log);
    const brokenLinks = [];
    for (const [url, status] of linkResults) {
      if (status === null || (status >= 400 && !NOT_BROKEN.has(status))) brokenLinks.push({ url, status, foundOn: [...allLinks.get(url)] });
    }
    for (const bl of brokenLinks) {
      for (const src of bl.foundOn) {
        const p = pages.find((x) => x.url === src);
        if (p)
          p.issues.push({
            category: 'Links',
            severity: sameSite(bl.url, origin) ? 'major' : 'minor',
            title: `Broken link (${bl.status ?? 'unreachable'})`,
            detail: bl.url,
          });
      }
    }
  } finally {
    await browser.close();
  }

  // ---------- Scoring ----------
  const needsOk = 'Needs your confirmation that you may test this site';
  const method = (name, category, ran = true, note = '') => ({ name, category, ran: !!ran, note: ran ? note || notes[category] || '' : note });
  const methods = [
    method('Functional and smoke', 'Functional'), method('Links', 'Links'),
    method('Interaction (clicking controls)', 'Interaction', opts.explore !== false, opts.explore === false ? 'Switched off' : 'Safe mode: nothing is submitted'),
    method('User journeys (end-to-end)', 'Journeys', flows.length, flows.length ? '' : 'No journeys were written'),
    method('API', 'API', pages.some((p) => p.apiCalls.length), pages.some((p) => p.apiCalls.length) ? '' : 'The pages made no background calls'),
    method('Forms', 'Forms'), method('Performance', 'Performance'),
    method('Load', 'Load', opts.authorized, opts.authorized ? '' : needsOk), method('Slow connection', 'Network'),
    method('Accessibility', 'Accessibility'), method('SEO', 'SEO'), method('Security settings', 'Security'),
    method('Security scan', 'Security scan', opts.authorized, opts.authorized ? '' : needsOk),
    method('Phone and tablet layout', 'Mobile', deviceKeys.some((d) => d !== 'desktop'), 'Simulated screens, not real devices'),
    method('Cross-browser', 'Compatibility', extra.browsers.length > 1, extra.browsers.length > 1 ? '' : notes.Compatibility || 'No extra browser was chosen'),
  ];
  const report = {
    kind: 'web',
    methods,
    ...extra,
    target: startUrl,
    runId,
    startedAt: new Date(started).toISOString(),
    durationMs: Date.now() - started,
    devices: deviceKeys.map((k) => devices[k].name),
    pagesTested: pages.length,
    linksChecked: allLinks.size,
    ...summarize(pages),
    pages: pages.map(({ links, apiCalls, ...rest }) => rest),
  };
  report.comparison = suites.compareWithPrevious(report, outDir);
  report.methods.push(method('Regression and visual', 'Regression', report.comparison, report.comparison ? '' : 'First run: the next run is compared with this one'));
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
  page.on('requestfinished', (r) => {
    if (!/^(fetch|xhr)$/.test(r.resourceType()) || new URL(r.url()).origin !== origin) return;
    apiJobs.push((async () => {
      const resp = await r.response();
      const call = { method: r.method(), url: r.url(), status: resp.status(), ms: Math.round(r.timing().responseEnd) };
      if (call.status < 400 && call.status !== 204 && /json/.test(resp.headers()['content-type'] || ''))
        try { JSON.parse(await resp.text()); } catch (e) { call.badJson = e instanceof SyntaxError; }
      result.apiCalls.push(call);
    })().catch(() => {}));
  });
  page.on('request', (r) => {
    if (url.startsWith('https:') && r.url().startsWith('http:')) mixedContent.push(r.url());
  });

  const ctxData = { url, status: null, headers: {}, consoleErrors, pageErrors, failedRequests, mixedContent };
  const result = { url, title: '', status: null, issues: [], links: [], apiCalls: [], screenshots: {}, metrics: {} };
  const apiJobs = [];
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
    if (sameSite(page.url(), origin) && ctxData.status < 400) {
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
        else result.issues.push({ category: 'Functional', severity: 'info', title: 'A check could not run on this page', detail: String(r.reason?.message).split('\n')[0] });
      }
      result.metrics = ctxData.metrics || {};
    }
  } catch (e) {
    ctxData.loadError = e.message.split('\n')[0];
  }
  await Promise.all(apiJobs);
  // Failed API calls are graded under API, so they are not listed twice.
  ctxData.failedRequests = failedRequests.filter((f) => !result.apiCalls.some((c) => c.url === f.url && c.status >= 400));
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
