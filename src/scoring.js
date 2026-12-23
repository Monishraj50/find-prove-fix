// Turns findings into problems, method scores and one grade.
const SEVERITIES = ['critical', 'major', 'minor', 'info'];
const COST = { critical: 60, major: 25, minor: 6, info: 0 };

/** The same finding on many pages is one problem that affects many pages. */
function groupProblems(pages) {
  const map = new Map();
  for (const p of pages) for (const i of p.issues) {
    const key = `${i.method}|${i.severity}|${i.title}`;
    if (!map.has(key)) map.set(key, { method: i.method, severity: i.severity, title: i.title, fix: i.fix || '', where: [] });
    map.get(key).where.push({ page: p.url, detail: i.detail, device: i.device });
    if (i.site) map.get(key).whole = true; // concerns the whole site or app, not only the page it is listed under
  }
  return [...map.values()]
    .map((g) => ({ ...g, pages: new Set(g.where.map((w) => w.page)).size }))
    .sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || b.pages - a.pages);
}

/**
 * Every method that ran gets 0-100, so running more methods does not lower the grade by itself.
 * The average is then reduced for every critical problem (by 15%) and every major problem (by 2.5%), so that each fixed
 * problem raises the score. With a critical problem, C is the best possible grade.
 */
function summarize(pages, methods) {
  const problems = groupProblems(pages);
  const ran = methods.filter((m) => m.ran && m.id !== 'regression');
  for (const m of ran) {
    const lost = problems.filter((p) => p.method === m.id)
      .reduce((s, p) => s + COST[p.severity] * (p.whole ? 1 : 0.5 + 0.5 * (p.pages / Math.max(pages.length, 1))), 0);
    m.score = Math.max(0, Math.round(100 - lost));
  }
  const totals = Object.fromEntries(SEVERITIES.map((s) => [s, problems.filter((p) => p.severity === s).length]));
  const average = ran.length ? ran.reduce((s, m) => s + m.score, 0) / ran.length : 0;
  const score = Math.round(Math.min(average * 0.85 ** totals.critical * 0.975 ** totals.major, totals.critical ? 74 : 100));
  return { score, grade: score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : score >= 40 ? 'D' : 'F', totals, problems };
}
module.exports = { SEVERITIES, summarize, groupProblems };
