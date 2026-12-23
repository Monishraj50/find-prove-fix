// Tests a page the way different people use it: keyboard only, zoomed in, or in another language.
const { issue, some } = require('../util');
const quote = (list) => some([...new Set(list)].map((t) => `"${t}"`));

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
    return { stops: stops.length, mouseOnly: mouseOnly.map(name) };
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
      return { name: k.name(e), again, shown: !k.before.has(e) || k.look(e) !== k.before.get(e), hidden, parts: /^(IFRAME|VIDEO|AUDIO)$/.test(e.tagName) || /^(date|time|month|week|datetime-local)$/.test(e.type) };
    }).catch(() => null);
    if (!s) { last = null; continue; }
    if (!s.shown && !s.parts) unseen.push(s.name);
    if (s.hidden) covered.push(s.name);
    same = s.again && !s.parts ? same + 1 : 0;
    last = s;
    if (same >= 2) break;
  }
  if (same >= 2 && start.stops > 1) out.push(issue('keyboard', 'critical', 'Keyboard gets stuck', `The Tab key does not leave "${last.name}"`, 'Let Tab and Shift+Tab leave this control (WCAG 2.1.2).'));
  if (start.mouseOnly.length) out.push(issue('keyboard', 'major', 'Control works only with a mouse', quote(start.mouseOnly), 'Use a real <button> or <a>, or add tabindex="0" and react to Enter and Space (WCAG 2.1.1).'));
  if (unseen.length) out.push(issue('keyboard', 'major', 'Keyboard focus is not visible', quote(unseen), 'Do not remove the outline, or show the focus in another clear way (WCAG 2.4.7).'));
  if (covered.length) out.push(issue('keyboard', 'minor', 'Focused control is hidden behind something', quote(covered), 'Add scroll-padding for fixed headers and footers (WCAG 2.4.11).'));
  return out;
}

// Runs in the page. Lists elements whose text is cut off now, and what makes the page scroll sideways.
const layoutTools = () => {
  const label = (e) => (e.innerText || e.alt || e.getAttribute('aria-label') || e.id || e.className || e.tagName).toString().trim().replace(/\s+/g, ' ').slice(0, 40) || e.tagName.toLowerCase();
  window.__layout = {
    label,
    cut: () => new Set([...document.querySelectorAll('body *')].filter((e) => {
      if (e.clientWidth < 8 || e.clientHeight < 8 || ![...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim())) return false;
      const s = getComputedStyle(e), wide = e.scrollWidth > e.clientWidth + 2, high = e.scrollHeight > e.clientHeight + 4;
      return s.visibility !== 'hidden' && (s.overflow !== 'visible' ? (wide || high) && !/auto|scroll/.test(s.overflow) : wide && s.display !== 'inline' && /button|a|label|th|td|h\d/i.test(e.tagName));
    })),
    // Text beyond the right edge that no scrolling can reach.
    lost: () => {
      const width = document.documentElement.clientWidth, out = [], walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) {
        const e = walk.currentNode.parentElement;
        if (walk.currentNode.data.trim().length < 3 || e.closest('script,style,noscript')) continue;
        const b = e.getBoundingClientRect(), s = getComputedStyle(e);
        if (!b.width || s.visibility === 'hidden' || b.left < 0 || b.left > width - 10 || b.right < width + 10) continue;
        let boxed = false;
        for (let p = e; p && p !== document.body; p = p.parentElement) { const c = getComputedStyle(p); if (/auto|scroll|hidden|clip/.test(c.overflowX) || c.position === 'fixed') boxed = true; }
        if (!boxed) out.push(label(e));
      }
      return out;
    },
    sideways: () => {
      const root = document.documentElement, width = root.clientWidth;
      if (root.scrollWidth <= width + 1 || [root, document.body].some((e) => /hidden|clip/.test(getComputedStyle(e).overflowX))) return null;
      // Data tables, maps and code may scroll sideways, but in their own box and not the whole page.
      const wide = [...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > width + 1 && getComputedStyle(e).position !== 'fixed'; });
      return { by: document.documentElement.scrollWidth - width, who: wide.filter((e) => !wide.some((o) => o !== e && e.contains(o))).slice(0, 3).map((e) => `<${e.tagName.toLowerCase()}> ${label(e)}`) };
    },
  };
};

