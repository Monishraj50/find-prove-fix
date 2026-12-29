// Draws a report from its data. The same file is used by the saved reports (in Node.js), the dashboard and the prototype.
(function (root) {
  'use strict';
  const ICONS = root.QAIcons || (typeof require === 'function' ? require('./icons') : {});
  const SEV = ['critical', 'major', 'minor', 'info'], NAME = { critical: 'Critical', major: 'Major', minor: 'Minor', info: 'Notes' };
  const MEANS = { critical: 'Broken or unsafe. Fix these first.', major: 'Many people will notice these.', minor: 'Small things to improve.', info: 'Good to know. They do not change the points.' };
  const WHAT = { web: 'site', android: 'app', ios: 'app', code: 'project' }, KIND = { web: 'globe', android: 'phone', ios: 'phone', code: 'code' };
  const GRADES = [['F', 0, 40], ['D', 40, 60], ['C', 60, 75], ['B', 75, 90], ['A', 90, 100]]; // the same limits as in scoring.js
  const PEOPLE = { 'First-time visitor': 'newcomer', 'Impatient person': 'impatient', 'Older person': 'older', 'Blind person': 'blind', 'Careless person': 'careless', 'Person abroad': 'abroad' };

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  /** Advice that ends with the address of an explanation: "See https://…" becomes a link. */
  const advice = (text) => { const [, words, address] = text.match(/^(.*?) ?See (https:\/\/\S+)$/s) || [, text]; return [esc(words), address && `<a href="${esc(address)}" target="_blank" rel="noopener noreferrer">More about this</a>`].filter(Boolean).join(' '); };
  const many = (n, one, more = `${one}s`) => `${Number(n).toLocaleString('en')} ${n === 1 ? one : more}`;
  const names = (list) => list.join(', ').replace(/, ([^,]*)$/, ' and $1');
  const minutes = (ms) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)} min ${s % 60} s`; }, time = (ms) => (ms < 1000 ? 'under a second' : ms < 59500 ? many(Math.round(ms / 1000), 'second') : minutes(ms));
  const when = (iso) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short' }), day = (iso) => new Date(iso).toLocaleDateString('en-GB', { dateStyle: 'long' });
  const size = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : n >= 1000 ? `${Math.round(n / 1000)} KB` : `${n} bytes`), sec = (ms) => (ms < 100 ? `${Math.round(ms)} ms` : ms < 90000 ? `${(ms / 1000).toFixed(1)} s` : minutes(ms));
  const icon = (name, more = '') => `<svg class="icon${more && ` ${more}`}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`;
  // Every level has its own shape, so that nobody depends on the color.
  const SHAPE = { critical: 'M5 0h6l5 5v6l-5 5H5l-5-5V5z', major: 'M8 1l8 14H0z', minor: 'M8 0l8 8-8 8-8-8z', info: 'M8 1a7 7 0 1 1 0 14A7 7 0 0 1 8 1z', ok: 'M6.2 14.2.6 8.6l2.2-2.2 3.4 3.4 7-7 2.2 2.2z', held: 'M8 1a7 7 0 1 1 0 14A7 7 0 0 1 8 1zM4 7v2h8V7z' };
  const mark = (s) => `<svg class="mark ${s}" viewBox="0 0 16 16" aria-hidden="true"><path d="${SHAPE[s]}"/></svg>`;
  // ---- the pile: the tests lie on the product like sheets of paper, one sheet for each group and one key for each test ----
  const SLANT = Math.cos(Math.PI / 6), SHEET = { w: 204, d: 140 }; // seen from above at an angle: x runs down to the right, y down to the left
  const at = (x, y, z = 0) => `${((x - y) * SLANT).toFixed(1)} ${((x + y) / 2 - z).toFixed(1)}`, bend = (r) => `A${(r * 1.2247).toFixed(1)} ${(r * 0.7071).toFixed(1)} 0 0 `;
  /** The upper face of a plate with round corners. */
  const face = (x, y, w, d, r, z = 0) => { const a = `${bend(r)}1 `; return `M${at(x + r, y, z)}L${at(x + w - r, y, z)}${a}${at(x + w, y + r, z)}L${at(x + w, y + d - r, z)}${a}${at(x + w - r, y + d, z)}L${at(x + r, y + d, z)}${a}${at(x, y + d - r, z)}L${at(x, y + r, z)}${a}${at(x + r, y, z)}z`; };
  /** Its rim, h high, from the left corner round the front to the right corner. */
  const rim = (x, y, w, d, r, h, z = 0) => { const k = r * (1 - Math.SQRT1_2), left = [x + k, y + d - k], right = [x + w - k, y + k], a = bend(r); return `M${at(...left, z)}L${at(...left, z - h)}${a}0 ${at(x + r, y + d, z - h)}L${at(x + w - r, y + d, z - h)}${a}0 ${at(x + w, y + d - r, z - h)}L${at(x + w, y + r, z - h)}${a}0 ${at(...right, z - h)}L${at(...right, z)}${a}1 ${at(x + w, y + r, z)}L${at(x + w, y + d - r, z)}${a}1 ${at(x + w - r, y + d, z)}L${at(x + r, y + d, z)}${a}1 ${at(...left, z)}z`; };
  const plate = (h, inside, cls = '') => `<svg class="sheet${cls}" viewBox="${(-SHEET.d * SLANT - 2).toFixed(1)} -2 ${((SHEET.w + SHEET.d) * SLANT + 4).toFixed(1)} ${(SHEET.w + SHEET.d) / 2 + 4}"${/<a /.test(inside) ? '' : ' aria-hidden="true"'}><path class="shade" d="${face(0, 0, SHEET.w, SHEET.d, 14, -h - 13)}"/><path class="rim" d="${rim(0, 0, SHEET.w, SHEET.d, 14, h)}"/><path class="top" d="${face(0, 0, SHEET.w, SHEET.d, 14)}"/>${inside}</svg>`;
  /** Up to nine keys along the two front edges, where the sheet above leaves them visible. key: { is (its class), id, link (attributes of a link), text }. */
  const keys = (list) => list.map((k, i) => ({ ...k, x: 10 + 32 * Math.min(i, 5), y: SHEET.d - 34 - 32 * Math.max(0, i - 5) })).sort((a, b) => a.x + a.y - b.x - b.y).map(({ x, y, is = '', id, link, text }) => `<${link ? 'a' : 'g'} class="key${is && ` ${is}`}"${id ? ` data-dot="${id}"` : ''}${link ? ` ${link} aria-label="${esc(text)}"` : ''}>${text ? `<title>${esc(text)}</title>` : ''}<path class="rim" d="${rim(x, y, 24, 24, 6, 6, 6)}"/><path class="top" d="${face(x, y, 24, 24, 6, 6)}"/>${SHAPE[is] ? `<path class="sign-on" transform="translate(${((x - y) * SLANT).toFixed(1)} ${((x + y) / 2 + 6).toFixed(1)}) scale(.95 .55) translate(-8 -8)" d="${SHAPE[is]}"/>` : ''}</${link ? 'a' : 'g'}>`).join('');
  const lines = (list) => `<path class="thin" d="${list.map(([x1, y1, x2, y2]) => `M${at(x1, y1)}L${at(x2, y2)}`).join('')}"/>`, block = (...a) => `<path class="tint" d="${face(...a)}"/>`;
  /** The product at the bottom of the pile: a page, a phone, or lines of code. */
  const PRODUCT = {
    web: () => plate(14, `${lines([[0, 22, 204, 22], [14, 122, 190, 122], [150, 11, 190, 11]])}${block(12, 98, 84, 0.1, 0)}${block(110, 34, 82, 78, 5)}`, ' base'),
    app: () => plate(14, `<path class="thin" d="${face(10, 10, 184, 120, 9)}"/>${block(24, 106, 36, 14, 4)}${block(68, 106, 36, 14, 4)}${block(112, 106, 36, 14, 4)}${lines([[178, 58, 178, 82]])}`, ' base'),
    code: () => plate(14, lines([[14, 126, 92, 126], [30, 112, 150, 112], [30, 98, 118, 98], [46, 84, 182, 84], [170, 126, 190, 126], [166, 112, 190, 112]]), ' base'),
  };
  const sheet = (list) => plate(6, keys(list));
  /** rows: [{ list (its keys), label, open (what is under it) }], from the top to the bottom. Then the product. */
  const pile = (rows, kind, label) => `<div class="pile" style="--n:${rows.length}">${rows.map((x, i) => (x.open ? `<details name="plan" style="z-index:${9 - i}"><summary class="line">${sheet(x.list)}<span class="label">${x.label}</span>${icon('down', 'turn')}</summary>${x.open}</details>` : `<section style="z-index:${9 - i}"><div class="line">${sheet(x.list)}<div class="label">${x.label}</div></div></section>`)).join('')}<div style="z-index:0"><div class="line">${PRODUCT[kind]()}<div class="label">${label}</div></div></div></div>`;

  /** The sign of the tool is made of the marks that its reports use. */
  const logo = () => `<svg class="sign" viewBox="0 0 38 38" aria-hidden="true">${[['critical', 0, 0], ['major', 22, 0], ['minor', 0, 22], ['ok', 22, 22]].map(([s, x, y]) => `<path class="${s === 'ok' ? 'yes' : ''}" transform="translate(${x} ${y})" d="${SHAPE[s]}"/>`).join('')}</svg>`;

  /** Tests that were wanted, but something was in the way: the phone was not ready, a browser is missing, a check broke off. */
  const held = (r) => r.methods.filter((m) => m.blocked && !m.ran);
  const newLooks = (r) => (r.comparison?.visual || []).filter((v) => !v.fine).length;
  function headline(r) {
    const n = r.totals, gone = held(r).length;
    if (r.opened === false) return `The ${WHAT[r.kind]} ${r.kind === 'web' ? 'could not be opened' : 'does not start'}`;
    if (n.critical) return `${many(n.critical, 'critical problem')} to fix before anything else`;
    if (gone && gone * 3 >= r.methods.filter((m) => m.ran).length) return `${many(gone, 'test')} could not run`; // so many that the rest says little
    if (r.score === null) { // no test that gives points
      const other = newLooks(r), unit = r.kind === 'web' ? 'page' : 'screen';
      if (r.comparison) return other ? `${many(other, unit)} ${other === 1 ? 'looks' : 'look'} different` : 'Nothing looks different';
      return /^Nothing to compare/.test(r.methods.find((m) => m.id === 'regression')?.note) ? 'The next test is compared with this one' : 'Nothing was tested';
    }
    if (n.major) return `No critical problem, but ${many(n.major, 'major one')}`;
    return n.minor ? `In good shape, with ${many(n.minor, 'small thing')} to improve` : 'No problems found';
  }
  /** The worst problem of each test decides its mark. */
  const worst = (r, id) => SEV.slice(0, 3).find((s) => r.problems.some((p) => p.method === id && p.severity === s)) || 'ok';
  /** The pictures of a page: [name, file]. An upright one comes first, because a phone is shown upright. */
  const pictures = (p) => Object.entries(p.screenshots || {}).sort((a, b) => (a[0] === 'sideways') - (b[0] === 'sideways'));
  /** The pages that have a picture, each with its first one. For an app these are its screens, and the pictures of special situations only if there are no others. */
  const faces = (r) => { const list = (r.pages || []).filter((p) => pictures(p).length), screens = list.filter((p) => p.screenshots.phone); return (screens.length ? screens : list).map((p) => [p, pictures(p)[0]]); };
  /** The picture that stands for the whole report. */
  const cover = (r) => faces(r)[0]?.[1][1] || '';
  /** The name of a virtual phone, such as "Android SDK built for x86 64", says nothing to most people. */
  const called = (device) => device.replace(/^.*, (Android [\w.]+) \(emulator\)$/, 'virtual phone, $1');
  const counts = (totals, none = 'No problems') => SEV.filter((s) => totals[s]).map((s) => `<li>${mark(s)}<b>${totals[s]}</b> ${s === 'info' ? (totals[s] === 1 ? 'note' : 'notes') : s}</li>`).join('') || `<li>${mark('ok')}${none}</li>`;

  /** The part of a picture in which the marked places are seen well: [left, top, width, height]. Without a mark it is the whole screen. small: for a button, where all have the same form. */
  function part({ size: [W, H], marks, edge }, small) {
    const tall = W < 500 && !small, ratio = tall ? 0.9 : 1.6, [left, top, right, bottom] = marks.length ? [Math.min(...marks.map((m) => m[0])), Math.min(...marks.map((m) => m[1])), Math.max(...marks.map((m) => m[0] + m[2])), Math.max(...marks.map((m) => m[1] + m[3]))] : [0, 0, W, tall ? H : 0];
    const wide = W < 500 || edge, h = Math.min(H, Math.max((wide ? W : Math.min(W, Math.max(560, (right - left) * 1.5))) / ratio, small ? 0 : bottom - top + 56)), w = wide ? W : Math.min(W, Math.max(h * ratio, small ? 0 : right - left + 56)), within = (v, max) => Math.max(0, Math.min(v, max));
    return [within((left + right - w) / 2, W - w), within((top + bottom - h) / 2, H - h), w, h].map(Math.round);
  }
  /** The picture, or a part of it, with a ring around each place. The rings lie on top, so the picture itself stays as it was. A small one has no words. */
  function marked(src, { size: [W, H], marks, edge }, [x, y, w, h], alt = '', { small, now } = {}) {
    const pc = (n, of) => `${+((100 * n) / of).toFixed(2)}%`, side = (n, of) => `max(var(--ring),${pc(n, of)})`, line = Math.abs(edge) - x; // side: a ring that touches the side of the picture stays whole
    const rings = marks.filter(([a, b, c, d]) => a < x + w && a + c > x && b < y + h && b + d > y).map(([a, b, c, d]) => `<i style="inset:${side(b - y, h)} ${side(x + w - a - c, w)} ${side(y + h - b - d, h)} ${side(a - x, w)}"></i>`).join('');
    return `<span class="cut" style="aspect-ratio:${w}/${h}"><img src="${src}" alt="${esc(alt)}"${now ? '' : ' loading="lazy"'} style="left:${pc(-x, w)};top:${pc(-y, h)};width:${pc(W, w)};height:${pc(H, h)}">${edge ? `<em${line > w / 2 ? ' class="back"' : ''} style="left:${pc(line, w)}">${small ? '' : '<b>Edge of the screen</b>'}</em>` : ''}${rings}</span>`; // the words stand where there is more room
  }

  /** Values over a few steps. Drawn at the real width, so that the texts stay readable on a phone. */
  function chart({ points, unit = '', limit, top }, width = 560) {
    const h = 250, left = 52, right = 70, high = 14, low = h - 44, max = top || nice(Math.max(...points.map((p) => p.y), limit ? limit.y * 1.05 : 0) || 1);
    const x = (i) => left + (i * (width - left - right)) / Math.max(points.length - 1, 1), y = (v) => low - ((low - high) * v) / max, last = points.length - 1, every = Math.ceil(points.length / Math.max(2, Math.floor((width - left - right) / 76)));
    const line = `M${points.map((p, i) => `${x(i).toFixed(1)} ${y(p.y).toFixed(1)}`).join('L')}`;
    return `<svg viewBox="0 0 ${width} ${h}" height="${h}" role="img" tabindex="0" aria-label="${esc(points.map((p) => `${p.x}: ${p.y} ${unit}`).join(', '))}">${[0, 0.5, 1].map((f) => `<line x1="${left}" x2="${width - right}" y1="${y(max * f)}" y2="${y(max * f)}"/><text x="${left - 8}" y="${y(max * f) + 4}" text-anchor="end">${(max * f).toLocaleString('en')}</text>`).join('')}
${limit && limit.y <= max ? `<line class="limit" x1="${left}" x2="${width - right}" y1="${y(limit.y)}" y2="${y(limit.y)}"/><text x="${left + 4}" y="${y(limit.y) - 6}">${esc(limit.name)}</text>` : ''}
${points.map((p, i) => (i % every && i !== last ? '' : `<text x="${x(i)}" y="${low + 22}" text-anchor="middle">${esc(p.x)}</text>`)).join('')}
<path class="under" d="${line}L${x(last).toFixed(1)} ${low}L${left} ${low}z"/><path d="${line}"/>${points.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.y)}" r="${i === last ? 6 : 4}"/>`).join('')}<text class="end" x="${x(last) + 12}" y="${y(points[last].y) + 4}">${points[last].y.toLocaleString('en')}${unit ? ` ${esc(unit)}` : ''}</text></svg>`;
  }
  const nice = (v) => { const p = 10 ** Math.floor(Math.log10(v)); return [1, 1.2, 1.6, 2, 2.4, 3, 4, 5, 6, 8, 10].map((k) => k * p).find((k) => k >= v); };
  const figure = (data) => `<div class="chart" data-chart="${esc(JSON.stringify(data))}">${chart(data)}</div>`;
  const table = (heads, rows, cls = '') => `<div class="scroll"><table class="${cls}" style="--n:${heads.length - 1}"><thead><tr>${heads.map((h) => `<th${h[0] === '#' ? ' class="n"' : ''}>${esc(h.replace('#', ''))}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td${heads[i][0] === '#' ? ' class="n"' : ''}${/^stack/.test(cls) && i ? ` data-l="${esc(heads[i].replace('#', ''))}:"` : ''}>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;

  /** From F to A, with the present points and those that are left when the worst problems are fixed. */
  function scale(r) {
    const n = r.next && r.next.score > r.score ? r.next : null, number = n && r.totals[n.level];
    const then = n && `Without the ${number === 1 ? '' : `${number} `}${n.level} ${number === 1 ? 'problem' : 'problems'} it would be ${n.score} points${n.grade === r.grade ? '' : `, grade ${n.grade}`}`;
    return `<div class="scale"><p>Grade <b>${r.grade}</b></p><div class="zones" aria-hidden="true">${GRADES.map(([g, from, to]) => `<span style="flex:${to - from}"${g === r.grade ? ' class="on"' : ''}>${g}</span>`).join('')}<i style="left:${r.score}%"></i>${n ? `<em style="left:${n.score}%"></em>` : ''}</div>${then ? `<p class="then">${then}</p>` : ''}</div>`;
  }

  /** base: where the pictures are. actions: extra buttons. live: somebody can decide what is fine (dashboard and prototype). */
  function render(report, { base = '', actions = '', live = false } = {}) {
    // The first test of a target has nothing to be compared with. Reports of older versions do not know what was seen only once.
    const r = { unsure: [], accepted: [], proofs: [], ...report, methods: report.methods.map((m) => (m.id === 'regression' && !report.comparison ? { ...m, ran: false } : m)) };
    const web = r.kind === 'web', file = (f) => esc(/^(data|blob):/.test(f) ? f : base + f), method = new Map(r.methods.map((m) => [m.id, m])), place = new Map(r.pages.map((p, i) => [p.url, i + 1])), ran = r.methods.filter((m) => m.ran), c = r.comparison;
    const origin = (() => { try { return new URL(r.finalUrl || r.target).origin; } catch { return ''; } })(), short = (u) => (origin && u.startsWith(origin) ? u.slice(origin.length) || '/' : u);
    const title = (u) => { const p = r.pages[place.get(u) - 1], t = !web && p?.title; return !t ? (short(u) === '/' ? 'Start page' : short(u)) : r.pages.some((x) => x !== p && x.title === t) ? `${t}, ${u}` : t; }; // people know a screen by its title, not by its name in the code
    const spot = (w) => (web || place.get(w.page) > 1 ? `<a href="#page-${place.get(w.page)}">${esc(title(w.page))}</a>${w.device ? ` <span class="soft">${esc(called(w.device))}</span>` : ''} ` : '');
    const whole = (p) => p.whole || r.onlyApi, unit = web ? 'page' : 'screen';
    /** Where something is: the name of the only place, or how many there are. The file of an app is no screen. */
    const spread = (pages) => { const l = [...new Set(pages)].filter((u) => web || place.get(u) > 1); return l.length > 1 ? many(l.length, unit) : l.length ? title(l[0]) : ''; };
    const looks = r.pages.filter((p) => (web && !r.onlyApi && r.opened !== false) || pictures(p).length), shown = faces(r);
    const space = (v) => (v.size ? ` width="${v.size[0]}" height="${v.size[1]}"` : ''); // so that nothing jumps when the picture arrives
    const shot = ([name, f], alt, cls = '', more = '') => `<a class="pic${cls && ` ${cls}`}" href="${file(f)}"><img src="${file(f)}" alt="${esc(alt)}, ${esc(name)}" loading="lazy"${more}></a>`;

    // ---- the board: one mark for each test, in the same groups as on the start page ----
    // A problem in several places is one problem here too, and the worst come first, as under "What to fix".
    const grouped = (list = []) => [...list.reduce((all, i) => { const k = `${i.method}|${i.severity}|${i.title}`; return all.set(k, { ...i, pages: [...(all.get(k)?.pages || []), i.page], texts: [...(all.get(k)?.texts || []), i.detail] }); }, new Map()).values()].sort((a, b) => SEV.indexOf(a.severity) - SEV.indexOf(b.severity)), added = grouped(c?.added), fixed = grouped(c?.fixed);
    const other = newLooks(r), since = c && `${added.length} new, ${fixed.length} fixed${other ? `, ${other} with a new look` : ''}`;
    const state = (m) => (!m.ran ? (m.blocked ? 'held' : 'off') : m.id === 'regression' ? (added.length ? 'major' : other ? 'minor' : 'ok') : worst(r, m.id));
    const groups = Object.entries(r.groups).map(([g, name]) => ({ g, name, list: r.methods.filter((m) => m.group === g) })).filter((x) => x.list.length);
    const said = groups.map(({ g, name, list }) => {
      const run = list.filter((m) => m.ran), gone = list.filter((m) => state(m) === 'held').length, first = ['critical', 'major', 'minor'].map((s) => run.filter((m) => state(m) === s)).find((l) => l.length), word = first && first.slice(0, 3).map((m) => m.name).concat(first.length > 3 ? [`${first.length - 3} more`] : []);
      const changed = first?.every((m) => m.id === 'regression');
      const title = (sign) => (first ? `<a href="${changed ? '#changes"' : `#fix" data-method="g:${g}"`}>${sign}${esc(name)}</a>` : `${sign}${esc(name)}`);
      const list1 = list.map((m) => { const s = state(m), text = `${m.name}: ${!m.ran ? (m.blocked ? 'could not run' : 'not tested') : m.id === 'regression' ? since : `${m.score} of 100`}`, to = m.id === 'regression' ? '#changes' : s === 'held' ? '#gap' : s === 'ok' ? '#tests' : '#fix'; return { is: s, text, link: s !== 'off' && `href="${to}"${to === '#fix' ? ` data-method="${m.id}"` : ''}` }; });
      return { g, title, list: list1, idle: !run.length, say: first ? `Look at: ${esc(names(word))}` : gone ? `${gone} could not run${run.length ? `, ${run.length} fine` : ''}` : !run.length ? 'Not tested' : `${run.length === 1 ? 'The test is' : `All ${run.length} are`} fine` };
    });
    const board = () => `<div class="board">${said.map((x) => `<section class="group"><h2>${x.title(icon(x.g))}</h2><ul class="marks">${x.list.map((k) => `<li title="${esc(k.text)}">${k.link ? `<a ${k.link} aria-label="${esc(k.text)}">${mark(k.is)}</a>` : `<span class="off"><span class="unseen">${esc(k.text)}</span></span>`}</li>`).join('')}</ul><p class="small soft">${x.say}</p></section>`).join('')}</div>`;

    // ---- what is missing in this report ----
    const block = r.methods.filter((m) => m.blocked), none = !block.length && r.score === null && !ran.length, missing = none ? r.methods.filter((m) => m.note && !/^(Not (chosen|part of)|Nothing to compare)/.test(m.note)) : block, whys = new Map(), left = held(r).length, half = block.length - left;
    for (const m of missing) { const why = m.note.replace(/^Not (complete|finished)\. /, ''); whys.set(why, [...(whys.get(why) || []), m]); }
    const gap = missing.length ? `<section class="gap" id="gap" tabindex="-1"><h2>${mark('held')}${none ? 'Why there is no result' : left ? `${many(left, 'test')} could not run${half ? `, and ${half} ${half === 1 ? 'is' : 'are'} not complete` : ''}` : `${many(half, 'test')} ${half === 1 ? 'is' : 'are'} not complete`}</h2><ul>${[...whys].map(([why, list]) => `<li><b class="wrap">${esc(why)}</b>${[['', list.filter((m) => !m.ran)], ['Not complete: ', list.filter((m) => m.ran)]].filter(([, l]) => l.length).map(([word, l]) => `<span>${word}${esc(names(l.map((m) => m.name)))}</span>`).join('')}</li>`).join('')}</ul>${left && r.score !== null ? `<p>The points only count the ${many(ran.length, 'test')} that did run.</p>` : ''}</section>` : '';

    // ---- the proof of a problem: the picture with the marked place or the lines of code, the way there, and what else a developer needs ----
    /** The first places of a problem with their proofs. Those with a picture come first. */
    const proven = (p) => p.where.filter((w) => r.proofs[w.proof]).map((w) => ({ w, marks: [], code: [], log: [], steps: [], ...r.proofs[w.proof] })).sort((a, b) => !a.picture - !b.picture);
    const where = (w, page = w.page) => [title(page), w.device ? called(w.device) : web && !r.onlyApi && 'Computer'].filter(Boolean).join(', ');
    const lines = ({ name, lines: list }) => `<figure class="code"><figcaption class="wrap">${esc(name)}</figcaption><pre${list.some(([n]) => n) ? ' class="numbered"' : ''}>${list.map(([n, text, wrong]) => `<span${wrong ? ' class="wrong"' : ''}${n ? ` data-n="${n}"` : ''}>${esc(text) || ' '}</span>`).join('')}</pre></figure>`;
    const notes = (log) => (log.length ? `<dl class="notes">${log.map(([name, text]) => `<div><dt>${esc(name)}</dt><dd class="wrap">${esc(text)}</dd></div>`).join('')}</dl>` : '');
    const only = (n) => ` data-place="${n}"${n ? ' hidden' : ''}`; // the buttons under the picture change which place is shown
    function proof(p) {
      const list = proven(p), shots = list.filter((x) => x.picture), tall = shots[0]?.size[0] < 500;
      const places = shots.length ? shots : list.slice(0, 1), several = places.length > 1, name = (x) => esc(where(x.w, x.url)), one = new Set(p.where.map((w) => w.detail)).size === 1;
      const seen = shots.length ? `${shots.map((x, n) => `<figure${only(n)}><a class="pic" href="${file(x.picture)}" data-whole="${esc(JSON.stringify({ size: x.size, marks: x.marks, edge: x.edge }))}">${marked(file(x.picture), x, part(x), `${p.title}: ${where(x.w, x.url)}`)}${icon('large', 'more')}</a><figcaption class="wrap">${[!several && name(x), !one && esc(x.w.detail)].filter(Boolean).join('. ')}</figcaption></figure>`).join('')}${several ? `<div class="spots" role="group" aria-label="Places">${shots.map((x, n) => `<button type="button" data-show="${n}" aria-pressed="${!n}">${marked(file(x.picture), x, part(x, true), '', { small: true })}<span>${name(x)}</span></button>`).join('')}</div>` : ''}` : list.flatMap((x) => x.code.map((c) => ({ ...c, page: x.w.page }))).filter((c, i, all) => all.findIndex((o) => JSON.stringify(o.lines) === JSON.stringify(c.lines)) === i).map((c, i, all) => lines({ ...c, name: all.some((o) => o !== c && o.name === c.name && o.page !== c.page) ? `${title(c.page)}: ${c.name}` : c.name })).join(''); // the same answer of three pages is shown once
      const way = places.map((x, n) => (x.steps.length || x.see ? `<div class="way"${only(n)}><b>${icon('steps')}How to see it</b>${x.steps.length ? `<ol>${x.steps.map((s) => `<li class="wrap">${esc(s)}</li>`).join('')}</ol>` : ''}${x.see ? `<p class="wrap">${mark(p.severity)}<span>${esc(x.see)}</span></p>` : ''}</div>` : '')).join('');
      const tech = places.map((x, n) => { const inside = `${shots.length ? x.code.map(lines).join('') : ''}${notes(shots.length ? x.log : list.flatMap((o) => o.log).filter((l, i, all) => all.findIndex((o) => `${o}` === `${l}`) === i))}`; return inside && `<details class="tech"${only(n)}><summary class="button">${icon('terminal')}Technical details${icon('down', 'turn')}</summary><div>${inside}</div></details>`; }).join('');
      return { seen, way, tech, tall, pictured: shots.length };
    }
    /** All about a problem as text, for a ticket or a chat. */
    function brief(p) {
      const list = proven(p), m = method.get(p.method), fence = '```', others = p.where.length - list.length, block = (text) => `${fence}\n${text}\n${fence}`;
      const of = (x) => [
        list.length > 1 && `### ${x.w.page}${x.w.device ? `, ${called(x.w.device)}` : ''}`, list.length > 1 && x.w.detail,
        x.steps.length && `How to see it:\n${x.steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}`, x.see && `What happens: ${x.see}`,
        ...x.code.map((c) => `${c.name}:\n${block(c.lines.map(([n, text, wrong]) => `${wrong ? '>' : ' '} ${n ? `${n}  ` : ''}${text}`).join('\n'))}`), ...x.log.map(([name, text]) => `${name}:\n${block(text)}`),
        x.picture && !/^blob:/.test(x.picture) && `Picture: ${x.picture}, in the folder of the report`,
      ].filter(Boolean).join('\n\n');
      return [`## ${p.title}`, `${NAME[p.severity].replace('Notes', 'Note')}, found by the test "${m?.name}" on ${r.target}, ${day(r.startedAt)}`, list.length > 1 ? '' : [whole(p) ? '' : `Where: ${p.where[0].page}${p.where[0].device ? `, ${called(p.where[0].device)}` : ''}`, p.where[0].detail].filter(Boolean).join('\n\n'), p.fix && `How to fix it: ${p.fix}`, ...list.map(of), others > 0 && list.length && `And in ${many(others, 'more place')}:\n${p.where.filter((w) => !r.proofs[w.proof]).slice(0, 30).map((w) => `- ${w.page}${w.device ? `, ${called(w.device)}` : ''}: ${w.detail}`).join('\n')}`].filter(Boolean).join('\n\n');
    }

    // ---- problems ----
    const row = (p) => {
      const same = new Set(p.where.map((w) => w.detail)).size === 1, m = method.get(p.method), { seen, way, tech, tall, pictured } = proof(p), spots = p.where.filter((w, i, all) => all.findIndex((x) => x.page === w.page && x.detail === w.detail && x.device === w.device) === i);
      const line = (w) => `<li class="wrap">${whole(p) && web ? '' : spot(w)}${same ? '' : esc(w.detail)}</li>`, list = (whole(p) && same) || pictured >= spots.length ? [] : spots, first = same ? 14 : 4, places = `places${same ? ' short' : ''}`; // places without a text of their own fit in one line
      const at = whole(p) ? (web && !r.onlyApi ? 'Whole site' : '') : spread(p.where.map((w) => w.page));
      return `<details class="problem" data-s="${p.severity}" data-m="${p.method}" data-g="${m?.group}" data-k="${esc(`${p.method}|${p.title}`)}"><summary>${mark(p.severity)}<h4>${esc(p.title)}${p.rare ? ' <span class="tag">Not every time</span>' : ''}</h4><span class="at">${esc(at)}</span><span class="test">${icon(m?.group)}${esc(m?.name)}</span>${icon('down', 'turn')}</summary>
<div class="inside${tall ? ' slim' : ''}">${seen && `<div class="seen">${seen}</div>`}<div class="told"><div class="what">${same && p.where[0].detail ? `<p class="wrap">${esc(p.where[0].detail)}</p>` : ''}${list.length ? `<ul class="${places}">${list.slice(0, first).map(line).join('')}</ul>${list.length > first ? `<details class="small"><summary>${many(list.length - first, 'more place')}</summary><ul class="${places}">${list.slice(first).map(line).join('')}</ul></details>` : ''}` : ''}${p.rare ? `<p class="small soft">${icon('once')}It did not happen again in the second look, but the phone recorded it, so it counts.</p>` : p.twice ? `<p class="small soft second">${icon('twice')}Looked at a second time: it was there again.</p>` : ''}</div>${p.fix ? `<div class="how"><b>${icon('wrench')}How to fix it</b><p class="wrap">${advice(p.fix)}</p></div>` : ''}${way}</div><div class="decide">${tech}<button type="button" data-copy="${esc(brief(p))}">${icon('copy')}<span>Copy for the developer</span></button>${live && r.opened !== false && !p.where.every((w) => w.fine) ? `<button type="button" data-fine${whole(p) ? ' data-whole' : ''} data-places="${esc(whole(p) ? '' : p.pages > 1 ? `these ${p.pages} ${unit}s` : `this ${unit}`)}">${icon('fine')}This is fine</button>` : ''}</div></div></details>`;
    };
    const all = r.problems.length, used = groups.map((x) => ({ ...x, list: x.list.filter((m) => r.problems.some((p) => p.method === m.id)) })).filter((x) => x.list.length), numberOf = (id) => r.problems.filter((p) => p.method === id).length;
    const gravest = SEV.find((s) => r.totals[s]), shut = (s) => all > 15 && s !== gravest && (s === 'minor' || s === 'info'); // a long list starts with what matters
    const levels = SEV.map((s) => { const list = r.problems.filter((p) => p.severity === s); return list.length ? `<details class="level" data-level="${s}"${shut(s) ? '' : ' open'}><summary><h3>${mark(s)}${NAME[s]}<b>${list.length}</b></h3><span class="soft">${MEANS[s]}</span>${icon('down', 'turn')}</summary>${list.map(row).join('')}</details>` : ''; }).join('');
    const second = !r.again ? '' : r.again.failed ? 'The second look could not be finished, so everything that was found counts.' : r.again.checked ? `${many(r.again.checked, 'problem')} ${r.again.checked === 1 ? 'was' : 'were'} looked at a second time. ${r.unsure.length ? `${r.unsure.length} came up only once, so ${r.unsure.length === 1 ? 'it does' : 'they do'} not count.` : r.again.once ? '' : `${r.again.checked === 1 ? 'It was' : 'All were'} there again.`}` : '';
    const once = r.unsure.length ? `<details class="fold" id="once"><summary>${icon('once')}<span><b>Seen only once: ${r.unsure.length}</b><small>${r.unsure.length === 1 ? 'It was' : 'They were'} not there in the second look, so ${r.unsure.length === 1 ? 'it does' : 'they do'} not count. If one comes back often, look for something that is slow or changes.</small></span>${icon('down', 'turn')}</summary><div>${r.unsure.map(row).join('')}</div></details>` : '';
    const fine = r.accepted.length ? `<details class="fold" id="fine"><summary>${icon('fine')}<span><b>Marked as fine: ${r.accepted.length}</b><small>Not in the list above and without effect on the points, also in later tests.</small></span>${icon('down', 'turn')}</summary><ul class="accepted">${r.accepted.map((e) => `<li>${mark(e.severity)}<div><b>${esc(e.title)}</b><p class="small soft">${esc(method.get(e.method)?.name)}, ${!e.places ? 'everywhere' : e.places.length === 1 ? 'only in this place' : `only in these ${e.places.length} places`}, since ${esc(day(e.since))}</p>${e.why ? `<p class="wrap">${esc(e.why)}</p>` : ''}</div>${live ? `<button type="button" data-unfine="${esc(e.id)}">${icon('undo')}Count it again</button>` : ''}</li>`).join('')}</ul></details>` : '';
    const problems = `<div class="head"><h2>${all ? 'What to fix' : 'Nothing to fix'}</h2><p class="soft">${all ? second : `None of the ${ran.length} tests found a problem${r.accepted.length || r.unsure.length ? ' that counts' : ''}.`}</p></div>${all ? `<div class="filters"><div class="chips" role="group" aria-label="Level"><button type="button" data-f="" aria-pressed="true">All ${all}</button>${SEV.filter((x) => r.totals[x]).map((x) => `<button type="button" data-f="${x}" aria-pressed="false">${mark(x)}${NAME[x]} ${r.totals[x]}</button>`).join('')}</div><select id="by-method" aria-label="Test"><option value="">All tests</option>${used.map((x) => `<optgroup label="${esc(x.name)}">${x.list.length > 1 ? `<option value="g:${x.g}">${esc(x.name)} All</option>` : ''}${x.list.map((m) => `<option value="${m.id}">${esc(m.name)} (${numberOf(m.id)})</option>`).join('')}</optgroup>`).join('')}</select><label class="find">${icon('found')}<input id="by-text" type="search" aria-label="Search in the problems" placeholder="Search"></label><button type="button" id="open-all">Open all</button></div>
