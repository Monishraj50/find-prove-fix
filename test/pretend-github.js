// A pretend GitHub: the machine that runs action.yml step by step, and the part of the website that keeps comments and issues.
// Only the downloads are left out. The real thing is tried by the workflow files in .github/workflows.
const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const { parse } = require('yaml');
const { tmp } = require('./helpers');

const ROOT = path.join(__dirname, '..'), DOWNLOADS = ['Get QA Tester ready', 'Get the browsers'];

/** Starts a pretend GitHub with one repository, me/shop. rights: what the key of a run may write. */
async function github({ hidden = true, rights = ['issues', 'pulls'] } = {}) {
  const box = { hidden, rights, comments: [], issues: [], calls: [], cache: [], dir: tmp(), runs: 0, bot: 'github-actions[bot]' };
  const server = http.createServer(async (req, res) => {
    let text = ''; for await (const part of req) text += part;
    const body = text ? JSON.parse(text) : null, [where, query = ''] = req.url.split('?'), q = new URLSearchParams(query), at = where.replace('/repos/me/shop', ''), n = Number(at.match(/\d+/)?.[0]), say = (status, data) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
    box.calls.push(`${req.method} ${at}`);
    if (req.headers.authorization !== 'Bearer key') return say(401, { message: 'Bad credentials' });
    if (req.method !== 'GET' && !box.rights.includes(/^\/issues(\/\d+)?$/.test(at) || box.issues.some((i) => i.number === n && !/comments\/\d/.test(at)) ? 'issues' : 'pulls')) return say(403, { message: 'Resource not accessible by integration' });
    const user = { login: box.bot, type: 'Bot' }, page = (list) => say(200, list.slice((q.get('page') - 1) * q.get('per_page'), q.get('page') * q.get('per_page')));
    if (at === '') return say(200, { default_branch: 'main', private: box.hidden });
    if (/^\/issues\/\d+\/comments$/.test(at)) { if (req.method === 'GET') return page(box.comments.filter((c) => c.on === n)); box.comments.push({ id: box.comments.length + 1, on: n, user, ...body }); return say(201, {}); }
    if (/^\/issues\/comments\/\d+$/.test(at)) { Object.assign(box.comments.find((c) => c.id === n), body); return say(200, {}); }
    if (at === '/issues' && req.method === 'GET') return page(box.issues.filter((i) => i.state === q.get('state')));
    if (at === '/issues') { box.issues.push({ number: 100 + box.issues.length, state: 'open', user, ...body }); return say(201, {}); }
    if (/^\/issues\/\d+$/.test(at)) { Object.assign(box.issues.find((i) => i.number === n), body); return say(200, {}); }
    return say(404, { message: 'Not Found' });
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  box.address = `http://127.0.0.1:${server.address().port}`;
  box.end = async () => { await new Promise((done) => { server.close(done); server.closeAllConnections(); }); fs.rmSync(box.dir, { recursive: true, force: true }); };
  /** One run on a new machine. what: 'pull' (with number), 'push', 'night', 'hand' or 'tag'. Returns { green, log, summary, outputs, files }. */
  box.run = (what, inputs, more) => run(box, what, inputs, more);
  return box;
}

async function run(box, what, inputs, { folder, number = 7, from = 'me/shop', accept, branch = 'main', env = {} } = {}) {
  const id = ++box.runs, temp = path.join(box.dir, `machine${id}`), action = parse(fs.readFileSync(path.join(ROOT, 'action.yml'), 'utf8')), repository = { default_branch: 'main', private: box.hidden };
  fs.mkdirSync(temp, { recursive: true });
  const [name, ref, event] = { pull: ['pull_request', `refs/pull/${number}/merge`, { pull_request: { number, head: { sha: 'abcdef1234', repo: { full_name: from } } }, repository }], push: ['push', `refs/heads/${branch}`, { repository }], night: ['schedule', 'refs/heads/main', { schedule: '23 3 * * *' }], hand: ['workflow_dispatch', `refs/heads/${branch}`, { inputs: { accept: accept ? 'true' : 'false' }, repository }], tag: ['release', 'refs/tags/v1', { repository }] }[what];
  const file = (n) => path.join(temp, n), context = { inputs: {}, steps: {}, github: { token: 'key' }, runner: { os: 'Linux' } };
  fs.writeFileSync(file('event.json'), JSON.stringify(event)); fs.writeFileSync(file('summary.md'), '');
  const machine = { ...process.env, ...env, GITHUB_ACTION_PATH: ROOT, GITHUB_API_URL: box.address, GITHUB_SERVER_URL: 'https://github.example', GITHUB_REPOSITORY: 'me/shop', GITHUB_EVENT_NAME: name, GITHUB_EVENT_PATH: file('event.json'), GITHUB_REF: ref, GITHUB_SHA: '1234567890', GITHUB_RUN_ID: String(1000 + id), GITHUB_RUN_ATTEMPT: '1', GITHUB_ACTOR: 'me', GITHUB_STEP_SUMMARY: file('summary.md'), RUNNER_TEMP: temp, RUNNER_TOOL_CACHE: file('tools'), RUNNER_OS: 'Linux', ...env };
  // The small language between ${{ and }}
  const get = (way) => way.split('.').reduce((o, k) => o?.[k], context) ?? '';
  const value = (text) => new Function('get', `return ${text.replace(/'((?:[^']|'')*)'|\b(?:steps|inputs|github|runner)\.[\w.-]+/g, (m, words) => (words !== undefined ? JSON.stringify(words) : `get("${m}")`))}`)(get), fill = (text) => String(text ?? '').replace(/\$\{\{(.+?)\}\}/g, (_, e) => value(e) ?? '');
  const wrong = Object.keys(inputs).filter((k) => !action.inputs[k]); if (wrong.length) throw new Error(`Not a setting of the action: ${wrong}`);
  for (const [k, v] of Object.entries(action.inputs)) context.inputs[k] = inputs[k] ?? fill(v.default);
  let green = true, log = '';
  const files = [], command = (args, more) => new Promise((done) => { const p = spawn(args[0], args.slice(1), { cwd: folder || temp, env: { ...machine, ...more } }); for (const s of [p.stdout, p.stderr]) s.on('data', (d) => { log += d; }); p.on('close', (code) => done(code === 0)); });
  // The building blocks of others, as far as they matter here.
  const parts = {
    'actions/setup-node': () => { throw new Error('Node.js was found, so this is not needed'); },
    'actions/cache/restore': (w) => { const hit = [w.key, w['restore-keys']].flatMap((k) => box.cache.filter((c) => c.path === w.path.replace(temp, '') && c.key.startsWith(k)).slice(-1))[0]; if (hit) fs.cpSync(hit.copy, w.path, { recursive: true }); },
    'actions/cache/save': (w) => { const copy = path.join(box.dir, 'cache', w.key); fs.cpSync(w.path, copy, { recursive: true }); box.cache.push({ key: w.key, path: w.path.replace(temp, ''), copy }); },
    'actions/upload-artifact': (w) => { files.push({ name: path.basename(w.path), text: fs.readFileSync(w.path, 'utf8'), days: w['retention-days'] }); return { 'artifact-url': `https://github.example/files/${path.basename(w.path)}` }; },
    'ReactiveCircus/android-emulator-runner': async (w, more) => { for (const l of w.script.split('\n')) if (!await command(['sh', '-c', l], more)) throw new Error('script'); return { phone: JSON.stringify(w) }; },
  };
  for (const step of action.runs.steps) {
    if (!green) break;
    if (step.if !== undefined && !value(String(step.if).replace(/^\$\{\{|\}\}$/g, ''))) continue;
    if (DOWNLOADS.includes(step.name) || (step.run || '').includes('sudo')) continue;
    const more = Object.fromEntries(Object.entries(step.env || {}).map(([k, v]) => [k, fill(v)])), out = file(`output${Object.keys(context.steps).length}`); let good = true, outputs = {};
    fs.writeFileSync(out, '');
    if (step.uses) try { outputs = await parts[step.uses.split('@')[0]](Object.fromEntries(Object.entries(step.with || {}).map(([k, v]) => [k, fill(v)])), more) || {}; } catch (e) { good = false; log += `${step.name}: ${e.message}\n`; } else { fs.writeFileSync(file('step.sh'), fill(step.run)); good = await command(['bash', '--noprofile', '--norc', '-eo', 'pipefail', file('step.sh')], { ...more, GITHUB_OUTPUT: out }); }
    for (const l of fs.readFileSync(out, 'utf8').split('\n').filter(Boolean)) outputs[l.slice(0, l.indexOf('='))] = l.slice(l.indexOf('=') + 1);
    context.steps[step.id || step.name] = { outputs };
    if (!good && !step['continue-on-error']) green = false;
  }
  const result = { green, log, files, summary: fs.readFileSync(file('summary.md'), 'utf8'), outputs: Object.fromEntries(Object.entries(action.outputs).map(([k, v]) => [k, fill(v.value)])), steps: context.steps };
  fs.rmSync(temp, { recursive: true, force: true }); // a machine is used only once
  return result;
}
module.exports = { github };
