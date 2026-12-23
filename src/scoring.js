// Shared scoring, so websites and apps produce the same report shape.
const WEIGHT = { critical: 10, major: 4, minor: 1, info: 0 };
const SEVERITIES = Object.keys(WEIGHT);

function summarize(pages, multiplier = 2) {
  const all = pages.flatMap((p) => p.issues);
  const categories = {};
  for (const i of all) {
    categories[i.category] ??= { critical: 0, major: 0, minor: 0, info: 0 };
    categories[i.category][i.severity]++;
  }
  // A problem repeated on one page counts once: 300 copies of one minor issue are not worse than a crash.
  const distinct = pages.flatMap((p) => [...new Map(p.issues.map((i) => [`${i.severity}|${i.category}|${i.title}`, i])).values()]);
  const penalty = distinct.reduce((s, i) => s + WEIGHT[i.severity], 0) / Math.max(pages.length, 1);
  const score = Math.max(0, Math.round(100 - penalty * multiplier));
  return {
    score,
    grade: score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : score >= 40 ? 'D' : 'F',
    totals: Object.fromEntries(SEVERITIES.map((s) => [s, all.filter((i) => i.severity === s).length])),
    categories,
  };
}
module.exports = { summarize };
