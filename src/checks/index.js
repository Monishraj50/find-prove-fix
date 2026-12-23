// Each check returns a list of issues: { category, severity, title, detail, page }
// severity: critical | major | minor | info
const fs = require('fs');
const axeSource = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

const SEC_HEADERS = {
  'content-security-policy': 'major',
  'strict-transport-security': 'major',
  'x-content-type-options': 'minor',
  'x-frame-options': 'minor',
  'referrer-policy': 'minor',
};

function issue(category, severity, title, detail) {
  return { category, severity, title, detail };
}

/** Functional: HTTP status, console errors, JS exceptions, failed requests. */
function functional(ctx) {
  const out = [];
  const { status, consoleErrors, pageErrors, failedRequests } = ctx;
  if (status === null) out.push(issue('Functional', 'critical', 'Page failed to load', ctx.loadError || 'No response'));
  else if (status >= 500) out.push(issue('Functional', 'critical', `Server error (HTTP ${status})`, ctx.url));
  else if (status >= 400) out.push(issue('Functional', 'major', `Client error (HTTP ${status})`, ctx.url));
  for (const e of pageErrors) out.push(issue('Functional', 'major', 'Uncaught JavaScript exception', e));
  for (const e of consoleErrors) out.push(issue('Functional', 'minor', 'Console error', e));
  for (const r of failedRequests) out.push(issue('Functional', r.type === 'document' ? 'major' : 'minor', `Failed resource (${r.reason})`, r.url));
  return out;
}

/** Performance: navigation timing, page weight, request count. */
async function performance(page, ctx) {
  const out = [];
  const m = await page.evaluate(() => {
    const n = performance.getEntriesByType('navigation')[0];
    const res = performance.getEntriesByType('resource');
    const paint = performance.getEntriesByName('first-contentful-paint')[0];
    const bytes = res.reduce((s, r) => s + (r.transferSize || 0), 0) + (n ? n.transferSize || 0 : 0);
    return {
      ttfb: n ? Math.round(n.responseStart - n.requestStart) : null,
      domContentLoaded: n ? Math.round(n.domContentLoadedEventEnd) : null,
      load: n ? Math.round(n.loadEventEnd) : null,
      fcp: paint ? Math.round(paint.startTime) : null,
      requests: res.length + 1,
      bytes,
    };
  });
  ctx.metrics = m;
  if (m.load > 5000) out.push(issue('Performance', 'major', 'Slow page load', `Load event at ${m.load} ms (target < 3000 ms)`));
  else if (m.load > 3000) out.push(issue('Performance', 'minor', 'Page load could be faster', `Load event at ${m.load} ms`));
  if (m.ttfb > 800) out.push(issue('Performance', 'minor', 'Slow server response (TTFB)', `${m.ttfb} ms (target < 800 ms)`));
  if (m.fcp > 2500) out.push(issue('Performance', 'minor', 'Slow First Contentful Paint', `${m.fcp} ms`));
  if (m.bytes > 3e6) out.push(issue('Performance', 'major', 'Heavy page', `${(m.bytes / 1e6).toFixed(1)} MB transferred`));
  if (m.requests > 100) out.push(issue('Performance', 'minor', 'Many network requests', `${m.requests} requests`));
  return out;
}

/** Accessibility: axe-core (WCAG 2.x A/AA). */
async function accessibility(page) {
  await page.evaluate(axeSource); // not a <script> tag: a strict CSP would block that
  const res = await page.evaluate(async () =>
    window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice'] } })
  );
  const map = { critical: 'critical', serious: 'major', moderate: 'minor', minor: 'minor' };
  return res.violations.map((v) =>
    issue(
      'Accessibility',
      map[v.impact] || 'minor',
      v.help,
      `${v.nodes.length} element(s), e.g. ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')} — ${v.helpUrl}`
    )
  );
}

