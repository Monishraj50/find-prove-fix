// Builds the prototype: the real dashboard with recorded runs of the real tool inside, all in one file.
// Usage: node prototype/build.js <folder with web/, app/ and code/, each with recorded runs: report.json, events.json (the progress) and settings.json (login, flows, api)>
const fs = require('fs');
const path = require('path');
const { GROUPS, METHODS } = require('../src/methods');
const { builtIn } = require('../src/personas');
const DEVICES = require('../src/devices');
const { PRIVATE } = require('../src/settings');
const { launch } = require('../src/web/browser');
const { CSS } = require('../src/report');

const ROOT = path.join(__dirname, '..'), read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const WIDTH = { desktop: 900, sideways: 560, tablet: 420, firefox: 560, webkit: 560 }; // all others are phones
const [records = path.join(ROOT, 'prototype', 'recordings')] = process.argv.slice(2);

(async () => {
  const browser = await launch(), page = await browser.newPage(), kept = new Map();
  /** A picture as a small text inside the page. */
  const small = async (dir, file, width, quality = 0.72) => {
    const at = path.join(dir, file), key = `${at} ${width}`;
    if (!fs.existsSync(at)) return null;
    if (!kept.has(key)) kept.set(key, await page.evaluate(async ([data, w, q]) => {
      const i = new Image(); i.src = `data:image/png;base64,${data}`; await i.decode();
      const c = document.createElement('canvas'); c.width = Math.min(w, i.naturalWidth); c.height = Math.round((i.naturalHeight * c.width) / i.naturalWidth);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(i, 0, 0, c.width, c.height);
      return c.toDataURL('image/webp', q);
    }, [fs.readFileSync(at).toString('base64'), width, quality]));
    return kept.get(key);
  };
  const runs = [], texts = {}, proofs = new Map(), json = (...p) => (fs.existsSync(path.join(...p)) ? JSON.parse(fs.readFileSync(path.join(...p), 'utf8')) : {});
  for (const group of ['web', 'app', 'code']) for (const name of fs.existsSync(path.join(records, group)) ? fs.readdirSync(path.join(records, group)) : []) {
    const dir = path.join(records, group, name), report = json(dir, 'report.json'), { login, flows, api } = json(dir, 'settings.json');
    const shots = new Map(report.pages.flatMap((p, i) => Object.entries(p.screenshots).map(([screen, file]) => [file, [i, screen]]))); // a picture is named by its page and screen, so that it is in the file only once
    if (login || flows || api) texts[group] = { login, flows, api };
    runs.push({ id: `${group}-${name}`, group, dir, report, events: json(dir, 'events.json').filter((e) => (e.picture ? shots.has(e.picture) : e.ready || (e.message && e.message !== 'Done' && !e.plan))).map(({ phase, message, tests, ready, picture, page: at }) => ({ phase, message, tests, ready, ...(picture && { picture: shots.get(picture), page: at }) })) });
  }
  runs.sort((a, b) => a.report.startedAt.localeCompare(b.report.startedAt));
  for (const run of runs) {
    for (const m of run.report.methods) m.about = METHODS[run.report.kind].find((x) => x.id === m.id).about; // today's words, also for an older recording
    const { report: r, dir } = run, newest = run === runs.filter((x) => x.group === run.group && x.report.target === r.target).at(-1);
    for (const p of r.pages) for (const [screen, file] of Object.entries(p.screenshots)) {
      const picture = newest || screen === 'desktop' ? await small(dir, file, WIDTH[screen] || 300) : null; // older runs only keep one picture per page
      if (picture) p.screenshots[screen] = picture; else delete p.screenshots[screen];
    }
    for (const v of r.comparison?.visual || []) { for (const side of ['now', 'before']) if (v[side]) v[side] = await small(dir, v[side], WIDTH[v.screen] || 300); v.diff = await small(dir, v.diff, v.screen === 'desktop' ? 560 : 240); }
    for (const f of [...(r.flows || []), r.login, ...(r.personas?.people || []).flatMap((p) => p.results)].filter(Boolean)) {
      if (f.state && f.state !== 'stuck') { delete f.screenshot; delete f.video; continue; } // the report shows only where people were stuck
      if (f.screenshot) f.screenshot = await small(dir, f.screenshot, 640);
      if (f.video) f.video = newest && fs.existsSync(path.join(dir, f.video)) ? `data:video/${path.extname(f.video).slice(1)};base64,${fs.readFileSync(path.join(dir, f.video)).toString('base64')}` : null;
    }
    // Several problems share a picture, and so do two tests of the same shop. So the pictures of the proofs are kept in a list of their own.
    for (const p of r.proofs || []) {
      const data = p.picture && await small(dir, p.picture, Math.min(1440, Math.round(p.size[0] * 1.5)), 0.6);
      if (data && !proofs.has(data)) proofs.set(data, `proof ${proofs.size + 1}`);
      if (data) p.picture = proofs.get(data); else for (const part of ['picture', 'size', 'marks', 'edge', 'url']) delete p[part];
    }
    for (const x of r.runs || []) x.file = '#app'; // the full output is a file of its own in the real tool
    if (r.folder) r.folder = r.target;
    delete run.dir;
  }
  await browser.close();

  const inside = (js) => js.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
  const sample = { info: { groups: GROUPS, methods: METHODS, screens: Object.entries(DEVICES).map(([id, d]) => ({ id, name: d.name })), browsers: [{ id: 'firefox', name: 'Firefox' }, { id: 'webkit', name: 'Safari engine' }], personas: { web: builtIn('web'), android: builtIn('android') }, private: PRIVATE.source }, texts, runs, proofs: Object.fromEntries([...proofs].map(([data, name]) => [name, data])) };
  const module = (name) => `Object.assign(window.QA_SAMPLE, (function () { const module = { exports: {} };\n${read('src', name)}return module.exports; }()));`; // the real rules, unchanged
  const day = new Date(runs.at(-1).report.startedAt).toLocaleDateString('en-GB', { dateStyle: 'long' }), phones = [...new Set(runs.filter((r) => r.group === 'app').flatMap((r) => r.report.devices.map((d) => +d.match(/Android (\d+)/)?.[1])).filter(Boolean))].sort((a, b) => a - b);
  const note = `<aside class="note" aria-label="About this prototype"><details><summary>Prototype with recorded results</summary><p>The pages and the rules are those of the real tool, and all results come from real test runs on ${day}: a sample shop, a small app with and without planted mistakes on Google's virtual phone (Android ${phones.join(' and ')}), two public practice apps and a sample project. What takes minutes, or on the virtual phone up to an hour, is shown in ten seconds. The real tool tests anything you enter, and also saves its reports as PDF, ZIP and CSV.</p></details></aside>`;
  const html = read('public', 'index.html')
    .replace('<title>QA Tester</title>', `<title>QA Tester prototype</title>\n<meta name="claude:search" content="Clickable prototype of QA Tester, a tool that tests websites, Android and iPhone apps and source code, and gives a report with a grade and a proof for every problem: a picture with a ring around the place, the steps, technical details and how to fix it. A person picks a sample, watches the tests run, reads the report, marks problems as fine and sets up automatic tests on GitHub (CI/CD). White pages beside a light blue field, cobalt blue buttons, and a line drawing of white sheets in a pile with a key for every test. Similar to a test lab, website checker or app scanner.">`)
    .replace('<link rel="stylesheet" href="style.css">', () => `<style>${CSS}</style>`)
    .replace('<body>', () => `<body>\n${note}`)
    // keep-input.html: when the page is published on claude.ai, a new version puts back what people typed. It does nothing elsewhere.
    .replace('</body>', () => `${read('prototype', 'keep-input.html')}</body>`)
    .replace(/<script src="icons\.js">[^]*<script src="app\.js"><\/script>/, () => `<script>window.QA_SAMPLE = ${inside(JSON.stringify(sample))};\n${['methods.js', 'scoring.js', 'fine.js'].map(module).join('\n')}</script>\n${[read('public', 'icons.js'), read('prototype', 'api.js'), read('public', 'view.js'), read('public', 'pipeline.js'), read('public', 'app.js')].map((js) => `<script>\n${inside(js)}</script>`).join('\n')}`);
  const out = path.join(__dirname, 'qa-tester-prototype.html');
  fs.writeFileSync(out, html);
  console.log(`${out}: ${(html.length / 1e6).toFixed(1)} MB, ${runs.length} recorded runs, ${kept.size} pictures`);
})();
