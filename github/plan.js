// The first step on GitHub: reads what the workflow file says and what happened in the repository, and decides what is tested and how.
// The next steps read the plan from a file. It holds no secrets.
const fs = require('fs');
const path = require('path');
const { createHash } = require('crypto');
const { parseArgs } = require('util');
const { choose } = require('../src/methods');
const { kindOf } = require('../src/run');
const { LEVELS } = require('../src/verdict');
const { guardOf, bare } = require('../src/settings');
const { api } = require('./api');
const { output, stop } = require('./say');

const SHELF = 1; // the way the memory is kept. Another number starts a new one
const ANDROID = { 11: 30, 12: 31, 13: 33, 14: 34, 15: 35, 16: 36 }; // the number that Google uses for each version
const one = (value, name, all, normal) => { const v = (value || '').trim().toLowerCase() || normal; if (!all.includes(v)) throw new Error(`"${name}" must be one of: ${all.join(', ')}. It is: ${value}`); return v; };
const yes = (value, name) => /yes|true/.test(one(value, name, ['yes', 'no', 'true', 'false'], 'no'));
/** Splits settings like a command line does: --pages 50 --only "links, scan" */
const split = (text) => (String(text || '').match(/(?:"[^"]*"|'[^']*'|[^\s"'])+/g) || []).map((part) => part.replace(/"([^"]*)"|'([^']*)'/g, '$1$2'));

/** build/*.apk: the newest file that fits. Builds put versions into the names of their files. */
function newest(pattern) {
  if (!pattern.includes('*') || /^https?:/i.test(pattern)) return pattern;
  const dir = path.dirname(pattern), fits = new RegExp(`^${path.basename(pattern).split('*').map((s) => s.replace(/[.+^${}()|[\]\\?]/g, '\\$&')).join('.*')}$`);
  if (dir.includes('*')) throw new Error(`"target": * works in the name of the file, but not in the names of folders. It is: ${pattern}`);
  const age = (f) => fs.statSync(f).mtimeMs, [file] = (fs.existsSync(dir) ? fs.readdirSync(dir) : []).filter((f) => fits.test(f)).map((f) => path.join(dir, f)).sort((a, b) => age(b) - age(a));
  if (!file) throw new Error(`"target": there is no file like ${pattern}. Is there a step before this one that builds it?`);
  return file;
}
/** A file of the project, or the text itself. */
function given(value, name, folder) {
  const text = (value || '').trim();
  if (!text) return undefined;
  if (fs.existsSync(text) && fs.statSync(text).isFile()) return path.resolve(text);
  if (/^\S+$/.test(text)) throw new Error(`"${name}": there is no file ${text} in the repository`);
  const file = path.join(folder, `${name}.txt`);
  fs.writeFileSync(file, text);
  return file;
}

/** env: the settings (QA_...) and what GitHub says about this run (GITHUB_...). */
async function plan(env) {
  const event = env.GITHUB_EVENT_PATH && fs.existsSync(env.GITHUB_EVENT_PATH) ? JSON.parse(fs.readFileSync(env.GITHUB_EVENT_PATH, 'utf8')) : {}, happened = env.GITHUB_EVENT_NAME, pull = event.pull_request;
  const repo = event.repository?.default_branch ? event.repository : await api(env, 'GET', `/repos/${env.GITHUB_REPOSITORY}`).catch(() => ({}));
  // A change is what is not in the main branch yet: a pull request, or another branch. A version with a tag is no change, because it goes to the customers.
  const main = !pull && (happened === 'schedule' || (!!repo.default_branch && env.GITHUB_REF === `refs/heads/${repo.default_branch}`)), when = pull || (!main && /^refs\/heads\//.test(env.GITHUB_REF)) ? 'change' : { schedule: 'night', workflow_dispatch: 'hand' }[happened] || 'push';
  const target = newest((env.QA_TARGET || '').trim()), home = path.join(env.RUNNER_TEMP, 'qa-tester'), more = split(env.QA_MORE);
  if (!target) throw new Error('"target" is missing. It says what is tested: an address such as http://localhost:3000, an app file, or . for the source code');
  if (more.some((s) => /^--(out|name|fail-on|only-new)\b/.test(s))) throw new Error('"more": --out, --name, --fail-on and --only-new are set by this action. Use the settings "name", "stop-at" and "stop-for"');
  const kind = kindOf(target), shop = env.GITHUB_REPOSITORY.split('/')[1], name = (env.QA_NAME || '').trim().slice(0, 60) || { web: shop, app: `${shop} app`, code: `${shop} source code` }[kind];
  const quick = one(env.QA_TEST, 'test', ['quick', 'full'], when === 'change' || happened === 'push' ? 'quick' : 'full') === 'quick', phone = one(env.QA_PHONE, 'phone', ['no', 'false', 'yes', 'true', ...Object.keys(ANDROID)], 'no'), android = /no|false/.test(phone) ? 0 : ANDROID[phone] || ANDROID[14];
  const slug = `${kind}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)}-${createHash('sha256').update(name).digest('hex').slice(0, 6)}`, folder = path.join(home, slug);
  fs.mkdirSync(folder, { recursive: true });
  // GitHub gives no passwords to a change that comes from a copy of the repository, or from Dependabot. What needs one is left out then, and everything else is tested.
  const foreign = !!pull && pull.head?.repo?.full_name !== env.GITHUB_REPOSITORY, poor = foreign || env.GITHUB_ACTOR === 'dependabot[bot]', without = [], files = {};
  if (kind === 'web') try { guardOf(target, env); } catch (e) {
    if (!e.missing) throw e;
    throw new Error(poor ? 'GitHub gives no passwords to this change, so the protected server cannot be tested' : `"target" uses $${e.missing}, but it is empty. Add ${e.missing} to the secrets of the repository, and to "env" of the step that starts this test`);
  }
  for (const k of ['login', 'journeys', 'api', 'fine']) {
    files[k] = given(env[`QA_${k.toUpperCase()}`], k, folder);
    const names = k === 'api' ? /\$([A-Z_][A-Z0-9_]*)/g : /^\s*(?:fill\s.+?\swith\s+|open\s+https?:\/\/(?:[^\s/?#:@]*:)?)\$([A-Z_][A-Z0-9_]*)(?=\s*$|@)/gim, [, gone] = (files[k] && k !== 'fine' && [...fs.readFileSync(files[k], 'utf8').replace(/^\s*#.*$/gm, '').matchAll(names)].find(([, n]) => n !== 'RANDOM' && !env[n])) || [];
    if (gone && !poor) throw new Error(`"${k}" uses $${gone}, but it is empty. Add ${gone} to the secrets of the repository, and to "env" of the step that starts this test`);
    if (gone) { without.push(k); files[k] = undefined; }
  }
  const p = {
    name, kind, target, phone: !!android, quick, folder, memory: path.join(home, 'memory', slug), id: `${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT}`,
    level: one(env.QA_STOP_AT, 'stop-at', [...LEVELS, 'never'], 'critical'), onlyNew: one(env.QA_STOP_FOR, 'stop-for', ['new', 'all'], 'new') === 'new',
    start: (env.QA_START || '').trim(), wait: Number(env.QA_WAIT || 120), allowed: yes(env.QA_ALLOWED, 'allowed'), ...files, personas: (env.QA_PERSONAS || '').trim(), more, without, days: Number(env.QA_KEEP_DAYS || 14),
    when, main, branch: repo.default_branch || 'the main branch', number: pull?.number, sha: pull?.head?.sha || env.GITHUB_SHA, foreign,
    accept: main && /^(true|yes)$/.test(String(event.inputs?.accept)), // somebody started it by hand, and takes everything as it is
    // Everybody can read what a public repository shows. So the problems of a product are only shown there when somebody wants it.
    shared: repo.private === true || yes(env.QA_SHARE_REPORT, 'share-report'), run: `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`, repository: env.GITHUB_REPOSITORY,
  };
  if (!(p.wait >= 0 && p.wait <= 3600)) throw new Error(`"wait" must be a number of seconds, up to 3600. It is: ${env.QA_WAIT}`);
  if (!(p.days >= 1 && p.days <= 90)) throw new Error(`"keep-days" must be a number from 1 to 90. It is: ${env.QA_KEEP_DAYS}`);
  if (kind === 'app' && !fs.existsSync(target)) throw new Error(`"target": there is no file ${target}. Is there a step before this one that builds it?`);
  if (android && (kind !== 'app' || /\.ipa$/i.test(target))) throw new Error('"phone" is for Android apps. An iPhone app is tested without running it');
  if (android && env.RUNNER_OS !== 'Linux') throw new Error('"phone" needs a Linux machine. Write "runs-on: ubuntu-latest" in the workflow file');
  // Browsers are large, so only those that this test needs are fetched.
  const { values } = parseArgs({ args: more, strict: false, options: { only: { type: 'string' }, skip: { type: 'string' }, browsers: { type: 'string' }, quick: { type: 'boolean' } } }), list = (s) => s?.split(',').map((x) => x.trim()).filter(Boolean);
  const others = kind === 'web' && choose('web', { quick: quick || values.quick, only: list(values.only), skip: list(values.skip) }).get('browsers').on ? list(values.browsers) || ['firefox', 'webkit'] : [];
  p.browsers = kind === 'web' ? ['chromium', ...others.filter((b) => /^(firefox|webkit)$/.test(b))] : [];
  p.save = main && /^(push|schedule|workflow_dispatch|repository_dispatch)$/.test(happened); // GitHub lets no other run write into the memory of the main branch
  p.before = `qa-tester-${SHELF}-${slug}-`; p.key = p.before + p.id; p.android = android;
  return p;
}

if (require.main === module) plan(process.env).then((p) => {
  const file = path.join(p.folder, 'plan.json');
  fs.writeFileSync(file, JSON.stringify(p, null, 1));
  output({ file, memory: p.memory, key: p.key, before: p.before, browsers: p.browsers.join(' '), android: p.android || '', days: p.days, here: path.join(__dirname, '..') });
  console.log(`${p.name}: ${p.quick ? 'quick' : 'full'} test of ${p.target === '.' ? 'this repository' : bare(p.target)}. ${p.level === 'never' ? 'Nothing stops this run.' : `It stops for ${p.onlyNew ? 'new problems' : 'problems'} from the level "${p.level}" on.`}${p.without.length ? ` GitHub gives no passwords to this change, so this is left out: ${p.without.join(', ')}.` : ''}`);
}, (e) => stop(e.message));
module.exports = { plan, split };
