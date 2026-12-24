// Runs all website tests in a good order and collects one report.
const path = require('path');
const fs = require('fs');
const DEVICES = require('../devices');
const { METHODS, choose } = require('../methods');
const { finish, newRun } = require('../finish');
const { manualChecks } = require('../manual');
const { issue, attempt, pool, some, number } = require('../util');
const { launch, recordMetrics, guardedContext } = require('./browser');
const { crawl, PARALLEL } = require('./crawl');
const { checkLinks } = require('./links');
const { explore, tryForms, monkey } = require('./interact');
const { parseFlows, runFlows } = require('./journeys');
const { choosePeople } = require('../personas');
const { tryPersonas } = require('./personas');
const { access } = require('./access');
const api = require('./api');
const siteTests = require('./site');
const screens = require('./screens');
const { recovery, slowPhone, memory } = require('./resilience');
const { loadTest, stressTest } = require('./load');
const { scan } = require('./scan');

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Checks everything the user typed before a test starts. Errors are written for people. */
function prepare(address, opts = {}) {
  const text = String(address || '').trim(), local = /^(localhost|127\.|\[::1\])/.test(text);
  let url;
  try { url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `${local ? 'http' : 'https'}://${text}`); } catch { /* reported below */ }
  if (!url || !/^https?:$/.test(url.protocol) || !(/\.|^localhost$|^\[/.test(url.hostname))) throw new Error(`"${text}" is not a web address. Example: https://example.com`);
  const known = (list, all, what) => { const bad = (list || []).filter((x) => !all.includes(x)); if (bad.length) throw new Error(`Unknown ${what}: ${bad.join(', ')}. Choose from: ${all.join(', ')}`); };
  known(opts.devices, Object.keys(DEVICES), 'screen');
  known(opts.browsers, ['firefox', 'webkit'], 'browser');
  const accounts = parseFlows(opts.login, opts.env);
  return {
    startUrl: url.href, guessed: !/^https?:/i.test(text) && !local,
    chosen: choose('web', opts), maxPages: number(opts.maxPages, 'Pages', 1, 500, 20),
    devices: opts.devices || Object.keys(DEVICES), browsers: opts.browsers || ['firefox', 'webkit'],
    login: accounts[0], accounts, flows: parseFlows(opts.flows, opts.env), people: choosePeople('web', opts.personas, opts.ownPersonas), apiList: api.parseApiList(opts.api, opts.env), openapi: opts.openapi,
    load: { users: number(opts.load?.users, 'Visitors', 1, 200, 10), seconds: number(opts.load?.seconds, 'Seconds', 1, 3600, 5) }, stress: { maxUsers: number(opts.stress?.maxUsers, 'Most visitors', 5, 200, 80) },
    seed: number(opts.seed, 'Seed', 0, 4294967295, 1 + Math.floor(Math.random() * 9999)),
  };
}

/** Shows how far the whole run is, even when several tests run side by side. */
function progress(tell, total) { // total() can become smaller when a test turns out not to fit
  const parts = new Map();
  return (name, weight) => (message, done = 0, count = 1) => {
    parts.set(name, Math.max(parts.get(name) || 0, weight * Math.min(1, done / (count || 1))));
    tell({ phase: name, message, percent: Math.min(99, Math.round((100 * [...parts.values()].reduce((a, b) => a + b, 0)) / total())) });
  };
}

