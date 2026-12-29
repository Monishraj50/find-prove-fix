// Runs all website tests in a good order and collects one report.
const path = require('path');
const fs = require('fs');
const os = require('os');
const DEVICES = require('../devices');
const { METHODS, choose, planned } = require('../methods');
const { finish, newRun } = require('../finish');
const { toCheck, judge } = require('../again');
const { manualChecks } = require('../manual');
const { issue, attempt, pool, some, number, wait, firstLine } = require('../util');
const { launch, recordMetrics, guardedContext, HANG } = require('./browser');
const { album, takePictures } = require('./pictures');
const { crawl, PARALLEL } = require('./crawl');
const { checkLinks } = require('./links');
const { explore, tryForms, monkey } = require('./interact');
const { parseFlows, runFlows } = require('./journeys');
const { choosePeople } = require('../personas');
const { guardOf, split, bare, loginsFor } = require('../settings');
const { tryPersonas } = require('./personas');
const { access } = require('./access');
const api = require('./api');
const siteTests = require('./site');
const screens = require('./screens');
const { recovery, slowPhone, memory } = require('./resilience');
const { loadTest, stressTest } = require('./load');
const { scan } = require('./scan');

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const FIRST = 83, LAST = 96; // so many percent of a run are ready after the first and the second look. The rest is for the pictures
const SURE = ['personas', 'load', 'stress']; // people try everything twice themselves, and the other two measure hundreds of requests

/** Checks everything the user typed before a test starts. Errors are written for people. */
function prepare(address, opts = {}) {
  const guard = guardOf(String(address || '').trim(), opts.env), text = bare(address).trim(), local = /^(localhost|127\.|\[::1\])/.test(text), guessed = !/^https?:/i.test(text) && !local;
  let url;
  try { url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `${local ? 'http' : 'https'}://${text}`); } catch { /* reported below */ }
  if (!url && /@/.test(text)) throw new Error('The name and the password in the address cannot be read. Write / as %2F, ? as %3F and # as %23');
  if (!url || !/^https?:$/.test(url.protocol) || !(/\.|^localhost$|^\[/.test(url.hostname))) throw new Error(`"${text}" is not a web address. Example: https://example.com`);
  const known = (list, all, what) => { const bad = (list || []).filter((x) => !all.includes(x)); if (bad.length) throw new Error(`Unknown ${what}: ${bad.join(', ')}. Choose from: ${all.join(', ')}`); };
  known(opts.devices, Object.keys(DEVICES), 'screen');
  known(opts.browsers, ['firefox', 'webkit'], 'browser');
  const accounts = parseFlows(opts.login, opts.env);
  // The login of a protected server belongs to this server alone. Nobody else gets it, also when somebody else asks.
  const flows = parseFlows(opts.flows, opts.env), description = split(opts.openapi || '', opts.env, 'The description of the API'), hosts = [url.host, /^www\./.test(url.host) ? url.host.slice(4) : `www.${url.host}`], origins = (url.protocol === 'https:' && !guessed ? ['https:'] : ['http:', 'https:']).flatMap((p) => hosts.map((h) => `${p}//${h}`));
  const door = [...(guard ? origins.map((origin) => ({ username: guard.username, password: guard.password, origin })) : []), ...[description, ...[...accounts, ...flows].flatMap((f) => f.steps)].flatMap((x) => x.door || [])];
  return {
    startUrl: url.href, target: text, guard: guard?.kept, door: door.length ? door : undefined, guessed, single: opts.again === false, patience: opts.patience,
    chosen: choose('web', opts), maxPages: number(opts.maxPages, 'Pages', 1, 500, 20),
    devices: opts.devices || Object.keys(DEVICES), browsers: opts.browsers || ['firefox', 'webkit'],
    login: accounts[0], accounts, flows, people: choosePeople('web', opts.personas, opts.ownPersonas), apiList: api.parseApiList(opts.api, opts.env), openapi: description.target,
    load: { users: number(opts.load?.users, 'Visitors', 1, 200, 10), seconds: number(opts.load?.seconds, 'Seconds', 1, 3600, 5) }, stress: { maxUsers: number(opts.stress?.maxUsers, 'Most visitors', 5, 200, 80) },
    seed: number(opts.seed, 'Seed', 0, 4294967295, 1 + Math.floor(Math.random() * 9999)),
  };
}

