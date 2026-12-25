// Pictures for the proof: the page as a visitor sees it, with the place that is meant.
// Most are taken at the very end, so they slow no measurement down. Only what cannot be seen later, such as the moment
// after a click, is taken at once (caught). The marks are not painted into the picture: the report draws them on top.
const fs = require('fs');
const path = require('path');
const { createHash } = require('crypto');
const DEVICES = require('../devices');
const { clearOverlays, steady } = require('./browser');
const { SCENES } = require('./people');
const { SHOWN, keyOf, cut } = require('../proof');
const { pool } = require('../util');

const MARKS = 8; // places that are marked in one picture
const MINUTES = 2; // the pictures of a run take no longer than this. Problems without one still have their words, code and steps
const SHARP = 1.5; // a little finer than the screen, because the report shows a part of the picture larger
const FOCUS = 'focus'; // the scene in which somebody came to a control with the Tab key

/** The pictures of one run, in the folder proof next to the report. */
function album(outDir) {
  let last = 0;
  const count = new Map(), same = new Map(), folder = path.join(outDir, 'proof');
  fs.mkdirSync(folder, { recursive: true });
  return {
    next: (type = 'jpg') => `proof/${++last}.${type}`,
    at: (file) => path.join(outDir, file),
    /** Two pictures that look exactly the same need only one file. Returns the name of the file that stays. */
    once(file) {
      const sum = createHash('sha1').update(fs.readFileSync(path.join(outDir, file))).digest('hex');
      if (!same.has(sum)) same.set(sum, file); else fs.rmSync(path.join(outDir, file));
      return same.get(sum);
    },
    /** true for the first places of a problem. Others need no picture of their own. */
    room: (i) => { const n = (count.get(keyOf(i)) || 0) + 1; count.set(keyOf(i), n); return n <= SHOWN; },
    /** Takes away what nothing in the report needs. */
    tidy(pages) {
      const used = new Set(pages.flatMap((p) => p.issues.map((i) => i.proof?.picture)));
      for (const f of fs.readdirSync(folder)) if (!used.has(`proof/${f}`)) fs.rmSync(path.join(folder, f));
      if (!fs.readdirSync(folder).length) fs.rmdirSync(folder);
    },
  };
}

