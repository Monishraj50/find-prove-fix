// One person tries one journey in a session of its own, and says where it got stuck and why.
// Without habits this is a normal visitor. Every habit (see ../personas.js) changes how the person sees or uses the page.
const path = require('path');
const fs = require('fs');
const DEVICES = require('../devices');
const { guardedContext, clearOverlays, steady, reopen, explain, patiently, STUCK, responds, there, trouble, stopScript, HANG } = require('./browser');
const { onlyReads } = require('./safety');
const { snap, inside } = require('./pictures');
const { HIDE } = require('../settings');
const { sentence } = require('../steps');
const { firstLine, wait } = require('../util');

const MINUTES = 5;
class Stuck extends Error {}

// ---- how the person sees the page ----
function screenOf(has) {
  const base = (has('phone') ? DEVICES.mobile : has('small') ? DEVICES.small : has('tablet') ? DEVICES.tablet : { options: { viewport: { width: 1280, height: 800 } } }).options;
  if (!has('large')) return base;
  // Phones have a setting for larger display, which leaves 320 pixels. On computers and tablets it is 200% zoom.
  const { width, height } = base.viewport, by = width < 500 ? width / 320 : 2;
  return { ...base, viewport: { width: Math.round(width / by), height: Math.round(height / by) }, deviceScaleFactor: (base.deviceScaleFactor || 1) * by };
}
// A translation that can be read and undone: every vowel becomes longer, so words change and grow like real translations.
const LONGER = { a: 'àa', e: 'ée', i: 'îi', o: 'öo', u: 'ûu', A: 'Àa', E: 'Ée', I: 'Îi', O: 'Öo', U: 'Ûu' };
const translate = (t) => t.replace(/[aeiou]/gi, (c) => LONGER[c]), untranslate = (t) => t.replace(/àa|ée|îi|öo|ûu/gi, (x) => x[1].toLowerCase() === x[1] && x[0].toLowerCase() !== x[0] ? x[1].toUpperCase() : x[1]);
/** Does what the translation of a browser does: every text moves into new <font> elements, also texts that come later. */
const translator = (longer) => {
  const mine = new WeakSet(), SKIP = 'script,style,noscript,textarea,code,pre,svg,[translate=no],.notranslate';
  const change = (n) => {
    const p = n.parentElement;
    if (!p || mine.has(p) || !/[aeiou]/i.test(n.data) || p.closest(SKIP)) return;
    const a = document.createElement('font'), b = document.createElement('font');
    a.style.verticalAlign = b.style.verticalAlign = 'inherit';
    b.textContent = n.data.replace(/[aeiou]/gi, (c) => longer[c]);
    a.append(b); mine.add(a); mine.add(b);
    n.replaceWith(a);
  };
  const all = (root) => { const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), l = []; while (w.nextNode()) l.push(w.currentNode); l.forEach(change); };
  const begin = () => setTimeout(() => {
    if (!document.querySelector('html[translate=no],html.notranslate,meta[name=google][content*=notranslate]')) {
      all(document.body);
      new MutationObserver((list) => { for (const m of list) for (const n of m.addedNodes) if (n.nodeType === 3) change(n); else if (n.nodeType === 1 && !mine.has(n)) all(n); }).observe(document.body, { childList: true, subtree: true });
    }
    window.__qaTranslated = true;
  }, 150);
  if (document.readyState === 'complete') begin(); else addEventListener('load', begin);
};

// ---- finding things: controls before other text with the same words, exact words before a part of them ----
const FIELD = 'input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=image]):not([type=reset]):not([type=hidden]),textarea,[contenteditable=""],[contenteditable=true],[role=textbox],[role=searchbox],[role=combobox]';
const BOX = 'input[type=checkbox],input[type=radio],[role=checkbox],[role=radio],[role=switch]';
const named = (page, t) => page.getByLabel(t).or(page.getByPlaceholder(t)).or(page.locator(`[name=${JSON.stringify(t)}],[id=${JSON.stringify(t)}]`));
const control = (page, name, exact) => ['link', 'tab', 'menuitem', 'option', 'switch'].reduce((l, role) => l.or(page.getByRole(role, { name, exact })), page.getByRole('button', { name, exact }));
const meant = (page, s, words) => words.flatMap((t) => (s.action === 'click' ? [control(page, t, true), control(page, t, false), page.getByText(t, { exact: true })]
  : s.action === 'fill' ? [named(page, t).and(page.locator(FIELD))]
    : s.action === 'choose' ? [named(page, t).and(page.locator('select'))]
      : /check/.test(s.action) ? [named(page, t).and(page.locator(BOX)), page.locator('label').filter({ hasText: t }), page.getByText(t)] : [page.getByText(t)]));
const either = (list) => list.reduce((a, b) => a.or(b)), shown = (l) => l.filter({ visible: true }).first();