/** Shows how far a look is, even when several tests run side by side: { phase, message, percent, tests (running now), ready (just finished), picture }. */
function progress(tell, total) { // total() can become smaller when a test turns out not to fit
  const parts = new Map();
  let percent = 0;
  return (name, weight, tests = []) => {
    const say = (message, done = 0, count = 1, more) => {
      parts.set(name, Math.max(parts.get(name) || 0, weight * Math.min(1, done / (count || 1))));
      percent = Math.min(100, (100 * [...parts.values()].reduce((a, b) => a + b, 0)) / Math.max(total(), 1));
      tell({ phase: name, message, percent, tests, ...more });
    };
    say.picture = (picture, page) => tell({ phase: name, percent, picture, page });
    say.ready = (message) => say(message, 1, 1, { tests: [], ready: tests });
    return say;
  };
}

const WEIGHT = { crawl: 30, clicking: 14, forms: 6, monkey: 6, site: 6, screens: 14, regions: 4, browsers: 14, network: 5, recovery: 4, memory: 5, journeys: 5, access: 6, personas: 20, scan: 6, load: 6, stress: 14 };
const IN_CRAWL = ['functional', 'content', 'speed', 'accessibility', 'keyboard', 'zoom']; // these look at a page while it is open for the first time
const FOR_API = ['crawl', 'site', 'scan', 'load', 'stress']; // what is left when there is only an API

/**
 * Runs the chosen tests once. For the second look, `again` holds the first one (`first`) and what must be looked at (`todo`).
 * Then only the tests and pages are repeated in which something was found. book: where the pictures of problems go (pictures.js).
 */
