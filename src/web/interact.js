// Uses pages like a curious visitor: clicks controls, tries forms, and does random things.
// Nothing is changed on the server: guardedContext (browser.js) stops every request that could write.
const { RISKY_LABEL } = require('./safety');
const { clearOverlays } = require('./browser');
const { issue, seeded, firstLine } = require('../util');

const CONTROLS = 'button,[role=button],[role=tab],[role=menuitem],[role=switch],[role=checkbox],[role=radio],summary,select,input[type=button],input[type=submit],input[type=image],input[type=checkbox],input[type=radio],a[href="#"],a[href^="javascript:"],[onclick]:not(html):not(body)';
const PAYS = /\b(delete|remove|erase|pay|buy|purchase|order|checkout|donate|transfer|withdraw|book)\b/i;

/** Runs in the page: every visible control with a name that stays the same after a reload. */
const listControls = (selector) => {
  const count = {};
  return [...document.querySelectorAll(selector)].map((e, index) => {
    const r = e.getBoundingClientRect(), s = getComputedStyle(e);
    const label = ((e.tagName !== 'SELECT' && e.innerText) || e.getAttribute('aria-label') || e.labels?.[0]?.innerText || (e.tagName === 'INPUT' ? e.value : '') || e.title || e.querySelector('img')?.alt || '').trim().replace(/\s+/g, ' ').slice(0, 50);
    const kind = e.tagName === 'SELECT' ? 'select' : e.form && /^(submit|image)$/.test(e.type) ? 'submit' : 'click';
    // Buttons without a name are told apart by their code and their picture.
    const code = label ? '' : e.id ? `#${e.id}` : e.classList.length ? `.${[...e.classList].slice(0, 3).join('.')}` : '', icon = label ? '' : e.querySelector('use')?.getAttribute('href') || e.querySelector('path')?.getAttribute('d')?.slice(0, 40) || e.querySelector('img')?.getAttribute('src')?.slice(-40) || e.querySelector('i,span')?.className || '';
    const id = [e.tagName, e.type, label || code + icon, e.closest('header,nav,footer') ? 'frame' : 'main'].join('|');
    count[id] = (count[id] || 0) + 1;
    return { index, id, nth: count[id], label, code, kind, options: e.options?.length, area: e.closest('header,nav,footer') ? 'frame' : 'main', use: r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && (!e.checkVisibility || e.checkVisibility()) && !e.disabled && e.getAttribute('aria-disabled') !== 'true' };
  }).filter((c) => c.use);
};

function watch(page) {
  const seen = { errors: [], server: [], activity: 0, crashed: false };
  page.on('pageerror', (e) => seen.errors.push(String(e.message).slice(0, 300)));
  page.on('response', (r) => r.status() >= 500 && seen.server.push(`HTTP ${r.status()} ${r.url()}`));
  page.on('request', () => seen.activity++);
  page.on('download', (d) => { seen.activity++; d.cancel().catch(() => {}); });
  page.on('filechooser', () => seen.activity++);
  page.on('popup', (p) => { seen.activity++; p.close().catch(() => {}); });
  page.on('dialog', (d) => { seen.activity++; d.dismiss().catch(() => {}); });
  page.on('crash', () => { seen.crashed = true; });
  seen.reset = () => Object.assign(seen, { errors: [], server: [], activity: 0 });
  return seen;
}

