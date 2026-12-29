// Could this test have met a problem of the last one again? Only then it is true that the problem is fixed.
// A test may have had less to do than the last one: none of your own tests, another screen, no login, fewer pages or fewer visitors.
const { GAP, HIDE } = require('./settings');

const pathOf = (url) => { try { return new URL(url).pathname; } catch { return url; } };
/** Does a finding about the whole site speak about this page, such as "Several pages have the same title"? A long list was cut, so it may hold it as well. */
const speaks = ({ site, detail = '' }, url) => !!site && (/ and \d+ more\b/.test(detail) || detail.includes(url) || detail.split(/[\s,]+/).includes(pathOf(url)));

/** now, then: the reports of this test and of the last one. both: the pages that both have seen. Returns a function that answers for one finding of the last test. page: where it is, in the words of this report. */
function able(now, then, both) {
  const { accounts = [] } = now, { goals = [], people = [] } = now.personas || {}, calls = String(now.settings?.api || '').split(GAP).join(HIDE).split('\n').map((line) => line.trim()), places = [...(now.devices || []), ...(now.browsers || [])];
  const inside = (r) => !!r.login?.passed, fewer = (what, ...numbers) => numbers.some((n) => now[what]?.[n] < then[what]?.[n]), tried = (name, goal) => (people.find((p) => p.name === name)?.results[goals.indexOf(goal)]?.state ?? 'skipped') !== 'skipped';
  // Pages that only give an error now, and those that were left out this time.
  const hidden = [...now.pages.filter((p) => p.unseen), ...(now.untested ? then.pages.filter((q) => !both.has(q)) : [])].map((p) => p.url);
  return (i, page) => {
    if (hidden.includes(page) || hidden.some((url) => speaks(i, url)) || (i.device && !places.includes(i.device))) return false;
    // What somebody wrote themselves is the same question also when other things are different.
    if (i.title === 'Login steps failed') return inside(now);
    if (i.title === 'Your API test failed') return calls.includes(i.what);
    if (i.method === 'journeys') return (now.flows || []).some((f) => i.title === `User journey fails: ${f.name}`);
    if (i.method === 'personas') return goals.some((goal) => { const [who, more] = i.detail.split(`, "${goal}", `); return more !== undefined && who.split(' and ').every((name) => tried(name, goal)); });
    // Somebody who is logged in sees another website. Of an app, this is only true for what was found on the phone.
    if (inside(now) !== inside(then) && (now.kind === 'web' || i.device)) return false;
    if (i.title === 'Login steps of an account failed') return accounts.some((name) => i.detail.startsWith(`${name}, at "`));
    if (i.method === 'access') return (then.accounts || []).every((name) => !i.detail.includes(name) || accounts.includes(name));
    return !(i.described && !now.described) && !(i.method === 'load' && fewer('load', 'users', 'seconds')) && !(i.method === 'stress' && fewer('stress', 'peak'));
  };
}

module.exports = { able, speaks };
