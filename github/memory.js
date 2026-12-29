// What earlier tests found, so that the next one can say what is new. GitHub keeps this folder between the runs (action.yml).
// Every test has a folder here, with a file "good" when nothing stopped it. known.json: the problems that stopped the main branch last time.
const fs = require('fs');
const path = require('path');
const { output } = require('./say');

const KEEP = 10; // so many tests, for the line of points in the report
const read = (...file) => { try { return JSON.parse(fs.readFileSync(path.join(...file), 'utf8')); } catch { return null; } };
const folders = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : []).filter((d) => d.isDirectory()).map((d) => d.name);
/** All tests, the newest first. */
const shelf = (memory) => folders(memory).map((d) => { const dir = path.join(memory, d), r = read(dir, 'report.json'); return r && { dir, at: r.startedAt, quick: !!r.quick, good: fs.existsSync(path.join(dir, 'good')) }; }).filter(Boolean).sort((a, b) => b.at.localeCompare(a.at));
/** The part of an address that every copy of the product has. */
const pathOf = (url) => { try { const u = new URL(url); return u.pathname + u.search + u.hash; } catch { return url || ''; } };
/** The name of a problem. It stays the same from run to run. */
const keyOf = (s) => `${s.method}|${s.title}|${s.where ? '' : pathOf(s.page)}`;

/**
 * Before a test. A change is compared with the main branch as it is now, so it is not blamed for what others broke. The main branch is compared
 * with its last good test, so a problem stops it until it is repaired: all others are put aside.
 */
function open(p) {
  fs.mkdirSync(p.memory, { recursive: true });
  if (fs.existsSync(path.join(p.memory, 'known.json'))) fs.copyFileSync(path.join(p.memory, 'known.json'), path.join(p.folder, 'known.json')); // what was already told
  if (p.when !== 'change') for (const x of shelf(p.memory)) if (!x.good) move(x.dir, path.join(p.folder, 'aside'));
}
const move = (dir, to) => { fs.mkdirSync(to, { recursive: true }); fs.renameSync(dir, path.join(to, path.basename(dir))); };

/** After a test of the main branch: keeps it for the next ones. */
function keep(p, result) {
  const aside = path.join(p.folder, 'aside'), dir = path.join(p.memory, p.id), r = read(dir, 'report.json');
  for (const d of folders(aside)) move(path.join(aside, d), p.memory);
  if (result.code === 0 || !p.onlyNew) fs.writeFileSync(path.join(dir, 'good'), '');
  const now = new Set(r.methods.filter((m) => m.ran).map((m) => m.id)), known = (read(p.memory, 'known.json') || []).filter((k) => !now.has(k.split('|')[0])); // a quick test says nothing about the problems that only a full one can find
  fs.writeFileSync(path.join(p.memory, 'known.json'), JSON.stringify([...known, ...new Set(result.stops.map(keyOf))]));
  // A quick test is compared with a quick one, and a full test with a full one. So the last of both stays, however many came after it.
  const all = shelf(p.memory), last = (good, quick) => all.find((x) => x.good === good && (quick === undefined || x.quick === quick)), stay = new Set([...all.slice(0, KEEP), ...[true, false].flatMap((good) => [last(good, true), last(good, false)])]), pictures = new Set([last(true), last(false)]);
  for (const x of all) if (stay.has(x)) trim(x.dir, pictures.has(x)); else fs.rmSync(x.dir, { recursive: true, force: true });
}
/** Leaves only what a comparison needs. So the memory stays small, and holds no more about the product than it must. */
function trim(dir, pictures) {
  const r = read(dir, 'report.json'), seen = new Set(!pictures ? [] : r.pages.flatMap((page) => ['desktop', 'mobile', 'phone'].map((s) => page.screenshots?.[s])).filter(Boolean)), pick = (o, ...names) => Object.fromEntries(names.filter((n) => o[n] !== undefined).map((n) => [n, o[n]]));
  const pages = r.pages.map((page) => ({ ...pick(page, 'url', 'key', 'title', 'unseen'), screenshots: Object.fromEntries(Object.entries(page.screenshots || {}).filter(([, f]) => seen.has(f))), issues: page.issues.filter((i) => i.severity !== 'info').map((i) => pick(i, 'method', 'severity', 'title', 'detail', 'what', 'once', 'fine', 'site', 'device', 'described')) }));
  fs.writeFileSync(path.join(dir, 'report.json'), JSON.stringify({ ...pick(r, 'kind', 'product', 'target', 'finalUrl', 'folder', 'startedAt', 'quick', 'devices', 'score', 'grade', 'opened', 'untested', 'accounts'), ...(r.login && { login: pick(r.login, 'passed') }), ...(r.load && { load: pick(r.load, 'users', 'seconds') }), ...(r.stress && { stress: pick(r.stress, 'peak') }), ...(r.app && { app: pick(r.app, 'Identifier') }), ...('comparison' in r && { comparison: { visual: [] } }), methods: r.methods.map((m) => pick(m, 'id', 'ran', 'blocked')), pages }));
  const clean = (at) => { for (const f of fs.readdirSync(path.join(dir, at), { withFileTypes: true })) { const name = path.posix.join(at, f.name), full = path.join(dir, name); if (f.isDirectory()) { clean(name); if (!fs.readdirSync(full).length) fs.rmdirSync(full); } else if (!seen.has(name) && name !== 'report.json' && name !== 'good') fs.rmSync(full); } };
  clean('');
}

if (require.main === module) {
  const p = read(process.argv[2]), result = read(p.folder, 'result.json');
  output({ report: result?.file || '' });
  if (p.save && result?.reached) { keep(p, result); output({ save: 'yes' }); }
}
module.exports = { open, keep, shelf, keyOf, pathOf, read };