/** Clicks each control once. `tried` is shared by all pages, so the same menu is not clicked on every page. Returns how many were left out. */
async function explore({ ctx, blocked }, p, tried, max = 40) {
  const page = await ctx.newPage(), seen = watch(page), issues = [], actions = [];
  let left = 0;
  const add = (sev, title, detail, fix) => issues.push(issue('clicking', sev, title, detail, fix));
  const openPage = async () => { await page.goto(p.url, { waitUntil: 'load', timeout: 30000 }); await page.waitForTimeout(250); await clearOverlays(page); };
  // The focus counts as a reaction only when it moves away from the clicked control.
  const state = (index) => page.evaluate(([selector, n]) => [location.href, document.documentElement.outerHTML, scrollY, document.activeElement === document.querySelectorAll(selector)[n] || document.activeElement === document.body ? '' : document.activeElement?.outerHTML, [...document.querySelectorAll('input,select,textarea')].map((e) => e.value + e.checked).join()].join('\n'), [CONTROLS, index]).catch(() => 'left the page');
  try {
    await openPage();
    const todo = [];
    for (const c of await page.evaluate(listControls, CONTROLS)) {
      const before = tried.get(c.id) || 0;
      if (before >= (c.area === 'frame' ? 1 : 2)) continue;
      if (todo.length >= max) { left++; continue; }
      tried.set(c.id, before + 1);
      todo.push(c);
    }
    let changed = false;
    const begin = Date.now();
    for (const [i, c] of todo.entries()) {
      if (Date.now() - begin > 60000) { left += todo.length - i; break; } // a minute per page is enough
      const label = c.label || `(no label${c.code ? `, ${c.code}` : ''})`, note = (result) => actions.push({ label, result });
      if (RISKY_LABEL.test(c.label)) { note('skipped, could change something'); continue; }
      if (c.kind === 'submit') { note('checked under Forms'); continue; }
      if (changed) await openPage(); // one click must not influence the next
      changed = false;
      const list = await page.evaluate(listControls, CONTROLS), now = list.find((x) => x.id === c.id && x.nth === c.nth) || (!c.label && list.find((x) => x.index === c.index && !x.label));
      if (!now) continue;
      const el = page.locator(CONTROLS).nth(now.index), before = await state(now.index), writes = blocked(page);
      seen.reset();
      try {
        if (c.kind === 'select') { if (c.options < 2) continue; await el.selectOption({ index: c.options - 1 }, { timeout: 2500 }); } else await el.click({ timeout: 2500 });
      } catch (e) {
        const cover = String(e.message).match(/(<[^>]{1,80}>)[^\n]*intercepts pointer events/);
        if (cover) add('major', 'Control cannot be clicked', `"${label}" is covered by ${cover[1]}`, 'Move or close the element on top of it, or give it pointer-events: none.');
        else add('minor', 'Control does not react to a click', `"${label}" keeps moving, or is outside the screen`, 'Try the control by hand on this page.');
        note('cannot be clicked');
        continue;
      }
      await page.waitForTimeout(400);
      changed = (await state(now.index)) !== before;
      if (blocked(page) > writes) { changed = true; note('stopped, it would have changed something'); continue; } // errors may come from our own stop
      const errors = seen.errors.filter((e) => !(p.known || []).includes(e));
      if (errors.length) add('major', 'Clicking causes a script error', `"${label}": ${errors[0]}`, 'Click this control with the browser console open and fix the script named here.');
      for (const s of seen.server.slice(0, 2)) add('critical', 'Clicking causes a server error', `"${label}": ${s}`, 'Check the server log for this address.');
      const dead = !changed && !seen.activity && !errors.length;
      if (dead) add('info', 'Control does nothing visible', `"${label}"`, 'Try it by hand. It may be a dead button.');
      if (seen.activity) changed = true;
      note(errors.length || seen.server.length ? 'error' : dead ? 'no effect' : 'works');
    }
    p.metrics.inp = await page.evaluate(() => window.__qa?.slowest || 0).catch(() => 0);
  } catch (e) { add('info', 'Clicking stopped early', firstLine(e)); }
  await page.close().catch(() => {});
  p.actions = actions;
  p.issues.push(...issues);
  if (p.metrics.inp > 500) p.issues.push({ needs: 'clicking', ...issue('speed', p.metrics.inp > 1000 ? 'major' : 'minor', 'Slow reaction to a click (INP)', `${p.metrics.inp} ms. Good is up to 200 ms`, 'Do less work directly after a click, and show a first reaction at once.') });
  return left;
}

