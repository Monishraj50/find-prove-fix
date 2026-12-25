// Lets every persona try to reach every goal. Whatever goes wrong is tried a second time, compared with a normal visitor,
// and followed back to the one habit that is the reason. Only what is certain becomes a finding.
const { walk } = require('./walk');
const { visit, clearOverlays, guardedContext } = require('./browser');
const { RISKY_LABEL, isRiskyAddress } = require('./safety');
const { HABITS, habit } = require('../personas');
const { HIDE } = require('../settings');
const { issue, pool, some } = require('../util');

const MOST_GOALS = 5;
// What a persona notices although the goal is reached. Titles stay the same between runs.
const NOTICED = {
  twice: ['major', 'A double tap sends the same request twice', 'A double tap sends it twice, which can mean two orders', HABITS.taps.fix],
  anyPassword: ['critical', 'Login works with a wrong password', 'A wrong password is accepted', 'Check the password on the server and refuse every other one.'],
  accepted: ['minor', 'A mistake is accepted without a word', 'A mistake is accepted', 'Check required fields and e-mail addresses in the page and again on the server.'],
  silent: ['major', 'A mistake gets no message', 'Nothing says what is wrong', 'Say next to the field what is wrong and how to correct it (WCAG 3.3.1).'],
  technical: ['minor', 'Error message is not understandable', 'Technical error message', 'Say in plain words what went wrong and what to do next.'],
  lostMistake: ['major', 'Input is lost after a mistake', 'Input is lost after a mistake', 'Keep everything that was typed, and clear only passwords.'],
  space: ['minor', 'A space after the e-mail address is refused', 'A space after the e-mail address is refused', 'Remove spaces around the address before checking it. Phones often add one.'],
  lostBack: ['minor', 'Input is lost after going back', 'Input is lost after going back', 'Remember what was typed until the last step is done.'],
  lostPause: ['major', 'Input is lost during a break of 5 minutes', 'Input is lost during a break', HABITS.pause.fix],
  brokenName: ['major', 'Name with an accent or apostrophe is shown wrong', 'The name is shown wrong', 'Use UTF-8 everywhere, and escape texts exactly once when they are shown.'],
  nameless: ['major', 'Field has no spoken name', 'A field has no spoken name', 'Connect a <label> with the field, or add aria-label (WCAG 1.3.1).'],
  unheard: ['minor', 'Result is not read out to blind people', 'The result is not read out', 'Put messages into an element with role="status" or role="alert", or move the focus to them (WCAG 4.1.3).'],
  double: ['minor', 'A double tap opens the same screen twice', 'A double tap opens a screen twice', 'Ignore further taps while the next screen opens, or use launchMode singleTop.'],
  lostAway: ['major', 'Typed text is lost after leaving the app for a while', 'Typed text is lost', 'Give every field an android:id or save its text in onSaveInstanceState, because Android closes apps in the background.'],
  day: ['major', 'Date changes in another time zone', 'A date changes', 'Store and show days without a time as plain dates such as 2026-12-24, never as a moment in UTC.'],
  cut: ['minor', 'Button text is cut off when the page is translated', 'Button text is cut off', 'Let buttons grow with their text. Many languages need a third more room.'],
  script: ['major', 'Script error when the browser translates the page', 'Script error', HABITS.translated.fix],
  popups: ['minor', 'Several pop-ups stand in the way of new visitors', 'Several pop-ups in the way', 'Show at most one, and only after the visitor has seen something.'],
  far: ['minor', 'Button for the next step is far down the page', 'The next button is far down', 'Show the most important button without long scrolling, for example in a bar that stays visible.'],
  long: ['info', 'Long way to a goal', 'A long way', 'Leave out every field and step that is not really needed.'],
};

