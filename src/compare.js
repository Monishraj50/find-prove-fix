// Regression and visual test: compares a run with the last run of the same target in the same folder.
const fs = require('fs');
const path = require('path');
const { PNG } = require('pngjs');
const pixelmatch = require('pixelmatch');
const { counts } = require('./scoring');

/** All earlier reports of the same target, oldest first. */
function earlierRuns(report, outDir) {
  const parent = path.dirname(outDir), found = [];
  for (const d of fs.readdirSync(parent)) {
    const dir = path.join(parent, d), file = path.join(dir, 'report.json');
    if (dir === outDir || !fs.existsSync(file)) continue;
    let r;
    try { r = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { continue; }
    // An app is recognised by its identifier, because every version has another file name.
    const same = report.app?.Identifier ? r.app?.Identifier === report.app.Identifier : (r.folder || r.target) === (report.folder || report.target);
    if (same && r.kind === report.kind && r.methods?.[0]?.id && r.startedAt < report.startedAt) found.push({ report: r, dir });
  }
  return found.sort((a, b) => a.report.startedAt.localeCompare(b.report.startedAt));
}

/** Which page of the last run is this one? Many apps have one window for everything, and then the number of a screen only says when it was found. So screens are recognised by their parts (key), or by their title. */
function pair(report, prev) {
  const pairs = new Map(), left = new Set(prev.pages), take = (p, q) => { if (q) { pairs.set(p, q); left.delete(q); } }, name = (p) => `${p.url.replace(/ \(\d+\)$/, '')}|${p.title}`;
  for (const p of report.pages) take(p, [...left].find((q) => (p.key ? q.key === p.key : q.url === p.url)));
  const open = report.pages.filter((p) => p.key && !pairs.has(p));
  for (const p of open) { const like = [...left].filter((q) => name(q) === name(p)); if (like.length === 1 && open.filter((x) => name(x) === name(p)).length === 1) take(p, like[0]); }
  return pairs;
}

/** The tests that gave a result. */
const ran = (r) => new Set(r.methods.filter((m) => m.ran && m.id !== 'regression').map((m) => m.id));

function compareWithPrevious(report, outDir) {
  const runs = earlierRuns(report, outDir), now = ran(report), shared = (x) => [...ran(x.report)].filter((id) => now.has(id)).length;
  if (!runs.length) return { comparison: null, history: [] };
  // The newest of those runs that share most tests with this one. So a small test in between does not hide what changed since the last full one.
  const most = Math.max(...runs.map(shared)), last = runs.findLast((x) => shared(x) === most), prev = last.report, then = ran(prev);
  const alike = (x) => shared(x) >= 0.8 * Math.max(ran(x.report).size, now.size); // points of other tests say nothing about this run
  let seen = 0;
  // Only pages and methods that ran both times count, otherwise "fixed" would not be true.
  const pairs = pair(report, prev), both = new Map([...pairs].flatMap(([p, q]) => [[p, p.url], [q, p.url]]));
  // Random use meets the same error on another page each time. So it is recognised by its text, and not meeting it does not mean that it was fixed.
  const sign = (i, p) => (i.method === 'monkey' ? `monkey|${i.title}|${report.kind === 'web' ? i.detail.split(', after ')[0] : ''}` : `${i.method}|${i.title}|${both.get(p)}`);
  const list = (r, which = () => true) => new Map(r.pages.filter((p) => both.has(p)).flatMap((p) => p.issues.filter((i) => i.severity !== 'info' && now.has(i.method) && then.has(i.method) && which(i)).map((i) => [sign(i, p), { method: i.method, severity: i.severity, title: i.title, page: both.get(p) }])));
  // A problem that was seen once, or that somebody marked as fine, is neither new nor fixed.
  const [a, b, everyA, everyB] = [list(report, counts), list(prev, counts), list(report), list(prev)], visual = [];
  // Pictures are compared with the last run that did so too. Otherwise a run without this test would turn a new look into the normal one.
  const base = runs.findLast((x) => 'comparison' in x.report) || last, looks = base === last ? pairs : pair(report, base.report);
  for (const p of report.pages) for (const screen of ['desktop', 'mobile', 'phone']) {
    const q = looks.get(p), x = p.screenshots[screen], y = q?.screenshots[screen];
    if (!x || !y) continue;
    // A new look that nobody has approved is compared with the last approved one again, and not with itself.
    const open = base.report.comparison?.visual?.find((v) => v.url === q.url && v.screen === screen && v.before && !v.fine), before = path.join(base.dir, open ? open.before : y);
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
      visual.push({ url: p.url, screen, percent: +percent.toFixed(1), diff: file, now: x, before: kept, size: [width, height], since: open?.since || base.report.startedAt });
    } catch { /* an older screenshot was deleted: nothing to compare */ }
  }
  const history = runs.filter(alike).slice(-19).map(({ report: { startedAt, score, grade } }) => ({ startedAt, score, grade }));
  if (!most && !seen) return { comparison: null, history }; // other tests and no pictures
  const comparison = { previousRun: (most ? prev : base.report).startedAt, previousScore: alike(last) ? prev.score : null, added: [...a].filter(([k]) => !everyB.has(k)).map(([, v]) => v), fixed: [...b].filter(([k]) => !everyA.has(k) && !k.startsWith('monkey|')).map(([, v]) => v), visual };
  return { comparison, history };
}
module.exports = { compareWithPrevious };
