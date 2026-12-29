// What the pipeline tells people: in the pull request, in the message after a night, and on the page of the run. One text for all three.
const { pathOf } = require('./memory');

const HELP = 'https://github.com/Monishraj50/find-prove-fix#in-a-pipeline-on-github';
const LEVELS = ['critical', 'major', 'minor'], big = (s) => s[0].toUpperCase() + s.slice(1);
const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
/** "a, b and 2 more pages" */
const some = (list, unit, n = 3) => { const shown = list.slice(0, n), left = list.length - shown.length; return left ? `${shown.join(', ')} and ${many(left, `more ${unit}`)}` : [shown.slice(0, -1).join(', '), shown.at(-1)].filter(Boolean).join(' and '); };
// Words of the tested product must not become anything else here: no links, no pictures, and no "@name" that calls somebody.
const code = (text) => `\`${String(text ?? '').replace(/[`\s]+/g, ' ').trim().slice(0, 160)}\``;
const plain = (text) => String(text ?? '').replace(/\s+/g, ' ').replace(/[\\`*_{}[\]<>|~]/g, (c) => `\\${c}`).replace(/([@#])(?=\w)/g, '$1\u200b');
const day = (iso) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short', timeZone: 'UTC' }).replace(' at ', ', ');
const time = (ms) => (ms < 90000 ? many(Math.max(1, Math.round(ms / 1000)), 'second') : many(Math.round(ms / 60000), 'minute'));

const nameOf = (i) => `${i.method}|${i.severity}|${i.title}`;
/** The same problem in several places is one problem. A list of the comparison has one entry for each place, and a list of problems has them in "where". */
const grouped = (list) => [...Map.groupBy(list, nameOf).values()].map((l) => ({ ...l[0], places: l.flatMap((i) => i.where || [{ page: i.page, detail: i.detail }]) })).sort((a, b) => LEVELS.indexOf(a.severity) - LEVELS.indexOf(b.severity));

/**
 * p: the plan. result: what run.js wrote. r: the report, if there is one. link: where the report is.
 * Returns { title, text, all }. all: every problem in short, for the page of the run.
 */
function message(p, result, r, { link } = {}) {
  const c = r?.comparison, stops = grouped(result.stops || []), added = grouped(c?.added || []), fixed = grouped(c?.fixed || []), kind = p.onlyNew ? 'new problem' : 'problem', change = p.when === 'change';
  const title = !r ? `${p.name} could not be tested`
    : !result.reached ? `${p.name} could not be opened`
      : p.accept ? 'This result is the new standard'
        : result.code === 0 && stops.length ? `Still open: ${many(stops.length, 'problem')} in ${p.name}`
          : stops.length ? (change ? `${many(stops.length, kind)} ${stops.length === 1 ? 'stops' : 'stop'} this change` : `${many(stops.length, kind)} in ${p.name}`)
            : result.code ? 'A test could not run'
              : result.first ? `First test of ${p.name}`
                : added.length ? `${many(added.length, 'new problem')}, but nothing that stops ${change ? 'this change' : 'a release'}` : change ? 'No new problems in this change' : `No new problems in ${p.name}`;
  const left = p.without.length && `GitHub gives no passwords to this change, because it comes from outside. So this was left out: ${p.without.join(', ')}.`;
  if (!r) return { title, all: '', text: [`**${plain(result.why || 'The test ended without a result')}**`, `[See what happened](${p.run})`].join('\n\n') };

  const web = r.kind === 'web', count = (list) => LEVELS.map((l) => [l, list.filter((i) => i.severity === l).length]).filter(([, n]) => n).map(([l, n]) => `${n} ${l}`).join(', ');
  const first = result.first && !stops.length && p.onlyNew && `There was no earlier test to compare with, so nothing counts as new. ${change ? `Once ${plain(p.branch)} is tested, changes are compared with it.` : 'The next tests are compared with this one.'}`;
  const points = r.score === null ? 'No test gave a result, so there are no points.' : `**${r.score} of 100 points, grade ${r.grade}.**${(c?.previousScore ?? null) === null ? '' : c.previousScore === r.score ? ' As before.' : ` Before: ${c.previousScore}.`}`;
  const facts = [`${p.quick ? 'Quick' : 'Full'} test of ${web && !r.onlyApi ? many(r.pagesTested, 'page') : plain(r.target)} in ${time(r.durationMs)}`, p.sha && `commit ${p.sha.slice(0, 7)}`, c && `compared with the ${change ? `test of ${plain(p.branch)}` : 'last good test'} on ${day(c.previousRun)}`].filter(Boolean).join(', '), end = `<sub>${facts}. [This run](${p.run})</sub>`;
  if (!p.shared) return { title, all: '', text: [points, c && `New: ${count(added) || 'nothing'}. Fixed: ${count(fixed) || 'nothing'}.`, `All problems: ${count(r.problems) || 'none'}.`, first, left, 'This repository is public, so everybody can read this. That is why it has only numbers. To see the problems, run the same test on your own computer. If they are no secret, add `share-report: yes` to the workflow file.', end].filter(Boolean).join('\n\n') };

  const known = new Map(r.problems.map((x) => [nameOf(x), x])), place = (page) => (web ? code(pathOf(page)) : plain(r.pages.find((x) => x.url === page)?.title || page));
  const where = (i) => (r.kind === 'code' || known.get(nameOf(i))?.whole ? '' : ` on ${some([...new Set(i.places.map((x) => x.page))].map(place), web ? 'page' : 'screen')}`);
  const long = (i) => [`- **${big(i.severity)}: ${plain(i.title)}**${where(i)}${i.was ? `, was ${i.was} before` : ''}`, i.places[0].detail && code(i.places[0].detail), known.get(nameOf(i))?.fix && plain(known.get(nameOf(i)).fix)].filter(Boolean).join('  \n  ');
  const short = (i) => `- ${big(i.severity)}: ${plain(i.title)}${where(i)}`, gone = (i) => { const which = [...new Set(i.places.map((x) => x.detail).filter(Boolean))].map(code); return `${short(i)}${which.length ? `: ${some(which, 'place')}` : ''}`; }, list = (name, l, line) => l.length && `### ${name}\n${l.slice(0, 10).map(line).join('\n')}${l.length > 10 ? `\n- ${l.length - 10} more are in the report` : ''}`;
  const looks = (c?.visual || []).filter((v) => !v.fine || p.main), old = r.problems.filter((x) => x.severity !== 'info' && !added.some((i) => nameOf(i) === nameOf(x))), all = grouped(r.problems.filter((x) => x.severity !== 'info')), hard = stops.filter((s) => !added.some((i) => nameOf(i) === nameOf(s)));
  // When only some of the new problems stop the change, they stand apart, so that nobody has to look for them.
  const must = added.filter((i) => stops.some((s) => nameOf(s) === nameOf(i))), also = added.filter((i) => !must.includes(i)), news = must.length && also.length ? [list('Must be repaired', must, long), list('Also new', also, long)] : [list('New', added, long)];
  return {
    title,
    text: [
      points, link ? `[**Open the report**](${link}) with a picture and the steps for every problem. GitHub keeps it for ${many(p.days, 'day')}.` : 'The report could not be kept with this run. Maybe the storage of your GitHub account is full.',
      p.accept && stops.length && `${many(stops.length, 'problem')} ${stops.length === 1 ? 'counts' : 'count'} as known from now on, because somebody started this test with that wish.`,
      result.ended && `${code(p.start)} ended during the test, so some pages could not be opened. [Its last words](${p.run})`,
      first, left, ...(p.onlyNew && result.reached ? news : [list('Problems', hard, long), ...(p.onlyNew ? [] : news)]), list('Fixed', fixed, gone),
      looks.length && `### Looks different\n${some(looks.map((v) => `${place(v.url)}${web ? ` (${v.screen})` : ''}`), 'picture', 8)}. The report shows before and after.`,
      result.gaps?.length && `### Could not be tested\nThis ran last time, so the result is not complete.\n${result.gaps.map((g) => `- ${plain(g.name)}: ${plain(g.note)}`).join('\n')}`,
      p.onlyNew && old.length && `Still there from before: ${count(old)}. They stop nothing.`,
      result.code === 2 && `Is something meant to be like this? [This is how to let it pass](${HELP}).`, end,
    ].filter(Boolean).join('\n\n'),
    all: all.length ? `<details><summary>All problems: ${count(r.problems)}</summary>\n\n${all.slice(0, 150).map(short).join('\n')}\n\n</details>` : '',
  };
}
module.exports = { message, grouped, many };
