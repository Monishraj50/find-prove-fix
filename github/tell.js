// After the test: tells the result where people see it, and decides how this run ends.
const fs = require('fs');
const path = require('path');
const { api } = require('./api');
const { message, grouped, many } = require('./words');
const { keyOf, read } = require('./memory');
const { output, line } = require('./say');

/** Hidden in a text, so that the next run finds what this one wrote. */
const mark = (p) => `<!-- qa-tester ${p.kind} ${p.name.replace(/[^\w .]/g, '_')} -->`;
/** Written by a run, or by somebody who may write here. A stranger could copy the mark. */
const mine = (p) => (x) => x.body?.startsWith(mark(p)) && !x.pull_request && (x.user?.type === 'Bot' || /^(OWNER|MEMBER|COLLABORATOR)$/.test(x.author_association));
/** Goes through the pages of a list until something fits. */
async function find(env, where, fits) {
  for (let page = 1; page <= 20; page++) { const list = await api(env, 'GET', `${where}${where.includes('?') ? '&' : '?'}per_page=100&page=${page}`), hit = list.find(fits); if (hit || list.length < 100) return hit; }
  return undefined;
}

/** One comment in the pull request. The first run writes it, and later ones change it. */
async function comment(env, p, body) {
  const old = await find(env, `/repos/${p.repository}/issues/${p.number}/comments`, mine(p));
  return old ? api(env, 'PATCH', `/repos/${p.repository}/issues/comments/${old.id}`, { body }) : api(env, 'POST', `/repos/${p.repository}/issues/${p.number}/comments`, { body });
}
/** One issue for what is wrong in the main branch. A night opens it, it speaks only when something is new, and it closes itself. */
async function issue(env, p, { title, body, wrong, fresh }) {
  const at = `/repos/${p.repository}/issues`, old = await find(env, `${at}?state=open&sort=updated`, mine(p)), say = (text) => api(env, 'POST', `${at}/${old.number}/comments`, { body: `${text} [See the test](${p.run})` });
  if (!old) return wrong && p.when === 'night' ? api(env, 'POST', at, { title, body }) : null;
  if (!wrong) { await say(p.accept ? 'Somebody took the result as it is, so this counts as known from now on.' : 'Everything that was listed here is repaired.'); return api(env, 'PATCH', `${at}/${old.number}`, { state: 'closed', state_reason: 'completed' }); }
  if (fresh.length) await say(`${many(fresh.length, 'new problem')}: ${fresh.map((s) => s.title.replace(/@/g, '@\u200b')).join(', ')}.`); // a changed text sends no message, but this does
  return api(env, 'PATCH', `${at}/${old.number}`, { title, body });
}

async function tell(env, p) {
  const at = path.join(p.folder, 'result.json'), result = read(at) || { code: 1, why: 'The test was stopped before it had a result' }, r = read(p.folder, 'report.json'), known = new Set(read(p.folder, 'known.json')), fresh = grouped((result.stops || []).filter((s) => !known.has(keyOf(s))));
  if (p.when === 'night' && result.code === 2 && result.reached && !fresh.length) result.code = 0; // nothing waits for a night. Its only task is to tell, and all of this was told before
  const { title, text, all } = message(p, result, r, { link: env.QA_REPORT_LINK });
  if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, `## ${title}\n\n${text}\n\n${all}\n\n`);
  const body = `${mark(p)}\n## ${title}\n\n${text}`, failed = (what, need) => (e) => line('notice', `${what} could not be written. The page of this run shows the same. ${/^(401|403|404)$/.test(e.status) ? `The workflow file must have the line "${need}: write" under "permissions".` : e.message}`);
  if (p.number && p.foreign) console.log('This change comes from a copy of the repository. GitHub lets such a run write nothing into the pull request, so the result is only on the page of this run.');
  else if (p.number) await comment(env, p, body).catch(failed('The comment in the pull request', 'pull-requests'));
  if (p.main && p.shared && (p.when === 'night' || (p.when === 'hand' && !p.quick))) await issue(env, p, { title: `QA Tester: ${title}`, body: `${body}\n\nThis closes by itself when a later test finds everything repaired.`, wrong: result.code !== 0 || (!!result.stops?.length && !p.accept), fresh }).catch(failed('The issue', 'issues'));
  fs.writeFileSync(at, JSON.stringify({ ...result, title }, null, 1));
  const c = r?.comparison;
  output({ grade: r?.grade, points: r?.score, new: c ? grouped(c.added).length : '', fixed: c ? grouped(c.fixed).length : '', stopped: result.code ? 'yes' : 'no' }, env.GITHUB_OUTPUT);
  console.log(`${title}.${r && r.score !== null ? ` Grade ${r.grade}, ${r.score} of 100 points.` : ''}`);
}
if (require.main === module) tell(process.env, read(process.argv[2])).catch((e) => line('warning', `The result could not be told. ${e.message}`));
module.exports = { tell, mark };
