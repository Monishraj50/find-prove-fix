// The second look. A test can meet a problem by chance: a server that was busy for a moment, a picture that came late.
// So everything that was found is looked at again. What does not come back is marked with "once" and does not count.
const { placeOf, words } = require('./fine');

const PLACES = 3; // a problem that is on many pages is looked at again on this many of them
const keyOf = (i) => `${i.method}|${i.title}`;

/**
 * What must be looked at again. sure: tests that need no second look, because they measure many times themselves.
 * all: tests that are repeated in every place, because they are quick.
 * Returns { pages: Map(test -> Set of page addresses), site: Set of tests, devices: Set of screens and browsers, issues: Set of findings }.
 */
function toCheck(pages, { sure = [], all = [] } = {}) {
  const todo = { pages: new Map(), site: new Set(), devices: new Set(), issues: new Set() }, places = new Map();
  for (const p of pages) for (const i of p.issues) {
    if (i.severity === 'info' || i.once || i.twice || sure.includes(i.method)) continue;
    const test = i.needs || i.method; // a slow reaction, for example, belongs to "Speed" but is found while clicking
    if (i.site) { todo.site.add(test); todo.issues.add(i); continue; }
    const seen = places.get(keyOf(i)) || places.set(keyOf(i), new Set()).get(keyOf(i));
    if (!seen.has(p.url) && seen.size >= PLACES && !all.includes(i.method)) continue;
    seen.add(p.url);
    (todo.pages.get(test) || todo.pages.set(test, new Set()).get(test)).add(p.url);
    todo.issues.add(i);
    if (i.device) todo.devices.add(i.device);
  }
  return todo;
}

/**
 * Compares both looks and marks the findings of the first one: twice (it came back) or once (it did not).
 * later: the pages of the second look. exact: tests in which only the same words count, such as links.
 * facts: findings that somebody wrote down when they happened, such as a crash. They are marked "rare" when they do not come back, and still count.
 * What could not be looked at again stays as it is.
 */
function judge(pages, later, todo, { exact = [], facts = new Set() } = {}) {
  const first = new Map(), second = new Map(), known = new Map(later.map((p) => [p.url, p])), result = { checked: 0, once: 0 };
  const put = (map, page, i) => { if (i.severity !== 'info') (map.get(keyOf(i)) || map.set(keyOf(i), []).get(keyOf(i))).push({ page, i, used: false }); };
  for (const p of pages) for (const i of p.issues) put(first, p, i);
  for (const p of later) for (const i of p.issues) put(second, p, i);
  /** The test did not get through the second time, so nobody can say. */
  const unclear = ({ page, i }) => {
    const p = known.get(page.url), broke = (q) => q?.issues.some((x) => x.severity === 'info' && x.method === (i.needs || i.method) && /could not finish|stopped early/.test(x.title));
    return i.site || exact.includes(i.method) ? broke(later[0]) : !p || !!p.closed || broke(p);
  };
  for (const [key, list] of first) {
    const again = second.get(key) || [], looked = list.filter((x) => todo.issues.has(x.i) && !unclear(x));
    if (!looked.length) continue;
    const here = (a, b) => a.page.url === b.page.url && (a.i.device || '') === (b.i.device || ''), use = (x) => { if (x) x.used = true; return !!x; };
    const named = !!placeOf(looked[0].i), same = (a, b) => words(a.i.detail) === words(b.i.detail); // does the text name the thing that is broken, or only give numbers?
    // The same place and words first. Then the same words anywhere: a button of the menu is tried on one page only. Then the same place with other words.
    const back = new Set(looked.filter((x) => use(again.find((y) => !y.used && here(x, y) && same(x, y)))));
    for (const x of looked) if (!back.has(x) && (named || x.i.site) && use(again.find((y) => same(x, y)))) back.add(x);
    if (!exact.includes(looked[0].i.method)) for (const x of looked) if (!back.has(x) && use(again.find((y) => !y.used && (here(x, y) || (x.i.site && y.i.site))))) back.add(x);
    result.checked++;
    for (const x of looked) x.i[back.has(x) ? 'twice' : facts.has(x.i) ? 'rare' : 'once'] = true;
    if (!back.size && !looked.some((x) => x.i.rare)) { result.once++; for (const x of list) { delete x.i.twice; x.i.once = true; } } // the other places are the same story
  }
  // What only the second look met came up in one of two looks too.
  for (const [key, list] of second) if (!first.has(key)) {
    let fresh = false;
    for (const { page, i } of list) { const p = i.site ? pages[0] : pages.find((x) => x.url === page.url); if (p) { p.issues.push({ ...i, once: true }); fresh = true; } }
    if (fresh) result.once++;
  }
  return result;
}

module.exports = { toCheck, judge };
