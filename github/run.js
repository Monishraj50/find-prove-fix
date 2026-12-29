// The main step on GitHub: starts the product and tests it. What came out is in result.json for the next steps, so this one always ends well.
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const { randomUUID } = require('crypto');
const { verdict } = require('../src/verdict');
const { wait, inTime } = require('../src/util');
const { bare } = require('../src/settings');
const { renderOne } = require('../src/report');
const memory = require('./memory');
const { line } = require('./say');

/** The settings of the plan as the command line knows them. */
const settings = (p, out) => [
  p.target, '--name', p.name, '--out', out, '--fail-on', p.level, ...(p.onlyNew ? ['--only-new'] : []), ...(p.quick ? ['--quick'] : []), ...(p.allowed ? ['--authorized'] : []), ...(p.main ? ['--new-look'] : []), // what is in the main branch was approved there
  ...['login', 'journeys', 'personas', 'api', 'fine'].flatMap((k) => (p[k] ? [`--${k}`, p[k]] : [])), ...(p.phone ? ['--phone'] : []), ...p.more,
];

/** Starts the product with the command from the workflow file. What it writes goes into a file, and is only shown when it does not start. */
function start(p) {
  const log = path.join(p.folder, 'product.log'), to = fs.openSync(log, 'w'), windows = process.platform === 'win32';
  const child = spawn(windows ? p.start.split(/\s*\n\s*/).join(' && ') : p.start, { shell: windows || 'bash', detached: !windows, stdio: ['ignore', to, to] }), product = { ended: null, words: () => fs.readFileSync(log, 'utf8').trim().split('\n').slice(-40).join('\n') };
  child.on('exit', (code) => { product.ended = code ?? 1; }); child.on('error', () => { product.ended = 1; });
  product.end = () => { try { if (windows) execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); else process.kill(-child.pid, 'SIGTERM'); } catch { /* it has already ended */ } fs.closeSync(to); };
  return product;
}
/** Waits until the address answers. Returns what is wrong, or nothing. */
async function answers(p, product) {
  const at = bare(p.target), address = /^https?:/i.test(at) ? at : `${/^(localhost|127\.|\[::1\])/.test(at) ? 'http' : 'https'}://${at}`, until = Date.now() + p.wait * 1000;
  for (let last = ''; ;) {
    try { const status = await inTime(10000, async (signal) => { const r = await fetch(address, { redirect: 'manual', signal }); await r.body?.cancel(); return r.status; }); if (status < 500) return null; last = `error ${status}`; } catch (e) { last = e.cause?.code || e.cause?.message || e.message; if (/CERT|SIGNATURE/.test(last)) return null; } // a certificate that nobody knows is an answer too
    if (product?.ended) return `"${p.start}" ended with the code ${product.ended} before ${at} answered`; // 0 is fine: some commands start something that goes on by itself
    if (Date.now() > until) return /^error/.test(last) ? null : `${at} did not answer within ${p.wait} seconds (${last}).${p.start ? '' : ' Is there something that starts it? The setting "start" can do that.'}`; // a server that only gives errors is a result of the test
    await wait(500);
  }
}
/** Runs the tests. In a public repository everybody can read this page, so then only the progress is shown. Returns the code and the last words. */
const check = (p, out) => new Promise((done) => {
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'cli.js'), ...settings(p, out)], { env: { ...process.env, QA_REPORTS: p.memory }, stdio: ['ignore', 'pipe', 'pipe'] }), show = (l) => { if (p.shared ? !/^Report: /.test(l) : /^ *\d+% {2}/.test(l)) console.log(l); }; // the folder of the report is gone after the run
  let rest = '', words = '';
  child.stdout.on('data', (d) => { const lines = (rest + d).split('\n'); rest = lines.pop(); lines.forEach(show); });
  child.stderr.on('data', (d) => { words = (words + d).slice(-3000); });
  child.on('error', (e) => done({ code: 1, words: e.message }));
  child.on('close', (code) => { if (rest) show(rest); done({ code: code ?? 1, words: words.trim() }); });
});

async function test(p) {
  const out = path.join(p.memory, p.id), file = path.join(out, 'report.json'), result = { code: 1, why: '' };
  memory.open(p);
  const product = p.start ? start(p) : null;
  try {
    result.why = p.kind === 'web' ? await answers(p, product) : '';
    if (result.why) { if (product) console.log(`The last lines of "${p.start}":\n${product.words()}`); return result; }
    const { code, words } = await check(p, out);
    if (words) console.log(words);
    if (product?.ended) console.log(`"${p.start}" ended during the test, with the code ${product.ended}. Its last lines:\n${product.words()}`);
    if (!fs.existsSync(file)) { result.why = words.split('\n').findLast((l) => /could not run/.test(l)) || 'The test ended without a report'; return result; }
    fs.copyFileSync(file, path.join(p.folder, 'report.json')); // the memory keeps only a part of it
    const r = memory.read(file), { stops, gaps, first } = verdict(r, p), reached = r.opened !== false && r.score !== null;
    Object.assign(result, { code: p.accept && reached ? 0 : code, report: file, stops, gaps: gaps.map(({ name, note }) => ({ name, note })), first, reached, ended: !!product?.ended });
    if (p.shared) try { result.file = await renderOne(out, path.join(p.folder, nameOf(p))); } catch (e) { console.log(`The report could not be put into one file. ${e.message}`); }
    return result;
  } finally { product?.end(); }
}
/** The name of the report among the files of the run. */
const nameOf = (p) => `QA-Tester-${p.name.replace(/[^\w.-]+/g, '-')}-${p.number ? `change-${p.number}` : p.when === 'night' ? 'night' : (p.sha || '').slice(0, 7)}.html`;

if (require.main === module) (async () => {
  const p = memory.read(process.argv[2]), quiet = randomUUID();
  let result;
  console.log(`::stop-commands::${quiet}`); // from here on, words of the product must not give orders to this machine
  try { result = await test(p); } catch (e) { result = { code: 1, why: e.message }; }
  console.log(`::${quiet}::`);
  fs.writeFileSync(path.join(p.folder, 'result.json'), JSON.stringify(result, null, 1));
  if (result.why) line('error', result.why);
})();
module.exports = { settings, answers, start, test, nameOf };
