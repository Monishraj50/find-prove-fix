// The same pages on other screens, in other browsers and in other regions of the world.
const path = require('path');
const DEVICES = require('../devices');
const checks = require('./page-checks');
const { phoneLayout, tooWide } = require('./people');
const { launch, clearOverlays, explain, picture, hung, HANG } = require('./browser');
const { caught } = require('./pictures');
const { issue, attempt, pool, firstLine } = require('../util');

async function onDevices(browser, pages, names, { shotDir, options, log, worked }) {
  let done = 0;
  await pool(names.filter((n) => n !== 'desktop'), 2, async (key) => {
    const { name, options: screen } = DEVICES[key], phone = key !== 'tablet';
    const ctx = await browser.newContext({ ...options, ...screen });
    await pool(pages, 2, async (p) => {
      log(`${name}: ${p.url}`, done++, pages.length * (names.length - 1));
      const page = await ctx.newPage(), found = [];
      try {
        await page.goto(p.url, { waitUntil: 'load', timeout: 30000 });
        await page.waitForTimeout(300);
        const shot = `p${p.index}-${key}.png`;
        await picture(page, path.join(shotDir, shot)).then(() => { p.screenshots[key] = `screenshots/${shot}`; log.picture?.(p.screenshots[key], p.url); }).catch(() => {});
        await clearOverlays(page);
        await attempt('phones', found, () => phoneLayout(page, phone, p.source), worked);
        if (key === 'mobile') await attempt('phones', found, () => checks.tapTargets(page));
      } catch (e) { if (!hung(page)) found.push(issue('phones', 'major', 'Page does not open on this screen', explain(e), '', { log: [['Browser', firstLine(e)]] })); }
      if (hung(page)) found.push(issue('phones', 'critical', HANG.title, HANG.detail, HANG.fix, { did: ['Open the page on this screen'], see: HANG.see }));
      p.issues.push(...found.map((i) => ({ ...i, device: name })));
      await page.close().catch(() => {});
    });
    await ctx.close();
  });
  // Pictures are taken side by side. The report shows them in the order of the list.
  for (const p of pages) p.screenshots = { ...Object.fromEntries(Object.keys(DEVICES).filter((k) => p.screenshots[k]).map((k) => [k, p.screenshots[k]])), ...p.screenshots };
}

const NAMES = { firefox: 'Firefox', webkit: 'Safari engine' };
/** Errors, empty pages and layout trouble that Chrome does not show. */
async function inBrowsers(pages, names, { shotDir, options, log, book }) {
  const tested = [], missing = [];
  await pool(names, 1, async (key) => {
    let browser;
    try { browser = await launch(key); } catch { missing.push(key); return; }
    tested.push(NAMES[key]);
    try {
      const ctx = await browser.newContext({ ...options, ...DEVICES.desktop.options });
      let done = 0;
      await pool(pages, 3, async (p) => {
        log(`${NAMES[key]}: ${p.url}`, done++, pages.length);
        const page = await ctx.newPage(), errors = [], stacks = new Map(), known = p.known || [];
        page.on('pageerror', (e) => { const text = String(e.message).slice(0, 300); errors.push(text); stacks.set(text, e.stack); });
        const add = async (sev, title, detail, fix, proof, places) => p.issues.push({ ...(await caught(page, book, issue('browsers', sev, title, detail, fix, proof), places, !!places)), device: NAMES[key] });
        try {
          await page.goto(p.url, { waitUntil: 'load', timeout: 30000 });
          await page.waitForTimeout(700);
          const shot = `p${p.index}-${key}.png`;
          await page.screenshot({ path: path.join(shotDir, shot) }).then(() => { p.screenshots[key] = `screenshots/${shot}`; log.picture?.(p.screenshots[key], p.url); }).catch(() => {});
          const now = await page.evaluate(() => ({ text: document.body.innerText.trim().length, wide: document.documentElement.scrollWidth - document.documentElement.clientWidth }));
          const before = p.dom.texts.join(' ').length;
          if (before > 40 && now.text < before * 0.3) await add('critical', `Page is empty or incomplete in ${NAMES[key]}`, `${now.text} characters of text instead of about ${before}`, 'Open the page in this browser and check its console. A feature it does not support often stops the whole script.', { log: [['Errors in this browser', errors.slice(0, 5).join('\n')]] });
          if (now.wide > 20) { const who = await tooWide(page).catch(() => []); await add('minor', `Page scrolls sideways in ${NAMES[key]}`, `${now.wide} pixels`, 'Compare the screenshots of this page.', { log: [['Too wide', who.map(([name]) => name).join('\n')]] }, who.map(([, place]) => place)); }
        } catch (e) { if (!hung(page)) await add('major', `Page does not open in ${NAMES[key]}`, explain(e), '', { log: [['Browser', firstLine(e)]] }); }
        if (hung(page)) await add('critical', `${HANG.title} in ${NAMES[key]}`, HANG.detail, HANG.fix, { did: ['Open the page in this browser'], see: HANG.see });
        // Every browser words the same error differently, so pages that also fail in Chrome are not reported again.
        const [fresh] = errors.filter((e) => !known.includes(e));
        if (errors.length > known.length && fresh) await add('major', `Script error only in ${NAMES[key]}`, fresh, 'Check that this browser supports the feature named here, and add a fallback.', await checks.errorProof(fresh, stacks.get(fresh), p.code));
        await page.close().catch(() => {});
      });
    } finally { await browser.close(); }
  });
  return { tested, missing };
}

/** Other time zones and number formats: script errors or broken dates that do not appear at home. */
async function inRegions(browser, pages, { options, log, book }) {
  const REGIONS = [['German, Kiribati time (UTC+14)', 'de-DE', 'Pacific/Kiritimati'], ['Arabic, Los Angeles time', 'ar-EG', 'America/Los_Angeles']];
  await pool(REGIONS, 2, async ([name, locale, timezoneId]) => {
    const ctx = await browser.newContext({ ...options, ...DEVICES.desktop.options, locale, timezoneId });
    for (const p of pages.slice(0, 4)) {
      log(`${name}: ${p.url}`);
      const page = await ctx.newPage(), errors = [], stacks = new Map(), region = { region: `language ${locale} and time zone ${timezoneId}` };
      page.on('pageerror', (e) => { const text = String(e.message).slice(0, 300); errors.push(text); stacks.set(text, e.stack); });
      try {
        await page.goto(p.url, { waitUntil: 'load', timeout: 30000 });
        await page.waitForTimeout(400);
        const known = new Set([...(p.first?.issues || []), ...p.issues].filter((i) => i.method === 'content').map((i) => i.title));
        const fresh = errors.filter((e) => !(p.known || []).includes(e));
        if (fresh.length) p.issues.push(await caught(page, book, issue('languages', 'major', 'Script error in another region', `${name}: ${fresh[0]}`, 'Do not read back dates or numbers that were formatted for people. Use ISO dates and plain numbers in code.', { ...region, ...(await checks.errorProof(fresh[0], stacks.get(fresh[0]), p.code)) })));
        for (const i of checks.content(await checks.readPage(page)).filter((x) => x.title === 'Program value shown as text' && !known.has(x.title))) p.issues.push(await caught(page, book, issue('languages', 'major', 'Date or number breaks in another region', `${name}: ${i.detail}`, i.fix, region), i.proof.at));
      } catch { /* a page that does not open is reported elsewhere */ }
      await page.close().catch(() => {});
    }
    await ctx.close();
  });
}

module.exports = { onDevices, inBrowsers, inRegions, NAMES };
