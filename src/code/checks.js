// Checks on the source code of a project. They only read files. Only ownTests() runs programs of the project.
const fs = require('fs');
const path = require('path');
const yaml = require('yaml');
const { issue, some, pool, firstLine, inTime } = require('../util');
const { findSecrets } = require('../secrets');
const { atLeast } = require('../web/libraries');
const { excerpt } = require('../proof');
const { start } = require('./files');

const SAMPLE = /(^|\/)(_*fixtures?_*|test-?data|samples?|snapshots?|mocks?)(\/|$)/i; // broken on purpose, to test something
const TEST = /(^|\/)(tests?|specs?|__tests__|e2e|cypress)\/|[._-](test|spec)\.[a-z]+$|(^|\/)test_[^/]*\.py$|_test\.(go|py|dart|rb)$|(Test|Tests|Spec)\.(java|kt|cs|swift|scala|php)$/i;
const CODE = /\.(jsx?|tsx?|mjs|cjs|vue|svelte|py|rb|php|java|kt|kts|swift|m|mm|go|rs|cs|dart|scala|c|h|cc|cpp|hpp|sh)$/i;
const lineOf = (text, at) => text.slice(0, at).split('\n').length;
/** The proof of something that a command shows. */
const run = (command, see, more) => ({ did: ['Open a terminal in the folder of the project', `Run: ${command}`], see, ...more });
/** Places in files: [{ f: file, line }]. One piece of code for each file, only with these lines. */
function marked(places) {
  const by = new Map();
  for (const x of places) by.set(x.f, [...(by.get(x.f) || []), x.line]);
  return [...by].slice(0, 4).map(([f, lines]) => { const text = f.text(); return { name: f.name, lines: lines.slice(0, 8).flatMap((n) => excerpt(f.name, text, n, { around: 0 }).lines) }; });
}