async function look(browser, o, chosen, { shotDir, tell, again, book }) {
  const on = (id) => chosen.get(id).on, first = again?.first, todo = again?.todo;
  // Must this test look at the whole site (wide), or at this page (at)? In the first look always.
  const wide = (id) => on(id) && (!again || todo.site.has(id)), at = (id, url) => (!again ? on(id) : !!(url ? todo.pages.get(id)?.has(url) : todo.pages.get(id)?.size)), due = (id) => wide(id) || at(id);
  const did = (id, note) => { if (chosen.get(id).on) chosen.get(id).note = note; }, none = (id, note) => chosen.set(id, { on: false, note }), held = (id, note) => chosen.set(id, { on: false, blocked: true, note }); // held: it was wanted, but something is in the way
  const step = progress(tell, () => Object.entries(WEIGHT).reduce((s, [k, w]) => s + ((chosen.has(k) && !on(k)) || (found?.bare && !FOR_API.includes(k)) ? 0 : w), 0));
  const extra = {}, options = { ignoreHTTPSErrors: true, ...(o.door && { httpCredentials: loginsFor(o.door) }), ...first?.options };
  const worked = new Set(), check = (id, fn) => attempt(id, start.issues, fn); // worked: tests that look at each page and got through on at least one
  let pages = [], found, start, landed = first?.landed, loginFailed = null, badLinks = first?.badLinks, failedCalls = first?.failedCalls;
  /** Runs one part. If it breaks, the report says so and all other parts still run. */
  const part = async (ids, name, fn) => {
    const mine = [].concat(ids).filter(due);
    if (!mine.length) return;
    const log = step(name, WEIGHT[name] || 1, mine);
    const broke = await attempt(mine[0], pages[0].issues, () => fn(log).then(() => []));
    if (broke) for (const id of mine.slice(1)) if (!chosen.get(id).note) pages[0].issues.push({ ...broke, method: id });
    log.ready('Done');
  };
  const onSite = (list) => pages[0].issues.push(...list.map((i) => ({ ...i, site: true })));
  const result = () => {
    // A page can also hang in the middle of a test that does not expect it.
    for (const url of new Set(browser.hung.splice(0))) {
      const p = pages.find((x) => [x.url, x.finalUrl].includes(url.split('#')[0])) || pages[0];
      if (!p.issues.some((i) => i.title.startsWith(HANG.title))) p.issues.push({ ...issue('functional', 'critical', HANG.title, `In the middle of a test, at ${url}. The script was stopped after 20 seconds`, HANG.fix, { did: ['Open the page', 'Use it for a while'], see: HANG.see }), once: true });
    }
    return { pages, found, extra, options, landed, badLinks, failedCalls, chosen };
  };

  const log = step('crawl', WEIGHT.crawl, IN_CRAWL.filter((id) => due(id)));
  let onlyFirstLogin = null;
  if (o.login && !again) {
    log('Logging in');
    const go = async () => (await runFlows(browser, o.startUrl, [o.login], { shotDir, options, prefix: 'login', keepSession: true, patience: o.patience }))[0];
    let r = await go();
    if (!r.passed && !o.single) { // everything behind the login depends on it, so it gets its second try at once
      log('Logging in, second try');
      const failed = r;
      r = await go();
      r.again = r.passed ? 'passed' : 'failed';
      if (r.passed) onlyFirstLogin = failed;
    }
    if (r.passed) { options.storageState = r.session; landed = r.landed; } else loginFailed = r;
    delete r.session; delete r.landed; // the address can hold what was typed
    extra.login = r;
  }
  const ctx = await browser.newContext({ ...DEVICES.desktop.options, ...options, serviceWorkers: 'block' });
  await ctx.addInitScript(recordMetrics);
  const isApi = async (site, body) => !!(o.apiList.length || o.openapi || (await api.readDescription(ctx.request, site.origin, undefined, { url: site.url, body }).catch(() => null)));
  const visit = (more) => crawl(ctx, o.startUrl, { maxPages: o.maxPages, door: o.door, shotDir, on: at, chosen: on, worked, log, isApi, retry: !again && !o.single, ...more });
  if (!again || first.found.bare) found = await visit();
  else {
    const list = new Set([...todo.pages].filter(([id]) => id !== 'links').flatMap(([, urls]) => [...urls])); // links are asked without opening their pages
    const seen = await visit({ again: { site: first.found.site, pages: first.pages.filter((p, i) => !i || list.has(p.url)) } });
    found = { ...first.found, pages: seen.pages, scripts: seen.scripts };
  }
  pages = found.pages;
  if (found.dead && !again && !o.single && /cannot be opened|gives an error|stops responding/.test(pages[0].issues[0].title) && !/does not exist/.test(pages[0].issues[0].detail)) { // a server that restarts at this moment is not a broken site
    log('The site does not open. Trying once more in a few seconds');
    await wait(Math.min(5000, o.patience ?? 5000));
    const second = await visit(), problem = pages[0].issues[0];
    if (second.dead) problem.twice = true; else { found = second; pages = found.pages; onSite([{ ...problem, once: true }]); }
  }
  if (onlyFirstLogin) onSite([{ ...issue(on('journeys') ? 'journeys' : 'functional', 'critical', 'Login steps failed', `At "${onlyFirstLogin.failedAt}": ${onlyFirstLogin.error}`, 'The second try worked. If this happens again, look for something that is slow or changes on the login page.', onlyFirstLogin.proof), once: true }]);
  log.ready('Pages found');
  const { site } = found;
  [start] = pages;

  const testApi = async (say) => {
    const mine = pages.filter((p) => found.bare || at('api', p.url)), calls = mine.flatMap((p) => { p.issues.push(...api.gradeCalls(p.api || []).map((i) => ({ ...i, site: !!found.bare }))); return p.api || []; }), notes = [], keys = o.apiList.headers;
    if (calls.length && !found.bare) notes.push(plural(calls.length, 'background call'));
    if (!wide('api')) return [];
    const own = again ? o.apiList.filter((c) => failedCalls.includes(c)) : o.apiList; // these may really send data, so only the failed ones are repeated
    if (own.length) { say('Running your API tests'); const r = await api.runApiList(ctx.request, site.origin, own); onSite(r.issues); failedCalls = r.failed; notes.push(`${r.passed} of ${r.total} own tests passed`); }
    say('Reading the description of the API');
    const doc = await api.readDescription(ctx.request, site.origin, o.openapi, found.bare ? { url: site.url, body: start.body } : undefined);
    const r = doc && (await api.testDescription(ctx.request, site.origin, doc, { loggedIn: !!(options.storageState || o.guard), keys, shown: o.apiList.shown }));
    if (r) { extra.described = true; onSite(r.issues); notes.push(`${plural(r.tested, 'request')} from ${doc.from}${r.skipped ? `, ${r.skipped} skipped because an example value is missing` : ''}${r.writes ? `. ${plural(r.writes, 'operation')} that can change data ${r.writes === 1 ? 'was' : 'were'} left out` : ''}`); }
    if (notes.length) did('api', notes.join('; ')); else if (!found.bare) none('api', 'The pages made no background calls, and no API description was found');
    return r?.fine || [];
  };
  /** The tests that need the permission of the owner, one after the other. */
  const pressure = async (urls) => {
    await part('scan', 'scan', async (say) => { const r = await scan(ctx, site, again ? first.found : found, say); onSite(r.out); did('scan', r.note); });
    await ctx.close();
    if (!urls.length) for (const id of ['load', 'stress']) if (on(id)) none(id, 'No address answers without an error');
    await part('load', 'load', async (say) => { say(`Load test with ${o.load.users} visitors`); const r = await loadTest(urls, { ...o.load, door: o.door }); extra.load = r.stats; onSite(r.issues); did('load', `${o.load.users} visitors for ${o.load.seconds} seconds`); });
    await part('stress', 'stress', async (say) => { const r = await stressTest(urls, { ...o.stress, door: o.door }, say); extra.stress = r.stats; onSite(r.issues); did('stress', r.stats.broke ? `Limit found at ${r.stats.steps.at(-1).users} visitors` : `Up to ${r.stats.limit} visitors without trouble`); });
  };

  if (found.dead) { for (const m of METHODS.web) if (m.id !== 'functional') none(m.id, 'The site could not be opened'); return result(); }
  if (found.bare) {
    extra.onlyApi = true;
    for (const m of METHODS.web) if (on(m.id) && !['api', 'errors', 'security', 'scan', 'load', 'stress', 'regression'].includes(m.id)) none(m.id, 'There is no web page at this address, only an API');
    if (loginFailed) onSite([{ ...issue('api', 'major', 'Login steps failed', `At "${loginFailed.failedAt}": ${loginFailed.error}`, 'Login steps are for web pages. For an API, write the key into your API tests, such as: header Authorization: Bearer $KEY', loginFailed.proof), what: 'login', twice: !!loginFailed.again }]);
    let fine = [];
    await part('api', 'api', async (say) => {
      fine = await testApi(say);
      if (chosen.get('api').note) return;
      did('api', 'Only this one address was called');
      onSite([issue('api', 'info', 'Only one address of the API was tested', 'No description (OpenAPI or Swagger) was found at the usual places', 'Give the address of the description, or write your own API tests, such as: GET /orders -> 200 has total', { hint: true })]);
    });
    await part(['errors', 'security'], 'site', async (say) => {
      say('Checking wrong addresses and the certificate');
      if (wide('errors')) await check('errors', async () => { onSite(await siteTests.errorPages(ctx, site, { onlyApi: true })); did('errors', '4 wrong addresses tried'); });
      if (wide('security')) await check('security', async () => { onSite(await siteTests.security(browser, ctx, site, start, found.scripts, o.door)); did('security', 'The certificate and the settings of this address'); });
    });
    await pressure([...new Set([...(start.status < 400 ? [start.finalUrl] : []), ...fine])].slice(0, 5));
    return result();
  }

  did('functional', plural(pages.length, 'page') + (found.untested ? `, ${found.untested} more found but not tested` : ''));
  for (const id of IN_CRAWL.slice(1)) if (on(id) && worked.has(id)) did(id, `${plural(pages.filter((p) => p.dom && !p.issues.some((i) => i.method === id && i.broke)).length, 'page')} checked`);
  if (loginFailed) onSite([{ ...issue(on('journeys') ? 'journeys' : 'functional', 'critical', 'Login steps failed', `At "${loginFailed.failedAt}": ${loginFailed.error}. Pages behind the login were not tested`, 'Correct the login steps and run the test again.', loginFailed.proof), twice: !!loginFailed.again }]);
  if (found.refused.length) onSite([issue('functional', 'info', 'Some pages need a login or refuse test programs', some(found.refused), 'Add login steps to test these pages too.', { hint: true })]);
  // whole: everything the first look has seen of the site. Some tests need this picture, not that of a few pages.
  const good = pages.filter((p) => p.dom), whole = again ? first.pages.filter((p) => p.dom) : good, these = (id) => good.filter((p) => at(id, p.url));
  const safe = { ...(await guardedContext(browser, { ...DEVICES.desktop.options, ...options })), book };
  await safe.ctx.addInitScript(recordMetrics);

  await part('api', 'api', testApi);

  // Requests without a browser run beside the clicking. Both only wait for the server.
  await Promise.all([
    part(['clicking', 'forms'], 'clicking', async (say) => {
      const tried = new Map(), forms = new Set(), click = these('clicking'), form = these('forms'), list = good.filter((p) => click.includes(p) || form.includes(p));
      let done = 0, sent = 0, left = 0;
      await pool(list, PARALLEL, async (p) => {
        say(`Clicking through ${p.url}`, done++, list.length);
        if (click.includes(p)) left += await explore(safe, p, tried);
        if (form.includes(p)) sent += await tryForms(safe, p, forms);
      });
      if (on('clicking')) { const n = good.reduce((s, p) => s + (p.actions || []).filter((a) => !/skipped|checked under/.test(a.result)).length, 0); if (n) did('clicking', `${plural(n, 'control')} used, nothing was submitted${left ? `. ${left} more were left out, because there are so many on one page` : ''}`); else none('clicking', 'The pages have no buttons or other controls'); }
      if (on('forms')) { const all = good.reduce((s, p) => s + p.dom.forms.filter((f) => f.fields.length).length, 0); if (all) did('forms', `${plural(all, 'form')} checked, ${sent} tried out. Nothing was sent`); else none('forms', 'The site has no forms'); }
    }),
    part(['links', 'errors', 'security', 'seo'], 'site', async (say) => {
      if (at('links')) await check('links', async () => {
        const r = await checkLinks(ctx, again ? { links: new Map([...found.links].filter(([u]) => badLinks.has(u))), status: new Map(), site } : found, say);
        badLinks = r.bad;
        if (again) for (const url of r.issues.keys()) if (!pages.some((p) => p.url === url)) pages.push({ url, issues: [] });
        for (const p of pages) p.issues.push(...(r.issues.get(p.url) || []));
        extra.linksChecked = r.checked;
        if (r.checked) did('links', `${plural(r.checked, 'link')} checked${r.skipped ? `, ${r.skipped} skipped because ${r.skipped === 1 ? 'it' : 'they'} could change something` : ''}`); else none('links', 'The pages have no links');
      });
      say('Checking error pages, certificate and search engine files', 0.6);
      if (wide('errors')) await check('errors', async () => { onSite(await siteTests.errorPages(ctx, site)); did('errors', '4 wrong addresses tried'); });
      if (wide('security')) await check('security', async () => { const { scripts } = again ? first.found : found; onSite(await siteTests.security(browser, ctx, site, start, scripts, o.door)); did('security', `${plural(scripts.size, 'script file')} compared with a list of known security holes`); });
      if (wide('seo')) await check('seo', async () => { onSite(await siteTests.seo(ctx, site, again ? first.found : found)); did('seo', `${plural(whole.length, 'page')}, robots.txt and sitemap`); });
    }),
  ]);

  await Promise.all([
    part('monkey', 'monkey', async (say) => {
      const three = again ? these('monkey') : good.slice(0, 3);
      let n = 0, done = 0;
      await pool(three, 3, async (p, i) => { p.seed ??= o.seed + i; n += await monkey(safe, p, { seed: p.seed }); say(`Random use of ${p.url}`, ++done, three.length); });
      did('monkey', `${n} random actions on ${plural(three.length, 'page')}, seed ${o.seed}`);
      extra.seed = o.seed;
    }),
    part('phones', 'screens', async (say) => {
      const names = o.devices.filter((d) => !again || d === 'desktop' || todo.devices.has(DEVICES[d].name)), phones = names.filter((d) => d !== 'desktop').map((d) => DEVICES[d].name);
      await screens.onDevices(browser, these('phones'), names, { shotDir, options, log: say, worked });
      if (phones.length && worked.has('phones')) did('phones', `${phones.join(', ')}. Simulated screens, not real devices`); else if (!phones.length) none('phones', 'No phone or tablet was chosen');
    }),
    part(['languages', 'privacy', 'pwa'], 'regions', async (say) => {
      if (at('languages')) await check('languages', async () => { await screens.inRegions(browser, these('languages').sort((a, b) => a.index - b.index), { options, log: say, book }); });
      if (wide('languages')) await check('languages', async () => {
        const r = await siteTests.languages(ctx, whole);
        onSite(r.out);
        did('languages', `Longer texts, right-to-left, and ${plural(Math.min(4, good.length), 'page')} in 2 other regions. ${r.count > 1 ? `${r.count} language versions found` : 'The site offers one language'}`);
      });
      if (wide('privacy')) await check('privacy', async () => { const r = await siteTests.privacy(browser, site, whole, options); onSite(r.out); did('privacy', r.note); });
      if (wide('pwa')) await check('pwa', async () => { const r = await siteTests.pwa(browser, site, whole, options); if (r.none) { none('pwa', r.none); return; } onSite(r.out); did('pwa', r.note); });
    }),
  ]);
  await part('browsers', 'browsers', async (say) => {
    const r = await screens.inBrowsers(these('browsers'), o.browsers.filter((b) => !again || todo.devices.has(screens.NAMES[b])), { shotDir, options, log: say, book });
    extra.browsers = ['Chrome', ...r.tested];
    const missing = r.missing.length ? `${r.missing.map((b) => screens.NAMES[b]).join(' and ')} not installed (run: npx playwright install ${r.missing.join(' ')})` : '';
    if (r.tested.length) did('browsers', [r.tested.join(', '), missing].filter(Boolean).join('. ')); else if (missing) held('browsers', missing); else none('browsers', 'No other browser was chosen');
  });

  // Each of these measures time or memory, so it runs alone.
  await part('network', 'network', async (say) => { say(`Slow phone: ${start.url}`); const { options: phone } = DEVICES.small, own = await browser.newContext({ ...options, ...phone }); await own.addInitScript(recordMetrics); const m = await slowPhone(own, start, book, phone.viewport).finally(() => own.close()); did('network', m ? `Main content after ${(m.lcp / 1000).toFixed(1)} seconds on slow 4G` : 'The page did not finish'); });
  await part('recovery', 'recovery', async (say) => { say('Switching off API, outside services and connection'); did('recovery', `Tried: ${(await recovery(browser, { ...DEVICES.desktop.options, ...options, serviceWorkers: 'block' }, start, site, book)).join(', ')}`); });
  await part('memory', 'memory', async (say) => { say('Measuring memory'); const m = await memory(safe.ctx, start); if (m.skipped) held('memory', `Not measured, ${m.skipped}`); else did('memory', `${m.from} to ${m.to} MB in ${m.rounds} rounds`); });
  await safe.ctx.close();

  if (!o.flows.length && on('journeys')) none('journeys', o.login ? 'Only the login steps were run' : 'No steps were written');
  await part('journeys', 'journeys', async (say) => {
    say(`Running ${plural(o.flows.length, 'journey')}`);
    extra.flows = await runFlows(browser, start.url, o.flows, { shotDir, options, patience: o.patience });
    for (const [i, f] of extra.flows.entries()) if (!f.passed) {
      if (!o.single) { // the personas depend on it, so it gets its second try at once
        say(`Second try: ${f.name}`);
        const [second] = await runFlows(browser, start.url, [o.flows[i]], { shotDir, options, prefix: 'again', patience: o.patience });
        f.again = second.passed ? 'passed' : 'failed';
        for (const file of [second.video, second.screenshot]) if (file) fs.rmSync(path.join(shotDir, '..', file), { force: true });
      }
      onSite([{ ...issue('journeys', 'critical', `User journey fails: ${f.name}`, `At "${f.failedAt}": ${f.error}`, 'Watch the video in the report, then repeat the step by hand.', f.proof), ...(f.again && { [f.again === 'passed' ? 'once' : 'twice']: true }) }]);
    }
    const late = extra.flows.filter((f) => f.again === 'passed').length;
    did('journeys', `${extra.flows.filter((f) => f.passed).length + late} of ${extra.flows.length} passed${late ? `, ${late} only in the second try` : ''}`);
  });
  if (on('access') && (o.accounts.length < 2 || loginFailed)) none('access', loginFailed ? 'The login failed' : 'Needs the login steps of two or more accounts');
  await part('access', 'access', async (say) => {
    const t = await access(browser, { startUrl: start.url, accounts: o.accounts, first: { session: options.storageState, landed }, pages: whole, site, options, shotDir, patience: o.patience, say });
    extra.accounts = t.accounts; onSite(t.out);
    if (t.none) none('access', t.none); else did('access', t.note);
  });
  if (!o.people.length && on('personas')) none('personas', 'No persona was chosen');
  await part('personas', 'personas', async (say) => {
    const t = await tryPersonas(browser, { startUrl: start.url, flows: o.flows, passed: extra.flows?.map((f) => f.passed || f.again === 'passed'), login: loginFailed ? null : o.login, people: o.people, pages, site, options, shotDir, patience: o.patience, book, say });
    if (t.none) { none('personas', t.none); return; }
    extra.personas = t.table; onSite(t.issues); did('personas', t.note);
  });
  await pressure(good.slice(0, 5).map((p) => p.finalUrl));
  return result();
}

