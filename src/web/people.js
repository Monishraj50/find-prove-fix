// Tests a page the way different people use it: keyboard only, zoomed in, or in another language.
const { issue, some } = require('../util');
const { lineWith } = require('../proof');
const quote = (list) => some([...new Set(list)].map((t) => `"${t}"`));
/** Things found in the page as [name, place]: the names for the text, the places for the picture. */
const names = (list) => list.map(([name]) => name), at = (list) => [...new Set(list.map(([, place]) => place).filter(Boolean))].slice(0, 8);

/** Presses Tab through the page and watches where the focus goes. */
async function keyboard(page) {
  const out = [];
  const start = await page.evaluate(() => {
    const visible = (e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.opacity !== '0' && (!e.checkVisibility || e.checkVisibility()); };
    const NATIVE = 'a[href],button,input,select,textarea,summary,iframe,audio[controls],video[controls],[contenteditable],[tabindex]';
    const box = (e) => { const r = e.getBoundingClientRect(); return [r.width, r.height, r.x + scrollX, r.y + scrollY].map(Math.round); };
    const paint = (e, pseudo) => { const s = getComputedStyle(e, pseudo); return [s.outlineStyle === 'none' || s.outlineWidth === '0px' ? '' : s.outline, s.boxShadow, s.border, s.background, s.color, s.textDecoration, s.opacity, s.transform].join(); };
    // Focus may be shown on the control, on what is around it, or on the label next to it.
    const look = (e) => JSON.stringify([box(e), paint(e), paint(e, '::before'), paint(e, '::after'), ...[e.parentElement, e.parentElement?.parentElement, e.nextElementSibling, e.labels?.[0]].filter(Boolean).map((x) => paint(x))]);
    const name = (e) => (e.innerText || e.getAttribute('aria-label') || e.labels?.[0]?.innerText || e.placeholder || e.title || e.name || e.value || e.tagName.toLowerCase()).trim().replace(/\s+/g, ' ').slice(0, 40);
    document.activeElement?.blur();
    const stops = [...document.querySelectorAll(NATIVE)].filter((e) => e.tabIndex >= 0 && !e.disabled && visible(e));
    window.__keys = { name, look, before: new Map(stops.map((e) => [e, look(e)])) };
    const mouseOnly = [...document.querySelectorAll('[onclick],[role=button],[role=link],[role=checkbox],[role=switch]')]
      .filter((e) => visible(e) && !e.matches(NATIVE) && !e.closest('a[href],button,label,summary') && !e.querySelector(NATIVE) && !e.matches('html,body,main,form'));
    return { stops: stops.length, mouseOnly: mouseOnly.map((e) => [name(e), window.__place?.(e)]) };
  });
  const unseen = [], covered = [];
  let same = 0, last = null;
  for (let i = 0; i < Math.min(start.stops + 3, 80); i++) {
    await page.keyboard.press('Tab');
    const s = await page.evaluate(() => {
      const e = document.activeElement, k = window.__keys;
      if (!k || !e || e === document.body) return null;
      const again = e === k.last; k.last = e;
      const r = e.getBoundingClientRect(), inside = [[0.5, 0.5], [0.1, 0.5], [0.9, 0.5]].map(([x, y]) => [r.x + r.width * x, r.y + r.height * y]).filter(([x, y]) => x > 0 && y > 0 && x < innerWidth && y < innerHeight);
      const hidden = r.width > 1 && inside.length > 0 && inside.every(([x, y]) => { const top = document.elementFromPoint(x, y); return top && !e.contains(top) && !top.contains(e) && !e.labels?.[0]?.contains(top); });
      return { name: k.name(e), at: window.__place?.(e), again, shown: !k.before.has(e) || k.look(e) !== k.before.get(e), hidden, parts: /^(IFRAME|VIDEO|AUDIO)$/.test(e.tagName) || /^(date|time|month|week|datetime-local)$/.test(e.type) };
    }).catch(() => null);
    if (!s) { last = null; continue; }
    if (!s.shown && !s.parts) unseen.push([s.name, s.at]);
    if (s.hidden) covered.push([s.name, s.at]);
    same = s.again && !s.parts ? same + 1 : 0;
    last = s;
    if (same >= 2) break;
  }
  if (same >= 2 && start.stops > 1) out.push(issue('keyboard', 'critical', 'Keyboard gets stuck', `The Tab key does not leave "${last.name}"`, 'Let Tab and Shift+Tab leave this control (WCAG 2.1.2).', { at: [last.at], scene: 'focus', did: [`Click into "${last.name}"`, 'Press Tab three times'], see: 'The focus is still in the same control' }));
  if (start.mouseOnly.length) out.push(issue('keyboard', 'major', 'Control works only with a mouse', quote(names(start.mouseOnly)), 'Use a real <button> or <a>, or add tabindex="0" and react to Enter and Space (WCAG 2.1.1).', { at: at(start.mouseOnly), did: ['Press Tab again and again until you have been through the whole page'], see: `The focus never stops at "${start.mouseOnly[0][0]}"` }));
  if (unseen.length) out.push(issue('keyboard', 'major', 'Keyboard focus is not visible', quote(names(unseen)), 'Do not remove the outline, or show the focus in another clear way (WCAG 2.4.7).', { at: at(unseen), scene: 'focus', did: [`Press Tab until you reach "${unseen[0][0]}"`], see: 'It looks the same as before, so nobody knows where the keyboard is' }));
  if (covered.length) out.push(issue('keyboard', 'minor', 'Focused control is hidden behind something', quote(names(covered)), 'Add scroll-padding for fixed headers and footers (WCAG 2.4.11).', { at: at(covered), scene: 'focus', did: [`Press Tab until you reach "${covered[0][0]}"`], see: 'It lies behind another part of the page' }));
  return out;
}