// To see one of these, only this habit is needed. Not listed: the ones for which the device is enough.
const BY = { twice: ['slow', 'taps'], lostMistake: ['mistakes'], accepted: ['mistakes'], silent: ['mistakes'], technical: ['mistakes'], space: ['mistakes'], lostBack: ['back'], lostPause: ['pause'], brokenName: ['accents'], nameless: ['keys'], unheard: ['keys'], double: ['taps'], lostAway: ['pause'], day: ['zone'], cut: ['translated'], script: ['translated'] };
/** Everything of a persona that has to do with a problem, and then the steps to the goal. only: the habits that are the reason. */
const asPersona = (kind, habits, proof, only) => ({ people: true, ...proof, did: [...habits.filter((h) => !only || only.includes(h) || /^(guest|phone|small|tablet)$/.test(h)).map((h) => habit(h, kind).by), ...(proof?.did || [])] });
/** The proof of something that a persona noticed: { id, detail, proof }. */
const noticed = (kind, habits, x, steps) => {
  const did = (x.proof?.did || steps).map((s) => (x.id === 'anyPassword' ? s.replace(HIDE, 'a wrong password') : s)), said = NOTICED[x.id][2];
  return asPersona(kind, habits, { ...x.proof, did, see: /^Empty again/.test(x.detail) ? `${said}. ${x.detail}` : said }, BY[x.id] || []);
};
const sentences = (goal) => goal.steps.map((s) => s.line[0].toUpperCase() + s.line.slice(1));

/** Without own journeys: find the most important pages of the menu. Nothing is sent or changed. */
async function menuGoals(browser, startUrl, pages, site, options) {
  const { ctx } = await guardedContext(browser, { ...options, viewport: { width: 1280, height: 800 } });
  const links = await visit(ctx, startUrl, async (page) => {
    await clearOverlays(page);
    return page.evaluate(() => ['nav a[href],[role=navigation] a[href]', 'header a[href]', 'main a[href]', 'a[href]'].flatMap((q) => [...document.querySelectorAll(q)]).filter((a, i, all) => all.indexOf(a) === i && !a.hreflang && !a.target && !a.hasAttribute('download') && a.getClientRects().length && (!a.checkVisibility || a.checkVisibility({ visibilityProperty: true }))).map((a) => ({ text: (a.innerText || a.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' '), href: a.href })));
  }).finally(() => ctx.close());
  const plain = (u) => u.split('#')[0], here = new Set([plain(startUrl), plain(site.url)]), seen = new Set(), out = [];
  for (const { text, href } of links) {
    const url = plain(href), p = pages.find((x) => plain(x.url) === url || plain(x.finalUrl || '') === url), to = plain(p?.finalUrl || url);
    if (out.length === 4) break;
    if (text.length < 2 || text.length > 40 || !/\p{L}/u.test(text) || !p || !p.dom || p.status >= 400 || !site.has(url) || here.has(url) || here.has(to) || seen.has(to) || RISKY_LABEL.test(text) || isRiskyAddress(url) || links.some((l) => l.text === text && plain(l.href) !== url)) continue;
    seen.add(to);
    const { pathname, search } = new URL(to);
    out.push({ name: `Find "${text}"`, auto: true, steps: [{ action: 'click', target: text, value: '', line: `click ${text}` }, { action: 'url', target: to, value: '', line: `expect url ${pathname}${search}` }] });
  }
  return out;
}

