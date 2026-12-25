// Active security scan. Only with the owner's permission. It reads only: nothing is stored, deleted or overloaded.
const { TECHNICAL, get } = require('./site');
const { isRiskyAddress } = require('./safety');
const { answered } = require('../proof');
const { issue, pool, some } = require('../util');

// The content must prove it, because many sites answer every address with a normal page.
const PRIVATE_FILES = [
  ['/.env', /^\s*[A-Z][A-Z0-9_]*\s*=/m], ['/.env.local', /^\s*[A-Z][A-Z0-9_]*\s*=/m], ['/.git/config', /\[core\]/], ['/.git/HEAD', /^ref: refs\//], ['/.svn/entries', /^\d+\s*\n\s*dir/], ['/.DS_Store', /^\0\0\0\x01Bud1/], ['/.htpasswd', /^[^:\s]+:(\$|\{SHA\})/m],
  ['/backup.sql', /CREATE TABLE|INSERT INTO/i], ['/dump.sql', /CREATE TABLE|INSERT INTO/i], ['/database.sql', /CREATE TABLE|INSERT INTO/i], ['/backup.zip', /^PK\x03\x04/], ['/wp-config.php.bak', /DB_PASSWORD/], ['/config.php.bak', /<\?php/], ['/config.json', /"(password|secret|apiKey|private_key)"\s*:/i],
  ['/phpinfo.php', /PHP Version/], ['/server-status', /Apache Server Status/], ['/actuator/env', /"propertySources"/], ['/actuator/heapdump', /^JAVA PROFILE/], ['/debug/pprof/', /goroutine/], ['/id_rsa', /PRIVATE KEY/], ['/npm-debug.log', /npm (ERR|info)/], ['/composer.lock', /"packages"\s*:/], ['/.vscode/sftp.json', /"password"/],
];
const SQL_ERROR = /SQL syntax|SQLSTATE\[|ORA-\d{5}|PG::SyntaxError|unterminated quoted string|SQLITE_ERROR|sqlite3\.OperationalError|near "[^"]*": syntax error|Unclosed quotation mark|ODBC SQL Server|unrecognized token/i;

async function scan(ctx, site, { pages, links }, log) {
  const out = [], add = (sev, title, detail, fix, proof) => out.push(issue('scan', sev, title, detail, fix, proof));
  /** Values in a private file stay secret: only the names are shown. */
  const covered = (text) => text.slice(0, 2000).replace(/^(\s*["']?[\w.-]+["']?\s*[=:]\s*).+$/gm, '$1••••').replace(/^([^:\s]+:).+$/gm, '$1••••');
  const body = async (r) => (r ? (await r.text().catch(() => '')).slice(0, 300000) : '');

  log('Security scan: private files');
  await pool(PRIVATE_FILES, 4, async ([file, proof]) => {
    const r = await get(ctx, site.origin + file, { maxRedirects: 0, headers: { range: 'bytes=0-20000' } });
    if (r && (r.status() === 200 || r.status() === 206) && proof.test((await body(r)).slice(0, 20000))) add('critical', 'Private file is public', site.origin + file, 'Delete it from the web folder, and change every password in it.', { page: site.origin + file, see: 'The content of the file is shown to everybody', ...(await answered(r, {}, { wrong: ['status'], body: covered(await body(r)) })) });
  });
  const folders = new Set(pages.flatMap((p) => p.dom?.links.map((l) => l.href) || []).concat(...pages.map((p) => p.scripts || [])).filter(site.has).map((u) => new URL('.', u).pathname).filter((d) => d !== '/'));
  await pool([...folders].slice(0, 12), 4, async (d) => { const r = await get(ctx, site.origin + d); if (/<title>(Index of|Directory listing for) /i.test(await body(r))) add('minor', 'Folder shows all its files', site.origin + d, 'Switch off directory listing on the server.', { page: site.origin + d, at: ['body'], ...(await answered(r)) }); });

  log('Security scan: cross-site access');
  const EVIL = 'https://qa-tester.example', cors = [site.url, ...new Set(pages.flatMap((p) => p.api.map((c) => c.url)).filter(site.has))].slice(0, 12);
  await pool(cors, 4, async (u) => {
    const r = await get(ctx, u, { headers: { origin: EVIL } }), h = r?.headers() || {};
    if (h['access-control-allow-origin'] === EVIL && h['access-control-allow-credentials'] === 'true') add('critical', 'Any website can read data of logged-in visitors', `${u} allows every origin together with cookies`, 'List the websites that may access the API, instead of repeating the Origin header.', { page: u, see: 'The server allows a website it has never heard of', ...(await answered(r, { headers: { Origin: EVIL } }, { wrong: ['access-control-allow-origin', 'access-control-allow-credentials'] })) });
  });
  const trace = await get(ctx, site.url, { method: 'TRACE', headers: { 'x-qa-check': 'echo' } });
  if (trace?.status() === 200 && /x-qa-check: echo/i.test(await body(trace))) add('minor', 'TRACE requests are answered', site.origin, 'Switch off the TRACE method on the server.', await answered(trace, { method: 'TRACE', headers: { 'X-QA-Check': 'echo' } }, { find: 'x-qa-check' }));
  const graph = [...new Set(pages.flatMap((p) => p.api.map((c) => c.url)).filter((u) => /graphql/i.test(u) && site.has(u)).concat(`${site.origin}/graphql`))].slice(0, 2);
  const question = { headers: { 'content-type': 'application/json' }, data: '{"query":"query{__schema{queryType{name}}}"}' };
  for (const u of graph) { const r = await get(ctx, u, { method: 'POST', ...question }); if (/"__schema"/.test(await body(r))) add('minor', 'GraphQL describes itself to everyone', u, 'Switch off introspection on the live server.', { page: u, ...(await answered(r, { method: 'POST', headers: question.headers, body: question.data }, { find: '__schema' })) }); }

  log('Security scan: unusual input');
  const inputs = new Map(); // one example for each page kind and parameter
  const addInput = (address, name, value) => { const u = new URL(address), key = `${u.pathname.replace(/\d+/g, '*')}?${name}`; if (!inputs.has(key) && !isRiskyAddress(address)) inputs.set(key, { address: u.href, name, value }); };
  for (const u of [...links.keys()].filter(site.has)) for (const [k, v] of new URL(u).searchParams) addInput(u, k, v);
  for (const f of pages.flatMap((p) => p.dom?.forms || []).filter((x) => x.method === 'get' && site.has(x.action))) for (const x of f.fields.filter((y) => y.name)) { const u = new URL(f.action); f.fields.filter((y) => y.name).forEach((y) => u.searchParams.set(y.name, y.value || 'test')); addInput(u.href, x.name, x.value || 'test'); }
  await pool([...inputs.values()].slice(0, 25), 4, async ({ address, name, value }) => {
    const ask = async (v, opts) => { const u = new URL(address); u.searchParams.set(name, v); const r = await get(ctx, u.href, opts); return { r, status: r?.status() || 0, html: /html/.test(r?.headers()['content-type'] || ''), text: opts ? '' : await body(r) }; };
    const where = `"${name}" in ${new URL(address).pathname}`, normal = await ask(value);
    const shown = async (x, marks, more) => ({ page: x.r.url(), ...(await answered(x.r, {}, { wrong: [], ...marks })), ...more });
    const xss = await ask(`${value}qa7<i>'"qa7`);
    if (xss.html && xss.text.includes('qa7<i>')) add('critical', 'Input is shown without protection (XSS)', where, 'Escape < > " and \' before showing what people typed.', await shown(xss, { find: 'qa7<i>' }, { at: [{ text: 'qa7' }], see: 'The <i> in the address became a part of the page. A <script> would be run in the same way' }));
    const sql = await ask(`${value}'`), hit = sql.text.match(SQL_ERROR);
    if (hit && !SQL_ERROR.test(normal.text)) add('critical', 'Input reaches the database unprotected (SQL injection)', `${where}: ${hit[0]}`, 'Use prepared statements instead of joining text into queries.', await shown(sql, { find: hit[0] }, { at: [{ text: hit[0], words: hit[0] }], see: 'The apostrophe in the address reached the database' }));
    else if ([xss, sql].some((x) => x.status >= 500) && normal.status < 500) add('major', 'Unusual input causes a server error', `${where}: HTTP ${Math.max(xss.status, sql.status)}`, 'Check the input before using it, and answer with 400.', await shown(xss.status >= 500 ? xss : sql, { wrong: ['status'] }));
    const leak = TECHNICAL.map((re) => (xss.text + sql.text).match(re)).find(Boolean);
    if (leak && !hit) add('major', 'Unusual input reveals technical details', `${where}: ${leak[0].slice(0, 100)}`, 'Switch off debug mode on the live server.', await shown(xss.text.includes(leak[0]) ? xss : sql, { find: leak[0] }));
    const tpl = await ask('qa{{7*7}}${7*7}<%=7*7%>qa');
    if (/qa49|49qa|\}49/.test(tpl.text) && !/qa49/.test(normal.text)) add('critical', 'Input is run as code (template injection)', where, 'Never build templates from what people typed.', await shown(tpl, { find: tpl.text.match(/qa49|49qa|\}49/)[0] }, { see: 'The server calculated 7 × 7 and shows 49' }));
    if (/file|path|page|doc|template|include|view|lang|folder|img|image/i.test(name) || /\.\w{2,4}$/.test(value)) for (const up of ['../../../../../../../../etc/passwd', '/etc/passwd']) { const file = await ask(up); if (/root:.{0,10}:0:0:/.test(file.text)) { add('critical', 'Files of the server can be read', `${where}: ${up}`, 'Allow only names from a fixed list.', await shown(file, { body: file.text.match(/^.*root:.{0,10}:0:0:/m)[0] + ' ••••', find: 'root:' }, { see: 'The list of users of the server is shown' })); break; } }
    if (/next|url|redir|return|continue|dest|goto|target|^to$|^r$/i.test(name) || /^(https?:|\/)/.test(value)) {
      const x = await ask('https://qa-tester.example/', { maxRedirects: 0 }), to = x.r?.headers().location || '';
      if (/^(https?:)?\/\/qa-tester\.example/.test(to)) add('major', 'Links can be misused to send people to other sites', `${where} redirects to any address`, 'Allow only addresses of your own site.', await shown(x, { wrong: ['location'] }, { see: 'The browser goes on to another site' }));
    }
  });
  return { out, note: `${PRIVATE_FILES.length} private files, ${Math.min(inputs.size, 25)} input${inputs.size === 1 ? '' : 's'}${inputs.size ? ` (${some([...inputs.values()].map((i) => i.name))})` : ''}, cross-site access` };
}

module.exports = { scan };
