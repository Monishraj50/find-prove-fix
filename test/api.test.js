// An address that is only an API, without a web page. It must be tested like one, and never end in an error.
const test = require('node:test');
const assert = require('node:assert');
const { serve, check, has, none, problems, find, show } = require('./helpers');

const HEADERS = { 'x-content-type-options': 'nosniff' };
const json = (data, status = 200, headers = {}) => ({ status, type: 'application/json', headers: { ...HEADERS, ...headers }, body: JSON.stringify(data) });
const missing = { '*': json({ error: 'not found' }, 404), '/favicon.ico': json({ error: 'not found' }, 404) };
const order = { type: 'object', required: ['id', 'total'], properties: { id: { type: 'integer' }, total: { type: 'number' } } };
const answer = (schema) => ({ responses: { 200: { description: 'ok', content: { 'application/json': { schema } } }, 404: { description: 'unknown' } } });
const DOC = { openapi: '3.0.0', info: { title: 'Orders', version: '1' }, paths: {
  '/orders': { get: answer({ type: 'array', items: order }), post: { responses: { 201: { description: 'made' } } } },
  '/orders/{id}': { get: { parameters: [{ name: 'id', in: 'path', required: true, example: 1, schema: { type: 'integer' } }], ...answer(order) }, delete: { responses: {} } },
} };
const GOOD = { '/orders': json([{ id: 1, total: 20 }]), '/orders/1': json({ id: 1, total: 20 }), ...missing };
const ALL = { only: undefined, authorized: true, load: { users: 3, seconds: 1 }, stress: { maxUsers: 5 } }, notRun = (r) => r.methods.filter((m) => !m.ran).map((m) => m.id);

