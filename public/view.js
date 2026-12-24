// Draws a report from its data. The same file is used by the report pages (in Node.js), the dashboard and the prototype.
(function (root) {
  'use strict';
  const SEV = ['critical', 'major', 'minor', 'info'], NAME = { critical: 'Critical', major: 'Major', minor: 'Minor', info: 'Note', ok: 'Fine' }, WHAT = { web: 'site', android: 'app', ios: 'app', code: 'project' };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const many = (n, one, more = `${one}s`) => `${Number(n).toLocaleString('en')} ${n === 1 ? one : more}`;
  // Every level has its own shape, so that nobody depends on the color.
  const SHAPE = { critical: 'M5 0h6l5 5v6l-5 5H5l-5-5V5z', major: 'M8 1l8 14H0z', minor: 'M8 0l8 8-8 8-8-8z', info: 'M8 1a7 7 0 1 1 0 14A7 7 0 0 1 8 1z', ok: 'M6.2 14.2.6 8.6l2.2-2.2 3.4 3.4 7-7 2.2 2.2z' };
  const mark = (s) => `<svg class="mark ${s}" viewBox="0 0 16 16" aria-hidden="true"><path d="${SHAPE[s]}"/></svg>`;
  const time = (ms) => (ms < 1000 ? 'under a second' : ms < 60000 ? many(Math.round(ms / 1000), 'second') : `${Math.floor(ms / 60000)} min ${Math.round((ms % 60000) / 1000)} s`);
  const when = (iso) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short' });
  const size = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : n >= 1000 ? `${Math.round(n / 1000)} KB` : `${n} bytes`), sec = (ms) => (ms < 100 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`);
  const names = (list) => list.join(', ').replace(/, ([^,]*)$/, ' and $1');

  function headline(r) {
    const n = r.totals;
    if (r.opened === false) return `The ${WHAT[r.kind]} ${r.kind === 'web' ? 'could not be opened' : 'does not start'}`;
    if (n.critical) return `${many(n.critical, 'critical problem')} to fix before anything else`;
    if (n.major) return `No critical problem, but ${many(n.major, 'major one')}`;
    return n.minor ? `In good shape, with ${many(n.minor, 'small thing')} to improve` : 'No problems found';
  }
  /** The worst problem of each test decides its color. */
  const worst = (r, id) => SEV.slice(0, 3).find((s) => r.problems.some((p) => p.method === id && p.severity === s)) || 'ok';

  /** Values over a few steps. Drawn at the real width, so that the texts stay readable on a phone. */
  function chart({ points, unit = '', limit, top }, width = 560) {
    const h = 230, left = 52, right = 64, high = 14, low = h - 44, max = top || nice(Math.max(...points.map((p) => p.y), limit ? limit.y * 1.05 : 0) || 1);
    const x = (i) => left + (i * (width - left - right)) / Math.max(points.length - 1, 1), y = (v) => low - ((low - high) * v) / max, last = points.length - 1, every = Math.ceil(points.length / Math.max(2, Math.floor((width - left - right) / 76)));
    return `<svg viewBox="0 0 ${width} ${h}" height="${h}" role="img" tabindex="0" aria-label="${esc(points.map((p) => `${p.x}: ${p.y} ${unit}`).join(', '))}">${[0, 0.5, 1].map((f) => `<line x1="${left}" x2="${width - right}" y1="${y(max * f)}" y2="${y(max * f)}"/><text x="${left - 8}" y="${y(max * f) + 4}" text-anchor="end">${(max * f).toLocaleString('en')}</text>`).join('')}
${limit && limit.y <= max ? `<line class="limit" x1="${left}" x2="${width - right}" y1="${y(limit.y)}" y2="${y(limit.y)}"/><text x="${left + 4}" y="${y(limit.y) - 6}">${esc(limit.name)}</text>` : ''}
${points.map((p, i) => (i % every && i !== last ? '' : `<text x="${x(i)}" y="${low + 22}" text-anchor="middle">${esc(p.x)}</text>`)).join('')}
<path d="M${points.map((p, i) => `${x(i).toFixed(1)} ${y(p.y).toFixed(1)}`).join('L')}"/>${points.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.y)}" r="${i === last ? 5 : 4}"/>`).join('')}<text class="end" x="${x(last) + 10}" y="${y(points[last].y) + 4}">${points[last].y.toLocaleString('en')}${unit ? ` ${esc(unit)}` : ''}</text></svg>`;
  }
  const nice = (v) => { const p = 10 ** Math.floor(Math.log10(v)); return [1, 1.2, 1.6, 2, 2.4, 3, 4, 5, 6, 8, 10].map((k) => k * p).find((k) => k >= v); };
  const figure = (data) => `<div class="chart" data-chart="${esc(JSON.stringify(data))}">${chart(data)}</div>`;
  const table = (heads, rows, cls = '') => `<div class="scroll"><table class="${cls}"><thead><tr>${heads.map((h) => `<th${h[0] === '#' ? ' class="n"' : ''}>${esc(h.replace('#', ''))}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td${heads[i][0] === '#' ? ' class="n"' : ''}${/^stack/.test(cls) && i ? ` data-l="${esc(heads[i].replace('#', ''))}:"` : ''}>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;

  /** base: where the pictures are. links: extra buttons for the dashboard. */
  function render(report, { base = '', actions = '' } = {}) {
    // The first test of a target has nothing to be compared with.
    const r = { ...report, methods: report.methods.map((m) => (m.id === 'regression' && !report.comparison ? { ...m, ran: false } : m)) };
    const file = (f) => esc(/^(data|blob):/.test(f) ? f : base + f), method = new Map(r.methods.map((m) => [m.id, m])), place = new Map(r.pages.map((p, i) => [p.url, i + 1])), ran = r.methods.filter((m) => m.ran);
    const origin = (() => { try { return new URL(r.finalUrl || r.target).origin; } catch { return ''; } })(), short = (u) => (origin && u.startsWith(origin) ? u.slice(origin.length) || '/' : u);
    const title = (u) => { const p = r.pages[place.get(u) - 1], t = r.kind !== 'web' && p?.title; return !t ? short(u) : r.pages.some((x) => x !== p && x.title === t) ? `${t}, ${u}` : t; }; // people know a screen by its title, not by its name in the code
    const spot = (w) => (r.kind === 'web' || place.get(w.page) > 1 ? `<a href="#page-${place.get(w.page)}">${esc(title(w.page))}</a>${w.device ? ` <span class="soft">${esc(w.device)}</span>` : ''} ` : '');

    const board = Object.entries(r.groups).map(([g, title]) => {
      const list = r.methods.filter((m) => m.group === g);
      return list.length ? `<section><h2>${esc(title)}</h2><ul>${list.map((m) => { const w = worst(r, m.id); return !m.ran ? `<li class="off"><span></span><span>${esc(m.name)}</span><em>not run</em></li>` : m.id === 'regression' ? `<li class="wide">${mark(r.comparison.added.length ? 'major' : 'ok')}<a href="#changes">${esc(m.name)}</a><em>${r.comparison.added.length} new, ${r.comparison.fixed.length} fixed</em></li>` : `<li class="${w}">${mark(w)}<a href="#fix" data-method="${m.id}">${esc(m.name)}</a><span class="meter"><i style="width:${m.score}%"></i></span><b>${m.score}</b></li>`; }).join('')}</ul></section>` : '';
    }).join('');

    const problems = r.problems.map((p) => {
      const same = new Set(p.where.map((w) => w.detail)).size === 1, spots = p.where.filter((w, i, all) => all.findIndex((x) => x.page === w.page && x.detail === w.detail && x.device === w.device) === i);
      const line = (w) => `<li class="wrap">${p.whole || r.onlyApi ? '' : spot(w)}${same ? '' : esc(w.detail)}</li>`, list = (p.whole || r.onlyApi) && same ? [] : spots;
      return `<li class="problem" data-s="${p.severity}" data-m="${p.method}"><span class="sev">${mark(p.severity)}${NAME[p.severity]}</span><div><h3>${esc(p.title)}</h3><p class="soft small">${esc(method.get(p.method)?.name)}${p.pages > 1 ? `, on ${many(p.pages, r.kind === 'web' ? 'page' : 'screen')}` : ''}</p>${same && p.where[0].detail ? `<p class="wrap">${esc(p.where[0].detail)}</p>` : ''}
${list.length ? `<ul class="small">${list.slice(0, 3).map(line).join('')}</ul>${list.length > 3 ? `<details class="small"><summary>${many(list.length - 3, 'more place')}</summary><ul>${list.slice(3).map(line).join('')}</ul></details>` : ''}` : ''}</div><p class="how">${esc(p.fix)}</p></li>`;
    }).join('');
    const used = r.methods.filter((m) => r.problems.some((p) => p.method === m.id)), all = r.problems.length;

    const count = (p) => SEV.slice(0, 3).map((s) => [s, new Set(p.issues.filter((i) => i.severity === s && !i.site).map((i) => i.title)).size]).filter(([, n]) => n).map(([s, n]) => `<li>${mark(s)}${n} ${NAME[s].toLowerCase()}</li>`).join('') || `<li>${mark('ok')}No problem on this ${r.kind === 'web' ? 'page' : 'screen'}</li>`;
    const pictures = (p) => Object.entries(p.screenshots || {}), looks = r.pages.filter((p) => (r.kind === 'web' && !r.onlyApi) || pictures(p).length);
    const pages = looks.map((p) => {
      const [first, ...others] = pictures(p), m = p.metrics || {}, facts = [p.status && r.kind === 'web' && `HTTP ${p.status}`, m.lcp && `main content after ${sec(m.lcp)}`, m.bytes && size(m.bytes), m.requests && many(m.requests, 'file')].filter(Boolean);
      return `<article class="page${r.kind === 'web' ? '' : ' phone'}${first ? '' : ' bare'}" id="page-${place.get(p.url)}">${first ? `<a href="${file(first[1])}"><img class="shot" src="${file(first[1])}" alt="${esc(p.title || p.url)}, ${esc(first[0])}" loading="lazy"></a>` : ''}<div><h3>${esc(p.title || short(p.url))}</h3><p class="soft wrap small">${esc(short(p.url))}${facts.length ? ` · ${facts.join(' · ')}` : ''}</p><ul class="counts small" style="margin-top:8px">${count(p)}</ul>
${others.length ? `<div class="shots">${others.map(([k, f]) => `<figure><a href="${file(f)}"><img src="${file(f)}" alt="${esc(p.title || p.url)}, ${esc(k)}" loading="lazy"></a><figcaption>${esc(k)}</figcaption></figure>`).join('')}</div>` : ''}${p.actions?.length ? `<details class="small"><summary>${many(p.actions.length, 'control')} on this ${r.kind === 'web' ? 'page' : 'screen'}</summary><ul class="chips">${p.actions.map((a) => `<li>${esc(a.label)}: ${esc(a.result)}</li>`).join('')}</ul></details>` : ''}</div></article>`;
    }).join('');

    const film = (f, name) => (f.video ? `<video src="${file(f.video)}" controls preload="none"${f.screenshot ? ` poster="${file(f.screenshot)}"` : ''} aria-label="Video of ${esc(name)}"></video>` : f.screenshot ? `<img src="${file(f.screenshot)}" alt="Last screen of ${esc(name)}" loading="lazy">` : '');
    const flows = [r.login && { ...r.login, name: 'Login steps' }, ...(r.flows || [])].filter(Boolean).map((f) => `<article><h3>${mark(f.passed ? 'ok' : 'critical')}${esc(f.name)}: ${f.passed ? 'passed' : 'failed'}</h3><ol class="steps">${f.steps.map((s) => `<li>${mark(s.ok ? 'ok' : 'critical')}<span class="wrap">${esc(s.step)}</span><time>${sec(s.ms)}</time></li>`).join('')}</ol>${f.passed ? '' : `<p class="wrap" style="padding:10px 0">${esc(f.error)}</p>`}${film(f, f.name)}</article>`).join('');
    // Who reached which goal. Under the table: every place where somebody was stuck, with the film.
    const who = r.personas, tries = who ? who.people.flatMap((p) => p.results.filter(Boolean).map((x) => ({ ...x, who: p }))) : [], stuck = tries.filter((x) => x.state === 'stuck'), done = tries.filter((x) => x.state !== 'skipped');
    const try1 = (x) => (!x ? '' : `<div class="try">${x.state === 'skipped' ? `<i></i><span class="soft">Not tried<small>${esc(x.why)}</small></span>` : `${mark(x.state === 'stuck' ? 'major' : x.again || x.notes ? 'minor' : 'ok')}<span>${x.state === 'stuck' ? 'Got stuck' : 'Reached'}<small>${esc([x.state === 'stuck' && `At "${x.at}"`, x.again && 'Only one of two tries worked', ...(x.notes || []), x.state === 'reached' && `${x.keys ? many(x.keys, 'key press', 'key presses') : many(x.actions, 'step')}, ${sec(x.ms)}`].filter(Boolean).join('. '))}</small></span>`}</div>`);
    const people = who && `${table(['Person', ...who.goals], who.people.map((p) => [`<b>${esc(p.name)}</b><br><span class="soft small">${esc(p.habits.join(', '))}</span>`, ...who.goals.map((g, i) => try1(p.results[i]))]), 'stack people')}${stuck.length ? `<h3 class="sub" style="margin-top:30px">Where they got stuck</h3><div class="two">${stuck.map((x) => `<article><h3>${mark('major')}${esc(x.who.name)}: ${esc(x.goal)}</h3><p class="wrap">At "${esc(x.at)}": ${esc(x.why)}</p>${x.reason ? `<p class="soft small">The reason is: ${esc(x.reason)}. Without it, the goal is reached.</p>` : ''}${film(x, `${x.who.name}, ${x.goal}`)}</article>`).join('')}</div>` : ''}`;
    const l = r.load, s = r.stress, c = r.comparison, runs = r.runs || [], parts = Object.entries(r.parts || {}).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 8), most = parts[0]?.[1];
    const numbers = [
      l && `<article><h3>${many(l.users, 'visitor')} at the same time</h3><dl class="facts"><div><dt>Requests per second</dt><dd>${l.perSecond}</dd></div><div><dt>Half are faster than</dt><dd>${l.p50} ms</dd></div><div><dt>19 of 20 are faster than</dt><dd>${l.p95} ms</dd></div><div><dt>Failed</dt><dd>${l.errors} of ${l.requests.toLocaleString('en')}</dd></div></dl></article>`,
      s && s.steps.length > 1 && `<article><h3>${s.broke ? `Fine with up to ${many(s.limit, 'visitor')}` : `No limit found up to ${many(s.limit, 'visitor')}`}</h3><p class="soft small">Waiting time in milliseconds that 19 of 20 requests stay under, by number of visitors</p>${figure({ unit: 'ms', points: s.steps.map((x) => ({ x: x.users, y: x.p95, more: `${x.failed}% failed` })), limit: { y: 2000, name: 'Good: up to 2,000 ms' } })}<details class="small"><summary>Numbers</summary>${table(['#Visitors', '#Half under, ms', '#19 of 20 under, ms', '#Per second', '#Failed'], s.steps.map((x) => [x.users, x.p50, x.p95, x.perSecond, `${x.failed}%`]))}</details><p>${s.recovered ? `Recovered by itself after a sudden peak of ${s.peak} visitors.` : `Did not recover by itself after a sudden peak of ${s.peak} visitors.`}</p></article>`,
    ].filter(Boolean).join('');
    const app = r.app && `<dl class="facts">${Object.entries(r.app).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}${r.startTime?.cold ? `<div><dt>Start time</dt><dd>${sec(r.startTime.cold)}</dd></div>` : ''}${r.memory ? `<div><dt>Memory</dt><dd>${r.memory.after.mb} MB</dd></div>` : ''}</dl>${most ? `<div class="two" style="margin-top:30px"><div><h3>What takes space</h3><ul class="bars">${parts.map(([k, v]) => `<li><span>${esc(k)}</span><i style="width:${Math.max(1, (100 * v) / most)}%"></i><b>${size(v)}</b></li>`).join('')}</ul></div><div>${r.permissions?.length ? `<h3>${many(r.permissions.length, 'permission')}</h3><ul class="chips">${r.permissions.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}${r.trackers?.length ? `<h3 style="margin-top:22px">Companies that watch users</h3><ul class="chips">${r.trackers.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}</div></div>` : ''}${runs.length ? `<h3 class="sub" style="margin-top:30px">The project's own tests</h3>${table(['Command', 'Result', '#Passed', '#Failed', '#Time'], runs.map((x) => [`<a href="${file(x.file)}">${esc(x.command)}</a>`, `${mark(x.ok ? 'ok' : 'critical')}${x.ok ? 'Passed' : 'Failed'}`, x.passed ?? '', x.failed ?? '', sec(x.ms)]), 'stack')}` : ''}`;
    const item = (level) => (x) => `<li>${mark(level || x.severity)}<span>${esc(x.title)}${place.get(x.page) > 1 || r.kind === 'web' ? ` <span class="soft">${esc(title(x.page))}</span>` : ''}</span></li>`, past = r.history || [];
    const changes = c && `<div class="two"><div><h3>${c.added.length ? `New: ${c.added.length}` : 'Nothing new'}</h3><ul class="changes">${c.added.map(item()).join('')}</ul></div><div><h3>${c.fixed.length ? `Fixed: ${c.fixed.length}` : 'Nothing fixed'}</h3><ul class="changes">${c.fixed.map(item('ok')).join('')}</ul></div></div>
${c.visual.length ? `<h3 class="sub" style="margin-top:30px">${r.kind === 'web' ? 'Pages' : 'Screens'} that look different</h3><div class="looks">${c.visual.map((v) => `<figure><div class="compare"><a href="${file(v.now)}"><img src="${file(v.now)}" alt="Now" loading="lazy"></a><a href="${file(v.diff)}"><img src="${file(v.diff)}" alt="Differences, marked in red" loading="lazy"></a></div><figcaption>${esc(title(v.url))}${r.kind === 'web' ? ` on ${esc(v.screen)}` : ''}: ${v.percent}% changed. Red marks the differences</figcaption></figure>`).join('')}</div>` : ''}${past.length > 1 ? `<h3 class="sub" style="margin-top:30px">Points in the last ${past.length + 1} tests</h3><div style="max-width:640px">${figure({ top: 100, points: [...past, r].map((x) => ({ x: new Date(x.startedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }), y: x.score, more: when(x.startedAt) })) })}</div>` : ''}`;
    const facts = r.onlyApi ? ['API without web pages'] : r.kind === 'web' ? [many(r.pagesTested, 'page'), r.linksChecked && many(r.linksChecked, 'link'), r.browsers?.length > 1 && names(r.browsers)] : r.kind === 'code' ? [many(r.app.Files, 'file')] : [r.app.Format || 'iPhone app', r.app.Size, r.devices[0]];

    const sections = [
      ['fix', 'What to fix', all ? `<div class="head"><h2>What to fix, most urgent first</h2></div><div class="filters" role="group" aria-label="Filter"><button type="button" data-f="" aria-pressed="true">All ${all}</button>${SEV.filter((x) => r.totals[x]).map((x) => `<button type="button" data-f="${x}" aria-pressed="false">${mark(x)}${NAME[x]} ${r.totals[x]}</button>`).join('')}<select id="by-method" aria-label="Test"><option value="">All tests</option>${used.map((m) => `<option value="${m.id}">${esc(m.name)}</option>`).join('')}</select><input id="by-text" type="search" aria-label="Search in the problems" placeholder="Search"></div><ul id="problems">${problems}</ul><p class="none soft" id="no-match" hidden>Nothing matches.</p>` : `<div class="head"><h2>Nothing to fix</h2></div><p>None of the ${ran.length} tests found a problem.</p>`],
      ['app', r.kind === 'code' ? 'Project' : 'App', app && `<div class="head"><h2>${r.kind === 'code' ? 'About the project' : 'About the app'}</h2></div>${app}`],
      ['journeys', 'Journeys', flows && `<div class="head"><h2>${r.flows ? `${r.flows.filter((f) => f.passed).length} of ${many(r.flows.length, 'user journey')} passed` : 'Login'}</h2></div><div class="two">${flows}</div>`],
      ['personas', 'Personas', who && `<div class="head"><h2>${done.filter((x) => x.state === 'reached').length} of ${done.length} tries by different people reached the goal</h2><p class="soft">${who.auto ? 'No journeys were written, so they looked for the main pages. ' : ''}A normal user came first, to compare.</p></div>${people}`],
      ['load', 'Load', numbers && `<div class="head"><h2>Many visitors at once</h2></div><div class="two">${numbers}</div>`],
      ['changes', 'Changes', c && `<div class="head"><h2>Since the last test: ${c.previousScore === r.score ? `still ${r.score}` : `${c.previousScore} to ${r.score}`} points</h2><p class="soft">${when(c.previousRun)}</p></div>${changes}`],
      ['pages', r.kind === 'web' ? 'Pages' : 'Screens', pages && `<div class="head"><h2>${many(looks.length, r.kind === 'web' ? 'page' : 'screen')}</h2></div>${pages}`],
      ['byhand', 'By hand', r.manual?.length && `<div class="head"><h2>What only people can test</h2><p class="soft">Tick off what is done. It is remembered in this browser.</p></div><div class="todo">${r.manual.map((m, i) => `<label><input type="checkbox" id="todo-${i}"><span><b>${esc(m.name)}</b><br>${esc(m.how)}</span></label>`).join('')}</div>`],
      ['tests', 'All tests', `<div class="head"><h2>${ran.length} of ${r.methods.length} tests were run</h2></div>${table(['Test', 'What it checks', 'Result', 'Details'], r.methods.map((m) => [`<b>${esc(m.name)}</b>`, esc(m.about), !m.ran ? '<span class="soft">Not run</span>' : m.id === 'regression' ? `${c.added.length} new, ${c.fixed.length} fixed` : `<span class="short">${mark(worst(r, m.id))}${m.score} of 100</span>`, esc(m.note)]), 'stack')}`],
    ].filter(([, , html]) => html);

    return `<header class="band"><div class="top"><div class="verdict"><p class="soft wrap">Test report for <b>${esc(r.target)}</b></p><h1>${esc(headline(r))}</h1><p class="grade"><b>${r.grade}</b><span><strong>${r.score}</strong>of 100 points</span></p><ul class="counts">${SEV.filter((x) => r.totals[x]).map((x) => `<li>${mark(x)}<b>${r.totals[x]}</b> ${x === 'info' ? (r.totals[x] === 1 ? 'note' : 'notes') : x}</li>`).join('') || `<li>${mark('ok')}Everything passed</li>`}</ul><p class="soft small">${[when(r.startedAt), r.durationMs && time(r.durationMs), ...facts].filter(Boolean).map(esc).join(' · ')}</p>${actions}</div><div class="board" aria-label="Points for each test">${board}</div></div></header>
<nav class="links scroll" aria-label="Parts of the report">${sections.map(([id, name]) => `<a href="#${id}">${name}</a>`).join('')}</nav>
<main>${sections.map(([id, , html]) => `<section class="band" id="${id}"><div>${html}</div></section>`).join('')}</main>
<footer class="band"><p>Made by QA Tester. Automatic tests find many problems, but not all.${r.seed ? ` Random tests used the number ${r.seed}. Use it again to repeat them exactly.` : ''}</p></footer>`;
  }

  /** Brings a drawn report to life: filters, tick boxes and charts. */
  function wire(el, r) {
    const $ = (q) => el.querySelector(q), all = (q) => [...el.querySelectorAll(q)], f = { s: '', m: '', t: '' };
    const apply = () => {
      let n = 0;
      for (const p of all('.problem')) { const ok = (!f.s || p.dataset.s === f.s) && (!f.m || p.dataset.m === f.m) && (!f.t || p.textContent.toLowerCase().includes(f.t)); p.hidden = !ok; n += ok; }
      all('[data-f]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.f === f.s));
      if ($('#no-match')) $('#no-match').hidden = n > 0;
    };
    all('[data-f]').forEach((b) => b.addEventListener('click', () => { f.s = b.dataset.f; apply(); }));
    $('#by-method')?.addEventListener('change', (e) => { f.m = e.target.value; apply(); });
    $('#by-text')?.addEventListener('input', (e) => { f.t = e.target.value.trim().toLowerCase(); apply(); });
    all('[data-method]').forEach((a) => a.addEventListener('click', () => { f.s = ''; f.m = [...$('#by-method').options].some((o) => o.value === a.dataset.method) ? a.dataset.method : ''; $('#by-method').value = f.m; apply(); }));
    const key = `qa-${r?.runId || el.ownerDocument?.title || ''}`;
    let done = {};
    try { done = JSON.parse(localStorage.getItem(key)) || {}; } catch { /* private window: ticks are not remembered */ }
    all('.todo input').forEach((i) => { i.checked = !!done[i.id]; i.addEventListener('change', () => { done[i.id] = i.checked; try { localStorage.setItem(key, JSON.stringify(done)); } catch { /* same */ } }); });
    // Pictures open large in the same page. Without this script they are ordinary links.
    all('a:has(> img)').forEach((a) => a.addEventListener('click', (e) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      const box = document.createElement('dialog'), close = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Close' });
      box.className = 'zoom';
      box.append(close, Object.assign(document.createElement('img'), { src: a.getAttribute('href'), alt: a.firstElementChild.alt }));
      box.addEventListener('click', (x) => { if (x.target.tagName !== 'IMG') box.close(); });
      box.addEventListener('close', () => { box.remove(); a.focus(); });
      el.append(box); box.showModal();
    }));
    for (const box of all('[data-chart]')) {
      const data = JSON.parse(box.dataset.chart), tip = document.createElement('div');
      let at = -1;
      tip.className = 'tip'; tip.hidden = true;
      const show = (i) => {
        const dots = box.querySelectorAll('circle'), p = data.points[i];
        if (!p) { tip.hidden = true; at = -1; return; }
        at = i; tip.hidden = false; tip.replaceChildren(Object.assign(document.createElement('b'), { textContent: `${p.y.toLocaleString('en')} ${data.unit || ''}` }), `${p.x}${p.more ? ` · ${p.more}` : ''}`);
        const a = dots[i].getBoundingClientRect(), b = box.getBoundingClientRect();
        tip.style.left = `${Math.max(0, Math.min(b.width - tip.offsetWidth, a.left - b.left + 14))}px`; tip.style.top = `${Math.max(0, a.top - b.top - tip.offsetHeight - 6)}px`;
      };
      const draw = () => { box.innerHTML = chart(data, Math.max(280, Math.round(box.clientWidth))); box.append(tip); };
      new ResizeObserver(draw).observe(box);
      box.addEventListener('pointermove', (e) => { const xs = [...box.querySelectorAll('circle')].map((c) => Math.abs(c.getBoundingClientRect().left + 5 - e.clientX)); show(xs.indexOf(Math.min(...xs))); });
      box.addEventListener('pointerleave', () => show(-1));
      box.addEventListener('keydown', (e) => { if (/Arrow(Left|Right)/.test(e.key)) { e.preventDefault(); show(Math.max(0, Math.min(data.points.length - 1, at + (e.key === 'ArrowRight' ? 1 : -1)))); } });
    }
  }

  root.QAView = { render, wire, headline, chart, esc, mark, when, time, many, table };
  if (typeof module === 'object' && module.exports) module.exports = root.QAView;
}(typeof window === 'object' ? window : globalThis));
