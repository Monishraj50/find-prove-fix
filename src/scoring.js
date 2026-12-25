// Turns findings into problems, method scores and one grade.
const SEVERITIES = ['critical', 'major', 'minor', 'info'];
const COST = { critical: 60, major: 25, minor: 6, info: 0 };

/** The same finding on many pages is one problem that affects many pages. */
function groupProblems(pages, which = () => true) {
  const map = new Map();
  for (const p of pages) for (const i of p.issues.filter(which)) {
    const key = `${i.method}|${i.severity}|${i.title}`;
    if (!map.has(key)) map.set(key, { method: i.method, severity: i.severity, title: i.title, fix: i.fix || '', where: [] });
    map.get(key).where.push({ page: p.url, detail: i.detail, device: i.device, ...(i.fine && { fine: i.fine }), ...(i.proof !== undefined && { proof: i.proof }) });
    if (i.site) map.get(key).whole = true; // concerns the whole site or app, not only the page it is listed under
    for (const mark of ['twice', 'rare']) if (i[mark]) map.get(key)[mark] = true; // it came back in the second look, or it did not but was recorded (again.js)
  }
  return [...map.values()]
    .map((g) => ({ ...g, pages: new Set(g.where.map((w) => w.page)).size }))
    .sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || b.pages - a.pages);
}

/** What counts: not what came up only once (again.js), and not what somebody marked as fine (fine.js). */
const counts = (i) => !i.fine && !i.once;

/**
 * Every method that ran gets 0-100, so running more methods does not lower the grade by itself.
 * The average is then reduced for every critical problem (by 15%) and every major problem (by 2.5%), so that each fixed
 * problem raises the score. With a critical problem, C is the best possible grade. When no test gave a result, there is no
 * grade at all: nothing is known then, which is not the same as bad.
 */
function rate(problems, ran, pages) {
  if (!ran.length) return { points: new Map(), score: null, grade: null };
  const points = new Map(ran.map((m) => [m.id, Math.max(0, Math.round(100 - problems.filter((p) => p.method === m.id)
    .reduce((s, p) => s + COST[p.severity] * (p.whole ? 1 : 0.5 + 0.5 * (p.pages / Math.max(pages, 1))), 0)))]));
  const number = (s) => problems.filter((p) => p.severity === s).length, average = [...points.values()].reduce((a, b) => a + b, 0) / ran.length;
  const score = Math.round(Math.min(average * 0.85 ** number('critical') * 0.975 ** number('major'), number('critical') ? 74 : 100));
  return { points, score, grade: score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : score >= 40 ? 'D' : 'F' };
}

/** Gives every method its score. next: the result if all problems of the worst level were fixed. */
function summarize(pages, methods) {
  const problems = groupProblems(pages, counts), unsure = groupProblems(pages, (i) => i.once && !i.fine), fine = groupProblems(pages, (i) => i.fine);
  const ran = methods.filter((m) => m.ran && m.id !== 'regression'), { points, score, grade } = rate(problems, ran, pages.length);
  for (const m of ran) m.score = points.get(m.id);
  const totals = Object.fromEntries(SEVERITIES.map((s) => [s, problems.filter((p) => p.severity === s).length])), worst = SEVERITIES.slice(0, 3).find((s) => totals[s]);
  const then = worst && rate(problems.filter((p) => p.severity !== worst), ran, pages.length);
  return { score, grade, next: then && then.grade ? { level: worst, score: then.score, grade: then.grade } : undefined, totals, problems, unsure, fine };
}
module.exports = { SEVERITIES, summarize, groupProblems, counts };
