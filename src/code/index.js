// Tests a folder with the source code of a website or an app.
const fs = require('fs');
const path = require('path');
const { METHODS, choose, planned } = require('../methods');
const { finish, newRun } = require('../finish');
const { attempt } = require('../util');
const { openProject } = require('./files');
const { brokenFiles, libraries, secretsIn, upkeep, ownTests } = require('./checks');

const count = (n, one) => `${n.toLocaleString('en')} ${n === 1 ? one : `${one}s`}`;
const LANGUAGES = { js: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript', jsx: 'JavaScript', ts: 'TypeScript', tsx: 'TypeScript', vue: 'Vue', svelte: 'Svelte', py: 'Python', rb: 'Ruby', php: 'PHP', java: 'Java', kt: 'Kotlin', swift: 'Swift', m: 'Objective-C', go: 'Go', rs: 'Rust', cs: 'C#', dart: 'Dart', scala: 'Scala', c: 'C', cc: 'C++', cpp: 'C++', html: 'HTML', css: 'CSS', scss: 'CSS', sh: 'Shell' };

// For each method: what to run, what to write next to it, and what to write when it does not apply.
const TESTS = {
  syntax: [brokenFiles, (p) => `${count(p.checked, 'file')} read${p.unread.length ? `. Not installed here: ${p.unread.join(', ')}` : ''}`, () => 'No file types that can be checked'],
  dependencies: [(p) => libraries(p), (p) => `${count(p.libraries, 'library').replace('librarys', 'libraries')} looked up at npm`, () => 'No lock file of npm, Yarn or pnpm. Other languages are not covered'],
  secrets: [secretsIn, (p) => `${count(p.files.length, 'file')} searched`],
  upkeep: [upkeep, (p) => `${count(p.tests, 'test file')} found`],
  owntests: [(p, o) => ownTests(p, o.outDir, o.say, { single: o.single }), (p) => p.runNote, (p) => p.whyNot || 'No tests that this program knows how to start'],
};

/** Checks the folder and the settings before the test starts. */
function prepareCode(dir, opts = {}) {
  if (!fs.existsSync(dir)) throw new Error(`Folder not found: ${dir}`);
  if (!fs.statSync(dir).isDirectory()) throw new Error(`This is not a folder: ${dir}`);
  return { chosen: choose('code', opts) };
}

async function runCodeTest(folder, opts = {}) {
  const dir = path.resolve(folder), { chosen } = prepareCode(dir, opts), { started, runId, outDir } = newRun(opts.outDir), tell = opts.onProgress || (() => {});
  fs.mkdirSync(outDir, { recursive: true });
  tell({ phase: 'file', message: 'Reading the project', percent: 1, plan: planned(chosen) });
  const project = await openProject(dir), issues = [], todo = Object.entries(TESTS).filter(([id]) => chosen.get(id).on);
  for (const [i, [id, [run, note, none]]] of todo.entries()) {
    const percent = Math.round(5 + (90 * i) / todo.length), say = (message) => tell({ phase: 'file', message, percent, tests: [id] });
    say(`Checking: ${METHODS.code.find((m) => m.id === id).name}`);
    const broke = await attempt(id, issues, async () => {
      const r = await run(project, { outDir, say, single: opts.again === false });
      if (r === null) { chosen.set(id, { on: false, note: none(project), ...(project.whyNot && id === 'owntests' && { blocked: true }) }); return []; }
      chosen.get(id).note = note(project);
      return r;
    });
    if (broke) { issues.pop(); chosen.set(id, { on: false, blocked: true, note: `Not finished. ${broke.detail}` }); } // no result, so no points either
  }
  const sizes = {};
  for (const f of project.files) { const l = LANGUAGES[f.name.split('.').pop().toLowerCase()]; if (l) sizes[l] = (sizes[l] || 0) + f.size; }
  const page = { url: 'Project', title: path.basename(dir), status: count(project.files.length, 'file'), issues: issues.map((i) => ({ ...i, site: true })), screenshots: {}, metrics: {} };
  return finish({
    kind: 'code', target: opts.name || path.basename(dir), folder: dir, runId, startedAt: new Date(started).toISOString(), durationMs: Date.now() - started, quick: !!opts.quick, devices: [], pagesTested: 1,
    app: { Folder: path.basename(dir), Files: project.files.length, Languages: Object.entries(sizes).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([l]) => l).join(', ') || 'none known', Git: project.git ? 'yes' : 'no' }, runs: project.runs || [], manual: [], pages: [page],
  }, chosen, outDir, { settings: opts });
}
module.exports = { runCodeTest, prepareCode };
