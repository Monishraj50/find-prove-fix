// Many visitors at once. Only used when the owner agreed. Runs from this computer, so its connection is a limit too.
const http = require('http');
const https = require('https');
const { issue, wait, some } = require('../util');
const MAX_USERS = 200;

/** `users` visitors who open one page after another, until the time is over. door: the login of a protected server. */
async function measure(urls, users, seconds, door = []) {
  const make = (m) => new m.Agent({ keepAlive: true, maxSockets: users, rejectUnauthorized: false });
  const agents = { 'http:': make(http), 'https:': make(https) }, times = [], reasons = new Map();
  let errors = 0, turn = 0;
  const get = (url) => new Promise((done) => {
    const u = new URL(url), t = performance.now(), who = door.find((d) => d.origin === u.origin);
    const finish = (bad) => { times.push({ at: t, ms: performance.now() - t }); if (bad) { errors++; reasons.set(bad, (reasons.get(bad) || 0) + 1); } done(bad); };
    const q = (u.protocol === 'https:' ? https : http).get(u, { agent: agents[u.protocol], timeout: 15000, headers: { 'user-agent': 'QA-Tester load test', accept: 'text/html,*/*' }, ...(who && { auth: `${who.username}:${who.password}` }) }, (r) => { r.resume(); r.on('end', () => finish(r.statusCode >= 400 && `HTTP ${r.statusCode}`)); r.on('error', () => finish('connection lost')); });
    q.on('timeout', () => q.destroy(new Error('no answer in 15 seconds')));
    q.on('error', (e) => finish(e.code === 'ECONNREFUSED' ? 'connection refused' : e.code === 'ECONNRESET' ? 'connection lost' : e.message));
  });
  const start = performance.now(), end = start + seconds * 1000;
  await Promise.all(Array.from({ length: users }, async () => { while (performance.now() < end) if (await get(urls[turn++ % urls.length])) await wait(100); }));
  Object.values(agents).forEach((a) => a.destroy());
  const at = (list, q) => { const s = list.map((x) => x.ms).sort((a, b) => a - b); return s.length ? Math.round(s[Math.min(s.length - 1, Math.floor(s.length * q))]) : 0; };
  const third = (n) => times.filter((x) => x.at >= start + (n * seconds * 1000) / 3 && x.at < start + ((n + 1) * seconds * 1000) / 3);
  return {
    users, seconds, requests: times.length, perSecond: Math.round(times.length / seconds), p50: at(times, 0.5), p95: at(times, 0.95), errors, errorRate: times.length ? errors / times.length : 1,
    why: some([...reasons].map(([r, n]) => `${r} (${n}×)`)), first: at(third(0), 0.5), last: at(third(2), 0.5),
  };
}

/** Load: the expected number of visitors. With many seconds it is also an endurance (soak) test. */
async function loadTest(urls, { users = 10, seconds = 5, door } = {}) {
  const s = await measure(urls, Math.min(users, MAX_USERS), Math.min(seconds, 3600), door), issues = [], who = `${s.users} visitors at the same time`;
  const proof = { log: [['Measured', `${s.requests} requests in ${s.seconds} seconds, ${s.perSecond} in each second\nHalf of them answered within ${s.p50} ms\n19 of 20 answered within ${s.p95} ms\n${s.errors} failed${s.why ? `: ${s.why}` : ''}`], ['Pages', urls.join('\n')]] };
  if (s.errorRate > 0.01) issues.push(issue('load', 'critical', 'Requests fail under load', `${s.errors} of ${s.requests} failed with ${who}: ${s.why}`, 'Check the server log. Often the database or the number of allowed connections is the limit.', proof));
  if (s.p95 > 2000) issues.push(issue('load', 'major', 'Slow under load', `1 of 20 requests takes longer than ${s.p95} ms with ${who}. Good is up to 2000 ms`, 'Cache pages and find the slowest database queries.', proof));
  if (seconds >= 30 && s.last > s.first * 2 && s.last - s.first > 300) issues.push(issue('load', 'major', 'Gets slower the longer it runs', `From ${s.first} to ${s.last} ms in ${seconds} seconds`, 'Typical causes are memory leaks and connections that are never closed.', proof));
  return { stats: s, issues };
}

/** Stress: more and more visitors until it becomes slow or fails. Then a sudden peak, and whether it recovers. */
async function stressTest(urls, { maxUsers = 80, door } = {}, log = () => {}) {
  const calm = await measure(urls, 1, 1, door), steps = [], issues = [];
  const stepSeconds = calm.p50 < 200 ? 2 : 4; // a slow server needs longer steps for a fair result
  let limit = 0, broke = null;
  for (let users = 5; users <= Math.min(maxUsers, MAX_USERS); users *= 2) {
    log(`Stress test with ${users} visitors`);
    const s = await measure(urls, users, stepSeconds, door);
    steps.push(s);
    if (s.errorRate > 0.05) { broke = `${Math.round(s.errorRate * 100)}% of requests fail (${s.why})`; break; }
    if (s.p95 > Math.max(2000, calm.p50 * 10)) { broke = `1 of 20 requests takes longer than ${s.p95} ms`; break; }
    limit = users;
  }
  if (broke) issues.push(issue('stress', limit < 10 ? 'critical' : limit < 40 ? 'major' : 'minor', 'Limit reached', `Fine with ${limit || 'less than 5'} visitors at the same time. With ${steps.at(-1).users}, ${broke}`, 'Decide how many visitors you expect at peak times. If it is more than this, add caching or a larger server.', { log: [['Step by step', steps.map((s) => `${s.users} visitors: half of the answers within ${s.p50} ms, 19 of 20 within ${s.p95} ms, ${Math.round(s.errorRate * 100)}% failed`).join('\n')], ['Pages', urls.join('\n')]] }));
  await wait(1500);
  const before = await measure(urls, 1, 1, door), peak = Math.max(10, Math.min(maxUsers, MAX_USERS, limit * 2 || 10));
  log(`Sudden peak of ${peak} visitors`);
  const during = await measure(urls, peak, 2, door);
  await wait(2000);
  const after = await measure(urls, 1, 1, door);
  const recovered = after.errorRate <= 0.01 && after.p50 <= Math.max(before.p50 * 3, before.p50 + 200);
  if (!recovered) issues.push(issue('stress', 'major', 'Does not recover after a sudden peak', after.errorRate > 0.01 ? `Requests still fail 2 seconds later: ${after.why}` : `${after.p50} ms instead of ${before.p50} ms, 2 seconds later`, 'Limit the length of waiting lines, and refuse extra requests early.', { log: [['Measured', `Before ${before.p50} ms\nDuring the peak of ${peak} visitors ${during.p50} ms\n2 seconds later ${after.p50} ms, ${Math.round(after.errorRate * 100)}% failed`], ['Pages', urls.join('\n')]] }));
  return { stats: { calm: calm.p50, steps: steps.map(({ users, p50, p95, perSecond, errorRate }) => ({ users, p50, p95, perSecond, failed: Math.round(errorRate * 100) })), limit, broke, peak, peakP95: during.p95, recovered }, issues };
}

module.exports = { loadTest, stressTest, measure };
