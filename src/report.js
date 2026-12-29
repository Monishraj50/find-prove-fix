// Makes one HTML file from a report. It needs no server and no internet connection.
const fs = require('fs');
const path = require('path');
const view = require('../public/view');
const read = (name) => fs.readFileSync(path.join(__dirname, '..', 'public', name), 'utf8');
const FONT = `data:font/woff2;base64,${fs.readFileSync(path.join(__dirname, '..', 'public', 'fonts', 'qa-sans.woff2')).toString('base64')}`;
// The four marks of the report on a light blue square.
const ICON = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 56 56'%3E%3Crect width='56' height='56' rx='12' fill='%23dce5ff'/%3E%3Cpath fill='%232a3df0' d='M14 9h6l5 5v6l-5 5h-6l-5-5v-6zM39 10l8 14H31zM17 31l8 8-8 8-8-8z'/%3E%3Cpath fill='%23ee1f74' d='M37.2 45.2l-5.6-5.6 2.2-2.2 3.4 3.4 7-7 2.2 2.2z'/%3E%3C/svg%3E";
const [CSS, VIEW] = [read('style.css').replace('fonts/qa-sans.woff2', FONT), read('view.js')];

const renderHtml = (report) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Test report: ${view.esc(report.target)}</title>
<link rel="icon" href="${ICON}"><style>${CSS}</style></head>
<body>${view.render(report)}<script>${VIEW}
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
module.exports = { renderHtml, renderPdf, CSS, ICON };
