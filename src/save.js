// Writes a finished report in all formats.
const fs = require('fs');
const path = require('path');
const { renderHtml } = require('./report');

const cell = (v) => { const s = String(v ?? '').replace(/\r?\n/g, ' '); return `"${(/^[=+\-@\t]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; }; // a leading = would run as a formula in Excel
/** The way to a problem in one text: 1. Open ... 2. Click ... */
const way = (r, w) => (r.proofs?.[w.proof]?.steps || []).map((s, i) => `${i + 1}. ${s}`).join(' ');
const toCsv = (r) => ['Severity,Test,Problem,Page,Details,How to fix,Status,How to see it,What happens,Picture', ...[['Open', r.problems], ['Seen only once', r.unsure], ['Marked as fine', r.fine]].flatMap(([status, list]) => (list || []).flatMap((p) => p.where.map((w) => [p.severity, r.methods.find((m) => m.id === p.method)?.name, p.title, w.page, w.detail, p.fix, status, way(r, w), r.proofs?.[w.proof]?.see, r.proofs?.[w.proof]?.picture].map(cell).join(','))))].join('\r\n');

const xml = (s) => String(s ?? '').replace(/[\0-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
/** The format that GitHub, GitLab and Jenkins show as test results. Critical and major problems count as failures. */
function toJUnit(r) {
  const cases = r.methods.map((m) => {
    const bad = r.problems.filter((p) => p.method === m.id && /critical|major/.test(p.severity));
    const inside = !m.ran ? (m.blocked ? `<error message="Could not run. ${xml(m.note)}"/>` : `<skipped message="${xml(m.note)}"/>`) : bad.map((p) => `<failure type="${p.severity}" message="${xml(p.title)}">${xml(p.where.map((w) => [`${w.page} ${w.detail}`, way(r, w), r.proofs?.[w.proof]?.see].filter(Boolean).join('\n  ')).join('\n'))}</failure>`).join('');
    return { m, bad, text: `<testcase classname="${r.kind}" name="${xml(m.name)}">${inside}</testcase>` };
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<testsuites><testsuite name="${xml(r.target)}" tests="${cases.length}" failures="${cases.filter((c) => c.m.ran && c.bad.length).length}" errors="${cases.filter((c) => !c.m.ran && c.m.blocked).length}" skipped="${cases.filter((c) => !c.m.ran && !c.m.blocked).length}" time="${(r.durationMs / 1000).toFixed(1)}" timestamp="${r.startedAt.slice(0, 19)}">\n${cases.map((c) => c.text).join('\n')}\n</testsuite></testsuites>\n`;
}

function save(report, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const write = (name, text) => fs.writeFileSync(path.join(outDir, name), text);
  write('report.json', JSON.stringify(report, null, 1));
  write('index.html', renderHtml(report));
  write('problems.csv', `\ufeff${toCsv(report)}`);
  write('junit.xml', toJUnit(report));
}
module.exports = { save, toCsv, toJUnit };