async function runTest(address, opts = {}) {
  const o = prepare(address, opts), { chosen } = o, on = (id) => chosen.get(id).on;
  const did = (id, note) => { chosen.get(id).note = note; }, none = (id, note) => chosen.set(id, { on: false, note });
  const { started, runId, outDir } = newRun(opts.outDir), shotDir = path.join(outDir, 'screenshots');
  fs.mkdirSync(shotDir, { recursive: true });

  const WEIGHT = { crawl: 30, clicking: 14, forms: 6, monkey: 6, site: 6, screens: 14, regions: 4, browsers: 14, network: 5, recovery: 4, memory: 5, journeys: 5, access: 6, personas: 20, scan: 6, load: 6, stress: 14 };
  const step = progress(opts.onProgress || (() => {}), () => Object.entries(WEIGHT).reduce((s, [k, w]) => s + ((chosen.has(k) && !on(k)) || (found?.bare && !(k in { crawl: 1, site: 1, scan: 1, load: 1, stress: 1 })) ? 0 : w), 0));
  const extra = {}, options = { ignoreHTTPSErrors: true };
  const browser = await launch();
  let pages = [], found;
  /** Runs one part. If it breaks, the report says so and all other parts still run. */
  const part = async (ids, name, fn) => {
    if (![].concat(ids).some(on)) return;
    const log = step(name, WEIGHT[name] || 1), id = [].concat(ids).find(on);
    await attempt(id, pages[0].issues, () => fn(log).then(() => []));
    log('Done', 1, 1);
  };
  const onSite = (list) => pages[0].issues.push(...list.map((i) => ({ ...i, site: true })));

  try {
    const log = step('crawl', WEIGHT.crawl);
    if (o.guessed && !(await answers(browser, o.startUrl))) { const plain = o.startUrl.replace(/^https:/, 'http:'); if (await answers(browser, plain)) o.startUrl = plain; }
    let loginFailed = null, landed;
    if (o.login) {
      log('Logging in');
      const [r] = await runFlows(browser, o.startUrl, [o.login], { shotDir, options, prefix: 'login', keepSession: true, patience: opts.patience });
      if (r.passed) { options.storageState = r.session; landed = r.landed; } else loginFailed = r;
      delete r.session; delete r.landed; // the address can hold what was typed
      extra.login = r;
    }
    const ctx = await browser.newContext({ ...DEVICES.desktop.options, ...options, serviceWorkers: 'block' });
    await ctx.addInitScript(recordMetrics);
    const isApi = async (site, body) => !!(o.apiList.length || o.openapi || (await api.readDescription(ctx.request, site.origin, undefined, { url: site.url, body }).catch(() => null)));
    found = await crawl(ctx, o.startUrl, { maxPages: o.maxPages, shotDir, on, log, isApi });
    pages = found.pages;
    log('Pages found', 1, 1);
    const { site } = found, start = pages[0];
    const testApi = async (say) => {
      const calls = pages.flatMap((p) => { p.issues.push(...api.gradeCalls(p.api).map((i) => ({ ...i, site: !!found.bare }))); return p.api; }), notes = [], keys = o.apiList.headers;
      if (calls.length && !found.bare) notes.push(plural(calls.length, 'background call'));
      if (o.apiList.length) { say('Running your API tests'); const r = await api.runApiList(ctx.request, site.origin, o.apiList); onSite(r.issues); notes.push(`${r.passed} of ${r.total} own tests passed`); }
      say('Reading the description of the API');
      const doc = await api.readDescription(ctx.request, site.origin, o.openapi, found.bare ? { url: site.url, body: start.body } : undefined);
      const r = doc && (await api.testDescription(ctx.request, site.origin, doc, { loggedIn: !!options.storageState, keys }));
      if (r) { onSite(r.issues); notes.push(`${plural(r.tested, 'request')} from ${doc.from}${r.skipped ? `, ${r.skipped} skipped because an example value is missing` : ''}${r.writes ? `. ${plural(r.writes, 'operation')} that can change data ${r.writes === 1 ? 'was' : 'were'} left out` : ''}`); }
      if (notes.length) did('api', notes.join('; ')); else if (!found.bare) none('api', 'The pages made no background calls, and no API description was found');
      return r?.fine || [];
    };
    /** The tests that need the permission of the owner, one after the other. */
    const pressure = async (urls) => {
      await part('scan', 'scan', async (say) => { const r = await scan(ctx, site, found, say); onSite(r.out); did('scan', r.note); });
      await ctx.close();
      if (!urls.length) for (const id of ['load', 'stress']) if (on(id)) none(id, 'No address answers without an error');
      await part('load', 'load', async (say) => { say(`Load test with ${o.load.users} visitors`); const r = await loadTest(urls, o.load); extra.load = r.stats; onSite(r.issues); did('load', `${o.load.users} visitors for ${o.load.seconds} seconds`); });
      await part('stress', 'stress', async (say) => { const r = await stressTest(urls, o.stress, say); extra.stress = r.stats; onSite(r.issues); did('stress', r.stats.broke ? `Limit found at ${r.stats.steps.at(-1).users} visitors` : `Up to ${r.stats.limit} visitors without trouble`); });
    };
    if (found.dead) for (const m of METHODS.web) { if (m.id !== 'functional') none(m.id, 'The site could not be opened'); }
    else if (found.bare) {
      extra.onlyApi = true;
      for (const m of METHODS.web) if (on(m.id) && !['api', 'errors', 'security', 'scan', 'load', 'stress', 'regression'].includes(m.id)) none(m.id, 'There is no web page at this address, only an API');
      if (loginFailed) onSite([issue('api', 'major', 'Login steps failed', `At "${loginFailed.failedAt}": ${loginFailed.error}`, 'Login steps are for web pages. For an API, write the key into your API tests, such as: header Authorization: Bearer $KEY')]);
      let fine = [];
      await part('api', 'api', async (say) => {
        fine = await testApi(say);
        if (chosen.get('api').note) return;
        did('api', 'Only this one address was called');
        onSite([issue('api', 'info', 'Only one address of the API was tested', 'No description (OpenAPI or Swagger) was found at the usual places', 'Give the address of the description, or write your own API tests, such as: GET /orders -> 200 has total')]);
      });
      await part(['errors', 'security'], 'site', async (say) => {
        say('Checking wrong addresses and the certificate');
        if (on('errors')) await attempt('errors', start.issues, async () => { onSite(await siteTests.errorPages(ctx, site, { onlyApi: true })); did('errors', '4 wrong addresses tried'); });
        if (on('security')) await attempt('security', start.issues, async () => { onSite(await siteTests.security(browser, ctx, site, start, found.scripts)); });
      });
      await pressure([...new Set([...(start.status < 400 ? [start.finalUrl] : []), ...fine])].slice(0, 5));
    } else {
      did('functional', plural(pages.length, 'page') + (found.untested ? `, ${found.untested} more found but not tested` : ''));
      if (loginFailed) onSite([issue(on('journeys') ? 'journeys' : 'functional', 'critical', 'Login steps failed', `At "${loginFailed.failedAt}": ${loginFailed.error}. Pages behind the login were not tested`, 'Correct the login steps and run the test again.')]);
      if (found.refused.length) onSite([issue('functional', 'info', 'Some pages need a login or refuse test programs', some(found.refused), 'Add login steps to test these pages too.')]);
      const good = pages.filter((p) => p.dom);
      const safe = await guardedContext(browser, { ...DEVICES.desktop.options, ...options });
      await safe.ctx.addInitScript(recordMetrics);

      await part('api', 'api', testApi);

      // Requests without a browser run beside the clicking. Both only wait for the server.
      await Promise.all([
        part(['clicking', 'forms'], 'clicking', async (say) => {
          const tried = new Map(), forms = new Set(), todo = good.length;
          let done = 0, sent = 0, left = 0;
          await pool(good, PARALLEL, async (p) => {
            say(`Clicking through ${p.url}`, done++, todo);
            if (on('clicking')) left += await explore(safe, p, tried);
            if (on('forms')) sent += await tryForms(safe, p, forms);
          });
          if (on('clicking')) { const n = good.reduce((s, p) => s + (p.actions || []).filter((a) => !/skipped|checked under/.test(a.result)).length, 0); if (n) did('clicking', `${plural(n, 'control')} used, nothing was submitted${left ? `. ${left} more were left out, because there are so many on one page` : ''}`); else none('clicking', 'The pages have no buttons or other controls'); }
          if (on('forms')) { const all = good.reduce((s, p) => s + p.dom.forms.filter((f) => f.fields.length).length, 0); if (all) did('forms', `${plural(all, 'form')} checked, ${sent} tried out. Nothing was sent`); else none('forms', 'The site has no forms'); }
        }),
        part(['links', 'errors', 'security', 'seo'], 'site', async (say) => {
          if (on('links')) await attempt('links', start.issues, async () => {
            const r = await checkLinks(ctx, found, say);
            for (const p of pages) p.issues.push(...(r.issues.get(p.url) || []));
            extra.linksChecked = r.checked;
            if (r.checked) did('links', `${plural(r.checked, 'link')} checked${r.skipped ? `, ${r.skipped} skipped because ${r.skipped === 1 ? 'it' : 'they'} could change something` : ''}`); else none('links', 'The pages have no links');
          });
          say('Checking error pages, certificate and search engine files', 0.6);
          if (on('errors')) await attempt('errors', start.issues, async () => { onSite(await siteTests.errorPages(ctx, site)); did('errors', '4 wrong addresses tried'); });
          if (on('security')) await attempt('security', start.issues, async () => { onSite(await siteTests.security(browser, ctx, site, start, found.scripts)); did('security', `${plural(found.scripts.size, 'script file')} compared with a list of known security holes`); });
          if (on('seo')) await attempt('seo', start.issues, async () => { onSite(await siteTests.seo(ctx, site, found)); });
        }),
      ]);

      await Promise.all([
        part('monkey', 'monkey', async (say) => {
          const three = good.slice(0, 3);
          let n = 0, done = 0;
          await pool(three, 3, async (p, i) => { n += await monkey(safe, p, { seed: o.seed + i }); say(`Random use of ${p.url}`, ++done, three.length); });
          did('monkey', `${n} random actions on ${plural(three.length, 'page')}, seed ${o.seed}`);
          extra.seed = o.seed;
        }),
        part('phones', 'screens', async (say) => {
          await screens.onDevices(browser, good, o.devices, { shotDir, options, log: say });
          const names = o.devices.filter((d) => d !== 'desktop').map((d) => DEVICES[d].name);
          if (names.length) did('phones', `${names.join(', ')}. Simulated screens, not real devices`); else none('phones', 'No phone or tablet was chosen');
        }),
        part(['languages', 'privacy', 'pwa'], 'regions', async (say) => {
          if (on('languages')) await attempt('languages', start.issues, async () => {
            await screens.inRegions(browser, good, { options, log: say });
            const r = await siteTests.languages(ctx, pages);
            onSite(r.out);
            did('languages', `Longer texts, right-to-left, and ${plural(Math.min(4, good.length), 'page')} in 2 other regions. ${r.count > 1 ? `${r.count} language versions found` : 'The site offers one language'}`);
          });
          if (on('privacy')) await attempt('privacy', start.issues, async () => { const r = await siteTests.privacy(browser, site, good, options); onSite(r.out); did('privacy', r.note); });
          if (on('pwa')) await attempt('pwa', start.issues, async () => { const r = await siteTests.pwa(browser, site, good, options); if (r.none) none('pwa', r.none); else onSite(r.out); });
        }),
      ]);
      await part('browsers', 'browsers', async (say) => {
        const r = await screens.inBrowsers(good, o.browsers, { shotDir, options, log: say });
        extra.browsers = ['Chrome', ...r.tested];
        const missing = r.missing.length ? `${r.missing.map((b) => screens.NAMES[b]).join(' and ')} not installed (run: npx playwright install ${r.missing.join(' ')})` : '';
        if (r.tested.length) did('browsers', [r.tested.join(', '), missing].filter(Boolean).join('. ')); else none('browsers', missing || 'No other browser was chosen');
      });

      // Each of these measures time or memory, so it runs alone.
      await part('network', 'network', async (say) => { say(`Slow phone: ${start.url}`); const m = await slowPhone(ctx, start); did('network', m ? `Main content after ${(m.lcp / 1000).toFixed(1)} seconds on slow 4G` : 'The page did not finish'); });
      await part('recovery', 'recovery', async (say) => { say('Switching off API, outside services and connection'); did('recovery', `Tried: ${(await recovery(browser, { ...DEVICES.desktop.options, ...options, serviceWorkers: 'block' }, start, site)).join(', ')}`); });
      await part('memory', 'memory', async (say) => { say('Measuring memory'); const m = await memory(safe.ctx, start); if (m.skipped) none('memory', `Not measured, ${m.skipped}`); else did('memory', `${m.from} to ${m.to} MB in ${m.rounds} rounds`); });
      await safe.ctx.close();

      if (!o.flows.length && on('journeys')) none('journeys', o.login ? 'Only the login steps were run' : 'No steps were written');
      await part('journeys', 'journeys', async (say) => {
        say(`Running ${plural(o.flows.length, 'journey')}`);
        extra.flows = await runFlows(browser, start.url, o.flows, { shotDir, options, patience: opts.patience });
        for (const f of extra.flows.filter((x) => !x.passed)) onSite([issue('journeys', 'critical', `User journey fails: ${f.name}`, `At "${f.failedAt}": ${f.error}`, 'Watch the video in the report, then repeat the step by hand.')]);
        did('journeys', `${extra.flows.filter((f) => f.passed).length} of ${extra.flows.length} passed`);
      });
      if (on('access') && (o.accounts.length < 2 || loginFailed)) none('access', loginFailed ? 'The login failed' : 'Needs the login steps of two or more accounts');
      await part('access', 'access', async (say) => {
        const t = await access(browser, { startUrl: start.url, accounts: o.accounts, first: { session: options.storageState, landed }, pages, site, options, shotDir, patience: opts.patience, say });
        onSite(t.out);
        if (t.none) none('access', t.none); else did('access', t.note);
      });
      if (!o.people.length && on('personas')) none('personas', 'No persona was chosen');
      await part('personas', 'personas', async (say) => {
        const t = await tryPersonas(browser, { startUrl: start.url, flows: o.flows, passed: extra.flows?.map((f) => f.passed), login: loginFailed ? null : o.login, people: o.people, pages, site, options, shotDir, patience: opts.patience, say });
        if (t.none) { none('personas', t.none); return; }
        extra.personas = t.table; onSite(t.issues); did('personas', t.note);
      });
      await pressure(good.slice(0, 5).map((p) => p.finalUrl));
    }
  } finally { await browser.close(); }

  const report = {
    kind: 'web', target: address, runId, startedAt: new Date(started).toISOString(), durationMs: Date.now() - started, quick: !!opts.quick, finalUrl: found.site?.url,
    devices: o.devices.map((d) => DEVICES[d].name), pagesTested: pages.length, linksChecked: extra.linksChecked || 0, ...extra, manual: found.dead ? [] : manualChecks(found.bare ? 'api' : 'web', pages),
    pages: pages.map(({ url, title, status, issues, screenshots, metrics, actions }) => ({ url, title, status, issues, screenshots, metrics, actions })),
  };
  return finish(report, chosen, outDir, { opened: !found.dead });
}

async function answers(browser, url) {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true });
  try { await ctx.request.get(url, { timeout: 10000, maxRedirects: 3 }); return true; } catch { return false; } finally { await ctx.close(); }
}

module.exports = { runTest, prepare };