// Runs in the page. Lists elements whose text is cut off now, and what makes the page scroll sideways.
const layoutTools = () => {
  const label = (e) => (e.innerText || e.alt || e.getAttribute('aria-label') || e.id || e.className || e.tagName).toString().trim().replace(/\s+/g, ' ').slice(0, 40) || e.tagName.toLowerCase();
  const name = (e) => [label(e), window.__place?.(e)];
  // An Arabic page is read from right to left and grows to the left. start and end count from the side where the reading begins. Phones open such a page scrolled to its end.
  const along = (b) => { const width = document.documentElement.clientWidth, x = scrollX; return getComputedStyle(document.body).direction === 'rtl' ? { start: width - b.right - x, end: width - b.left - x } : { start: b.left + x, end: b.right + x }; };
  window.__layout = {
    label, name,
    cut: () => new Set([...document.querySelectorAll('body *')].filter((e) => {
      if (e.clientWidth < 8 || e.clientHeight < 8 || ![...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim())) return false;
      const s = getComputedStyle(e), wide = e.scrollWidth > e.clientWidth + 2, high = e.scrollHeight > e.clientHeight + 4;
      return s.visibility !== 'hidden' && (s.overflow !== 'visible' ? (wide || high) && !/auto|scroll/.test(s.overflow) : wide && s.display !== 'inline' && /button|a|label|th|td|h\d/i.test(e.tagName));
    })),
    // Text beyond the edge where a line ends, which no scrolling can reach.
    lost: () => {
      const width = document.documentElement.clientWidth, out = [], walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) {
        const e = walk.currentNode.parentElement;
        if (walk.currentNode.data.trim().length < 3 || e.closest('script,style,noscript')) continue;
        const b = e.getBoundingClientRect(), s = getComputedStyle(e), { start, end } = along(b);
        if (!b.width || s.visibility === 'hidden' || start < 0 || start > width - 10 || end < width + 10) continue;
        let boxed = false;
        for (let p = e; p && p !== document.body; p = p.parentElement) { const c = getComputedStyle(p); if (/auto|scroll|hidden|clip/.test(c.overflowX) || c.position === 'fixed') boxed = true; }
        if (!boxed) out.push(name(e));
      }
      return out;
    },
    sideways: () => {
      const root = document.documentElement, width = root.clientWidth;
      if (root.scrollWidth <= width + 1 || [root, document.body].some((e) => /hidden|clip/.test(getComputedStyle(e).overflowX))) return null;
      // Data tables, maps and code may scroll sideways, but in their own box and not the whole page.
      const wide = [...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && along(r).end > width + 1 && getComputedStyle(e).position !== 'fixed'; });
      return { by: document.documentElement.scrollWidth - width, who: wide.filter((e) => !wide.some((o) => o !== e && e.contains(o))).slice(0, 3).map((e) => [`<${e.tagName.toLowerCase()}> ${label(e)}`, window.__place?.(e)]) };
    },
    /** Lines and letters further apart, as people with dyslexia set it. */
    spread: () => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync('*{line-height:1.5!important;letter-spacing:.12em!important;word-spacing:.16em!important}p{margin-bottom:2em!important}');
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
      return () => { document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== sheet); };
    },
    /** Texts as long as in a wordy translation. */
    lengthen: () => {
      const ACCENTS = { a: 'á', e: 'é', i: 'í', o: 'ö', u: 'ü', c: 'ç', n: 'ñ', s: 'š', y: 'ý', A: 'Å', E: 'É', I: 'Î', O: 'Ö', U: 'Û' };
      const saved = [], walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) {
        const n = walk.currentNode, t = n.data.trim();
        if (!/[a-z]{2}/i.test(t) || n.parentElement.closest('script,style,noscript,textarea,code,pre')) continue;
        const more = Math.ceil(t.length * (t.length <= 10 ? 1 : t.length <= 30 ? 0.6 : 0.3));
        saved.push([n, n.data]);
        n.data = n.data.replace(/[aeioucnsyAEIOU]/g, (x) => ACCENTS[x]).trimEnd() + ' ' + 'žlutý kůň '.repeat(Math.ceil(more / 10)).slice(0, more).trimEnd() + ' ';
      }
      return () => saved.forEach(([n, t]) => { n.data = t; });
    },
  };
};
const ZOOMED = { width: 320, height: 640 };
/** Brings a page into the state in which something was found, for its picture (pictures.js). */
const SCENES = {
  zoom: (page) => page.setViewportSize(ZOOMED).then(() => page.waitForTimeout(200)),
  spread: async (page) => { await page.evaluate(layoutTools); await page.evaluate(() => { window.__layout.spread(); }); },
  long: async (page) => { await page.evaluate(layoutTools); await page.evaluate(() => { window.__layout.lengthen(); }); },
  mirror: (page) => page.evaluate(() => { const root = document.documentElement; root.dir = root.dir === 'rtl' ? 'ltr' : 'rtl'; }),
};