/** Runs in the page: looks for a text, a link or a file that is shown. */
const seek = (what) => {
  const seen = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
  if (what.text) {
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) { const e = walk.currentNode.parentElement; if (walk.currentNode.data.includes(what.text) && !e.closest('script,style,noscript,template') && seen(e)) return e; }
    return null;
  }
  const bare = (u) => u.split(/[?#]/)[0], links = [...document.links], files = [...document.querySelectorAll('img,video,audio,source,track,iframe,input')];
  const all = what.link ? [(a) => a.href === what.link || a.getAttribute('href') === what.link, (a) => a.href.split('#')[0] === what.link, (a) => bare(a.href) === bare(what.link)].map((same) => links.filter(same)).find((l) => l.length) || []
    : files.filter((e) => e.currentSrc === what.file || e.src === what.file).map((e) => (/^(SOURCE|TRACK)$/.test(e.tagName) ? e.closest('video,audio,picture') : e)).filter(Boolean);
  return all.find(seen) || all[0] || null;
};
/** A place is a CSS selector, a list of them that leads through frames, or { text }, { link }, { file }. */
async function find(page, place) {
  if (typeof place === 'string') return page.$(place);
  if (!Array.isArray(place)) return (await page.evaluateHandle(seek, place)).asElement();
  let scope = page;
  for (const frame of place.slice(0, -1)) scope = scope.frameLocator([].concat(frame).join(' '));
  return scope.locator([].concat(place.at(-1)).join(' ')).first().elementHandle({ timeout: 500 });
}
/** Runs in the page: where an element is now, whether something lies on top of it, and its code. words: only this part of its text. */
const measure = (e, words) => {
  let r = e.getBoundingClientRect();
  if (words) {
    const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) if (walk.currentNode.data.includes(words)) { const part = document.createRange(), from = walk.currentNode.data.indexOf(words); part.setStart(walk.currentNode, from); part.setEnd(walk.currentNode, from + words.length); if (part.getBoundingClientRect().width) r = part.getBoundingClientRect(); break; }
  }
  const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2), copy = e.cloneNode(false);
  for (const a of [...copy.attributes]) if ((a.name === 'value' && /^(hidden|password)$/.test(e.type)) || a.name === 'nonce') copy.setAttribute(a.name, '••••'); else if (a.value.length > 160) copy.setAttribute(a.name, `${a.value.slice(0, 160)}…`);
  const text = (e.tagName === 'SELECT' ? '…' : e.innerText || '').trim().replace(/\s+/g, ' '), code = copy.outerHTML;
  return { box: [r.x, r.y, r.width, r.height], y: r.y + scrollY, free: !top || top === e || e.contains(top) || top.contains(e) || !!top.closest('label')?.contains(e), code: text ? code.replace(/<\/[\w:-]+>$/, (end) => (text.length > 80 ? `${text.slice(0, 80)}…` : text) + end) : code, way: window.__place?.(e) || '' };
};
/** Runs in the page: a paragraph is as wide as its column. Without a colour or line of its own, what people see is only its content: [from the left, from the top, width, height]. */
const snug = (e) => {
  const s = getComputedStyle(e), r = e.getBoundingClientRect(), all = document.createRange();
  if (!/^(block|flex|grid|list-item|flow-root|table-cell)$/.test(s.display) || !/, 0\)$/.test(s.backgroundColor) || [s.backgroundImage, s.boxShadow].some((x) => x !== 'none') || ['Top', 'Right', 'Bottom', 'Left'].some((x) => parseFloat(s[`border${x}Width`]))) return null;
  all.selectNodeContents(e);
  const c = all.getBoundingClientRect();
  return c.width > 0 && c.height > 0 && c.width < r.width * 0.9 && c.x >= r.x && c.right <= r.right ? [c.x - r.x, c.y - r.y, c.width, c.height] : null;
};
/** The box of an element in the window, also when it is in a frame. full: its width is what is wrong. */
async function boxOf(e, words, full) {
  if (words) return (await e.evaluate(measure, words)).box;
  const b = await e.boundingBox(), c = b && !full && await e.evaluate(snug).catch(() => null);
  return b && (c ? [b.x + c[0], b.y + c[1], c[2], c[3]] : [b.x, b.y, b.width, b.height]);
}

/** Runs in the page: waits for the images in the window, at most 1.5 seconds. */
const loaded = () => Promise.race([new Promise((r) => { setTimeout(r, 1500); }), Promise.all([...document.images].filter((i) => { const b = i.getBoundingClientRect(); return !i.complete && b.bottom > 0 && b.top < innerHeight; }).map((i) => new Promise((r) => { i.addEventListener('load', r); i.addEventListener('error', r); })))]);

