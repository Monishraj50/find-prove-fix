// Finds the pages of a site and tests each of them on a desktop screen.
const path = require('path');
const checks = require('./page-checks');
const people = require('./people');
const { libraryIssues } = require('./libraries');
const { findSecrets } = require('../secrets');
const { isRiskyAddress } = require('./safety');
const { clearOverlays, explain, hung, HANG } = require('./browser');
const { answered } = require('../proof');
const { issue, attempt, wait, pool, firstLine } = require('../util');

const PARALLEL = 4; // pages tested at the same time
const FILE = /\.(pdf|zip|gz|tar|7z|rar|png|jpe?g|gif|svg|webp|avif|ico|mp[34]|webm|mov|wav|docx?|xlsx?|pptx?|csv|exe|dmg|pkg|apk|aab|ipa|iso|css|m?js|json|xml|rss|atom|txt|woff2?)$/i;
const TRACKING = /^(utm_\w+|gclid|gbraid|wbraid|fbclid|msclkid|mc_[ce]id|igshid|ref_src|_ga|_gl|yclid|dclid)$/i;
const NEEDS_ACCESS = new Set([401, 403, 407, 429, 451, 999]); // "log in first" or "not for robots", not broken
const DATA = /json|xml|yaml|text\/plain|graphql/; // what an API sends. Pictures, styles and the like are files

