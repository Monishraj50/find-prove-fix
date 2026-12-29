// Several accounts of the same site: can one of them open what belongs to another one? Only reads, changes nothing.
const { guardedContext } = require('./browser');
const { runFlows } = require('./journeys');
const { isRiskyAddress } = require('./safety');
const { excerpt } = require('../proof');
const { issue, pool } = require('../util');

const MOST = 15, STAFF = /admin|staff|manager|support|owner|boss|editor|operator/i;
const LEAVES = /log ?(out|off)|sign ?out|delete|remove|cancel|unsubscribe|abmeld|déconn|cerrar ses/i; // only links are opened, so "My orders" is fine
const KEYS = /^(authorization|x-auth-token|x-access-token|x-api-key)$/;
const plain = (u) => u.split('#')[0];
/** The words of an answer, without what changes at every call. */
const wordsOf = (body) => new Set(body.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<input[^>]*type=["']?hidden[^>]*>/gi, ' ').replace(/<[^>]+>/g, ' ').toLowerCase().match(/[\p{L}\d@._-]{2,}/gu) || []);
const alike = (a, b) => { const [x, y] = [wordsOf(a), wordsOf(b)], both = [...x].filter((w) => y.has(w)).length; return Math.max(x.size, y.size) === 0 ? a === b : both / Math.max(x.size, y.size) > 0.92; };

/** What the site offers to one visitor: links and background calls. seeds: addresses that are known already. landed: where the login ended. */
async function collect(browser, options, startUrl, site, seeds = [], landed) {
  const { ctx } = await guardedContext(browser, { ...options, viewport: { width: 1280, height: 800 } });
  const offered = new Set(), calls = new Map(), keys = {}, todo = [...new Set([plain(startUrl), ...seeds, ...(landed ? [plain(landed)] : [])])], seen = new Set(todo);
  ctx.on('request', (q) => { if (/^(xhr|fetch)$/.test(q.resourceType()) && site.has(q.url())) for (const [k, v] of Object.entries(q.headers())) if (KEYS.test(k)) (keys[new URL(q.url()).origin] ||= {})[k] = v; });
  ctx.on('response', (r) => { const q = r.request(); if (/^(xhr|fetch)$/.test(q.resourceType()) && q.method() === 'GET' && r.status() < 400 && site.has(r.url()) && /json|text|xml|pdf|csv/.test(r.headers()['content-type'] || '')) { offered.add(plain(r.url())); calls.set(plain(r.url()), true); } });
  let visited = 0;
  while (todo.length && visited < MOST) await pool(todo.splice(0, Math.min(3, MOST - visited)), 3, async (url) => {
    visited++;
    const page = await ctx.newPage();
    try {
      await page.goto(url, { waitUntil: 'load', timeout: 20000 }); await page.waitForTimeout(500);
      if (url !== landed || !new URL(url).search) offered.add(plain(page.url())); // after a login, the address may hold the password
      for (const { href, text } of await page.evaluate(() => [...document.querySelectorAll('a[href]')].map((a) => ({ href: a.href, text: a.innerText })))) {
        const u = plain(href);
        if (!/^https?:/.test(u) || !site.has(u) || isRiskyAddress(u) || LEAVES.test(text)) continue;
        offered.add(u);
        if (!seen.has(u)) { seen.add(u); todo.push(u); }
      }
    } catch { /* a page that does not open is reported elsewhere */ } finally { await page.close().catch(() => {}); }
  });
  return { ctx, offered, calls, keys };
}

/** accounts: login steps, one block for each account. first: the session of the first one, which is already logged in. */
async function access(browser, { startUrl, accounts, first, pages, site, options, shotDir, patience, say }) {
  const out = [], { storageState, ...asGuest } = options, people = [];
  const add = (level, title, detail, fix, proof) => { if (!out.some((i) => i.title === title && i.detail === detail)) out.push(issue('access', level, title, detail, fix, proof)); };
  for (const [i, a] of accounts.entries()) {
    const typed = a.steps.filter((s) => s.action === 'fill' && !s.secret && s.value.length > 2).map((s) => s.value);
    let session = i ? null : first.session, { landed } = first;
    if (!session) {
      say(`Logging in: ${a.name}`);
      const [r] = await runFlows(browser, startUrl, [a], { shotDir, options: asGuest, prefix: `account${i}-`, keepSession: true, patience });
      if (!r.passed) { add('major', 'Login steps of an account failed', `${a.name}, at "${r.failedAt}": ${r.error}`, 'Correct the login steps of this account and run the test again.', r.proof); continue; }
      ({ session, landed } = r);
    }
    people.push({ name: a.name, typed, landed, staff: STAFF.test(a.name), options: { ...asGuest, storageState: session } });
  }
  const names = people.map((p) => p.name);
  if (people.length < 2) return { none: 'Only one account could log in', out, accounts: names };
  const mine = (p) => p.typed.filter((v) => people.every((o) => o === p || !o.typed.includes(v)));
  /** The word in an answer that shows best whose data it is, such as the whole e-mail address and not only the user name. */
  const telling = (p, text) => mine(p).map((v) => text.match(new RegExp(`[\\w.+-]*${v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\w.@+-]*`, 'gi')) || []).flat().sort((a, b) => b.length - a.length)[0];
  if (people.some((p, i) => people.some((o, j) => j > i && p.typed.join() && p.typed.join() === o.typed.join()))) return { none: 'The accounts have the same user name. Two different ones are needed', out, accounts: names };

  const known = pages.filter((p) => p.dom).map((p) => plain(p.finalUrl)).slice(0, 8), nobody = { name: 'nobody', options: asGuest };
  await pool([nobody, ...people], 3, async (p) => { say(`Looking around: ${p === nobody ? 'without a login' : p.name}`); Object.assign(p, await collect(browser, p.options, startUrl, site, p === people[0] ? known : [], p.landed)); });
  // Reads with the session as it was right after the login: a visit to the login page can end it.
  for (const p of [nobody, ...people]) { await p.ctx.close(); p.ctx = await browser.newContext(p.options); }
  try {
    const read = async (p, url) => { try { const r = await p.ctx.request.get(url, { headers: p.keys[new URL(url).origin] || {}, timeout: 15000, maxRedirects: 5 }); return { status: r.status(), ok: r.status() < 400 && new URL(r.url()).pathname === new URL(url).pathname, body: (await r.text()).slice(0, 400000) }; } catch { return { ok: false, body: '' }; } };
    let tried = 0;
    for (const owner of people) {
      const others = people.filter((o) => o !== owner && !(o.staff && !owner.staff)); // staff may see the data of customers
      // Background calls first: they hold the data. Then addresses that nobody else is offered.
      const list = [...owner.offered].filter((u) => !isRiskyAddress(u)).sort((a, b) => (owner.calls.has(b) - owner.calls.has(a)) || (/\d/.test(b) - /\d/.test(a))).slice(0, 60);
      await pool(list, 4, async (url) => {
        say(`Trying what belongs to ${owner.name}`);
        const own = await read(owner, url), short = url.replace(site.origin, '') || '/';
        if (!own.ok) return;
        tried++;
        /** The answer that a stranger got, in lines of text, with the words that belong to the owner. */
        const proof = (who, got, did) => {
          const words = got.body.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '').replace(/<[^>]+>/g, '\n').replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (m, k) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' })[k]).replace(/[ \t]*\n\s*/g, '\n').trim(), text = /^[[{]/.test(words) ? words.replace(/,(?=")/g, ',\n') : words, name = telling(owner, text);
          const at = name ? text.toLowerCase().split('\n').findIndex((l) => l.includes(name.toLowerCase())) + 1 : 1;
          return { login: true, did, see: name ? `The page shows "${name}", which belongs to ${owner.name}` : `The page opens, although only ${owner.name} is led to it`, code: excerpt(`What ${who} gets`, text, at), log: [['Answers', [[owner.name, own.status], [who, got.status]].map(([n, s]) => `${n}: GET ${url}, HTTP ${s}`).join('\n')]] };
        }, guest = [`Copy the address ${url} while you are logged in as ${owner.name}`, 'Open it in a private window, without logging in'], switched = (o) => [`Log in as ${owner.name} and copy the address ${url}`, `Log out, and log in as ${o.name}`, 'Open the copied address'];
        const open = await read(nobody, url), names = mine(owner), personal = (b) => names.some((n) => new RegExp(`(^|[^\\p{L}\\d])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\d])`, 'iu').test(b));
        if (open.ok && alike(open.body, own.body)) {
          if (personal(open.body) && !nobody.offered.has(url)) add('critical', 'Private data can be opened without a login', `${short}, belongs to ${owner.name}`, 'Check the login on the server for every page and every API address.', proof('somebody without a login', open, guest));
          else if (!nobody.offered.has(url) && people.every((o) => o === owner || !o.offered.has(url))) add('major', 'Address of one account opens without a login', `${short} is offered only to ${owner.name}`, 'Check the login on the server, not only by hiding the link. If everybody may see this, nothing needs to be done.', proof('somebody without a login', open, guest));
          return; // for everybody
        }
        for (const o of others) {
          const theirs = await read(o, url);
          if (!theirs.ok) continue;
          if (personal(theirs.body) && !personal(open.body)) add('critical', 'One account can see the data of another', `${short} shows data of ${owner.name} to ${o.name}`, 'Check on the server for every request that the data belongs to the account that asks. A hard to guess number is not enough.', proof(o.name, theirs, switched(o)));
          else if (!o.offered.has(url) && alike(theirs.body, own.body)) add('major', owner.staff && !o.staff ? 'Page for staff opens for other accounts' : 'Address of one account opens for another', `${short} is offered only to ${owner.name}, but ${o.name} can open it too`, 'Check the rights on the server, not only by hiding the link. If everybody may see this, nothing needs to be done.', proof(o.name, theirs, switched(o)));
        }
      });
    }
    return { out, accounts: names, note: `${names.join(', ')}: ${tried} addresses tried with the other accounts and without a login. Only reading was tested` };
  } finally { for (const p of [nobody, ...people]) await p.ctx?.close(); }
}

module.exports = { access };
