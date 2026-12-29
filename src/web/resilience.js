// What happens when things go wrong: failing servers, lost connections, slow phones and long use.
const { visit, clearOverlays, explain, hung, HANG } = require('./browser');
const { readTimings, readCauses, errorProof } = require('./page-checks');
const { caught, snap } = require('./pictures');
const { listControls, CONTROLS } = require('./interact');
const { RISKY_LABEL } = require('./safety');
const { issue, seconds } = require('../util');

const textOf = (page) => page.evaluate(() => document.body.innerText.trim()).catch(() => '');
const SAYS_SO = /error|wrong|fail|unavailable|try again|could ?n.t|cannot|can.t|offline|problem|sorry|fehler|erreur|errore|erro\b|hiba|fout|エラー|错误|오류/i;

/** Opens the page while its API, outside services or the connection fail. Returns what was tried. */
async function recovery(browser, options, p, site, book) {
  const known = p.known || [], add = (sev, title, detail, fix, proof) => p.issues.push(issue('recovery', sev, title, detail, fix, proof));
  const look = async (name, { block, loseConnection } = {}) => {
    const ctx = await browser.newContext(options), page = await ctx.newPage(), errors = [], stacks = new Map(), stopped = [];
    page.on('pageerror', (e) => { const text = String(e.message).slice(0, 200); errors.push(text); stacks.set(text, e.stack); });
    let hit = 0;
    if (block) await page.route('**/*', (route) => { const answer = block(route.request()); if (!answer) return route.continue(); hit++; if (stopped.length < 6) stopped.push(`${route.request().method()} ${route.request().url()}`); return answer(route); });
    try {
      await page.goto(p.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(1500);
      if (loseConnection) { await ctx.setOffline(true); await page.waitForTimeout(700); await ctx.setOffline(false); await page.waitForTimeout(500); }
      const r = { hit, text: await textOf(page), errors: errors.filter((e) => !known.includes(e)) };
      const { proof } = await caught(page, name ? book : null, { method: 'recovery', severity: 'major', title: name, proof: {} }); // nobody can see this state later
      return { ...r, ...proof, stopped, stacks, hangs: hung(page) };
    } catch (e) { return { hit, text: '', errors: [explain(e)], stopped, stacks, hangs: hung(page) }; } finally { await ctx.close(); }
  };
  /** What was switched off, how to do it by hand, and what the page looked like. */
  const proofOf = async (r, did, see, error) => {
    const { picture, size, marks } = r, code = error ? await errorProof(error, r.stacks.get(error), p.code) : {};
    return { ...(picture && { picture, size, marks }), ...(error && { console: true }), did, see, ...code, log: [...(code.log || []), ...(r.stopped.length ? [['Switched off', r.stopped.join('\n')]] : [])] };
  };
  const [normal, api, others, offline] = await Promise.all([
    look(''),
    look('API down', { block: (q) => /^(fetch|xhr)$/.test(q.resourceType()) && site.has(q.url()) && ((r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{}' })) }),
    look('outside services down', { block: (q) => /^https?:/.test(q.url()) && !site.has(q.url()) && ((r) => r.abort('connectionrefused')) }),
    look('connection lost', { loseConnection: true }),
  ]);
  const down = (r) => [`Open the developer tools (F12), tab Network, and block ${new URL(r.stopped[0].split(' ')[1]).origin}${site.has(r.stopped[0].split(' ')[1]) ? new URL(r.stopped[0].split(' ')[1]).pathname : ''}`, 'Load the page again'];
  const hangs = async (r, when, did) => { if (r.hangs && !normal.hangs) add('critical', `${HANG.title} when ${when}`, HANG.detail, HANG.fix, await proofOf(r, did, HANG.see)); return r.hangs; };
  const tried = ['connection lost'], words = normal.text.length, lost = (r) => words > 60 && r.text.length < words * 0.4;
  if (api.hit) {
    tried.push('API down');
    const says = (r) => r.text.split('\n').some((l) => SAYS_SO.test(l) && !normal.text.includes(l));
    if (await hangs(api, 'its API fails', down(api))) { /* it cannot say anything */ } else if (lost(api) && !says(api)) add('major', 'Page is empty when its API fails', `${api.text.length} instead of ${words} characters of text`, 'Show the page and a message such as "Could not load. Try again".', await proofOf(api, down(api), 'Most of the page is missing, and nothing says why'));
    else if (api.errors.length) add('major', 'Script error when the API fails', api.errors[0], 'Handle failed requests with try and catch, and check response.ok.', await proofOf(api, down(api), 'The console shows this error', api.errors[0]));
    else if (api.text !== normal.text && !lost(api) && !says(api)) add('minor', 'Page does not say that data could not be loaded', 'Parts are missing without a message', 'Show a short message and a button to try again.', await proofOf(api, down(api), 'Parts of the page are missing, and nothing says why'));
  }
  if (others.hit) {
    tried.push('outside services down');
    if (await hangs(others, 'an outside service is down', down(others))) { /* it cannot show anything */ } else if (lost(others)) add('critical', 'Page is empty when an outside service is down', `${others.text.length} instead of ${words} characters of text`, 'Host the files the page cannot work without yourself.', await proofOf(others, down(others), 'Most of the page is missing'));
    else if (others.errors.length) add('major', 'Script error when an outside service is down', others.errors[0], 'Check that the outside script is there before using it.', await proofOf(others, down(others), 'The console shows this error', others.errors[0]));
  }
  if (await hangs(offline, 'the connection is lost', ['Switch off the connection of the computer while the page is open'])) return tried;
  if (offline.errors.length) add('minor', 'Script error when the connection is lost', offline.errors[0], 'Expect that requests can fail at any time.', await proofOf(offline, ['Switch off the connection of the computer while the page is open'], 'The console shows this error', offline.errors[0]));
  return tried;
}

/** How bad it is when the main content arrives after so many milliseconds. The limits are those of Google. */
const tooSlow = (ms) => (seconds(ms) > 4 ? 'major' : seconds(ms) > 2.5 ? 'minor' : '');

/** A mid-range phone (4 times slower) on a slow 4G connection, the same setting as Google Lighthouse. */
async function slowPhone(ctx, p, book, screen) {
  const add = (sev, title, detail, fix, proof) => p.issues.push(issue('network', sev, title, detail, fix, proof)), views = [];
  const slow = (what) => [`Use a phone, or make the window ${screen.width} pixels wide`, 'Open the developer tools (F12), tab Network, and choose the speed "' + what + '"', 'Load the page again'];
  const at = async (kbit, latency, cpu, wait, timeout) => {
    const page = await ctx.newPage(), cdp = await ctx.newCDPSession(page);
    try {
      await cdp.send('Network.enable');
      await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
      await cdp.send('Network.emulateNetworkConditions', { offline: false, latency, downloadThroughput: (kbit * 1000) / 8, uploadThroughput: (kbit * 1000) / 16 });
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
      const t = Date.now();
      await page.goto(p.url, { waitUntil: wait, timeout });
      const ms = Date.now() - t;
      await page.waitForTimeout(300);
      const m = await readTimings(page), why = await readCauses(page);
      return { ms, ...m, why, view: m.lcp > 2500 ? await snap(page, book, [why.main].filter(Boolean)) : {} };
    } catch { views[cpu] = (await caught(page, book, { method: 'network', severity: 'major', title: `after ${timeout / 1000} seconds`, proof: {} })).proof; return null; } finally { await page.close().catch(() => {}); }
  };
  // The second one mostly waits, so it does not disturb the first.
  const [phone, poor] = await Promise.all([at(1600, 150, 4, 'load', 45000), at(400, 400, 1, 'domcontentloaded', 30000)]);
  if (!phone) add('critical', 'Page does not open on a slow phone', 'Not finished after 45 seconds', 'Send much less at the start: smaller images and fewer scripts.', { ...views[4], did: slow('Slow 4G'), see: 'The page is not finished after 45 seconds' });
  else if (tooSlow(phone.lcp)) add(tooSlow(phone.lcp), 'Slow on a phone with a weak connection', `Main content after ${(phone.lcp / 1000).toFixed(1)} seconds. Good is up to 2.5`, 'Load the most important content first, and smaller images on phones.', { at: [phone.why.main].filter(Boolean), ...phone.view, did: slow('Slow 4G'), see: `The main content comes after ${(phone.lcp / 1000).toFixed(1)} seconds`, log: [['Measured', `First text or picture ${(phone.fcp / 1000).toFixed(1)} s\nMain content ${(phone.lcp / 1000).toFixed(1)} s\nEverything loaded ${(phone.ms / 1000).toFixed(1)} s`], ['Slowest files', (phone.why.files || []).join('\n')]] });
  if (!poor) add('major', 'Page does not open on a very poor connection', 'Nothing after 30 seconds at 400 kbit/s', 'Show text before scripts and images are loaded.', { ...views[1], did: slow('3G'), see: 'Nothing can be seen after 30 seconds' });
  return phone;
}

/** Uses the page again and again and measures the memory after each round. */
async function memory(ctx, p) {
  return visit(ctx, p.url, async (page) => {
    await clearOverlays(page);
    const cdp = await ctx.newCDPSession(page), rounds = [];
    await cdp.send('Performance.enable');
    const measure = async () => {
      await cdp.send('HeapProfiler.collectGarbage');
      const m = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]));
      return { mb: m.JSHeapUsedSize / 1e6, nodes: m.Nodes, listeners: m.JSEventListeners };
    };
    const names = new Set((p.actions || []).filter((a) => a.result === 'works').map((a) => a.label));
    for (let i = 0; i < 7; i++) {
      const controls = (await page.evaluate(listControls, CONTROLS)).filter((c) => c.kind === 'click' && names.has(c.label) && !RISKY_LABEL.test(c.label)).slice(0, 4);
      for (let n = 0; n < 3; n++) for (const c of controls) await page.locator(CONTROLS).nth(c.index).click({ timeout: 400, noWaitAfter: true }).catch(() => {});
      await page.keyboard.press('Escape');
      await page.mouse.wheel(0, 3000); await page.waitForTimeout(150); await page.mouse.wheel(0, -3000); await page.waitForTimeout(250);
      if (page.url().split('#')[0] !== p.url.split('#')[0]) return { skipped: 'the page changed its address' };
      rounds.push(await measure());
    }
    const proof = { did: [names.size ? `Click ${[...names].slice(0, 4).map((n) => `"${n}"`).join(', ')} again and again, and scroll down and up` : 'Scroll down and up again and again', 'Measure in the developer tools (F12), tab Memory, after each round'], see: 'The number grows in every round', log: [['After each round', rounds.map((r, i) => `${i + 1}: ${r.mb.toFixed(1)} MB, ${r.nodes} elements, ${r.listeners} listeners`).join('\n')]] };
    const steady = rounds.slice(1), first = steady[0], last = steady.at(-1);
    const grows = (k) => steady.every((r, i) => !i || r[k] > steady[i - 1][k]);
    if (grows('mb') && last.mb - first.mb > 1 && last.mb > first.mb * 1.15) p.issues.push(issue('memory', 'major', 'Memory keeps growing while the page is used', `From ${first.mb.toFixed(1)} to ${last.mb.toFixed(1)} MB in ${steady.length} rounds`, 'Look for lists, timers or listeners that are added again and again and never removed.', proof));
    else if (grows('nodes') && last.nodes - first.nodes > 300) p.issues.push(issue('memory', 'minor', 'Page elements pile up while the page is used', `From ${first.nodes} to ${last.nodes} elements in ${steady.length} rounds`, 'Remove elements that are no longer shown.', proof));
    return { from: +first.mb.toFixed(1), to: +last.mb.toFixed(1), rounds: steady.length };
  });
}

module.exports = { recovery, slowPhone, tooSlow, memory };
