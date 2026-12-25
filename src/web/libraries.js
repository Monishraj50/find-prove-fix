// Finds JavaScript libraries with known security holes. Data: Retire.js project (Apache 2.0), see data/README.md.
const { issue, some } = require('../util');
const { excerpt } = require('../proof');
const DATA = require('../../data/js-vulnerabilities.json');

const LIBRARIES = Object.entries(DATA.libraries).map(([name, l]) => ({
  name, holes: l.holes, address: l.address.map((r) => new RegExp(r, 'g')), content: l.content.map((r) => new RegExp(r, 'g')),
}));

const parts = (v) => v.split(/[.\-+]/).map((p) => (/^\d+$/.test(p) ? Number(p) : p));
/** a >= b. A text part such as "beta" comes before the finished version. */
function atLeast(a, b) {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const [p, q] = [x[i] ?? 0, y[i] ?? 0];
    if (typeof p !== typeof q) return typeof p === 'number';
    if (p !== q) return p > q;
  }
  return true;
}

/** Map(library -> version) found in one script. places: gets the piece of code that names the version. */
function detect(url, text, places = new Map()) {
  const found = new Map();
  for (const lib of LIBRARIES) for (const [list, data] of [[lib.content, text], [lib.address, url]]) {
    if (found.has(lib.name)) break;
    for (const re of list) {
      re.lastIndex = 0;
      const hit = re.exec(data), version = hit?.[1]?.replace(/[.-]min$/, '');
      if (version && !/^[0-9a-f]{7,}$/.test(version)) { found.set(lib.name, version); if (data === text) places.set(lib.name, hit.index + Math.max(0, hit[0].indexOf(hit[1]))); break; }
    }
  }
  return found;
}

const SEVERITY = { critical: 'critical', high: 'major', medium: 'minor', low: 'minor' };
const ORDER = ['low', 'medium', 'high', 'critical'];
function libraryIssues(method, url, text) {
  const out = [], places = new Map();
  for (const [name, version] of detect(url, text, places)) {
    const holes = DATA.libraries[name].holes.filter((h) => (!h.below || !atLeast(version, h.below)) && (!h.from || atLeast(version, h.from)) && !h.except?.includes(version));
    if (!holes.length) continue;
    const worst = ORDER[Math.max(...holes.map((h) => ORDER.indexOf(h.severity)))];
    const safe = holes.map((h) => h.below).filter(Boolean).sort((a, b) => (atLeast(a, b) ? -1 : 1))[0];
    out.push(issue(method, SEVERITY[worst] || 'minor', `Library with known security holes: ${name}`, `Version ${version}, ${some(holes.map((h) => h.id).filter(Boolean), 4)} (${url})`, safe ? `Update ${name} to ${safe} or newer.` : `Replace ${name}. There is no fixed version.`, {
      code: places.has(name) ? excerpt(url, text, text.slice(0, places.get(name)).split('\n').length, { column: places.get(name) - text.lastIndexOf('\n', places.get(name)), around: 1 }) : undefined,
      log: [['Known security holes', holes.map((h) => `${h.id || 'no number'} (${h.severity})${h.below ? `, solved in ${h.below}` : ''}`).join('\n')], ['File', url]],
    }));
  }
  return out;
}
module.exports = { detect, libraryIssues, atLeast };
