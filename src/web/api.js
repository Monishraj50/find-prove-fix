// API tests: the calls the pages make, a list written by the user, and an OpenAPI (Swagger) description.
const fs = require('fs');
const Ajv = require('ajv');
const YAML = require('yaml');
const { issue, pool, firstLine } = require('../util');

const TELL = 'Check the server log for this address.';

/** Calls that the pages made by themselves while they were open. */
function gradeCalls(calls) {
  const out = [], repeats = new Map();
  for (const c of calls) {
    const what = `${c.method} ${c.url}`;
    repeats.set(what, (repeats.get(what) || 0) + 1);
    if (c.status >= 500) out.push(issue('api', 'critical', 'API call causes a server error', `HTTP ${c.status}: ${what}`, TELL));
    else if (c.status >= 400) out.push(issue('api', 'major', 'API call fails', `HTTP ${c.status}: ${what}`, 'Correct the address, or handle the case that the visitor may not see this data.'));
    else if (c.ms > 1000) out.push(issue('api', c.ms > 3000 ? 'major' : 'minor', 'API answers slowly', `${c.ms} ms: ${what}`, 'Look for missing database indexes, or keep the result for a while (caching).'));
    if (c.badJson) out.push(issue('api', 'major', 'API answer cannot be read', `Says it is JSON but is not: ${what}`, 'Often an error page is sent instead of data. Open the address to see it.'));
  }
  for (const [what, n] of repeats) if (n > 3) out.push(issue('api', 'info', 'Same API call is repeated', `${n} times on one page: ${what}`, 'Load it once and keep the result.'));
  return out;
}

/** Lines such as: GET /api/products -> 200 has price   (header lines apply to all calls below them) */
function parseApiList(text, env = {}) {
  const headers = {}, calls = [];
  const fill = (s, n) => s.replace(/\$([A-Z_][A-Z0-9_]*)/g, (m, name) => { if (env[name] === undefined) throw new Error(`API line ${n} uses ${m}, but this environment variable is not set`); return env[name]; });
  String(text || '').split('\n').forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    let m = line.match(/^header\s+([\w-]+):\s*(.+)$/i);
    if (m) { headers[m[1]] = fill(m[2], i + 1); return; }
    m = line.match(/^(GET|HEAD|POST|PUT|PATCH|DELETE)\s+(\S+)(?:\s+([{[].*[}\]]))?\s*(?:->|=>|→)\s*(\d{3})(?:\s+has\s+(.+))?$/i);
    if (!m) throw new Error(`API line ${i + 1} is not understood: "${line}". Example: GET /api/products -> 200 has price`);
    if (m[3]) try { JSON.parse(m[3]); } catch { throw new Error(`API line ${i + 1}: the data between { } is not valid JSON`); }
    calls.push({ method: m[1].toUpperCase(), target: m[2], body: m[3] && fill(m[3], i + 1), status: Number(m[4]), has: m[5], headers: { ...headers }, line });
  });
  return calls;
}

async function runApiList(request, base, calls) {
  const issues = [];
  let passed = 0;
  for (const c of calls) {
    try {
      const r = await request.fetch(new URL(c.target, base).href, { method: c.method, headers: { ...c.headers, ...(c.body && { 'content-type': 'application/json' }) }, data: c.body, timeout: 20000, maxRedirects: 5 });
      const text = await r.text();
      if (r.status() !== c.status) issues.push(issue('api', r.status() >= 500 ? 'critical' : 'major', 'Your API test failed', `${c.line}: the answer was HTTP ${r.status()}`, TELL));
      else if (c.has && !text.includes(c.has)) issues.push(issue('api', 'major', 'Your API test failed', `${c.line}: the answer does not contain "${c.has}"`, 'Compare the answer with what your app expects.'));
      else passed++;
    } catch (e) { issues.push(issue('api', 'critical', 'Your API test failed', `${c.line}: ${firstLine(e)}`, TELL)); }
  }
  return { issues, passed, total: calls.length };
}

const PLACES = ['/openapi.json', '/swagger.json', '/v3/api-docs', '/api/openapi.json', '/api-docs.json', '/swagger/v1/swagger.json', '/openapi.yaml'];
async function readDescription(request, origin, given) {
  const parse = (text) => { try { const d = YAML.parse(text); return d && typeof d === 'object' && (d.openapi || d.swagger) && d.paths ? d : null; } catch { return null; } };
  if (given) {
    const text = /^https?:/.test(given) ? await (await request.get(given, { timeout: 20000 })).text() : fs.existsSync(given) ? fs.readFileSync(given, 'utf8') : given;
    const doc = parse(text);
    if (!doc) throw new Error('The API description is not a valid OpenAPI or Swagger file');
    return { doc, from: /^https?:/.test(given) ? given : 'your file' };
  }
  for (const p of PLACES) {
    const r = await request.get(origin + p, { timeout: 8000 }).catch(() => null);
    const doc = r?.ok() && parse(await r.text());
    if (doc) return { doc, from: origin + p };
  }
  return null;
}

