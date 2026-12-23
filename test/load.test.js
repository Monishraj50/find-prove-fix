// Many visitors at the same time.
const test = require('node:test');
const assert = require('node:assert');
const { serve, wait } = require('./helpers');
const { loadTest, stressTest } = require('../src/web/load');
const list = (issues) => issues.map((i) => `${i.severity} ${i.title}: ${i.detail}`).join('\n');

test('load: failing and slow servers are reported, a healthy one is not', async () => {
  let n = 0;
  const s = await serve({ '/bad': () => ({ status: n++ % 2 ? 500 : 200, body: 'x' }), '/slow': { delay: 2300, body: 'x' }, '/ok': 'x' }, { tls: true });
  try {
    const [bad, slow, ok] = await Promise.all(['/bad', '/slow', '/ok'].map((p) => loadTest([s.url + p], { users: 3, seconds: 2 })));
    assert.match(list(bad.issues), /critical Requests fail under load: .*HTTP 500/); assert.match(list(slow.issues), /major Slow under load/); assert.equal(list(ok.issues), '');
  } finally { await s.close(); }
});
test('stress: finds the limit of a server that can serve only a few at once', async () => {
  let busy = 0;
  const s = await serve({ '/': async () => { if (busy >= 12) return { status: 503, body: 'busy' }; busy++; await wait(30); busy--; return 'x'; }, '/ok': 'x' });
  try {
    const [r, ok] = await Promise.all([stressTest([`${s.url}/`], { maxUsers: 40 }), stressTest([`${s.url}/ok`], { maxUsers: 10 })]);
    assert.equal(r.stats.limit, 10, JSON.stringify(r.stats)); assert.match(list(r.issues), /major Limit reached: Fine with 10 visitors .*HTTP 503/);
    assert.equal(list(ok.issues), ''); assert.equal(ok.stats.recovered, true);
  } finally { await s.close(); }
});
test('stress: a server that stays broken after a peak is reported', async () => {
  let seen = 0;
  const s = await serve({ '/': () => (++seen > 4000 ? { status: 500, body: 'x' } : 'x') });
  try { assert.match(list((await stressTest([`${s.url}/`], { maxUsers: 20 })).issues), /Does not recover after a sudden peak: Requests still fail/); } finally { await s.close(); }
});
