// What somebody does on a new computer: gets the files, types "npm start" and tests the sample shop, also in the other browsers.
// It takes some minutes, because everything is fetched. GitHub does it on every system (.github/workflows/own-tests.yml). By hand: node test/first-start.js
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..'), windows = process.platform === 'win32', port = 3700, began = Date.now();
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), say = (text) => console.log(`${String(Math.round((Date.now() - began) / 1000)).padStart(4)} s  ${text}`);
/** Asks the dashboard, as its page does. */
async function ask(where, body) {
  const r = await fetch(`http://localhost:${port}${where}`, body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), text = await r.text();
  if (!r.ok) throw new Error(`${where} answers ${r.status}: ${text.slice(0, 300)}`);
  return text;
}

(async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-first-'));
  for (const f of execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(Boolean)) { const to = path.join(folder, f); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(path.join(ROOT, f), to); }
  const program = spawn('npm start', { cwd: folder, shell: true, detached: !windows, stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, PORT: port, PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH || path.join(folder, 'browsers') } });
  let words = '', ended = false;
  program.on('exit', () => { ended = true; });
  program.stdout.on('data', (d) => { words += d; for (const l of String(d).split('\n')) if (/^(First start|QA Tester|Not every)/.test(l)) say(l.trim()); });
  try {
    while (!/QA Tester is ready/.test(words)) { if (ended) throw new Error(`"npm start" ended. Its last words:\n${words.slice(-3000)}`); await wait(500); }
    if (!/<title>/.test(await ask('/'))) throw new Error('The start page is empty');
    const shop = JSON.parse(await ask('/api/sample', {})), chosen = ['functional', 'links', 'accessibility', 'phones', 'browsers'], { id } = JSON.parse(await ask('/api/tests', { target: shop.target, login: shop.login, only: chosen, again: false }));
    const last = JSON.parse((await ask(`/api/tests/${id}/events`)).trim().split('\n\n').at(-1).replace(/^[\s\S]*?data: /, '')); // the answer ends with the test
    if (last.phase !== 'done') throw new Error(`The test of the sample shop: ${last.message}`);
    const r = JSON.parse(await ask(`/api/reports/${id}`)), gaps = r.methods.filter((m) => chosen.includes(m.id) && !m.ran);
    say(`Tested the sample shop: grade ${r.grade}, ${r.score} points, ${r.problems.length} problems`);
    if (gaps.length) throw new Error(`Not everything could run: ${gaps.map((m) => `${m.name} (${m.note})`).join(', ')}`);
    if (!r.problems.length || !/<h1>/.test(await ask(`/reports/${id}/index.html`))) throw new Error('The report is empty');
    say('The first start works');
  } finally {
    try { if (windows) execFileSync('taskkill', ['/pid', String(program.pid), '/T', '/F'], { stdio: 'ignore' }); else process.kill(-program.pid, 'SIGTERM'); } catch { /* it has already ended */ }
    await wait(2000);
    fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 1000 });
  }
})().catch((e) => { say(e.message); process.exitCode = 1; });