/** 400% zoom on a 1280 pixel wide screen leaves 320 pixels. Also applies wider text spacing. */
async function zoom(page) {
  const out = [], size = page.viewportSize();
  await page.evaluate(layoutTools);
  const cut = await page.evaluate(() => {
    const before = window.__layout.cut(), sheet = new CSSStyleSheet();
    sheet.replaceSync('*{line-height:1.5!important;letter-spacing:.12em!important;word-spacing:.16em!important}p{margin-bottom:2em!important}');
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    const now = [...window.__layout.cut()].filter((e) => !before.has(e)).map(window.__layout.label);
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== sheet);
    return now;
  });
  if (cut.length) out.push(issue('zoom', 'minor', 'Text is cut off with wider spacing', quote(cut), 'Do not fix the height of boxes that hold text (WCAG 1.4.12).'));
  await page.setViewportSize({ width: 320, height: 640 });
  await page.waitForTimeout(200);
  const wide = await page.evaluate(() => window.__layout.sideways());
  const lost = wide ? [] : await page.evaluate(() => window.__layout.lost());
  if (wide) out.push(issue('zoom', 'major', 'Page scrolls sideways at 400% zoom', `${wide.by} pixels too wide: ${some(wide.who)}`, 'Let the content wrap to one column at 320 pixels (WCAG 1.4.10).'));
  if (lost.length) out.push(issue('zoom', 'major', 'Text is cut off at 400% zoom', quote(lost), 'The page hides what does not fit. Let the text wrap instead (WCAG 1.4.10).'));
  await page.setViewportSize(size);
  await page.waitForTimeout(100);
  return out;
}

/** Translations are often much longer than English. Stretches the texts and looks for ones that no longer fit. */
async function translation(page) {
  await page.evaluate(layoutTools);
  const r = await page.evaluate(() => {
    const L = window.__layout, before = L.cut(), wasWide = L.sideways(), names = new Map([...document.querySelectorAll('body *')].map((e) => [e, L.label(e)]));
    const ACCENTS = { a: 'á', e: 'é', i: 'í', o: 'ö', u: 'ü', c: 'ç', n: 'ñ', s: 'š', y: 'ý', A: 'Å', E: 'É', I: 'Î', O: 'Ö', U: 'Û' };
    const saved = [], walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const n = walk.currentNode, t = n.data.trim();
      if (!/[a-z]{2}/i.test(t) || n.parentElement.closest('script,style,noscript,textarea,code,pre')) continue;
      const more = Math.ceil(t.length * (t.length <= 10 ? 1 : t.length <= 30 ? 0.6 : 0.3));
      saved.push([n, n.data]);
      n.data = n.data.replace(/[aeioucnsyAEIOU]/g, (x) => ACCENTS[x]).trimEnd() + ' ' + 'žlutý kůň '.repeat(Math.ceil(more / 10)).slice(0, more).trimEnd() + ' ';
    }
    const cut = [...L.cut()].filter((e) => !before.has(e)).map((e) => names.get(e)), wide = !wasWide && L.sideways();
    saved.forEach(([n, t]) => { n.data = t; });
    const dir = document.documentElement.dir;
    document.documentElement.dir = dir === 'rtl' ? 'ltr' : 'rtl';
    const mirrored = !wasWide && L.sideways();
    document.documentElement.dir = dir;
    return { cut, wide, mirrored };
  });
  const out = [];
  if (r.cut.length) out.push(issue('languages', 'minor', 'Longer translations do not fit', quote(r.cut), 'Let buttons, menus and headings grow or wrap. German and Finnish texts are often 30 to 100% longer.'));
  if (r.wide) out.push(issue('languages', 'minor', 'Longer translations push the page sideways', some(r.wide.who), 'Let menus and tables wrap when texts get longer.'));
  if (r.mirrored) out.push(issue('languages', 'info', 'Layout breaks for right-to-left languages', some(r.mirrored.who), 'Needed for Arabic, Hebrew and Persian. Use margin-inline-start and similar instead of left and right.'));
  return out;
}

/** Layout problems on a phone or tablet screen. */
async function phoneLayout(page, phone) {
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
      small: [...small].map(([e, px]) => `${window.__layout.label(e)} (${Math.round(px * 10) / 10} px)`),
      covers: share && share.part > 0.4 ? { part: Math.round(share.part * 100), name: window.__layout.label(share.e) } : null,
      zooms: [...document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=button]):not([type=submit]):not([type=hidden]),select,textarea')].filter((e) => visible(e) && parseFloat(getComputedStyle(e).fontSize) < 16).length,
    };
  });
  const out = [], add = (sev, title, detail, fix) => out.push(issue('phones', sev, title, detail, fix));
  if (!r.viewport) add('major', 'Page is not made for phones', 'No viewport tag, so phones show a tiny desktop page', 'Add <meta name="viewport" content="width=device-width, initial-scale=1">.');
  if (r.sideways) add('major', 'Page scrolls sideways', `${r.sideways.by} pixels too wide: ${some(r.sideways.who)}`, 'Use max-width: 100% and let content wrap.');
  else if (r.lost.length) add('major', 'Text is cut off at the edge of the screen', quote(r.lost), 'The page hides what does not fit. Let the text wrap instead.');
  if (r.small.length) add('minor', 'Text is too small', some(r.small), 'Use at least 12 pixels, better 16.');
  if (r.covers) add('minor', 'Fixed bar or pop-up covers much of the screen', `"${r.covers.name}" covers ${r.covers.part}%`, 'Make it smaller, or let it scroll away on small screens.');
  if (phone && r.zooms) add('info', 'iPhones zoom in when a field is tapped', `${r.zooms} field(s) with text smaller than 16 pixels`, 'Use a font size of 16 pixels or more in form fields.');
  return out;
}

module.exports = { keyboard, zoom, translation, phoneLayout };
