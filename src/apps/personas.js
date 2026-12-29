// Lets every persona try to reach every goal in an app on a phone. One after the other, because there is only one phone.
// Whatever goes wrong is tried a second time, compared with a normal user, and followed back to the habit that is the reason.
const { HABITS, habit } = require('../personas');
const { NOTICED, asPersona, noticed } = require('../web/personas');
const { some } = require('../util');
const { sentence } = require('../steps');

const MOST_GOALS = 4;
/** How somebody with these habits comes to the same place. "No account" needs no words: the first step installs the app anyway. only: the habits that are the reason. */
const theirWay = (habits, proof, only) => (habits?.length ? asPersona('android', habits.filter((h) => h !== 'guest'), proof, only) : proof);
/** tools: { journey(flow, name, who), can(habit) -> reason why not or '', add, log, loggedIn, login() }. Returns { none } or { table, note }. */
async function tryOnPhone({ flows, login, goals: found, people, minutes }, { journey, can, add, log, relogin }) {
  const auto = !flows.length && !login, own = [...(login ? [{ ...login, name: 'Log in', login: true }] : []), ...flows];
  let goals = (auto ? found.slice(0, MOST_GOALS + 2) : own.slice(0, MOST_GOALS));
  if (!goals.length) return { none: 'No journeys were written, and no screen was found that can be a goal' };
  const end = Date.now() + 60000 * minutes, normal = new Map(), alone = new Map(), typos = { left: 3 }, say = (r) => `"${r.failedAt}": ${r.error}`;
  const table = people.map((p) => ({ id: p.id, name: p.name, habits: p.habits.map((h) => habit(h, 'android').name), results: [] }));
  let nr = 0, away = false, late = 0;
  const go = async (goal, habits, more = {}) => {
    const clear = !login || goal.login || habits.includes('guest');
    if (!clear && away) { await relogin(); away = false; } // somebody without an account was here before
    if (clear && login) away = true;
    return journey(goal, more.name || `try-${++nr}`, { habits, clear, typos, normal: normal.get(goal), ...more });
  };
  for (const g of goals) { log(`Normal user: ${g.name}`, 0); normal.set(g, await go(g, [])); }

  if (auto) goals = goals.filter((g) => normal.get(g).passed).slice(0, MOST_GOALS); // for example a page behind a form
  if (!goals.length) return { none: 'No journeys were written, and no screen was found that can be a goal' };
  const findings = [], report = (level, title, who, goal, detail, fix, proof) => { const same = findings.find((f) => f.title === title && f.goal === goal.name && f.detail === detail); if (same) same.who.push(who); else findings.push({ level, title, who: [who], goal: goal.name, detail, fix, proof }); };
  const attempt = async (p, goal, id) => {
    const cell = { goal: goal.name, state: 'reached' }, base = normal.get(goal), skip = (why) => Object.assign(cell, { state: 'skipped', why }), facts = (r) => Object.assign(cell, { actions: r.actions, ms: r.ms, ...(r.screenshot && { screenshot: r.screenshot }), ...(r.video && { video: r.video }) });
    if (Date.now() > end) { late++; return skip('The time was over'); }
    if (!base.passed) return skip(`Fails for a normal user too, at ${say(base)}`);
    if (goal.login && p.habits.includes('guest')) return skip('Has no account');
    const not = p.habits.map((h) => can(h)).filter(Boolean), habits = p.habits.filter((h) => !can(h));
    if (!habits.length) return skip(not[0]);
    const r = await go(goal, habits, { name: id });
    facts(r);
    if (r.passed && habits.every((h) => h === 'mistakes') && !r.erred) return skip(goal.auto ? 'Nothing to type on this way' : 'No field on this way in which a mistake can be recognised');
    if (not.length) cell.notes = not;
    if (r.passed && !r.problems.length) return cell;
    log(`${p.name}: ${goal.name}, second try`, 0.5);
    const again = await go(goal, habits, { name: id, film: true });
    facts(again);
    if (r.passed !== again.passed) { cell.again = true; return cell; }
    if (!r.passed) {
      const guest = habits.includes('guest') ? ['guest'] : [], check = await go(goal, guest);
      if (!check.passed) return skip(guest.length && login ? 'Needs an account' : `Now fails for a normal user too, at ${say(check)}`);
      const others = habits.filter((h) => h !== 'guest');
      let why = others.length === 1 ? others[0] : null;
      if (!why) for (const h of Object.keys(HABITS).filter((x) => others.includes(x))) {
        const key = [goals.indexOf(goal), h, ...guest].join();
        if (!alone.has(key)) alone.set(key, await go(goal, [...guest, h]));
        if (!alone.get(key).passed) { why = h; break; }
      }
      const h = why ? habit(why, 'android') : { level: 'major', stuck: 'Goal cannot be reached by one kind of user', fix: 'Watch the film in the report. Each habit alone causes no trouble, only all of them together.' };
      Object.assign(cell, { state: 'stuck', at: again.failedAt, why: again.error, ...(why && { reason: h.name }) });
      report(h.level, h.stuck, p.name, goal, `at ${say(again)}`, h.fix, theirWay(habits, again.proof, why && [why]));
    }
    const sure = r.problems.filter((x) => again.problems.some((y) => y.id === x.id) || x.id === 'anyPassword');
    for (const x of sure) { const [level, title, , fix] = NOTICED[x.id]; report(level, title, p.name, goal, x.detail, fix, noticed('android', habits.filter((h) => h !== 'guest'), again.problems.find((y) => y.id === x.id) || x, goal.steps.map((s) => sentence(s, true)))); }
    if (sure.length) cell.notes = [...not, ...new Set(sure.map((x) => NOTICED[x.id][2]))];
    return cell;
  };
  let done = 0;
  // People without an account come last, so that the others need to log in only once.
  const order = table.map((t, i) => i).sort((a, b) => people[a].habits.includes('guest') - people[b].habits.includes('guest'));
  for (const i of order) for (const [j, g] of goals.entries()) { log(`${people[i].name}: ${g.name}`, done++ / (people.length * goals.length)); table[i].results[j] = await attempt(people[i], g, `persona-${i + 1}-${j + 1}`); }
  if (away && login) await relogin();
  for (const f of findings) add(f.level, f.title, `${f.who.join(' and ')}, "${f.goal}", ${f.detail}`, f.fix, f.proof);
  const cells = table.flatMap((t) => t.results), tried = cells.filter((c) => c.state !== 'skipped');
  if (!tried.length) return { none: `Nobody could try a goal. ${some([...new Set(cells.map((c) => c.why))], 1)}` };
  return { table: { goals: goals.map((g) => g.name), auto, people: table }, note: `${tried.filter((c) => c.state === 'reached').length} of ${tried.length} tries reached the goal${auto ? '. No journeys were written, so they looked for screens of the app' : ''}${late ? `. The time was over for ${late} more` : ''}` };
}
module.exports = { tryOnPhone, theirWay };
