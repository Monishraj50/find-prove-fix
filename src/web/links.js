// Checks every link found on the pages, without following the ones that could change something.
const { NEEDS_ACCESS } = require('./crawl');
const { isRiskyAddress } = require('./safety');
const { mention } = require('./page-checks');
const { command } = require('../proof');
const { issue, pool } = require('../util');
const LIMIT = 1000;

async function statusOf(ctx, url) {
  const ask = async (method, headers) => { try { return (await ctx.request.fetch(url, { method, headers, timeout: 15000, maxRedirects: 10 })).status(); } catch { return null; } };
  const head = await ask('HEAD');
  // Many servers answer HEAD wrongly. The second request asks for one byte only, in case it is a large file.
  return head !== null && (head < 400 || NEEDS_ACCESS.has(head)) ? head : ask('GET', { range: 'bytes=0-0' });
}

/** Returns { checked, bad: Set of addresses, issues: Map(page address -> issues) }. */
async function checkLinks(ctx, { links, status, site, pages = [] }, log) {
  const sources = new Map(pages.map((p) => [p.url, p.source || '']));
  const all = [...links.keys()].filter((u) => !isRiskyAddress(u)).slice(0, LIMIT), out = new Map(), broken = new Set();
  let done = 0;
  await pool(all, 8, async (url) => {
    let s = status.get(url), bad = '';
    if (s === undefined) try { new URL(url); s = await statusOf(ctx, url.split('#')[0]); } catch { bad = 'The address is written incorrectly'; }
    if (++done % 10 === 0) log(`Checking links`, done, all.length);
    if (!bad && s !== null && (s < 400 || s === 416 || NEEDS_ACCESS.has(s))) return;
    if (s >= 500 && status.has(url)) return; // the page itself is already reported
    broken.add(url);
    const own = site.has(url), { text, from, media } = links.get(url);
    const title = media ? 'Video or sound does not load' : bad ? 'Link address is not valid' : s === null ? 'Link does not answer' : s === 404 || s === 410 ? 'Broken link' : 'Link leads to an error';
    for (const page of from) {
      if (!out.has(page)) out.set(page, []);
      out.get(page).push({ what: url, ...issue('links', own || bad ? 'major' : 'minor', title, `${text ? `"${text}" → ` : ''}${url} (${bad || (s === null ? 'no answer' : `HTTP ${s}`)})`, 'Correct the address or remove the link.', {
        at: [media ? { file: url } : { link: url }], code: mention(sources.get(page) || '', url), ...(!media && { did: [text ? `Click "${text}"` : `Click the link to ${url}`] }), see: bad || (s === null ? 'Nothing opens' : `The server answers with HTTP ${s}`), ...(!bad && { log: [['Request', `GET ${url}\n${s === null ? 'No answer' : `HTTP ${s}`}`], ['Command', command(url, { only: true })]] }),
      }) });
    }
  });
  return { checked: all.length, bad: broken, issues: out, skipped: links.size - all.length };
}
module.exports = { checkLinks };
