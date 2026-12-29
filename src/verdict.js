// Does a result stop a release? The command line ends with this answer, and the pipeline on GitHub says it in words.
const LEVELS = ['critical', 'major', 'minor'];

/**
 * level: from this level on, a problem stops it. 'never': nothing does. onlyNew: only problems that the last test did not have.
 * code: 0 go on. 2 problems stop it (stops). 1 a test could not run (gaps), because nothing may pass only because a test was missing.
 * first: there was no test to compare with. Then nothing can be new, and it is enough that the product could be tested at all.
 */
function verdict(r, { level = 'critical', onlyNew = false } = {}) {
  if (level === 'never') return { code: 0, stops: [], gaps: [], first: !r.comparison };
  const grave = LEVELS.slice(0, LEVELS.indexOf(level) + 1), c = r.comparison, first = !c, dead = r.opened === false || r.score === null;
  const stops = (!onlyNew ? r.problems : c ? c.added : dead ? r.problems : []).filter((p) => grave.includes(p.severity));
  const gaps = r.methods.filter((m) => m.blocked && (!onlyNew || (c ? c.blocked?.includes(m.id) : dead)));
  return { code: stops.length ? 2 : gaps.length || r.score === null ? 1 : 0, stops, gaps, first };
}
module.exports = { LEVELS, verdict };
