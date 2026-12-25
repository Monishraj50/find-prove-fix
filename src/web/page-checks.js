// Checks made on a page while it is open for the first time. Each returns a list of findings.
const vm = require('vm');
const path = require('path');
const axeSource = require('fs').readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const { issue, some, kb } = require('../util');
const { findSecrets } = require('../secrets');
const { excerpt, lineWith, answer, command, placeIn } = require('../proof');
const { NETWORK } = require('../steps');
const plain = require('./plain-words');

const uniq = (list) => [...new Set(list)];
const HTML = 'HTML of the page';
const nameOf = (url) => url.replace(/^https?:\/\/[^/]+/, '').split('?')[0] || url;
/** Where a file is named in the code of the page. */
const mention = (html, url) => lineWith(HTML, html, [url, nameOf(url), nameOf(url).split('/').at(-1)].filter((w) => w && w !== '/'));
/** The files of a page in which an error can happen: its own HTML and its scripts (address -> text). */
function filesOf(url, html, scripts = new Map(), own = [...scripts.keys()]) {
  const same = (u) => u.split('#')[0] === url.split('#')[0];
  return {
    name: (u) => (same(u) ? HTML : nameOf(u)),
    get: async (u) => (same(u) ? html : (await scripts.get(u)) || ''),
    /** Where a script is written wrongly. The browser does not say it, so every script is read again, but not run. */
    async wrong(text) {
      const inline = [...html.matchAll(/<script(?![^>]*\bsrc\s*=)(?![^>]*\btype\s*=\s*["']?(?:module|application|text\/(?!javascript)))[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => [url, m[1], html.slice(0, m.index + m[0].indexOf('>') + 1).split('\n').length - 1]);
      for (const [file, code, lineOffset] of [...inline, ...(await Promise.all(own.map(async (u) => [u, await scripts.get(u), 0])))]) {
        try { new vm.Script(code || '', { filename: 'script', lineOffset }); } catch (e) { const line = +(String(e.stack).match(/^script:(\d+)/) || [])[1]; if (line && e.message === text) return { url: file, line, column: 0 }; }
      }
      return null;
    },
  };
}
/** An error with its way through the files, and the line of code in which it happened. */
async function errorProof(text, stack = '', files) {
  const at = placeIn(stack) || (!stack && (await files?.wrong(text).catch(() => null))), source = at && files ? await files.get(at.url).catch(() => '') : '';
  // For onclick="…" the browser names the end of the tag, so the attribute is looked for in front of it.
  const [, handler] = String(stack).match(/^\s*at \w+\.(on\w+) \(/m) || [], start = handler ? (source.split(/\r?\n/)[at.line - 1] || '').lastIndexOf(`${handler}=`, at.column) : -1;
  const code = source ? excerpt(files.name(at.url), source, at.line, { column: start >= 0 ? start + 20 : at.column }) : undefined;
  return { ...(code && { code }), log: [['Console', stack.includes(text) ? stack : [text, stack && `at ${stack.trim()}`, !stack && at && `at ${at.url}:${at.line}`].filter(Boolean).join('\n')]] };
}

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
    const images = [...document.images], place = (e) => window.__place?.(e);
    const texts = [];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const n = walk.currentNode, text = n.data.trim();
      if (text && !n.parentElement.closest('code,pre,kbd,samp,var,script,style,noscript,textarea,template,[contenteditable]') && visible(n.parentElement)) texts.push(text);
    }
    const ids = new Set([...document.querySelectorAll('[id],a[name]')].flatMap((e) => [e.id, e.getAttribute('name')]));
    return {
      title: document.title.trim(), description: meta('description'), canonical: document.querySelector('link[rel="canonical" i]')?.href || '',
      mirrored: getComputedStyle(document.body || document.documentElement).direction === 'rtl', robots: meta('robots'), viewport: meta('viewport'), openGraph: !!meta('og:title'), icon: !!document.querySelector('link[rel~="icon" i]'),
      manifest: document.querySelector('link[rel="manifest" i]')?.href || '', lang: document.documentElement.lang, charset: document.characterSet, doctype: document.compatMode === 'CSS1Compat', asked: window.__qa?.asked || [],
      h1: document.querySelectorAll('h1').length, noAlt: images.filter((i) => !i.hasAttribute('alt')).length, noAltAt: images.filter((i) => !i.hasAttribute('alt')).slice(0, 8).map(place),
      structured: [...document.querySelectorAll('script[type="application/ld+json" i]')].map((s) => { try { JSON.parse(s.textContent); return ''; } catch (e) { return e.message; } }).filter(Boolean),
      hreflang: [...document.querySelectorAll('link[rel="alternate" i][hreflang]')].map((l) => ({ lang: l.hreflang, href: l.href })),
      brokenImages: images.filter((i) => i.complete && i.naturalWidth === 0 && i.currentSrc).map((i) => i.currentSrc),
      bigImages: images.filter((i) => i.naturalWidth && i.clientWidth && i.naturalWidth * i.naturalHeight > 4 * i.clientWidth * i.clientHeight * Math.max(1, devicePixelRatio) ** 2).map((i) => ({ src: i.currentSrc, has: `${i.naturalWidth}×${i.naturalHeight}`, needs: `${i.clientWidth}×${i.clientHeight}` })),
      texts, print: [document.title, document.links.length, document.getElementsByTagName('*').length, ...images.map((i) => i.src), ...texts].join('|'), empty: !document.body.innerText.trim() && !document.querySelector('img,canvas,svg,video,iframe,object,embed'),
      media: [...document.querySelectorAll('video,audio')].map((m) => ({ loud: m.autoplay && !m.muted && !m.defaultMuted, at: place(m), name: m.currentSrc || m.src || m.querySelector('source')?.src || m.tagName.toLowerCase(), files: [m, ...m.querySelectorAll('source,track')].map((e) => e.src).filter((s) => /^https?:/i.test(s)) })),
      lostAnchors: [...document.querySelectorAll('a[href^="#"]')].map((a) => a.getAttribute('href').slice(1)).filter((h) => h && h !== 'top' && !/^!?\//.test(h) && !ids.has(h) && !ids.has(decodeURIComponent(h.replace(/%(?![0-9a-f]{2})/gi, '%25')))),
      badContacts: [...document.querySelectorAll('a[href^="mailto:" i],a[href^="tel:" i]')].map((a) => a.getAttribute('href')).filter((h) => (/^mailto:/i.test(h) ? !/^mailto:([^@\s?]+@[^@\s?]+\.[^@\s?]+)?(\?|$)/i.test(decodeURIComponent(h)) : !/^tel:[+\d][\d\s().;=a-z-]*$/i.test(decodeURIComponent(h)))),
      links: [...document.querySelectorAll('a[href]')].map((a) => ({ href: a.href, text: (a.innerText || a.getAttribute('aria-label') || '').trim().slice(0, 60) })),
      insecure: [...document.querySelectorAll('[src^="http:" i],link[rel~="stylesheet" i][href^="http:" i],form[action^="http:" i]')].map((e) => e.getAttribute('src') || e.getAttribute('href') || e.getAttribute('action')),
      outsideScripts: [...document.querySelectorAll('script[src]:not([integrity])')].map((s) => s.src).filter((s) => { try { return new URL(s).host !== location.host; } catch { return false; } }),
      tokens: (() => { try { return Object.entries({ ...localStorage, ...sessionStorage }).filter(([, v]) => /eyJ[\w-]{8,}\.eyJ[\w-]{8,}\.[\w-]+/.test(v)).map(([k]) => k); } catch { return []; } })(),
      banner: !!document.querySelector('[id*="onetrust" i],[id*="cookiebot" i],[id*="didomi" i],[id*="usercentrics" i],[class*="cookie-consent" i],[id*="cookie" i],[class*="cookie-banner" i],[aria-label*="cookie" i]'),
      policyLink: [...document.links].some((a) => /privacy|datenschutz|confidentialit|privacidad|privacidade|riservatezza|gizlilik|プライバシー|隐私|隱私|개인정보/i.test(a.innerText + a.href)),
      forms: [...document.forms].map((f) => ({
        at: place(f), action: address(f.getAttribute('action') || location.href), method: (f.getAttribute('method') || 'get').toLowerCase(), bare: !f.hasAttribute('method') && !f.getAttribute('action'), encoding: f.enctype,
        label: ([...f.elements].find((e) => e.type === 'submit' || (e.tagName === 'BUTTON' && e.type !== 'button'))?.innerText || '').trim(),
        hasSubmit: [...f.elements].some((e) => /^(submit|image)$/.test(e.type)), search: f.getAttribute('role') === 'search' || !!f.querySelector('[type=search]'), acceptsEmpty: f.noValidate || f.checkValidity(),
        fields: [...f.elements].filter((e) => /^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName) && !/^(submit|button|image|reset)$/.test(e.type)).map((e) => ({
          at: place(e), name: e.name, type: e.type, value: e.value, required: e.required, hint: [e.name, e.id, e.placeholder, e.getAttribute('aria-label'), e.labels?.[0]?.innerText].filter(Boolean).join(' ').slice(0, 120),
          blocksPaste: /return\s+false|preventDefault/.test(e.getAttribute('onpaste') || ''),
        })),
      })),
    };
  });
}

/** Errors, broken images and missing files. */
async function functional(raw, dom, sameSite) {
  const out = [], why = (url) => raw.failed.find((f) => f.url === url)?.reason;
  for (const e of uniq(raw.scriptErrors)) out.push(issue('functional', 'major', 'Script error on the page', e, 'Open the browser console on this page and fix the script named here.', await errorProof(e, raw.stacks?.get(e), raw.code)));
  for (const e of uniq(raw.consoleErrors)) out.push(issue('functional', 'minor', 'Error in the browser console', e, 'Check what the message refers to. It often points to a feature that does not work.', await errorProof(e, raw.stacks?.get(e), raw.code)));
  for (const src of uniq(dom.brokenImages)) out.push(issue('functional', 'major', 'Broken image', src, 'Upload the image or correct its address.', { at: [{ file: src }], code: mention(raw.html, src), log: [['Request', `GET ${src}\n${why(src) || 'The answer is not a picture'}`]] }));
  for (const f of raw.failed.filter((x) => !dom.brokenImages.includes(x.url))) {
    const own = sameSite(f.url), vital = /script|stylesheet/.test(f.type), media = f.type === 'media';
    out.push(issue('functional', own && (vital || media) ? 'major' : 'minor', media ? 'Video or sound does not load' : !own ? 'File from another site does not load' : vital ? 'Script or style file does not load' : 'File does not load', `${f.url} (${f.reason})`, 'Correct the address, or remove the reference if the file is no longer used.', { ...(media && { at: [{ file: f.url }] }), code: mention(raw.html, f.url), log: [['Request', `GET ${f.url}\n${f.reason}`], ['Kind of file', f.type]] }));
  }
  return out;
}

const PROGRAM_VALUE = /^(undefined|null|NaN|\[object Object\])$|\[object Object\]|\bInvalid Date\b|[$€£₹¥]\s?(NaN|undefined|null)\b|\bNaN\s?%/;
const TEMPLATE = /\{\{\s*[\w.$|()' -]+\s*\}\}|\$\{[\w.]+\}|<%=/;
const BROKEN_CHARS = /Ã[\u0080-\u00bf]|â€[™œ\u009d“”¢˜]|Â[ £©®°»]|\ufffd/;

function content(dom, raw = {}) {
  const out = [], first = (list) => uniq(list).slice(0, 8);
  const add = (sev, title, re, fix) => { const hits = uniq(dom.texts.filter((t) => re.test(t))); if (hits.length) out.push(issue('content', sev, title, some(hits.map((t) => `"${t.slice(0, 60)}"`)), fix, { at: first(hits).map((t) => ({ text: t, words: t.match(re)[0] })) })); };
  if (dom.empty) out.push(issue('content', 'major', 'Page looks empty', 'No text, image or other content is visible', 'Check that the page finishes loading its content.', { at: ['body'], code: lineWith(HTML, raw.html, ['<body']) }));
  add('major', 'Program value shown as text', PROGRAM_VALUE, 'A value is missing or not formatted. Show a proper default instead.');
  add('major', 'Placeholder text left on the page', /lorem ipsum|\b(TODO|FIXME):/i, 'Replace it with the real text.');
  add('major', 'Template code shown as text', TEMPLATE, 'The template was not filled in. Check the variable name.');
  add('major', 'Broken characters', BROKEN_CHARS, 'Save and send the text as UTF-8.');
  if (dom.lostAnchors.length) out.push(issue('content', 'minor', 'Link jumps to a part of the page that does not exist', some(uniq(dom.lostAnchors).map((a) => '#' + a)), 'Give the target the same id as the link.', { at: first(dom.lostAnchors).map((a) => ({ link: '#' + a })), log: [['Missing on the page', first(dom.lostAnchors).map((a) => `id="${a}"`).join('\n')]] }));
  if (dom.badContacts.length) out.push(issue('content', 'minor', 'Email or phone link is not valid', some(uniq(dom.badContacts)), 'Use mailto:name@example.com or tel:+15551234567.', { at: first(dom.badContacts).map((link) => ({ link })) }));
  if (dom.media.some((m) => m.loud)) out.push(issue('content', 'minor', 'Video or sound is set to start by itself with sound', some(dom.media.filter((m) => m.loud).map((m) => m.name)), 'Most browsers block this. Add "muted", or let the visitor start it.', { at: dom.media.filter((m) => m.loud && m.at).map((m) => m.at) }));
  if (!dom.doctype) out.push(issue('content', 'minor', 'Page has no doctype, or a very old one', 'Browsers then use the layout rules of the 1990s', 'Make <!DOCTYPE html> the first line of the page.', { code: excerpt(HTML, raw.html, 1) }));
  if (dom.charset !== 'UTF-8') out.push(issue('content', 'minor', 'Page is not sent as UTF-8', `Browsers read it as ${dom.charset}`, 'Save the page as UTF-8 and add <meta charset="utf-8">. Otherwise letters and signs of other languages can break.', raw.headers && { code: answer(raw.url || 'the server', raw.status || 200, raw.headers, { wrong: ['content-type'] }) }));
  const years = dom.texts.filter((t) => /©|copyright/i.test(t)).flatMap((t) => t.match(/\b20\d\d\b/g) || []).map(Number);
  if (years.length && Math.max(...years) < new Date().getFullYear() - 1) out.push(issue('content', 'info', 'Copyright year is old', String(Math.max(...years)), 'Update the year, or leave it out.', { at: first(dom.texts.filter((t) => /©|copyright/i.test(t))).map((text) => ({ text })) }));
  return out;
}

/** Questions that appear before the visitor has done anything. Trackers and cookies are checked once for the whole site. */
const questions = (dom) => (dom.asked.length ? [issue('privacy', 'minor', 'Page asks for a permission as soon as it opens', `It wants: ${dom.asked.join(', ')}`, 'Ask only after the visitor pressed a button that needs it. Most people refuse a sudden question, and the browser then does not ask again.', { log: [['Asked while loading', dom.asked.join('\n')]] })] : []);

/** Core Web Vitals and loading times. Limits are Google's: https://web.dev/articles/vitals */
function speedTimings(m, why = {}) {
  const out = [], all = ['Measured', `Answer of the server ${m.ttfb} ms\nFirst text or picture ${m.fcp} ms\nMain content ${m.lcp} ms\nEverything loaded ${m.load} ms\nFrozen for ${m.tbt} ms\nJumps ${m.cls.toFixed(2)}`], files = ['Slowest files', (why.files || []).join('\n')];
  const grade = (value, good, poor, title, detail, fix, proof) => { if (value > good) out.push({ ...issue('speed', value > poor ? 'major' : 'minor', title, detail, fix, proof), timing: true }); };
  grade(m.lcp, 2500, 4000, 'Main content appears late (LCP)', `${m.lcp} ms. Good is up to 2500 ms`, 'Load the largest image or text first, and shorten the server response.', { at: [why.main].filter(Boolean), log: [all, files] });
  grade(m.cls, 0.1, 0.25, 'Page jumps while loading (CLS)', `${m.cls.toFixed(2)}. Good is up to 0.10`, 'Reserve space for images, ads and late content with width and height.', { at: (why.jumps || []).map((j) => j.at), log: [['What jumps', (why.jumps || []).map((j) => `${j.at}: from ${j.from} to ${j.to} pixels from the top`).join('\n')], all] });
  grade(m.tbt, 200, 600, 'Page is frozen while loading (TBT)', `${m.tbt} ms. Good is up to 200 ms`, 'Split long scripts and load what is not needed at first later.', { log: [['Long tasks', (why.busy || []).join('\n')], all] });
  grade(m.ttfb, 800, 1800, 'Slow server response (TTFB)', `${m.ttfb} ms. Good is up to 800 ms`, 'Cache the page or speed up the work done on the server.', { log: [all] });
  grade(m.load, 5000, 10000, 'Page takes long to finish loading', `${m.load} ms`, 'Load fewer and smaller files.', { log: [files, all] });
  return out;
}
/** What is behind the times: the main content, what jumps, the scripts that block the page and the slowest files. Recorded by recordMetrics in browser.js. */
const readCauses = (page) => page.evaluate(() => {
  const q = window.__qa || {}, short = (u) => u.replace(location.origin, '').slice(0, 120), at = (n) => (n?.isConnected ? window.__place(n) : '');
  return {
    main: at(q.main), jumps: (q.jumps || []).map(([n, from, to]) => ({ at: at(n), from: Math.round(from), to: Math.round(to) })).filter((j) => j.at), busy: (q.busy || []).sort((a, b) => b[0] - a[0]).slice(0, 5).map(([ms, who]) => `${ms} ms: ${short(who)}`),
    files: performance.getEntriesByType('resource').sort((a, b) => b.duration - a.duration).slice(0, 6).map((f) => `${Math.round(f.duration)} ms: ${short(f.name)}${f.encodedBodySize ? ` (${Math.round(f.encodedBodySize / 1000)} KB)` : ''}`),
  };
}).catch(() => ({}));
const readTimings = (page) => page.evaluate(async () => {
  await new Promise((r) => setTimeout(r, 60)); // the browser counts a freeze only a moment after it has ended
  const n = performance.getEntriesByType('navigation')[0] || {}, q = window.__qa || {}, fcp = performance.getEntriesByName('first-contentful-paint')[0];
  return { ttfb: Math.round(n.responseStart - n.requestStart) || 0, fcp: Math.round(fcp?.startTime || 0), lcp: q.lcp || 0, cls: q.cls || 0, tbt: q.tbt || 0, load: Math.round(n.loadEventEnd) || 0 };
});

function speedWeight(raw, dom) {
  const out = [];
  const list = (files, n = 8) => [...files].sort((a, b) => b.size - a.size).slice(0, n).map((f) => `${kb(f.size)}: ${f.url}`).join('\n'), kinds = Object.entries(raw.files.reduce((c, f) => ({ ...c, [f.kind]: (c[f.kind] || 0) + 1 }), {})).sort((a, b) => b[1] - a[1]);
  const did = [NETWORK];
  if (raw.bytes > 3e6) out.push(issue('speed', 'major', 'Heavy page', `${kb(raw.bytes)} downloaded. Aim for less than 3 MB`, 'Compress images and remove unused scripts.', { did, see: `${kb(raw.bytes)} are downloaded`, log: [['Largest files', list(raw.files)]] }));
  if (raw.requests > 100) out.push(issue('speed', 'minor', 'Many network requests', `${raw.requests} files`, 'Combine files and load images only when they scroll into view.', { did, see: `${raw.requests} files are loaded`, log: [['Files', kinds.map(([k, n]) => `${n} ${k}`).join('\n')]] }));
  const plain = raw.files.filter((f) => f.size > 10000 && !f.encoding && /text\/|javascript|json|svg|xml/.test(f.type));
  if (plain.length) out.push(issue('speed', 'minor', 'Text files are sent uncompressed', some(plain.sort((a, b) => b.size - a.size).map((f) => `${f.url} (${kb(f.size)})`)), 'Turn on Brotli or gzip compression on the server.', { did: [...did, `Click ${path.posix.basename(new URL(plain[0].url).pathname) || plain[0].url}`], see: 'The answer has no line "content-encoding"', log: [['Files without compression', list(plain)], ['Command', `${command(plain[0].url, { only: true })} -H 'Accept-Encoding: br, gzip'`]] }));
  const fresh = raw.files.filter((f) => f.own && /script|stylesheet|image|font/.test(f.kind) && !f.cached);
  if (fresh.length) out.push(issue('speed', 'info', 'Files are downloaded again on every visit', some(fresh.map((f) => f.url)), 'Send a Cache-Control header for scripts, styles, images and fonts.', { did: [...did, 'Load it once more'], see: 'These files come from the server again', log: [['Files', list(fresh)]] }));
  const large = dom.bigImages.filter((i) => (raw.files.find((f) => f.url === i.src)?.size || 0) > 100000);
  if (large.length) out.push(issue('speed', 'minor', 'Images are much larger than shown', some(large.map((i) => `${i.src} is ${i.has}, shown as ${i.needs}`), 2), 'Save images at the size they are shown, or offer several sizes with srcset.', { at: large.slice(0, 8).map((i) => ({ file: i.src })), log: [['Images', large.slice(0, 8).map((i) => `${i.src}\n  saved with ${i.has}, shown with ${i.needs} pixels`).join('\n')]] }));
  return out;
}

/** WCAG 2.2 A and AA rules, plus best practice. Tap targets are checked on the phone screen, the main heading under SEO. */
const HEAD_RULES = { 'document-title': ['<title', '<head', '<html'], 'html-has-lang': ['<html'], 'html-lang-valid': ['<html'], 'html-xml-lang-mismatch': ['<html'], 'meta-viewport': ['viewport'], 'meta-viewport-large': ['viewport'], 'meta-refresh': ['http-equiv'] }; // nothing of these is visible, so the code is shown
const spot = (target) => (target.length === 1 && typeof target[0] === 'string' ? target[0] : target); // axe writes the way through frames as a list
async function accessibility(page, raw = {}) {
  // Not a <script> tag: a strict security policy would block that. Embedded pages of the same site belong to it, others are not in the hands of the visitor's site.
  const own = new URL(page.url()).origin, inside = (f) => { try { return /^about:/.test(f.url()) ? !f.parentFrame() || inside(f.parentFrame()) : new URL(f.url()).origin === own; } catch { return false; } };
  await Promise.all(page.frames().filter(inside).map((f) => f.evaluate(axeSource).catch((e) => { if (f === page.mainFrame()) throw e; })));
  const res = await page.evaluate(() => window.axe.run(document, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] }, rules: { 'target-size': { enabled: false }, 'page-has-heading-one': { enabled: false } }, resultTypes: ['violations', 'incomplete'],
  }));
  const reasons = (nodes) => uniq(nodes.slice(0, 4).map((n) => [...n.any, ...n.all, ...n.none].map((c) => c.message).join('\n'))).join('\n');
  const out = res.violations.map((v) => {
    const best = v.tags.includes('best-practice'), severity = best ? (/region|landmark/.test(v.id) ? 'info' : 'minor') : /critical|serious/.test(v.impact) ? 'major' : 'minor';
    const code = HEAD_RULES[v.id] && lineWith(HTML, raw.html, HEAD_RULES[v.id]);
    return issue('accessibility', severity, plain.title(v), `${v.nodes.length} place${v.nodes.length > 1 ? 's' : ''}: ${some(v.nodes.map((n) => n.target.join(' ')), 2)}`, plain.advice(v), { ...(code ? { code } : HEAD_RULES[v.id] ? {} : { at: v.nodes.slice(0, 8).map((n) => spot(n.target)) }), log: [['Element', uniq(v.nodes.slice(0, 5).map((n) => n.html)).join('\n')], ['Why', reasons(v.nodes)], ['Rule', `${v.id}: ${v.help}\n${v.helpUrl.split('?')[0]}`]] });
  });
  const open = res.incomplete.filter((v) => !HEAD_RULES[v.id]).flatMap((v) => v.nodes.slice(0, 8));
  if (res.incomplete.length) out.push(issue('accessibility', 'info', 'Some accessibility points need a human look', `Possibly: ${some(res.incomplete.map(plain.title))}`, '', { at: open.slice(0, 8).map((n) => spot(n.target)), did: ['Look at these places yourself. A program cannot decide about them'], log: [['Why', reasons(open)]] }));
  return out;
}
async function tapTargets(page) {
  await page.evaluate(axeSource);
  const small = await page.evaluate(() => window.axe.run(document, { runOnly: { type: 'rule', values: ['target-size'] } }).then((r) => r.violations.flatMap((v) => v.nodes.map((n) => ({ at: n.target, why: [...n.any, ...n.all].map((c) => c.message).join(' ') })))));
  return small.length ? [issue('phones', 'minor', 'Buttons or links are hard to tap', `${small.length} smaller than 24 × 24 pixels or too close together: ${small.slice(0, 2).map((s) => s.at.join(' ')).join(', ')}`, 'Make them at least 24 × 24 pixels, better 44 × 44, or add space around them (WCAG 2.5.8).', { at: small.slice(0, 8).map((s) => spot(s.at)), log: [['Why', uniq(small.map((s) => s.why)).slice(0, 4).join('\n')]] })] : [];
}

const url = (raw) => raw.url || 'the server';
/** `covered`: accessibility also runs and already reports title, language and image text. */
function seo(dom, raw, covered) {
  const out = [];
  const add = (sev, title, detail, fix, proof = { code: head }) => out.push(issue('seo', sev, title, detail, fix, proof)), line = (...words) => ({ code: lineWith(HTML, raw.html, words) });
  const head = lineWith(HTML, raw.html, ['<title', '<head', '<html']); // what is missing belongs here
  if (!covered) {
    if (!dom.title) add('major', 'Page has no title', '', 'Add a <title> that says what the page is about.');
    if (!dom.lang) add('minor', 'Page language is not set', '', 'Add lang="en" (or your language) to the <html> tag.', line('<html'));
    if (dom.noAlt) add('minor', 'Images without a description', `${dom.noAlt} image(s)`, 'Add an alt text to each image.', { at: (dom.noAltAt || []).filter(Boolean) });
  }
  if (dom.title.length > 60) add('info', 'Title may be cut off in search results', `${dom.title.length} characters: ${dom.title}`, 'Keep the important words in the first 60 characters.');
  if (!dom.description) add('minor', 'Page has no description', '', 'Add a meta description of one or two sentences.');
  if (dom.h1 === 0) add('minor', 'Page has no main heading', '', 'Add one <h1> heading.', { at: ['body'], code: lineWith(HTML, raw.html, ['<main', '<h2', '<body']) });
  if (dom.h1 > 1) add('info', 'Page has several main headings', `${dom.h1} <h1> headings`, 'Keep one <h1> and use <h2> for the rest.', { at: Array.from({ length: Math.min(dom.h1, 8) }, (_, n) => [`h1 >> nth=${n}`]), ...line('<h1') });
  if (!dom.canonical) add('info', 'Main address of the page is not named', 'No <link rel="canonical">', 'Add it, so that search engines do not list copies of the page separately.');
  if (/noindex/i.test(dom.robots + (raw.headers['x-robots-tag'] || ''))) add(raw.start ? 'major' : 'info', raw.start ? 'Start page is hidden from search engines' : 'Page is hidden from search engines', 'noindex is set', 'Remove noindex if people should find this page.', /noindex/i.test(dom.robots) ? line('noindex') : { code: answer(url(raw), raw.status || 200, raw.headers, { wrong: ['x-robots-tag'] }) });
  if (dom.structured.length) add('minor', 'Extra data for search engines cannot be read', dom.structured[0], 'Fix the JSON in the application/ld+json block.', line('application/ld+json'));
  if (!dom.openGraph) add('info', 'No preview for shared links', '', 'Add og:title, og:description and og:image.');
  return out;
}

const PERSONAL = /e-?mail|phone|mobile|address|birth|passport|iban|card/i;
function forms(dom) {
  const out = [];
  const add = (sev, title, detail, fix, at, more) => out.push(issue('forms', sev, title, detail, fix, { at: [at], ...more }));
  for (const f of dom.forms) {
    const name = f.label ? `"${f.label}"` : f.action;
    const typed = f.fields.filter((x) => /^(text|email|password|tel|url|number|date|textarea)$/.test(x.type));
    // Other forms are really tried out, see tryForms in interact.js.
    if (f.method === 'get' && !f.search && typed.length && f.acceptsEmpty && typed.every((x) => !x.value)) add('minor', 'Form can be sent empty', `Form ${name}`, 'Mark the fields that are needed as required.', f.at);
    for (const x of f.fields.filter((y) => y.type === 'text' && /e-?mail/i.test(y.hint))) add('minor', 'Email field accepts any text', `Field "${x.name || x.hint}" in form ${name}`, 'Use <input type="email">. Phones then also show the right keyboard.', x.at, { did: [`Type a word without @ into "${x.name || x.hint}" and send the form`], see: 'The browser does not complain' });
    if (f.fields.some((x) => x.type === 'password' && x.blocksPaste)) add('minor', 'Password field blocks pasting', `Form ${name}`, 'Allow pasting, so password managers work (WCAG 3.3.8).', f.fields.find((x) => x.type === 'password' && x.blocksPaste).at, { did: ['Copy any text and paste it into the marked field'], see: 'The field stays empty' });
    if (typed.length && !f.hasSubmit) add('info', 'Form has no send button', `Form ${name}`, 'Add a submit button, so the form also works with the keyboard.', f.at);
  }
  return out;
}

const isLocal = (host) => /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\])|\.(local|test|internal|localhost)$/.test(host);
/** Without a dom it is the answer of an API. Then the rules for web pages do not count. */
function security(raw, dom, url, sameSite) {
  const out = [];
  const add = (sev, title, detail, fix, proof) => out.push(issue('security', sev, title, detail, fix, proof));
  /** The answer of the server, with the header marked that is missing or wrong. */
  const sent = (what) => ({ code: answer(url, raw.status || 200, raw.headers, what), log: [['Command', command(url, { only: true })]] }), inForm = (f) => ({ ...(f.at && { at: [f.at] }), code: lineWith(HTML, raw.html, ['type="password"', 'type=password', "type='password'", '<form']) });
  const h = raw.headers, csp = h['content-security-policy'] || '', u = new URL(url), https = u.protocol === 'https:';
  if (!https && !isLocal(u.hostname)) add('critical', 'Page is not encrypted (HTTP)', url, 'Serve the whole site over HTTPS.', sent({}));
  if (!dom) { /* scripts and frames only exist on web pages */ }
  else if (!csp) add('minor', 'No protection against foreign scripts', 'No Content-Security-Policy header', 'Send this header with a list of the places scripts may come from. It limits the damage of injected code.', sent({ missing: ['content-security-policy'] }));
  else if (/unsafe-inline/.test((csp.match(/script-src[^;]*/) || csp.match(/default-src[^;]*/) || [''])[0]) && !/nonce-|sha\d{3}-|strict-dynamic/.test(csp)) add('info', 'Security policy still allows inline scripts', "'unsafe-inline'", 'Use nonces or hashes instead.', sent({ wrong: ['content-security-policy'] }));
  if (dom && !h['x-frame-options'] && !/frame-ancestors/.test(csp)) add('minor', 'Page can be placed inside another site', 'No frame-ancestors or X-Frame-Options', "Add frame-ancestors 'self' to the Content-Security-Policy. It prevents clickjacking.", sent({ missing: ['x-frame-options'] }));
  if (!/nosniff/i.test(h['x-content-type-options'] || '')) add('minor', 'Browsers may guess the type of a file', 'No X-Content-Type-Options header', 'Send X-Content-Type-Options: nosniff. A harmless file can be run as a script otherwise.', sent({ missing: ['x-content-type-options'] }));
  if (https && !h['strict-transport-security']) add('minor', 'Browsers are not told to always use HTTPS', 'No Strict-Transport-Security header', 'Send Strict-Transport-Security: max-age=31536000.', sent({ missing: ['strict-transport-security'] }));
  if (dom && !h['referrer-policy']) add('info', 'Other sites may see where a visitor came from', 'No Referrer-Policy header. Browsers use a safe default', 'Set it if your addresses contain private data.', sent({ missing: ['referrer-policy'] }));
  if (h['x-powered-by'] || /\d/.test(h.server || '')) add('info', 'Server reveals its software', [h['x-powered-by'], h.server].filter(Boolean).join(', '), 'Remove the version from these headers.', sent({ wrong: ['x-powered-by', 'server'].filter((n) => h[n]) }));
  if (!dom) return [...out, ...findSecrets('security', raw.html, 'the answer of the API')];
  if (https) for (const x of uniq([...dom.insecure, ...raw.mixed])) add('major', 'Insecure content on a secure page', x, 'Load it over https.', { code: mention(raw.html, x), log: [['Request', `GET ${x}`]] });
  for (const f of dom.forms.filter((x) => x.fields.some((y) => y.type === 'password'))) {
    const target = new URL(f.action || url);
    if (target.protocol === 'http:' && !isLocal(target.hostname)) add('critical', 'Password is sent unencrypted', f.action, 'Send the form to an https address.', inForm(f));
    if (f.method === 'get' && !f.scripted) add('major', 'Password ends up in the page address', `Form to ${f.action} uses GET`, 'Use method="post".', inForm(f));
  }
  const open = dom.forms.find((f) => f.method === 'get' && !f.scripted && !f.search && f.fields.some((x) => x.type !== 'password' && PERSONAL.test(x.hint)));
  if (open) add('minor', 'Personal data ends up in the page address', 'A form with personal fields uses GET', 'Use method="post".', { ...(open.at && { at: [open.at] }), code: lineWith(HTML, raw.html, ['<form']) });
  if (dom.tokens.length) add('minor', 'Login token is kept where any script can read it', `Browser storage: ${some(dom.tokens)}`, 'Keep login tokens in HttpOnly cookies.', { log: [['Browser storage', dom.tokens.map((t) => `${t}: eyJ••••`).join('\n')]] });
  const outside = dom.outsideScripts.filter((s) => !sameSite(s));
  if (outside.length) add('info', 'Scripts from other sites run without a check', some(outside), 'Add an integrity attribute where the file does not change.', { code: mention(raw.html, outside[0]) });
  out.push(...findSecrets('security', raw.html, 'the page'));
  return out;
}

module.exports = { errorProof, filesOf, mention, readPage, functional, content, questions, speedTimings, readTimings, readCauses, speedWeight, accessibility, tapTargets, seo, forms, security, isLocal };
