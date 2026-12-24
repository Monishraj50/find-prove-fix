// Builds the prototype: the real dashboard with recorded runs of the real tool inside, all in one file.
// Usage: node prototype/build.js <folder with web/, app/ and code/, each with recorded runs: report.json, events.json>
const fs = require('fs');
const path = require('path');
const { GROUPS, METHODS } = require('../src/methods');
const { builtIn } = require('../src/personas');
const DEVICES = require('../src/devices');
const { launch } = require('../src/web/browser');
const { CSS } = require('../src/report');

const ROOT = path.join(__dirname, '..'), read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const WIDTH = { desktop: 900, sideways: 560, tablet: 420, firefox: 560, webkit: 560 }; // all others are phones
const [records = path.join(ROOT, 'prototype', 'recordings')] = process.argv.slice(2);

(async () => {
  const browser = await launch(), page = await browser.newPage(), kept = new Map();
  /** A picture as a small text inside the page. */
  const small = async (dir, file, width) => {
    const at = path.join(dir, file);
    if (!fs.existsSync(at)) return null;
    if (!kept.has(at)) kept.set(at, await page.evaluate(async ([data, w]) => {
      const i = new Image(); i.src = `data:image/png;base64,${data}`; await i.decode();
      const c = document.createElement('canvas'); c.width = Math.min(w, i.naturalWidth); c.height = Math.round((i.naturalHeight * c.width) / i.naturalWidth);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(i, 0, 0, c.width, c.height);
      return c.toDataURL('image/webp', 0.72);
    }, [fs.readFileSync(at).toString('base64'), width]));
    return kept.get(at);
  };
  const runs = [];
  for (const group of ['web', 'app', 'code']) for (const name of fs.existsSync(path.join(records, group)) ? fs.readdirSync(path.join(records, group)) : []) {
    const dir = path.join(records, group, name), report = JSON.parse(fs.readFileSync(path.join(dir, 'report.json'), 'utf8')), events = JSON.parse(fs.readFileSync(path.join(dir, 'events.json'), 'utf8'));
    runs.push({ id: `${group}-${name}`, group, dir, report, events: events.filter((e) => e.message !== 'Done').map(({ phase, message }) => ({ phase, message })) });
  }
  runs.sort((a, b) => a.report.startedAt.localeCompare(b.report.startedAt));
  for (const run of runs) {
    const { report: r, dir } = run, newest = run === runs.filter((x) => x.group === run.group && x.report.target === r.target).at(-1);
    for (const p of r.pages) for (const [screen, file] of Object.entries(p.screenshots)) {
      const picture = newest || screen === 'desktop' ? await small(dir, file, WIDTH[screen] || 300) : null; // older runs only keep one picture per page
      if (picture) p.screenshots[screen] = picture; else delete p.screenshots[screen];
    }
    for (const v of r.comparison?.visual || []) { v.now = await small(dir, v.now, WIDTH[v.screen] || 300); v.diff = await small(dir, v.diff, v.screen === 'desktop' ? 560 : 240); }
    for (const f of [...(r.flows || []), r.login, ...(r.personas?.people || []).flatMap((p) => p.results)].filter(Boolean)) {
      if (f.state && f.state !== 'stuck') { delete f.screenshot; delete f.video; continue; } // the report shows only where people were stuck
      if (f.screenshot) f.screenshot = await small(dir, f.screenshot, 640);
      if (f.video) f.video = newest && fs.existsSync(path.join(dir, f.video)) ? `data:video/${path.extname(f.video).slice(1)};base64,${fs.readFileSync(path.join(dir, f.video)).toString('base64')}` : null;
    }
    for (const x of r.runs || []) x.file = '#app'; // the full output is a file of its own in the real tool
    if (r.folder) r.folder = r.target;
    delete run.dir;
  }
  await browser.close();

  const inside = (js) => js.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
  const sample = { info: { groups: GROUPS, methods: METHODS, screens: Object.entries(DEVICES).map(([id, d]) => ({ id, name: d.name })), browsers: [{ id: 'firefox', name: 'Firefox' }, { id: 'webkit', name: 'Safari engine' }], personas: { web: builtIn('web'), android: builtIn('android') } }, runs };
  const module = (name) => `Object.assign(window.QA_SAMPLE, (function () { const module = { exports: {} };\n${read('src', name)}return module.exports; }()));`; // the real rules, unchanged
  const day = new Date(runs.at(-1).report.startedAt).toLocaleDateString('en-GB', { dateStyle: 'long' });
  const note = `<p class="note">This is a prototype. The pages are those of the real tool, and the results were recorded from real test runs on ${day}: a sample shop, a small app with and without planted mistakes, two public practice apps and a sample project. The small app was used on Google's Android emulator, and the personas used it there in a run of their own. A test that really takes minutes is shown in a few seconds.</p>`;
  const html = read('public', 'index.html')
    .replace('<title>QA Tester</title>', `<title>QA Tester prototype</title>\n<meta name="claude:search" content="Clickable prototype of QA Tester, a tool that tests websites, Android and iPhone apps and source code, and gives a report with a grade, the problems and how to fix them. A person picks a sample, chooses the tests, watches them run and reads the report. White or dark pages with yellow blocks and coloured marks. Similar to a test lab, website checker or app scanner.">`)
    .replace('<link rel="stylesheet" href="style.css">', () => `<style>${CSS}</style>`)
    .replace('<p id="news"', () => `${note}\n<p id="news"`)
    .replace('<script src="view.js"></script>\n<script src="app.js"></script>', () => `<script>window.QA_SAMPLE = ${inside(JSON.stringify(sample))};\n${module('methods.js')}\n${module('scoring.js')}</script>\n${[read('prototype', 'api.js'), read('public', 'view.js'), read('public', 'app.js')].map((js) => `<script>\n${inside(js)}</script>`).join('\n')}`);
  const out = path.join(__dirname, 'qa-tester-prototype.html');
  // keep-input.html: when the page is published on claude.ai, a new version puts back what people typed. It does nothing elsewhere.
  fs.writeFileSync(out, html.replace('</body>', () => `${read('prototype', 'keep-input.html')}</body>`));
  console.log(`${out}: ${(html.length / 1e6).toFixed(1)} MB, ${runs.length} recorded runs, ${kept.size} pictures`);
})();