/** One spelling per page: no tracking codes and no #part, except where # is the page itself (#/cart). */
function clean(address) {
  let u;
  try { u = new URL(address); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  if (!/^#!?\//.test(u.hash)) u.hash = '';
  for (const k of [...u.searchParams.keys()].filter((x) => TRACKING.test(x))) u.searchParams.delete(k);
  return u.href;
}

/** Pages made from one template, such as /product/1 and /product/2, are the same kind. */
function kindOf(address) {
  const u = new URL(address), parts = (u.pathname + u.hash.replace(/^#!?/, '/')).split('/').filter(Boolean);
  return (parts.length > 1 ? `${parts.slice(0, -1).join('/')}/*` : (parts[0] || '').replace(/\d+/g, '*')) + '?' + [...u.searchParams.keys()].sort();
}

/** The site under test. www.example.com and example.com count as one. */
function siteOf(address) {
  const host = (u) => { try { return new URL(u).host.replace(/^www\./, ''); } catch { return ''; } };
  return { url: address, origin: new URL(address).origin, has: (u) => host(u) === host(address) };
}

/** Writes down everything a page does while it loads. */
function listen(page, scripts) {
  const raw = { scriptErrors: [], consoleErrors: [], stacks: new Map(), failed: [], files: [], api: [], mixed: [], scripts: [], headers: {}, html: '', bytes: 0, requests: 0, main: null, jobs: [], open: new Set() }; // open: what is still loading
  const error = (list, text, stack) => { list.push(text.slice(0, 300)); if (!raw.stacks.has(text.slice(0, 300))) raw.stacks.set(text.slice(0, 300), stack || ''); };
  page.on('pageerror', (e) => error(raw.scriptErrors, String(e.message), e.stack));
  // "Failed to load resource" repeats what is already recorded below, with less detail.
  page.on('console', (m) => m.type() === 'error' && !/^Failed to load resource|ERR_BLOCKED_BY_CLIENT/.test(m.text()) && error(raw.consoleErrors, m.text(), m.location().url && `${m.location().url}:${m.location().lineNumber + 1}:${m.location().columnNumber + 1}`));
  page.on('request', (r) => { raw.requests++; raw.open.add(r); if (/^http:/.test(r.url()) && /^https:/.test(page.url())) raw.mixed.push(r.url()); });
  page.on('requestfailed', (r) => {
    raw.open.delete(r);
    const reason = r.failure()?.errorText || 'failed';
    if (!/ERR_ABORTED|ERR_BLOCKED_BY_CLIENT|NS_BINDING_ABORTED/.test(reason)) raw.failed.push({ url: r.url(), reason, type: r.resourceType() });
  });
  page.on('response', (r) => {
    const q = r.request();
    if (q.isNavigationRequest() && q.frame() === page.mainFrame()) raw.main = r;
    else if (r.status() >= 400 && !/^(fetch|xhr)$/.test(q.resourceType())) raw.failed.push({ url: r.url(), reason: `HTTP ${r.status()}`, type: q.resourceType() });
  });
  page.on('requestfinished', (q) => raw.open.delete(q) && raw.jobs.push((async () => {
    const r = await q.response(), h = r.headers(), kind = q.resourceType(), url = r.url();
    const size = (await q.sizes()).responseBodySize;
    raw.bytes += size;
    if (r.status() < 400) raw.files.push({ url, kind, size, type: h['content-type'] || '', encoding: h['content-encoding'], cached: /max-age=[1-9]|immutable/.test(h['cache-control'] || '') || !!h.expires });
    if (/^(fetch|xhr)$/.test(kind)) {
      const call = { method: q.method(), url, status: r.status(), ms: Math.round(q.timing().responseEnd) };
      if (call.status < 400 && call.status !== 204 && /json/.test(h['content-type'] || '')) try { JSON.parse(await r.text()); } catch (e) { call.badJson = e instanceof SyntaxError; }
      if (call.status >= 400 || call.badJson || call.ms > 1000) Object.assign(call, { headers: h, body: (await r.text().catch(() => '')).slice(0, 1500) });
      raw.api.push(call);
    }
    if (kind === 'script' && r.status() < 400) {
      raw.scripts.push(url);
      if (!scripts.has(url)) scripts.set(url, r.text().catch(() => ''));
    }
  })().catch(() => {})));
  return raw;
}

/** Opens an address. Returns 'file' for downloads. Tries twice, because connections hiccup. */
async function open(page, url) {
  for (let left = 1; ; left--) {
    try { await page.goto(url, { waitUntil: 'load', timeout: 30000 }); return 'page'; } catch (e) {
      if (/Download is starting|ERR_ABORTED/.test(e.message)) return 'file';
      if (/ERR_HTTP_RESPONSE_CODE_FAILURE/.test(e.message)) return 'page'; // an error without a text. The browser shows its own page, and the status tells the rest
      if (/Timeout/.test(e.message) && page.url() !== 'about:blank' && (await page.evaluate(() => !!document.body?.innerText.trim()).catch(() => false))) return 'unfinished';
      if (!left || /Timeout|NAME_NOT_RESOLVED|CONNECTION_REFUSED|ERR_CERT|REDIRECTS/.test(e.message)) throw e;
      await wait(500);
    }
  }
}

async function testPage(ctx, url, env) {
  const page = await ctx.newPage(), first = !env.site, rec = { url, title: '', status: null, issues: [], links: [], api: [], screenshots: {}, metrics: {} };
  let result;
  try { result = await testOpen(page, rec, url, env); } catch (e) { if (!hung(page)) throw e; } finally { await page.close().catch(() => {}); }
  if (!hung(page) || result?.skip) return result;
  // Nobody can use a page that hangs. Like one that gives an error, it is left out by the other tests, and it is not the first of several pages with the same content.
  if (first) env.dead = true;
  for (const [print, u] of env.prints) if (u === url) env.prints.delete(print);
  return Object.assign(rec, { dom: undefined, issues: [issue('functional', 'critical', HANG.title, HANG.detail, HANG.fix, { did: ['Open the page'], see: HANG.see })] });
}
const ASKS = /^\s*(basic|digest|ntlm|negotiate)\b/im; // the server itself asks for a name and a password, and not a page of it
/** What to say then. Some browsers show the answer of such a server, others give only an error. */
function refusal(address, door) {
  const { protocol, host, origin } = new URL(address), sent = door?.some((d) => d.origin === origin);
  return ['Site refuses the test browser', `HTTP 401. ${sent ? 'The server does not accept the name and the password in the address' : `The server ${host} asks for a name and a password`}`,
    sent ? 'Check both. In a password, write / as %2F, ? as %3F and # as %23.' : `Write both into the address: ${protocol}//name:password@${host}. The password does not appear in the report.`];
}
async function testOpen(page, rec, url, env) {
  const on = (id) => env.on(id, url), first = !env.site, old = env.before?.get(url); // old: the same page in the first look
  const raw = listen(page, env.scripts);
  const skip = (why) => ({ ...rec, skip: why });
  const stop = (title, detail, fix, proof) => { env.dead = true; rec.issues.push(issue('functional', 'critical', title, detail, fix, proof)); return rec; }, said = (e) => ({ log: [['Browser', firstLine(e)]] });
  const opened = await open(page, url).catch((e) => e);
  if (opened instanceof Error) {
    if (first) return stop(...(/ERR_INVALID_AUTH_CREDENTIALS/.test(opened.message) ? refusal(url, env.door) : ['Site cannot be opened', explain(opened), 'Check the address and that the site is running.']), said(opened));
    rec.issues.push(issue('functional', 'critical', 'Page does not open', explain(opened), 'Open the address yourself, and check the server log for this page.', said(opened)));
    return rec;
  }
  if (opened === 'file' || !raw.main) { rec.status = 200; return first ? stop('This address is a file, not a page', url, 'Enter the address of a web page or an API.') : skip('file'); }
  await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {});
  rec.status = raw.main.status(); raw.headers = await raw.main.allHeaders().catch(() => raw.main.headers());
  rec.finalUrl = clean(page.url()) || url;
  Object.assign(raw, { url: rec.finalUrl, status: rec.status });
  if (first) {
    const type = raw.headers['content-type'] || 'html', site = siteOf(rec.finalUrl);
    // An API often has nothing at its start address, or asks for a key there. It is an API when somebody described it.
    if (!/html/.test(type) || rec.status >= 400) {
      const body = await raw.main.text().catch(() => ''), data = DATA.test(type) && rec.status < 400;
      if (data || (await env.isApi(site, body))) {
        Object.assign(env, { site, bare: true });
        const call = { method: 'GET', url: rec.finalUrl, status: rec.status, ms: Math.round(raw.main.request().timing().responseEnd) };
        if (on('security')) rec.issues.push(...checks.security({ ...raw, html: body }, null, rec.finalUrl, site.has));
        return Object.assign(rec, { title: 'API', body, api: NEEDS_ACCESS.has(rec.status) || rec.status === 404 ? [] : [call] });
      }
      if (rec.status < 400) return stop('This address is a file, not a page', `${rec.finalUrl} (${type.split(';')[0]})`, 'Enter the address of a web page or an API.');
    }
    if (rec.status === 401 && ASKS.test(raw.headers['www-authenticate'])) return stop(...refusal(rec.finalUrl, env.door), await answered(raw.main));
    if (NEEDS_ACCESS.has(rec.status)) return stop('Site refuses the test browser', `HTTP ${rec.status}. The site needs a login, or it blocks automatic visitors`, 'Add login steps, or allow this computer in the firewall or bot protection of your site.', await answered(raw.main));
    if (rec.status >= 400) return stop('Start page gives an error', `HTTP ${rec.status}`, 'Check the address and the server log. If this is an API, also give the address of its description (OpenAPI).', await answered(raw.main));
    const other = siteOf(url).has(rec.finalUrl) || new URL(url).hostname.split('.').slice(-2).join() === new URL(rec.finalUrl).hostname.split('.').slice(-2).join();
    if (!other && /log-?in|sign-?in|auth|sso|account/i.test(rec.finalUrl)) return stop('Start page leads to a login on another site', rec.finalUrl, 'Add login steps, so the pages behind the login can be tested.');
    env.site = site;
  } else if (!env.site.has(rec.finalUrl)) return skip('other site');
  if (rec.finalUrl !== url && env.taken.has(rec.finalUrl) && !old) return skip('same page');
  env.taken.add(rec.finalUrl).add(url);
  if (rec.status >= 500) { rec.issues.push(issue('functional', 'critical', 'Server error', `HTTP ${rec.status}`, 'Check the server log for this address.', { at: ['body'], did: [], see: `The server answers with HTTP ${rec.status}`, ...(await answered(raw.main)) })); return rec; }
  if (rec.status >= 400) return skip('error');
  if (raw.headers['content-type'] && !/html/.test(raw.headers['content-type'])) return skip('file');
  if (opened === 'unfinished') rec.issues.push(issue('functional', 'major', 'Page never finishes loading', 'A file was still loading after 30 seconds', 'Find the request that never ends in the Network tab of the browser.', { log: [['Still loading after 30 seconds', [...raw.open].slice(0, 6).map((r) => `${r.method()} ${r.url()}`).join('\n')]] }));

  raw.html = await raw.main.text().catch(() => '');
  Object.assign(raw, { start: url === env.startUrl, code: checks.filesOf(page.url(), raw.html, env.scripts, raw.scripts) });
  const dom = await checks.readPage(page);
  if (!first && !old && dom.texts.length && env.prints.has(dom.print)) { env.copies.push([url, env.prints.get(dom.print), !!dom.canonical]); return skip('same page'); }
  env.prints.set(dom.print, url);
  Object.assign(rec, { title: dom.title, dom, headers: raw.headers, source: raw.html.slice(0, 1e6), code: raw.code, index: old ? old.index : env.count++, ...(old && { actions: old.actions, seed: old.seed, first: old }) });
  rec.links = dom.links.map((l) => ({ ...l, href: clean(l.href) || l.href })).filter((l) => /^https?:/i.test(l.href));

  const add = (method, fn) => on(method) && attempt(method, rec.issues, fn, env.worked);
  rec.metrics = await checks.readTimings(page);
  rec.why = await checks.readCauses(page);
  const shot = `p${rec.index}-desktop.png`;
  await page.screenshot({ path: path.join(env.shotDir, shot) }).then(() => { rec.screenshots.desktop = `screenshots/${shot}`; env.log.picture?.(rec.screenshots.desktop, url); }).catch(() => {});
  await Promise.race([Promise.all(raw.jobs), wait(5000)]);
  Object.assign(rec.metrics, { bytes: raw.bytes, requests: raw.requests });
  raw.files.forEach((f) => { f.own = env.site.has(f.url); });
  rec.api = raw.api.filter((c) => env.site.has(c.url) || c.status >= 400);
  rec.scripts = [...new Set(raw.scripts)];
  rec.known = [...new Set(raw.scriptErrors)];
  await add('functional', () => checks.functional(raw, dom, env.site.has));
  await add('content', () => checks.content(dom, raw));
  await add('privacy', () => checks.questions(dom));
  rec.media = dom.media.flatMap((m) => m.files).filter((f) => !raw.failed.some((x) => x.url === f)); // most are not loaded before somebody presses Play
  await add('speed', () => [...checks.speedTimings(rec.metrics, rec.why), ...checks.speedWeight(raw, dom)]);
  await add('security', () => checks.security(raw, dom, rec.finalUrl, env.site.has));
  await add('forms', () => checks.forms(dom));
  await add('seo', () => checks.seo(dom, raw, env.chosen('accessibility')));
  await add('accessibility', () => checks.accessibility(page, raw));
  if (on('keyboard') || on('zoom') || on('languages')) await clearOverlays(page);
  await add('keyboard', () => people.keyboard(page));
  await add('zoom', () => people.zoom(page));
  if (rec.index < 6) await add('languages', () => people.translation(page));
  return rec;
}

/**
 * Visits pages until the limit, choosing different kinds of pages first.
 * retry: pages that do not open get a second try. again: { site, pages } of the first look. Then only these pages are visited.
 */
async function crawl(ctx, startUrl, { maxPages, shotDir, on, chosen = on, worked, log, isApi = async () => false, retry, again, door }) {
  const env = { on, chosen, worked, log, shotDir, isApi, startUrl, door, site: again?.site || null, before: again && new Map(again.pages.map((p) => [p.url, p])), dead: false, bare: false, count: 0, taken: new Set(), prints: new Map(), copies: [], scripts: new Map() };
  const pages = [], links = new Map(), status = new Map(), refused = [], queue = [], seen = new Set([startUrl]), tried = new Map();
  const enqueue = (u) => {
    if (!u || seen.has(u) || !env.site.has(u) || FILE.test(new URL(u).pathname) || isRiskyAddress(u)) return;
    seen.add(u); queue.push({ u, kind: kindOf(u) });
  };
  const next = () => {
    let best = 0, least = Infinity;
    queue.forEach((q, i) => { const n = tried.get(q.kind) || 0; if (n < least) { least = n; best = i; } });
    const [{ u, kind }] = queue.splice(best, 1);
    tried.set(kind, least + 1);
    return u;
  };
  const visit = async (url, failed) => { // failed: the record of the first try, when this is the second one
    log(failed ? `Second try: ${url}` : `Testing ${url}`, pages.length, again ? again.pages.length : Math.min(maxPages, seen.size));
    if (failed) for (const u of [failed.url, failed.finalUrl]) env.taken.delete(u);
    const rec = await testPage(ctx, url, env);
    if (failed) {
      if (!rec.dom) { for (const i of failed.issues) i[rec.skip ? 'once' : 'twice'] = true; return; }
      rec.issues.push(...failed.issues.map((i) => ({ ...i, once: true })));
      pages.splice(pages.indexOf(failed), 1);
    }
    if (rec.status !== null) { status.set(url, rec.status); if (rec.finalUrl) status.set(rec.finalUrl, rec.status); }
    if (NEEDS_ACCESS.has(rec.status)) refused.push(url);
    if (rec.skip) { if (again) pages.push({ ...rec, closed: true }); return; } // it does not open like the first time, so its problems cannot be judged
    if (again && !rec.dom) rec.closed = !env.before.get(url)?.issues.some((i) => rec.issues.some((x) => x.title === i.title));
    pages.push(rec);
    if (again) return;
    for (const l of rec.links) {
      if (!links.has(l.href)) links.set(l.href, { text: l.text, from: new Set() });
      links.get(l.href).from.add(rec.url);
      enqueue(l.href);
    }
    for (const f of rec.media || []) { if (!links.has(f)) links.set(f, { media: true, from: new Set() }); links.get(f).from.add(rec.url); }
  };

  await visit(startUrl);
  if (again) { await pool(again.pages.filter((p) => p.url !== startUrl), PARALLEL, (p) => visit(p.url)); pages.sort((a, b) => again.pages.findIndex((p) => p.url === a.url) - again.pages.findIndex((p) => p.url === b.url)); }
  if (!env.dead && !env.bare && !again) for (const u of await sitemap(ctx, env.site)) enqueue(clean(u));
  const active = new Set();
  let visits = 1;
  const work = async () => {
    while (!env.dead) {
      while (queue.length && active.size < PARALLEL && pages.length + active.size < maxPages && visits < maxPages * 3) {
        const url = next();
        if (env.taken.has(url)) continue;
        visits++;
        const job = visit(url).finally(() => active.delete(job));
        active.add(job);
      }
      if (!active.size) break;
      await Promise.race(active);
    }
  };
  await work();
  // A page that did not open may have met a server that was busy for a moment. If it opens now, it is tested like all others.
  const failed = retry && !env.dead && !env.bare ? pages.filter((p) => !p.dom) : [];
  if (failed.length) {
    await wait(1000);
    await pool(failed.slice(0, 3), 3, (p) => visit(p.url, p));
    if (failed.slice(0, 3).some((p) => !pages.includes(p))) { await pool(failed.slice(3), PARALLEL, (p) => visit(p.url, p)); await work(); }
    for (const p of failed) if (pages.includes(p)) for (const i of p.issues) if (!i.once) i.twice = true;
  }
  if (on('speed')) await timeAgain(ctx, pages);
  if (on('security')) await checkScripts(env, pages.filter((p) => on('security', p.url)));
  return { pages, links, status, refused, site: env.site, dead: env.dead, bare: env.bare, copies: env.copies, scripts: env.scripts, untested: queue.filter((q) => !env.taken.has(q.u)).length };
}

/** Pages listed in the sitemap, so pages without a link are found too. */
async function sitemap(ctx, site) {
  const read = async (u) => { try { const r = await ctx.request.get(u, { timeout: 10000 }); return r.ok() ? await r.text() : ''; } catch { return ''; } };
  const places = (text) => [...text.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)/g)].map((m) => m[1].replace(/&amp;/g, '&'));
  const named = [...(await read(`${site.origin}/robots.txt`)).matchAll(/^\s*sitemap:\s*(\S+)/gim)].map((m) => m[1]);
  const maps = await Promise.all((named.length ? named.slice(0, 3) : [`${site.origin}/sitemap.xml`]).map(read));
  const found = maps.flatMap((t) => (/<sitemapindex/.test(t) ? [] : places(t)));
  for (const child of maps.filter((t) => /<sitemapindex/.test(t)).flatMap(places).slice(0, 3)) found.push(...places(await read(child)));
  return found.slice(0, 2000);
}

/** Pages tested side by side slow each other down, so a page that looked slow is timed again alone. */
async function timeAgain(ctx, pages) {
  for (const p of pages.filter((x) => x.issues.some((i) => i.timing)).slice(0, 15)) {
    const page = await ctx.newPage();
    try {
      await page.goto(p.url, { waitUntil: 'load', timeout: 30000 });
      await page.waitForTimeout(500);
      const m = await checks.readTimings(page), why = await checks.readCauses(page);
      for (const k of Object.keys(m)) p.metrics[k] = Math.min(p.metrics[k], m[k]);
      p.issues = p.issues.filter((i) => !i.timing).concat(checks.speedTimings(p.metrics, why));
    } catch { /* keep the first measurement */ }
    await page.close();
  }
}

/** Each script file is checked once, and the result goes to every page that uses it. */
async function checkScripts(env, pages) {
  const results = new Map();
  await pool([...env.scripts.keys()], PARALLEL, async (url) => {
    const text = (await env.scripts.get(url)).slice(0, 3e6);
    results.set(url, [...libraryIssues('security', url, text), ...(env.site.has(url) ? findSecrets('security', text, url) : [])].map((i) => ({ ...i, proof: { ...i.proof, page: url } })));
  });
  for (const p of pages) for (const url of p.scripts || []) p.issues.push(...results.get(url).map((i) => ({ ...i })));
}

module.exports = { crawl, clean, siteOf, NEEDS_ACCESS, PARALLEL };
