// Two customers, an administrator and nobody: who can open what?
const test = require('node:test');
const assert = require('node:assert');
const { good, check, has, problems } = require('./helpers');

const NAMES = { 1: 'anna@example.com', 2: 'bert@example.com', 3: 'chef@example.com' };
/** holes: what is not checked on the server. */
const shop = (holes = {}) => {
  const who = (q) => Number(/id=(\d)/.exec(q.headers.cookie || '')?.[1] || 0), no = { ...good('<p>Please log in</p>', { title: 'Not allowed' }), status: 403 };
  const json = (x) => ({ type: 'application/json', body: JSON.stringify(x) }), order = (n) => (q) => (holes.bare || (holes.orders && who(q)) || who(q) === n || who(q) === 3 ? good(`<p>One blue cup${holes.named ? ` for ${NAMES[n]}` : ''}</p>`, { title: `Order 70${n}` }) : no);
  return {
    '/': (q) => { const n = who(q); return good(`${n ? `<p>Hello ${NAMES[n]}</p><a href="/orders/70${n}">My order</a> <a href="/members">For members</a> <a href="/account">Account</a>${n === 3 ? ' <a href="/reports">Reports</a>' : ''}<p id="t"></p><script>fetch('/api/users/${n}').then(r=>r.json()).then(d=>t.textContent=d.city)</script>` : '<form action="/in" method="post"><label>User <input name="u"></label><button>Log in</button></form>'} <a href="/help">Help</a>`); },
    '/in': async (q) => { let b = ''; for await (const d of q) b += d; const n = Object.keys(NAMES).find((k) => b.includes(encodeURIComponent(NAMES[k]))); return { status: n ? 303 : 200, headers: n ? { location: '/', 'set-cookie': `id=${n}; Path=/` } : {}, body: 'Unknown user' }; },
    '/orders/701': order(1), '/orders/702': order(2), '/orders/703': order(3), '/help': good('<p>Call us</p>', { title: 'Help' }),
    '/members': (q) => (who(q) ? good('<p>News for all members</p>', { title: 'Members' }) : no), '/account': (q) => (who(q) || holes.open ? good(`<p>Your address: ${NAMES[who(q) || 1]}</p>`, { title: 'Account' }) : no),
    '/reports': (q) => (holes.reports ? who(q) : who(q) === 3) ? good('<p>Sales of this week: 4 cups</p>', { title: 'Reports' }) : no,
    ...Object.fromEntries([1, 2, 3].map((n) => [`/api/users/${n}`, (q) => (holes.api && who(q) || who(q) === n || who(q) === 3 ? json({ city: `Town ${n}`, mail: NAMES[n] }) : { status: 403, ...json({ error: 'no' }) })])),
  };
};
const login = (n, name) => `login: ${name}\nfill User with ${NAMES[n]}\nclick Log in\nexpect text Hello`;
const three = [login(1, 'Anna'), login(2, 'Bert'), login(3, 'Admin')].join('\n'), run = (holes, l = three) => check(shop(holes), { only: ['access'], login: l, patience: 4000 });

test('a shop that checks every request gives no problem, and shared pages are no leak', { timeout: 180000 }, async () => {
  const r = await run({}); assert.equal(problems(r), '');
  assert.match(r.methods.find((m) => m.id === 'access').note, /Anna, Bert, Admin: \d+ addresses/); assert.deepEqual(r.accounts, ['Anna', 'Bert', 'Admin']);
});
test('orders, background calls and staff pages that are not checked are found', { timeout: 180000 }, async () => {
  const [a, b, c, d, e] = await Promise.all([run({ orders: true }), run({ api: true }), run({ reports: true }), run({ open: true }), run({ bare: true })]);
  has(a, /Address of one account opens for another \/orders\/701 is offered only to Anna, but Bert/);
  has(b, /critical|One account can see the data of another \/api\/users\/1 shows data of Anna to Bert/);
  has(c, /Page for staff opens for other accounts \/reports .*Admin, but Anna/);
  assert.equal(problems(d).split('\n').length, 1); has(d, /can be opened without a login \/account/);
  has(e, /opens without a login \/orders\/702 is offered only to Bert/);
});
test('one login is not enough, and a login that fails is explained', { timeout: 180000 }, async () => {
  const [a, b] = await Promise.all([run({}, login(1, 'Anna')), run({}, `${login(1, 'Anna')}\nlogin: Tom\nfill User with tom@example.com\nclick Log in\nexpect text Hello`)]);
  assert.match(a.methods.find((m) => m.id === 'access').note, /two or more accounts/);
  has(b, /Login steps of an account failed Tom, at "expect text Hello"/); assert.deepEqual(b.accounts, ['Anna']);
});
test('a link that is shown only right after the login counts, and a visit to the login page ends nothing', { timeout: 180000 }, async () => {
  const who = (q) => /id=(\w+)/.exec(q.headers.cookie || '')?.[1];
  const site = { '/': (q) => ({ ...good('<a href="/hi">Start</a><form action="/hi"><label>User <input name="u"></label><button>Log in</button></form>'), headers: { 'set-cookie': 'id=; Path=/' } }), '/hi': (q) => { const u = new URL(q.url, 'http://x').searchParams.get('u'); return { ...good(u ? `<p>Hello ${u}</p><a href="/orders/${u}">My order</a>` : '<p>Hi</p>', { title: 'Hi' }), headers: u ? { 'set-cookie': `id=${u}; Path=/` } : {} }; }, ...Object.fromEntries(['anna', 'bert'].map((n) => [`/orders/${n}`, (q) => (who(q) ? good(`<p>A cup for ${n}</p>`, { title: 'Order' }) : { status: 403, body: 'No' })])) };
  const r = await check(site, { only: ['access'], patience: 4000, login: ['anna', 'bert'].map((n) => `login: ${n}\nfill User with ${n}\nclick Log in\nexpect text Hello ${n}`).join('\n') });
  has(r, /One account can see the data of another \/orders\/anna shows data of anna to bert/);
});