/** The parts that make a page wider than its screen: [name, place]. */
async function tooWide(page) { await page.evaluate(layoutTools); return (await page.evaluate(() => window.__layout.sideways()))?.who || []; }

/** 400% zoom on a 1280 pixel wide screen leaves 320 pixels. Also applies wider text spacing. */
async function zoom(page) {
  const out = [], size = page.viewportSize();
  await page.evaluate(layoutTools);
  const cut = await page.evaluate(() => {
    const before = window.__layout.cut(), undo = window.__layout.spread();
    const now = [...window.__layout.cut()].filter((e) => !before.has(e)).map(window.__layout.name);
    undo();
    return now;
  });
  if (cut.length) out.push(issue('zoom', 'minor', 'Text is cut off with wider spacing', quote(names(cut)), 'Do not fix the height of boxes that hold text (WCAG 1.4.12).', { at: at(cut), scene: 'spread' }));
  await page.setViewportSize(ZOOMED);
  await page.waitForTimeout(200);
  const wide = await page.evaluate(() => window.__layout.sideways());
  const lost = wide ? [] : await page.evaluate(() => window.__layout.lost());
  if (wide) out.push(issue('zoom', 'major', 'Page scrolls sideways at 400% zoom', `${wide.by} pixels too wide: ${some(names(wide.who))}`, 'Let the content wrap to one column at 320 pixels (WCAG 1.4.10).', { at: at(wide.who), scene: 'zoom', wide: true }));
  if (lost.length) out.push(issue('zoom', 'major', 'Text is cut off at 400% zoom', quote(names(lost)), 'The page hides what does not fit. Let the text wrap instead (WCAG 1.4.10).', { at: at(lost), scene: 'zoom' }));
  await page.setViewportSize(size);
  await page.waitForTimeout(100);
  return out;
}