// These run in the page.
/** The button that opens the part in which something is hidden: the menu, a part that folds out, or a <details>. e is null when the thing is not there at all. */
const opener = (e) => {
  const seen = (x) => !!x && x.getClientRects().length > 0 && getComputedStyle(x).visibility !== 'hidden' && (!x.checkVisibility || x.checkVisibility());
  const BUTTON = 'button,[role=button],summary,[aria-expanded],label[for],a:not([href]),a[href^="#"]';
  for (let a = e; a && a !== document.body; a = a.parentElement || a.getRootNode().host) {
    if (a.matches('details:not([open])') && seen(a.querySelector('summary'))) return a.querySelector('summary');
    if (a.id) { const id = CSS.escape(a.id), b = [...document.querySelectorAll(`[aria-controls~="${id}"],[data-target="#${id}"],[data-bs-target="#${id}"],[popovertarget="${id}"],a[href="#${id}"],label[for="${id}"]`)].find(seen); if (b) return b; }
    const before = a.previousElementSibling;
    if (before && !seen(a) && seen(before)) { const b = before.matches(BUTTON) ? before : before.querySelector(BUTTON); if (seen(b)) return b; }
  }
  return [...document.querySelectorAll('button,[role=button],summary,[aria-expanded],[aria-haspopup],label[for],a:not([href]),a[href="#"],a[href^="javascript:"]')].find((b) => seen(b) && b.getAttribute('aria-expanded') !== 'true'
    && /(^|[^a-z])(menu|navigation|hamburger|burger)([^a-z]|$)|nav(bar)?[-_]?toggle|menu[-_]?(toggle|button|btn|icon)|☰|≡/i.test([b.getAttribute('aria-label'), b.title, b.innerText, b.id, b.getAttribute('class'), b.querySelector('img')?.alt, b.querySelector('svg title')?.textContent].join(' '))) || null;
};
const aboutField = (e) => {
  const form = e.form || e.closest('form') || document.body, hint = [e.labels?.[0]?.innerText, e.getAttribute('aria-label'), e.name, e.id, e.placeholder, e.autocomplete].join(' ');
  const others = [...form.querySelectorAll('input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=submit]):not([type=button]),textarea,select')];
  return { type: e.type || '', hint, required: !!e.required || e.getAttribute('aria-required') === 'true' || /\*\s*$/.test(e.labels?.[0]?.innerText || ''), login: others.length <= 3 && others.some((x) => x.type === 'password'), special: /^(date|time|month|week|datetime-local|color|range)$/.test(e.type) };
};
/** Does this button send what was typed? */
const sendsForm = (e) => {
  const b = e.closest('button,input,[role=button],a') || e, form = b.form || b.closest('form,dialog,[role=dialog]');
  if (form?.matches('[role=search]') || form?.querySelector('[type=search]')) return false;
  return (!!b.form && /^(submit|image)$/.test(b.type)) || ((b.matches('button,[role=button],input') || (form && !b.matches('label,a') && getComputedStyle(b).cursor === 'pointer')) && /send|save|submit|log ?in|sign|regist|next|continue|buy|order|book|subscribe|join|create|add|pay|confirm/i.test(b.innerText || b.value || b.getAttribute('aria-label') || ''));
};
/** Where the keyboard is, seen from the wanted control. */
const keyboardAt = (e) => {
  const target = e.closest('label')?.control || (e.matches('a[href],button,input,select,textarea,summary,[tabindex],[contenteditable]') ? e : e.closest('a[href],button,summary,[role=button],[tabindex]:not(main):not(body)') || e);
  let a = document.activeElement;
  while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
  if (!a || a === document.body || a === document.documentElement) return { body: true };
  const box = target.closest('[role=tablist],[role=menu],[role=menubar],[role=listbox],[role=radiogroup],[role=tree],[role=grid],[role=toolbar]');
  const seen = (window.__qaKeys ||= new Map()), again = window.__qaLast === a, times = (seen.get(a) || 0) + 1;
  seen.set(a, times); window.__qaLast = a;
  return { here: a === target || (!!a.getAttribute('aria-activedescendant') && a.getAttribute('aria-activedescendant') === target.id), arrows: !!box?.contains(a) || (target.type === 'radio' && a.type === 'radio' && a.name === target.name), again, times, most: /^(IFRAME|VIDEO|AUDIO)$/.test(a.tagName) || /^(date|time|month|week|datetime-local)$/.test(a.type) ? 12 : 3, name: (a.innerText || a.getAttribute('aria-label') || a.name || a.tagName).trim().slice(0, 40) };
};
const hearing = () => { let a = document.activeElement; while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement; window.__qaHeard = { active: a, live: [...document.querySelectorAll('[aria-live=polite],[aria-live=assertive],[role=alert],[role=status],[role=log],output')].map((e) => e.textContent).join('|') }; };
const wasHeard = (e) => {
  const old = window.__qaHeard;
  if (!old) return true; // a new page is read out from the top
  let a = document.activeElement; while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
  const live = [...document.querySelectorAll('[aria-live=polite],[aria-live=assertive],[role=alert],[role=status],[role=log],output')];
  return live.some((l) => l.contains(e)) || live.map((l) => l.textContent).join('|') !== old.live || (a !== old.active && a !== document.body) || (a !== document.body && (a.contains(e) || e.contains(a)));
};

const ERROR_WORDS = /wrong|invalid|incorrect|error|not valid|fail|must|required|please (enter|check|fill)|denied|unknown/i;
const TECHNICAL = /\bundefined\b|\bnull\b|\bNaN\b|\[object|exception|stack trace|\bSQL|errno|HTTP \d{3}|status code|\b\w+Error\b/;
const FOREIGN = { first: 'Zoë', last: "O'Brien-Šimić" };
const BROKEN_NAME = /ZoÃ|Zo\?|Zo\uFFFD|Zo&#?\w+;|O(?:&#?\w{2,5};|\\+'|'')Brien|Å.imiÄ|\?imi|\uFFFDimi|imi[?\uFFFD]/;
const samePlace = (a, b) => { const part = (u) => { try { return new URL(u).hostname.split('.').slice(-2).join('.'); } catch { return ''; } }; return part(a) === part(b); };
/** How a day may be written on a page. */
const written = (iso, move = 0) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + move);
  return [d.toISOString().slice(0, 10), ...['en-US', 'en-GB', 'de-DE', 'is-IS'].flatMap((l) => ['short', 'medium', 'long'].map((dateStyle) => new Intl.DateTimeFormat(l, { dateStyle, timeZone: 'UTC' }).format(d))), ...['en-US', 'en-GB'].map((l) => new Intl.DateTimeFormat(l, { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }).format(d))];
};

