// Makes one HTML file from a report. It needs no server and no internet connection.
const fs = require('fs');
const path = require('path');
const view = require('../public/view');
const read = (name) => fs.readFileSync(path.join(__dirname, '..', 'public', name), 'utf8');
const FONT = `data:font/woff2;base64,${fs.readFileSync(path.join(__dirname, '..', 'public', 'fonts', 'manrope.woff2')).toString('base64')}`;
const [CSS, VIEW] = [read('style.css').replace('fonts/manrope.woff2', FONT), read('view.js')];

const renderHtml = (report) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Test report: ${view.esc(report.target)}</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 8 8'%3E%3Cpath fill='%23ffd84a' d='M0 0h8v8H0z'/%3E%3C/svg%3E"><style>${CSS}</style></head>
<body>${view.render(report)}<script>${VIEW}
QAView.wire(document.body);</script></body></html>`;

/** Turns a finished report into a PDF, with every folded part open. */
async function renderPdf(outDir) {
  const { launch } = require('./web/browser'), browser = await launch(), file = path.join(outDir, 'report.pdf');
  try {
    const page = await browser.newPage({ colorScheme: 'light', viewport: { width: 1100, height: 1400 } });
    await page.goto(`file://${encodeURI(path.join(path.resolve(outDir), 'index.html').replace(/\\/g, '/'))}`);
    await page.evaluate(async () => { document.querySelectorAll('details').forEach((d) => { d.open = true; }); document.querySelectorAll('video').forEach((v) => { v.controls = false; }); const all = [...document.images]; all.forEach((i) => { i.loading = 'eager'; }); await Promise.race([Promise.allSettled(all.map((i) => i.decode())), new Promise((r) => setTimeout(r, 15000))]); });
    await page.pdf({ path: file, format: 'A4', printBackground: true, scale: 0.8, margin: { top: '12mm', bottom: '12mm', left: '12mm', right: '12mm' } });
    return file;
  } finally { await browser.close(); }
}
module.exports = { renderHtml, renderPdf, CSS };
