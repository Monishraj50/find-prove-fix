// Checks made on a page while it is open for the first time. Each returns a list of findings.
const axeSource = require('fs').readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const { issue, some, kb } = require('../util');
const { findSecrets } = require('../secrets');
const plain = require('./plain-words');

const uniq = (list) => [...new Set(list)];

/** Everything the checks need to know about the page's content, read in one go. */
async function readPage(page) {
  const dom = await readContent(page);
  if (dom.lostAnchors.length || dom.forms.some((f) => f.bare)) await markScripted(page, dom).catch(() => {});
  return dom;
}
/** Links and forms that a script takes care of. The browser is asked for the listeners, so nothing in the page is changed. */
async function markScripted(page, dom) {
  const cdp = await page.context().newCDPSession(page);
  /** true or false: a script listens there. null: there is no such element. */
  const hears = async (element, type) => {
    const { result } = await cdp.send('Runtime.evaluate', { expression: element });
    return result.objectId ? (await cdp.send('DOMDebugger.getEventListeners', { objectId: result.objectId })).listeners.some((l) => l.type === type) : null;
  };
  if (dom.lostAnchors.length && await hears('window', 'hashchange')) dom.lostAnchors = [];
  const own = await Promise.all(dom.lostAnchors.map((h) => hears(`document.querySelector('a[href="' + CSS.escape(${JSON.stringify('#' + h)}) + '"]')`, 'click')));
  dom.lostAnchors = dom.lostAnchors.filter((_, i) => !own[i]);
  for (const [i, f] of dom.forms.entries()) {
    for (let up = 0, found = f.bare ? false : null; found === false; up++) { found = await hears(`((e, n) => { while (e && n--) e = e.parentNode; return e; })(document.forms[${i}], ${up})`, 'submit'); f.scripted = !!found; }
  }
  await cdp.detach();
}
function readContent(page) {
  return page.evaluate(() => {
    const visible = (e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && (!e.checkVisibility || e.checkVisibility()); };
    const meta = (n) => document.querySelector(`meta[name="${n}" i],meta[property="${n}" i]`)?.content || '';
    const address = (a) => { try { return new URL(a || '', document.baseURI).href; } catch { return ''; } };
    const images = [...document.images];
    const texts = [];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const n = walk.currentNode, text = n.data.trim();
      if (text && !n.parentElement.closest('code,pre,kbd,samp,var,script,style,noscript,textarea,template,[contenteditable]') && visible(n.parentElement)) texts.push(text);
    }
    const ids = new Set([...document.querySelectorAll('[id],a[name]')].flatMap((e) => [e.id, e.getAttribute('name')]));
    return {
      title: document.title.trim(), description: meta('description'), canonical: document.querySelector('link[rel="canonical" i]')?.href || '',
      robots: meta('robots'), viewport: meta('viewport'), openGraph: !!meta('og:title'), icon: !!document.querySelector('link[rel~="icon" i]'),
      manifest: document.querySelector('link[rel="manifest" i]')?.href || '', lang: document.documentElement.lang, charset: document.characterSet, doctype: document.compatMode === 'CSS1Compat', asked: window.__qa?.asked || [],
      h1: document.querySelectorAll('h1').length, noAlt: images.filter((i) => !i.hasAttribute('alt')).length,
      structured: [...document.querySelectorAll('script[type="application/ld+json" i]')].map((s) => { try { JSON.parse(s.textContent); return ''; } catch (e) { return e.message; } }).filter(Boolean),
      hreflang: [...document.querySelectorAll('link[rel="alternate" i][hreflang]')].map((l) => ({ lang: l.hreflang, href: l.href })),
      brokenImages: images.filter((i) => i.complete && i.naturalWidth === 0 && i.currentSrc).map((i) => i.currentSrc),
      bigImages: images.filter((i) => i.naturalWidth && i.clientWidth && i.naturalWidth * i.naturalHeight > 4 * i.clientWidth * i.clientHeight * Math.max(1, devicePixelRatio) ** 2).map((i) => ({ src: i.currentSrc, has: `${i.naturalWidth}×${i.naturalHeight}`, needs: `${i.clientWidth}×${i.clientHeight}` })),
      texts, print: [document.title, document.links.length, document.getElementsByTagName('*').length, ...images.map((i) => i.src), ...texts].join('|'), empty: !document.body.innerText.trim() && !document.querySelector('img,canvas,svg,video,iframe,object,embed'),
      media: [...document.querySelectorAll('video,audio')].map((m) => ({ loud: m.autoplay && !m.muted && !m.defaultMuted, name: m.currentSrc || m.src || m.querySelector('source')?.src || m.tagName.toLowerCase(), files: [m, ...m.querySelectorAll('source,track')].map((e) => e.src).filter((s) => /^https?:/i.test(s)) })),
      lostAnchors: [...document.querySelectorAll('a[href^="#"]')].map((a) => a.getAttribute('href').slice(1)).filter((h) => h && h !== 'top' && !/^!?\//.test(h) && !ids.has(h) && !ids.has(decodeURIComponent(h.replace(/%(?![0-9a-f]{2})/gi, '%25')))),
      badContacts: [...document.querySelectorAll('a[href^="mailto:" i],a[href^="tel:" i]')].map((a) => a.getAttribute('href')).filter((h) => (/^mailto:/i.test(h) ? !/^mailto:([^@\s?]+@[^@\s?]+\.[^@\s?]+)?(\?|$)/i.test(decodeURIComponent(h)) : !/^tel:[+\d][\d\s().;=a-z-]*$/i.test(decodeURIComponent(h)))),
      links: [...document.querySelectorAll('a[href]')].map((a) => ({ href: a.href, text: (a.innerText || a.getAttribute('aria-label') || '').trim().slice(0, 60) })),
      insecure: [...document.querySelectorAll('[src^="http:" i],link[rel~="stylesheet" i][href^="http:" i],form[action^="http:" i]')].map((e) => e.getAttribute('src') || e.getAttribute('href') || e.getAttribute('action')),
      outsideScripts: [...document.querySelectorAll('script[src]:not([integrity])')].map((s) => s.src).filter((s) => { try { return new URL(s).host !== location.host; } catch { return false; } }),
      tokens: (() => { try { return Object.entries({ ...localStorage, ...sessionStorage }).filter(([, v]) => /eyJ[\w-]{8,}\.eyJ[\w-]{8,}\.[\w-]+/.test(v)).map(([k]) => k); } catch { return []; } })(),
      banner: !!document.querySelector('[id*="onetrust" i],[id*="cookiebot" i],[id*="didomi" i],[id*="usercentrics" i],[class*="cookie-consent" i],[id*="cookie" i],[class*="cookie-banner" i],[aria-label*="cookie" i]'),
      policyLink: [...document.links].some((a) => /privacy|datenschutz|confidentialit|privacidad|privacidade|riservatezza|gizlilik|プライバシー|隐私|隱私|개인정보/i.test(a.innerText + a.href)),
      forms: [...document.forms].map((f) => ({
        action: address(f.getAttribute('action') || location.href), method: (f.getAttribute('method') || 'get').toLowerCase(), bare: !f.hasAttribute('method') && !f.getAttribute('action'), encoding: f.enctype,
        label: ([...f.elements].find((e) => e.type === 'submit' || (e.tagName === 'BUTTON' && e.type !== 'button'))?.innerText || '').trim(),
        hasSubmit: [...f.elements].some((e) => /^(submit|image)$/.test(e.type)), search: f.getAttribute('role') === 'search' || !!f.querySelector('[type=search]'), acceptsEmpty: f.noValidate || f.checkValidity(),
        fields: [...f.elements].filter((e) => /^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName) && !/^(submit|button|image|reset)$/.test(e.type)).map((e) => ({
          name: e.name, type: e.type, value: e.value, required: e.required, hint: [e.name, e.id, e.placeholder, e.getAttribute('aria-label'), e.labels?.[0]?.innerText].filter(Boolean).join(' ').slice(0, 120),
          blocksPaste: /return\s+false|preventDefault/.test(e.getAttribute('onpaste') || ''),
        })),
      })),
    };
  });
}