/** Repeats what found something, and marks what does not come back. Returns what the report says about it. */
async function lookAgain(browser, o, first, tell) {
  const { pages, found } = first, todo = toCheck(pages, { sure: SURE, all: ['links'] });
  if (found.dead || !todo.issues.size) return null;
  const began = Date.now(), shotDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-again-')), chosen = new Map([...first.chosen].map(([id, m]) => [id, { on: m.on && (todo.site.has(id) || todo.pages.has(id)), note: '' }]));
  try {
    const second = await look(browser, o, chosen, { shotDir, tell, again: { first, todo } }), result = judge(pages, second.pages, todo, { exact: ['links'] });
    return { ...result, ms: Date.now() - began };
  } catch (e) { return { checked: 0, once: 0, failed: firstLine(e) }; } finally { fs.rmSync(shotDir, { recursive: true, force: true }); }
}

async function runTest(address, opts = {}) {
  const o = prepare(address, opts), { chosen } = o, { started, runId, outDir } = newRun(opts.outDir), shotDir = path.join(outDir, 'screenshots'), tell = opts.onProgress || (() => {});
  fs.mkdirSync(shotDir, { recursive: true });
  tell({ phase: 'plan', message: 'Starting the browser', percent: 0, plan: planned(chosen) });
  const browser = await launch(), share = o.single ? LAST : FIRST, book = album(outDir);
  let first, again;
  try {
    if (o.guessed && !(await answers(browser, o.startUrl))) { const plain = o.startUrl.replace(/^https:/, 'http:'); if (await answers(browser, plain)) o.startUrl = plain; }
    first = await look(browser, o, chosen, { shotDir, book, tell: (e) => tell({ ...e, percent: Math.round((e.percent * share) / 100) }) });
    if (!o.single) again = await lookAgain(browser, o, first, (e) => e.message && tell({ ...e, phase: 'again', message: e.message === 'Done' ? 'Done' : `Second look. ${e.message}`, percent: Math.round(share + (e.percent * (LAST - share)) / 100) }));
    await takePictures(browser, first.pages, book, { options: first.options, say: (message, done, count) => tell({ phase: 'proof', message, percent: Math.round(LAST + ((99 - LAST) * done) / count) }) });
  } finally { await browser.close(); }

  const { pages, found, extra } = first;
  for (const f of [extra.login, ...(extra.flows || [])]) delete f?.proof; // it is with the finding
  // A test that broke off cannot say that all is well. What it found until then counts.
  for (const [id, m] of chosen) {
    const mine = m.on && !m.note ? pages.flatMap((p) => p.issues.filter((i) => i.method === id)) : [], broke = mine.find((i) => i.broke);
    if (!broke) continue;
    if (mine.some((i) => i.severity !== 'info')) { Object.assign(m, { blocked: true, note: `Not complete. ${broke.detail}` }); continue; }
    chosen.set(id, { on: false, blocked: true, note: `Not finished. ${broke.detail}` });
    for (const p of pages) p.issues = p.issues.filter((i) => i.method !== id);
  }
  // A page that does not open is mentioned also when nobody asked for this test. Then it is only a note: the other tests could not look at it.
  if (!chosen.get('functional').on && !found.dead) for (const p of pages) for (const i of p.issues) if (i.method === 'functional') i.severity = 'info';
  const report = {
    kind: 'web', target: o.target, runId, startedAt: new Date(started).toISOString(), durationMs: Date.now() - started, quick: !!opts.quick, finalUrl: found.site?.url,
    devices: o.devices.map((d) => DEVICES[d].name), pagesTested: pages.length, linksChecked: extra.linksChecked || 0, untested: found.untested || undefined, ...extra, ...(again && { again }), manual: found.dead ? [] : manualChecks(found.bare ? 'api' : 'web', pages),
    pages: pages.map(({ url, title, status, issues, screenshots, metrics, actions, dom }) => ({ url, title, status, ...(!dom && !found.bare && { unseen: true }), issues: issues.map(({ needs, broke, ...i }) => i), screenshots, metrics, actions })), // unseen: it gave an error, so the other tests could not look at it
  };
  book.tidy(report.pages);
  return finish(report, chosen, outDir, { opened: !found.dead, settings: { ...opts, guard: o.guard, door: o.door } });
}

async function answers(browser, url) {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true });
  try { await ctx.request.get(url, { timeout: 10000, maxRedirects: 3 }); return true; } catch { return false; } finally { await ctx.close(); }
}

module.exports = { runTest, prepare };
