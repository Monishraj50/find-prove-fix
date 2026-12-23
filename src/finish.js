// The last steps of every test, whatever was tested: compare with the last run, give a grade, save.
const path = require('path');
const { GROUPS, METHODS } = require('./methods');
const { summarize } = require('./scoring');
const { compareWithPrevious } = require('./compare');
const { save } = require('./save');

/** chosen: the Map from choose(). report needs kind, target and pages. */
function finish(report, chosen, outDir, { opened = true } = {}) {
  const list = METHODS[report.kind];
  Object.assign(report, { groups: GROUPS, opened });
  report.methods = list.map((m) => ({ id: m.id, name: m.name, group: m.group, about: m.about, ran: chosen.get(m.id).on, note: chosen.get(m.id).note }));
  if (chosen.get('regression').on) {
    Object.assign(report, compareWithPrevious(report, outDir));
    Object.assign(report.methods.find((m) => m.id === 'regression'), report.comparison ? { note: `Compared with ${report.comparison.previousRun.slice(0, 16).replace('T', ' ')}` } : { ran: false, note: 'First run. The next one is compared with it' });
  }
  Object.assign(report, summarize(report.pages, report.methods), !opened && { score: 0, grade: 'F' });
  save(report, outDir);
  return { report, outDir };
}

const reportsFolder = () => path.resolve(process.env.QA_REPORTS || path.join(__dirname, '..', 'reports'));

/** Every run gets its own folder, named after its start time. */
const newRun = (outDir, started = Date.now()) => {
  const runId = new Date(started).toISOString().replace(/[:.]/g, '-');
  return { started, runId, outDir: outDir || path.join(reportsFolder(), runId) };
};
module.exports = { finish, newRun, reportsFolder };
