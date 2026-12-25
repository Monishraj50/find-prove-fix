// Checks that belong to the whole site instead of one page.
const tls = require('tls');
const { isLocal } = require('./page-checks');
const { clearOverlays, visit, NO, YES } = require('./browser');
const { issue, some, pool, firstLine } = require('../util');

const get = (ctx, url, opts = {}) => ctx.request.fetch(url, { timeout: 12000, maxRedirects: 5, ...opts }).catch(() => null);
const SESSION = /sess|auth|token|\bsid\b|jwt|login|connect\.sid/i;

// Text that programs print when they fail. Visitors must never see it.
const TECHNICAL = [
  /\bat [\w.$<>\[\] ]+ \((?:file:|node:|\/|[A-Z]:\\)[^)]*:\d+:\d+\)/, /Traceback \(most recent call last\)/, /Whitelabel Error Page/, /Werkzeug Debugger|DisallowedHost at/, /<b>(?:Warning|Notice|Fatal error|Parse error)<\/b>:.*on line/i,
  /Server Error in '.*' Application/, /\bat (?:java|org|com)\.[\w.$]+\([\w.]+\.java:\d+\)/, /SQLSTATE\[|SQL syntax.*MySQL|ORA-\d{5}|PG::\w+Error/, /ActionController::|Rails\.root/,
];
const DEFAULT_PAGE = /<center>(?:nginx|openresty)|<address>Apache|Cannot GET \/|<h1>Not Found<\/h1>\s*<p>The requested URL|IIS \d|Error 404--Not Found/i;

/** Wrong addresses: a real 404, a way back, and nothing technical. */
async function errorPages(ctx, site, { onlyApi } = {}) {
  const out = [], add = (sev, title, detail, fix) => out.push(issue('errors', sev, title, detail, fix));
  const odd = [['An address that does not exist', '/qa-page-that-does-not-exist'], ['An incomplete % code', '/%'], ['An unusual parameter', '/?id[]=1&id[]=2'], ['A very long address', `/${'a'.repeat(4000)}`]];
  await pool(odd, 4, async ([name, address]) => {
    const r = await get(ctx, site.origin + address);
    if (!r) return;
    const body = (await r.text().catch(() => '')).slice(0, 200000);
    if (r.status() >= 500) add('major', 'Unusual address causes a server error', `${name} gives HTTP ${r.status()}: ${address.slice(0, 40)}`, 'Answer with 400 or 404. The server log shows the cause.');
    const leak = TECHNICAL.map((re) => body.match(re)).find(Boolean);
    if (leak) add('major', 'Error page reveals technical details', `${name}: ${leak[0].slice(0, 120)}`, 'Switch off debug mode on the live server.');
    if (name !== odd[0][0]) return;
    if (onlyApi) { if (r.status() < 300) add('minor', 'Unknown addresses do not answer with 404', `${address} answers with HTTP ${r.status()}`, 'Send the status 404, so that programs notice a wrong address.'); return; }
    if (r.status() < 300) add('minor', 'Missing pages do not answer with 404', `${address} answers with HTTP ${r.status()}`, 'Send the status 404, otherwise search engines keep dead pages.');
    else if (r.status() === 404 && !leak && DEFAULT_PAGE.test(body)) add('minor', 'Error page is the plain page of the server', body.match(DEFAULT_PAGE)[0].replace(/<[^>]+>/g, ''), 'Make an own error page with a link to the start page.');
    else if (r.status() === 404 && !leak) {
      const back = await visit(ctx, site.origin + address, (page) => page.evaluate(() => [...document.links].some((a) => a.host === location.host))).catch(() => true);
      if (!back) add('minor', 'Error page gives no way back', address, 'Add a link to the start page and a search field.');
    }
  });
  return out;
}

