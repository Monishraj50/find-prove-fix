// The security scan, and the rule that it needs permission.
const test = require('node:test');
const assert = require('node:assert');
const { good, check, has, none } = require('./helpers');

const scan = { only: ['scan'], authorized: true };
test('security scan: private files, injections, redirects and cross-site access', async () => {
  const q = (r) => new URL(r.url, 'http://x').searchParams;
  const r = await check({
    '/': { body: good('<p><a href="/say?text=hi">Say</a> <a href="/item?id=3">Item</a> <a href="/go?next=/ok">Go</a> <a href="/show?file=a.txt">Show</a> <a href="/tpl?name=Bo">Tpl</a> <a href="/files/a.txt">File</a> <a href="/ok?safe=1">OK</a></p><script>fetch("/api/me")</script>').body },
    '/say': (r1) => good(`<p>You said ${q(r1).get('text')}</p>`), '/item': (r1) => (/'/.test(q(r1).get('id')) ? { status: 500, body: `You have an error in your SQL syntax near '''` } : good('<p>Item</p>')),
    '/go': (r1) => ({ status: 302, headers: { location: q(r1).get('next') }, body: '' }), '/show': (r1) => good(/passwd/.test(q(r1).get('file')) ? 'root:x:0:0:root:/root:/bin/sh' : '<p>text</p>'), '/tpl': (r1) => good(`<p>Hi ${q(r1).get('name').replace('{{7*7}}', '49').replace(/[<>]/g, '')}</p>`),
    '/ok': (r1) => good(`<p>${(q(r1).get('safe') || '').replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`)}</p>`), '/files/': '<title>Index of /files</title>', '/files/a.txt': { type: 'text/plain', body: 'a' },
    '/.env': 'DB_PASSWORD=x', '/.git/config': '[core]', '/api/me': (r1) => ({ type: 'application/json', headers: r1.headers.origin ? { 'access-control-allow-origin': r1.headers.origin, 'access-control-allow-credentials': 'true' } : {}, body: '{}' }),
  }, scan);
  has(r, /Private file is public .*\.env/, /\.git\/config/, /\(XSS\) "text" in \/say/, /\(SQL injection\) "id" in \/item/, /send people to other sites "next"/, /Files of the server can be read "file"/, /template injection\) "name"/, /Folder shows all its files/, /Any website can read data of logged-in visitors .*\/api\/me/);
  none(r, /"safe"/);
});
test('security scan: a site that answers every address with a page gives no false alarm', async () => {
  none(await check({ '*': (q) => ({ headers: q.headers.origin ? { 'access-control-allow-origin': '*' } : {}, body: good('<p><a href="/x?q=1">x</a></p>').body }) }, { ...scan, maxPages: 2 }), /^scan/);
});
test('permission: load, stress and security scan never run without it', async () => {
  const r = await check({ '/': good(), '/.env': 'A=b' }, { only: undefined, quick: true });
  for (const id of ['load', 'stress', 'scan']) assert.match(r.methods.find((m) => m.id === id).note, /permission|confirmation/);
  assert.ok(!r.hits.some((h) => /\.env/.test(h)));
});
