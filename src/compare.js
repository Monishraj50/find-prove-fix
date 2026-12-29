// Regression and visual test: compares a run with the last run of the same target in the same folder.
const fs = require('fs');
const path = require('path');
const { PNG } = require('pngjs');
const pixelmatch = require('pixelmatch');
const { SEVERITIES, counts } = require('./scoring');
const { words } = require('./fine');
const { able, speaks } = require('./asked');

/** All earlier reports of the same target, oldest first. */
function earlierRuns(report, outDir) {
  const parent = path.dirname(outDir), found = [];
  for (const d of fs.readdirSync(parent)) {
    const dir = path.join(parent, d), file = path.join(dir, 'report.json');
    if (dir === outDir || !fs.existsSync(file)) continue;
    let r;
    try { r = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { continue; }
    // A name belongs to the product, wherever it stands at the moment. An app is recognised by its identifier, because every version has another file name.
    const same = report.product || r.product ? r.product === report.product : report.app?.Identifier ? r.app?.Identifier === report.app.Identifier : (r.folder || r.target) === (report.folder || report.target);
    if (same && r.kind === report.kind && r.methods?.[0]?.id && r.startedAt < report.startedAt) found.push({ report: r, dir });
  }
  return found.sort((a, b) => a.report.startedAt.localeCompare(b.report.startedAt));
}

/** The address of a page without the place where the product stands at the moment. So a copy for one change, which has another address, has the same pages. */
function within(r) {
  let base;
  try { base = r.product && r.kind === 'web' && new URL('.', r.finalUrl || r.target).href; } catch { /* it was typed without https:// */ }
  return base ? (text) => text.split(base).join('/').split(new URL(base).origin).join('') : (text) => text;
}
/** Which page of the last run is this one? Many apps have one window for everything, and then the number of a screen only says when it was found. So screens are recognised by their parts (key), or by their title. */
function pair(report, prev) {
  const pairs = new Map(), left = new Set(prev.pages), take = (p, q) => { if (q) { pairs.set(p, q); left.delete(q); } }, name = (p) => `${p.url.replace(/ \(\d+\)$/, '')}|${p.title}`, [here, there] = [report, prev].map(within);
  for (const p of report.pages) take(p, [...left].find((q) => (p.key ? q.key === p.key : there(q.url) === here(p.url))));
  const [first] = report.pages; // the start page is the start page, also when it moved from http to https
  if (report.kind === 'web' && first && !pairs.has(first) && left.has(prev.pages[0])) take(first, prev.pages[0]);
  const open = report.pages.filter((p) => p.key && !pairs.has(p));
  for (const p of open) { const like = [...left].filter((q) => name(q) === name(p)); if (like.length === 1 && open.filter((x) => name(x) === name(p)).length === 1) take(p, like[0]); }
  return pairs;
}

/** The tests that gave a result. */
const ran = (r) => new Set(r.methods.filter((m) => m.ran && m.id !== 'regression').map((m) => m.id));

// The text of these findings names the thing that is broken: a link, a file, a call, a field, a key. So a second one on the same page is new, too.
const NAMED = new Set(['links', 'functional', 'api', 'clicking', 'forms', 'scan', 'access', 'secrets']);
/** The thing in a form that stays the same from run to run: without numbers, without the values in an address, and without the letters that a build puts into the names of its files. what: the check named the thing itself. */
function thing(i, short) {
  if (!NAMED.has(i.method) || (i.method === 'functional' && i.severity === 'critical')) return ''; // what is critical there is the page itself
  const text = short(String(i.what ?? i.detail ?? '')).replace(/([?&][\w.[\]-]+)=[^&\s"')]*/g, '$1').replace(/([-.])(?=[\w-]*[A-Z\d])[\w-]{8,}(?=\.\w{2,5}\b)/g, '$1#').replace(/\b(?=\w*\d[a-z])\w{7,}\b|\d{8,}/gi, '#');
  return words(text).replace(/"[^"]*"/g, (name) => name.replace(/\d+/g, '#')); // the numbers last, because they are a part of the names above
}

function compareWithPrevious(report, outDir) {
  const runs = earlierRuns(report, outDir), now = ran(report), shared = (x) => [...ran(x.report)].filter((id) => now.has(id)).length;
  if (!runs.length) return { comparison: null, history: [] };
  // The newest of those runs that share most tests with this one. So a small test in between does not hide what changed since the last full one.
  const most = Math.max(...runs.map(shared)), last = runs.findLast((x) => shared(x) === most), prev = last.report, then = ran(prev);
  const alike = (x) => shared(x) >= 0.8 * Math.max(ran(x.report).size, now.size); // points of other tests say nothing about this run
  let seen = 0;
  // A page that only gives an error hides its other problems. What was known about it before counts on, from the newest run of this kind that could look at it.
  const older = runs.filter((x) => x !== last && shared(x) === most).reverse(), at = within(prev), known = (list) => list.map((i) => ({ ...i, older: true })); // older: it did not count for the points of the last test
  for (const q of prev.pages.filter((p) => p.unseen)) for (const x of older) {
    const there = within(x.report), page = x.report.pages.find((p) => !p.unseen && there(p.url) === at(q.url));
    if (!page) continue;
    Object.assign(q, { issues: [...q.issues, ...known(page.issues)], screenshots: page.screenshots, unseen: false, broke: true, from: x });
    const [start] = prev.pages, told = new Set(start.issues.map((i) => i.title));
    start.issues.push(...known(x.report.pages[0].issues.filter((i) => speaks(i, page.url) && !told.has(i.title))));
    break;
  }
  // Only pages and methods that ran both times count, otherwise "fixed" would not be true.
  const pairs = pair(report, prev), both = new Map([...pairs].flatMap(([p, q]) => [[p, p.url], [q, p.url]]));
  // Random use meets the same error on another page each time. So it is recognised by its text, and not meeting it does not mean that it was fixed.
  const sign = (i, p) => (i.method === 'monkey' ? `monkey|${i.title}|${report.kind === 'web' ? i.detail.split(', after ')[0] : ''}` : `${i.method}|${i.title}|${both.get(p)}`);
  const list = (r, which = () => true, short = within(r)) => {
    const all = new Map();
    for (const p of r.pages.filter((x) => both.has(x))) for (const i of p.issues.filter((x) => x.severity !== 'info' && now.has(x.method) && then.has(x.method) && which(x))) {
      const kind = sign(i, p), key = `${kind}|${thing(i, short)}`;
      (all.get(key) || all.set(key, { kind, page: both.get(p), found: [] }).get(key)).found.push(i);
    }
    return all;
  };
  // A problem that was seen once, or that somebody marked as fine, is neither new nor fixed.
  const [b, everyA] = [list(prev, counts), list(report)], visual = [];
  // Pictures are compared with the last run that did so too. Otherwise a run without this test would turn a new look into the normal one.
  const base = runs.findLast((x) => 'comparison' in x.report) || last, looks = base === last ? pairs : pair(report, base.report);
  for (const p of report.pages) for (const screen of ['desktop', 'mobile', 'phone']) {
    const q = looks.get(p), x = p.screenshots[screen], y = q?.screenshots[screen];
    if (!x || !y) continue;
    // A new look that nobody has approved is compared with the last approved one again, and not with itself.
    const from = q.from || base, open = from.report.comparison?.visual?.find((v) => v.url === q.url && v.screen === screen && v.before && !v.fine), before = path.join(from.dir, open ? open.before : y);
    try {
      const [one, two] = [path.join(outDir, x), before].map((f) => PNG.sync.read(fs.readFileSync(f))), width = Math.max(one.width, two.width), height = Math.max(one.height, two.height), diff = new PNG({ width, height });
      seen++;
      if (screen === 'phone') { // an app: the clock and the battery at the top always change, and another phone always looks different
        if (one.width !== two.width || one.height !== two.height || String(report.devices) !== String(base.report.devices)) continue;
        for (const img of [one, two]) img.data.fill(255, 0, 4 * width * Math.round(height * 0.06));
      }
      // Pictures of different sizes are put on the same white sheet first. One extra row is not a new design.
      const sheets = [one, two].map((img) => { const sheet = new PNG({ width, height }); PNG.bitblt(img, sheet, 0, 0, img.width, img.height, 0, 0); return sheet.data; });
      const percent = (pixelmatch(...sheets, diff.data, width, height, { threshold: 0.1 }) / (width * height)) * 100;
      if (percent < (screen === 'phone' ? 0.5 : 0.1)) continue; // in an app, the field with the cursor gets a coloured line
      const [file, kept] = ['diff', 'before'].map((what) => x.replace(/\.png$/, `-${what}.png`));
      fs.writeFileSync(path.join(outDir, file), PNG.sync.write(diff));
      fs.copyFileSync(before, path.join(outDir, kept)); // the older run may be deleted one day
      visual.push({ url: p.url, screen, percent: +percent.toFixed(1), diff: file, now: x, before: kept, size: [width, height], since: open?.since || from.report.startedAt });
    } catch { /* an older screenshot was deleted: nothing to compare */ }
  }
  const history = runs.filter(alike).slice(-19).map(({ report: { startedAt, score, grade } }) => ({ startedAt, score, grade }));
  if (!most && !seen) return { comparison: null, history }; // other tests and no pictures
  // What did not come back is fixed, if this test could have met it again. Otherwise nobody knows, for example because the page is broken now.
  const could = able(report, prev, both), gone = [...b].filter(([k]) => !everyA.has(k) && !k.startsWith('monkey|')), sure = gone.filter(([, v]) => v.found.every((i) => could(i, v.page))), unsure = gone.filter((x) => !sure.includes(x)), fixed = new Map();
  // One of two broken links is repaired: then the other one is still on this page, so the detail says which one is gone.
  const kinds = new Set([...everyA.values(), ...unsure.map(([, v]) => v)].map((v) => v.kind));
  for (const [k, { kind, page, found }] of sure) { const { method, severity, title, detail } = found.at(-1), v = { method, severity, title, page }; if (kinds.has(kind)) fixed.set(k, { ...v, detail }); else fixed.set(kind, v); }
  // More points would not mean that it got better when some problems of the last test could not be met again.
  const down = (q) => !!(q.unseen || q.broke), turned = (now) => [...pairs].some(([p, q]) => !!p.unseen === now && down(q) !== now), lost = unsure.some(([, v]) => v.found.some((i) => !i.older)), odd = ((turned(true) || lost) && report.score >= prev.score) || (turned(false) && report.score <= prev.score);
  const blocked = report.methods.filter((m) => m.blocked && then.has(m.id)).map((m) => m.id), first = [...now].filter((id) => !then.has(id));
  const comparison = { previousRun: (most ? prev : base.report).startedAt, previousScore: alike(last) && !odd ? prev.score : null, added: whatIsNew(report, prev, pairs, sign, new Set([...now].filter((id) => then.has(id)))), fixed: [...fixed.values()], visual, ...(first.length && { first }), ...(blocked.length && { blocked }) }; // first: tests that ran for the first time, so nobody knows whether their problems are new. blocked: tests that could run last time, but not now
  return { comparison, history };
}

/** Problems that the last run did not have. was: it is an old one that got worse. */
function whatIsNew(report, prev, pairs, sign, both) {
  const [here, there] = [report, prev].map(within), before = new Map(), known = new Map(), found = new Map(), rank = (level) => SEVERITIES.indexOf(level), name = (i) => `${i.method}|${i.title}`;
  const know = (what, q) => (known.get(what) || known.set(what, new Set()).get(what)).add(q); // on which pages the last run saw it
  for (const q of prev.pages) for (const i of q.issues.filter((x) => both.has(x.method) && x.severity !== 'info')) {
    const kind = sign(i, q), it = thing(i, there), place = `${kind}|${it}`;
    know(i.method === 'monkey' ? kind : name(i), q);
    if (it) know(`${name(i)}|${it}`, q);
    for (const k of [kind, place]) if (!before.has(k) || rank(i.severity) < rank(before.get(k))) before.set(k, i.severity);
  }
  // What is wrong on a page that was not there before, or that never worked, is new as well. But a broken link in the menu is on every page, and what nearly every page has belongs to the site, so a new page is not blamed for it. Only a page that cannot be opened is always meant itself.
  // When the last run did not reach all pages, or found the screens of an app by trying, the page itself may be old. Then only something counts that was nowhere.
  const all = report.kind === 'web' && !prev.untested, most = Math.max(2, 0.8 * prev.pages.filter((q) => !q.unseen).length);
  const old = (i, it) => known.has(name(i)) && (!all || (it ? known.has(`${name(i)}|${it}`) : i.method !== 'functional' && known.get(name(i)).size >= most));
  for (const p of report.pages) for (const i of p.issues.filter((x) => both.has(x.method) && x.severity !== 'info' && counts(x))) {
    const kind = sign(i, p), it = thing(i, here), place = `${kind}|${it}`, entry = { method: i.method, severity: i.severity, title: i.title, page: p.url, detail: i.detail }, q = pairs.get(p);
    if (i.method === 'monkey') { if (known.has(kind)) continue; } else if (!q || (q.unseen && !p.unseen)) { if (old(i, it)) continue; } else if (before.has(place)) { if (rank(i.severity) >= rank(before.get(place))) continue; entry.was = before.get(place); }
    if (!found.has(place)) found.set(place, entry);
  }
  return [...found.values()];
}
module.exports = { compareWithPrevious };