test('a clean API gives no problems, with every test that fits', async () => {
  const r = await check({ '/': json({ name: 'Orders' }), '/openapi.json': json(DOC), ...GOOD }, ALL);
  assert.equal(problems(r), '');
  assert.equal(show(find(r, /./)), '', 'not even a hint');
  assert.deepEqual([r.grade, r.onlyApi, r.opened], ['A', true, true]);
  assert.deepEqual(r.methods.filter((m) => m.ran).map((m) => m.id), ['api', 'errors', 'load', 'stress', 'security', 'scan']);
  assert.match(r.methods.find((m) => m.id === 'api').note, /3 requests from http.*openapi\.json\. 2 operations that can change data were left out/);
  assert.match(r.methods.find((m) => m.id === 'seo').note, /no web page at this address, only an API/);
  assert.ok(r.manual.some((m) => m.name === 'Data of other users') && !r.manual.some((m) => m.name === 'Screen reader'));
  assert.equal(r.hits.filter((h) => !/^(GET|HEAD|OPTIONS|TRACE)/.test(h) && !/graphql/.test(h)).join(), '', 'nothing may be written');
});
test('mistakes of an API without web pages are found', async () => {
  const slow = { ...json({ id: 1, total: 20 }), delay: 1100 };
  const r = await check({ '/': json({ name: 'Orders' }, 200, { 'x-content-type-options': '', 'x-powered-by': 'Express' }), '/openapi.json': json(DOC), '/orders': json([{ id: 1, total: 'twenty' }]), '/orders/1': slow, '/orders/0': json({}, 500), '*': json({ hello: 'you' }) });
  has(r, /does not match its description GET \/orders: \/0\/total must be number/, /API answers slowly 1\d+ ms: GET \/orders\/\{id\}/, /breaks on an unknown id/, /Unknown addresses do not answer with 404/, /No X-Content-Type-Options/, /reveals its software Express/);
  none(r, /no way back/, /Content-Security-Policy/, /placed inside another site/);
});
test('the start address may be missing, locked, plain text, or the description itself', async () => {
  const tested = (r) => { assert.equal(r.onlyApi, true, show(find(r, /./))); assert.match(r.methods.find((m) => m.id === 'api').note, /3 requests from/); assert.equal(problems(r), ''); }, run = { only: ['api', 'errors', 'security'] };
  const express = { status: 404, headers: HEADERS, body: '<!DOCTYPE html><html><body><pre>Cannot GET /</pre></body></html>' };
  await Promise.all([
    check({ '/': json({ error: 'not found' }, 404), '/openapi.json': json(DOC), ...GOOD }, run).then(tested),
    check({ '/': json({ error: 'no key' }, 401), '/openapi.json': json(DOC), ...GOOD }, run).then(tested),
    check({ '/': express, '/docs/api.json': json(DOC), ...GOOD }, { ...run, openapi: '/docs/api.json' }).then(tested),
    check({ '/': { type: 'text/plain', headers: HEADERS, body: 'running' }, '/openapi.yaml': json(DOC), ...GOOD }, run).then(tested),
    check({ '/openapi.json': json(DOC), ...GOOD }, run, { start: '/openapi.json' }).then(tested),
    check({ '/v2/swagger.json': json({ ...DOC, servers: [{ url: '/' }] }), '/v2/': json({ ok: true }), ...GOOD }, run, { start: '/v2/' }).then(tested),
  ]);
});
test('without a description one address is tested, and the report says so', async () => {
  const r = await check({ '/': json([1, 2]), ...missing }, { only: ['api', 'load'], authorized: true, load: { users: 2, seconds: 1 } });
  has(r, /info|Only one address of the API was tested/);
  assert.equal(problems(r), '');
  assert.ok(r.load.requests > 0 && !r.load.errors);
  has(await check({ '/': json({ error: 'x' }, 500), '/openapi.json': json(DOC), ...GOOD }, { only: ['api'] }), /API call causes a server error HTTP 500: GET/);
});
test('a key in the own API tests is also used for the description', async () => {
  const locked = { ...DOC, security: [{ key: [] }], components: { securitySchemes: { key: { type: 'http', scheme: 'bearer' } } } }, needs = (data) => (q) => (q.headers.authorization === 'Bearer 7' ? json(data) : json({ error: 'no key' }, 401));
  const routes = { '/': json({}), '/openapi.json': json(locked), '/orders': needs([{ id: 1, total: 'x' }]), '/orders/1': needs({ id: 1, total: 20 }), ...missing }, run = { only: ['api'], api: 'header Authorization: Bearer $KEY', env: { KEY: '7' } };
  const r = await check(routes, run);
  has(r, /GET \/orders: \/0\/total must be number/); none(r, /without a login/, /never/);
  assert.ok(!JSON.stringify(r).includes('Bearer 7'), 'the key must not be in the report');
  has(await check({ ...routes, '/orders/1': json({ id: 1, total: 20 }) }, run), /gives data without a login GET \/orders\/\{id\}/);
});
test('a key in an address or in data stays out of the report too', async () => {
  const seen = [], r = await check({ '/': json({}), '/data': (q) => { seen.push(q.url); return json({ ok: true }, 500); }, '/openapi.json': json({ openapi: '3.0.0', paths: {} }), ...missing }, { only: ['api'], again: false, api: 'GET /data?key=$KEY -> 200', env: { KEY: 'k-1234' } });
  assert.deepEqual(seen, ['/data?key=k-1234']);
  has(r, /Your API test failed GET \/data\?key=\$KEY -> 200: the answer was HTTP 500/);
  assert.ok(!JSON.stringify({ ...r, hits: null }).includes('k-1234')); // hits: what the small server of this test has seen
});
test('a password that was typed into the data of an own API test is sent, but it is never in the report', async () => {
  const seen = [], r = await check({ '/': json({}), '/login': async (q) => { let sent = ''; for await (const d of q) sent += d; seen.push(sent); return json({ ok: false }, 500); }, '/openapi.json': json({ openapi: '3.0.0', paths: {} }), ...missing }, { only: ['api'], again: false, api: 'POST /login {"user":"mia","password":"green-leaf-77","pin": 48151623} -> 200' });
  assert.deepEqual(seen, ['{"user":"mia","password":"green-leaf-77","pin": 48151623}']);
  has(r, /Your API test failed POST \/login \{"user":"mia","password":"••••","pin": "••••"\} -> 200: the answer was HTTP 500/);
  assert.ok(!/green-leaf-77|48151623/.test(JSON.stringify({ ...r, hits: null })));
});
test('files and broken start pages are still refused with a reason', async () => {
  const [picture, broken] = await Promise.all([check({ '/': { type: 'image/png', body: 'x' } }), check({ '/': { status: 404, body: '<h1>Not here</h1>' } })]);
  for (const r of [picture, broken]) assert.deepEqual([r.opened, r.grade], [false, 'F']);
  has(picture, /This address is a file, not a page .*image\/png/); has(broken, /Start page gives an error HTTP 404/);
});
test('the report of an API can be drawn', async () => {
  const { render } = require('../public/view.js'), r = await check({ '/': json({}), '/openapi.json': json(DOC), '/orders': json([], 500), ...missing }, { only: ['api', 'security'] }), html = render(r);
  assert.match(html, /API without web pages/); assert.doesNotMatch(html, /id="pages"|>undefined|undefined</);
});