const CERT = [[/DATE_INVALID|EXPIRED/i, 'It is expired, or not valid yet'], [/COMMON_NAME|WRONG_HOST|ALTNAME/i, 'It belongs to another address'], [/AUTHORITY|SELF.?SIGNED|UNKNOWN_ISSUER/i, 'It was not issued by an authority that browsers trust'], [/REVOKED/i, 'It was revoked']];
/** The certificate and those of its issuers, up to the root. Empty when browsers do not trust the chain, or when the direct way is closed, for example in a company network. */
const chainOf = (url, ca = tls.rootCertificates) => new Promise((done) => {
  const u = new URL(url), host = u.hostname, socket = tls.connect({ host, port: u.port || 443, servername: /^[\d.]+$|:/.test(host) ? '' : host, ca, rejectUnauthorized: false }, () => {
    const list = [];
    if (socket.authorized) for (let c = socket.getPeerCertificate(true); c && !list.some((x) => x.fingerprint256 === c.fingerprint256); c = c.issuerCertificate) list.push(c);
    socket.destroy(); done(list);
  });
  socket.setTimeout(8000, () => { socket.destroy(); done([]); }).on('error', () => done([]));
});
// https://blog.google/security/keeping-https-connections-safe-in-chrome/ (December 2026)
const NO_P256 = Date.UTC(2027, 2, 15);
function oldIssuer([own, ...issuers]) {
  const old = issuers.find((c) => c.nistCurve === 'P-256');
  if (!old) return null;
  const end = new Date(own.valid_to), late = end > NO_P256, day = end.toISOString().slice(0, 10);
  return issue('security', late ? 'major' : 'info', 'Browsers will refuse this certificate from 15 March 2027', `Chrome then stops trusting issuers with a key of the kind P-256, such as "${old.subject.CN || old.subject.O}", and other browsers plan the same. Your certificate ends on ${day}`, late ? 'Ask your certificate provider or your host for a new certificate from another issuer before that day.' : 'It ends before that day. Check that the next certificate comes from another issuer.');
}
/** Certificate, encryption, cookies and files that should not be public. */
async function security(browser, ctx, site, start, scripts) {
  const out = [], add = (sev, title, detail, fix) => out.push(issue('security', sev, title, detail, fix));
  const u = new URL(site.url), local = isLocal(u.hostname);
  if (u.protocol === 'https:') {
    const strict = await browser.newContext(), page = await strict.newPage();
    try {
      const r = await page.goto(site.url, { waitUntil: 'commit', timeout: 20000 });
      const d = await r?.securityDetails();
      if (d) {
        const days = Math.floor((d.validTo * 1000 - Date.now()) / 864e5);
        if (days < 21) add(days < 7 ? 'critical' : 'major', 'Certificate expires soon', `In ${days} days`, 'Renew it now, and let it renew automatically.');
        if (/TLS 1(\.[01])?$/.test(d.protocol)) add('major', 'Outdated encryption', d.protocol, 'Allow only TLS 1.2 and 1.3.');
      }
    } catch (e) {
      const text = firstLine(e);
      if (/ERR_CERT|ERR_SSL|SSL_ERROR|SEC_ERROR/.test(text)) add(local ? 'info' : 'critical', 'Browsers do not trust the certificate', `${(CERT.find(([re]) => re.test(text)) || [])[1] || 'The secure connection fails'}. ${local ? 'This is normal on a development computer' : 'Visitors see a full-page warning'}`, 'Install a valid certificate, for example a free one from Let\'s Encrypt.');
    } finally { await strict.close(); }
    const old = local ? null : oldIssuer(await chainOf(site.url));
    if (old) out.push(old);
    if (!local && !u.port) {
      const plain = await get(ctx, `http://${u.host}/`, { maxRedirects: 0 });
      if (plain && !(plain.status() >= 300 && plain.status() < 400 && /^https:/.test(plain.headers().location || ''))) add('major', 'The site also opens without encryption', `http://${u.host}/ does not lead to https`, 'Redirect every http address to https.');
    }
  }
  for (const c of (await ctx.cookies(site.origin)).filter((x) => SESSION.test(x.name) && !/csrf|xsrf/i.test(x.name))) {
    const missing = [!c.httpOnly && 'HttpOnly', !c.secure && u.protocol === 'https:' && 'Secure'].filter(Boolean);
    if (missing.length) add('major', 'Login cookie is not protected', `${c.name} is missing ${missing.join(' and ')}`, 'Set HttpOnly, Secure and SameSite=Lax on this cookie.');
  }
  const own = [...scripts.keys()].filter(site.has).slice(0, 20), maps = [];
  await pool(own, 4, async (s) => {
    const name = ((await scripts.get(s)).slice(-400).match(/[#@]\s*sourceMappingURL=(\S+)\s*(?:\*\/)?\s*$/) || [])[1];
    if (!name || name.startsWith('data:')) return;
    const r = await get(ctx, new URL(name, s).href);
    if (r?.ok() && /"sources(Content)?"\s*:/.test((await r.text()).slice(0, 5e6))) maps.push(new URL(name, s).href);
  });
  if (maps.length) add('minor', 'Original source code is public', some(maps), 'Do not upload .map files to the live server, or allow them only for your team.');
  return out;
}

/** Search engine files, and things that must be different on every page. */
async function seo(ctx, site, { pages, status, copies }) {
  const out = [], add = (sev, title, detail, fix) => out.push(issue('seo', sev, title, detail, fix));
  const robots = await get(ctx, `${site.origin}/robots.txt`), text = robots?.ok() ? await robots.text() : '';
  if (/^\s*</.test(text)) add('info', 'robots.txt is not a robots file', 'It shows a web page', 'Create a plain text file, or answer with 404.');
  else if (/^\s*user-agent:\s*\*\s*(?:#.*)?$(?:\s*^(?!\s*user-agent).*$)*?\s*^\s*disallow:\s*\/\s*$/im.test(text)) add('major', 'robots.txt hides the whole site from search engines', 'Disallow: /', 'Remove this line when the site is public.');
  const map = (text.match(/^\s*sitemap:\s*(\S+)/im) || [])[1] || `${site.origin}/sitemap.xml`, r = await get(ctx, map), xml = r?.ok() ? await r.text() : '';
  if (!/<(urlset|sitemapindex)/.test(xml)) add('info', 'No sitemap', map, 'Add a sitemap.xml that lists all pages.');
  else {
    const dead = [...xml.matchAll(/<loc>\s*([^<\s]+)/g)].map((m) => m[1]).filter((u) => status.get(u) >= 400);
    if (dead.length) add('minor', 'Sitemap lists pages that do not work', some(dead), 'Remove them from the sitemap.');
  }
  for (const [key, name] of [['title', 'title'], ['description', 'description']]) {
    const same = new Map();
    for (const p of pages.filter((x) => x.dom?.[key])) same.set(p.dom[key], [...(same.get(p.dom[key]) || []), new URL(p.url).pathname]);
    const twice = [...same].filter(([, l]) => l.length > 1);
    if (twice.length) add('minor', `Several pages have the same ${name}`, some(twice.map(([t, l]) => `"${t.slice(0, 50)}" on ${some(l)}`), 2), `Give every page its own ${name}.`);
  }
  const loose = copies.filter(([, , canonical]) => !canonical);
  if (loose.length) add('minor', 'One page has several addresses', some(loose.map(([a, b]) => `${a} = ${b}`), 2), 'Choose one address and name it with <link rel="canonical">.');
  if (!pages[0].dom?.icon && !(await get(ctx, `${site.origin}/favicon.ico`))?.ok()) add('info', 'No site icon', 'Browser tabs and bookmarks show an empty icon', 'Add a favicon.');
  return out;
}

/** Language versions that point to each other correctly. */
async function languages(ctx, pages) {
  const out = [], add = (sev, title, detail, fix) => out.push(issue('languages', sev, title, detail, fix)), list = pages[0].dom?.hreflang || [];
  const wrong = list.filter((l) => !/^(x-default|[a-z]{2,3}(-[a-z]{4})?(-([a-z]{2}|\d{3}))?)$/i.test(l.lang));
  if (wrong.length) add('minor', 'Language code is not valid', some(wrong.map((l) => l.lang)), 'Use codes such as en, en-GB or pt-BR.');
  await pool(list.filter((l) => /^https?:/.test(l.href)).slice(0, 30), 5, async (l) => {
    const r = await get(ctx, l.href);
    if (!r || r.status() >= 400) return add('major', 'Language version cannot be opened', `${l.lang}: ${l.href}`, 'Correct the hreflang address.');
    const lang = ((await r.text()).match(/<html[^>]*\blang=["']?([\w-]+)/i) || [])[1];
    if (lang && l.lang !== 'x-default' && lang.slice(0, 2).toLowerCase() !== l.lang.slice(0, 2).toLowerCase()) add('minor', 'Page language does not match', `${l.href} is offered as ${l.lang}, but says ${lang}`, 'Set the lang attribute of the page.');
  });
  return { out, count: new Set(list.map((l) => l.lang).filter((l) => l !== 'x-default')).size };
}

const TRACKERS = [['Google Analytics', /(^|\.)(google-analytics|analytics\.google)\.com$/], ['Google Ads', /(^|\.)(doubleclick\.net|googleadservices\.com|googlesyndication\.com)$/], ['Meta Pixel', /(^|\.)facebook\.(net|com)$/], ['Hotjar', /(^|\.)hotjar\.(com|io)$/], ['Microsoft Clarity', /(^|\.)clarity\.ms$/], ['Microsoft Ads', /^bat\.bing\.(com|net)$/],
  ['TikTok', /^analytics\.tiktok\.com$/], ['LinkedIn', /^(snap\.licdn|px\.ads\.linkedin|.*\.ads\.linkedin)\.com$/], ['X (Twitter)', /^(static\.ads-twitter|analytics\.twitter|ads-api\.(twitter|x))\.com$/], ['Pinterest', /^(ct\.pinterest\.com|s\.pinimg\.com)$/], ['Snapchat', /(^|\.)(sc-static\.net|tr\.snapchat\.com)$/], ['Reddit', /(^|\.)redditstatic\.com$/],
  ['Mixpanel', /(^|\.)(mixpanel|mxpnl)\.com$/], ['Amplitude', /(^|\.)amplitude\.com$/], ['Segment', /(^|\.)segment\.(com|io)$/], ['FullStory', /(^|\.)fullstory\.com$/], ['HubSpot', /(^|\.)(hs-analytics\.net|hs-scripts\.com|hubspot\.com)$/], ['Yandex Metrica', /^mc\.yandex\.(ru|com)$/], ['Criteo', /(^|\.)criteo\.(com|net)$/], ['Taboola', /(^|\.)taboola\.com$/], ['Outbrain', /(^|\.)outbrain\.com$/], ['Adobe Analytics', /(^|\.)(omtrdc|demdex|2o7)\.net$/]];
const COOKIES = /^(_ga|_gid|_gat|_gcl_|_fbp|_fbc|_hj|_clck|_clsk|_uet|_ttp|_tt_|_pin_|_scid|_rdt_|IDE$|MUID$|ajs_|mp_|amplitude_|hubspotutk|__hs|_ym_|cto_|AMCV_|s_vi)/;

/** What the site loads and stores before the visitor agreed, and after the visitor said no. */
async function privacy(browser, site, pages, options) {
  const out = [], add = (sev, title, detail, fix) => out.push(issue('privacy', sev, title, detail, fix));
  const ctx = await browser.newContext({ ...options, storageState: undefined, serviceWorkers: 'block' }), page = await ctx.newPage();
  let hosts = new Set();
  page.on('request', (r) => { try { const u = new URL(r.url()); if (/^https?:/.test(u.protocol) && !site.has(r.url())) hosts.add(u.hostname); } catch { /* data: and blob: */ } });
  const trackers = () => TRACKERS.filter(([, re]) => [...hosts].some((h) => re.test(h))).map(([n]) => n);
  const cookies = async () => (await ctx.cookies()).filter((c) => COOKIES.test(c.name)).map((c) => c.name);
  try {
    await page.goto(site.url, { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(2000);
    const asks = await page.evaluate(() => /cookie|consent|einwillig|privacy settings/i.test([...document.querySelectorAll('[class*=cookie i],[id*=cookie i],[class*=consent i],[id*=consent i],[id*=onetrust i],[id*=didomi i],[id*=usercentrics i],[role=dialog],dialog[open]')].map((e) => e.innerText || e.shadowRoot?.textContent || '').join(' ')));
    const first = trackers(), stored = await cookies(), outside = hosts.size;
    if (first.length || stored.length) add('major', 'Tracking starts before the visitor agrees', [first.length && `Services: ${some(first, 5)}`, stored.length && `Cookies: ${some(stored, 5)}`, !asks && 'The site does not ask for consent'].filter(Boolean).join('. '), 'Load these only after the visitor agreed. In the EU, the UK and many other countries this is a legal duty. Ask a legal expert about yours.');
    if (asks) {
      hosts = new Set();
      // It chooses "Reject" if there is one. A "No thanks" to a newsletter is not an answer about cookies.
      const said = (await clearOverlays(page)).filter((x) => x.cookies).map((x) => x.label), yes = said.find((x) => YES.test(x)), no = !yes && said.find((x) => NO.test(x));
      if (no) { // cookies from before the answer do not count
        await page.goto('about:blank');
        await ctx.clearCookies({ name: COOKIES });
        hosts = new Set();
        await page.goto(site.url, { waitUntil: 'load', timeout: 30000 });
      }
      await page.waitForTimeout(1500);
      const now = trackers(), kept = await cookies(), what = [now.length && `Services: ${some(now, 5)}`, kept.length && `Cookies: ${some(kept, 5)}`].filter(Boolean).join('. ');
      if (what && no) add(kept.length ? 'major' : 'minor', 'Tracking goes on after the visitor said no', `After "${no}". ${what}`, kept.length ? 'These must not load after a "no". Check the settings of the cookie banner.' : 'Some services can run without cookies. Check that this is switched on, or do not load them after a "no".');
      if (what && yes) add('minor', 'Cookie banner has no button to say no', `The first choice is "${yes}". After it: ${what}`, 'Put "Reject" next to "Accept". Authorities in several EU countries demand it.');
    }
    const personal = pages.some((p) => p.dom?.forms.some((f) => f.fields.some((x) => x.type === 'email' || x.type === 'tel' || x.type === 'password')));
    if (!pages.some((p) => p.dom?.policyLink)) add(first.length || stored.length || personal ? 'major' : 'info', 'No link to a privacy policy', personal ? 'The site has forms that ask for personal data' : '', 'Add a privacy policy and link to it on every page.');
    return { out, note: `${outside} outside service${outside === 1 ? '' : 's'} contacted on the first visit` };
  } finally { await ctx.close(); }
}

/** Installable web app: manifest, icons and offline start. */
async function pwa(browser, site, pages, options) {
  const address = pages.map((p) => p.dom?.manifest).find(Boolean);
  if (!address) return { out: [], none: 'The site has no app manifest' };
  const out = [], add = (sev, title, detail, fix) => out.push(issue('pwa', sev, title, detail, fix));
  const ctx = await browser.newContext(options);
  try {
    const r = await get(ctx, address);
    let m;
    try { m = JSON.parse(await r.text()); } catch { add('major', 'App manifest cannot be read', address, 'Correct the address or the JSON in the file.'); return { out, note: 'Only the manifest was tried' }; }
    const icons = m.icons || [], has = (n) => icons.some((i) => (i.sizes || '').split(/\s+/).some((s) => s === 'any' || parseInt(s, 10) >= n));
    if (!m.name && !m.short_name) add('major', 'App manifest has no name', address, 'Add "name" and "short_name".');
    if (!m.start_url) add('minor', 'App manifest has no start address', address, 'Add "start_url".');
    if (!/^(standalone|fullscreen|minimal-ui)$/.test(m.display || '')) add('minor', 'App opens like a normal web page', `"display" is ${m.display || 'missing'}`, 'Use "display": "standalone".');
    if (!has(192) || !has(512)) add('major', 'App icons are missing', `Sizes found: ${icons.map((i) => i.sizes).join(', ') || 'none'}`, 'Add PNG icons with 192 × 192 and 512 × 512 pixels.');
    for (const i of icons.slice(0, 8)) if (!(await get(ctx, new URL(i.src, address).href))?.ok()) add('major', 'App icon does not load', i.src, 'Correct the address of the icon.');
    const page = await ctx.newPage();
    await page.goto(site.url, { waitUntil: 'load', timeout: 30000 });
    const worker = await page.evaluate(() => Promise.race([navigator.serviceWorker?.ready.then(() => true), new Promise((f) => setTimeout(() => f(false), 4000))])).catch(() => false);
    if (!worker) add('minor', 'App does not work offline', 'No service worker', 'Register a service worker that keeps at least one page for offline use.');
    else {
      await page.reload({ waitUntil: 'load', timeout: 30000 }).catch(() => {});
      await page.waitForTimeout(500);
      await ctx.setOffline(true);
      const ok = await page.reload({ waitUntil: 'load', timeout: 10000 }).then(() => page.evaluate(() => document.body.innerText.trim().length > 0)).catch(() => false);
      if (!ok) add('minor', 'App does not start offline', 'The service worker shows nothing without a connection', 'Answer page requests from the cache when the network fails.');
    }
    return { out, note: 'Manifest, icons and a start without a connection' };
  } finally { await ctx.close(); }
}

module.exports = { errorPages, security, seo, languages, privacy, pwa, chainOf, oldIssuer, TECHNICAL, get };
