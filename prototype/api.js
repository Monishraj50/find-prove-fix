// Takes the place of the server in the prototype: plays recorded runs of the real tool.
// `methods` and `scoring` are the real modules, so choosing fewer tests gives the grade the real tool would give.
window.QA_API = (function () {
  'use strict';
  const { info, runs, choose, summarize } = window.QA_SAMPLE;
  const copy = (x) => JSON.parse(JSON.stringify(x)), done = new Map(runs.map((r) => [r.id, r.report])), jobs = new Map();
  // Which part of a run belongs to which test, to show only the steps that were chosen.
  const PART = { crawl: ['functional', 'content', 'speed', 'accessibility', 'keyboard', 'zoom'], clicking: ['clicking', 'forms'], site: ['links', 'errors', 'security', 'seo'], screens: ['phones'], regions: ['languages', 'privacy', 'pwa'] };
  let count = 0;

  function only(recorded, settings) {
    const r = copy(recorded), chosen = choose(r.kind, settings), on = (id) => !!chosen.get(id)?.on && recorded.methods.find((m) => m.id === id).ran;
    r.methods = r.methods.map((m) => ({ ...m, ran: on(m.id), note: chosen.get(m.id).on ? m.note : chosen.get(m.id).note }));
    if (r.kind === 'android' && !settings.phone) { r.pages = r.pages.slice(0, 1); r.pages[0].issues = r.pages[0].issues.filter((i) => !i.device); r.pages[0].screenshots = {}; r.devices = []; for (const part of ['startTime', 'frames', 'memory', 'seed']) delete r[part]; }
    r.pages.forEach((p) => { p.issues = p.issues.filter((i) => on(i.method)); if (!on('clicking')) p.actions = []; if (r.kind === 'web' && !on('phones')) p.screenshots = p.screenshots.desktop ? { desktop: p.screenshots.desktop } : {}; });
    for (const [part, id] of [['flows', 'journeys'], ['personas', 'personas'], ['load', 'load'], ['stress', 'stress'], ['comparison', 'regression']]) if (!on(id)) delete r[part];
    if (r.comparison) for (const side of ['added', 'fixed']) r.comparison[side] = r.comparison[side].filter((i) => !i.method || on(i.method));
    if (r.runs && !on('owntests')) r.runs = [];
    const all = r.methods.every((m, i) => m.ran === recorded.methods[i].ran);
    return Object.assign(r, summarize(r.pages, r.methods), { quick: !!settings.quick, durationMs: all ? r.durationMs : 0 });
  }
  const key = (r) => r.app?.Identifier || r.folder || r.target;
  const used = runs.filter((r) => r.group === 'app' && r.report.devices.length).sort((a, b) => a.report.score - b.report.score); // apps that were recorded on a phone, the one with the most problems first

  return {
    samples: Object.fromEntries(['web', 'app', 'code'].map((k) => [k, [...new Set([...used, ...runs].filter((r) => r.group === k).map((r) => r.report.target))]])),
    methods: async () => info,
    phones: async () => ({ phones: used.filter((r, i) => used.findIndex((x) => x.report.devices[0] === r.report.devices[0]) === i).map((r) => ({ serial: r.id, model: `${r.report.devices[0]}, recorded`, state: 'device' })), why: 'A prototype cannot reach a phone. The real tool looks for phones that are connected with a cable and can then run ten more tests on them.' }),
    running: async () => [],
    async start(s) {
      const run = runs.filter((r) => r.group === s.kind && r.report.target === s.target).at(-1);
      if (!run) throw new Error(`The prototype only shows recorded tests of "${this.samples[s.kind].join('" and "')}". The real tool tests anything you enter here`);
      if (s.phone && !used.includes(run)) throw new Error(`This prototype recorded only ${used.map((r) => r.report.target).join(' and ')} on a phone. For ${s.target}, choose "Only the app file"`);
      const report = only(run.report, s), id = `new${++count}`, steps = run.events.filter((e) => { if (e.phase === 'phone' && !s.phone) return false; const ids = PART[e.phase] || [e.phase]; return !report.methods.some((m) => ids.includes(m.id)) || report.methods.some((m) => ids.includes(m.id) && m.ran); });
      report.startedAt = new Date().toISOString();
      jobs.set(id, { steps, report });
      return { id };
    },
    async stop(id) { const job = jobs.get(id); clearInterval(job.timer); job.tell({ phase: 'stopped', message: 'The test was stopped' }); },
    watch(id, tell) {
      const job = jobs.get(id);
      if (!job) { tell({ phase: 'error', message: 'This test is over' }); return () => {}; }
      const { steps, report } = job, ticks = Math.min(60, steps.length);
      let n = 0;
      job.tell = tell;
      job.timer = setInterval(() => {
        if (++n > ticks) { clearInterval(job.timer); done.set(id, report); jobs.delete(id); tell({ phase: 'done', message: 'The report is ready', percent: 100 }); return; }
        tell({ message: steps[Math.floor(((n - 1) * steps.length) / ticks)].message, percent: Math.floor((99 * n) / ticks) });
      }, 100);
      return () => clearInterval(job.timer);
    },
    reports: async () => [...done].map(([id, r]) => ({ id, kind: r.kind, target: r.target, key: key(r), startedAt: r.startedAt, score: r.score, grade: r.grade, totals: r.totals, quick: r.quick })).sort((a, b) => b.startedAt.localeCompare(a.startedAt)),
    async report(id) { if (!done.has(id)) throw new Error('This report does not exist'); return done.get(id); },
    async remove(id) { done.delete(id); },
    folder: () => '', downloads: () => [],
  };
}());
