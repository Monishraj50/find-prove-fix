// Renders a self-contained HTML report from the report JSON.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const SEV_ORDER = { critical: 0, major: 1, minor: 2, info: 3 };

function renderHtml(r) {
  const gradeColor = { A: '#1a7f37', B: '#4d8b1f', C: '#b08800', D: '#c4561c', F: '#c62828' }[r.grade];
  const cats = Object.entries(r.categories).sort((a, b) => b[1].critical * 100 + b[1].major * 10 - (a[1].critical * 100 + a[1].major * 10));

  const pageRows = r.pages
    .map((p, i) => {
      const counts = ['critical', 'major', 'minor'].map((s) => p.issues.filter((x) => x.severity === s).length);
      const issues = [...p.issues].sort((a, b) => SEV_ORDER[a.severity] - SEV_ORDER[b.severity]);
      const shots = Object.entries(p.screenshots)
        .map(([k, src]) => `<figure><a href="${esc(src)}" target="_blank"><img src="${esc(src)}" alt="${esc(k)} screenshot" loading="lazy"></a><figcaption>${esc(k)}</figcaption></figure>`)
        .join('');
      const m = p.metrics || {};
      return `
      <details class="page" ${i === 0 ? 'open' : ''}>
        <summary>
          <span class="status s${String(p.status || 0)[0]}">${p.status ?? 'ERR'}</span>
          <span class="purl">${esc(p.title || p.url)}<small>${esc(p.url)}</small></span>
          <span class="pills">${counts[0] ? `<b class="critical">${counts[0]}</b>` : ''}${counts[1] ? `<b class="major">${counts[1]}</b>` : ''}${counts[2] ? `<b class="minor">${counts[2]}</b>` : ''}${!counts.some(Boolean) ? '<b class="ok">✓</b>' : ''}</span>
        </summary>
        <div class="metrics">
          ${m.load != null ? `<span>Load <b>${m.load} ms</b></span>` : ''}
          ${m.fcp != null ? `<span>FCP <b>${m.fcp} ms</b></span>` : ''}
          ${m.ttfb != null ? `<span>TTFB <b>${m.ttfb} ms</b></span>` : ''}
          ${m.requests != null ? `<span>Requests <b>${m.requests}</b></span>` : ''}
          ${m.bytes != null ? `<span>Size <b>${(m.bytes / 1024).toFixed(0)} KB</b></span>` : ''}
        </div>
        <div class="shots">${shots}</div>
        ${p.actions?.length ? `<div class="metrics">Controls tried: ${p.actions.map((a) => `<span>${esc(a.label)} <b>${esc(a.result)}</b></span>`).join('')}</div>` : ''}
        ${issues.length ? `<table><thead><tr><th>Severity</th><th>Category</th><th>Issue</th><th>Detail</th></tr></thead><tbody>
          ${issues.map((x) => `<tr><td><span class="sev ${x.severity}">${x.severity}</span></td><td>${esc(x.category)}</td><td>${esc(x.title)}</td><td class="detail">${esc(x.detail)}</td></tr>`).join('')}
        </tbody></table>` : '<p class="clean">No issues found on this page.</p>'}
      </details>`;
    })
    .join('');

  // Top issues across the site, grouped by title
  const grouped = {};
  for (const p of r.pages) for (const x of p.issues) {
    const k = x.severity + '|' + x.category + '|' + x.title;
    grouped[k] ??= { ...x, pages: new Set() };
    grouped[k].pages.add(p.url);
  }
  const top = Object.values(grouped).filter((g) => g.severity !== 'info')
    .sort((a, b) => SEV_ORDER[a.severity] - SEV_ORDER[b.severity] || b.pages.size - a.pages.size).slice(0, 12);

  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>QA Report — ${esc(r.target)}</title>
<style>
:root{--bg:#f6f7f9;--card:#fff;--ink:#1c2230;--mute:#667085;--line:#e4e7ec;--critical:#c62828;--major:#d9730d;--minor:#b08800;--info:#5b6b85}
*{box-sizing:border-box}body{margin:0;font:14px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:var(--bg);color:var(--ink)}
.wrap{max-width:1180px;margin:0 auto;padding:32px 20px}
h1{font-size:22px;margin:0 0 4px}h2{font-size:16px;margin:32px 0 12px}.mute{color:var(--mute)}
.hero{display:grid;grid-template-columns:auto 1fr;gap:28px;align-items:center;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:24px}
.grade{width:120px;height:120px;border-radius:50%;display:grid;place-items:center;border:8px solid ${gradeColor};text-align:center}
.grade b{font-size:40px;color:${gradeColor};line-height:1}.grade small{display:block;color:var(--mute)}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:12px;margin-top:16px}
.kpi{background:var(--bg);border-radius:8px;padding:10px 12px}.kpi b{display:block;font-size:20px}.kpi span{color:var(--mute);font-size:12px}
.kpi.critical b{color:var(--critical)}.kpi.major b{color:var(--major)}.kpi.minor b{color:var(--minor)}
.cats{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:10px}
.cat{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px}.cat h3{margin:0 0 6px;font-size:14px}
.bar{display:flex;height:8px;border-radius:4px;overflow:hidden;background:var(--line);margin-bottom:6px}.bar i{display:block}
.bar .critical{background:var(--critical)}.bar .major{background:var(--major)}.bar .minor{background:var(--minor)}.bar .info{background:var(--info)}
table{width:100%;border-collapse:collapse;background:var(--card);font-size:13px}th,td{text-align:left;padding:8px 10px;border-bottom:1px solid var(--line);vertical-align:top}
th{font-size:12px;color:var(--mute);font-weight:600}td.detail{color:var(--mute);word-break:break-word;max-width:480px}
.sev{display:inline-block;padding:1px 8px;border-radius:10px;font-size:11px;font-weight:600;text-transform:uppercase;color:#fff}
.sev.critical{background:var(--critical)}.sev.major{background:var(--major)}.sev.minor{background:var(--minor)}.sev.info{background:var(--info)}
.page{background:var(--card);border:1px solid var(--line);border-radius:10px;margin-bottom:10px;overflow:hidden}
.page summary{display:flex;gap:12px;align-items:center;padding:12px 14px;cursor:pointer;list-style:none}
.purl{flex:1;min-width:0;font-weight:600}.purl small{display:block;font-weight:400;color:var(--mute);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.status{font:600 12px monospace;padding:2px 6px;border-radius:4px;background:#e8f5e9;color:#1a7f37}.status.s4,.status.s5,.status.s0{background:#fdecea;color:var(--critical)}.status.s3{background:#fff8e1;color:var(--minor)}
.pills b{display:inline-block;min-width:24px;text-align:center;margin-left:4px;padding:1px 6px;border-radius:10px;color:#fff;font-size:12px}
.pills .critical{background:var(--critical)}.pills .major{background:var(--major)}.pills .minor{background:var(--minor)}.pills .ok{background:#1a7f37}
.metrics{display:flex;flex-wrap:wrap;gap:16px;padding:0 14px 10px;color:var(--mute);font-size:13px}.metrics b{color:var(--ink)}
.shots{display:flex;gap:12px;padding:0 14px 12px;align-items:flex-start;overflow-x:auto}
.shots figure{margin:0}.shots img{max-height:220px;border:1px solid var(--line);border-radius:6px;display:block}.shots figcaption{font-size:12px;color:var(--mute);text-align:center}
.clean{padding:0 14px 14px;color:#1a7f37}
@media(max-width:640px){.hero{grid-template-columns:1fr}}
</style></head><body><div class="wrap">
<div class="hero">
  <div class="grade"><div><b>${r.grade}</b><small>${r.score}/100</small></div></div>
  <div>
    <h1>QA Report</h1>
    <div class="mute">${esc(r.target)} · ${new Date(r.startedAt).toLocaleString()} · ${(r.durationMs / 1000).toFixed(1)}s · ${esc(r.devices.join(', '))}</div>
    <div class="kpis">
      ${r.app ? '' : `<div class="kpi"><b>${r.pagesTested}</b><span>Pages tested</span></div>
      <div class="kpi"><b>${r.linksChecked}</b><span>Links checked</span></div>`}
      <div class="kpi critical"><b>${r.totals.critical}</b><span>Critical</span></div>
      <div class="kpi major"><b>${r.totals.major}</b><span>Major</span></div>
      <div class="kpi minor"><b>${r.totals.minor}</b><span>Minor</span></div>
      <div class="kpi"><b>${r.totals.info}</b><span>Info</span></div>
    </div>
  </div>
</div>

<h2>Test coverage</h2>
<table><thead><tr><th>Test method</th><th>Result</th><th>Note</th></tr></thead><tbody>
${(r.methods || []).map((m) => { const c = r.categories[m.category]; const n = c ? c.critical + c.major + c.minor : 0;
    const res = !m.ran ? '<span class="mute">Not run</span>' : m.category === 'Regression' ? `${r.comparison.added.length} new, ${r.comparison.fixed.length} fixed` : n ? `${n} issue${n > 1 ? 's' : ''}` : 'Passed';
    return `<tr><td>${esc(m.name)}</td><td>${res}</td><td class="detail">${esc(m.note)}</td></tr>`; }).join('')}
</tbody></table>
<p class="mute">Not automated: unit and integration tests need the source code; usability, acceptance and full penetration testing need people.</p>
${r.comparison ? `<h2>Compared with the previous run</h2><p>Score ${r.comparison.previousScore} → ${r.score}</p>
${[['New issues', r.comparison.added], ['Fixed', r.comparison.fixed]].map(([t, l]) => l.length ? `<b>${t}</b><ul>${l.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '').join('') || '<p>No change in issues.</p>'}
${r.comparison.visual.map((v) => `<p>${esc(v.url)} looks ${v.percent}% different: <a href="${esc(v.diff)}">see what changed</a></p>`).join('')}` : ''}
${r.flows ? `<h2>User journeys</h2><table><tbody>${r.flows.map((f) => `<tr><td>${esc(f.name)}</td><td>${f.passed ? 'Passed' : 'Failed'}</td><td class="detail">${f.passed ? `${f.steps} steps` : esc(`At "${f.failedAt}": ${f.error}`)}</td><td>${f.screenshot ? `<a href="${esc(f.screenshot)}">Screenshot</a>` : ''}</td></tr>`).join('')}</tbody></table>` : ''}
${r.load ? `<h2>Load test</h2><p>${r.load.users} users for ${r.load.seconds} s: ${r.load.requests} requests (${r.load.perSecond}/s), half within ${r.load.p50} ms, 95% within ${r.load.p95} ms, ${r.load.errors} failed.</p>` : ''}
${r.app ? `<h2>App details</h2><table><tbody>${Object.entries(r.app).map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</tbody></table>
<p class="mute">This is a static inspection of the APK. The app was not installed or run, so crashes and screen behaviour are not covered.</p>` : ''}
<h2>By category</h2>
<div class="cats">${cats.map(([name, c]) => {
    const t = c.critical + c.major + c.minor + c.info || 1;
    return `<div class="cat"><h3>${esc(name)}</h3><div class="bar">${['critical', 'major', 'minor', 'info'].map((s) => `<i class="${s}" style="width:${(c[s] / t) * 100}%"></i>`).join('')}</div>
    <span class="mute">${c.critical} critical · ${c.major} major · ${c.minor} minor${c.info ? ` · ${c.info} info` : ''}</span></div>`;
  }).join('') || '<p>No issues found.</p>'}</div>

<h2>Top issues to fix first</h2>
${top.length ? `<table><thead><tr><th>Severity</th><th>Category</th><th>Issue</th><th>Pages affected</th></tr></thead><tbody>
${top.map((g) => `<tr><td><span class="sev ${g.severity}">${g.severity}</span></td><td>${esc(g.category)}</td><td>${esc(g.title)}<div class="mute" style="font-size:12px">${esc(String(g.detail).slice(0, 160))}</div></td><td>${g.pages.size}</td></tr>`).join('')}
</tbody></table>` : '<p class="clean">Nothing significant found.</p>'}

<h2>${r.app ? 'All findings' : 'Page-by-page results'}</h2>
${pageRows}
</div></body></html>`;
}

module.exports = { renderHtml };