/** Sends each form empty and with a wrong email. The request is stopped before it leaves, so nobody receives it. */
async function tryForms({ ctx, blocked }, p, tried) {
  const forms = (p.dom.forms || []).map((f, index) => ({ ...f, index, id: f.action + f.fields.map((x) => x.name).join() }))
    .filter((f) => f.hasSubmit && f.fields.some((x) => /^(text|email|password|tel|url|number|search|textarea)$/.test(x.type)) && !tried.has(f.id) && !PAYS.test(f.label)).slice(0, 4);
  let count = 0;
  for (const f of forms) {
    tried.add(f.id);
    const reads = f.method === 'get';
    if (reads && !f.search && !f.fields.some((x) => /^(q|s|query|search|keyword|term)$/i.test(x.name))) continue; // could change data on badly built servers
    const page = await ctx.newPage(), seen = watch(page);
    const name = f.label ? `"${f.label}"` : f.action, add = (sev, title, detail, fix) => p.issues.push(issue('forms', sev, title, detail, fix));
    const submit = async (values) => {
      await page.goto(p.url, { waitUntil: 'load', timeout: 30000 });
      await page.waitForTimeout(200);
      await clearOverlays(page);
      const form = page.locator('form').nth(f.index), fields = form.locator('input:not([type=submit]):not([type=button]):not([type=image]):not([type=reset]),select,textarea');
      for (let i = 0; i < f.fields.length; i++) {
        const value = values(f.fields[i]);
        if (value !== undefined && /^(text|email|password|tel|url|number|search|textarea)$/.test(f.fields[i].type)) await fields.nth(i).fill(value, { timeout: 1500 }).catch(() => {});
      }
      const writes = blocked(page);
      seen.reset();
      await form.locator('button:not([type=button]):not([type=reset]),input[type=submit],input[type=image]').first().click({ timeout: 2500 });
      await page.waitForTimeout(600);
      return blocked(page) > writes;
    };
    try {
      count++;
      if (reads) {
        for (const text of ['test', `O'Neil "50%" <b>&`]) {
          await submit(() => text);
          if (seen.server.length) { add('critical', 'Search fails', `Searching for ${text} gives ${seen.server[0]}`, 'Escape what people type before it reaches the database.'); break; }
          if (seen.errors.length) { add('major', 'Search causes a script error', `Searching for ${text}: ${seen.errors[0]}`, 'Fix the script named here.'); break; }
        }
      } else {
        const filled = f.fields.some((x) => x.value && !/^(hidden|checkbox|radio|select-one)$/.test(x.type));
        if (!filled && (await submit(() => undefined))) add('minor', 'Form can be sent empty', `Form ${name}`, 'Mark the fields that are needed as required, and check them on the server too.');
        const isMail = (x) => x.type === 'email' || /e-?mail/i.test(x.hint);
        const sample = (x) => (isMail(x) ? 'not-an-email' : { number: '1', tel: '+15550100', url: 'https://example.com', password: 'Test-1234!' }[x.type] || 'Test');
        if (f.fields.some((x) => isMail(x) && !/^hidden$/.test(x.type)) && (await submit(sample))) add('minor', 'Form accepts a wrong email address', `"not-an-email" was accepted in form ${name}`, 'Use <input type="email">, and check the address on the server too.');
      }
    } catch { /* the form is hidden or changes while loading: clicking reports controls that do not work */ }
    await page.close().catch(() => {});
  }
  return count;
}