const round = (n) => Math.round(n * 10) / 10;
/** The part of a box that is inside the picture, or null. A mark around nearly everything would say nothing. */
function inside([x, y, w, h], [W, H]) {
  const left = Math.max(0, x), top = Math.max(0, y), right = Math.min(W, x + w), bottom = Math.min(H, y + h);
  if (right - left < 1 || bottom - top < 1 || (right - left) * (bottom - top) > W * H * 0.85) return null;
  return [left, top, right - left, bottom - top].map(round);
}
const sizeOf = (page) => page.evaluate(() => [innerWidth, innerHeight]);
/** Takes a picture and returns what the report needs to show it. wide: the page is wider than the screen, so it is shown as wide as it is, with the edge of the screen. */
async function take(page, book, wide) {
  const file = book.next(), size = await sizeOf(page), shoot = (more) => steady(page, { path: book.at(file), type: 'jpeg', quality: 78, animations: 'disabled', timeout: 10000, ...more });
  const shown = (whole, more) => ({ picture: book.once(file), url: page.url(), size: whole, ...more });
  if (!wide) { await shoot(); return shown(size); }
  const screen = page.viewportSize(), [full, top, room, mirrored] = await page.evaluate(() => { const r = document.documentElement; return [r.scrollWidth, scrollY, r.clientWidth, getComputedStyle(document.body).direction === 'rtl']; }), whole = [Math.min(full, Math.round(screen.width * 2.5)), screen.height];
  if (mirrored) { // read from right to left, a page grows to the left. There page.screenshot sees nothing
    const left = room - whole[0], cdp = await page.context().newCDPSession(page);
    await page.evaluate(([x, y]) => scrollTo({ left: x, top: y, behavior: 'instant' }), [left, top]);
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 78, captureBeyondViewport: true, clip: { x: left, y: top, width: whole[0], height: whole[1], scale: 1 } });
    await cdp.detach();
    fs.writeFileSync(book.at(file), Buffer.from(data, 'base64'));
    return shown(whole, { edge: left });
  }
  await shoot({ fullPage: true, clip: { x: 0, y: top, width: whole[0], height: whole[1] } });
  return shown(whole, { edge: screen.width });
}
/** A picture and the places in it. A page that is still loading may move meanwhile: then both are taken again. measured() returns the boxes as they are now, shot is a picture that may still be right. */
async function taken(page, book, measured, wide, shot) {
  for (let i = 0, boxes = await measured(); ; i++) {
    shot ||= await take(page, book, wide);
    const now = await measured();
    if (i === 2 || `${now}` === `${boxes}`) return { shot, marks: now.filter(Boolean).map((b) => inside(b, shot.size)).filter(Boolean) };
    boxes = now; shot = null;
  }
}

/** A picture of this moment. places: elements, or places as above. Nothing when the page is gone. */
async function snap(page, book, places = [], wide = false) {
  if (!book) return {};
  try {
    const there = [];
    for (const p of places) { const e = p?.boundingBox ? p : await find(page, p).catch(() => null); if (e) there.push([e, p.words]); }
    const { shot, marks } = await taken(page, book, () => Promise.all(there.map(([e, words]) => boxOf(e, words, wide).catch(() => null))), wide);
    return { ...shot, marks };
  } catch { return {}; }
}
/** Adds a picture of this moment to a finding, when it is one of the first places of its problem. */
async function caught(page, book, i, places, wide) {
  if (book?.room(i)) i.proof = { ...i.proof, ...(await snap(page, book, places, wide)) };
  return i;
}

