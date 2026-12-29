// Takes the place of the server in the prototype: plays recorded runs of the real tool.
// methods.js, scoring.js and fine.js are the real ones. So choosing fewer tests, or marking something as fine, gives the grade that the real tool would give.
window.QA_API = (function () {
  'use strict';
  const { info, runs, texts, proofs, choose, counts, summarize, applyFine, fineEntry, targetOf } = window.QA_SAMPLE;
  const copy = (x) => JSON.parse(JSON.stringify(x)), done = new Map(runs.map((r) => [r.id, r.report])), jobs = new Map();
  const fine = new Map(), looks = new Set(); // what was marked as fine for each target, and the new looks that were approved
  const key = (r) => (r.product ? `name ${r.product}` : r.app?.Identifier || r.folder || r.target), short = (address) => address.trim().replace(/^https?:\/\//, '').replace(/\/$/, ''), look = (r, v) => `${key(r)}|${v.url}|${v.screen}`;
  const grade = (r) => Object.assign(r, summarize(r.pages, r.methods), r.opened === false && { score: 0, grade: 'F', next: undefined });
  let count = 0;
  // The pictures of the proofs are in this file as text. Each one gets a short address, because several problems show the same one.
  const address = (data) => URL.createObjectURL(new Blob([Uint8Array.from(atob(data.split(',')[1]), (c) => c.charCodeAt(0))], { type: data.slice(5, data.indexOf(';')) })), at = new Map(Object.entries(proofs).map(([name, data]) => [name, address(data)]));
  for (const { report } of runs) for (const p of report.proofs || []) if (p.picture) p.picture = at.get(p.picture);

  /** What the real tool would report with these settings. */
  function only(recorded, s) {
    const r = copy(recorded), web = r.kind === 'web', chosen = choose(r.kind, s);
    const off = new Set(web ? [...info.screens, ...info.browsers].filter((x) => ![...s.devices, ...s.browsers].includes(x.id)).map((x) => x.name) : []), away = new Set((r.personas?.people || []).filter((p) => !s.personas.includes(p.id)).map((p) => p.name));
    r.methods = r.methods.map((m, i) => ({ ...m, ran: chosen.get(m.id).on && recorded.methods[i].ran, blocked: chosen.get(m.id).on && m.blocked, note: chosen.get(m.id).on ? m.note : chosen.get(m.id).note }));
    const none = (id, note) => { const m = r.methods.find((x) => x.id === id); if (m?.ran) Object.assign(m, { ran: false, note }); };
    if (web && info.screens.slice(1).every((d) => off.has(d.name))) none('phones', 'No phone or tablet was chosen');
    if (web && info.browsers.every((b) => off.has(b.name))) none('browsers', 'No other browser was chosen');
    if (r.personas && away.size === r.personas.people.length) none('personas', 'No persona was chosen');
    const on = (id) => r.methods.find((m) => m.id === id)?.ran;

    if (r.kind === 'android' && !s.phone) { // only the app file
      r.pages = r.pages.slice(0, 1); r.pages[0].issues = r.pages[0].issues.filter((i) => !i.device); r.pages[0].screenshots = {}; r.devices = [];
      for (const part of ['startTime', 'frames', 'memory', 'seed', 'again']) delete r[part];
    }
    if (web && s.maxPages) r.pages = r.pages.slice(0, s.maxPages);
    for (const p of r.pages) {
      p.issues = p.issues.filter((i) => on(i.method) && !off.has(i.device));
      if (away.size) p.issues = p.issues.flatMap((i) => { // "Older person and Blind person, …": without those who did not take part
        const end = i.method === 'personas' ? i.detail.indexOf(', "') : -1, who = end < 0 ? [] : i.detail.slice(0, end).split(' and '), left = who.filter((n) => !away.has(n));
        return !who.length || left.length === who.length ? [i] : left.length ? [{ ...i, detail: left.join(' and ') + i.detail.slice(end) }] : [];
      });
      if (s.again === false) for (const i of p.issues) { delete i.once; delete i.twice; delete i.rare; }
      if (!on('clicking')) p.actions = [];
      if (web) for (const screen of Object.keys(p.screenshots)) if (screen !== 'desktop' && (!on(['firefox', 'webkit'].includes(screen) ? 'browsers' : 'phones') || off.has([...info.screens, ...info.browsers].find((x) => x.id === screen)?.name))) delete p.screenshots[screen];
    }
    if (web) { r.devices = r.devices.filter((d) => !off.has(d)); if (r.browsers) r.browsers = r.browsers.filter((b) => !off.has(b)); r.pagesTested = r.pages.length; }
    if (r.personas) r.personas.people = r.personas.people.filter((p) => !away.has(p.name));
    for (const [part, id] of [['flows', 'journeys'], ['personas', 'personas'], ['load', 'load'], ['stress', 'stress'], ['comparison', 'regression']]) if (!on(id)) delete r[part];
    if (r.runs && !on('owntests')) r.runs = [];
    if (r.again?.checked) { const left = (which) => new Set(r.pages.flatMap((p) => p.issues.filter(which).map((i) => `${i.method}|${i.title}`))).size; r.again.checked = Math.min(r.again.checked, left((i) => i.twice || i.rare || i.once)); r.again.once = Math.min(r.again.once, left((i) => i.once)); }
    if (s.again === false) { delete r.again; for (const x of [...(r.flows || []), ...(r.runs || []), r.login].filter(Boolean)) delete x.again; }

    applyFine(r, fine.get(targetOf(r)));
    if (r.comparison) {
      const c = r.comparison, number = (x) => x.methods.filter((m) => m.ran && m.id !== 'regression').length, there = new Set(r.pages.flatMap((p) => p.issues.filter(counts).map((i) => `${i.method}|${i.title}`)));
      if (number(r) < 0.8 * number(recorded)) { c.previousScore = null; r.history = []; } // points of other tests say nothing, as in compare.js
      c.added = c.added.filter((i) => there.has(`${i.method}|${i.title}`));
      c.fixed = c.fixed.filter((i) => !i.method || on(i.method));
      c.visual = c.visual.filter((v) => !looks.has(look(r, v)) && r.pages.some((p) => p.url === v.url && (v.screen === 'desktop' || p.screenshots[v.screen])));
    }
    const all = s.again !== false && !off.size && !away.size && r.pages.length === recorded.pages.length && r.methods.every((m, i) => m.ran === recorded.methods[i].ran);
    return Object.assign(grade(r), { quick: !!s.quick, durationMs: all ? r.durationMs : 0 });
  }
  /** A decision about a report changes it at once, as in the real tool. */
  const change = (id, to) => { const r = copy(done.get(id)); to(r); done.set(id, grade(r)); return r; };
  const used = runs.filter((r) => r.group === 'app' && r.report.devices.length).sort((a, b) => a.report.score - b.report.score); // apps that were recorded on a phone, the one with the most problems first
  const targets = (group) => [...new Set([...used, ...runs].filter((r) => r.group === group).map((r) => r.report.target))];

  return {
    samples: { web: targets('web'), app: targets('app'), code: targets('code'), texts },
    methods: async () => info,
    phones: async () => ({ phones: used.filter((r, i) => used.findIndex((x) => x.report.devices[0] === r.report.devices[0]) === i).map((r) => ({ serial: r.id, name: 'a recorded phone', state: 'device' })), why: 'A prototype cannot reach a phone. The real tool finds phones that are connected with a cable.' }),
    running: async () => [],
    async start(s) {
      const run = runs.filter((r) => r.group === s.kind && short(r.report.target) === short(s.target)).at(-1);
      if (!run) throw new Error(`This prototype only shows recorded tests of ${targets(s.kind).join(' and ')}. The real tool tests anything you enter here`);
      if (s.phone && !used.includes(run)) throw new Error(`Only ${used.map((r) => r.report.target).join(' and ')} were recorded on a phone. For ${s.target}, choose "Only the app file"`);
      const report = only(run.report, s), on = (id) => report.methods.some((m) => m.id === id && m.ran), id = `new${++count}`;
      const steps = run.events.filter((e) => (e.phase !== 'again' || s.again !== false) && (!e.tests?.length || e.tests.some(on)) && (e.picture ? !!run.report.pages[e.picture[0]]?.screenshots[e.picture[1]] : true) && (s.phone || e.phase !== 'phone'));
      report.startedAt = new Date().toISOString();
      jobs.set(id, { kind: s.kind, steps, report, picture: ([page, screen]) => run.report.pages[page].screenshots[screen] });
      const written = Object.entries({ login: 'Log in first', flows: 'User journeys', api: 'API', openapi: 'API', ownPersonas: 'Personas' }).filter(([k]) => s[k]?.trim() && s[k].trim() !== (texts[s.kind]?.[k] || '').trim()).map(([, name]) => `"${name}"`);
      return { id, note: written.length ? `What you wrote under ${[...new Set(written)].join(' and ')} is not used here. The prototype plays a recorded test.` : '' };
    },
    async stop(id) { const job = jobs.get(id); clearInterval(job.timer); job.tell({ phase: 'stopped', message: 'The test was stopped' }); },
    watch(id, tell) {
      const job = jobs.get(id);
      if (!job) { tell({ phase: 'error', message: 'This test is over' }); return () => {}; }
      const { steps, report } = job, ticks = Math.min(90, steps.length);
      let n = 0;
      job.tell = tell;
      tell({ phase: 'start', message: 'Starting', percent: 0, kind: job.kind, name: report.target, plan: report.methods.filter((m) => m.ran).map((m) => m.id) });
      job.timer = setInterval(() => {
        if (++n > ticks) { clearInterval(job.timer); done.set(id, report); jobs.delete(id); tell({ phase: 'done', message: 'The report is ready', percent: 100 }); return; }
        const at = (x) => Math.floor((x * steps.length) / ticks);
        for (const e of steps.slice(at(n - 1), at(n))) tell({ ...e, percent: Math.floor((99 * n) / ticks), ...(e.picture && { picture: job.picture(e.picture) }) });
      }, 110);
      return () => clearInterval(job.timer);
    },
    reports: async () => [...done].map(([id, r]) => ({ id, kind: r.kind, onlyApi: r.onlyApi, target: r.target, product: r.product, key: key(r), startedAt: r.startedAt, score: r.score, grade: r.grade, totals: r.totals, quick: r.quick, held: r.methods.filter((m) => m.blocked && !m.ran).length, ran: r.methods.filter((m) => m.ran && m.id !== 'regression').map((m) => m.id), picture: window.QAView.cover(r) })).sort((a, b) => b.startedAt.localeCompare(a.startedAt)),
    async report(id) { if (!done.has(id)) throw new Error('This report does not exist'); return done.get(id); },
    async remove(id) { done.delete(id); },
    fine: async (id, what) => change(id, (r) => { const entry = fineEntry(r, what); if (!entry) throw new Error('This problem is not in the report'); const t = targetOf(r); fine.set(t, [...(fine.get(t) || []), entry]); applyFine(r, fine.get(t)); }),
    unfine: async (id, entry) => change(id, (r) => { const t = targetOf(r); fine.set(t, (fine.get(t) || []).filter((e) => e.id !== entry)); applyFine(r, fine.get(t)); }),
    look: async (id, { url, screen, undo }) => change(id, (r) => { for (const v of r.comparison.visual) if (!url || (v.url === url && v.screen === screen)) { if (undo) delete v.fine; else v.fine = true; looks[undo ? 'delete' : 'add'](look(r, v)); } }),
    folder: () => '', downloads: () => [],
  };
}());