<p id="matches" role="status" hidden></p><div id="problems">${levels}</div>` : `<div class="clean">${mark('ok')}</div>`}${once}${fine}`;

    // ---- pages ----
    // The first "page" of an app stands for the whole app, so what concerns the whole app is listed there.
    const isApp = (p) => !web && place.get(p.url) === 1, own = (p) => { const map = new Map(); for (const i of p.issues.filter((x) => (isApp(p) || !x.site) && !x.once && !x.fine)) if (!map.has(i.title)) map.set(i.title, i); return [...map.values()].sort((a, b) => SEV.indexOf(a.severity) - SEV.indexOf(b.severity)); };
    const card = (p) => {
      const [first, ...others] = pictures(p), m = p.metrics || {}, list = own(p), name = p.title || title(p.url), n = Object.fromEntries(SEV.map((s) => [s, list.filter((i) => i.severity === s).length]));
      const facts = [p.status && web && `HTTP ${p.status}`, m.lcp && `main content after ${sec(m.lcp)}`, m.bytes && size(m.bytes), m.requests && many(m.requests, 'file')].filter(Boolean);
      return `<details class="page" id="page-${place.get(p.url)}"><summary>${first ? `<img src="${file(first[1])}" alt="" loading="lazy">` : `<span class="blank">${icon(web ? 'globe' : 'phone')}</span>`}<h3 class="wrap">${esc(name)}</h3>${p.title ? `<p class="soft small wrap">${esc(web ? title(p.url) : isApp(p) ? 'The whole app' : p.url)}</p>` : ''}<ul class="counts small">${counts({ ...n, info: 0 })}</ul></summary>
<div class="inside">${first ? shot(first, name, 'large') : ''}<div>${facts.length ? `<p class="meta">${facts.map((f) => `<span>${esc(f)}</span>`).join('')}</p>` : ''}${list.length ? `<ul class="plain">${list.map((i) => `<li>${mark(i.severity)}<span>${esc(i.title)}</span></li>`).join('')}</ul>` : ''}${others.length ? `<div class="shots">${others.map((s) => `<figure>${shot(s, name)}<figcaption>${esc(s[0])}</figcaption></figure>`).join('')}</div>` : ''}${p.actions?.length ? `<details class="small"><summary>${many(p.actions.length, 'control')} on this ${unit}</summary><ul class="bits">${p.actions.map((a) => `<li>${esc(a.label)}: ${esc(a.result)}</li>`).join('')}</ul></details>` : ''}</div></div></details>`;
    };
    const gallery = (list) => `<div class="gallery${web ? '' : ' phones'}">${list.map(card).join('')}</div>`, few = web ? 12 : 15;
    const pages = looks.length && `${gallery(looks.slice(0, few))}${looks.length > few ? `<details class="fold"><summary>${icon('layers')}<span><b>${looks.length - few} more ${unit}s</b></span>${icon('down', 'turn')}</summary>${gallery(looks.slice(few))}</details>` : ''}`;

    // ---- journeys and personas ----
    const film = (f, name) => (f.video ? `<div class="clip"><video src="${file(f.video)}" controls preload="none"${f.screenshot ? ` poster="${file(f.screenshot)}"` : ''} aria-label="Film of ${esc(name)}"></video></div>` : f.screenshot ? shot(['last screen', f.screenshot], name) : '');
    const flows = [r.login && { ...r.login, name: 'Login steps' }, ...(r.flows || [])].filter(Boolean).map((f) => {
      const view = film(f, f.name), late = f.again === 'passed';
      return `<article class="journey${view ? '' : ' bare'}">${view ? `<div class="film">${view}</div>` : ''}<div><h3>${mark(f.passed ? 'ok' : late ? 'minor' : 'critical')}${esc(f.name)}</h3><p class="soft">${f.passed ? (late ? 'Passed in the second try' : 'Passed') : late ? 'Failed at first, passed in the second try' : f.again ? 'Failed twice' : 'Failed'}, ${sec(f.steps.reduce((s, x) => s + (x.ms || 0), 0))}</p><ol class="steps">${f.steps.map((s) => `<li>${mark(s.ok ? 'ok' : 'critical')}<span class="wrap">${esc(s.step)}</span><time>${sec(s.ms)}</time></li>`).join('')}</ol>${f.passed || !f.error ? '' : `<p class="wrap why">${esc(f.error)}</p>`}</div></article>`;
    }).join('');
    // Who reached which goal. Under the table: every place where somebody was stuck, with the film.
    const who = r.personas, tries = who ? who.people.flatMap((p) => p.results.filter(Boolean).map((x) => ({ ...x, who: p }))) : [], stuck = tries.filter((x) => x.state === 'stuck'), done = tries.filter((x) => x.state !== 'skipped');
    const face = (name) => icon(PEOPLE[name] || 'person');
    const try1 = (x) => (!x ? '' : `<div class="try">${x.state === 'skipped' ? `<i></i><span class="soft">Not tried<small>${esc(x.why)}</small></span>` : `${mark(x.state === 'stuck' ? 'major' : x.again || x.notes ? 'minor' : 'ok')}<span>${x.state === 'stuck' ? 'Got stuck' : 'Reached'}<small>${esc([x.state === 'stuck' && `At "${x.at}"`, x.again && 'Only one of two tries worked', ...(x.notes || []), x.state === 'reached' && `${x.keys ? many(x.keys, 'key press', 'key presses') : many(x.actions, 'step')}, ${sec(x.ms)}`].filter(Boolean).join('. '))}</small></span>`}</div>`);
    const people = who && `${table(['Person', ...who.goals], who.people.map((p) => [`<div class="person">${face(p.name)}<div><b>${esc(p.name)}</b><small>${esc(p.habits.join(', '))}</small></div></div>`, ...who.goals.map((g, i) => try1(p.results[i]))]), 'stack people')}${stuck.length ? `<h3 class="sub">Where they got stuck</h3><div class="stuck${web ? '' : ' upright'}">${stuck.map((x) => `<article>${film(x, `${x.who.name}, ${x.goal}`)}<div class="person">${face(x.who.name)}<div><b>${esc(x.who.name)}: ${esc(x.goal)}</b><p class="wrap">At "${esc(x.at)}": ${esc(x.why)}</p>${x.reason ? `<p class="soft small">The reason is: ${esc(x.reason)}. Without it, the goal is reached.</p>` : ''}</div></div></article>`).join('')}</div>` : ''}`;

    // ---- numbers, app, changes ----
    const l = r.load, s = r.stress, runs = r.runs || [], parts = Object.entries(r.parts || {}).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 8), most = parts[0]?.[1];
    const fact = (list, cls = '') => `<dl class="facts${cls}">${list.filter(Boolean).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;
    const numbers = [
      l && `<article><h3>${many(l.users, 'visitor')} at the same time</h3>${fact([['Requests per second', l.perSecond], ['Half are faster than', `${l.p50} ms`], ['19 of 20 are faster than', `${l.p95} ms`], ['Failed', `${l.errors} of ${l.requests.toLocaleString('en')}`]], ' wide')}</article>`,
      s && s.steps.length > 1 && `<article><h3>${s.broke ? `Fine with up to ${many(s.limit, 'visitor')}` : `No limit found up to ${many(s.limit, 'visitor')}`}</h3><p class="soft small">Waiting time in milliseconds that 19 of 20 requests stay under, by number of visitors</p>${figure({ unit: 'ms', points: s.steps.map((x) => ({ x: x.users, y: x.p95, more: `${x.failed}% failed` })), limit: { y: 2000, name: 'Good: up to 2,000 ms' } })}<details class="small"><summary>Numbers</summary>${table(['#Visitors', '#Half under, ms', '#19 of 20 under, ms', '#Per second', '#Failed'], s.steps.map((x) => [x.users, x.p50, x.p95, x.perSecond, `${x.failed}%`]))}</details><p>${s.recovered ? `Recovered by itself after a sudden peak of ${s.peak} visitors.` : `Did not recover by itself after a sudden peak of ${s.peak} visitors.`}</p></article>`,
    ].filter(Boolean);
    const app = r.app && `${fact([...Object.entries(r.app), r.startTime?.cold && ['Start time', sec(r.startTime.cold)], r.memory && ['Memory', `${r.memory.after.mb} MB`]])}${most ? `<div class="two"><div><h3>What takes space</h3><ul class="bars">${parts.map(([k, v]) => `<li><span>${esc(k)}</span><i style="width:${Math.max(1, (100 * v) / most)}%"></i><b>${size(v)}</b></li>`).join('')}</ul></div><div>${r.permissions?.length ? `<h3>${many(r.permissions.length, 'permission')}</h3><ul class="bits">${r.permissions.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}${r.trackers?.length ? `<h3 class="next">Companies that watch users</h3><ul class="bits">${r.trackers.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}</div></div>` : ''}${runs.length ? `<h3 class="sub">The project's own tests</h3>${table(['Command', 'Result', '#Passed', '#Failed', '#Time'], runs.map((x) => [`<a href="${file(x.file)}">${esc(x.command)}</a>`, `${mark(x.ok ? 'ok' : x.again === 'passed' ? 'minor' : 'critical')}${x.ok ? 'Passed' : x.again === 'passed' ? 'Failed at first, passed in the second try' : x.again ? 'Failed twice' : 'Failed'}`, x.passed ?? '', x.failed ?? '', sec(x.ms)]), 'stack')}` : ''}`;
    // What is new in several places is in the list of problems, with all places. What is fixed is nowhere else, so it is said here which ones are gone when others of the kind are still there.
    const item = (level) => (x) => { const only = x.pages.length === 1 ? x : {}, texts = only === x || level ? [...new Set(x.texts.filter(Boolean).map(String))] : [], left = texts.length - 3; return `<li>${mark(level || x.severity)}<span>${esc(x.title)}${spread(x.pages) && ` <span class="soft">${esc(spread(x.pages))}</span>`}${only.was ? `<span class="soft">, was ${esc(only.was)} before</span>` : ''}${texts.slice(0, 3).map((t) => `<small class="soft wrap">${esc(t.length > 160 ? `${t.slice(0, 158)} …` : t)}</small>`).join('')}${left > 0 ? `<small class="soft">and ${left} more</small>` : ''}</span></li>`; }, past = (r.history || []).filter((x) => x.score !== null);
    // The look before and now lie on top of each other. A slider moves the border between them.
    const look = (v, i) => `<figure class="look${v.screen === 'desktop' || v.screen === 'sideways' ? ' broad' : ''}"><div class="views">${v.before ? `<div class="slide"><img src="${file(v.before)}" alt="Before" loading="lazy"${space(v)}><img class="after" src="${file(v.now)}" alt="Now" loading="lazy"><i></i><input type="range" min="0" max="100" value="50" aria-label="Before on the left, now on the right"></div>` : shot(['now', v.now], title(v.url), '', space(v))}${shot(['differences marked in red', v.diff], title(v.url), '', space(v))}</div><figcaption><b>${esc(title(v.url))}</b>${web ? `<span class="soft">${esc(v.screen)}</span>` : ''}<span>${v.percent}% changed${v.since && v.since < c.previousRun ? `, compared with ${esc(day(v.since))}` : ''}</span>${v.fine ? `<span class="good">${mark('ok')}The new look is right</span>` : ''}${live ? `<button type="button" data-look="${i}"${v.fine ? ' data-undo' : ''}>${v.fine ? `${icon('undo')}Undo` : `${icon('check')}The new look is right`}</button>` : ''}</figcaption></figure>`;
    const changes = c && `${r.score === null ? '' : `<div class="two"><div><h3>${added.length ? `New: ${added.length}` : 'Nothing new'}</h3><ul class="plain">${added.map(item()).join('')}</ul></div><div><h3>${fixed.length ? `Fixed: ${fixed.length}` : 'Nothing fixed'}</h3><ul class="plain">${fixed.map(item('ok')).join('')}</ul></div></div>`}
${c.visual.length ? `<div class="head sub"><h3>${web ? 'Pages' : 'Screens'} that look different: ${c.visual.length}</h3>${live && other > 1 ? `<button type="button" data-look="all">${icon('check')}All new looks are right</button>` : ''}</div><p class="soft">${c.visual.some((v) => v.before) ? 'Before on the left, now on the right. <span class="moves">Move the line to compare.</span> ' : ''}Red marks the differences.${live ? ' A look that is right becomes the picture that the next test compares with.' : ''}</p><div class="looks">${c.visual.map(look).join('')}</div>` : ''}${past.length > 1 && r.score !== null ? `<h3 class="sub">Points in the last ${past.length + 1} tests</h3><div class="narrow">${figure({ top: 100, points: [...past, r].map((x) => ({ x: new Date(x.startedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }), y: x.score, more: when(x.startedAt) })) })}</div>` : ''}`;
    const facts = r.onlyApi ? ['API without web pages'] : web ? [many(r.pagesTested, 'page'), r.linksChecked && many(r.linksChecked, 'link'), r.browsers?.length > 1 && names(r.browsers)] : r.kind === 'code' ? [many(r.app.Files, 'file')] : [r.app.Format || 'iPhone app', r.app.Size, r.devices[0] && called(r.devices[0])];
    // Every test that ran, or that something kept from running, has its line. The others are only named, once for each reason.
    const idle = r.methods.filter((m) => state(m) === 'off'), why = (m) => m.note || 'Not chosen', reasons = [...new Set(idle.map(why))].sort((a, b) => (a === 'Not chosen') - (b === 'Not chosen'));
    const tests = groups.map((x) => ({ ...x, list: x.list.filter((m) => !idle.includes(m)) })).filter((x) => x.list.length).map(({ g, name, list }) => `<section class="tests"><h3>${icon(g)}${esc(name)}</h3><ul>${list.map((m) => `<li>${mark(state(m))}<div><b>${esc(m.name)}</b><p class="small soft">${esc(m.about)}</p></div>${!m.ran ? '<span>Could not run</span>' : m.id === 'regression' ? `<span>${since}</span>` : `<span class="points ${state(m)}"><b>${m.score}</b><i><u style="width:${m.score}%"></u></i></span>`}<p class="small soft wrap">${esc(m.id === 'regression' && c ? `Compared with the test of ${when(c.previousRun)}` : web || !r.devices[0] ? m.note : m.note.replace(` on ${r.devices[0]}`, ''))}</p></li>`).join('')}</ul></section>`).join('')
      + (idle.length ? `<section class="tests"><h3><i class="off"></i>Not tested</h3><ul>${reasons.map((note) => `<li class="idle"><b>${esc(note)}</b><p class="small soft">${esc(names(idle.filter((m) => why(m) === note).map((m) => m.name)))}</p></li>`).join('')}</ul></section>` : '');

    const sections = [
      ['fix', 'What to fix', r.score !== null && problems],
      ['app', r.kind === 'code' ? 'Project' : 'App', app && `<div class="head"><h2>${r.kind === 'code' ? 'About the project' : 'About the app'}</h2></div>${app}`],
      ['journeys', 'Journeys', flows && `<div class="head"><h2>${r.flows ? `${r.flows.filter((f) => f.passed || f.again === 'passed').length} of ${many(r.flows.length, 'user journey')} passed` : 'Login'}</h2></div>${web ? flows : `<div class="upright">${flows}</div>`}`],
      ['personas', 'Personas', who && `<div class="head"><h2>${done.filter((x) => x.state === 'reached').length} of ${done.length} tries by different people reached the goal</h2><p class="soft">${who.auto ? 'No journeys were written, so they looked for the main pages. ' : ''}A normal user came first, to compare.</p></div>${people}`],
      ['load', 'Visitors', numbers.length && `<div class="head"><h2>Many visitors at once</h2></div><div class="${numbers.length > 1 ? 'two' : ''}">${numbers.join('')}</div>`],
      ['changes', 'Changes', c && `<div class="head"><h2>Since the last test${[c.previousScore, r.score].includes(null) ? '' : `: ${c.previousScore === r.score ? `still ${r.score}` : `${c.previousScore} to ${r.score}`} points`}</h2><p class="soft">${when(c.previousRun)}</p></div>${changes}`],
      ['pages', web ? 'Pages' : 'Screens', pages && `<div class="head"><h2>${many(looks.filter((p) => !isApp(p)).length, unit).replace(/^0 .*/, 'Pictures of the app')}</h2><p class="soft">Open one to see its pictures and problems.</p></div>${pages}`],
      ['byhand', 'By hand', r.manual?.length && `<div class="head"><h2>What only people can test</h2><p>Tick off what is done. It is remembered in this browser.</p></div><div class="todo">${r.manual.map((m, i) => `<label><input type="checkbox" id="todo-${i}"><span><b>${esc(m.name)}</b><small>${esc(m.how)}</small></span></label>`).join('')}</div>`],
      ['tests', 'All tests', `<div class="head"><h2>${ran.length} of ${r.methods.length} tests were run</h2></div>${tests}`],
    ].filter(([, , html]) => html);

    const [front, large] = shown[0] || [], phone = web && front?.screenshots.mobile && large[0] === 'desktop' ? ['on a phone', front.screenshots.mobile] : null;
    const scene = !front ? `<div class="show">${pile([...said].sort((a, b) => a.idle - b.idle).map((x) => ({ list: x.list, label: `<h2>${x.title('')}</h2><p>${x.say}</p>` })), web ? 'web' : r.kind === 'code' ? 'code' : 'app', `<b class="wrap">${esc(r.product || r.target)}</b><small>${r.onlyApi ? 'API' : web ? 'Website' : r.kind === 'code' ? 'Source code' : 'App file'}</small>`)}</div>` : web ? `<div class="show${phone ? ' pair' : ''}"><div class="window">${short(front.url) === '/' ? '' : `<p class="wrap">${esc(front.url)}</p>`}${shot(large, front.title || r.target)}</div>${phone ? shot(phone, front.title || r.target, 'handset') : ''}</div>` : `<div class="show"><div class="handsets">${shown.slice(0, 2).map(([p, s]) => shot(s, title(p.url), 'handset')).join('')}</div></div>`;
    return `<main><header class="stage"><div class="say"><p class="who">${icon(r.onlyApi ? 'api' : KIND[r.kind])}<span><b class="wrap">${esc(r.product || r.target)}</b><small>${[r.product && r.target, when(r.startedAt), ...facts, r.durationMs && time(r.durationMs), r.quick && 'quick test'].filter(Boolean).map((x) => `<span>${esc(x)}</span>`).join('')}</small></span></p><h1>${esc(headline(r))}</h1>${r.score === null ? '' : `<div class="score"><p class="big"><b>${r.score}</b><span>of 100 points</span></p>${scale(r)}</div><ul class="counts pills">${counts(r.totals, missing.length ? 'No problems found' : 'Everything passed')}</ul>`}${actions}</div>${scene}</header>${gap}
${shown.length ? board() : ''}<nav class="parts" aria-label="Parts of the report">${sections.map(([id, name]) => `<a href="#${id}">${name}</a>`).join('')}</nav>
${sections.map(([id, , html]) => `<section class="band" id="${id}">${html}</section>`).join('')}</main>
<footer class="end">${logo()}<p>Made by QA Tester. Automatic tests find many problems, but not all.${r.seed ? ` Random tests used the number ${r.seed}. Use it again to repeat them exactly.` : ''}</p></footer>`;
  }

  /**
   * Brings a drawn report to life: filters, tick boxes, pictures, sliders and charts.
   * act: what the buttons of a live report do: { fine(what), unfine(id), look(what) }, each a promise.
   * keep: an object that remembers what is open and filtered when the report is drawn again.
   */
  function wire(el, r, { act, keep = {} } = {}) {
    const $ = (q) => el.querySelector(q), all = (q) => [...el.querySelectorAll(q)], f = keep.f ||= { s: '', m: '', t: '' }, open = keep.open ||= new Set(), rows = all('#problems .problem'), levels = all('#problems .level'), shut = keep.shut ||= new Set(levels.filter((s) => !s.open).map((s) => s.dataset.level));
    const apply = () => {
      let n = 0;
      for (const p of rows) { const ok = (!f.s || p.dataset.s === f.s) && (!f.m || p.dataset.m === f.m || `g:${p.dataset.g}` === f.m) && (!f.t || p.textContent.toLowerCase().includes(f.t)); p.hidden = !ok; n += ok; }
      levels.forEach((s) => { s.hidden = !s.querySelector('.problem:not([hidden])'); s.open = !!(f.s || f.m || f.t) || !shut.has(s.dataset.level); }); // what was searched for is never hidden
      all('[data-f]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.f === f.s));
      const line = $('#matches');
      if (!line) return;
      line.hidden = !(f.s || f.m || f.t);
      line.innerHTML = line.hidden ? '' : `${n ? `${n} of ${many(rows.length, 'problem')}` : 'Nothing matches'} <button type="button">Show all</button>`;
      line.querySelector('button')?.addEventListener('click', () => { Object.assign(f, { s: '', m: '', t: '' }); $('#by-method').value = ''; $('#by-text').value = ''; apply(); });
    };
    const only = (m) => { Object.assign(f, { s: '', t: '', m: [...($('#by-method')?.options || [])].some((o) => o.value === m) ? m : '' }); if (m.startsWith('g:') && !f.m) f.m = m; if ($('#by-method')) { $('#by-method').value = f.m; $('#by-text').value = ''; } apply(); };
    all('[data-f]').forEach((b) => b.addEventListener('click', () => { f.s = b.dataset.f; apply(); }));
    $('#by-method')?.addEventListener('change', (e) => { f.m = e.target.value; apply(); });
    $('#by-text')?.addEventListener('input', (e) => { f.t = e.target.value.trim().toLowerCase(); apply(); });
    all('[data-method]').forEach((a) => a.addEventListener('click', () => only(a.dataset.method)));
    if ($('#by-method')) { $('#by-method').value = f.m; $('#by-text').value = f.t; }
    // One of the gravest problems is open, to show that there is more to read. If possible, it is one with a picture.
    if (!keep.seen && rows[0]) open.add((rows.find((p) => p.dataset.s === rows[0].dataset.s && p.querySelector('.pic')) || rows[0]).dataset.k);
    keep.seen = true;
    levels.forEach((s) => s.firstElementChild.addEventListener('click', () => shut[s.open ? 'add' : 'delete'](s.dataset.level)));
    root.onbeforeprint = () => levels.forEach((s) => { s.open = true; });
    root.onafterprint = apply;
    const more = $('#open-all'), folds = all('.problem, .fold, .page');
    const name = (d) => d.dataset.k || d.id;
    folds.forEach((d) => { if (open.has(name(d))) d.open = true; d.addEventListener('toggle', () => { open[d.open ? 'add' : 'delete'](name(d)); if (more) more.textContent = rows.some((p) => p.open && !p.hidden) && rows.filter((p) => !p.hidden).every((p) => p.open) ? 'Close all' : 'Open all'; }); });
    more?.addEventListener('click', () => { const show = more.textContent === 'Open all'; if (show) { shut.clear(); levels.forEach((s) => { s.open = true; }); } rows.filter((p) => !p.hidden).forEach((p) => { p.open = show; }); });
    apply();

    const key = `qa-${r?.runId || el.ownerDocument?.title || ''}`;
    let done = {};
    try { done = JSON.parse(localStorage.getItem(key)) || {}; } catch { /* private window: ticks are not remembered */ }
    all('.todo input').forEach((i) => { i.checked = !!done[i.id]; i.addEventListener('change', () => { done[i.id] = i.checked; try { localStorage.setItem(key, JSON.stringify(done)); } catch { /* same */ } }); });
    // A link to a page opens its part of the gallery too.
    const reveal = (id) => { for (let d = document.getElementById(id); d && d !== el; d = d.parentElement) if (d.tagName === 'DETAILS') d.open = true; };
    // A film shows its picture and one light button. The browser's own controls come when it plays
    all('.clip').forEach((box) => {
      const film = box.firstElementChild; film.controls = false;
      box.insertAdjacentHTML('beforeend', `<button type="button" class="play" aria-label="Play the ${esc(film.getAttribute('aria-label').toLowerCase())}">${icon('play')}</button>`);
      box.lastElementChild.addEventListener('click', (e) => { e.currentTarget.remove(); film.controls = true; film.focus(); film.play().catch(() => {}); });
    });
    all('a[href^="#"]').forEach((a) => a.addEventListener('click', () => reveal(a.getAttribute('href').slice(1))));
    // The part that is being read is marked in the menu.
    const links = new Map(all('.parts a').map((a) => [a.hash.slice(1), a]));
    if (links.size && root.IntersectionObserver) {
      const seen = new Set(), watch = new IntersectionObserver((list) => { for (const e of list) seen[e.isIntersecting ? 'add' : 'delete'](e.target.id); const now = [...links.keys()].find((id) => seen.has(id)); links.forEach((a, id) => { if (id === now) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); }); }, { rootMargin: '-90px 0px -55%' });
      all('main > .band').forEach((s) => watch.observe(s));
    }
    // Pictures open large in the same page. Without this script they are ordinary links.
    all('a.pic').forEach((a) => a.addEventListener('click', (e) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      const box = document.createElement('dialog'), close = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Close' });
      box.className = 'zoom';
      const whole = a.dataset.whole && JSON.parse(a.dataset.whole), src = a.getAttribute('href'); // a proof: the whole picture, moved to the marked place
      if (whole) { box.innerHTML = `<div class="whole" style="width:clamp(${Math.min(900, whole.size[0])}px,min(96vw,calc((94vh - 60px)*${(whole.size[0] / whole.size[1]).toFixed(3)})),${whole.size[0]}px)">${marked(esc(src), whole, [0, 0, ...whole.size], a.querySelector('img').alt, { now: true })}</div>`; box.prepend(close); }
      else box.append(close, Object.assign(document.createElement('img'), { src, alt: a.firstElementChild.alt }));
      box.addEventListener('click', (x) => { if (!/^(IMG|I|EM)$/.test(x.target.tagName)) box.close(); });
      box.addEventListener('close', () => { box.remove(); a.focus(); });
      el.append(box); box.showModal();
      box.querySelector('.whole i')?.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    }));
    // A problem in several places: each small picture shows its own place, way and details.
    all('[data-show]').forEach((b) => b.addEventListener('click', () => {
      b.closest('.inside').querySelectorAll('[data-place]').forEach((x) => { x.hidden = x.dataset.place !== b.dataset.show; });
      b.parentElement.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', x === b));
    }));
    all('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
      const word = b.lastElementChild, before = word.textContent, done = await copy(b.dataset.copy, b);
      word.textContent = done ? 'Copied' : 'Press Ctrl+C to copy'; b.setAttribute('aria-live', 'polite');
      setTimeout(() => { word.textContent = before; }, 2500);
    }));
    // A table that is wider than its place can be moved with the keyboard too.
    all('.scroll').forEach((box) => new ResizeObserver(() => { const wide = box.scrollWidth > box.clientWidth; for (const [k, v] of [['tabindex', 0], ['role', 'group'], ['aria-label', 'Table']]) if (wide) box.setAttribute(k, v); else box.removeAttribute(k); }).observe(box));
    all('.slide input').forEach((i) => { const move = () => i.parentElement.style.setProperty('--x', `${i.value}%`); i.addEventListener('input', move); move(); });
    if (act) decide(el, r, all, act);
    for (const box of all('[data-chart]')) {
      const data = JSON.parse(box.dataset.chart), tip = document.createElement('div');
      let at = -1;
      tip.className = 'tip'; tip.hidden = true;
      const show = (i) => {
        const dots = box.querySelectorAll('circle'), p = data.points[i];
        if (!p) { tip.hidden = true; at = -1; return; }
        at = i; tip.hidden = false; tip.replaceChildren(Object.assign(document.createElement('b'), { textContent: `${p.y.toLocaleString('en')} ${data.unit || ''}` }), `${p.x}${p.more ? `, ${p.more}` : ''}`);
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

  /** Puts a text into the clipboard. Where the browser does not allow that, the old way through a selected field may still work. */
  async function copy(text, button) {
    try { await navigator.clipboard.writeText(text); return true; } catch { /* the page is in a frame, or it was opened as a file */ }
    const field = Object.assign(document.createElement('textarea'), { value: text, className: 'unseen', readOnly: true });
    button.after(field); field.select();
    let done = false;
    try { done = document.execCommand('copy'); } catch { /* the text stays selected */ }
    if (done) { field.remove(); button.focus(); } else field.addEventListener('blur', () => field.remove());
    return done;
  }
  /** The buttons with which somebody decides what is fine. */
  function decide(el, r, all, act) {
    const busy = async (button, work) => { button.disabled = true; try { await work(); } catch (e) { button.disabled = false; let p = button.parentElement.querySelector('.error'); if (!p) button.parentElement.append(p = Object.assign(document.createElement('p'), { className: 'error' })); p.setAttribute('role', 'alert'); p.innerHTML = `${mark('critical')}<span>${esc(e.message)}</span>`; } };
    all('[data-fine]').forEach((b) => b.addEventListener('click', () => {
      const row = b.closest('.problem'), [method] = row.dataset.k.split('|'), title = row.dataset.k.slice(method.length + 1), form = document.createElement('form');
      form.className = 'panel';
      form.innerHTML = `${'whole' in b.dataset ? '' : `<fieldset><legend>Where is it fine?</legend><label class="tick"><input type="radio" name="where" value="" checked><span>Only on ${esc(b.dataset.places)}</span></label><label class="tick"><input type="radio" name="where" value="all"><span>Everywhere, also where it turns up later</span></label></fieldset>`}<label><span>Why? You can leave this empty</span><input name="why" type="text" maxlength="300" placeholder="Planned for March" autocomplete="off"></label><p class="small soft">It no longer counts, in this report and in later tests. If it gets worse, it comes back.</p><div class="row"><button class="main">Mark as fine</button><button type="button">Cancel</button></div>`;
      const [save, cancel] = form.querySelectorAll('button');
      b.hidden = true; b.after(form);
      form.querySelector('input').focus();
      cancel.addEventListener('click', () => { form.remove(); b.hidden = false; b.focus(); });
      form.addEventListener('submit', (e) => { e.preventDefault(); busy(save, () => act.fine({ method, title, everywhere: new FormData(form).get('where') === 'all', why: new FormData(form).get('why') })); });
    }));
    all('[data-unfine]').forEach((b) => b.addEventListener('click', () => busy(b, () => act.unfine(b.dataset.unfine))));
    all('[data-look]').forEach((b) => b.addEventListener('click', () => { const v = r.comparison.visual[b.dataset.look]; busy(b, () => act.look({ ...(v && { url: v.url, screen: v.screen }), undo: 'undo' in b.dataset })); }));
  }

  root.QAView = { render, wire, copy, headline, chart, cover, counts, esc, icon, logo, mark, pile, when, day, time, many, names, table, KIND, PEOPLE };
  if (typeof module === 'object' && module.exports) module.exports = root.QAView;
}(typeof window === 'object' ? window : globalThis));
