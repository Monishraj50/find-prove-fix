// Starting browsers, opening pages, and keeping automatic exploring harmless.
const fs = require('fs');
const playwright = require('playwright');
const { PNG } = require('pngjs');
const { isRiskyAddress, onlyReads } = require('./safety');
const { firstLine } = require('../util');

async function launch(name = 'chromium') {
  const opts = {};
  if (name === 'chromium' && process.env.CHROMIUM_PATH) opts.executablePath = process.env.CHROMIUM_PATH;
  if (name === 'firefox') opts.firefoxUserPrefs = { 'media.gmp-manager.updateEnabled': false }; // otherwise it downloads a video plugin at every start
  if (process.env.QA_PROXY) opts.proxy = { server: process.env.QA_PROXY, bypass: 'localhost,127.0.0.1' };
  let browser;
  try { browser = await playwright[name].launch(opts); } catch (e) {
    throw /Executable doesn't exist/.test(e.message) ? new Error(`The browser is not installed yet. Run once: npx playwright install ${name}`) : e;
  }
  const plain = browser.newContext.bind(browser);
  browser.newContext = async (options) => { const ctx = await plain(options); await ctx.addInitScript(placeTool); return ctx; };
  return browser;
}

/** Runs in every page: __place(element) says in a short way where it is, such as main > img:nth-of-type(2). It is used to find it again for the proof. */
const placeTool = () => {
  const only = (q) => { try { return document.querySelectorAll(q).length === 1; } catch { return false; } };
  const place = (e) => {
    const way = [];
    for (let n = e?.nodeType === 1 ? e : e?.parentElement; n; n = n.parentElement) {
      if (n.id && !/\d{3}|[:.]/.test(n.id) && only(`#${CSS.escape(n.id)}`)) { way.unshift(`#${CSS.escape(n.id)}`); break; } // long numbers in an id are often new at every visit
      const tag = CSS.escape(n.localName), same = n.parentElement ? [...n.parentElement.children].filter((c) => c.localName === n.localName) : [];
      way.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(n) + 1})` : tag);
      if (only(way.join(' > '))) break;
    }
    return way.join(' > ');
  };
  Object.defineProperty(window, '__place', { value: place, configurable: true });
};

// Runs in the page before its own scripts, and records how it loads and reacts.
function recordMetrics() {
  const q = (window.__qa = { lcp: 0, cls: 0, tbt: 0, slowest: 0, asked: [], main: null, jumps: [], busy: [] }); // the last three say what is behind the numbers
  const watch = (type, fn, extra) => {
    try { new PerformanceObserver((l) => l.getEntries().forEach(fn)).observe({ type, buffered: true, ...extra }); } catch { /* this browser does not measure it */ }
  };
  let start = 0, last = 0, sum = 0;
  watch('largest-contentful-paint', (e) => { q.lcp = Math.round(e.startTime); q.main = e.element; });
  watch('long-animation-frame', (e) => { for (const s of e.scripts) if (s.duration >= 30) q.busy.push([Math.round(s.duration), [s.sourceURL || s.invoker, s.sourceFunctionName].filter(Boolean).join(', function ')]); });
  watch('longtask', (e) => { q.tbt += Math.max(0, Math.round(e.duration - 50)); });
  watch('event', (e) => { if (e.interactionId) q.slowest = Math.max(q.slowest, e.duration); }, { durationThreshold: 40 });
  watch('layout-shift', (e) => { // Google's rule: the worst burst of shifts counts, not the total
    if (e.hadRecentInput) return;
    if (e.startTime - last > 1000 || e.startTime - start > 5000) { start = e.startTime; sum = 0; }
    last = e.startTime; sum += e.value; q.cls = Math.max(q.cls, sum);
    for (const s of e.sources || []) if (s.node && q.jumps.length < 8) q.jumps.push([s.node, s.previousRect.top, s.currentRect.top]);
  });
  // Questions for a permission that come before the visitor has done anything.
  const early = (owner, name, what) => {
    const real = owner?.[name];
    if (typeof real === 'function') owner[name] = function ask(...a) { if (!navigator.userActivation?.hasBeenActive && !q.asked.includes(what)) q.asked.push(what); return real.apply(this, a); };
  };
  early(window.Notification, 'requestPermission', 'notifications');
  for (const name of ['getCurrentPosition', 'watchPosition']) early(window.Geolocation?.prototype, name, 'location');
  early(window.MediaDevices?.prototype, 'getUserMedia', 'camera or microphone');
}

/**
 * A session in which nothing can be changed on the server. Data-changing requests, messages over live
 * connections and risky addresses are stopped. Service workers are off: they could send requests unseen.
 */
async function guardedContext(browser, options) {
  const ctx = await browser.newContext({ ...options, serviceWorkers: 'block' });
  const counts = new WeakMap();
  const count = (page) => page && counts.set(page, (counts.get(page) || 0) + 1);
  await ctx.route('**/*', (route) => {
    const r = route.request();
    if (onlyReads(r) && !isRiskyAddress(r.url())) return route.continue();
    try { count(r.frame().page()); } catch { /* the page is already gone */ }
    return route.abort('blockedbyclient');
  });
  await ctx.routeWebSocket(/.*/, (ws) => { ws.connectToServer(); ws.onMessage(() => {}); });
  // Badly built servers also change data with GET forms, so only search forms are sent.
  await ctx.addInitScript(() => {
    const reads = (f) => (f.getAttribute('method') || 'get').toLowerCase() !== 'get' || f.getAttribute('role') === 'search' || !!f.querySelector('[type=search],[name=q],[name=s],[name=query],[name=search],[name=keyword]');
    const send = HTMLFormElement.prototype.submit;
    HTMLFormElement.prototype.submit = function submit() { if (reads(this)) send.call(this); };
    addEventListener('submit', (e) => { if (!reads(e.target)) e.preventDefault(); }, true);
  });
  return { ctx, blocked: (page) => counts.get(page) || 0 };
}

const REASONS = [
  [/ERR_NAME_NOT_RESOLVED|NS_ERROR_UNKNOWN_HOST/, 'This address does not exist (no DNS entry)'],
  [/ERR_CONNECTION_REFUSED|ERR_CONNECTION_RESET|ERR_EMPTY_RESPONSE|ERR_CONNECTION_CLOSED/, 'The server does not answer'],
  [/ERR_TOO_MANY_REDIRECTS/, 'The page redirects in a circle'],
  [/ERR_CERT|ERR_SSL|SSL_ERROR/, 'The secure connection fails'],
  [/ERR_INTERNET_DISCONNECTED|ERR_ADDRESS_UNREACHABLE|ERR_NETWORK_CHANGED|ERR_TUNNEL_CONNECTION_FAILED|ERR_PROXY/, 'No connection to this address from this computer'],
  [/ERR_UNSAFE_PORT/, 'Browsers do not open this port for safety reasons'],
  [/Timeout|ERR_TIMED_OUT/i, 'No answer within 30 seconds'],
];
/** Why a page did not open, in plain words. */
const explain = (e) => { const text = firstLine(e); return `${(REASONS.find(([re]) => re.test(text)) || [])[1] || 'The page did not open'} (${text.replace(/^page\.goto: /, '').replace(/ at https?:.*$/, '')})`; };

/** Opens a page, hands it to fn, and always closes it. */
async function visit(ctx, url, fn, { settle = 250, timeout = 30000 } = {}) {
  const page = await ctx.newPage();
  try {
    await page.goto(url, { waitUntil: 'load', timeout });
    await page.waitForTimeout(settle);
    return await fn(page);
  } finally { await page.close().catch(() => {}); }
}

/**
 * Opens an address on a page that was just in use. What a click called may arrive only now and break off this one.
 * So it is tried again, each time after a longer rest.
 */
async function reopen(page, url, options = { waitUntil: 'load', timeout: 30000 }) {
  for (let i = 1; ; i++) try { return await page.goto(url, options); } catch (e) {
    if (i === 5 || !/interrupted by|_ABORTED/.test(e.message)) throw e;
    await page.waitForTimeout(100 * i * i);
  }
}

// What visitors press on a banner, best choice first. Banners often come in the language of the country.
const word = (list) => new RegExp(`^(${list})(?!\\p{L})`, 'iu');
const NO = word('reject|decline|refuse|deny|disagree|no,? thanks|not now|(only|use|allow) (strictly )?(necessary|essential)|(strictly )?(necessary|essential)( cookies)? only|continue without'
  + '|(alle )?ablehnen|nur (notwendige|erforderliche|essenzielle)|(tout )?refuser|je refuse|continuer sans|rechazar|solo (necesarias|necessari)|rifiuta|continua senza|recusar|rejeitar|(alles )?(weigeren|afwijzen)|odrzuć|neka|avvisa?|avslå|afvis|hylkää|(tümünü )?reddet');
const YES = word("accept|agree|allow|i agree|ok|okay|got it|i understand|understood|(alle )?(akzeptieren|zulassen)|zustimmen|einverstanden|verstanden|(tout )?accepter|j'accepte|aceptar|aceito|aceitar|accett[ao]|(alles )?accepteren|akkoord|zaakceptuj|akceptuję|acceptera|godkänn|godta|tillad|hyväksy|(tümünü )?kabul et");
const CLOSE = /^(close|dismiss|skip|maybe later|schließen|fermer|cerrar|chiudi|fechar|sluiten)(?!\p{L})|^[×✕✖xX]$/iu;

/** Closes cookie banners and pop-ups the way a visitor would, so they do not hide the page from the tests. Returns the buttons it pressed, and whether each belonged to a question about cookies. */
async function clearOverlays(page) {
  const said = [], order = [NO, YES, CLOSE].map((re) => re.source);
  for (let i = 0; i < 3; i++) {
    let closed = null;
    for (const frame of page.frames()) {
      const inBanner = frame !== page.mainFrame();
      if (inBanner && !/consent|cookie|privacy|cmp|sp_message/i.test(frame.url() + frame.name())) continue;
      closed = await frame.evaluate(([anywhere, words]) => {
        const roots = [document.body];
        for (const r of roots) for (const e of r.querySelectorAll('*')) if (e.shadowRoot) roots.push(e.shadowRoot); // some banners hide in a part of their own
        const visible = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' && (!e.checkVisibility || e.checkVisibility()); };
        const covers = (e) => { const r = e.getBoundingClientRect(); return r.width * r.height > innerWidth * innerHeight * 0.04; };
        const boxes = anywhere ? roots : roots.flatMap((r) => [...r.querySelectorAll('*')]).filter((e) =>
          (e.matches('dialog[open],[role=dialog],[role=alertdialog],[aria-modal=true]') || getComputedStyle(e).position === 'fixed') && visible(e) && covers(e)).flatMap((e) => (e.shadowRoot ? [e, e.shadowRoot] : [e]));
        for (const re of words.map((w) => new RegExp(w, 'iu'))) for (const box of boxes)
          for (const b of box.querySelectorAll('button,[role=button],input[type=button],a:not([href]),a[href^="#"],a[href^="javascript:"]')) {
            const label = (b.innerText || b.value || b.getAttribute('aria-label') || '').trim();
            if (visible(b) && re.test(label)) { b.click(); return { label, cookies: anywhere || /cookie|consent|einwillig|datenschutz|tracking/i.test(box.textContent) }; }
          }
        return null;
      }, [inBanner, order]).catch(() => null);
      if (closed) break;
    }
    if (!closed) break;
    said.push(closed);
    await page.waitForTimeout(250);
  }
  return said;
}

/** True when the top left quarter of a picture was drawn over all of it. */
function repeats(png) {
  const { width, height, data } = PNG.sync.read(png), half = (width >> 1) * 4, low = (height >> 1) * width * 4;
  for (let at = 0; at < low; at += width * 4) {
    const left = data.subarray(at, at + half);
    if (!left.equals(data.subarray(at + half, at + 2 * half)) || !left.equals(data.subarray(at + low, at + low + half))) return false;
  }
  return true;
}
/** Takes a picture of a simulated phone or tablet. On a busy computer Chrome now and then repeats the top left corner
    over the whole picture. It is then taken again, because the comparison with the last run would call it a change. */
async function picture(page, file) {
  for (let i = 0; i < 4 && repeats(await page.screenshot({ path: file })); i++) await page.waitForTimeout(150);
}

/** Takes a picture that can be trusted. On a busy computer Chrome now and then returns an empty one after the page was scrolled.
    A picture counts when it was seen twice. A page that never stands still has no equal ones: then the largest file counts, because an empty picture is small. */
async function steady(page, { path: file, ...options }) {
  const seen = [];
  for (let i = 0; i < 4; i++) {
    if (i) await page.waitForTimeout(120);
    const now = await page.screenshot(options), again = seen.some((x) => x.equals(now));
    seen.push(now);
    if (again) return fs.writeFileSync(file, now);
  }
  fs.writeFileSync(file, seen.reduce((a, b) => (b.length > a.length ? b : a)));
}

module.exports = { launch, recordMetrics, steady, guardedContext, visit, reopen, clearOverlays, NO, YES, explain, picture, repeats };
