// The source-code mode, with small projects that are written here.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { find, show, has, none, tmp, proofOf, markedIn, unproven } = require('./helpers');
const { runCodeTest } = require('../src/code');
const { libraries, lockedLibraries, inRange, counts } = require('../src/code/checks');
const { openProject } = require('../src/code/files');

function project(files, git) {
  const dir = tmp();
  for (const [name, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); fs.writeFileSync(path.join(dir, name), typeof text === 'string' ? text : JSON.stringify(text, null, 1)); }
  if (git) { const run = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'ignore' }); run('init'); if (typeof git === 'function') git(dir, run); }
  return dir;
}
const run = async (dir, opts) => (await runCodeTest(dir, { skip: ['dependencies'], outDir: tmp(), ...opts })).report;
const note = (r, id) => r.methods.find((m) => m.id === id).note;

test('every planted mistake is found', async () => {
  const r = await run(project({
    'package.json': { dependencies: { left: '1' } }, 'a.json': '{ "a": 1, }x', 'empty.json': '', 'deep/list.yaml': 'a: 1\n b: 2\n', 'twice.yml': 'a: 1\na: 2\n', 'one.js': 'let a = 1;\nlet b = ;\n', 'two.py': 'x = 1\ndef f(:\n  pass\n', 'run.sh': 'if true; then\necho 1\n', 'page.php': '<?php\n$a = ;\n', 'tool.rb': 'def x\n  1 +\nend end\n', 'main.go': 'package main\nfunc main( {\n}\n',
    'merge.css': 'a{}\n<<<<<<< HEAD\nb{}\n=======\nc{}\n>>>>>>> other\n', 'stop.js': 'function f() {\n  debugger;\n}\n', 'src/key.js': "const k = 'AKIAQADEMO0000000009'; // TODO remove\n", '.env': 'PASSWORD=x', 'src/x.test.js': "describe.only('x', () => {});\nit.skip('y', () => {});\n",
  }));
  has(r, /cannot be read .*a\.json: .*deep\/list\.yaml: line/, /cannot be read .*empty\.json: The file is empty/, /Unfinished merge .*merge\.css/, /AWS access key AKIAQA…009 in src\/key\.js/, /Private files in the project \.env/, /Stop marks .* stop\.js line 2/, /Most tests are switched off by accident "\.only" in src\/x\.test\.js line 1/, /Tests are switched off 1 found/, /No instructions/, /Versions of libraries are not fixed/, /Tests do not run by themselves/, /Notes for later 1 times/);
  assert.deepEqual(unproven(r), []);
  assert.deepEqual(markedIn(proofOf(r, /Unfinished merge/)), [['merge.css', 2, '<<<<<<< HEAD']]);
  assert.deepEqual(markedIn(proofOf(r, /Most tests are switched off/)), [['src/x.test.js', 1, "describe.only('x', () => {});"]]);
  assert.deepEqual(markedIn(proofOf(r, /Notes for later/)), [['src/key.js', 1, "const k = 'AKIAQA…009'; // TODO remove"]]);
  assert.deepEqual(proofOf(r, /AWS access key/).steps, ['Open src/key.js and go to line 1']);
  assert.ok(!JSON.stringify(r).includes('PASSWORD=x'), 'a private file is named, never shown');
});
test('each language: the broken line is named', async () => {
  const { brokenFiles } = require('../src/code/checks');
  for (const [name, text, line] of [['one.js', 'let a = 1;\nlet b = ;\n', 2], ['mod.mjs', "import x from 'y';\nexport default ;\n", 2], ['two.py', 'x = 1\ndef f(:\n  pass\n', 2], ['run.sh', 'echo 1\nif true; then\necho 1\n', 4], ['page.php', '<?php\n$a = ;\n', 2], ['tool.rb', 'def x\n  1\nend\nend\n', 4], ['main.go', 'package main\n\nfunc main( {\n}\n', 3], ['b.json', '{\n "a": 1\n "b": 2 }', 3], ['c.yaml', 'a: 1\nb: 2\na: 3\n', 3]]) {
    const p = await openProject(project({ [name]: text })), r = await brokenFiles(p);
    if (p.unread.length) continue; // that language is not installed on this computer
    assert.match(r[0]?.detail || 'nothing found', new RegExp(`^${name.replace('.', '\\.')}: line ${line}: \\w`), name);
  }
});
test('an extra comma in JSON is only wrong when the program loads the file', async () => {
  const files = { 'plants.json': '[\n  { "a": 1 },\n  { "a": 2 },\n]\n', 'long.json': `{\n${'  "name": "A longer text, so that the message has another form",\n'.repeat(30)}  "end" 1\n}\n` };
  has(await run(project({ ...files, 'shop.js': "const plants = require('./plants.json');\n" }), { only: ['syntax'] }), /long\.json: line 32: .*plants\.json: line 4: /);
  none(await run(project({ 'plants.json': files['plants.json'], 'shop.js': 'let a;\n' }), { only: ['syntax'] }), /./);
});
test('a tidy project gives no false alarm', async () => {
  const code = Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`src/f${n}.js`, `import x from './f1.js';\nexport const n = ${n}; // "TODO" is a word in this text\nif (n > 9) await x;\n`]));
  const r = await run(project({
    ...code, 'README.md': '# Hi\n<<<<<<< is a sign\n', 'package.json': { type: 'module', scripts: { test: 'echo "Error: no test specified" && exit 1' } }, 'tsconfig.json': '{ // comment\n "a": "http://x", /* b */ "b": [1, 2,], }', 'chart/templates/x.yaml': 'a: {{ .Values.a }}\n{{ if }}', 'cloud.yaml': 'A: !Ref B\nC: !Sub "${D}"\n---\nE: 1\n',
    'test/a.test.js': "import t from 'node:test';\nt('a', () => {});\n", 'fixtures/broken.json': '{', '.github/workflows/ci.yml': 'on: push\n', 'old.cjs': 'module.exports = 1;', 'lib.js': 'export default 1;', '.env.example': 'KEY=', 'doc.js': "const sample = 'AKIAIOSFODNN7EXAMPLE';\nexport { sample };\n", 'conf.py': 'print("hi")\n', '.gitignore': 'node_modules\n.env\n', '.env': 'A=1', 'node_modules/x/bad.js': 'let a = ;',
  }, true));
  assert.equal(show(find(r, /./)), '');
  assert.deepEqual([r.kind, r.grade, r.app.Git], ['code', 'A', 'yes']);
});
test('a hostile Git setting cannot start a program', async () => {
  const mark = `${tmp()}/ran`, dir = project({ 'a.js': '1' }, (d, git) => { git('add', '.'); git('config', 'core.fsmonitor', `touch ${mark}; false`); });
  await run(dir);
  assert.equal(fs.existsSync(mark), false);
});
test('the project\'s own tests run only with permission, and their numbers are read', async () => {
  const dir = project({ 'package.json': { scripts: { test: 'node --test', lint: 'echo line 3 is ugly && exit 1' } }, 'a.test.js': "const t = require('node:test');\nt('good', () => {});\nt('two plus two', () => { throw new Error('is not five'); });\n" });
  assert.match(note(await run(dir), 'owntests'), /Needs your permission/);
  const r = await run(dir, { authorized: true });
  has(r, /project's own tests fail 1 failed, 1 passed\. .*two plus two/, /breaks its own code rules/);
  assert.deepEqual(r.runs.map((x) => [x.name, x.ok, x.passed, x.failed]), [['Tests', false, 1, 1], ['Code rules', false, undefined, undefined]]);
  const own = proofOf(r, /project's own tests fail/);
  assert.deepEqual([own.steps, own.see], [['Open a terminal in the folder of the project', 'Run: npm test'], '1 failed, 1 passed']);
  assert.ok(markedIn(own)[0][2].includes('two plus two') && own.code[0].lines.some(([, t]) => /is not five/.test(t)), 'the test that failed, and why');
  const ok = await run(project({ 'package.json': { scripts: { test: 'node --test --experimental-test-coverage' } }, 'a.test.js': "require('node:test')('good', () => {});\n" }), { authorized: true, only: ['owntests'] });
  assert.match(note(ok, 'owntests'), /^Tests: passed \(1\), 100% of the code is covered$/);
  assert.match(note(await run(project({ 'package.json': { scripts: { test: 'x' }, dependencies: { a: '1' } } }), { authorized: true }), 'owntests'), /Run "npm install" in the project first/);
  assert.match(note(await run(project({ 'a.txt': 'x' }), { authorized: true }), 'owntests'), /No tests that this program knows/);
});
test('numbers of other test programs', () => {
  const read = (t) => { const c = counts(t); return [c.passed, c.failed, c.cover]; };
  assert.deepEqual(read('Tests:       2 failed, 1 skipped, 14 passed, 17 total'), [14, 2, undefined]);
  assert.deepEqual(read('=== 3 failed, 10 passed in 0.52s ===\nTOTAL   120   20   83%'), [10, 3, 83]);
  assert.deepEqual(read('  12 passing (40ms)\n  1 failing\nAll files |   87.5 |  70'), [12, 1, 87.5]);
  assert.deepEqual(read('test result: FAILED. 4 passed; 1 failed; 0 ignored'), [4, 1, undefined]);
});
test('libraries from npm, Yarn and pnpm are looked up with their exact versions', async () => {
  const lock = { lockfileVersion: 3, packages: { '': {}, 'node_modules/lodash': { version: '4.17.4' }, 'node_modules/@a/b': { version: '1.0.0', dev: true }, 'node_modules/x/node_modules/lodash': { version: '4.17.21' } } };
  const read = async (files) => { const l = lockedLibraries(await openProject(project(files))); return Object.fromEntries([...l.list].map(([k, v]) => [k, [...v]])); };
  assert.deepEqual(await read({ 'package-lock.json': lock }), { lodash: ['4.17.4', '4.17.21'], '@a/b': ['1.0.0'] });
  assert.deepEqual(await read({ 'yarn.lock': '# yarn lockfile v1\n\n"@a/b@^1.0.0", "@a/b@~1":\n  version "1.0.2"\n  resolved "x"\n\nlodash@^4:\n  version "4.17.4"\n' }), { '@a/b': ['1.0.2'], lodash: ['4.17.4'] });
  assert.deepEqual(await read({ 'yarn.lock': '__metadata:\n  version: 8\n\n"lodash@npm:^4":\n  version: 4.17.4\n  resolution: "lodash@npm:4.17.4"\n' }), { lodash: ['4.17.4'] });
  assert.deepEqual(await read({ 'pnpm-lock.yaml': "lockfileVersion: '9.0'\npackages:\n  '@a/b@1.0.2':\n    resolution: {}\n  lodash@4.17.4(x@1.0.0):\n    resolution: {}\n" }), { '@a/b': ['1.0.2'], lodash: ['4.17.4'] });
  let sent;
  const get = async (url, o) => { sent = JSON.parse(o.body); return { ok: true, json: async () => ({ lodash: [{ severity: 'critical', title: 'Bad', vulnerable_versions: '<4.17.12' }, { severity: 'low', title: 'Other', vulnerable_versions: '>=5.0.0' }], '@a/b': [{ severity: 'critical', title: 'Dev only', vulnerable_versions: '>=1.0.0 <1.2.0 || >=2.0.0 <2.0.5' }] }) }; };
  const p = await openProject(project({ 'package-lock.json': lock })), out = await libraries(p, get);
  assert.deepEqual(sent, { lodash: ['4.17.4', '4.17.21'], '@a/b': ['1.0.0'] });
  assert.deepEqual(out.map((i) => [i.severity, i.title, i.detail]), [['critical', 'Library with known security holes: lodash', 'Version 4.17.4, 4.17.21. Bad'], ['minor', 'Library with known security holes: @a/b', 'Version 1.0.0. Dev only. Only used while developing']]);
  assert.match(out[0].fix, /4\.17\.12 or newer/);
  for (const [v, r, yes] of [['1.2.3', '>=1.0.0 <1.2.3', false], ['1.2.2', '>= 1.0.0 < 1.2.3', true], ['2.0.0', '<=2.0.0', true], ['1.0.0', '=1.0.0', true], ['1.0.1', '1.0.0', false], ['9.9.9', '*', true], ['2.0.0-beta.1', '<2.0.0', true]]) assert.equal(inRange(v, r), yes, `${v} in ${r}`);
});
test('a library with holes: the proof says how it came into the project', async () => {
  const get = async () => ({ ok: true, json: async () => ({ deep: [{ severity: 'high', title: 'Bad', url: 'https://github.com/advisories/x', vulnerable_versions: '<2.0.0' }] }) }), pkg = { dependencies: { top: '^1.0.0' }, devDependencies: { tool: '1' } };
  const locks = [{ packages: { '': pkg, 'node_modules/top': { version: '1.4.0', dependencies: { middle: '*' } }, 'node_modules/tool': { version: '1.0.0' }, 'node_modules/middle': { version: '3.0.0', dependencies: { deep: '^1' } }, 'node_modules/deep': { version: '1.0.0' } } }, { dependencies: { top: { version: '1.4.0', requires: { middle: '*' } }, middle: { version: '3.0.0', requires: { deep: '^1' }, dependencies: { deep: { version: '1.0.0' } } } } }];
  for (const lock of locks) {
    const [i] = await libraries(await openProject(project({ 'package.json': pkg, 'package-lock.json': lock })), get);
    assert.equal(i.proof.log.find(([n]) => n === 'Comes in through')[1], 'top 1.4.0 > middle 3.0.0 > deep 1.0.0');
    assert.match(i.proof.code.lines.find(([, , wrong]) => wrong)[1], /"top": "\^1\.0\.0"/);
    assert.deepEqual(i.proof.did[1], 'Run: npm ls deep');
  }
});
test('wrong folders are refused with a clear message', async () => {
  await assert.rejects(run('/no/such/folder'), /Folder not found/); await assert.rejects(run(__filename), /not a folder/); await assert.rejects(run(tmp()), /contains no files/);
});
test('tests of the project that fail by chance do not count, and the others are run twice', async () => {
  const flaky = "const fs = require('fs'); require('node:test')('sometimes', () => { if (!fs.existsSync('seen')) { fs.writeFileSync('seen', ''); throw new Error('first time'); } });\n", make = (code) => project({ 'package.json': { scripts: { test: 'node --test' } }, 'a.test.js': code }), opts = { authorized: true, only: ['owntests'] };
  const once = await run(make(flaky), opts), always = await run(make("require('node:test')('never', () => { throw new Error('no'); });\n"), opts), single = await run(make(flaky), { ...opts, again: false });
  assert.deepEqual([once.problems.length, once.unsure[0].title, once.runs[0].again], [0, "The project's own tests fail", 'passed']); assert.match(note(once, 'owntests'), /failed \(1\), but passed in a second run/);
  assert.deepEqual([always.problems[0].twice, always.unsure.length, always.runs[0].again], [true, 0, 'failed']);
  assert.deepEqual([single.problems.length, single.runs[0].again], [1, undefined]);
});
test('a second run in the same folder is not compared with itself, however the folder is written', async () => {
  const dir = project({ 'a.js': 'let x = 1;\n' }), out = tmp();
  for (const way of [`${out}/same`, `${out}/same/`, `${out}//same`, `${out}/other/../same`]) assert.equal((await run(dir, { outDir: way })).comparison, null, way);
  assert.notEqual((await run(dir, { outDir: `${out}/next` })).comparison, null);
});