/** passed: which journeys work for a normal visitor, if that is known. Returns { none } or { table, issues, note }. */
async function tryPersonas(browser, { startUrl, flows, passed, login, people, pages, site, options, shotDir, patience, book, say }) {
  const auto = !flows.length && !login, own = login ? [{ ...login, name: 'Log in', login: true }, ...flows.map((f, i) => ({ ...f, known: passed?.[i] }))] : flows.map((f, i) => ({ ...f, known: passed?.[i] }));
  const goals = auto ? await menuGoals(browser, startUrl, pages, site, options) : own.slice(0, MOST_GOALS), typos = { left: 3 }; // not more, because accounts are often locked after five
  if (!goals.length) return { none: 'No journeys were written, and the start page has no menu to try' };
  const { storageState, ...asGuest } = options, zone = new Date().getTimezoneOffset() > 0 ? 'Pacific/Auckland' : 'America/Los_Angeles';
  let films = 0;
  const go = (goal, habits, more = {}) => walk(browser, startUrl, goal, { habits: new Set(habits), options: habits.includes('guest') || goal.login ? asGuest : options, patience, shotDir, guard: goal.auto, zone, typos, name: `try-${++films}`, ...more });
  const say1 = (r) => `${r.failedAt.startsWith('open ') ? '' : `"${r.failedAt}": `}${r.error}`;

  // The way of a normal visitor is the measure for everybody.
  const together = login || flows.some((f) => f.steps.some((s) => s.secret)) ? 1 : 3; // two people in the same account would disturb each other
  const normal = new Map();
  say(`Normal visitor: ${goals.length === 1 ? 'one goal' : `${goals.length} goals`}`);
  await pool(goals, together, async (g) => { if (g.known !== false) normal.set(g, await go(g, [])); });

  const table = people.map((p) => ({ id: p.id, name: p.name, habits: p.habits.map((h) => habit(h).name), results: [] })), found = [];
  const add = (level, title, who, goal, detail, fix, proof) => { const same = found.find((f) => f.title === title && f.goal === goal.name && f.detail === detail); if (same) same.who.push(who); else found.push({ level, title, who: [who], goal: goal.name, detail, fix, proof }); };
  const alone = new Map(); // goal and habit -> how one habit alone ended

  const attempt = async (p, row, goal) => {
    const cell = { goal: goal.name, state: 'reached' }, base = normal.get(goal), skip = (why) => { Object.assign(cell, { state: 'skipped', why }); return cell; };
    if (!base) return skip('Fails for a normal visitor too');
    if (!base.passed) return skip(`A second try fails for a normal visitor too, at ${say1(base)}. Personas need a journey that can be repeated. $RANDOM in a value gives a new one every time`);
    if (goal.login && p.habits.includes('guest')) return skip('Has no account');
    const only = (r) => { // problems, also those that show only in comparison with the normal visitor
      const l = [...r.problems];
      if (p.habits.includes('zone') && r.date && !r.date.right && r.date.other && base.date?.right) l.push({ id: 'day', detail: `${r.date.typed} was typed, ${r.date.other} is shown`, proof: r.date.proof });
      if (p.habits.includes('translated')) { for (const c of r.cut) if (!base.cut.includes(c)) l.push({ id: 'cut', detail: `"${c}"`, proof: r.cutAt?.[c] }); const e = r.errors.find((x) => !base.errors.includes(x)); if (e && /Node|removeChild|insertBefore|null|undefined/.test(e)) l.push({ id: 'script', detail: e }); }
      if (p.habits.includes('guest')) { if (r.popups > 1) l.push({ id: 'popups', detail: `${r.popups} pop-ups` }); if (r.far) l.push({ id: 'far', detail: `${r.far} screens down at "${r.farStep}"` }); if (r.actions > 20) l.push({ id: 'long', detail: `${r.actions} actions` }); }
      return l;
    };
    const id = `persona-${table.indexOf(row) + 1}-${goals.indexOf(goal) + 1}`, facts = (r) => Object.assign(cell, { actions: r.actions, ...(r.keys && { keys: r.keys }), ms: r.ms, screenshot: r.screenshot, ...(r.video && { video: r.video }) });
    let r = await go(goal, p.habits, { name: id, book });
    facts(r);
    let problems = only(r);
    if (r.passed && p.habits.every((h) => h === 'mistakes') && !r.erred) return skip(goal.auto ? 'Nothing to type on this way' : 'No field on this way in which a mistake can be recognised');
    if (r.passed && !problems.length) return cell;

    // Something went wrong. Is it certain?
    say(`${p.name}: ${goal.name}, second try`);
    const again = await go(goal, p.habits, { name: id, film: true });
    facts(again);
    problems = problems.filter((x) => only(again).some((y) => y.id === x.id) || x.id === 'anyPassword');
    if (!r.passed && again.passed) cell.again = true; // it worked the second time, so nobody can say what was wrong
    if (!again.passed && r.passed) { cell.again = true; facts(r); }
    if (!r.passed && !again.passed) {
      r = again;
      const guest = p.habits.includes('guest') ? ['guest'] : [], check = await go(goal, guest);
      if (!check.passed) return skip(guest.length && storageState ? 'Needs an account' : `Now fails for a normal visitor too, at ${say1(check)}`);
      let why = null;
      const others = p.habits.filter((h) => h !== 'guest');
      if (others.length === 1) [why] = others;
      else for (const h of Object.keys(HABITS).filter((x) => others.includes(x))) {
        const key = [goals.indexOf(goal), h, ...guest].join();
        if (!alone.has(key)) alone.set(key, go(goal, [...guest, h, ...(HABITS[h].with ? [HABITS[h].with] : [])]));
        const one = await alone.get(key);
        if (!one.passed) { why = h; break; }
      }
      if (why === 'zone' && r.lang !== check.lang) return skip(`The site changed its language to "${r.lang}" by itself, so the words of the journey are not there`);
      if (why === 'pause' && !(await go(goal, guest, { clock: true })).passed) return skip('A break cannot be simulated on this site');
      Object.assign(cell, { state: 'stuck', at: r.failedAt, why: r.error, ...(why && { reason: habit(why).name }) });
      const h = why ? habit(why) : { level: 'major', stuck: 'Goal cannot be reached by one kind of visitor', fix: 'Watch the film in the report. Each habit alone causes no trouble, only all of them together.' };
      add(why === 'back' && r.loadedAgain ? 'minor' : h.level, h.stuck, p.name, goal, `at ${say1(r)}`, h.fix, asPersona('web', p.habits, r.proof, why && [why]));
    }
    for (const x of problems) { const [level, title, , fix] = NOTICED[x.id]; add(level, title, p.name, goal, x.detail, fix, noticed('web', p.habits, x, sentences(goal))); }
    cell.notes = [...new Set(problems.map((x) => NOTICED[x.id][2]))];
    if (!cell.notes.length) delete cell.notes;
    return cell;
  };
  const jobs = people.flatMap((p, i) => goals.map((g, j) => ({ p, i, g, j })));
  let done = 0;
  await pool(jobs, together, async ({ p, i, g, j }) => { say(`${p.name}: ${g.name}`, done, jobs.length); table[i].results[j] = await attempt(p, table[i], g); done++; });
  // Pictures of tries that were only made to compare are not needed any more.
  const fs = require('fs'), path = require('path');
  for (const f of fs.readdirSync(shotDir).filter((x) => /^try-\d+\./.test(x))) fs.rmSync(path.join(shotDir, f));

  const cells = table.flatMap((t) => t.results), reached = cells.filter((c) => c.state === 'reached').length, tried = cells.filter((c) => c.state !== 'skipped').length;
  if (!tried) return { none: `Nobody could try a goal. ${some([...new Set(cells.map((c) => c.why))], 1)}` };
  const issues = found.map((f) => issue('personas', f.level, f.title, `${f.who.join(' and ')}, "${f.goal}", ${f.detail}`, f.fix, f.proof));
  const left = own.length - goals.length;
  return { issues, table: { goals: goals.map((g) => g.name), auto, people: table }, note: `${reached} of ${tried} tries reached the goal${auto ? '. No journeys were written, so they looked for pages of the menu' : ''}${left > 0 ? `. ${left} more ${left === 1 ? 'journey was' : 'journeys were'} not tried` : ''}` };
}

module.exports = { tryPersonas, NOTICED, asPersona, noticed, sentences };