/** Errors, broken images and missing files. */
function functional(raw, dom, sameSite) {
  const out = [];
  for (const e of uniq(raw.scriptErrors)) out.push(issue('functional', 'major', 'Script error on the page', e, 'Open the browser console on this page and fix the script named here.'));
  for (const e of uniq(raw.consoleErrors)) out.push(issue('functional', 'minor', 'Error in the browser console', e, 'Check what the message refers to. It often points to a feature that does not work.'));
  for (const src of uniq(dom.brokenImages)) out.push(issue('functional', 'major', 'Broken image', src, 'Upload the image or correct its address.'));
  for (const f of raw.failed.filter((x) => !dom.brokenImages.includes(x.url))) {
    const own = sameSite(f.url), vital = /script|stylesheet/.test(f.type), media = f.type === 'media';
    out.push(issue('functional', own && (vital || media) ? 'major' : 'minor', media ? 'Video or sound does not load' : !own ? 'File from another site does not load' : vital ? 'Script or style file does not load' : 'File does not load', `${f.url} (${f.reason})`, 'Correct the address, or remove the reference if the file is no longer used.'));
  }
  return out;
}

const PROGRAM_VALUE = /^(undefined|null|NaN|\[object Object\])$|\[object Object\]|\bInvalid Date\b|[$€£₹¥]\s?(NaN|undefined|null)\b|\bNaN\s?%/;
const TEMPLATE = /\{\{\s*[\w.$|()' -]+\s*\}\}|\$\{[\w.]+\}|<%=/;
const BROKEN_CHARS = /Ã[\u0080-\u00bf]|â€[™œ\u009d“”¢˜]|Â[ £©®°»]|\ufffd/;

function content(dom) {
  const out = [];
  const add = (sev, title, hits, fix) => hits.length && out.push(issue('content', sev, title, some(uniq(hits).map((t) => `"${t.slice(0, 60)}"`)), fix));
  if (dom.empty) out.push(issue('content', 'major', 'Page looks empty', 'No text, image or other content is visible', 'Check that the page finishes loading its content.'));
  add('major', 'Program value shown as text', dom.texts.filter((t) => PROGRAM_VALUE.test(t)), 'A value is missing or not formatted. Show a proper default instead.');
  add('major', 'Placeholder text left on the page', dom.texts.filter((t) => /lorem ipsum|\b(TODO|FIXME):/i.test(t)), 'Replace it with the real text.');
  add('major', 'Template code shown as text', dom.texts.filter((t) => TEMPLATE.test(t)), 'The template was not filled in. Check the variable name.');
  add('major', 'Broken characters', dom.texts.filter((t) => BROKEN_CHARS.test(t)), 'Save and send the text as UTF-8.');
  if (dom.lostAnchors.length) out.push(issue('content', 'minor', 'Link jumps to a part of the page that does not exist', some(uniq(dom.lostAnchors).map((a) => '#' + a)), 'Give the target the same id as the link.'));
  if (dom.badContacts.length) out.push(issue('content', 'minor', 'Email or phone link is not valid', some(uniq(dom.badContacts)), 'Use mailto:name@example.com or tel:+15551234567.'));
  if (dom.media.some((m) => m.loud)) out.push(issue('content', 'minor', 'Video or sound is set to start by itself with sound', some(dom.media.filter((m) => m.loud).map((m) => m.name)), 'Most browsers block this. Add "muted", or let the visitor start it.'));
  if (!dom.doctype) out.push(issue('content', 'minor', 'Page has no doctype, or a very old one', 'Browsers then use the layout rules of the 1990s', 'Make <!DOCTYPE html> the first line of the page.'));
  if (dom.charset !== 'UTF-8') out.push(issue('content', 'minor', 'Page is not sent as UTF-8', `Browsers read it as ${dom.charset}`, 'Save the page as UTF-8 and add <meta charset="utf-8">. Otherwise letters and signs of other languages can break.'));
  const years = dom.texts.filter((t) => /©|copyright/i.test(t)).flatMap((t) => t.match(/\b20\d\d\b/g) || []).map(Number);
  if (years.length && Math.max(...years) < new Date().getFullYear() - 1) out.push(issue('content', 'info', 'Copyright year is old', String(Math.max(...years)), 'Update the year, or leave it out.'));
  return out;
}

/** Questions that appear before the visitor has done anything. Trackers and cookies are checked once for the whole site. */
const questions = (dom) => (dom.asked.length ? [issue('privacy', 'minor', 'Page asks for a permission as soon as it opens', `It wants: ${dom.asked.join(', ')}`, 'Ask only after the visitor pressed a button that needs it. Most people refuse a sudden question, and the browser then does not ask again.')] : []);

/** Core Web Vitals and loading times. Limits are Google's: https://web.dev/articles/vitals */
function speedTimings(m) {
  const out = [];
  const grade = (value, good, poor, title, detail, fix) => { if (value > good) out.push({ ...issue('speed', value > poor ? 'major' : 'minor', title, detail, fix), timing: true }); };
  grade(m.lcp, 2500, 4000, 'Main content appears late (LCP)', `${m.lcp} ms. Good is up to 2500 ms`, 'Load the largest image or text first, and shorten the server response.');
  grade(m.cls, 0.1, 0.25, 'Page jumps while loading (CLS)', `${m.cls.toFixed(2)}. Good is up to 0.10`, 'Reserve space for images, ads and late content with width and height.');
  grade(m.tbt, 200, 600, 'Page is frozen while loading (TBT)', `${m.tbt} ms. Good is up to 200 ms`, 'Split long scripts and load what is not needed at first later.');
  grade(m.ttfb, 800, 1800, 'Slow server response (TTFB)', `${m.ttfb} ms. Good is up to 800 ms`, 'Cache the page or speed up the work done on the server.');
  grade(m.load, 5000, 10000, 'Page takes long to finish loading', `${m.load} ms`, 'Load fewer and smaller files.');
  return out;
}
const readTimings = (page) => page.evaluate(async () => {
  await new Promise((r) => setTimeout(r, 60)); // the browser counts a freeze only a moment after it has ended
  const n = performance.getEntriesByType('navigation')[0] || {}, q = window.__qa || {}, fcp = performance.getEntriesByName('first-contentful-paint')[0];
  return { ttfb: Math.round(n.responseStart - n.requestStart) || 0, fcp: Math.round(fcp?.startTime || 0), lcp: q.lcp || 0, cls: q.cls || 0, tbt: q.tbt || 0, load: Math.round(n.loadEventEnd) || 0 };
});

function speedWeight(raw, dom) {
  const out = [];
  if (raw.bytes > 3e6) out.push(issue('speed', 'major', 'Heavy page', `${kb(raw.bytes)} downloaded. Aim for less than 3 MB`, 'Compress images and remove unused scripts.'));
  if (raw.requests > 100) out.push(issue('speed', 'minor', 'Many network requests', `${raw.requests} files`, 'Combine files and load images only when they scroll into view.'));
  const plain = raw.files.filter((f) => f.size > 10000 && !f.encoding && /text\/|javascript|json|svg|xml/.test(f.type));
  if (plain.length) out.push(issue('speed', 'minor', 'Text files are sent uncompressed', some(plain.sort((a, b) => b.size - a.size).map((f) => `${f.url} (${kb(f.size)})`)), 'Turn on Brotli or gzip compression on the server.'));
  const fresh = raw.files.filter((f) => f.own && /script|stylesheet|image|font/.test(f.kind) && !f.cached);
  if (fresh.length) out.push(issue('speed', 'info', 'Files are downloaded again on every visit', some(fresh.map((f) => f.url)), 'Send a Cache-Control header for scripts, styles, images and fonts.'));
  const large = dom.bigImages.filter((i) => (raw.files.find((f) => f.url === i.src)?.size || 0) > 100000);
  if (large.length) out.push(issue('speed', 'minor', 'Images are much larger than shown', some(large.map((i) => `${i.src} is ${i.has}, shown as ${i.needs}`), 2), 'Save images at the size they are shown, or offer several sizes with srcset.'));
  return out;
}

/** WCAG 2.2 A and AA rules, plus best practice. Tap targets are checked on the phone screen, the main heading under SEO. */
async function accessibility(page) {
  await page.evaluate(axeSource); // not a <script> tag: a strict security policy would block that
  const res = await page.evaluate(() => window.axe.run(document, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] }, rules: { 'target-size': { enabled: false }, 'page-has-heading-one': { enabled: false } }, resultTypes: ['violations', 'incomplete'],
  }));
  const out = res.violations.map((v) => {
    const best = v.tags.includes('best-practice'), severity = best ? (/region|landmark/.test(v.id) ? 'info' : 'minor') : /critical|serious/.test(v.impact) ? 'major' : 'minor';
    return issue('accessibility', severity, plain.title(v), `${v.nodes.length} place${v.nodes.length > 1 ? 's' : ''}: ${some(v.nodes.map((n) => n.target.join(' ')), 2)}`, plain.advice(v));
  });
  if (res.incomplete.length) out.push(issue('accessibility', 'info', 'Some accessibility points need a human look', `Possibly: ${some(res.incomplete.map(plain.title))}`));
  return out;
}
const tapTargets = async (page) => {
  await page.evaluate(axeSource);
  return page.evaluate(() => window.axe.run(document, { runOnly: { type: 'rule', values: ['target-size'] } }).then((r) => r.violations.flatMap((v) => v.nodes.map((n) => n.target.join(' ')))));
};

