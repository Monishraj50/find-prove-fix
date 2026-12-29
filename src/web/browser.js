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
  browser.hung = []; // the addresses of pages whose script had to be stopped
  browser.newContext = async (options) => { const ctx = await plain(options); await ctx.addInitScript(placeTool); ctx.on('page', (page) => { lookAfter(ctx, page).catch(() => {}); }); return ctx; };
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
  watch('event', (e) => { if (e.interactionId && e.duration < performance.now()) q.slowest = Math.max(q.slowest, e.duration); }, { durationThreshold: 40 }); // longer than the page is open: the browser has mixed up its clocks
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
  if (!(await responds(page, 8000))) await free(page); // a page that hangs does not make room for the next one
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

// ---- pages that hang ----
// When a script never comes to an end, its page answers nothing any more, and every test would wait for it forever.
// Chrome asks people after a while whether to stop such a page. Here its script is stopped after 20 seconds without a sign of life.
const HANG = {
  title: 'Page stops responding', detail: 'Its script did not come to an end within 20 seconds, so it was stopped', see: 'The page does not react any more',
  fix: 'Do the same with the developer tools open (F12), choose the tab Sources and press Pause. It stops at the line that keeps the page busy.',
};
const rest = (ms) => new Promise((done) => { setTimeout(done, ms).unref(); });
/** Does an answer come in time? An error counts as one. The time passes in small steps, because a computer can have slept in between. */
async function comes(answer, ms) {
  const sign = answer.then(() => true, () => true);
  for (let left = ms; left > 0; left -= 2000) if (await Promise.race([sign, rest(Math.min(left, 2000))])) return true;
  return false;
}
/** Is the page alive? Playwright answers this question also while the next page is on its way and while a message window is open, so only a page that hangs stays silent. */
const responds = (page, ms) => comes(page.title(), ms);
/** Can the page be used? Not while the next one is on its way. */
const there = (page, ms) => comes(page.evaluate(() => 1), ms);
/** Why can the page not be used right now? 'page': it is busy or hangs. 'late': the next one is still on its way. Nothing, when it can. */
async function trouble(page) { const [alive, usable] = await Promise.all([responds(page, 2000), there(page, 2000)]); return !alive ? 'page' : usable ? '' : 'late'; }
const lines = new WeakMap(), stopped = new WeakSet(), hung = (page) => stopped.has(page); // hung: did its script have to be stopped?
/** Stops the script of a page that hangs. Some begin again at once, and some wait for a server: then only closing the page helps. */
async function stopScript(page) {
  stopped.add(page);
  const line = lines.get(page); // only Chromium has it
  if (line) await Promise.race([line.send('Runtime.terminateExecution').catch(() => {}), rest(2000)]);
  if (!line || !(await there(page, 2000))) await page.close().catch(() => {});
}
/** The same when no test expected it. browser.hung keeps the address for the report. */
const free = async (page) => { page.context().browser()?.hung?.push(page.url()); await stopScript(page); };
/** Looks after a page until it is closed. */
async function lookAfter(ctx, page) {
  lines.set(page, await ctx.newCDPSession(page).catch(() => null)); // now, because a page that hangs opens no new line
  for (;;) {
    await rest(4000);
    if (page.isClosed()) return;
    if (!(await responds(page, 20000))) await free(page);
    else if (!(await there(page, 60000))) await page.close().catch(() => {}); // the next page never came
  }
}

// ---- computers at their limit ----
// Before a click, Playwright waits until the browser has drawn the control twice in the same place, and it says what was wrong: covered, switched off, moving.
// When it says nothing more, the browser has drawn nothing. A computer at its limit does that for seconds, and it says nothing about the page.
const undrawn = (e) => { const text = String(e.message).replace(/\x1b\[\d+m/g, ''); return /^[^\n]*Timeout/.test(text) && /waiting for element to be [\w, ]*stable\W*$/.test(text) && !/is not (enabled|visible|stable)|intercepts pointer|outside of the|detached/.test(text); };
const STUCK = {
  page: 'could not be used, because the page did not react in time', late: 'could not be used, because the next page was still on its way',
  slow: 'was pressed, but the page did not react in time', next: 'was pressed, but the next page did not open in time',
  computer: 'could not be used, because the browser drew the page too slowly. This computer may be at its limit, or the page is very heavy',
};
/** Does something for which the browser has to draw, such as a click. When it draws nothing, this waits until it does and tries again. When that does not help, e.stuck says why (a key of STUCK). */
async function patiently(page, limit, job) {
  const drawn = () => new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); });
  const see = async (n, t, e) => {
    const text = e ? String(e.message).replace(/\x1b\[\d+m/g, '').trim().split('\n').slice(2).map((l) => l.trim().replace(/^- /, '')).join(' > ').slice(-420) : 'worked', f = Date.now();
    const frames = (await comes(page.evaluate(drawn), 1000)) ? `${Date.now() - f} ms` : 'none in 1 s';
    console.log(`[SEE] try ${n}, limit ${limit} ms, took ${t} ms, two frames now: ${frames} | ${text}`);
  };
  for (let n = 1, t; ; n++) try { t = Date.now(); const r = await job(); if (Date.now() - t > 1000) await see(n, Date.now() - t); return r; } catch (e) {
    await see(n, Date.now() - t, e);
    if (/performing (click|tap) action/.test(e.message)) e.stuck = /(click|tap) action done/.test(e.message) ? 'next' : 'slow';
    if (!undrawn(e)) throw e;
    e.stuck = (await trouble(page)) || (n < 4 && (await comes(page.evaluate(drawn), Math.min(20000, 4 * limit))) ? '' : 'computer');
    if (e.stuck) throw e;
  }
}
/** Is this computer at its limit now? It is when even an empty page is drawn slowly. Then a slow reaction says nothing about the page that was tested. */
async function atItsLimit(ctx) {
  const page = await ctx.newPage(), draw = () => new Promise((done) => { const begin = performance.now(); requestAnimationFrame(() => requestAnimationFrame(() => done(performance.now() - begin))); });
  try {
    const best = (async () => { let least = Infinity; for (let i = 0; i < 4 && least > 100; i++) least = Math.min(least, await page.evaluate(draw)); return least; })();
    return !(await comes(best, 10000)) || (await best) > 100; // two frames need 33 milliseconds
  } catch { return true; } finally { await page.close().catch(() => {}); }
}

module.exports = { HANG, atItsLimit, responds, there, trouble, hung, stopScript, patiently, STUCK, launch, recordMetrics, steady, guardedContext, visit, reopen, clearOverlays, NO, YES, explain, picture, repeats };