/** Opens one page and takes the pictures for a list of findings that look the same way: the same screen and scene. */
async function onePage(ctx, { url, scene, list }, book) {
  const page = await ctx.newPage(), focus = scene === FOCUS;
  /** The place of one finding on the page as it is now. */
  const spot = async (i) => {
    const places = [];
    for (const place of i.proof.at.slice(0, MARKS)) { const e = await find(page, place).catch(() => null), m = e && await e.evaluate(measure, place.words).catch(() => null); if (m) places.push({ e, words: place.words, m }); }
    if (!places.length) return null;
    const shown = ({ m }) => +(m.box[2] > 0 && m.box[3] > 0);
    places.sort((a, b) => shown(b) - shown(a)); // the picture is taken at the first one, so it must be one that can be seen
    const all = (key, max) => [...new Set(places.map(({ m }) => cut(m[key], max)))].filter(Boolean).slice(0, 5).join('\n'), whole = /^(body|html)$/.test(places[0].m.way); // the whole page is meant, so nothing is marked
    if (!whole) i.proof.log = [['Element', all('code', 400)], ...(i.proof.log || []).filter(([name]) => name !== 'Element'), ['Place in the page', all('way', 200)]];
    return { i, places, whole, y: places[0].m.y };
  };
  const locate = async () => {
    const jobs = [];
    let left = list;
    for (const pause of [0, 800, 1700]) { // many pages build a part of themselves only after loading
      if (!left.length) break;
      if (pause) await page.waitForTimeout(pause);
      const missing = [];
      for (const i of left) { const job = await spot(i); if (job) jobs.push(job); else missing.push(i); }
      left = missing;
    }
    return jobs.sort((a, b) => a.y - b.y);
  };
  try {
    await page.goto(url, { waitUntil: 'load', timeout: 20000 }).catch((e) => { if (e.name !== 'TimeoutError') throw e; }); // a page that never finishes is shown as far as it came
    await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {});
    let jobs = scene === 'long' ? await locate() : null; // the code is written down before its text becomes longer
    await SCENES[scene]?.(page);
    jobs ||= await locate();
    const size = await sizeOf(page), fits = ([x, y, w, h]) => x >= 0 && y >= 4 && x + w <= size[0] && y + h <= size[1] - 4;
    let shot = null, cleared = false; // shot: the last picture, as long as nothing has moved since
    for (const { i, places, whole } of jobs) {
      const { e, words } = places[0], look = async () => ({ ...(await e.evaluate(measure, words)), box: (await boxOf(e, words)) || [0, 0, 0, 0] });
      const aim = async () => { await e.evaluate((x) => x.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })); await page.waitForTimeout(150); await page.evaluate(loaded).catch(() => {}); shot = null; return look(); };
      for (const [place, value] of i.proof.type || []) { shot = null; await page.locator(place).first().fill(value, { timeout: 1500 }).catch(() => {}); }
      if (focus) { await page.keyboard.press('Tab'); await e.focus().catch(() => {}); shot = null; await page.waitForTimeout(100); }
      let m = await look();
      if (!m.box[2] || !m.box[3]) continue; // it is there, but nobody can see it
      if (!focus && !i.proof.wide && !fits(m.box)) m = await aim();
      if (i.proof.wide && (m.box[1] < 0 || m.box[1] + m.box[3] > size[1])) m = await aim();
      if (!m.free && !focus && !cleared) { cleared = true; if ((await clearOverlays(page)).length) await aim(); }
      const { wide } = i.proof, got = await taken(page, book, () => Promise.all(whole ? [] : places.map((p) => boxOf(p.e, p.words, wide).catch(() => null))), wide, wide ? null : shot);
      Object.assign(i.proof, got.shot, { marks: got.marks });
      if (!wide) shot = got.shot;
    }
  } catch { /* a page that does not open now gives no picture. Its words, code and steps are still there */ } finally { await page.close().catch(() => {}); }
}

/** Takes the pictures for all findings that know their place. options: the login of the run. */
async function takePictures(browser, pages, book, { options, say = () => {}, patience = MINUTES * 60000 }) {
  const jobs = new Map(), screens = new Map(Object.values(DEVICES).map((d) => [d.name, d.options])), end = Date.now() + patience;
  for (const notes of [false, true]) for (const p of pages) for (const i of p.issues) { // what is only good to know comes last, in case the time is over
    if ((i.severity === 'info') !== notes || i.once || !i.proof?.at?.length || i.proof.picture || !book.room(i)) continue;
    // flat: what lies to the left of a page gets the wrong size in a sharp picture, so there one point of the page is one point of the picture.
    const url = i.proof.page || p.url, device = i.device || '', key = [device, i.proof.scene || '', url].join('|'), flat = i.proof.scene === 'mirror' || !!p.dom?.mirrored;
    if (!jobs.has(key)) jobs.set(key, { device, flat, scene: i.proof.scene, url, list: [] });
    jobs.get(key).list.push(i);
  }
  let done = 0;
  const kind = (j) => `${j.device} ${j.flat}`;
  await pool([...new Map([...jobs.values()].map((j) => [kind(j), j])).values()], 2, async (first) => {
    const screen = screens.get(first.device) || DEVICES.desktop.options, ctx = await browser.newContext({ ...options, deviceScaleFactor: SHARP, ...screen, ...(first.flat && { deviceScaleFactor: 1 }), serviceWorkers: 'block' });
    await pool([...jobs.values()].filter((j) => kind(j) === kind(first)), 3, async (job) => { if (Date.now() > end) return; say(`Taking pictures of the problems: ${job.url}`, done++, jobs.size); await onePage(ctx, job, book); });
    await ctx.close();
  });
}

module.exports = { album, snap, caught, takePictures, inside };