/** `covered`: accessibility also runs and already reports title, language and image text. */
function seo(dom, raw, covered) {
  const out = [];
  const add = (sev, title, detail, fix) => out.push(issue('seo', sev, title, detail, fix));
  if (!covered) {
    if (!dom.title) add('major', 'Page has no title', '', 'Add a <title> that says what the page is about.');
    if (!dom.lang) add('minor', 'Page language is not set', '', 'Add lang="en" (or your language) to the <html> tag.');
    if (dom.noAlt) add('minor', 'Images without a description', `${dom.noAlt} image(s)`, 'Add an alt text to each image.');
  }
  if (dom.title.length > 60) add('info', 'Title may be cut off in search results', `${dom.title.length} characters: ${dom.title}`, 'Keep the important words in the first 60 characters.');
  if (!dom.description) add('minor', 'Page has no description', '', 'Add a meta description of one or two sentences.');
  if (dom.h1 === 0) add('minor', 'Page has no main heading', '', 'Add one <h1> heading.');
  if (dom.h1 > 1) add('info', 'Page has several main headings', `${dom.h1} <h1> headings`, 'Keep one <h1> and use <h2> for the rest.');
  if (!dom.canonical) add('info', 'Main address of the page is not named', 'No <link rel="canonical">', 'Add it, so that search engines do not list copies of the page separately.');
  if (/noindex/i.test(dom.robots + (raw.headers['x-robots-tag'] || ''))) add(raw.start ? 'major' : 'info', raw.start ? 'Start page is hidden from search engines' : 'Page is hidden from search engines', 'noindex is set', 'Remove noindex if people should find this page.');
  if (dom.structured.length) add('minor', 'Extra data for search engines cannot be read', dom.structured[0], 'Fix the JSON in the application/ld+json block.');
  if (!dom.openGraph) add('info', 'No preview for shared links', '', 'Add og:title, og:description and og:image.');
  return out;
}