/** SEO & content basics. */
async function seo(page) {
  const out = [];
  const d = await page.evaluate(() => ({
    title: document.title,
    desc: document.querySelector('meta[name="description"]')?.content || '',
    h1: document.querySelectorAll('h1').length,
    lang: document.documentElement.lang,
    viewport: !!document.querySelector('meta[name="viewport"]'),
    canonical: !!document.querySelector('link[rel="canonical"]'),
    imgsNoAlt: [...document.images].filter((i) => !i.hasAttribute('alt')).length,
    brokenImgs: [...document.images].filter((i) => i.complete && i.naturalWidth === 0 && i.src).map((i) => i.src),
  }));
  if (!d.title) out.push(issue('SEO', 'major', 'Missing <title>', ''));
  else if (d.title.length > 60) out.push(issue('SEO', 'info', 'Title longer than 60 chars', d.title));
  if (!d.desc) out.push(issue('SEO', 'minor', 'Missing meta description', ''));
  if (d.h1 === 0) out.push(issue('SEO', 'minor', 'No <h1> heading', ''));
  if (d.h1 > 1) out.push(issue('SEO', 'info', 'Multiple <h1> headings', `${d.h1} found`));
  if (!d.lang) out.push(issue('SEO', 'minor', 'Missing lang attribute on <html>', ''));
  if (!d.viewport) out.push(issue('Mobile', 'major', 'Missing viewport meta tag', 'Page will not scale on phones'));
  if (!d.canonical) out.push(issue('SEO', 'info', 'No canonical link', ''));
  if (d.imgsNoAlt) out.push(issue('SEO', 'minor', 'Images without alt attribute', `${d.imgsNoAlt} image(s)`));
  for (const src of d.brokenImgs) out.push(issue('Functional', 'major', 'Broken image', src));
  return out;
}

/** Security: headers, HTTPS, mixed content, insecure forms. */
function security(ctx) {
  const out = [];
  const h = ctx.headers || {};
  const isHttps = ctx.url.startsWith('https:');
  if (!isHttps && !/^http:\/\/(localhost|127\.)/.test(ctx.url)) out.push(issue('Security', 'critical', 'Page served over plain HTTP', ctx.url));
  for (const [name, sev] of Object.entries(SEC_HEADERS)) {
    if (name === 'strict-transport-security' && !isHttps) continue;
    if (!h[name]) out.push(issue('Security', sev, `Missing ${name} header`, ''));
  }
  if (h['x-powered-by']) out.push(issue('Security', 'info', 'Server leaks technology via X-Powered-By', h['x-powered-by']));
  for (const u of ctx.mixedContent) out.push(issue('Security', 'major', 'Mixed content (HTTP resource on HTTPS page)', u));
  return out;
}

async function insecureForms(page) {
  const forms = await page.evaluate(() =>
    [...document.forms].map((f) => ({
      action: f.action,
      method: (f.method || 'get').toLowerCase(),
      hasPassword: !!f.querySelector('input[type=password]'),
      unlabeled: [...f.querySelectorAll('input:not([type=hidden]):not([type=submit]),select,textarea')].filter(
        (el) => !(el.labels && el.labels.length) && !el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby')
      ).length,
    }))
  );
  const out = [];
  for (const f of forms) {
    if (f.hasPassword && f.action.startsWith('http:') && !/localhost|127\./.test(f.action))
      out.push(issue('Security', 'critical', 'Password form submits over HTTP', f.action));
    if (f.hasPassword && f.method === 'get') out.push(issue('Security', 'major', 'Password form uses GET (credentials in URL)', f.action));
    if (f.unlabeled) out.push(issue('Forms', 'minor', 'Form fields without labels', `${f.unlabeled} field(s) in form → ${f.action}`));
  }
  return out;
}

/** Mobile / responsive: horizontal overflow, small tap targets, tiny text. */
async function responsive(page, deviceName) {
  const r = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const overflow = document.documentElement.scrollWidth - vw;
    const offenders = [];
    if (overflow > 2) {
      for (const el of document.querySelectorAll('body *')) {
        const b = el.getBoundingClientRect();
        if (b.right > vw + 2 && b.width > 0 && offenders.length < 3)
          offenders.push(el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : ''));
      }
    }
    const small = [...document.querySelectorAll('a,button,input,select,[role=button]')].filter((el) => {
      const b = el.getBoundingClientRect();
      if (getComputedStyle(el).display === 'inline' && el.tagName === 'A') return false; // inline text links are exempt (WCAG 2.5.8)
      return b.width > 0 && b.height > 0 && (b.width < 24 || b.height < 24);
    }).length;
    const tinyText = [...document.querySelectorAll('p,span,a,li,td,label')].filter((el) => {
      const fs = parseFloat(getComputedStyle(el).fontSize);
      return el.textContent.trim() && fs < 12;
    }).length;
    return { overflow, offenders, small, tinyText };
  });
  const out = [];
  if (r.overflow > 2)
    out.push(issue('Mobile', 'major', `Horizontal scroll on ${deviceName}`, `Content is ${r.overflow}px wider than screen. Offenders: ${r.offenders.join(', ')}`));
  if (r.small) out.push(issue('Mobile', 'minor', `Small tap targets on ${deviceName}`, `${r.small} element(s) smaller than 24×24 px`));
  if (r.tinyText) out.push(issue('Mobile', 'minor', `Text too small on ${deviceName}`, `${r.tinyText} element(s) under 12px`));
  return out;
}

module.exports = { functional, performance, accessibility, seo, security, insecureForms, responsive };
