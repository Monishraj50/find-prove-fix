// Regression and visual test: compares a run with the last run of the same target in the same folder.
const fs = require('fs');
const path = require('path');
const { PNG } = require('pngjs');
const pixelmatch = require('pixelmatch');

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

function compareWithPrevious(report, outDir) {
  const runs = earlierRuns(report, outDir), last = runs.at(-1);
  if (!last) return { comparison: null, history: [] };
  const prev = last.report;
  // Only pages and methods that ran both times count, otherwise "fixed" would not be true.
  const ran = (r) => new Set(r.methods.filter((m) => m.ran).map((m) => m.id)), [now, then] = [ran(report), ran(prev)];
  const both = new Set(prev.pages.map((p) => p.url).filter((u) => report.pages.some((p) => p.url === u)));
  // Random use meets the same error on another page each time. So it is recognised by its text, and not meeting it does not mean that it was fixed.
  const sign = (i, p) => (i.method === 'monkey' ? `monkey|${i.title}|${report.kind === 'web' ? i.detail.split(', after ')[0] : ''}` : `${i.method}|${i.title}|${p.url}`);
  const list = (r) => new Map(r.pages.filter((p) => both.has(p.url)).flatMap((p) => p.issues.filter((i) => i.severity !== 'info' && now.has(i.method) && then.has(i.method)).map((i) => [sign(i, p), { severity: i.severity, title: i.title, page: p.url }])));
  const [a, b] = [list(report), list(prev)], visual = [];
  for (const p of report.pages) for (const screen of ['desktop', 'mobile', 'phone']) {
    const [x, y] = [p.screenshots[screen], prev.pages.find((q) => q.url === p.url)?.screenshots[screen]];
    if (!x || !y) continue;
    try {
      const [one, two] = [path.join(outDir, x), path.join(last.dir, y)].map((f) => PNG.sync.read(fs.readFileSync(f))), width = Math.max(one.width, two.width), height = Math.max(one.height, two.height), diff = new PNG({ width, height });
      if (screen === 'phone') { // an app: the clock and the battery at the top always change, and another phone always looks different
        if (one.width !== two.width || one.height !== two.height || String(report.devices) !== String(prev.devices)) continue;
        for (const img of [one, two]) img.data.fill(255, 0, 4 * width * Math.round(height * 0.06));
      }
      // Pictures of different sizes are put on the same white sheet first. One extra row is not a new design.
      const sheets = [one, two].map((img) => { const sheet = new PNG({ width, height }); PNG.bitblt(img, sheet, 0, 0, img.width, img.height, 0, 0); return sheet.data; });
      const percent = (pixelmatch(...sheets, diff.data, width, height, { threshold: 0.1 }) / (width * height)) * 100;
      if (percent < 0.1) continue;
      const file = x.replace(/\.png$/, '-diff.png');
      fs.writeFileSync(path.join(outDir, file), PNG.sync.write(diff));
      visual.push({ url: p.url, screen, percent: +percent.toFixed(1), diff: file, now: x });
    } catch { /* an older screenshot was deleted: nothing to compare */ }
  }
  const comparison = { previousRun: prev.startedAt, previousScore: prev.score, added: [...a].filter(([k]) => !b.has(k)).map(([, v]) => v), fixed: [...b].filter(([k]) => !a.has(k) && !k.startsWith('monkey|')).map(([, v]) => v), visual };
  return { comparison, history: runs.slice(-19).map(({ report: { startedAt, score, grade } }) => ({ startedAt, score, grade })) };
}
module.exports = { compareWithPrevious };