// ---- broken files ----
/** JSON with comments and trailing commas, as many settings files allow it. Texts stay as they are. */
const relaxed = (t) => t.replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m, s) => s || '').replace(/("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g, (m, s) => s || '');
const STRICT = /(^|\/)(package(-lock)?|composer|manifest|vercel|firebase)\.json$/;
/** The place where a JSON text stops making sense. The messages of Node.js do not always name it. */
function brokenAt(text) {
  const wrong = (n) => { try { JSON.parse(text.slice(0, n)); return false; } catch (e) { const at = e.message.match(/position (\d+)/); return at ? Number(at[1]) < n : !/end of JSON/.test(e.message); } };
  let low = 0, high = text.length;
  while (high - low > 1) { const middle = (low + high) >> 1; if (wrong(middle)) high = middle; else low = middle; }
  return high - 1;
}
function readJson(f, strict) {
  const text = f.text();
  if (!text.trim()) return f.size ? '' : 'The file is empty';
  try { JSON.parse(text); return ''; } catch (e) {
    if (!strict) try { JSON.parse(relaxed(text)); return ''; } catch { /* really broken */ }
    return `line ${lineOf(text, brokenAt(text))}: ${e.message.replace(/ in JSON at position.*| \(line .*|, "?[\s\S]*is not valid JSON/, '')}`;
  }
}
function readYaml(f) {
  if (/\{\{|\{%|<%/.test(f.text())) return ''; // a template, not yet a YAML file
  const e = yaml.parseAllDocuments(f.text(), { logLevel: 'silent' }).flatMap?.((d) => d.errors)[0];
  return e ? `line ${e.linePos?.[0].line}: ${firstLine(e).replace(/ at line .*/, '')}` : '';
}
const PYTHON = `import ast,sys,warnings
warnings.simplefilter('ignore')
for f in sys.stdin.read().split('\\0'):
    try: ast.parse(open(f,'rb').read(), f)
    except (SyntaxError, ValueError) as e: print(f"{f}\\t{getattr(e,'lineno',None) or 1}\\t{getattr(e,'msg',e)}")`;
// Every program here only reads the file and does not run it.
const READERS = [
  [/\.(js|mjs|cjs)$/, process.execPath, ['--check'], (o) => (/outside a module|only valid in async|Unexpected token 'export'|import\.meta/.test(o) ? '' : `line ${o.match(/:(\d+)\r?\n/)?.[1]}: ${o.match(/^\w*Error: (.*)/m)?.[1]}`)],
  [/\.sh$/, 'bash', ['-n'], (o) => o.match(/line \d+: .*/)?.[0]],
  [/\.php$/, 'php', ['-n', '-l'], (o) => { const m = o.match(/(?:Parse|Fatal) error: +(.*?) in .* on line (\d+)/); return m && `line ${m[2]}: ${m[1]}`; }],
  [/\.rb$/, 'ruby', ['-c'], (o) => o.match(/:(\d+): (.*)/)?.slice(1).join(': ').replace(/^/, 'line ')],
  [/\.go$/, 'gofmt', ['-l', '-e'], (o) => o.match(/:(\d+):\d+: (.*)/)?.slice(1).join(': ').replace(/^/, 'line ')],
];
async function brokenFiles(p) {
  const files = p.files.filter((f) => !SAMPLE.test(f.name) && f.size < 1e6), bad = [], unread = new Set(), merge = [], add = (f, wrong, command) => bad.push({ me: `${f.name}: ${wrong}`, f, wrong, command });
  // A program that loads a JSON file refuses comments and extra commas in it.
  const loaded = new Set(p.files.filter((f) => CODE.test(f.name)).flatMap((f) => [...f.text().matchAll(/(?:\brequire\(|\bimport\(|\bfrom\s|\bimport\s)\s*['"][^'"\n]*?([\w.-]+\.json)['"]/g)].map((m) => m[1])));
  for (const f of files) {
    const text = /\.(json|ya?ml)$/.test(f.name) || CODE.test(f.name) || /\.(html|css|scss|less|xml|md)$/.test(f.name) ? f.text() : '';
    if (/^<{7} .*$[\s\S]*^={7}$[\s\S]*^>{7} /m.test(text)) { merge.push(f); continue; }
    const wrong = /\.json$/.test(f.name) ? readJson(f, STRICT.test(f.name) || loaded.has(path.basename(f.name))) : /\.ya?ml$/.test(f.name) ? readYaml(f) : '';
    if (wrong) add(f, wrong, /\.json$/.test(f.name) && `node -p "JSON.parse(fs.readFileSync('${f.name}'))"`);
  }
  // Some projects translate their JavaScript first, so Node.js cannot judge files that it does not understand.
  const pkg = p.json('package.json'), translated = /"(@babel\/|react|preact|flow-bin|vue|svelte|typescript|vite|webpack|esbuild|next|expo)/.test(JSON.stringify({ ...pkg?.dependencies, ...pkg?.devDependencies }));
  const jobs = files.flatMap((f) => READERS.filter(([re]) => re.test(f.name) && !merge.includes(f) && !/\.min\.js$/.test(f.name)).map((r) => [f, r])).slice(0, 1500);
  await pool(jobs, 6, async ([f, [re, program, args, read]]) => {
    if (unread.has(program)) return;
    const r = await start(program, [...args, path.join(p.dir, f.name)], { timeout: 20000, env: { NODE_OPTIONS: '' } });
    if (r.missing) { unread.add(program); return; }
    const text = r.code || (program === 'gofmt' && /:\d+:\d+: /.test(r.out)) ? read(r.out) : '';
    if (text && !(program === process.execPath && translated)) add(f, text, `${program === process.execPath ? 'node' : program} ${args.join(' ')} '${f.name}'`);
  });
  const python = files.filter((f) => /\.py$/.test(f.name) && !merge.includes(f));
  if (python.length) {
    const r = await start('python3', ['-I', '-c', PYTHON], { cwd: p.dir, input: python.map((f) => path.join(p.dir, f.name)).join('\0'), env: { PYTHONIOENCODING: 'utf-8' } });
    if (r.missing) unread.add('python3'); else for (const l of r.out.split('\n').filter((x) => x.includes('\t'))) { const [file, line, text] = l.split('\t'), f = python.find((x) => path.join(p.dir, x.name) === file); if (f) add(f, `line ${line}: ${text}`, `python3 -m py_compile '${f.name}'`); }
  }
  bad.sort((a, b) => (a.me < b.me ? -1 : 1));
  p.unread = [...unread];
  p.checked = files.filter((f) => /\.(json|ya?ml|py)$/.test(f.name) || READERS.some(([re]) => re.test(f.name))).length;
  if (!p.checked) return null;
  return [
    ...(merge.length ? [issue('syntax', 'critical', 'Unfinished merge', `Both versions of the same lines are still in ${some(merge.map((f) => f.name))}`, 'Open the files, choose the right lines and delete the marks <<<<<<<, ======= and >>>>>>>.', { code: merge.slice(0, 4).map((f) => excerpt(f.name, f.text(), lineOf(f.text(), f.text().search(/^<{7} /m)), { around: 6 })) })] : []),
    ...(bad.length ? [issue('syntax', 'major', 'Files that cannot be read', some(bad.map((b) => b.me), 6), 'Correct the named lines. The program stops when it reaches such a file.', { ...(bad[0].command && run(bad[0].command, `It stops with "${bad[0].wrong}"`)), code: bad.slice(0, 4).map((b) => excerpt(b.f.name, b.f.text(), Number(b.wrong.match(/^line (\d+)/)?.[1] || 1))) })] : []),
  ];
}

// ---- outside libraries ----
/** name -> Set of versions, from the lock files of npm, Yarn and pnpm. Also remembers what is only used while developing. */
function lockedLibraries(p) {
  const list = new Map(), used = new Set(), add = (name, version, dev) => { if (!name || !/^\d+\.\d+/.test(version || '')) return; list.set(name, (list.get(name) || new Set()).add(version)); if (!dev) used.add(name); };
  const locks = p.files.filter((f) => /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml)$/.test(f.name) && !SAMPLE.test(f.name));
  for (const f of locks) {
    const text = f.size > 2e6 ? fs.readFileSync(path.join(p.dir, f.name), 'utf8') : f.text();
    try {
      if (/\.json$/.test(f.name)) {
        const j = JSON.parse(text), old = (deps) => { for (const [n, d] of Object.entries(deps || {})) { add(n, d.version, d.dev); old(d.dependencies); } };
        if (j.packages) for (const [k, d] of Object.entries(j.packages)) { if (k.includes('node_modules/') && !d.link) add(d.name || k.split('node_modules/').pop(), d.version, d.dev); } else old(j.dependencies);
      } else if (/yarn\.lock$/.test(f.name)) {
        for (const m of text.matchAll(/^"?((?:@[^@/\s"]+\/)?[^@\s"]+)@[^\n]*:\n(?:  [^\n]*\n)*?  version:? "?([^"\n]+)"?/gm)) add(m[1], m[2]);
      } else for (const k of Object.keys(yaml.parse(text).packages || {})) { const m = k.match(/^\/?((?:@[^@/]+\/)?[^@/(]+)[@/](\d[^(_]*)/); if (m) add(m[1], m[2]); }
    } catch { /* a broken lock file is reported as a broken file */ }
  }
  return { list, used, locks };
}
/** How a library came into the project: the libraries that brought each other in, first the one that stands in package.json. Read from the lock file of npm. */
function wayTo(p, name, locks) {
  for (const f of locks.filter((f) => /\.json$/.test(f.name))) {
    const j = JSON.parse(f.size > 2e6 ? fs.readFileSync(path.join(p.dir, f.name), 'utf8') : f.text()), users = new Map(), version = new Map(), home = f.name.replace(/[^/]*$/, 'package.json'), pkg = p.json(home) || {}, direct = { ...pkg.dependencies, ...pkg.devDependencies, ...pkg.optionalDependencies };
    const known = (n, d, needs) => { if (!version.has(n)) version.set(n, d.version); for (const k of Object.keys(needs || {})) users.set(k, [...(users.get(k) || []), n]); }, old = (deps) => { for (const [n, d] of Object.entries(deps || {})) { known(n, d, d.requires); old(d.dependencies); } };
    if (j.packages) for (const [k, d] of Object.entries(j.packages)) { if (k.includes('node_modules/')) known(d.name || k.split('node_modules/').pop(), d, { ...d.dependencies, ...d.optionalDependencies }); } else old(j.dependencies);
    if (!version.has(name)) continue;
    const seen = new Set([name]);
    for (let ways = [[name]]; ways.length; ways = ways.flatMap((w) => (users.get(w[0]) || []).filter((n) => !seen.has(n) && seen.add(n)).map((n) => [n, ...w]))) {
      const way = ways.find((w) => direct[w[0]]);
      if (way) return { way: way.map((n) => `${n} ${version.get(n) || ''}`.trim()), code: excerpt(home, p.get(home).text(), `"${way[0]}"`, { around: 1 }) };
    }
  }
  return {};
}
/** Is this version inside a range such as ">=1.0.0 <1.2.3 || =2.0.0"? */
const inRange = (version, range) => range.split('||').some((part) => part.replace(/([<>=]+)\s+/g, '$1').trim().split(/\s+/).every((c) => {
  const [, op, v] = c.match(/^([<>]?=?)(.*)$/);
  if (v === '*' || v === '') return true;
  return { '<': !atLeast(version, v), '<=': atLeast(v, version), '>': !atLeast(v, version), '>=': atLeast(version, v) }[op] ?? (atLeast(version, v) && atLeast(v, version));
}));
async function libraries(p, get = fetch) {
  const { list, used, locks } = lockedLibraries(p);
  if (!locks.length) return null;
  p.libraries = list.size;
  const names = [...list.keys()], found = {};
  for (let i = 0; i < names.length; i += 500) {
    const body = JSON.stringify(Object.fromEntries(names.slice(i, i + 500).map((n) => [n, [...list.get(n)]])));
    Object.assign(found, await inTime(30000, async (signal) => {
      const r = await get('https://registry.npmjs.org/-/npm/v1/security/advisories/bulk', { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal });
      if (!r.ok) throw new Error(`The npm service answered with status ${r.status}`);
      return r.json();
    }));
  }
  const rank = ['low', 'moderate', 'high', 'critical'], out = [];
  for (const [name, all] of Object.entries(found)) {
    const mine = [...(list.get(name) || [])], holes = all.filter((h) => mine.some((v) => inRange(v, h.vulnerable_versions)));
    if (!holes.length) continue;
    const worst = rank[Math.max(...holes.map((h) => rank.indexOf(h.severity)))], live = used.has(name);
    const upper = holes.map((h) => h.vulnerable_versions.match(/<([\d.]+\S*)\s*$/)?.[1]), safe = upper.every(Boolean) && upper.sort((a, b) => (atLeast(a, b) ? -1 : 1))[0];
    out.push({ order: rank.indexOf(worst) + (live ? 10 : 0), name, holes, mine, i: issue('dependencies', live ? { critical: 'critical', high: 'major' }[worst] || 'minor' : 'minor', `Library with known security holes: ${name}`, `Version ${mine.join(', ')}. ${some([...new Set(holes.map((h) => h.title))], 2)}${live ? '' : '. Only used while developing'}`, safe ? `Update ${name} to ${safe} or newer. "npm audit fix" often does this.` : `Look for a newer version of ${name} or replace it.`) });
  }
  const why = /pnpm/.test(locks[0].name) ? 'pnpm why' : /yarn/.test(locks[0].name) ? 'yarn why' : 'npm ls';
  return out.sort((a, b) => b.order - a.order).map((x) => {
    const { way, code } = wayTo(p, x.name, locks);
    return { ...x.i, proof: run(`${why} ${x.name}`, `The project uses ${x.name} ${x.mine.join(', ')}`, { code, log: [['Comes in through', way?.length > 1 && way.join(' > ')], ['Known security holes', [...new Map(x.holes.map((h) => [h.title, h])).values()].slice(0, 5).map((h) => `${h.title} (${h.severity}), in versions ${h.vulnerable_versions}${h.url ? `\n${h.url}` : ''}`).join('\n')]] }) };
  });
}

// ---- secrets ----
const PRIVATE = /(^|\/)(\.env(\.(local|production|prod|live))?|id_(rsa|dsa|ecdsa|ed25519)|[^/]+\.(p12|pfx|keystore|jks|mobileprovision)|\.npmrc|\.pypirc|\.netrc|\.htpasswd|credentials\.json|service-?account[^/]*\.json)$/i;
function secretsIn(p) {
  const out = [], shut = [];
  for (const f of p.files) {
    if (PRIVATE.test(f.name) && !/debug\.keystore$/.test(f.name) && (!/\.npmrc$/.test(f.name) || /_(authToken|password|auth)\s*=\s*[^\s$]/.test(f.text())) && !(TEST.test(f.name) || SAMPLE.test(f.name))) shut.push(f.name);
    if (/(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|go\.sum)$/.test(f.name)) continue;
    // Keys in tests are usually invented. They are worth a look, but no alarm.
    for (const i of findSecrets('secrets', f.text(), f.name)) out.push(TEST.test(f.name) || SAMPLE.test(f.name) ? { ...i, severity: 'info', title: `${i.title} (in test files)`, fix: 'Make sure that this key is invented.' } : i);
  }
  if (shut.length) out.push(issue('secrets', 'major', 'Private files in the project', `${some(shut)}${p.git ? '' : '. If you use Git, make sure it ignores them'}`, 'Take them out of the project, add them to .gitignore and replace the keys inside.', { log: [['Files', shut.slice(0, 12).join('\n')], ['Take them out of Git', p.git && shut.slice(0, 12).map((n) => `git rm --cached '${n}'`).join('\n')]] }));
  return out;
}

// ---- care of the project ----
function upkeep(p) {
  const out = [], add = (severity, title, detail, fix, proof) => out.push(issue('upkeep', severity, title, detail, fix, proof)), tests = p.files.filter((f) => TEST.test(f.name) && CODE.test(f.name)), own = p.files.filter((f) => CODE.test(f.name) && !/\.min\.js$/.test(f.name)), pkg = p.json('package.json');
  const every = (files, re) => files.flatMap((f) => [...f.text().matchAll(re)].map((m) => ({ f, line: lineOf(f.text(), m.index + m[0].search(/\S/)) }))), first = (list) => some([...new Map(list.map((x) => [x.f, x])).values()].sort((a, b) => list.indexOf(a) - list.indexOf(b)).map((x) => `${x.f.name} line ${list.find((y) => y.f === x.f).line}`)), searched = (text) => ({ log: [['Searched for', text]] });
  const only = every(tests, /^\s*(?:(?:describe|it|test|context|suite)\.only|fdescribe|fit)\s*\(/gm), stops = every(own.filter((f) => !TEST.test(f.name)), /^\s*(?:debugger\s*;?|binding\.pry|breakpoint\(\)|(?:import pdb; ?)?pdb\.set_trace\(\))\s*$/gm), notes = every(own, /(?:\/\/|#|\*|<!--)\s*(TODO|FIXME|HACK|XXX)\b/g);
  const skipped = every(tests, /^\s*(?:(?:describe|it|test)\.skip|xit|xdescribe|xtest)\s*\(|@(?:pytest\.mark\.skip|unittest\.skip|Ignore|Disabled)\b|\bt\.Skip\(/gm);
  if (only.length) add('major', 'Most tests are switched off by accident', `".only" in ${first(only)}`, 'Remove ".only", otherwise all other tests are silently left out.', { code: marked(only) });
  if (own.length >= 5 && !tests.length) add('minor', 'The project has no tests of its own', `${own.length} program files`, 'Start with one test for the part that would hurt most if it broke.', searched('Files in folders such as test, tests, spec or __tests__, and files such as name.test.js, name_test.go, test_name.py or NameTest.java'));
  if (skipped.length) add('info', 'Tests are switched off', `${skipped.length} found`, 'Repair them or delete them.', { code: marked(skipped) });
  if (stops.length) add('minor', 'Stop marks for debugging were forgotten', first(stops), 'Remove them. They stop the program while people use it.', { code: marked(stops) });
  if (!p.has(/^(docs\/)?readme(\.\w+)?$/i)) add('minor', 'No instructions for new developers', 'There is no README file.', 'Write down how to start, test and publish the project.', searched('README, README.md and docs/README.md'));
  if (pkg && Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).length && !p.has(/(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?)$/)) add('minor', 'Versions of libraries are not fixed', 'There is no lock file.', 'Run "npm install" and keep package-lock.json in the project. Otherwise every computer gets other versions.', { code: excerpt('package.json', p.get('package.json').text(), pkg.dependencies && Object.keys(pkg.dependencies).length ? '"dependencies"' : '"devDependencies"', { around: 4 }), ...searched('package-lock.json, npm-shrinkwrap.json, yarn.lock, pnpm-lock.yaml, bun.lock') });
  if (own.length >= 5 && !p.has(/^(\.github\/workflows\/|\.gitlab-ci\.yml|\.circleci\/|Jenkinsfile|azure-pipelines\.yml|bitbucket-pipelines\.yml|\.travis\.yml)/)) add('info', 'Tests do not run by themselves after a change', 'No settings for GitHub Actions, GitLab CI or similar were found.', 'Let a service run the tests after every change.', searched('.github/workflows, .gitlab-ci.yml, .circleci, Jenkinsfile, azure-pipelines.yml, bitbucket-pipelines.yml, .travis.yml'));
  const made = p.git ? [...new Set(p.files.map((f) => f.name.match(/^(?:.*?\/)?(?:node_modules|__pycache__|\.gradle|DerivedData)(?=\/)/)?.[0]).filter(Boolean))] : [];
  if (made.length) add('minor', 'Generated files are kept in Git', some(made), 'Add them to .gitignore. Every computer can make them again.', { log: [['Take them out of Git', made.slice(0, 8).map((n) => `git rm -r --cached '${n}'`).join('\n')]] });
  const heavy = p.files.filter((f) => f.size > 2e7);
  if (heavy.length) add('info', 'Very large files', some(heavy.map((f) => `${f.name} (${Math.round(f.size / 1e6)} MB)`)), 'Keep them outside the project, for example with Git LFS.', { log: [['Files', heavy.slice(0, 12).map((f) => `${Math.round(f.size / 1e6)} MB: ${f.name}`).join('\n')]] });
  if (notes.length) add('info', 'Notes for later', `${notes.length} times TODO or FIXME in ${some([...new Set(notes.map((x) => x.f.name))])}`, 'Look through them before the next release.', { code: marked(notes) });
  p.tests = tests.length;
  return out;
}

// ---- the project's own tests ----
function ownPrograms(p) {
  const pkg = p.json('package.json'), scripts = pkg?.scripts || {}, list = [], needs = Object.keys({ ...pkg?.dependencies, ...pkg?.devDependencies }).length > 0, installed = fs.existsSync(path.join(p.dir, 'node_modules')), tool = p.has(/^pnpm-lock\.yaml$/) ? 'pnpm' : p.has(/^yarn\.lock$/) ? 'yarn' : 'npm';
  const add = (name, severity, program, args, before) => list.push({ name, severity, program, args, before }), first = needs && !installed ? `Run "${tool} install" in the project first` : '';
  if (scripts.test && !/no test specified/.test(scripts.test)) add('Tests', 'critical', tool, ['test'], first);
  const tsc = path.join(p.dir, 'node_modules', '.bin', 'tsc');
  if (p.has(/^tsconfig\.json$/) && fs.existsSync(tsc)) add('Types', 'major', tsc, ['--noEmit']);
  if (scripts.lint) add('Code rules', 'minor', tool, ['run', 'lint'], first);
  if (p.has(/(^|\/)(test_[^/]*|[^/]*_test)\.py$/)) add('Python tests', 'critical', 'python3', ['-m', 'pytest', '-q']);
  if (p.has(/^gradlew$/)) add('Gradle tests', 'critical', path.join(p.dir, 'gradlew'), ['test', '--console=plain']);
  else if (p.has(/^pom\.xml$/)) add('Maven tests', 'critical', 'mvn', ['-B', '-q', 'test']);
  if (p.has(/^go\.mod$/)) add('Go tests', 'critical', 'go', ['test', './...']);
  if (p.has(/^Cargo\.toml$/)) add('Rust tests', 'critical', 'cargo', ['test', '--quiet']);
  if (p.has(/^phpunit\.xml(\.dist)?$/)) add('PHP tests', 'critical', path.join(p.dir, 'vendor/bin/phpunit'), []);
  if (p.has(/^spec\/.*_spec\.rb$/)) add('Ruby tests', 'critical', 'bundle', ['exec', 'rspec']);
  if (p.has(/\.(sln|csproj)$/)) add('.NET tests', 'critical', 'dotnet', ['test', '--nologo']);
  if (p.has(/^pubspec\.yaml$/)) add('Flutter tests', 'critical', /flutter:/.test(p.get('pubspec.yaml').text()) ? 'flutter' : 'dart', ['test']);
  return list;
}
const FAILED = /^(not ok|✖|✕|×|●|FAIL|FAILED|E  |--- FAIL|error|.*\berror TS\d+|\w*Error:)/i;
/** What a test program printed around the first test that failed. Without one: its last lines. */
function printed(p, command, out) {
  const all = out.split(p.dir + path.sep).join('').split(/\r?\n/), list = all.findIndex((l) => /failing tests:$/.test(l)); // the list at the end says more than the first place
  const at = all.findIndex((l, i) => i > list && FAILED.test(l.trim())), from = at < 0 ? Math.max(0, all.length - 12) : Math.max(0, at - (/^E  /.test(all[at]) ? 6 : 1)); // pytest prints the lines of the test before the reason
  return { name: `Output of "${command}"`, lines: all.slice(from, from + 14).map((l, i) => ['', l.replace(/\t/g, '  ').slice(0, 150), ...(from + i === at ? [1] : [])]) };
}
/** The numbers that test programs print at the end, such as "3 failed, 10 passed". */
function counts(out) {
  const last = (re) => { const m = [...out.matchAll(re)].at(-1); return m ? Number(m[1]) : undefined; };
  const passed = last(/(?:^|[^\w])(?:# |ℹ )?pass(?:ing|ed)? (\d+)\s*$/gm) ?? last(/(\d+) (?:tests? )?pass(?:ed|ing)\b/g), failed = last(/(?:^|[^\w])(?:# |ℹ )?fail(?:ed|ing|ures)? (\d+)\s*$/gm) ?? last(/(\d+) (?:tests? )?fail(?:ed|ing|ures)\b/g);
  const cover = last(/^\W*all files\s*\|\s*([\d.]+)/gim) ?? last(/^TOTAL\s.*?(\d+)%/gm) ?? last(/^coverage: ([\d.]+)% of statements/gm);
  return { passed, failed, cover };
}
async function ownTests(p, outDir, tell, { single, limit = 600000 } = {}) {
  const list = ownPrograms(p), out = [], notes = [];
  if (!list.length) return null;
  p.runs = [];
  for (const t of list) {
    if (t.before) { out.push(issue('owntests', 'info', `${t.name} could not run`, t.before, '', run(t.before.match(/"(.*?)"/)[1]))); continue; }
    tell(`Running: ${t.name}`);
    const command = [path.basename(t.program), ...t.args].join(' '), go = () => start(t.program, t.args, { cwd: p.dir, timeout: limit, env: { CI: '1', NODE_TEST_CONTEXT: undefined, FORCE_COLOR: '0' } });
    const began = Date.now(), r = await go(), c = counts(r.out), ms = Date.now() - began;
    const absent = r.missing || (r.code && /No module named pytest|command not found|not recognized as/.test(r.out)), none = r.code === 5 && /pytest/.test(t.args.join(' '));
    if (absent || none) { out.push(issue('owntests', 'info', `${t.name} could not run`, none ? 'No tests were found in the files' : `"${path.basename(t.args.includes('pytest') ? 'pytest' : t.program)}" is not installed on this computer`, '')); continue; }
    const file = `own-tests-${p.runs.length + 1}.txt`;
    fs.writeFileSync(path.join(outDir, file), r.out);
    // Tests can fail by chance, so failed ones get a second run. Types and code rules give the same answer every time.
    let again;
    if (r.code && !r.late && t.severity === 'critical' && !single && ms < 300000) { tell(`Second run: ${t.name}`); const x = await go(); again = x.code === 0 && !x.late ? 'passed' : 'failed'; }
    p.runs.push({ name: t.name, command, ok: r.code === 0 && !r.late, ms, ...c, file, ...(again && { again }) });
    notes.push(`${t.name}: ${r.late ? 'stopped after 10 minutes' : r.code === 0 ? `passed${c.passed ? ` (${c.passed})` : ''}` : `failed${c.failed ? ` (${c.failed})` : ''}${again === 'passed' ? ', but passed in a second run' : ''}`}${c.cover === undefined ? '' : `, ${c.cover}% of the code is covered`}`);
    if (r.late) out.push(issue('owntests', 'major', `${t.name} do not come to an end`, 'Stopped after 10 minutes', 'Look for a test that waits for something.', run(command, 'It was still running after 10 minutes', { code: printed(p, command, r.out) })));
    else if (r.code) out.push({ ...issue('owntests', t.severity, { Tests: 'The project\'s own tests fail', Types: 'The types do not fit together', 'Code rules': 'The project breaks its own code rules' }[t.name] || `${t.name} fail`, `${c.failed ? `${c.failed} failed${c.passed ? `, ${c.passed} passed` : ''}. ` : ''}${r.out.split('\n').map((l) => l.trim().replace(/ \([\d.]+ ?ms\)$/, '')).filter((l) => !/^\S+ failing tests:$/.test(l) && FAILED.test(l)).filter((l, i, all) => all.indexOf(l) === i).slice(0, 3).join(' · ')}`, `Run "${command}" in the project. The full output is in ${file}.`, run(command, c.failed ? `${c.failed} failed${c.passed ? `, ${c.passed} passed` : ''}` : 'It ends with an error', { code: printed(p, command, r.out) })), ...(again && { [again === 'passed' ? 'once' : 'twice']: true }) });
  }
  if (!p.runs.length) { p.whyNot = out.map((i) => `${i.title}: ${i.detail}`).join('. '); return null; }
  p.runNote = notes.join('. ');
  return out;
}
module.exports = { brokenFiles, libraries, secretsIn, upkeep, ownTests, counts, inRange, lockedLibraries };
