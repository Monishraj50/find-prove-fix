// "This is fine": findings that somebody wants to keep as they are. They stay hidden in later runs, until they get worse or turn up elsewhere.
// This file has no other parts, because the prototype uses it in the browser too. Reading and writing the list is in finish.js.

const LEVELS = ['critical', 'major', 'minor', 'info'];
// The text of these findings gives numbers or examples, so a place is known by its page. In all others it names the thing itself, such as one broken link.
const MEASURED = new Set(['speed', 'network', 'load', 'stress', 'memory', 'zoom', 'keyboard', 'accessibility', 'phones', 'size', 'textsize', 'offline', 'seo', 'content', 'languages', 'screens', 'upkeep']);

/** Numbers change from run to run, the words stay. Addresses and quoted names are kept as they are. */
const words = (detail) => String(detail ?? '').replace(/(https?:\/\/[^\s"]+|\/[\w./?=&%:-]+|"[^"]*")|\d+(?:[.,]\d+)*/g, (_, keep) => keep || '#');
/** What the text says about the thing that is broken, or '' when it only gives numbers. */
const placeOf = (i) => (MEASURED.has(i.method) ? '' : words(i.detail));
/** The address of the product. Every copy of it has another one, so it is not a part of what is broken. */
const home = (r) => { try { return r.kind === 'web' ? new URL(r.finalUrl || r.target).origin : ''; } catch { return ''; } };

/** The same website, app or project, however its address was typed. */
function targetOf(r) {
  const host = (u) => { try { return new URL(u).host.replace(/^www\./, ''); } catch { return ''; } };
  return `${r.kind}|${r.kind === 'web' ? host(r.finalUrl || r.target) || r.target : r.app?.Identifier || r.folder || r.target}`;
}
/** One place of one finding, written in a way that a later run can recognise. */
function signOf(r, page, i, own = home(r)) {
  let where = '';
  if (!i.site) try { const u = new URL(page.url); where = u.pathname + u.search + u.hash; } catch { where = page.title || page.url; } // screens of an app are known by their title
  return [where, r.kind === 'web' ? i.device || '' : '', own ? placeOf(i).split(own).join('') : placeOf(i)].join(' | ');
}

const matches = (e, r, page, i) => e.method === i.method && e.title === i.title && LEVELS.indexOf(i.severity) >= LEVELS.indexOf(e.severity) && (!e.places || e.places.includes(signOf(r, page, i)) || e.places.includes(signOf(r, page, i, ''))); // older lists have the whole address

/** An entry for the list. everywhere: also in places where it turns up later. */
function fineEntry(r, { method, title, everywhere, why }, now = new Date().toISOString()) {
  const found = r.pages.flatMap((page) => page.issues.filter((i) => i.method === method && i.title === title && !i.fine).map((i) => [page, i]));
  if (!found.length) return null;
  const severity = LEVELS[Math.min(...found.map(([, i]) => LEVELS.indexOf(i.severity)))];
  return { id: `${Date.parse(now).toString(36)}${Math.random().toString(36).slice(2, 7)}`, method, title, severity, places: everywhere ? null : [...new Set(found.map(([page, i]) => signOf(r, page, i)))], why: String(why || '').trim().slice(0, 300), since: now };
}

/** Marks every finding of a report that is on the list, and takes old marks away. */
function applyFine(r, list = []) {
  for (const page of r.pages) for (const i of page.issues) {
    const e = list.find((x) => matches(x, r, page, i));
    if (e) i.fine = e.id; else delete i.fine;
  }
  const used = new Set(r.pages.flatMap((p) => p.issues.map((i) => i.fine)));
  r.accepted = list.filter((e) => used.has(e.id));
  return r;
}

module.exports = { applyFine, fineEntry, targetOf, placeOf, words };
