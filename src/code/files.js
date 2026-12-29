// Finds and reads the files of a project. Generated folders and files that Git ignores are left out.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const GENERATED = /^(node_modules|bower_components|vendor|third_party|dist|build|out|target|coverage|Pods|DerivedData|__pycache__|venv|env|site-packages|\.(?!github|circleci|vscode|husky).+)$/;
const MAX = 20000;

const running = new Set(); // whatever was started ends together with this program
process.on('exit', () => running.forEach((kill) => kill()));

/** Runs a program and collects what it prints. Never throws: a missing program gives { missing: true }. */
const start = (program, args, { cwd, input, timeout = 60000, env } = {}) => new Promise((resolve) => {
  const own = process.platform !== 'win32'; // its own group, so that everything it starts can be stopped with it
  const p = spawn(program, args, { cwd, env: { ...process.env, ...env }, detached: own, windowsHide: true, shell: !own && /^(npm|pnpm|yarn|mvn|gradlew)/.test(path.basename(program)) });
  let out = '', late = false;
  const kill = () => { try { if (own) process.kill(-p.pid, 'SIGKILL'); else p.kill(); } catch { /* already gone */ } };
  const add = (d) => { out += d; if (out.length > 4e6) out = out.slice(-2e6); }, timer = setTimeout(() => { late = true; kill(); }, timeout);
  running.add(kill);
  p.stdout.on('data', add); p.stderr.on('data', add);
  p.stdin.on('error', () => {}); p.stdin.end(input);
  p.on('error', () => { clearTimeout(timer); running.delete(kill); resolve({ missing: true, code: 1, out: '' }); });
  p.on('close', (code) => { clearTimeout(timer); running.delete(kill); resolve({ code, out: out.replace(/\x1b\[[\d;]*[A-Za-z]/g, ''), late }); });
});

async function listFiles(dir) {
  if (fs.existsSync(path.join(dir, '.git'))) {
    // The setting switches off a program that a project may name in its own Git settings.
    const git = ['-c', 'core.fsmonitor=false', 'ls-files', '-z'], [kept, fresh] = await Promise.all([start('git', [...git, '--cached'], { cwd: dir }), start('git', [...git, '--others', '--exclude-standard'], { cwd: dir })]);
    if (!kept.missing && kept.code === 0) return { git: true, names: [...new Set(`${kept.out}${fresh.out}`.split('\0').filter(Boolean))].slice(0, MAX) };
  }
  const names = [], walk = (at) => {
    for (const e of fs.readdirSync(path.join(dir, at), { withFileTypes: true })) {
      if (names.length >= MAX) return;
      const name = at ? `${at}/${e.name}` : e.name;
      if (e.isDirectory()) { if (!GENERATED.test(e.name)) walk(name); } else if (e.isFile()) names.push(name);
    }
  };
  walk('');
  return { git: false, names };
}

/** { dir, git, files: [{ name, size, text() }] }. text() is '' for pictures, programs and very large files. */
async function openProject(dir) {
  const { git, names } = await listFiles(dir), files = [];
  for (const name of names) {
    const full = path.join(dir, name);
    let s;
    try { s = fs.lstatSync(full); } catch { continue; } // deleted, but still known to Git
    if (!s.isFile()) continue;
    let text;
    files.push({ name, size: s.size, text: () => { if (text === undefined) { try { const b = s.size > 2e6 ? Buffer.alloc(0) : fs.readFileSync(full); text = b.subarray(0, 8000).includes(0) ? '' : b.toString('utf8').replace(/^\ufeff/, ''); } catch { text = ''; } } return text; } });
  }
  if (!files.length) throw new Error('This folder contains no files that can be tested');
  const get = (name) => files.find((f) => f.name === name), json = (name) => { try { return JSON.parse(get(name).text()); } catch { return null; } };
  return { dir, git, files, get, json, has: (re) => files.some((f) => re.test(f.name)) };
}
module.exports = { openProject, start };