/** Random clicks, typing, keys and scrolling. The same seed repeats the same actions, also on a slow computer. */
async function monkey({ ctx, blocked }, p, { seed, actions = 60 }) {
  const random = seeded(seed), page = await ctx.newPage(), seen = watch(page), found = new Map(), all = `${CONTROLS},a[href]`;
  const TEXTS = ['', '0', '-1', '99999999999', 'Ünïcödé 日本語 🙂', `'"<>&\\%`, 'a'.repeat(300), '   '], KEYS = ['Escape', 'Enter', 'Tab', 'ArrowDown', 'End', 'Home'];
  let did = 0, last = 'opening the page', read = 0, leaving = false;
  page.on('request', (q) => { if (q.isNavigationRequest() && !q.frame().parentFrame()) leaving = true; });
  const openPage = async () => {
    for (let left = 3; ; left--) try { await page.goto(p.url, { waitUntil: 'load', timeout: 30000 }); break; } catch (e) { if (!left || !/interrupted|ERR_ABORTED/.test(e.message)) throw e; await page.waitForTimeout(150); }
    await clearOverlays(page);
    leaving = false;
  };
  const click = async (index, clickCount) => {
    const at = await page.evaluate(([q, n]) => { const e = document.querySelectorAll(q)[n]; e.scrollIntoView({ block: 'center', behavior: 'instant' }); const b = e.getClientRects()[0]; return [b.x + b.width / 2, b.y + b.height / 2]; }, [all, index]);
    await page.mouse.click(...at, { clickCount });
  };
  const add = (sev, title, detail, fix) => p.issues.push(issue('monkey', sev, title, detail, fix));
  try {
    await openPage();
    for (; did < actions && !seen.crashed; did++) {
      // Always three numbers for one action. Otherwise a page that reacts a little later would change everything after it.
      const [r, a, b] = [random(), random(), random()], of = (list) => list[Math.floor(a * list.length)], writes = blocked(page);
      if (r < 0.55) {
        const c = of((await page.evaluate(listControls, all)).filter((x) => !RISKY_LABEL.test(x.label)));
        last = c ? `click on "${c.label}"` : 'click';
        if (c) await Promise.race([click(c.index, b < 0.2 ? 2 : 1).catch(() => {}), page.waitForTimeout(3000)]);
      } else if (r < 0.75) {
        const fields = page.locator('input:visible:enabled:not([readonly]):not([type=checkbox]):not([type=radio]):not([type=submit]):not([type=button]):not([type=file]),textarea:visible:enabled:not([readonly])'), n = await fields.count(), text = of(TEXTS);
        last = `typing ${JSON.stringify(text.slice(0, 20))}`;
        if (n) await fields.nth(Math.floor(b * n)).fill(text, { timeout: 1500 }).catch(() => {});
      } else if (r < 0.9) { last = 'scrolling'; await page.mouse.wheel(0, Math.round((a - 0.4) * 1500)); }
      else { last = `key ${of(KEYS)}`; await page.keyboard.press(of(KEYS)); }
      const state = page.evaluate(async () => { await new Promise((done) => setTimeout(done, 60)); return document.body?.innerText.trim() || document.querySelector('img,canvas,video') ? 'ok' : 'empty'; }).catch(() => 'leaving');
      const alive = await Promise.race([state, page.waitForTimeout(6000).then(() => 'frozen')]);
      if (alive === 'frozen') { add('critical', 'Page stops responding', `After ${last} (action ${did + 1}, seed ${seed})`, 'Look for an endless loop in the script behind this action.'); break; }
      const stopped = blocked(page) > writes, errors = seen.errors.slice(read); // errors may come from our own safety stop
      if (!stopped) for (const e of errors) if (!(p.known || []).includes(e) && !found.has(e)) found.set(e, `after ${last}`);
      if (alive === 'empty' && !stopped && !leaving) found.set('The page became empty', `after ${last}`);
      if (stopped || leaving || alive !== 'ok' || page.url().split('#')[0] !== p.url.split('#')[0]) await openPage();
      read = stopped ? seen.errors.length : read + errors.length;
    }
    if (seen.crashed) add('critical', 'Page crashes', `After ${last} (action ${did}, seed ${seed})`, 'Repeat the test with this seed while the browser console is open.');
  } catch (e) { if (!seen.crashed) add('info', 'Random use stopped early', firstLine(e)); }
  // Errors that a plain click also causes are already reported there.
  const known = [...(p.first?.issues || []), ...p.issues].filter((i) => i.method === 'clicking').map((i) => i.detail).join('\n');
  for (const [e, when] of found) if (!known.includes(e)) add('major', 'Random use causes an error', `${e}, ${when} (seed ${seed})`, 'Repeat the action described here with the browser console open.');
  await page.close().catch(() => {});
  return did;
}

module.exports = { explore, tryForms, monkey, listControls, CONTROLS, watch };