const PERSONAL = /e-?mail|phone|mobile|address|birth|passport|iban|card/i;
function forms(dom) {
  const out = [];
  const add = (sev, title, detail, fix) => out.push(issue('forms', sev, title, detail, fix));
  for (const f of dom.forms) {
    const name = f.label ? `"${f.label}"` : f.action;
    const typed = f.fields.filter((x) => /^(text|email|password|tel|url|number|date|textarea)$/.test(x.type));
    // Other forms are really tried out, see tryForms in interact.js.
    if (f.method === 'get' && !f.search && typed.length && f.acceptsEmpty && typed.every((x) => !x.value)) add('minor', 'Form can be sent empty', `Form ${name}`, 'Mark the fields that are needed as required.');
    for (const x of f.fields.filter((y) => y.type === 'text' && /e-?mail/i.test(y.hint))) add('minor', 'Email field accepts any text', `Field "${x.name || x.hint}" in form ${name}`, 'Use <input type="email">. Phones then also show the right keyboard.');
    if (f.fields.some((x) => x.type === 'password' && x.blocksPaste)) add('minor', 'Password field blocks pasting', `Form ${name}`, 'Allow pasting, so password managers work (WCAG 3.3.8).');
    if (typed.length && !f.hasSubmit) add('info', 'Form has no send button', `Form ${name}`, 'Add a submit button, so the form also works with the keyboard.');
  }
  return out;
}

