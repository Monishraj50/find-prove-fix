// The last steps of every test, whatever was tested: compare with the last run, give a grade, save.
// Also what somebody decides later in the dashboard: "This is fine", and "The new look is fine".
const fs = require('fs');
const path = require('path');
const { GROUPS, METHODS } = require('./methods');
const { summarize } = require('./scoring');
const { compareWithPrevious } = require('./compare');
const { applyFine, fineEntry, targetOf } = require('./fine');
const { proofs } = require('./proof');
const { save } = require('./save');
const { keep, secretsOf } = require('./settings');

const reportsFolder = () => path.resolve(process.env.QA_REPORTS || path.join(__dirname, '..', 'reports'));

/** Every run gets its own folder, named after its start time. */
const newRun = (outDir, started = Date.now()) => {
  const runId = new Date(started).toISOString().replace(/[:.]/g, '-');
  return { started, runId, outDir: path.resolve(outDir || path.join(reportsFolder(), runId)) };
};

// ---- the list of what is fine: one file next to the reports, { target: [entries] } ----
const fineFile = () => path.join(reportsFolder(), 'fine.json');
function readFine(file = fineFile()) {
  if (!fs.existsSync(file)) return {};
  try { const all = JSON.parse(fs.readFileSync(file, 'utf8')); if (Object.values(all).every(Array.isArray)) return all; } catch { /* reported below */ }
  throw new Error(`The list of what is fine cannot be read. Correct or delete this file: ${file}`);
}
function writeFine(all) {
  const file = fineFile();
  fs.writeFileSync(`${file}.new`, JSON.stringify(Object.fromEntries(Object.entries(all).filter(([, l]) => l.length)), null, 1));
  fs.renameSync(`${file}.new`, file); // never half a file
}
/** A list that was named in the settings belongs to this target, whatever the address was when it was made. */
const fineFor = (r, file) => { const all = readFine(file); return file ? Object.entries(all).filter(([k]) => k.startsWith(`${r.kind}|`)).flatMap(([, l]) => l) : all[targetOf(r)] || []; };

const grade = (r) => Object.assign(r, summarize(r.pages, r.methods), r.opened === false && { score: 0, grade: 'F', next: undefined });

/** chosen: the Map from choose(). report needs kind, target and pages. settings: product (its name, which joins the tests of all its copies), fine (another list), newLook (the pictures of this run are the new standard). */
function finish(report, chosen, outDir, { opened = true, settings = {} } = {}) {
  const list = METHODS[report.kind];
  Object.assign(report, { groups: GROUPS, opened, settings: keep(settings) }, settings.product && { product: settings.product });
  report.methods = list.map((m) => ({ id: m.id, name: m.name, group: m.group, about: m.about, ran: chosen.get(m.id).on, note: chosen.get(m.id).note, ...(chosen.get(m.id).blocked && { blocked: true }) })); // blocked: something was in the way, so it did not run or is not complete
  let fine = [];
  try { fine = fineFor(report, settings.fine); } catch (e) { if (settings.fine) throw e; report.pages[0]?.issues.push({ method: 'regression', severity: 'info', title: 'What was marked as fine is shown again', detail: e.message, fix: '', site: true }); }
  applyFine(proofs(report, secretsOf(settings)), fine);
  if (chosen.get('regression').on) {
    Object.assign(report, compareWithPrevious(grade(report), outDir));
    if (settings.newLook) for (const v of report.comparison?.visual || []) v.fine = true;
    Object.assign(report.methods.find((m) => m.id === 'regression'), report.comparison ? { note: `Compared with the test of ${new Date(report.comparison.previousRun).toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short' })}` } : { ran: false, note: 'Nothing to compare with yet. The next test is compared with this one' });
  }
  save(grade(report), outDir);
  return { report, outDir };
}

// ---- what somebody decides about a finished report ----
const readReport = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'report.json'), 'utf8'));
function saveAgain(dir, r) {
  save(grade(r), dir);
  fs.rmSync(path.join(dir, 'report.pdf'), { force: true }); // it is made anew when somebody asks for it
  return r;
}
/** what: { method, title, everywhere, why } */
function markFine(dir, what) {
  const r = readReport(dir), entry = fineEntry(r, what);
  if (!entry) throw new Error('This problem is not in the report');
  const all = readFine(), list = all[targetOf(r)] ||= [];
  list.push(entry);
  writeFine(all);
  return saveAgain(dir, applyFine(r, list));
}
function unmarkFine(dir, id) {
  const r = readReport(dir), all = readFine(), key = targetOf(r);
  all[key] = (all[key] || []).filter((e) => e.id !== id);
  writeFine(all);
  return saveAgain(dir, applyFine(r, all[key]));
}
/** The new look of a page becomes the standard for the next run. Without a page: that of all pages. */
function approveLook(dir, { url, screen, undo } = {}) {
  const r = readReport(dir), looks = (r.comparison?.visual || []).filter((v) => !url || (v.url === url && v.screen === screen));
  if (!looks.length) throw new Error('This picture is not in the report');
  for (const v of looks) if (undo) delete v.fine; else v.fine = true;
  return saveAgain(dir, r);
}

module.exports = { finish, newRun, reportsFolder, readFine, markFine, unmarkFine, approveLook };
