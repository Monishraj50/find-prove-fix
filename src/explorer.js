// Clicks through a page's controls like a curious user and records what breaks.
// Safe by default: risky labels are skipped, and anything other than GET/HEAD/OPTIONS is
// blocked at the network layer, so exploring cannot submit, buy or delete anything.
const RISKY = /delete|remove|pay|buy|purchase|order|checkout|log ?out|sign ?out|unsubscribe|cancel|deactivate|send|publish/i;
const SELECTOR = 'button, [role=button], [role=tab], summary, input[type=button], input[type=submit]';
const READ_ONLY = new Set(['GET', 'HEAD', 'OPTIONS']);

async function explore(ctx, url, { maxActions = 12 } = {}) {
  const page = await ctx.newPage();
  const issues = [];
  const actions = [];
  let errors = [];
  let blocked = 0;
  let badStatus = [];
  let popup = false;
  page.on('popup', (p) => { popup = true; p.close().catch(() => {}); });
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 300)));
  page.on('response', (r) => r.status() >= 500 && badStatus.push(`HTTP ${r.status()} ${r.url()}`));
  page.on('dialog', (d) => d.dismiss().catch(() => {}));
  await page.route('**/*', (route) => {
    if (READ_ONLY.has(route.request().method())) return route.continue();
    blocked++;
    return route.abort('blockedbyclient');
  });
  const open = async () => {
    await page.goto(url, { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(200);
  };
  const add = (severity, title, detail) => issues.push({ category: 'Interaction', severity, title, detail });

  try {
    await open();
    const count = await page.locator(SELECTOR).count();
    for (let i = 0; i < count && actions.length < maxActions; i++) {
      if (i > 0) await open(); // fresh page each time, so one click cannot affect the next
      const el = page.locator(SELECTOR).nth(i);
      if (!(await el.isVisible().catch(() => false)) || !(await el.isEnabled().catch(() => false))) continue;
      const info = await el.evaluate((n) => ({
        label: (n.innerText || n.value || n.getAttribute('aria-label') || '').trim().slice(0, 60),
        submits: !!n.form && (n.type === 'submit' || n.type === 'image'),
        // GET forms change state on badly built servers, so they are not submitted either.
        form: n.form ? `${(n.form.method || 'get').toUpperCase()} ${n.form.action}` : '',
      }));
      const label = info.label || '(no label)';
      if (RISKY.test(info.label)) { actions.push({ label, result: 'skipped (risky label)' }); continue; }
      if (info.submits) {
        const r = await el.evaluate((n) => ({
          noValidate: n.form.noValidate,
          emptyAccepted: n.form.checkValidity() && [...n.form.elements].some((f) => /^(text|email|password|tel|url|)$/.test(f.type) && f.tagName !== 'BUTTON' && !f.value),
        }));
        if (r.emptyAccepted) add('minor', 'Form can be submitted empty (no browser validation)', `"${label}" → ${info.form}`);
        actions.push({ label, result: 'form inspected, not submitted' });
        continue;
      }
      errors = []; badStatus = []; blocked = 0; popup = false;
      const before = { url: page.url(), html: await page.content() };
      try {
        await el.click({ timeout: 3000 });
      } catch {
        add('major', 'Control cannot be clicked', `"${label}" is visible but covered, moving or unresponsive`);
        actions.push({ label, result: 'not clickable' });
        continue;
      }
      await page.waitForTimeout(500);
      if (blocked) { // errors here may come from our own block, so they prove nothing
        actions.push({ label, result: 'write request blocked for safety' });
        continue;
      }
      const changed = popup || page.url() !== before.url || (await page.content().catch(() => '')) !== before.html;
      if (errors.length) add('major', 'Clicking a control causes a JavaScript error', `"${label}": ${errors[0]}`);
      for (const b of badStatus) add('critical', 'Clicking a control causes a server error', `"${label}": ${b}`);
      if (!changed && !errors.length && !badStatus.length)
        add('info', 'Control had no visible effect', `"${label}": may be a dead button, worth a manual look`);
      actions.push({ label, result: errors.length || badStatus.length ? 'error' : changed ? 'ok' : 'no effect' });
    }
  } catch (e) {
    add('info', 'Exploration stopped early', e.message.split('\n')[0]);
  }
  await page.close();
  return { issues, actions };
}
module.exports = { explore };
