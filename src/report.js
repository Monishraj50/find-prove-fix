// Makes the HTML file of a report, which lies beside its pictures, and the one that has them inside. Both need no server and no internet connection.
const fs = require('fs');
const path = require('path');
const view = require('../public/view');
const { pool } = require('./util');
const read = (name) => fs.readFileSync(path.join(__dirname, '..', 'public', name), 'utf8');
const FONT = `data:font/woff2;base64,${fs.readFileSync(path.join(__dirname, '..', 'public', 'fonts', 'qa-sans.woff2')).toString('base64')}`;
// The four marks of the report on a light blue square.
const ICON = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 56 56'%3E%3Crect width='56' height='56' rx='12' fill='%23dce5ff'/%3E%3Cpath fill='%232a3df0' d='M14 9h6l5 5v6l-5 5h-6l-5-5v-6zM39 10l8 14H31zM17 31l8 8-8 8-8-8z'/%3E%3Cpath fill='%23ee1f74' d='M37.2 45.2l-5.6-5.6 2.2-2.2 3.4 3.4 7-7 2.2 2.2z'/%3E%3C/svg%3E";
const [CSS, VIEW] = [read('style.css').replace('fonts/qa-sans.woff2', FONT), read('view.js')];

const renderHtml = (report, more = '') => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Test report: ${view.esc(report.product || report.target)}</title>
<link rel="icon" href="${ICON}"><style>${CSS}</style></head>
<body>${view.render(report)}${more}<script>${VIEW}
QAView.wire(document.body);</script></body></html>`;

/** Turns a finished report into a PDF, with every folded part open. Only the pages stay small: their problems are in the list already. */
async function renderPdf(outDir) {
  const { launch } = require('./web/browser'), browser = await launch(), file = path.join(outDir, 'report.pdf');
  try {
    const page = await browser.newPage({ colorScheme: 'light', viewport: { width: 1100, height: 1400 } });
    await page.goto(`file://${encodeURI(path.join(path.resolve(outDir), 'index.html').replace(/\\/g, '/'))}`);
    await page.evaluate(async () => { document.querySelectorAll('details:not(.page)').forEach((d) => { d.open = true; }); document.querySelectorAll('video').forEach((v) => { v.controls = false; }); const all = [...document.images]; all.forEach((i) => { i.loading = 'eager'; }); await Promise.race([Promise.allSettled(all.map((i) => i.decode())), new Promise((r) => setTimeout(r, 15000))]); });
    // On paper, a line with the page number on every page takes the place of the end.
    const footerTemplate = `<div style="display:flex;justify-content:space-between;gap:24px;width:100%;margin:0 12mm;font:9px Arial,Helvetica,sans-serif;color:#53597d"><span style="overflow:hidden;white-space:nowrap;text-overflow:ellipsis">${view.esc(await page.title())}</span><span style="flex:none"><span class="pageNumber"></span> of <span class="totalPages"></span></span></div>`;
    await page.pdf({ path: file, format: 'A4', printBackground: true, scale: 0.8, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate, margin: { top: '12mm', bottom: '15mm', left: '12mm', right: '12mm' } });
    return file;
  } finally { await browser.close(); }
}

const TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.webm': 'video/webm', '.mp4': 'video/mp4' }; // all others are texts
/** Runs in the report: takes the pictures and films out of the list, and puts them where they belong. */
const unpack = () => {
  const files = JSON.parse(document.getElementById('files').textContent), made = {}, url = (n) => (made[n] ||= URL.createObjectURL(new Blob([Uint8Array.from(atob(files[n][1]), (c) => c.charCodeAt(0))], { type: files[n][0] })));
  for (const what of ['src', 'href', 'poster']) for (const e of document.querySelectorAll(`[data-in-${what}]`)) e.setAttribute(what, url(e.getAttribute(`data-in-${what}`)));
};
/** The whole report as one file, for sending it to somebody. The pictures become smaller on the way, if there is a browser that can do it. Returns the path of the file. */
async function renderOne(outDir, to = path.join(outDir, 'report-in-one-file.html')) {
  const r = JSON.parse(fs.readFileSync(path.join(outDir, 'report.json'), 'utf8')), numbers = new Map();
  // Each file gets a number, so that it is in the page only once, however many problems show it.
  const take = (o, ...names) => { for (const k of names) { const at = o?.[k]; if (!at || !fs.existsSync(path.join(outDir, at))) continue; if (!numbers.has(at)) numbers.set(at, numbers.size + 1); o[k] = `blob:${numbers.get(at)}`; } };
  for (const p of r.pages) take(p.screenshots, ...Object.keys(p.screenshots));
  for (const v of r.comparison?.visual || []) take(v, 'now', 'before', 'diff');
  for (const f of [r.login, ...(r.flows || []), ...(r.personas?.people || []).flatMap((p) => p.results)]) take(f, 'screenshot', 'video');
  for (const p of r.proofs || []) take(p, 'picture');
  for (const x of r.runs || []) take(x, 'file');
  const files = {}, { launch } = require('./web/browser'), pictures = [...numbers].some(([f]) => /\.(png|jpg)$/.test(f)), browser = pictures ? await launch().catch(() => null) : null;
  try {
    const page = await browser?.newPage();
    await pool([...numbers], 4, async ([name, n]) => {
      const data = fs.readFileSync(path.join(outDir, name)).toString('base64'), type = TYPES[path.extname(name)] || 'text/plain;charset=utf-8';
      files[n] = [type, data];
      const small = page && /png|jpeg/.test(type) ? await page.evaluate(async (picture) => {
        const i = new Image(), c = document.createElement('canvas');
        i.src = picture; await i.decode();
        c.width = Math.min(1600, i.naturalWidth); c.height = Math.round((i.naturalHeight * c.width) / i.naturalWidth);
        c.getContext('2d').drawImage(i, 0, 0, c.width, c.height);
        return c.toDataURL('image/webp', 0.8).match(/^data:(image\/webp);base64,(.+)$/)?.slice(1);
      }, `data:${type};base64,${data}`).catch(() => null) : null;
      if (small && small[1].length < data.length) files[n] = small;
    });
  } finally { await browser?.close(); }
  const more = `<script type="application/json" id="files">${JSON.stringify(files)}</script><script>(${unpack})();</script>`;
  fs.writeFileSync(to, renderHtml(r, more).replace(/ (src|href|poster)="blob:(\d+)"/g, ' data-in-$1="$2"'));
  return to;
}
module.exports = { renderHtml, renderPdf, renderOne, CSS, ICON };