/** OpenAPI 3.0 has a few words that JSON Schema does not know. */
function toJsonSchema(node) {
  if (Array.isArray(node)) return node.map(toJsonSchema);
  if (!node || typeof node !== 'object') return node;
  const o = Object.fromEntries(Object.entries(node).map(([k, v]) => [k, toJsonSchema(v)]));
  if (o.nullable === true) { delete o.nullable; if (typeof o.type === 'string') { o.type = [o.type, 'null']; if (o.enum) o.enum = [...o.enum, null]; } else return { anyOf: [o, { type: 'null' }] }; }
  for (const k of ['exclusiveMinimum', 'exclusiveMaximum']) if (typeof o[k] === 'boolean') delete o[k];
  if (typeof o.example !== 'undefined') delete o.example;
  return o;
}

/** Calls every reading operation of the description and compares the answer with what is promised. */
async function testDescription(request, origin, { doc, from }, { loggedIn } = {}) {
  const issues = [], add = (sev, title, detail, fix) => issues.push(issue('api', sev, title, detail, fix));
  const follow = (x) => { for (let n = 0; x?.$ref && n < 10; n++) x = x.$ref.replace(/^#\//, '').split('/').reduce((o, k) => o?.[decodeURIComponent(k).replace(/~1/g, '/').replace(/~0/g, '~')], doc); return x; };
  const server = doc.swagger ? `${doc.schemes?.[0] || new URL(origin).protocol.slice(0, -1)}://${doc.host || new URL(origin).host}${doc.basePath || ''}` : doc.servers?.[0]?.url || '/';
  const base = new URL(server.replace(/\{[^}]*\}/g, ''), /^https?:/.test(from) ? from : origin).href.replace(/\/$/, '');
  const ajv = new Ajv({ strict: false, validateFormats: false, allErrors: false, logger: false });
  ajv.addSchema(toJsonSchema({ components: doc.components, definitions: doc.definitions }), 'doc');
  const jobs = [];
  let skipped = 0;
  for (const [route, item] of Object.entries(doc.paths)) {
    const op = item?.get;
    if (!op) continue;
    const params = [...(item.parameters || []), ...(op.parameters || [])].map(follow).filter(Boolean);
    const value = (p) => p.example ?? Object.values(p.examples || {})[0]?.value ?? p.schema?.example ?? p.schema?.default ?? p.default ?? follow(p.schema)?.enum?.[0] ?? p.enum?.[0];
    const needed = params.filter((p) => p.in === 'path' || p.required);
    const build = (fallback) => {
      const query = new URLSearchParams(), headers = {};
      let url = route;
      for (const p of needed) {
        const v = p.in === 'path' && fallback !== undefined ? fallback : value(p);
        if (v === undefined) return null;
        if (p.in === 'path') url = url.replace(`{${p.name}}`, encodeURIComponent(v)); else if (p.in === 'query') query.set(p.name, v); else if (p.in === 'header') headers[p.name] = String(v);
      }
      return { url: base + url + (`${query}` ? `?${query}` : ''), headers };
    };
    const secured = (op.security || doc.security || []).some((s) => Object.keys(s).length);
    const normal = build(), odd = needed.some((p) => p.in === 'path') && build('0');
    if (normal) jobs.push({ route, op, secured, ...normal }); else skipped++;
    if (odd) jobs.push({ route, op, secured, odd: true, ...odd });
  }
  await pool(jobs.slice(0, 150), 4, async (j) => {
    const r = await request.get(j.url, { headers: j.headers, timeout: 20000 }).catch((e) => ({ failed: firstLine(e) }));
    const what = `GET ${j.route}`;
    if (r.failed) return add('critical', 'API does not answer', `${what}: ${r.failed}`, TELL);
    const status = r.status(), answers = j.op.responses || {};
    if (j.odd) { if (status >= 500) add('major', 'API breaks on an unknown id', `${j.url} gives HTTP ${status}`, 'Answer with 404 when the record does not exist.'); return; }
    if (status >= 500) return add('critical', 'API gives a server error', `${what}: HTTP ${status}`, TELL);
    if (j.secured && !loggedIn && status < 300) return add('critical', 'API gives data without a login', `${what} should need a login, but answers with HTTP ${status}`, 'Check the login on the server for every call, not only in the app.');
    if (j.secured && !loggedIn && (status === 401 || status === 403)) return;
    const answer = follow(answers[status] || answers[`${String(status)[0]}XX`] || answers.default);
    if (!answer) return add('minor', 'API answer is not in its description', `${what}: HTTP ${status}`, 'Add this answer to the description, or correct the API.');
    const schema = doc.swagger ? answer.schema : Object.entries(answer.content || {}).find(([t]) => /json/.test(t))?.[1]?.schema;
    if (!schema || status >= 300) return;
    let body;
    try { body = JSON.parse(await r.text()); } catch { return add('major', 'API answer cannot be read', `${what} promises JSON, but sends something else`, 'Send application/json.'); }
    const check = ajv.compile(JSON.parse(JSON.stringify(toJsonSchema(schema)).replace(/"\$ref":"#\//g, '"$ref":"doc#/')));
    if (!check(body)) { const e = check.errors[0]; add('major', 'API answer does not match its description', `${what}: ${e.instancePath || 'the answer'} ${e.message}`, 'Correct the API or its description. Apps that rely on it will fail.'); }
  });
  return { issues, tested: jobs.length, skipped, from };
}

module.exports = { gradeCalls, parseApiList, runApiList, readDescription, testDescription };
