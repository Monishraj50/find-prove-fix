// The dashboard. All data comes from `api`, so the prototype can use the same page with recorded results.
(function () {
  'use strict';
  const { render, wire, headline, esc, mark, when, many } = window.QAView;
  const $ = (id) => document.getElementById(id), all = (q, el = document) => [...el.querySelectorAll(q)];

  // ---- the server ----
  const ask = async (path, options) => {
    const answer = await fetch(path, options).catch(() => { throw new Error('The dashboard does not answer. Is it still running?'); }), body = await answer.json().catch(() => ({}));
    if (!answer.ok) throw new Error(body.error || `The dashboard answered with HTTP ${answer.status}`);
    return body;
  };
  const send = (path, body) => ask(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const api = window.QA_API || {
    methods: () => ask('/api/methods'), phones: () => ask('/api/phones'), running: () => ask('/api/tests'), start: (settings) => send('/api/tests', settings), stop: (id) => send(`/api/tests/${id}/stop`, {}),
    reports: () => ask('/api/reports'), report: (id) => ask(`/api/reports/${id}`), remove: (id) => ask(`/api/reports/${id}`, { method: 'DELETE' }), folder: (id) => `/reports/${id}/`,
    downloads: (id) => [['Save as PDF', `/api/reports/${id}/pdf`], ['Save everything (ZIP)', `/api/reports/${id}/zip`], ['Save the list (CSV)', `/api/reports/${id}/csv`]],
    upload: (file, onPart) => new Promise((resolve, reject) => {
      const x = new XMLHttpRequest();
      x.open('POST', `/api/files?name=${encodeURIComponent(file.name)}`);
      x.setRequestHeader('Content-Type', 'application/octet-stream');
      x.upload.onprogress = (e) => onPart(Math.round((100 * e.loaded) / (e.total || 1)));
      x.onload = () => { let r = {}; try { r = JSON.parse(x.response); } catch { /* reported below */ } if (x.status === 200) resolve(r.id); else reject(new Error(r.error || 'The file could not be sent')); };
      x.onerror = () => reject(new Error('The file could not be sent. Is the dashboard still running?'));
      x.send(file);
    }),
    watch(id, onEvent) {
      const s = new EventSource(`/api/tests/${id}/events`);
      s.onmessage = (e) => onEvent(JSON.parse(e.data));
      s.onerror = () => { if (s.readyState === 2) onEvent({ phase: 'error', message: 'The connection to the test was lost' }); };
      return () => s.close();
    },
  };

  // ---- the form ----
  let known, kind = 'web', phones = null, unwatch = null;
  const without = new Set(); // personas that are switched off
  const picked = {}; // for each kind of target the tests that are switched on
  const depth = () => document.querySelector('[name=depth]:checked').value;
  const list = () => (kind === 'app' ? (/\.ipa$/i.test($('sample')?.value || $('file')?.files[0]?.name || '') ? 'ios' : 'android') : kind);
  const allowed = () => $(kind === 'code' ? 'trusted' : 'allowed').checked;
  const phone = () => $('phone')?.value || '';
  /** Why a test cannot run with the present settings, or ''. */
  const blocked = (m) => (m.mac ? 'Needs a Mac with Xcode. Not possible yet' : m.phone && !phone() ? 'Needs a connected Android phone' : m.permission && !allowed() ? 'Needs the permission above' : '');
  const TIME = { web: ['about 2 to 5 minutes', 'about 1 minute'], android: ['a few seconds', 'a few seconds'], ios: ['a few seconds', 'a few seconds'], code: ['under a minute', 'a few seconds'] };

  function refresh() {
    const l = list(), every = known.methods[l], possible = every.filter((m) => !blocked(m)), quick = possible.filter((m) => m.quick || (m.phone && !m.long)), own = depth() === 'own', now = [kind, phone() && 'phone'];
    all('[data-for]').forEach((e) => { e.hidden = !e.dataset.for.split(' ').some((k) => now.includes(k)); });
    all('[data-kind]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.kind === kind));
    $('login').placeholder = `${kind === 'web' ? 'open /login\n' : ''}fill Email with me@example.com\nfill Password with my-password\nclick Log in`;
    $('flows').placeholder = kind === 'web' ? 'test: Buy something\nopen /shop\nclick Put in cart\nexpect text In your cart' : 'test: Log in\nclick Sign in\nfill Email with me@example.com\nexpect text Welcome';
    drawPeople();
    const long = phone() ? ['about 15 minutes', 'about 8 minutes'] : TIME[l];
    $('full-info').textContent = `${many(possible.length, 'test')}, ${long[0]}`;
    $('quick-info').textContent = `${many(quick.length, 'test')}, ${long[1]}`;
    picked[l] ||= new Set(every.map((m) => m.id));
    $('own-info').textContent = own ? `${possible.filter((m) => picked[l].has(m.id)).length} of ${possible.length} selected` : 'Pick each test yourself';
    // The same list twice: to choose from, or to show what the chosen test covers.
    const columns = (line) => `<div class="choose">${Object.entries(known.groups).map(([g, title]) => { const some = every.filter((m) => m.group === g); return some.length ? `<fieldset><legend>${esc(title)}</legend>${some.map((m) => line(m, blocked(m))).join('')}</fieldset>` : ''; }).join('')}</div>`;
    $('own').hidden = !own; $('covers').hidden = own;
    if (own) {
      const focus = document.activeElement?.dataset?.test;
      $('choose').innerHTML = columns((m, no) => `<label><input type="checkbox" data-test="${m.id}"${no ? ' disabled' : picked[l].has(m.id) ? ' checked' : ''}><span>${esc(m.name)}<small>${esc(no || m.about)}</small></span></label>`);
      if (focus) document.querySelector(`[data-test="${focus}"]`)?.focus();
    } else {
      const run = depth() === 'quick' ? quick : possible;
      $('covers').innerHTML = `<div><h2 style="margin-bottom:20px">${run.length} of ${every.length} tests will run</h2>${columns((m, no) => { const yes = run.includes(m); return `<p class="${yes ? '' : 'soft'}">${yes ? mark('ok') : '<span></span>'}<span>${esc(m.name)}<small>${esc(no || (yes ? m.about : 'Only in the full test'))}</small></span></p>`; })}</div>`;
    }
  }
  /** The personas for this kind of product. What was switched off stays off. */
  function drawPeople() {
    const people = known.personas[kind === 'app' ? 'android' : 'web'], box = $('personas');
    if (box.dataset.kind === kind) return;
    box.dataset.kind = kind;
    box.innerHTML = people.map((p) => `<label title="${esc(p.about)}"><input type="checkbox" value="${esc(p.id)}"${without.has(p.id) ? '' : ' checked'}>${esc(p.name)}</label>`).join('');
  }
  async function lookForPhones() {
    $('phone-box').innerHTML = '<p class="soft">Looking for a connected phone …</p>';
    const { phones: found, why } = await api.phones().catch((e) => ({ phones: [], why: e.message }));
    phones = found;
    const ready = found.filter((p) => p.state === 'device');
    $('phone-box').innerHTML = ready.length ? `<label class="field"><span>Where to test</span><select id="phone"><option value="">Only the app file</option>${ready.map((p) => `<option value="${esc(p.serial)}">The app file and this ${/^emulator-/.test(p.serial) ? 'virtual phone' : 'phone'}: ${esc(p.model)}${ready.some((x) => x !== p && x.model === p.model) ? ` (${esc(p.serial)})` : ''}</option>`).join('')}</select></label>`
      : `<details class="more"><summary>${found.length ? `${esc(found[0].model)} is connected but not ready (${esc(found[0].state)})` : 'Also use the app on an Android phone: none is connected'}</summary><div><p>${why ? esc(why) : 'On the phone, switch on "USB debugging" in the developer options. Connect it with a cable, unlock it and tap "Allow". Best use a phone without private data: the app is installed, used at random and removed again. No phone? A virtual phone from Google\'s free Android Studio works too.'}</p><p><button type="button" id="look">Look again</button></p></div></details>`;
    $('phone')?.addEventListener('change', refresh);
    $('look')?.addEventListener('click', lookForPhones);
    refresh();
  }
  const complain = (text) => { $('error').hidden = !text; $('error').innerHTML = text ? `${mark('critical')}<span>${esc(text)}</span>` : ''; };
  const choose = (to) => { kind = to; complain(''); if (kind === 'app' && !phones) lookForPhones(); refresh(); };

  all('[data-kind]').forEach((b) => b.addEventListener('click', () => choose(b.dataset.kind)));
  for (const id of ['depth', 'allowed', 'trusted', 'file']) $(id).addEventListener('change', () => { complain(''); refresh(); });
  $('personas').addEventListener('change', (e) => without[e.target.checked ? 'delete' : 'add'](e.target.value));
  $('choose').addEventListener('change', (e) => { picked[list()][e.target.checked ? 'add' : 'delete'](e.target.dataset.test); refresh(); });
  $('all').addEventListener('click', () => { picked[list()] = new Set(known.methods[list()].map((m) => m.id)); refresh(); });
  $('nothing').addEventListener('click', () => { picked[list()] = new Set(); refresh(); });

  $('form').addEventListener('submit', async (event) => {
    event.preventDefault();
    complain('');
    const number = (id) => ($(id).value === '' ? undefined : Number($(id).value)), ticks = (id) => all('input:checked', $(id)).map((i) => i.value), l = list();
    const s = { kind, target: ($('sample') && kind === 'app' ? $('sample') : $({ web: 'address', app: 'file', code: 'folder' }[kind])).value.trim(), quick: depth() === 'quick', authorized: allowed(), seed: number('seed'), login: $('login').value, flows: $('flows').value };
    if (kind !== 'code') Object.assign(s, { personas: ticks('personas'), ownPersonas: $('own-personas').value });
    if (kind === 'web') Object.assign(s, { maxPages: number('most-pages'), devices: ticks('screens'), browsers: ticks('browsers'), api: $('api').value, openapi: $('openapi').value.trim(), load: { users: number('users'), seconds: number('seconds') }, stress: { maxUsers: number('max-users') } });
    if (kind === 'app') Object.assign(s, { authorized: false, phone: phone(), minutes: number('minutes'), replace: $('replace').checked });
    if (depth() === 'own') { s.only = known.methods[l].filter((m) => picked[l].has(m.id) && !blocked(m)).map((m) => m.id); if (!s.only.length) return complain('Select at least one test'); }
    $('go').disabled = true;
    try {
      if (kind === 'app' && !$('sample')) {
        const [file] = $('file').files;
        if (!file) throw new Error('Choose an app file first');
        s.target = await api.upload(file, (part) => { $('go').textContent = `Sending ${part}%`; });
      }
      const { id } = await api.start(s);
      location.hash = `run-${id}`;
    } catch (e) { complain(e.message); } finally { $('go').disabled = false; $('go').textContent = 'Start test'; }
    return undefined;
  });

  // ---- earlier tests ----
  const KIND = { web: 'Website', android: 'Android app', ios: 'iPhone app', code: 'Source code' };
  function trend(scores) {
    if (scores.length < 2) return '';
    const x = (i) => 4 + (i * 112) / (scores.length - 1), y = (v) => 28 - (v * 24) / 100;
    return `<svg class="spark" viewBox="0 0 120 32" role="img" aria-label="Points in the last tests: ${scores.join(', ')}"><path d="M${scores.map((v, i) => `${x(i)} ${y(v)}`).join('L')}"/><circle cx="116" cy="${y(scores.at(-1))}" r="4"/></svg>`;
  }
  async function earlier() {
    const [reports, running] = await Promise.all([api.reports(), api.running()]), box = $('earlier');
    box.hidden = !reports.length && !running.length;
    const row = (r) => {
      const scores = reports.filter((o) => o.kind === r.kind && o.key === r.key && o.startedAt <= r.startedAt).slice(0, 10).map((o) => o.score).reverse();
      return `<tr><td><a class="wrap" href="#report-${esc(r.id)}"><b>${esc(r.target)}</b></a><br><span class="soft small">${r.onlyApi ? 'API' : KIND[r.kind]}${r.quick ? ', quick test' : ''}, ${esc(when(r.startedAt))}</span></td><td data-l="Grade:"><span class="g">${esc(r.grade)}</span></td><td class="n" data-l="Points:">${r.score}</td><td>${trend(scores)}</td><td><ul class="counts small">${['critical', 'major', 'minor'].filter((s) => r.totals[s]).map((s) => `<li>${mark(s)}${r.totals[s]} ${s}</li>`).join('') || `<li>${mark('ok')}No problems</li>`}</ul></td><td class="n"><button type="button" data-remove="${esc(r.id)}" aria-label="Delete the report of ${esc(r.target)}, ${esc(when(r.startedAt))}">Delete</button></td></tr>`;
    };
    box.innerHTML = `<div>${running.length ? `<h2>Running now</h2><ul class="changes" style="margin:14px 0 34px">${running.map((j) => `<li><span></span><a class="wrap" href="#run-${esc(j.id)}">${esc(j.name)}: ${j.status === 'waiting' ? 'waiting' : `${j.percent}%`}</a></li>`).join('')}</ul>` : ''}
${reports.length ? `<h2 style="margin-bottom:14px">Earlier tests</h2><div class="scroll"><table class="stack history"><thead><tr><th>Tested</th><th>Grade</th><th class="n">Points</th><th>Trend</th><th>Problems</th><th><span class="unseen">Delete</span></th></tr></thead><tbody>${reports.map(row).join('')}</tbody></table></div>` : ''}</div>`;
    all('[data-remove]', box).forEach((b) => {
      b.addEventListener('click', async () => {
        if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Really delete?'; return; }
        await api.remove(b.dataset.remove);
        await earlier();
        $('news').textContent = 'The report was deleted';
      });
      b.addEventListener('blur', () => { delete b.dataset.sure; b.textContent = 'Delete'; });
    });
  }

  // ---- a running test ----
  function follow(id) {
    const say = (e) => {
      const p = Math.max(Number($('track').getAttribute('aria-valuenow')) || 0, e.percent || 0);
      $('percent').textContent = `${p}%`; $('track').setAttribute('aria-valuenow', p); $('track').firstElementChild.style.width = `${p}%`;
      const before = $('now-doing').textContent;
      if (!e.message || e.message === 'Done' || e.message === before) return;
      $('now-doing').textContent = e.message;
      if (before) { const li = document.createElement('li'); li.textContent = before; $('log').prepend(li); }
    };
    $('run-name').textContent = 'The test is running'; $('now-doing').textContent = ''; $('log').replaceChildren(); $('track').setAttribute('aria-valuenow', 0); $('stop').hidden = false; $('stop').disabled = false;
    say({ message: 'Starting', percent: 0 });
    unwatch = api.watch(id, (e) => {
      say(e);
      if (!/^(done|error|stopped)$/.test(e.phase)) return;
      unwatch?.(); unwatch = null;
      if (e.phase === 'done') { location.replace(`#report-${id}`); return; }
      $('run-name').textContent = e.phase === 'stopped' ? 'The test was stopped' : 'The test could not finish';
      $('stop').hidden = true; $('news').textContent = e.message;
    });
    $('stop').onclick = async () => { $('stop').disabled = true; $('now-doing').textContent = 'Stopping …'; try { await api.stop(id); } catch (e) { $('now-doing').textContent = e.message; } };
  }

  // ---- a report ----
  async function open(id) {
    const box = $('report');
    box.innerHTML = '<div class="band"><p>Loading the report …</p></div>';
    try {
      const r = await api.report(id), links = api.downloads(id);
      box.innerHTML = render(r, { base: api.folder(id), actions: `<p class="actions"><button type="button" id="again">Test again</button>${links.map(([name, href]) => `<a class="button" href="${esc(href)}">${esc(name)}</a>`).join('')}</p>` });
      wire(box, r);
      $('again').addEventListener('click', () => { choose({ web: 'web', code: 'code' }[r.kind] || 'app'); if (r.kind === 'web') $('address').value = r.target; if ($('sample') && kind === 'app') $('sample').value = r.target; if (r.kind === 'code') $('folder').value = r.folder; location.hash = 'start'; });
      document.title = `${headline(r)}: ${r.target}`;
      const pdf = box.querySelector('[href$="/pdf"]'), name = pdf?.textContent;
      pdf?.addEventListener('click', async (e) => {
        e.preventDefault();
        if (pdf.textContent !== name) return;
        pdf.textContent = 'Making the PDF …';
        try {
          const answer = await fetch(pdf.href);
          if (!answer.ok) throw new Error();
          const a = document.createElement('a');
          a.href = URL.createObjectURL(await answer.blob()); a.download = answer.headers.get('content-disposition')?.match(/filename="(.+?)"/)?.[1] || 'report.pdf';
          a.click(); URL.revokeObjectURL(a.href); pdf.textContent = name;
        } catch { pdf.textContent = 'The PDF could not be made'; }
      });
    } catch (e) { box.innerHTML = `<div class="band"><h1 tabindex="-1">This report cannot be shown</h1><p>${esc(e.message)}</p></div>`; }
  }
  // Links inside a report scroll to their part and leave the address as it is.
  $('report').addEventListener('click', (e) => {
    const link = e.target.closest('a[href^="#"]'), goal = link && $(link.hash.slice(1));
    if (!goal) return;
    e.preventDefault();
    goal.scrollIntoView();
    goal.tabIndex = -1; goal.focus({ preventScroll: true });
  });

  /** The prototype has recorded results of a few targets. They take the place of the file, and are filled in already. */
  function offerSamples({ web, app, code }) {
    const pick = document.createElement('select');
    pick.id = 'sample'; pick.dataset.for = 'app'; pick.setAttribute('aria-label', 'Sample app');
    pick.innerHTML = app.map((name) => `<option>${esc(name)}</option>`).join('');
    $('file').replaceWith(pick);
    pick.addEventListener('change', refresh);
    [$('address').value] = web; [$('folder').value] = code;
  }

  // ---- moving between the parts ----
  async function show() {
    const [, part, id] = location.hash.match(/^#(run|report)-([\w-]+)$/) || [0, 'start'];
    unwatch?.(); unwatch = null;
    for (const p of ['start', 'run', 'report']) $(p).hidden = p !== part;
    document.title = 'QA Tester';
    if (part === 'start') await earlier().catch((e) => complain(e.message));
    if (part === 'run') follow(id);
    if (part === 'report') await open(id);
    scrollTo(0, 0);
    const h = document.querySelector(`#${part} h1`);
    if (h && show.again) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
    show.again = true;
  }
  (async () => {
    try { known = await api.methods(); } catch (e) {
      complain(e.message);
      const again = document.createElement('button');
      again.type = 'button'; again.textContent = 'Try again'; again.onclick = () => location.reload();
      $('error').append(again); return;
    }
    $('screens').innerHTML = known.screens.map((s) => `<label><input type="checkbox" value="${s.id}" checked>${esc(s.name)}</label>`).join('');
    $('browsers').innerHTML = known.browsers.map((s) => `<label><input type="checkbox" value="${s.id}" checked>${esc(s.name)}</label>`).join('');
    if (api.samples) offerSamples(api.samples);
    refresh();
    addEventListener('hashchange', show);
    await show();
  })();
}());
