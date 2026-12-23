// User journeys: steps in plain English, one per line. Unlike the other tests, these really submit data.
const path = require('path');
const fs = require('fs');
const { firstLine } = require('../util');
const HIDE = '••••';
const PRIVATE = /pass|secret|token|\bpin\b|cvv|card/i;

const STEPS = [
  [/^open\s+(\S+)$/i, 'open'], [/^fill\s+(.+?)\s+with\s+(.*)$/i, 'fill'], [/^choose\s+(.+?)\s+in\s+(.+)$/i, 'choose'],
  [/^check\s+(.+)$/i, 'check'], [/^uncheck\s+(.+)$/i, 'uncheck'], [/^click\s+(.+)$/i, 'click'], [/^press\s+(\S+)$/i, 'press'], [/^wait\s+(\d+)$/i, 'wait'],
  [/^expect no text\s+(.+)$/i, 'noText'], [/^expect text\s+(.+)$/i, 'text'], [/^expect url\s+(.+)$/i, 'url'], [/^expect title\s+(.+)$/i, 'title'],
];
const HELP = 'open /page, fill Email with a@b.com, choose Blue in Color, check Terms, click Log in, press Enter, wait 2, expect text Welcome, expect no text Error, expect url /home, expect title Shop';

/** Text to [{ name, steps }]. $NAME is replaced by an environment variable, so passwords need not be written down. */
function parseFlows(text, env = {}) {
  const flows = [];
  String(text || '').split('\n').forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const name = line.match(/^test:\s*(.+)$/i);
    if (name) { flows.push({ name: name[1], steps: [] }); return; }
    if (!flows.length) flows.push({ name: 'Journey 1', steps: [] });
    const [pattern, action] = STEPS.find(([re]) => re.test(line)) || [];
    if (!action) throw new Error(`Journey line ${i + 1} is not understood: "${line}". Use for example: ${HELP}`);
    let [, target, value = ''] = line.match(pattern);
    const variable = value.match(/^\$([A-Z_][A-Z0-9_]*)$/);
    if (variable && env[variable[1]] === undefined) throw new Error(`Journey line ${i + 1} uses ${value}, but this environment variable is not set`);
    if (variable) value = env[variable[1]];
    const secret = action === 'fill' && (variable || PRIVATE.test(target));
    flows[flows.length - 1].steps.push({ action, target, value, secret, line: secret ? `fill ${target} with ${HIDE}` : line });
  });
  return flows;
}

async function step(page, s, startUrl) {
  const named = (t) => page.getByLabel(t).or(page.getByPlaceholder(t)).or(page.locator(`[name=${JSON.stringify(t)}],[id=${JSON.stringify(t)}]`)).first();
  switch (s.action) {
    case 'open': { const r = await page.goto(new URL(s.target, startUrl).href); if (r && r.status() >= 400) throw new Error(`The page answers with HTTP ${r.status()}`); break; }
    case 'fill': await named(s.target).fill(s.value); break;
    case 'choose': await named(s.value).selectOption({ label: s.target }); break;
    case 'check': await named(s.target).check(); break;
    case 'uncheck': await named(s.target).uncheck(); break;
    case 'click': {
      // A heading often has the same words as the button below it. So controls come first, then other text.
      const control = (exact) => ['link', 'tab', 'menuitem', 'option', 'switch'].reduce((l, role) => l.or(page.getByRole(role, { name: s.target, exact })), page.getByRole('button', { name: s.target, exact })).filter({ visible: true }).first();
      const choices = [control(true), control(false), page.getByText(s.target, { exact: true }).filter({ visible: true }).first()];
      await choices[1].or(choices[2]).first().waitFor();
      for (const c of choices) if (await c.count()) { await c.click(); break; }
      break;
    }
    case 'press': await page.keyboard.press(s.target); break;
    case 'wait': await page.waitForTimeout(Math.min(Number(s.target), 30) * 1000); break;
    case 'text': await page.getByText(s.target).first().waitFor(); break;
    case 'noText': await page.waitForTimeout(300); await page.getByText(s.target).first().waitFor({ state: 'hidden' }); break;
    case 'url': await page.waitForURL((u) => u.href.includes(s.target)); break;
    case 'title': await page.waitForFunction((t) => document.title.includes(t), s.target); break;
  }
}
const REASON = (e, s) => {
  const text = firstLine(e);
  if (!/Timeout/.test(text)) return s.secret ? text.split(s.value).join(HIDE) : text;
  return { text: `The text "${s.target}" did not appear`, noText: `The text "${s.target}" is still there`, url: `The address never contained "${s.target}"`, title: `The title never contained "${s.target}"`, open: 'The page did not open in time' }[s.action] || `"${s.action === 'choose' ? s.value : s.target}" was not found or could not be used`;
};

/** Runs the journeys one after another, each in a fresh browser session with a video. */
async function runFlows(browser, startUrl, flows, { shotDir, options, prefix = 'flow', keepSession, patience = 8000 }) {
  const results = [];
  for (const [i, flow] of flows.entries()) {
    const video = { recordVideo: { dir: shotDir, size: { width: 1024, height: 640 } } };
    let ctx = await browser.newContext({ ...options, ...video, viewport: { width: 1280, height: 800 } }), page;
    try { page = await ctx.newPage(); } catch { // the video recorder is not installed
      await ctx.close(); ctx = await browser.newContext({ ...options, viewport: { width: 1280, height: 800 } }); page = await ctx.newPage();
    }
    page.setDefaultTimeout(patience);
    const r = { name: flow.name, passed: true, steps: [] };
    try {
      await page.goto(startUrl);
      for (const s of flow.steps) {
        const t = Date.now();
        try { await step(page, s, startUrl); r.steps.push({ step: s.line, ms: Date.now() - t, ok: true }); }
        catch (e) { r.steps.push({ step: s.line, ms: Date.now() - t, ok: false }); Object.assign(r, { passed: false, failedAt: s.line, error: REASON(e, s) }); break; }
      }
      await page.waitForTimeout(300);
    } catch (e) { Object.assign(r, { passed: false, failedAt: `open ${startUrl}`, error: firstLine(e) }); }
    const shot = `${prefix}${i}.png`;
    await page.screenshot({ path: path.join(shotDir, shot) }).then(() => { r.screenshot = `screenshots/${shot}`; }).catch(() => {});
    if (keepSession) r.session = await ctx.storageState();
    const film = page.video();
    await ctx.close();
    if (film) try { fs.renameSync(await film.path(), path.join(shotDir, `${prefix}${i}.webm`)); r.video = `screenshots/${prefix}${i}.webm`; } catch { /* no video this time */ }
    results.push(r);
  }
  return results;
}

module.exports = { parseFlows, runFlows, HELP };
