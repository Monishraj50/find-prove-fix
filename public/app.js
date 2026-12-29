// The dashboard. All data comes from `api`, so the prototype can use the same page with recorded results.
(function () {
  'use strict';
  const { render, wire, copy, headline, esc, icon, logo, mark, pile, when, many, names, counts, KIND, PEOPLE } = window.QAView;
  const $ = (id) => document.getElementById(id), all = (q, el = document) => [...el.querySelectorAll(q)], html = (el, text) => { el.innerHTML = text; };
  all('[data-icon]').forEach((e) => { e.outerHTML = icon(e.dataset.icon, e.dataset.class); });
  all('[data-logo]').forEach((e) => { e.outerHTML = logo(); });

  // ---- the server ----
  const ask = async (path, options) => {
    const answer = await fetch(path, options).catch(() => { throw new Error('The dashboard does not answer. Is it still running?'); }), body = await answer.json().catch(() => ({}));
    if (!answer.ok) throw new Error(body.error || `The dashboard answered with HTTP ${answer.status}`);
    return body;
  };
  const send = (path, body) => ask(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const api = window.QA_API || {
    methods: () => ask('/api/methods'), phones: () => ask('/api/phones'), running: () => ask('/api/tests'), start: (settings) => send('/api/tests', settings), stop: (id) => send(`/api/tests/${id}/stop`, {}),
    reports: () => ask('/api/reports'), report: (id) => ask(`/api/reports/${id}`), remove: (id) => ask(`/api/reports/${id}`, { method: 'DELETE' }), sample: () => send('/api/sample', {}), folder: (id) => `/reports/${id}/`,
    fine: (id, what) => send(`/api/reports/${id}/fine`, what), unfine: (id, entry) => ask(`/api/reports/${id}/fine/${entry}`, { method: 'DELETE' }), look: (id, what) => send(`/api/reports/${id}/look`, what),
    downloads: (id) => [['Save as PDF', `/api/reports/${id}/pdf`, 'pdf'], ['Everything (ZIP)', `/api/reports/${id}/zip`, 'zip'], ['List (CSV)', `/api/reports/${id}/csv`, 'table']],
    upload: (file, onPart) => new Promise((resolve, reject) => {
      const x = new XMLHttpRequest();
      x.open('POST', `/api/files?name=${encodeURIComponent(file.name)}`);
      x.setRequestHeader('Content-Type', 'application/octet-stream');
      x.upload.onprogress = (e) => onPart(Math.round((100 * e.loaded) / (e.total || 1)));
      x.onload = () => { let r = {}; try { r = JSON.parse(x.response); } catch { /* reported below */ } if (x.status === 200) resolve(r.id); else reject(new Error(r.error || 'The file could not be sent')); };
      x.onerror = () => reject(new Error('The file could not be sent. If it has changed, choose it again'));
      x.send(file);
    }),
    watch(id, onEvent) {
      const s = new EventSource(`/api/tests/${id}/events`);
      s.onmessage = (e) => onEvent(JSON.parse(e.data));
      s.onerror = () => { if (s.readyState === 2) onEvent({ phase: 'error', message: 'The connection to the test was lost' }); };
      return () => s.close();
    },
  };

  /** A short message at the bottom of the page. action: [text, what happens]. */
  let quiet;
  const hush = () => { clearTimeout(quiet); $('news').className = 'unseen'; $('news').textContent = ''; };
  function toast(text, action) {
    const box = $('news');
    clearTimeout(quiet);
    box.className = 'toast'; box.textContent = '';
    const line = document.createElement('span');
    line.textContent = text; box.append(line);
    if (action) { const b = Object.assign(document.createElement('button'), { type: 'button', textContent: action[0] }); b.addEventListener('click', () => { hush(); action[1](); }); box.append(b); }
    const later = () => { quiet = setTimeout(() => (box.matches(':hover,:focus-within') ? later() : hush()), action ? 12000 : 5000); };
    later();
  }

  // ---- the form ----
  /** An address without the name and the password of a protected server (src/settings.js). */
  const bare = (address) => address.replace(/^((?:[a-z][a-z\d+.-]*:)?\/\/)?(?:[^/?#]|\?\?\?)*@/i, '$1');
  let known, kind = 'web', phones = null, unwatch = null, usual = '', shop = '', named = {}; // usual: the phone of the test that is repeated. shop: the address of the sample shop. named: the name of a product, from a report, and its address
  const typed = new Map(); // what was written for each test that was started here, with its passwords. This is not saved anywhere
  const without = new Set(); // personas that are switched off
  const picked = {}; // for each kind of target the tests that are switched on
  const depth = () => document.querySelector('[name=depth]:checked').value;
  const list = () => (kind === 'app' ? (/\.ipa$/i.test($('sample')?.value || $('file')?.files[0]?.name || '') ? 'ios' : 'android') : kind);
  const allowed = () => $(kind === 'code' ? 'trusted' : 'allowed').checked;
  const phone = () => (list() === 'android' && $('phone')?.value) || '';
  /** Why a test cannot run with the present settings, or ''. */
  const blocked = (m) => (m.mac ? 'Needs a Mac with Xcode. Not possible yet' : m.phone && !phone() ? 'Needs a connected Android phone' : m.permission && !allowed() ? `Switch on "${kind === 'code' ? 'Also run the project\'s own tests' : 'This is my website'}" for this test` : '');
  const TIME = { web: ['2 to 5 minutes', '1 minute'], android: ['a few seconds', 'a few seconds'], ios: ['a few seconds', 'a few seconds'], code: ['under a minute', 'a few seconds'] };

  function refresh() {
    const l = list(), every = known.methods[l], possible = every.filter((m) => !blocked(m)), quick = possible.filter((m) => m.quick || (m.phone && !m.long)), own = depth() === 'own', now = [kind, l, phone() && 'phone'];
    all('[data-for]').forEach((e) => { e.hidden = !e.dataset.for.split(' ').some((k) => now.includes(k)); });
    all('[data-kind]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.kind === kind));
    $('login').placeholder = `${kind === 'web' ? 'open /login\n' : ''}fill Email with me@example.com\nfill Password with my-password\nclick Log in`;
    $('flows').placeholder = kind === 'web' ? 'test: Buy something\nopen /shop\nclick Put in cart\nexpect text In your cart' : 'test: Log in\nclick Sign in\nfill Email with me@example.com\nexpect text Welcome';
    $('more-info').textContent = kind === 'web' ? 'Pages, screens, personas, login, journeys, API and visitors' : 'Personas, login, journeys and time';
    drawPeople();
    const long = phone() ? ['15 to 45 minutes', '10 to 25 minutes'] : TIME[l], about = (t) => (/^\d/.test(t) ? `about ${t}` : t);
    picked[l] ||= new Set(every.map((m) => m.id));
    const mine = possible.filter((m) => picked[l].has(m.id));
    $('full-info').textContent = `${many(possible.length, 'test')}, ${long[0]}`;
    $('quick-info').textContent = `${many(quick.length, 'test')}, ${long[1]}`;
    $('own-info').textContent = own ? `${mine.length} of ${possible.length} selected` : 'Pick each test yourself';
    drawPlan(l, every, { full: possible, quick, own: mine }[depth()], about(long[depth() === 'quick' ? 1 : 0]));
    $('own').hidden = !own;
    if (own) {
      const focus = document.activeElement?.dataset?.test;
      html($('choose'), `<div class="choose">${Object.entries(known.groups).map(([g, title]) => { const some = every.filter((m) => m.group === g); return some.length ? `<fieldset><legend>${icon(g)}${esc(title)}</legend>${some.map((m) => { const no = blocked(m); return `<label class="tick"><input type="checkbox" data-test="${m.id}"${no ? ' disabled' : picked[l].has(m.id) ? ' checked' : ''}><span>${esc(m.name)}<small>${esc(no || m.about)}</small></span></label>`; }).join('')}</fieldset>` : ''; }).join('')}</div>`);
      if (focus) document.querySelector(`[data-test="${focus}"]`)?.focus();
    }
  }
  /** The groups that have tests for this kind of product: [group, name, tests]. */
  const grouped = (l) => Object.entries(known.groups).map(([g, name]) => [g, name, known.methods[l].filter((m) => m.group === g)]).filter(([, , some]) => some.length);
  /** What lies at the bottom of the pile: the product, by its name as soon as there is one. */
  const thing = (name) => `<b class="wrap" data-thing>${esc(name)}</b><small>${{ web: 'Your website', app: 'Your app', code: 'Your project' }[kind]}</small>`;
  const nameIt = () => { const box = document.querySelector('#plan [data-thing]'), value = kind === 'app' ? $('sample')?.value || $('file')?.files[0]?.name : $(kind === 'web' ? 'address' : 'folder').value; if (box) box.textContent = bare((value || '').trim()).replace(/^https?:\/\//, '').slice(0, 60) || { web: 'www.my-website.com', app: 'my-app.apk', code: 'my-shop' }[kind]; };
  /** What will be tested: one key for each test. The keys stay the same elements, so that they can change softly. */
  function drawPlan(l, every, run, time) {
    const box = $('plan');
    if (box.dataset.list !== l) {
      box.dataset.list = l;
      html(box, `<p class="total"><b></b><span></span></p>${pile(grouped(l).map(([g, name, some]) => ({ list: some.map((m) => ({ id: m.id })), label: `<b>${esc(name)}</b><small data-count="${g}"></small>`, open: `<ul>${some.map((m) => `<li data-line="${m.id}"><b>${esc(m.name)}</b><small></small></li>`).join('')}</ul>` })), kind, thing(''))}`);
    }
    nameIt();
    box.querySelector('.total b').textContent = run.length;
    html(box.querySelector('.total span'), `${run.length === every.length ? `${run.length === 1 ? 'test' : 'tests'} will run` : `of ${every.length} tests will run`}<small>${esc(time)}</small>`);
    for (const m of every) {
      const yes = run.includes(m), line = box.querySelector(`[data-line="${m.id}"]`);
      box.querySelector(`[data-dot="${m.id}"]`).setAttribute('class', yes ? 'key on' : 'key');
      line.className = yes ? '' : 'out';
      line.querySelector('small').textContent = yes ? m.about : blocked(m) || (depth() === 'own' ? 'Not selected' : 'Only in the full test');
    }
    all('[data-count]', box).forEach((e) => { const some = every.filter((m) => m.group === e.dataset.count); e.textContent = `${some.filter((m) => run.includes(m)).length} of ${some.length} tests`; });
  }
  /** The personas for this kind of product. What was switched off stays off. */
  function drawPeople() {
    const people = known.personas[kind === 'app' ? 'android' : 'web'], box = $('crowd');
    if (box.dataset.people === kind) return;
    box.dataset.people = kind;
    html(box, people.map((p) => `<label>${icon(PEOPLE[p.name] || 'person')}<span><b>${esc(p.name)}</b><small>${esc(p.about)}</small></span><input type="checkbox" value="${esc(p.id)}"${without.has(p.id) ? '' : ' checked'}></label>`).join(''));
  }
  async function lookForPhones() {
    html($('phone-box'), '<p class="soft">Looking for a connected phone …</p>');
    const { phones: found, why } = await api.phones().catch((e) => ({ phones: [], why: e.message }));
    phones = found;
    const ready = found.filter((p) => p.state === 'device'), virtual = (p) => /^emulator-/.test(p.serial), called = (p) => p.name || (virtual(p) ? 'this virtual phone' : `this phone: ${p.model}`);
    html($('phone-box'), ready.length ? `<label class="field"><span>Where to test</span><select id="phone" class="sheet"><option value="">Only the app file</option>${ready.map((p) => `<option value="${esc(p.serial)}">The app file and ${esc(called(p))}${ready.some((x) => x !== p && called(x) === called(p)) ? ` (${esc(p.serial)})` : ''}</option>`).join('')}</select></label>`
      : `<details class="phone-help"><summary>${icon('phone')}<span><b>${found.length ? `${virtual(found[0]) ? 'A virtual phone' : esc(found[0].model)} is connected but not ready (${esc(found[0].state)})` : 'Also use the app on an Android phone'}</b><small>${found.length ? 'Open this to see what to do' : 'None is connected. Open this to see how'}</small></span>${icon('down', 'turn')}</summary><p>${why ? esc(why) : 'On the phone, switch on "USB debugging" in the developer options. Connect it with a cable, unlock it and tap "Allow". Best use a phone without private data: the app is installed, used at random and removed again. No phone? A virtual phone from Google\'s free Android Studio works too.'}</p><p><button type="button" id="look">${icon('again')}Look again</button></p></details>`);
    if (usual && ready.length) $('phone').value = (ready.find((p) => p.model && usual.startsWith(p.model)) || ready[0]).serial;
    usual = '';
    $('phone')?.addEventListener('change', refresh);
    $('look')?.addEventListener('click', lookForPhones);
    refresh();
  }
  const complain = (text) => { $('error').hidden = !text; html($('error'), text ? `${mark('critical')}<span>${esc(text)}</span>` : ''); };
  const choose = (to) => { kind = to; complain(''); const looking = kind === 'app' && !phones && lookForPhones(); refresh(); return looking; };

  all('[data-kind]').forEach((b) => b.addEventListener('click', () => choose(b.dataset.kind)));
  for (const id of ['depth', 'allowed', 'trusted', 'file']) $(id).addEventListener('change', () => { complain(''); refresh(); });
  $('file').addEventListener('change', (e) => { const [f] = e.target.files; html($('file-name'), f ? `${esc(f.name)}<small>${f.size < 1e5 ? `${Math.ceil(f.size / 1000)} KB` : `${(f.size / 1e6).toFixed(1)} MB`}</small>` : 'Choose the app file, or drop it here<small>APK, AAB, APKS, XAPK or IPA</small>'); });
  for (const [event, on] of [['dragenter', true], ['dragleave', false], ['drop', false]]) $('file').addEventListener(event, (e) => e.target.parentElement.classList.toggle('over', on));
  for (const id of ['address', 'folder']) $(id).addEventListener('input', nameIt);
  $('crowd').addEventListener('change', (e) => without[e.target.checked ? 'delete' : 'add'](e.target.value));
  $('choose').addEventListener('change', (e) => { picked[list()][e.target.checked ? 'add' : 'delete'](e.target.dataset.test); refresh(); });
  $('all').addEventListener('click', () => { picked[list()] = new Set(known.methods[list()].map((m) => m.id)); refresh(); });
  $('nothing').addEventListener('click', () => { picked[list()] = new Set(); refresh(); });

  // Passwords are not kept with a report. Where one is missing, the text has "???" (src/settings.js).
  const shown = (id) => kind !== 'code' && !$(id).closest('[hidden]'), missing = () => ['address', 'login', 'flows', 'api', 'openapi'].find((id) => shown(id) && $(id).value.includes('???') && (!/^(address|openapi)$/.test(id) || bare($(id).value) !== $(id).value));
  function askFor(id) {
    const box = $(id), at = box.value.indexOf('???');
    if ($('more').contains(box)) $('more').open = true;
    box.focus(); box.setSelectionRange(at, at + 3); box.scrollIntoView({ block: 'center' });
    toast(/^(address|openapi)$/.test(id) ? 'Write the name and the password again, as name:password. They are not kept with the report' : 'Write the password again. It is not kept with the report');
  }
  /** Fills in everything as it was in this report. */
  async function repeat(r, id) {
    const to = { web: 'web', code: 'code' }[r.kind] || 'app', l = r.kind, every = known.methods[l].map((m) => m.id);
    let s = { ...r.settings, ...api.samples?.texts[to], ...typed.get(id) }, target = r.kind === 'code' ? r.folder : s.address || (s.guard ? r.target.replace(/^(https?:\/\/)?/i, (start) => `${start}${s.guard}@`) : r.target);
    if (s.sample) { const x = await api.sample(); shop = target = x.target; s = { ...s, ...x }; } // the shop may have to be started first
    named = { target, product: s.product };
    usual = r.devices?.length && l === 'android' ? r.devices[0] : ''; phones = null;
    const set = (values) => { for (const [k, v] of Object.entries(values)) $(k).value = v ?? $(k).defaultValue; }, tick = (box, ids) => all('input', $(box)).forEach((i) => { i.checked = !ids || ids.includes(i.value); });
    if (to !== 'code') set({ login: s.login, flows: s.flows, api: s.api });
    if (r.settings) {
      const some = s.only || (s.skip && every.filter((m) => !s.skip.includes(m) && (!s.quick || known.methods[l].find((x) => x.id === m).quick)));
      document.querySelector(`[name=depth][value=${some ? 'own' : s.quick ? 'quick' : 'full'}]`).checked = true;
      if (some) picked[l] = new Set(some);
      set({ openapi: s.openapi, 'own-personas': s.ownPersonas, 'most-pages': s.maxPages, minutes: s.minutes, users: s.load?.users, seconds: s.load?.seconds, 'max-users': s.stress?.maxUsers });
      $(to === 'code' ? 'trusted' : 'allowed').checked = !!s.authorized; $('again').checked = s.again !== false;
      tick('screens', s.devices); tick('browsers', s.browsers);
      for (const p of known.personas[to === 'app' ? 'android' : 'web']) without[!s.personas || s.personas.includes(p.id) ? 'delete' : 'add'](p.id);
      delete $('crowd').dataset.people;
    }
    const looking = choose(to);
    if (to !== 'app') $(to === 'web' ? 'address' : 'folder').value = target;
    else if ($('sample')) { $('sample').value = target; refresh(); } else if ($('file').files[0]?.name !== target) { $('file').value = ''; html($('file-name'), `Choose ${esc(target)} again<small>The same file, or its new version</small>`); }
    location.hash = 'start';
    await new Promise((done) => addEventListener('hashchange', done, { once: true })); // the new page takes away older messages
    await looking; // without a phone, an app needs no login
    if (r.settings || api.samples) toast(missing() ? 'Everything is filled in as before, except the password' : 'Everything is filled in as before', missing() && ['Write it', () => askFor(missing())]);
  }

  $('form').addEventListener('submit', async (event) => {
    event.preventDefault();
    complain('');
    const gap = missing();
    if (gap) { askFor(gap); return undefined; }
    const number = (id) => ($(id).value === '' ? undefined : Number($(id).value)), ticks = (id) => all('input:checked', $(id)).map((i) => i.value), text = (id) => (shown(id) ? $(id).value : ''), l = list();
    const s = { kind, target: ($('sample') && kind === 'app' ? $('sample') : $({ web: 'address', app: 'file', code: 'folder' }[kind])).value.trim(), quick: depth() === 'quick', again: $('again').checked, authorized: allowed(), seed: number('seed'), login: text('login'), flows: text('flows') };
    if (kind === 'web' && shop && s.target === shop) s.sample = true;
    if (named.product && bare(s.target) === bare(named.target)) s.product = named.product;
    if (kind !== 'code') Object.assign(s, { personas: ticks('crowd'), ownPersonas: $('own-personas').value });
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
      const { id, note } = await api.start(s);
      typed.set(id, { login: s.login, flows: s.flows, api: s.api, ...(kind === 'web' && { address: s.target, openapi: s.openapi }) });
      location.hash = `run-${id}`;
      if (note) toast(note);
    } catch (e) { complain(e.message); } finally { $('go').disabled = false; $('go').textContent = 'Start test'; }
    return undefined;
  });

  // ---- earlier tests: one row for each product, with its older tests inside ----
  const KINDS = { web: 'Website', android: 'Android app', ios: 'iPhone app', code: 'Source code' };
  /** Points can only be compared when nearly the same tests gave them (compare.js has the same rule). */
  const alike = (a, b) => a.ran.filter((id) => b.ran.includes(id)).length >= 0.8 * Math.max(a.ran.length, b.ran.length);
  function trend(scores) {
    if (scores.length < 2) return '';
    const x = (i) => 5 + (i * 138) / (scores.length - 1), y = (v) => 46 - (v * 40) / 100, line = `M${scores.map((v, i) => `${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('L')}`;
    return `<svg class="spark" viewBox="0 0 150 52" role="img" aria-label="Points in the last tests: ${scores.join(', ')}"><path class="under" d="${line}L143 49L5 49z"/><path d="${line}"/><circle cx="143" cy="${y(scores.at(-1))}" r="5"/></svg>`;
  }
  let later;
  const doing = (j) => (j.status === 'waiting' ? '<span class="soft">Waiting for its turn</span>' : `<progress max="100" value="${j.percent}" aria-label="Progress of ${esc(j.name)}"></progress><span>${j.percent}%</span>`);
  /** Keeps "Running now" up to date. When a test starts or ends, everything is drawn again. */
  function keepUp(before) {
    clearTimeout(later);
    if (before.length) later = setTimeout(async () => {
      if ($('start').hidden) return;
      const now = await api.running().catch(() => before), same = now.length === before.length && now.every((j, i) => j.id === before[i].id);
      if (!same) { earlier().catch((e) => complain(e.message)); return; }
      now.forEach((j) => html(document.querySelector(`[data-job="${j.id}"]`), doing(j)));
      keepUp(now);
    }, 2000);
  }
  async function earlier() {
    const [reports, running] = await Promise.all([api.reports(), api.running()]), box = $('earlier'), products = new Map();
    for (const r of reports) { const key = `${r.kind}|${r.key}`; if (!products.has(key)) products.set(key, []); products.get(key).push(r); }
    const none = !reports.length && !running.length;
    box.hidden = none && !api.sample; $('to-earlier').hidden = none;
    if (none) {
      html(box, `<div class="first"><img src="sample-shop.webp" alt="" width="840" height="525"><div><h2>See a report right away</h2><p class="soft">Test the sample shop, a small website with planted mistakes. It runs on this computer. Your own reports will be here too.</p><button type="button" id="try">${icon('shop')}Test the sample shop</button></div></div>`);
      $('try').addEventListener('click', trySample);
      return;
    }
    const bin = (r) => `<button type="button" class="bin" data-remove="${esc(r.id)}" aria-label="Delete the report of ${esc(r.product || r.target)}, ${esc(when(r.startedAt))}">${icon('trash')}</button>`, totals = (r) => `<ul class="counts small">${r.score === null ? '' : counts({ ...r.totals, info: 0 })}${r.held ? `<li>${mark('held')}<b>${r.held}</b> could not run</li>` : ''}</ul>`;
    const row = ([r, ...older]) => `<li><a class="thumb${r.kind === 'web' ? '' : ' upright'}" href="#report-${esc(r.id)}" tabindex="-1" aria-hidden="true">${r.picture ? `<img src="${esc(api.folder(r.id) + r.picture)}" alt="" loading="lazy">` : icon(r.onlyApi ? 'api' : KIND[r.kind])}</a><div><h3><a class="wrap" href="#report-${esc(r.id)}">${esc(r.product || r.target)}</a></h3><p class="soft small">${r.product ? `${esc(r.target)}, ` : ''}${r.onlyApi ? 'API' : KINDS[r.kind]}${r.quick ? ', quick test' : ''}, ${esc(when(r.startedAt))}</p>${totals(r)}</div><p class="result">${r.score === null ? '<span>No points</span>' : `<b>${r.score}</b><span>points, grade ${esc(r.grade)}</span>`}</p><div class="trend">${trend([r, ...older].filter((o) => o.score !== null && alike(o, r)).slice(0, 10).map((o) => o.score).reverse())}</div>${bin(r)}${older.length ? `<details class="older small"><summary>${many(older.length, 'older test')}</summary><ul>${older.map((o) => `<li><a href="#report-${esc(o.id)}">${esc(when(o.startedAt))}</a><span>${o.score === null ? 'No points' : `${many(o.score, 'point')}, ${esc(o.grade)}`}</span>${totals(o)}${bin(o)}</li>`).join('')}</ul></details>` : ''}</li>`;
    html(box, `${running.length ? `<div class="head"><h2>Running now</h2></div><ul class="live">${running.map((j) => `<li><a class="wrap" href="#run-${esc(j.id)}"><b>${esc(j.name)}</b></a><span data-job="${esc(j.id)}">${doing(j)}</span></li>`).join('')}</ul>` : ''}
${reports.length ? `<div class="head${running.length ? ' sub' : ''}"><h2>Reports</h2><p class="soft">${many(reports.length, 'test')} of ${many(products.size, 'product')}</p></div><ul class="tested">${[...products.values()].map(row).join('')}</ul>` : ''}`);
    keepUp(running);
    all('[data-remove]', box).forEach((b) => {
      const plain = b.innerHTML;
      b.addEventListener('click', async () => {
        if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Really delete?'; return; }
        try { await api.remove(b.dataset.remove); await earlier(); toast('The report was deleted'); } catch (e) { toast(e.message); }
      });
      b.addEventListener('blur', () => { delete b.dataset.sure; b.innerHTML = plain; });
    });
  }

  /** For the first minute with the tool: a complete test, without a product of your own. */
  async function trySample(e) {
    e.currentTarget.disabled = true;
    try {
      const s = await api.sample();
      choose('web');
      shop = $('address').value = s.target; $('login').value = s.login; $('flows').value = s.flows; $('api').value = s.api; $('allowed').checked = true;
      refresh();
      $('form').requestSubmit();
    } catch (x) { toast(x.message); $('try').disabled = false; }
  }

  // ---- a running test ----
  function follow(id) {
    const softly = (change) => (document.startViewTransition && !matchMedia('(prefers-reduced-motion:reduce)').matches ? document.startViewTransition(change) : change());
    const state = new Map(), busy = new Map(), live = $('live'), base = api.folder(id); // state: what became of each planned test. busy: the tests of each part that runs now
    let l = 'web', shown = 0, waiting;
    const board = (first) => {
      if (!first && !state.size) return;
      const doing = new Set([...busy.values()].flat()), groups = grouped(l);
      if (first) { // the pile is shown until there is a picture of the product. Then the marks move under it
        html($('run-board'), groups.map(([g, name, some]) => `<section class="group"><h2>${icon(g)}${esc(name)}</h2><ul class="marks">${some.map((m) => `<li title="${esc(m.name)}"><span class="dot" data-now="${m.id}"><span class="unseen">${esc(m.name)}</span></span></li>`).join('')}</ul><p class="small soft" data-say="${g}"></p></section>`).join(''));
        html($('run-pile'), pile(groups.map(([g, name, some]) => ({ list: some.map((m) => ({ id: m.id })), label: `<b>${esc(name)}</b><small data-say="${g}"></small>` })), l === 'web' || l === 'code' ? l : 'app', `<b class="wrap">${esc($('run-target').textContent)}</b>`));
      }
      const planned = state.size > 0; // while a test waits for its turn, nobody knows the plan yet
      for (const m of known.methods[l]) { const is = !state.has(m.id) ? (planned ? 'out' : '') : doing.has(m.id) ? 'busy' : state.get(m.id) ? 'ready' : ''; $('run-board').querySelector(`[data-now="${m.id}"]`).className = `dot ${is}`; $('run-pile').querySelector(`[data-dot="${m.id}"]`).setAttribute('class', `key ${is}`); }
      for (const [g, , some] of groups) { const run = some.filter((m) => state.has(m.id)), now = run.filter((m) => doing.has(m.id)), ready = run.filter((m) => state.get(m.id) && !doing.has(m.id)).length, say1 = now.length ? `Now: ${names(now.slice(0, 3).map((m) => m.name).concat(now.length > 3 ? [`${now.length - 3} more`] : []))}` : planned && !run.length ? 'Not in this test' : planned && ready === run.length ? 'Ready' : ready ? `${ready} of ${run.length} ready` : 'Still to come'; all(`#run [data-say="${g}"]`).forEach((e) => { e.textContent = say1; }); }
    };
    /** The latest picture of what is tested, at most two a second. */
    const show = (e) => {
      clearTimeout(waiting);
      const now = () => {
        shown = Date.now();
        const img = new Image();
        img.onload = () => {
          const { naturalWidth: w, naturalHeight: h } = img;
          if (live.hidden) softly(() => { live.hidden = false; });
          $('live-picture').src = img.src; $('live-page').textContent = e.page || '';
          $('live-picture').className = h > w ? 'tall' : w > 1.7 * h ? 'flat' : ''; // a phone, upright or sideways, gets a frame
        };
        img.src = /^data:/.test(e.picture) ? e.picture : base + e.picture;
      };
      waiting = setTimeout(now, Math.max(0, 500 - (Date.now() - shown)));
    };
    const say = (e) => {
      if (!/^(done|error|stopped)$/.test(e.phase)) $('run-name').textContent = e.phase === 'waiting' ? 'The test is waiting' : 'The test is running';
      if (e.kind) { l = e.kind === 'app' ? (/\.ipa$/i.test(e.name) ? 'ios' : 'android') : e.kind; $('run-target').textContent = e.name; html($('run-kind'), icon(KIND[l])); live.className = l === 'web' ? 'window' : 'handset'; board(true); }
      if (e.plan) { state.clear(); e.plan.forEach((t) => state.set(t, false)); board(); }
      if (e.tests || e.ready) { // a part that starts with other tests has finished the ones before
        const before = busy.get(e.phase) || [], now = e.tests || [];
        for (const t of [...before.filter((x) => !now.includes(x)), ...(e.ready || [])]) if (state.has(t)) state.set(t, true);
        busy.set(e.phase, now); board();
      }
      if (e.picture) show(e);
      const p = Math.max(Number($('track').getAttribute('aria-valuenow')) || 0, e.percent || 0), text = `${p}%`;
      if ($('percent').textContent !== text) { $('percent').textContent = text; $('track').setAttribute('aria-valuenow', p); $('track').querySelector('i').style.translate = `${p - 100}% 0`; document.title = `${text} ${$('run-target').textContent}`; }
      const before = $('now-doing').textContent;
      if (!e.message || e.message === 'Done' || e.message === before) return;
      $('now-doing').textContent = e.message;
      if (before) { const li = document.createElement('li'); li.textContent = before; $('log').prepend(li); if ($('log').children.length > 40) $('log').lastElementChild.remove(); }
    };
    $('now-doing').textContent = ''; $('track').setAttribute('aria-valuenow', 0); $('stop').hidden = false; $('stop').disabled = false;
    $('log').replaceChildren(); live.hidden = true; $('live-picture').removeAttribute('src'); $('run-target').textContent = ''; html($('run-kind'), ''); html($('run-board'), ''); html($('run-pile'), ''); $('track').querySelector('i').style.translate = '-100% 0';
    say({ message: 'Starting', percent: 0 });
    const leave = api.watch(id, (e) => {
      say(e);
      if (!/^(done|error|stopped)$/.test(e.phase)) return;
      unwatch?.(); unwatch = null; clearTimeout(waiting);
      if (e.phase === 'done') { location.replace(`#report-${id}`); return; }
      busy.clear(); board();
      $('run-name').textContent = document.title = e.phase === 'stopped' ? 'The test was stopped' : 'The test could not finish';
      $('stop').hidden = true;
    });
    unwatch = () => { clearTimeout(waiting); leave(); };
    $('stop').onclick = async () => { $('stop').disabled = true; $('now-doing').textContent = 'Stopping …'; try { await api.stop(id); } catch (e) { $('now-doing').textContent = e.message; } };
  }

  // ---- a report ----
  async function open(id) {
    const box = $('report'), keep = {};
    html(box, '<div class="stage"><div class="say"><p>Loading the report …</p></div></div>');
    let r;
    /** Draws the report again after somebody decided something. The place on the page, open parts and filters stay. */
    const draw = (now) => {
      const y = scrollY;
      r = now;
      html(box, render(r, { base: api.folder(id), live: true, actions: `<p class="actions"><button type="button" class="main" id="test-again">${icon('again')}Test again</button>${api.downloads(id).map(([name, href, sign]) => `<a class="button" href="${esc(href)}">${icon(sign)}${esc(name)}</a>`).join('')}</p>` }));
      wire(box, r, { keep, act });
      $('test-again').addEventListener('click', testAgain);
      savePdf(box.querySelector('[href$="/pdf"]'));
      document.title = `${headline(r)}: ${r.product || r.target}`;
      scrollTo({ top: y, behavior: 'instant' });
    };
    const points = (before) => (r.score === before ? `The points stay at ${r.score}` : `The points went from ${before} to ${r.score}`);
    /** The reader goes on where the problem was: with the next one. */
    const goOn = (i) => { const rows = all('#problems .problem:not([hidden])', box), row = rows[Math.min(i, rows.length - 1)]; if (row) row.closest('.level').open = true; (row?.querySelector('summary') || box.querySelector('#fine summary'))?.focus({ preventScroll: true }); };
    const act = {
      async fine(what) {
        const before = r, at = all('#problems .problem:not([hidden])', box).findIndex((p) => p.dataset.k === `${what.method}|${what.title}`);
        draw(await api.fine(id, what));
        goOn(at);
        const entry = r.accepted.find((e) => !(before.accepted || []).some((o) => o.id === e.id));
        toast(`Marked as fine. ${points(before.score)}`, entry && ['Undo', () => act.unfine(entry.id).catch((e) => toast(e.message))]);
      },
      async unfine(entry) { const before = r.score, e = (r.accepted || []).find((x) => x.id === entry); draw(await api.unfine(id, entry)); const row = all('#problems .problem', box).find((p) => p.dataset.k === `${e?.method}|${e?.title}`); if (row) { row.closest('.level').open = true; row.querySelector('summary').focus({ preventScroll: true }); } toast(`It counts again. ${points(before)}`); },
      async look(what) {
        draw(await api.look(id, what));
        const v = r.comparison.visual.findIndex((x) => x.url === what.url && x.screen === what.screen);
        (box.querySelector(`[data-look="${v}"]`) || box.querySelector('[data-look]'))?.focus({ preventScroll: true });
        toast(what.undo ? 'The next test compares with the old picture again' : 'The next test compares with the new look', what.undo ? null : ['Undo', () => act.look({ ...what, undo: true }).catch((e) => toast(e.message))]);
      },
    };
    const testAgain = () => repeat(r, id).catch((e) => toast(e.message));
    try { draw(await api.report(id)); } catch (e) { html(box, `<div class="stage"><div class="say"><h1 tabindex="-1">This report cannot be shown</h1><p>${esc(e.message)}</p></div></div>`); }
  }
  /** The PDF is made when somebody asks for it. That takes a few seconds, so the button says so. */
  function savePdf(pdf) {
    if (!pdf) return;
    const plain = pdf.innerHTML;
    pdf.addEventListener('click', async (e) => {
      e.preventDefault();
      if (pdf.innerHTML !== plain) return;
      pdf.textContent = 'Making the PDF …';
      try {
        const answer = await fetch(pdf.href);
        if (!answer.ok) throw new Error();
        const a = document.createElement('a');
        a.href = URL.createObjectURL(await answer.blob()); a.download = answer.headers.get('content-disposition')?.match(/filename="(.+?)"/)?.[1] || 'report.pdf';
        a.click(); URL.revokeObjectURL(a.href); pdf.innerHTML = plain;
      } catch { pdf.textContent = 'The PDF could not be made'; }
    });
  }
  // Links inside a report scroll to their part and leave the address as it is.
  $('report').addEventListener('click', (e) => {
    const link = e.target.closest('a[href^="#"]'), goal = link && $(link.getAttribute('href').slice(1));
    if (!goal) return;
    e.preventDefault();
    goal.scrollIntoView();
    if (goal.tagName !== 'DETAILS') goal.tabIndex = -1;
    (goal.tagName === 'DETAILS' ? goal.firstElementChild : goal).focus({ preventScroll: true });
  });

  /** The prototype has recorded results of a few targets. They take the place of the file, and the settings they were recorded with are filled in. */
  function offerSamples({ web, app, code, texts }) {
    const pick = document.createElement('select');
    pick.id = 'sample'; pick.dataset.for = 'app'; pick.setAttribute('aria-label', 'Sample app');
    html(pick, app.map((name) => `<option>${esc(name)}</option>`).join(''));
    $('file').parentElement.replaceWith(pick);
    pick.addEventListener('change', refresh);
    [$('address').value] = web; [$('folder').value] = code;
    const fill = () => { for (const id of ['login', 'flows', 'api']) $(id).value = texts[kind]?.[id] || ''; };
    all('[data-kind]').forEach((b) => b.addEventListener('click', fill));
    fill();
  }

  // ---- automatic tests: the file for GitHub ----
  const { workflow, repository, open: newFile, FILE } = window.QAPipeline;
  let written = '';
  function writeFile() {
    const on = (id) => $(id).checked, value = (id) => $(id).value.trim(), repo = repository(value('repository')), branch = value('branch') || 'main', live = on('has-live') && value('live-address');
    all('[data-part]').forEach((e) => { e.hidden = !on(e.dataset.part); });
    $('live-box').hidden = !on('has-live');
    const { text, names: keys, checks } = workflow({ branch, stop: value('level'), code: on('has-code'), live, web: on('has-web') && { build: $('web-build').value, start: value('web-start'), address: value('web-address'), login: $('web-login').value, journeys: $('web-journeys').value }, app: on('has-app') && { build: value('app-build'), file: value('app-file'), phone: on('app-phone') } }, new RegExp(known.private, 'i'));
    written = text;
    const some = ['has-web', 'has-app', 'has-code'].some(on) || live, link = $('to-github'), secret = `https://github.com/${repo}/settings/secrets/actions/new`, page = repo && newFile(repo, branch, text);
    $('file-path').textContent = FILE;
    html($('file-text'), some ? text.trimEnd().split('\n').map((l, i) => `<span data-n="${i + 1}">${esc(l) || ' '}</span>`).join('') : '');
    link.hidden = !repo || !some; $('copy-file').disabled = !some; $('copy-file').classList.toggle('main', !repo);
    if (repo && some) link.href = page.address;
    $('lock').hidden = !checks.length || value('level') === 'never';
    html($('checks'), `the ${checks.length > 1 ? 'names' : 'name'} ${names(checks.map((c) => `<b>${esc(c)}</b>`))}`);
    html($('auto-steps'), !some ? '<li><span>Choose what is in your repository.</span></li>' : [
      ...(keys.length ? [`<li><span>${keys.length > 1 ? 'Save the passwords' : 'Save the password'} ${repo ? `as <a href="${esc(secret)}" target="_blank" rel="noopener">${keys.length > 1 ? 'secrets' : 'a secret'} of the repository</a>,` : 'on GitHub, under Settings, Secrets and variables, Actions,'} with the ${keys.length > 1 ? 'names' : 'name'} ${names(keys.map((k) => `<b class="wrap">${esc(k)}</b>`))}. The file holds only ${keys.length > 1 ? 'these names' : 'this name'}.</span></li>`] : []),
      `<li><span>${!repo ? `Copy the file, and save it in your repository as <b class="wrap">${esc(FILE)}</b>.` : page.full ? 'Open it on GitHub. The file is filled in already. If it is empty there, copy it here and paste it.' : 'Copy the file, open it on GitHub, and paste it there.'}</span></li>`, '<li><span>Press "Commit changes" there. From then on, every change is tested.</span></li>'].join(''));
  }
  /** What was typed for a test here is a good start for the file as well. */
  function setUp() {
    for (const [to, from] of [['web-login', 'login'], ['web-journeys', 'flows']]) if (!$(to).value && kind === 'web') $(to).value = $(from).value;
    if ($('web-login').value || $('web-journeys').value) $('inside').open = true;
    writeFile();
  }
  $('auto').addEventListener('input', writeFile);
  $('auto').addEventListener('submit', (e) => e.preventDefault());
  $('copy-file').addEventListener('click', async (e) => { const word = e.currentTarget.lastElementChild, done = await copy(written, e.currentTarget); word.textContent = done ? 'Copied' : 'Press Ctrl+C to copy'; setTimeout(() => { word.textContent = 'Copy the file'; }, 2500); });

  // ---- moving between the parts ----
  async function show() {
    const [, part, id] = location.hash.match(/^#(run|report)-([\w-]+)$/) || [0, location.hash === '#automatic' ? 'automatic' : 'start'];
    unwatch?.(); unwatch = null;
    if ($('news').querySelector('button')) hush(); // "Undo" belongs to the page on which it was offered
    for (const p of ['start', 'run', 'report', 'automatic']) $(p).hidden = p !== part;
    const here = { start: location.hash === '#earlier' ? '#earlier' : '#start', report: '#earlier', automatic: '#automatic' }[part];
    for (const a of all('.bar nav a')) if (a.getAttribute('href') === here) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    document.title = 'QA Tester';
    if (part !== 'start') $('to-earlier').hidden = false;
    if (part === 'start') await earlier().catch((e) => complain(e.message));
    if (part === 'automatic') setUp();
    if (part === 'run') follow(id);
    if (part === 'report') await open(id);
    if (location.hash === '#earlier' && !$('earlier').hidden) { $('earlier').scrollIntoView({ behavior: 'instant' }); return; }
    scrollTo({ top: 0, behavior: 'instant' });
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
    html($('screens'), known.screens.map((s) => `<label class="tick"><input type="checkbox" value="${s.id}" checked><span>${esc(s.name)}</span></label>`).join(''));
    html($('browsers'), known.browsers.map((s) => `<label class="tick"><input type="checkbox" value="${s.id}" checked><span>${esc(s.name)}</span></label>`).join(''));
    if (api.samples) offerSamples(api.samples);
    refresh();
    addEventListener('hashchange', show);
    await show();
  })();
}());