/** Translations are often much longer than English. Stretches the texts and looks for ones that no longer fit. */
async function translation(page) {
  await page.evaluate(layoutTools);
  const r = await page.evaluate(() => {
    const L = window.__layout, before = L.cut(), wasWide = L.sideways(), names = new Map([...document.querySelectorAll('body *')].map((e) => [e, L.label(e)])), undo = L.lengthen();
    const cut = [...L.cut()].filter((e) => !before.has(e)).map((e) => [names.get(e), window.__place?.(e)]), wide = !wasWide && L.sideways();
    undo();
    const dir = document.documentElement.dir;
    document.documentElement.dir = dir === 'rtl' ? 'ltr' : 'rtl';
    const mirrored = !wasWide && L.sideways();
    document.documentElement.dir = dir;
    return { cut, wide, mirrored };
  });
  const out = [];
  if (r.cut.length) out.push(issue('languages', 'minor', 'Longer translations do not fit', quote(names(r.cut)), 'Let buttons, menus and headings grow or wrap. German and Finnish texts are often 30 to 100% longer.', { at: at(r.cut), scene: 'long' }));
  if (r.wide) out.push(issue('languages', 'minor', 'Longer translations push the page sideways', some(names(r.wide.who)), 'Let menus and tables wrap when texts get longer.', { at: at(r.wide.who), scene: 'long', wide: true }));
  if (r.mirrored) out.push(issue('languages', 'info', 'Layout breaks for right-to-left languages', some(names(r.mirrored.who)), 'Needed for Arabic, Hebrew and Persian. Use margin-inline-start and similar instead of left and right.', { at: at(r.mirrored.who), scene: 'mirror', wide: true }));
  return out;
}

/** Layout problems on a phone or tablet screen. */
async function phoneLayout(page, phone, html = '') {
  await page.evaluate(layoutTools);
  const r = await page.evaluate(() => {
    const visible = (e) => { const b = e.getBoundingClientRect(), s = getComputedStyle(e); return b.width > 0 && b.height > 0 && s.visibility !== 'hidden' && (!e.checkVisibility || e.checkVisibility()); };
    const small = new Map(), walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const e = walk.currentNode.parentElement;
      if (walk.currentNode.data.trim().length < 3 || e.closest('script,style,noscript,sup,sub') || !visible(e)) continue;
      const px = parseFloat(getComputedStyle(e).fontSize);
      if (px < 12) small.set(e, px);
    }
    const fixed = [...document.querySelectorAll('body *')].filter((e) => /fixed|sticky/.test(getComputedStyle(e).position) && visible(e));
    const share = fixed.map((e) => { const b = e.getBoundingClientRect(); return { e, part: (Math.max(0, Math.min(b.right, innerWidth) - Math.max(b.left, 0)) * Math.max(0, Math.min(b.bottom, innerHeight) - Math.max(b.top, 0))) / (innerWidth * innerHeight) }; }).sort((a, b) => b.part - a.part)[0];
    return {
      viewport: !!document.querySelector('meta[name="viewport" i]'), sideways: window.__layout.sideways(), lost: window.__layout.lost(),
      small: [...small].map(([e, px]) => [`${window.__layout.label(e)} (${Math.round(px * 10) / 10} px)`, window.__place?.(e)]),
      covers: share && share.part > 0.4 ? { part: Math.round(share.part * 100), name: window.__layout.label(share.e), at: window.__place?.(share.e) } : null,
      zooms: [...document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=button]):not([type=submit]):not([type=hidden]),select,textarea')].filter((e) => visible(e) && parseFloat(getComputedStyle(e).fontSize) < 16).map((e) => [window.__layout.label(e), window.__place?.(e)]),
    };
  });
  const out = [], add = (sev, title, detail, fix, proof) => out.push(issue('phones', sev, title, detail, fix, proof));
  if (!r.viewport) add('major', 'Page is not made for phones', 'No viewport tag, so phones show a tiny desktop page', 'Add <meta name="viewport" content="width=device-width, initial-scale=1">.', { at: ['body'], code: lineWith('HTML of the page', html, ['<head', '<title', '<html']) });
  if (r.sideways) add('major', 'Page scrolls sideways', `${r.sideways.by} pixels too wide: ${some(names(r.sideways.who))}`, 'Use max-width: 100% and let content wrap.', { at: at(r.sideways.who), wide: true });
  else if (r.lost.length) add('major', 'Text is cut off at the edge of the screen', quote(names(r.lost)), 'The page hides what does not fit. Let the text wrap instead.', { at: at(r.lost) });
  if (r.small.length) add('minor', 'Text is too small', some(names(r.small)), 'Use at least 12 pixels, better 16.', { at: at(r.small) });
  if (r.covers) add('minor', 'Fixed bar or pop-up covers much of the screen', `"${r.covers.name}" covers ${r.covers.part}%`, 'Make it smaller, or let it scroll away on small screens.', { at: [r.covers.at] });
  if (phone && r.zooms.length) add('info', 'iPhones zoom in when a field is tapped', `${r.zooms.length} field(s) with text smaller than 16 pixels`, 'Use a font size of 16 pixels or more in form fields.', { at: at(r.zooms) });
  return out;
}

module.exports = { keyboard, zoom, translation, phoneLayout, tooWide, SCENES };