/**
 * flow: { name, steps, auto }. name: file name for the picture and the film. guard: nothing may be changed on the server.
 * clock: use a simulated clock without a break. typos: { left }, how many wrong passwords may still be tried. book: where pictures of problems go.
 * Returns { name, passed, steps, failedAt, error, proof, actions, keys, problems, ... }. A problem is { id, detail, proof }.
 */
async function walk(browser, startUrl, flow, { habits = new Set(), options = {}, patience = 8000, shotDir, name = 'flow', film, keepSession, guard, zone = 'America/Los_Angeles', clock, typos = { left: 0 }, book } = {}) {
  const has = (h) => habits.has(h), odd = habits.size > 0, limit = has('slow') ? patience * 1.25 : patience, screen = screenOf(has), touch = !!screen.hasTouch, slice = has('slow') ? limit / 3 : Math.min(1200, limit / 3);
  const luck = String(Math.floor(1e5 + Math.random() * 9e5)), fill = (t) => (typeof t === 'string' ? t.replaceAll('$RANDOM', luck) : t);
  flow = { ...flow, steps: flow.steps.map((s) => ({ ...s, target: fill(s.target), value: fill(s.value) })) }; // for things that work only once, such as a new account
  const began = Date.now(), r = { name: flow.name, passed: true, steps: [], actions: 0, keys: 0, popups: 0, problems: [], errors: [], cut: [], erred: false };
  const secret = (text) => flow.steps.filter((s) => s.secret && s.value).reduce((t, s) => [s.value, encodeURIComponent(s.value)].reduce((x, v) => x.split(v).join(HIDE), t), String(text)), say = (s) => sentence(s, touch);
  /** Something a person would notice, with a picture of this moment. */
  const problem = async (id, detail, places) => {
    if (r.problems.some((p) => p.id === id && p.detail === detail)) return;
    const p = { id, detail };
    r.problems.push(p);
    p.proof = { ...(await snap(page, book, places)), did: flow.steps.slice(0, now + 1).map(say) };
  };
  const set = { ...options, ...screen, ...(has('dark') && { colorScheme: 'dark' }), ...(has('zone') && { locale: 'is-IS', timezoneId: zone, extraHTTPHeaders: { 'Accept-Language': 'is-IS,is;q=0.9,en-US;q=0.8,en;q=0.7' } }) };
  const size = touch || has('large') ? screen.viewport : { width: 1024, height: 640 }, video = film ? { recordVideo: { dir: shotDir, size } } : {};
  const session = async (more) => (guard ? (await guardedContext(browser, { ...set, ...more })).ctx : browser.newContext({ ...set, ...more }));
  let ctx = await session(video), page;
  const prepare = async () => {
    if (has('zone')) await ctx.addInitScript(() => Object.defineProperty(navigator, 'languages', { get: () => ['is-IS', 'is', 'en-US', 'en'] }));
    if (has('translated')) await ctx.addInitScript(translator, LONGER);
    if (has('pause') || clock) await ctx.clock.install();
    page = await ctx.newPage();
  };
  try { await prepare(); } catch (e) { await ctx.close(); if (!film) throw e; ctx = await session(); await prepare(); } // the video recorder is not installed

  // ---- what happens around the page ----
  const film1 = page.video(), writes = [], dialogs = [];
  const called = new Set(); // pages and data that are on their way
  let fresh = null, now = 0, answer = null, pressed = false; // answer: how the server answered when the page was opened
  const attach = async (p) => {
    p.setDefaultTimeout(limit);
    p.on('dialog', (d) => { dialogs.push(d.message()); d.accept().catch(() => {}); });
    p.on('pageerror', (e) => r.errors.push(String(e.message).slice(0, 300)));
    p.on('response', (x) => { try { if (x.request().isNavigationRequest() && x.frame() === p.mainFrame()) answer = { url: x.url().split('#')[0], status: x.status() }; } catch { /* the page is just closing */ } });
    p.on('request', (q) => {
      if (/^(document|fetch|xhr)$/.test(q.resourceType())) called.add(q);
      if (q.method() !== 'POST' || onlyReads(q) || !samePlace(q.url(), startUrl)) return;
      const body = q.postData() || '', u = new URL(q.url());
      writes.push({ step: now, where: u.origin + u.pathname, path: u.pathname, request: q, login: /pass(word|wort)?["=]/i.test(body), safe: /idempoten/i.test(JSON.stringify(q.headers()) + body) });
    });
    const done = (q) => { called.delete(q); const w = writes.find((x) => x.request === q); if (w) w.done = true; };
    p.on('requestfinished', done); p.on('requestfailed', done);
    if (has('slow')) { const cdp = await ctx.newCDPSession(p); await cdp.send('Network.enable'); await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 200000, uploadThroughput: 100000 }); }
  };
  await attach(page);
  ctx.on('page', (p) => { fresh = p; });
  /** A link may open a new tab. A person goes on there. */
  const follow = async () => {
    const p = fresh; fresh = null;
    if (!p || p.isClosed()) return;
    await p.waitForLoadState('domcontentloaded', { timeout: limit }).catch(() => {});
    if (p.isClosed() || !samePlace(p.url(), startUrl)) return;
    page = p; await attach(p);
  };

  // ---- looking ----
  const aliases = []; // a person abroad has another name than the one in the steps
  const words = (t) => { for (const [from, to] of aliases) if (t.includes(from)) { t = t.split(from).join(to); break; } return has('translated') && translate(t) !== t ? [translate(t), t] : [t]; };
  const place = (s) => (s.action === 'choose' ? s.value : s.target), look = (s) => meant(page, s, words(place(s)));
  /** Is the thing of this step there right now? */
  const ready = async (s) => {
    if (!s) return false;
    try { return s.action === 'url' ? page.url().includes(s.target) : s.action === 'title' ? (await page.title()).includes(s.target) : /^(text|click|fill|choose|check|uncheck)$/.test(s.action) && (await shown(either(look(s))).isVisible()); } catch { return false; }
  };
  const reveal = async (all) => {
    let b = null;
    try { b = (await (await all.count() ? all.first().evaluateHandle(opener, undefined, { timeout: 1000 }) : page.evaluateHandle(opener, null))).asElement(); } catch { /* the page is changing */ }
    if (!b) return;
    r.actions++;
    try { if (has('keys')) await keyPress(b, 'the menu'); else await patiently(page, 1500, () => (touch ? b.tap({ timeout: 1500 }) : b.click({ timeout: 1500 }))); } catch { r.actions--; }
    await page.waitForTimeout(350);
  };
  /** Looks for the thing like a person: waits, opens the menu, and then gives up. */
  const find = async (s) => {
    let opened = 0, end = Date.now() + limit;
    if (has('translated')) await page.waitForFunction(() => window.__qaTranslated, null, { timeout: Math.min(limit, 4000), polling: 100 }).catch(() => {});
    for (;;) {
      await follow();
      const list = look(s), all = either(list), left = end - Date.now(), seen = async () => { for (const l of list) if (await shown(l).count().catch(() => 0)) return shown(l); return null; };
      const why = left <= 0 && (await trouble(page)), last = left <= 0 && !why && (await seen()); // nobody can look at a page that is busy
      if (why) throw new Stuck(why === 'page' ? 'The page did not react in time' : 'The next page did not open in time');
      if (last) return last;
      if (left <= 0) throw new Stuck(await all.count().catch(() => 0) ? (s.action === 'text' ? `The text "${s.target}" is on the page, but it cannot be seen` : `"${place(s)}" is on the page, but it cannot be seen`) : s.action === 'text' ? `The text "${s.target}" did not appear` : `"${place(s)}" was not found`);
      try { await shown(all).waitFor({ timeout: Math.min(left, slice) }); } catch (e) {
        if (!/Timeout/.test(e.message)) { if (page.isClosed()) throw new Stuck('The page closed itself'); await page.waitForTimeout(100); } else if (odd && opened < 3) { opened++; const t = Date.now(); await reveal(all); end += Date.now() - t; }
        continue;
      }
      const it = await seen();
      if (it) return it;
    }
  };
  const missed = (e, s) => {
    if (e instanceof Stuck) throw e;
    const text = String(e.message), cover = text.match(/(<[^>]{1,80}>)[^\n]*intercepts pointer events/), what = `"${place(s)}"`;
    throw new Stuck(cover ? `${what} is covered by ${cover[1]}` : /not enabled/.test(text) ? `${what} is switched off` : /outside of the viewport/.test(text) ? `${what} lies outside the screen` : /not stable/.test(text) ? `${what} keeps moving` : /Timeout/.test(text) ? `${what} ${STUCK[e.stuck] || 'could not be used'}` : firstLine(e));
  };

  // ---- using the keyboard only ----
  const tabTo = async (el, what) => {
    const h = el.elementHandle ? await el.elementHandle({ timeout: 2000 }) : el, at = () => h.evaluate(keyboardAt);
    await page.evaluate(() => { window.__qaKeys = new Map(); window.__qaLast = null; });
    let s = await at(), outside = 0;
    for (let i = 0; i < 400 && !s.here; i++) {
      if (s.arrows && !s.again) { for (const k of ['ArrowRight', 'ArrowDown']) for (let n = 0; n < 30 && !s.here; n++) { await page.keyboard.press(k); r.keys++; s = await at(); if (s.again) break; } if (s.here) break; }
      await page.keyboard.press('Tab'); r.keys++;
      s = await at();
      if (s.body && ++outside > 2) break; // once around the whole page
      if (s.again && s.times > s.most) throw new Stuck(`The Tab key does not leave "${s.name}"`);
      if (!s.again && s.times > s.most) break;
    }
    if (!s.here) throw new Stuck(`"${what}" cannot be reached with the Tab key`);
    return h;
  };
  const keyPress = async (el, what) => {
    const h = await tabTo(el, what), box = await h.evaluate((e, q) => (e.closest('label')?.control || e).matches(q), BOX);
    const look1 = () => page.evaluate(() => location.href + document.body.innerHTML.length + document.body.innerText).catch(() => 'new page'), native = await h.evaluate((e) => !!e.closest('a[href],button,input,summary,select,label')), was = native ? '' : await look1();
    await page.evaluate(hearing).catch(() => {});
    await page.keyboard.press(box ? 'Space' : 'Enter'); r.keys++;
    if (native) return;
    await page.waitForTimeout(400);
    if ((await look1()) !== was) return;
    await page.keyboard.press('Space'); r.keys++;
    await page.waitForTimeout(400);
    if ((await look1()) === was) throw new Stuck(`"${what}" does not react to Enter or Space`);
  };
  const spokenName = async (el, s) => {
    const line = await el.ariaSnapshot({ timeout: 1500 }).catch(() => null);
    if (line && !/^- [\w]+ "/.test(line) && !/placeholder/.test(line)) await problem('nameless', `The field "${place(s)}" has no spoken name`, [await el.elementHandle().catch(() => null)]);
  };

  // ---- typing ----
  const typed = []; // on the page that is open now
  const fillIn = async (el, value, s) => {
    const { special } = await el.evaluate(aboutField);
    if (!has('keys')) return el.fill(value);
    await tabTo(el, place(s)); await spokenName(el, s);
    if (special) return el.fill(value);
    await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.type(value);
    return undefined;
  };
  const valueOf = async (t) => shown(either(look(t.s))).inputValue({ timeout: 400 }).catch(() => null);
  const fillStep = async (s) => {
    const el = await find(s), about = await el.evaluate(aboutField);
    if (has('translated')) about.hint = untranslate(about.hint);
    let { value } = s;
    if (has('accents') && !s.secret && /^(text|)$/.test(about.type) && !about.login && /\bname\b|(first|last|full|sur).?name|vorname|nachname|nombre|apellido|prénom/i.test(about.hint) && !/user|log.?in|nick|company|business|organi|file|domain|host|project|team|card|account|product|display/i.test(about.hint) && /^[\p{L} .'-]+$/u.test(value)) {
      const parts = value.trim().split(/\s+/), full = parts.length > 1 || !/first|last|sur|vorname|nachname|apellido|prénom/i.test(about.hint) ? `${FOREIGN.first} ${FOREIGN.last}` : /last|sur|nachname|apellido/i.test(about.hint) ? FOREIGN.last : FOREIGN.first;
      aliases.push([value, full]);
      if (parts.length > 1) aliases.push([parts[0], FOREIGN.first], [parts.at(-1), FOREIGN.last]);
      value = r.renamed = full;
    }
    await measure(el, s);
    r.actions++;
    try { await fillIn(el, value, s); } catch (e) { missed(e, s); }
    typed.push({ s, value, ...about, secret: s.secret || about.type === 'password' });
    if (/^\d{4}-\d\d-\d\d$/.test(value)) r.date = { typed: value };
  };

  // ---- pressing ----
  /** Is the button far down, or its text cut off? */
  const measure = async (el, s) => {
    const m = await el.evaluate((e) => { const b = e.getBoundingClientRect(), c = getComputedStyle(e); return { far: b.top / innerHeight, button: e.matches('button,input,[role=button]'), cut: c.overflowX !== 'visible' && e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 2 }; }, undefined, { timeout: 2000 }).catch(() => ({}));
    if (m.button && m.far > 3.5) r.far = Math.max(r.far || 0, Math.round(m.far)), r.farStep = s.line;
    if (m.cut) { r.cut.push(place(s)); if (book) (r.cutAt ||= {})[place(s)] = { ...(await snap(page, book, [await el.elementHandle().catch(() => null)])), did: flow.steps.slice(0, now + 1).map(say) }; }
  };
  const hit = async (el, s, time = limit) => {
    if (has('keys')) return keyPress(el, place(s));
    let spot = null, h = null;
    const before = writes.length, o = { timeout: odd ? Math.min(time, 5000) : time, noWaitAfter: has('taps') };
    if (has('taps')) { await el.scrollIntoViewIfNeeded().catch(() => {}); const b = await el.boundingBox().catch(() => null); h = await el.elementHandle().catch(() => null); if (b) spot = [b.x + b.width / 2, b.y + b.height / 2]; }
    for (let i = 0; ; i++) {
      try {
        if (!spot) await patiently(page, o.timeout, () => (touch ? el.tap(o) : el.click(o)));
        else { // Playwright waits for the next page after a tap. An impatient person does not
          await patiently(page, o.timeout, () => (touch ? el.tap({ ...o, trial: true }) : el.click({ ...o, trial: true })));
          const b = await el.boundingBox(); if (b) spot = [b.x + b.width / 2, b.y + b.height / 2];
          await (touch ? page.touchscreen.tap(...spot) : page.mouse.click(...spot));
        }
        break;
      } catch (e) {
        const closed = !i && /intercepts pointer events/.test(e.message) ? await clearOverlays(page) : [];
        if (!closed.length) return missed(e, s);
        r.popups += closed.length; r.actions += closed.length;
      }
    }
    // Nothing seems to happen, so the impatient person taps again. Only while something is being sent, because a second tap would close a menu again.
    if (spot && h) {
      for (let i = 0; i < 12 && writes.length === before; i++) await page.waitForTimeout(20);
      const first = writes[before];
      // While a form is being sent, the page cannot be asked. It is still there, with the same button.
      if (first && !first.done && (first.request.isNavigationRequest() || await h.evaluate((e, [x, y]) => e.isConnected && !e.disabled && e.getAttribute('aria-disabled') !== 'true' && e.contains(document.elementFromPoint(x, y)), spot).catch(() => false))) {
        await (touch ? page.touchscreen.tap(...spot) : page.mouse.click(...spot));
        await page.waitForTimeout(250);
        const again = writes.slice(before + 1).find((w) => w.where === first.where);
        if (again && !first.login && !first.safe) await problem('twice', `POST ${first.path} at "${s.line}"`, [h]);
      }
    }
    return undefined;
  };

  // ---- a mistake on purpose ----
  /** The fields themselves, to mark them in a picture. */
  const fieldsOf = (list) => Promise.all(list.map((t) => either(look(t.s)).first().elementHandle({ timeout: 300 }).catch(() => null)));
  const view = () => page.evaluate(() => ({ url: location.href, lines: document.body.innerText.split('\n').map((l) => l.trim()).filter(Boolean), marked: document.querySelectorAll('[aria-invalid=true]').length })).catch(() => null);
  /** Sends the form with one mistake first. Returns true when it was accepted, so the journey goes on from there. */
  const errFirst = async (send, i) => {
    const next = flow.steps.slice(i + 1).find((x) => !/^(wait|noText|press|open)$/.test(x.action));
    if (next?.action === 'text' && ERROR_WORDS.test(next.target)) return false; // this journey is about a mistake itself
    const mail = typed.find((t) => t.value.includes('@') && !t.secret && (t.type === 'email' || /e-?mail/i.test(t.hint))), pass = typed.find((t) => t.type === 'password' && t.login), must = typed.find((t) => t.required && !t.secret);
    const [plan, wrong, kind] = pass && typos.left > 0 && next ? [pass, `${pass.value}x`, 'password'] : mail ? [mail, mail.value.replace('@', '.'), 'mail'] : must ? [must, '', 'empty'] : [];
    if (!plan) return false;
    if (kind === 'password') typos.left--;
    r.erred = true;
    if (kind === 'mail') aliases.unshift([plan.value, wrong]);
    const known = await ready(next), old = await view(), field = async () => shown(either(look(plan.s)));
    const attempt = async (value) => {
      await fillIn(await find(plan.s), value, plan.s);
      dialogs.length = 0;
      try { await send(1500); } catch (e) { if (/switched off/.test(e.message)) return { off: true, message: 'off', there: true }; throw e; }
      let res = {};
      for (let n = 0, sign = 0; n < 40 && n * 100 < limit; n++) {
        await page.waitForTimeout(100);
        if (!known && next && (await ready(next))) return { accepted: true };
        const v = await view(), there = await (await field()).count().catch(() => 0) > 0;
        const native = there && (await (await field()).evaluate((e) => !!e.form && !e.form.noValidate && !!e.validity && !e.validity.valid, undefined, { timeout: 500 }).catch(() => false));
        const lines = v && old ? v.lines.filter((l) => !old.lines.includes(l) && /\p{L}{2}/u.test(l)) : [];
        res = { there, native, lines, message: native || dialogs.length > 0 || lines.length > 0 || (v && old && v.marked > old.marked) };
        if (res.message && ++sign > 5) break; // the answer may still be on its way
      }
      return res;
    };
    let a = await attempt(wrong);
    r.actions += 2;
    const label = `"${plan.s.target}"`;
    if (a.accepted) {
      if (kind === 'password') { if (/^(text|url|title)$/.test(next.action)) await problem('anyPassword', `At "${flow.steps[i].line}"`); } else await problem('accepted', kind === 'mail' ? `The e-mail address without "@" in ${label}` : `The required field ${label} was empty`);
      return true;
    }
    if (kind === 'mail') aliases.shift();
    const wrongField = [await (await field()).elementHandle({ timeout: 300 }).catch(() => null)];
    if (a.there && !a.message) await problem('silent', kind === 'mail' ? `After an e-mail address without "@" in ${label}` : kind === 'password' ? 'After a wrong password' : `After ${label} was left empty`, wrongField);
    const told = [...(a.lines || []), ...dialogs].find((l) => TECHNICAL.test(l));
    if (told) await problem('technical', `"${told.slice(0, 120)}"`, [{ text: told }]);
    if (!a.there) { r.actions++; await page.goBack({ timeout: limit }).catch(() => {}); if (await (await field()).count().catch(() => 0) === 0) await page.waitForTimeout(500); } // an error page without the form
    const repair = async (id) => {
      const lost = [];
      for (const t of typed) if (t !== plan && (await valueOf(t)) !== t.value) lost.push(t);
      const seen = lost.filter((t) => !t.secret);
      if (id && seen.length) await problem(id, `Empty again: ${seen.map((t) => t.s.target).join(', ')}`, await fieldsOf(seen));
      for (const t of lost) { await fillIn(await find(t.s), t.value, t.s); r.actions++; }
    };
    await repair('lostMistake');
    // Phones like to add a space after an e-mail address.
    if (kind === 'mail' && plan.type !== 'email' && next && !known) {
      a = await attempt(`${plan.value} `);
      if (a.accepted) return true;
      if (a.there && a.message && !a.off) await problem('space', `In ${label}`, wrongField);
      if (!a.there) await page.goBack({ timeout: limit }).catch(() => {});
      await repair();
    }
    await fillIn(await find(plan.s), plan.value, plan.s);
    return false;
  };

  // ---- going back and taking a break ----
  const isAction = (s) => /^(fill|choose|check|uncheck|click|press)$/.test(s.action), sender = (s) => /^(click|press)$/.test(s.action);
  const lastAction = flow.steps.findLastIndex(isAction), fills = flow.steps.some((s) => s.action === 'fill');
  let went = false, leaving = null, everTyped = false;
  const backAndForth = async () => {
    const { url, left } = leaving, here = page.url();
    went = true; r.actions += 2;
    await page.evaluate(() => { window.__qaSame = 1; }).catch(() => {});
    try { await page.goBack({ timeout: limit }); } catch (e) { throw new Stuck(`Going back leads to an error (${/Timeout/.test(firstLine(e)) ? 'the page did not open in time' : explain(e)})`); }
    await page.waitForTimeout(300);
    if (page.url() === here) return; // the button had no effect, for example because the address was only replaced
    const same = await page.evaluate(() => !!window.__qaSame).catch(() => false), lost = [];
    if (same && page.url() === url) for (const t of left) { const v = await valueOf(t); if (!t.secret && v !== null && v !== t.value) lost.push(t); }
    if (lost.length) await problem('lostBack', `Empty again: ${lost.map((t) => t.s.target).join(', ')}`, await fieldsOf(lost));
    if (!same) r.loadedAgain = true;
    try { await page.goForward({ timeout: limit }); } catch (e) { throw new Stuck(`Going forward again leads to an error (${/Timeout/.test(firstLine(e)) ? 'the page did not open in time' : explain(e)})`); }
    await page.waitForTimeout(300);
  };
  const lastSend = flow.steps.findLastIndex((s, i) => sender(s) && flow.steps.slice(0, i).some((x) => /^(fill|choose|check)$/.test(x.action))), restAt = lastSend >= 0 ? lastSend : flow.steps.findLastIndex(sender);
  const rest = async () => {
    const at = () => page.url().split('#')[0], was = at();
    for (let m = 0; m < MINUTES; m++) {
      await page.clock.fastForward(60000);
      await page.waitForTimeout(150);
      // A polite page asks whether the person is still there.
      const asked = await page.evaluate(() => { for (const b of document.querySelectorAll('[role=dialog] button,[role=alertdialog] button,dialog[open] button,[aria-modal=true] button')) if (b.getClientRects().length && /stay|continue|extend|keep|still here|more time|yes/i.test(b.innerText)) { b.click(); return true; } return false; }).catch(() => false);
      if (asked) { r.actions++; r.asked = true; await page.waitForTimeout(200); }
    }
    const soon = Date.now() / 1000 + MINUTES * 60;
    for (const c of await ctx.cookies()) if (c.expires > 0 && c.expires < soon && !r.asked) await ctx.clearCookies({ name: c.name, domain: c.domain, path: c.path });
    await page.waitForTimeout(200);
    if (at() !== was) throw new Stuck(`During the break the page changed to ${new URL(page.url()).pathname}`);
    const lost = [];
    for (const t of typed) if ((await valueOf(t)) !== t.value) lost.push(t);
    if (lost.length) await problem('lostPause', `Empty again: ${lost.map((t) => t.s.target).join(', ')}`, await fieldsOf(lost));
    for (const t of lost) { r.actions++; await fillIn(await find(t.s), t.value, t.s); }
  };

  // ---- the steps ----
  const open = async (url, strict) => {
    const res = await reopen(page, url, { waitUntil: 'commit', timeout: limit * (has('slow') ? 2 : 4) });
    if (strict && res && res.status() >= 400) throw new Stuck(`The page answers with HTTP ${res.status()}`);
    await page.waitForLoadState('load', { timeout: limit }).catch(() => {}); // a person waits a little, and then starts, also when a picture is still missing
    typed.length = 0;
  };
  const press = async (s, i, send) => {
    const from = { url: page.url(), left: [...typed], shown: has('keys') && (await ready(flow.steps[i + 1])) };
    if (has('mistakes') && !r.erred && typed.length && (s.action === 'press' ? /^enter$/i.test(s.target) : await (await find(s)).evaluate(sendsForm)) && (await errFirst(send, i))) { typed.length = 0; return; }
    r.actions++; called.clear();
    await send();
    pressed = true; r.new = !from.shown;
    if (has('back') && !went && (i < lastAction || flow.auto) && (everTyped || !fills)) leaving = from;
    if (typed.length && page.url() !== from.url) typed.length = 0;
  };
  /** A person looks at what a click did before doing the next thing. So everything that the click called arrives first, unless it takes very long. */
  const arrived = async () => {
    pressed = false;
    for (let quiet = 0, end = Date.now() + 5000; quiet < 4 && Date.now() < end; quiet = called.size ? 0 : quiet + 1) await wait(50);
    await follow();
    await page.waitForLoadState('domcontentloaded', { timeout: 2000 }).catch(() => {});
  };
  const act = async (s, i) => {
    now = i;
    if (pressed && /^(open|click|fill|choose|check|uncheck|press)$/.test(s.action)) await arrived();
    if (leaving && !went) {
      for (const end = Date.now() + limit; Date.now() < end && !(await ready(s)) && /^(text|url|title|click|fill|choose|check|uncheck)$/.test(s.action);) await page.waitForTimeout(100);
      if (page.url() !== leaving.url) await backAndForth();
      leaving = null;
    }
    if (has('pause') && i === restAt) await rest();
    switch (s.action) {
      case 'open': await open(new URL(s.target, startUrl).href, true); break;
      case 'fill': await fillStep(s); everTyped = true; break;
      case 'choose': {
        const el = await find(s);
        r.actions++;
        try {
          if (has('keys')) { await tabTo(el, s.value); await spokenName(el, s); }
          const names = await el.evaluate((e) => [...e.options].map((o) => o.label || o.text)), label = words(s.target).find((w) => names.some((n) => n.trim() === w)) || s.target;
          await el.selectOption({ label });
        } catch (e) { missed(e, s); }
        break;
      }
      case 'check': case 'uncheck': {
        const el = await find(s), want = s.action === 'check', box = await el.evaluate((e, q) => e.matches(q), BOX), state = box ? el : either(words(s.target).map((t) => named(page, t).and(page.locator(BOX)))).first();
        if ((await state.isChecked().catch(() => !want)) === want) break;
        r.actions++;
        try { if (has('keys')) await keyPress(el, s.target); else await patiently(page, limit, () => (!box ? el.click({ position: { x: 4, y: 4 } }) : want ? el.check() : el.uncheck())); } catch (e) { missed(e, s); } // the real box is often hidden behind a drawn one
        break;
      }
      case 'click': { const el = await find(s); await measure(el, s); await press(s, i, async (time) => hit(await find(s), s, time)); break; }
      case 'press': await press(s, i, () => page.keyboard.press(s.target)); break;
      case 'wait': await page.waitForTimeout(Math.min(Number(s.target), 30) * 1000); break;
      case 'text': {
        const el = await find(s);
        if (has('keys') && r.new && !(await el.evaluate(wasHeard).catch(() => true))) await problem('unheard', `"${s.target}" appears without a word`, [await el.elementHandle().catch(() => null)]);
        r.new = false;
        break;
      }
      case 'noText': await page.waitForTimeout(300); try { await shown(either(look({ ...s, action: 'text' }))).waitFor({ state: 'detached' }); } catch { throw new Stuck(`The text "${s.target}" is still there`); } break;
      case 'url': for (const end = Date.now() + limit; !page.url().includes(s.target); await page.waitForTimeout(50)) { await follow(); if (Date.now() > end) throw new Stuck(`The address never contained "${s.line.replace(/^expect url /i, '')}"`); } break;
      case 'title': try { await page.waitForFunction((t) => document.title.includes(t), s.target, { polling: 100 }); } catch { throw new Stuck(`The title never contained "${s.target}"`); } break;
    }
    if (r.renamed || r.date) {
      const raw = await page.evaluate(() => document.body.innerText).catch(() => ''), text = has('translated') ? untranslate(raw) : raw, wrong = text.match(BROKEN_NAME);
      if (r.renamed && wrong) await problem('brokenName', `"${text.slice(Math.max(0, wrong.index - 5), wrong.index + 20).replace(/\s+/g, ' ').trim()}" instead of "${r.renamed}"`, [{ text: wrong[0], words: wrong[0] }]);
      if (r.date && written(r.date.typed).some((d) => text.includes(d))) r.date.right = true;
      else if (r.date) for (const move of [-1, 1]) { const d = written(r.date.typed, move).find((x) => text.includes(x)); if (d && !r.date.other) { r.date.other = d; r.date.proof = { ...(await snap(page, book, [{ text: d, words: d }])), did: flow.steps.slice(0, now + 1).map(say) }; } }
    }
  };
  /** When a step fails on an error page, that page is the reason. */
  const errorPage = () => (answer?.status >= 400 && answer.url === page.url().split('#')[0] ? `. The page ${new URL(answer.url).pathname} ${answer.status >= 500 ? 'has a server error' : /404|410/.test(answer.status) ? 'does not exist' : 'was refused'} (HTTP ${answer.status})` : '');
  const clean = (e, s) => { const line = firstLine(e); let text = e instanceof Stuck ? e.message : /Timeout/.test(line) ? (s.action === 'open' ? 'The page did not open in time' : `"${place(s)}" could not be used`) : /^page\.goto: /.test(line) ? explain(e) : line; if (!/HTTP \d/.test(text)) text += errorPage(); return s.secret && s.value ? text.split(s.value).join(HIDE) : text; };
  try {
    await open(startUrl);
    for (const [i, s] of flow.steps.entries()) {
      const t = Date.now();
      try { await act(s, i); r.steps.push({ step: s.line, ms: Date.now() - t, ok: true }); } catch (e) {
        r.steps.push({ step: s.line, ms: Date.now() - t, ok: false });
        Object.assign(r, { passed: false, failedAt: s.line, error: (await responds(page, 2000)) ? clean(e, s) : HANG.see });
        break;
      }
    }
    if (r.passed && leaving && !went && page.url() !== leaving.url) await backAndForth();
    await page.waitForTimeout(300);
    if (r.passed && !(await responds(page, 5000))) throw new Stuck(HANG.see);
  } catch (e) { Object.assign(r, { passed: false, failedAt: r.steps.length ? 'the end' : `open ${startUrl}`, error: (await responds(page, 2000)) ? clean(e, { action: 'open' }) : HANG.see }); }
  r.ms = Date.now() - began;
  if (!r.passed && !(await responds(page, 1000))) await stopScript(page); // for the picture of the end
  r.url = page.url();
  r.lang = (await there(page, 2000)) ? await page.evaluate(() => document.documentElement.lang.slice(0, 2).toLowerCase()).catch(() => '') : '';
  const shot = `${name}.png`, stop = !r.passed && flow.steps[r.steps.length - 1], window_ = page.viewportSize();
  await steady(page, { path: path.join(shotDir, shot), timeout: 10000 }).then(() => { r.screenshot = `screenshots/${shot}`; }).catch(() => {});
  const box = stop && /^(text|click|fill|choose|check|uncheck)$/.test(stop.action) ? await either(look(stop)).first().boundingBox({ timeout: 500 }).catch(() => null) : null;
  if (!r.passed) r.proof = {
    ...(r.screenshot && window_ && { picture: r.screenshot, size: [window_.width, window_.height], marks: [box && inside([box.x, box.y, box.width, box.height], [window_.width, window_.height])].filter(Boolean) }),
    did: flow.steps.slice(0, r.steps.length).map(say), see: secret(r.error), log: [['Address at the end', secret(r.url)], ['Console', secret([...new Set(r.errors)].slice(0, 4).join('\n'))]],
  };
  if (keepSession) r.session = await ctx.storageState();
  const films = ctx.pages().map((p) => p.video()).filter((v) => v && v !== film1); // only the first tab is shown
  await ctx.close();
  if (film1) try { fs.renameSync(await film1.path(), path.join(shotDir, `${name}.webm`)); r.video = `screenshots/${name}.webm`; } catch { /* no video this time */ }
  for (const f of films) await f.delete().catch(() => {});
  return r;
}

module.exports = { walk, ERROR_WORDS, TECHNICAL };