const isLocal = (host) => /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\])|\.(local|test|internal|localhost)$/.test(host);
/** Without a dom it is the answer of an API. Then the rules for web pages do not count. */
function security(raw, dom, url, sameSite) {
  const out = [];
  const add = (sev, title, detail, fix) => out.push(issue('security', sev, title, detail, fix));
  const h = raw.headers, csp = h['content-security-policy'] || '', u = new URL(url), https = u.protocol === 'https:';
  if (!https && !isLocal(u.hostname)) add('critical', 'Page is not encrypted (HTTP)', url, 'Serve the whole site over HTTPS.');
  if (!dom) { /* scripts and frames only exist on web pages */ }
  else if (!csp) add('minor', 'No protection against foreign scripts', 'No Content-Security-Policy header', 'Send this header with a list of the places scripts may come from. It limits the damage of injected code.');
  else if (/unsafe-inline/.test((csp.match(/script-src[^;]*/) || csp.match(/default-src[^;]*/) || [''])[0]) && !/nonce-|sha\d{3}-|strict-dynamic/.test(csp)) add('info', 'Security policy still allows inline scripts', "'unsafe-inline'", 'Use nonces or hashes instead.');
  if (dom && !h['x-frame-options'] && !/frame-ancestors/.test(csp)) add('minor', 'Page can be placed inside another site', 'No frame-ancestors or X-Frame-Options', "Add frame-ancestors 'self' to the Content-Security-Policy. It prevents clickjacking.");
  if (!/nosniff/i.test(h['x-content-type-options'] || '')) add('minor', 'Browsers may guess the type of a file', 'No X-Content-Type-Options header', 'Send X-Content-Type-Options: nosniff. A harmless file can be run as a script otherwise.');
  if (https && !h['strict-transport-security']) add('minor', 'Browsers are not told to always use HTTPS', 'No Strict-Transport-Security header', 'Send Strict-Transport-Security: max-age=31536000.');
  if (dom && !h['referrer-policy']) add('info', 'Other sites may see where a visitor came from', 'No Referrer-Policy header. Browsers use a safe default', 'Set it if your addresses contain private data.');
  if (h['x-powered-by'] || /\d/.test(h.server || '')) add('info', 'Server reveals its software', [h['x-powered-by'], h.server].filter(Boolean).join(', '), 'Remove the version from these headers.');
  if (!dom) return [...out, ...findSecrets('security', raw.html, 'the answer of the API')];
  if (https) for (const x of uniq([...dom.insecure, ...raw.mixed])) add('major', 'Insecure content on a secure page', x, 'Load it over https.');
  for (const f of dom.forms.filter((x) => x.fields.some((y) => y.type === 'password'))) {
    const target = new URL(f.action || url);
    if (target.protocol === 'http:' && !isLocal(target.hostname)) add('critical', 'Password is sent unencrypted', f.action, 'Send the form to an https address.');
    if (f.method === 'get' && !f.scripted) add('major', 'Password ends up in the page address', `Form to ${f.action} uses GET`, 'Use method="post".');
  }
  if (dom.forms.some((f) => f.method === 'get' && !f.scripted && !f.search && f.fields.some((x) => x.type !== 'password' && PERSONAL.test(x.hint)))) add('minor', 'Personal data ends up in the page address', 'A form with personal fields uses GET', 'Use method="post".');
  if (dom.tokens.length) add('minor', 'Login token is kept where any script can read it', `Browser storage: ${some(dom.tokens)}`, 'Keep login tokens in HttpOnly cookies.');
  const outside = dom.outsideScripts.filter((s) => !sameSite(s));
  if (outside.length) add('info', 'Scripts from other sites run without a check', some(outside), 'Add an integrity attribute where the file does not change.');
  out.push(...findSecrets('security', raw.html, 'the page'));
  return out;
}

module.exports = { readPage, functional, content, questions, speedTimings, readTimings, speedWeight, accessibility, tapTargets, seo, forms, security, isLocal };
