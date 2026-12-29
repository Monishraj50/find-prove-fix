#!/usr/bin/env node
// The same tests without the dashboard, for the command line and for automatic checks.
const fs = require('fs');
const path = require('path');
const { parseArgs } = require('util');
const { GROUPS, METHODS } = require('./src/methods');
const { TESTS, kindOf, withHome } = require('./src/run');
const { readFine } = require('./src/finish');
const { LEVELS, verdict } = require('./src/verdict');
const { firstLine } = require('./src/util');

const HELP = `Usage: node cli.js <website, API, app file or project folder> [settings]

  node cli.js https://example.com
  node cli.js my-app.apk --phone
  node cli.js ./my-project

What to test
  --quick                 only the fast tests
  --only a,b   --skip a,b choose tests by name. --list shows all names
  --once                  look only once. Faster, but problems that came up by chance count too
  --authorized            I may test this target. Adds load, stress and the security scan for a
                          website, and the project's own tests for source code
Website, or app on a phone
  --login file            steps to log in first. For a website, several logins such as
                          "login: Anna" and "login: Bert" also show whether one account can
                          open the data of another
  --journeys file         your own user journeys, in plain English
  --personas a,b          who tries the journeys: newcomer, impatient, older, blind, careless,
                          abroad. Without this, all of them. Use a test copy of your product,
                          because every person really does the steps
  --own-personas file     your own personas, such as: Rosa: phone, large text, slow connection
Website
  --pages 20              at most this many pages
  --screens a,b           desktop, tablet, mobile, small, sideways
  --browsers a,b          firefox, webkit (the engine of Safari)
  --api file              your own API tests, such as: GET /api/products -> 200 has price
  --openapi address       the description of the API, if it is not found by itself. An address
                          without web pages is tested as an API
  --users 10 --seconds 5  size of the load test     --max-users 80  end of the stress test
App
  --phone[=serial]        also test on the connected Android phone or emulator
  --minutes 15            at most this long for trying every screen on the phone
  --replace               the app is already on the phone: remove it and its data first
Result
  --out folder            where to save the report
  --pdf   --one-file      also as PDF, also as one HTML file with all pictures inside
  --fine file             what was marked as fine in the dashboard. Copy the file fine.json
                          from the folder reports into your project, to use it elsewhere
  --new-look              the pictures of this run are the new standard for the next one
  --name shop             the name of the product. Tests with the same name are compared, also
                          when each of them had another address
  --seed 7                repeat the random tests of an earlier run
When it is part of an automatic check
  --fail-on major         the level from which on a problem counts: critical (normal), major,
                          minor, never
  --only-new              only problems count that the last test did not have. The first test
                          has nothing to compare with, so it lets everything pass

Ends with 0 when all is well, 2 when there are problems that count, 1 when a test could not run.`;

const text = { type: 'string' }, yes = { type: 'boolean' };
const OPTIONS = { quick: yes, once: yes, fine: text, 'new-look': yes, name: text, 'only-new': yes, only: text, skip: text, authorized: yes, pages: text, screens: text, browsers: text, login: text, journeys: text, personas: text, 'own-personas': text, api: text, openapi: text, users: text, seconds: text, 'max-users': text, phone: text, minutes: text, replace: yes, out: text, pdf: yes, 'one-file': yes, 'fail-on': text, seed: text, list: yes, help: { ...yes, short: 'h' } };
const stop = (message) => { console.error(message); process.exit(1); };

(async () => {
  // "--phone" alone means the only connected phone.
  const { values: v, positionals } = parseArgs({ args: process.argv.slice(2).map((a) => (a === '--phone' ? '--phone=true' : a)), options: OPTIONS, allowPositionals: true });
  if (v.list) { for (const [kind, name] of [['web', 'Website'], ['android', 'Android app'], ['ios', 'iPhone app'], ['code', 'Source code']]) console.log(`${name}\n${METHODS[kind].map((m) => `  ${m.id.padEnd(15)}${m.name}: ${m.about}`).join('\n')}\n`); return; }
  if (v.help || !positionals.length) { console.log(HELP); process.exitCode = v.help ? 0 : 1; return; }
  if (positionals.length > 1) stop(`Only one target at a time. Not understood: ${positionals.slice(1).join(' ')}`);
  const failOn = v['fail-on'] || 'critical';
  if (![...LEVELS, 'never'].includes(failOn)) stop(`--fail-on must be one of: ${[...LEVELS, 'never'].join(', ')}`);

  const list = (s) => s?.split(',').map((x) => x.trim()).filter(Boolean);
  const read = (file, option) => { if (!file) return undefined; try { return fs.readFileSync(withHome(file), 'utf8'); } catch { return stop(`The file for --${option} cannot be read: ${file}`); } };
  if (v['only-new'] && (list(v.skip)?.includes('regression') || (v.only && !list(v.only).includes('regression')))) stop('--only-new needs the test "regression". Add it to --only, or take it out of --skip');
  const [target] = positionals, kind = kindOf(target), where = kind === 'web' ? target : withHome(target), stopping = new AbortController();
  const opts = {
    quick: v.quick, again: !v.once, fine: v.fine && path.resolve(withHome(v.fine)), newLook: v['new-look'], product: v.name?.trim().slice(0, 80), authorized: v.authorized, only: list(v.only), skip: list(v.skip), maxPages: v.pages, devices: list(v.screens), browsers: list(v.browsers), seed: v.seed, openapi: v.openapi, phone: v.phone, minutes: v.minutes, replace: v.replace,
    login: read(v.login, 'login'), flows: read(v.journeys, 'journeys'), personas: list(v.personas), ownPersonas: read(v['own-personas'], 'own-personas'), api: read(v.api, 'api'), load: { users: v.users, seconds: v.seconds }, stress: { maxUsers: v['max-users'] }, env: process.env, outDir: v.out && path.resolve(withHome(v.out)), signal: stopping.signal,
  };
  if (opts.fine && !fs.existsSync(opts.fine)) stop(`The file for --fine cannot be read: ${v.fine}`);
  if (opts.fine) try { readFine(opts.fine); } catch (e) { stop(`--fine: ${firstLine(e)}`); }
  process.once('beforeExit', () => stop('The test ended before it had a result. Please start it again.')); // a test that was not finished must never look like a good one
  await TESTS[kind].check(where, opts);

  // The first Ctrl+C gives a phone its settings back. The second one ends at once.
  process.on('SIGINT', () => { if (!v.phone || stopping.signal.aborted) process.exit(130); console.error('\nStopping. The phone gets its settings back first'); stopping.abort(); });
  let shown = '';
  opts.onProgress = ({ message, percent = 0 }) => { const now = `${String(percent).padStart(3)}%  ${message}`; if (message && message !== 'Done' && now !== shown) console.log(shown = now); };
  const { report: r, outDir } = await TESTS[kind].run(where, opts);

  const why = (list) => Object.entries(Object.groupBy(list, (m) => m.note || 'Switched off')).map(([text, l]) => `  ${text}\n    ${l.map((m) => m.name).join(', ')}`).join('\n'), gaps = r.methods.filter((m) => m.blocked);
  const place = (p) => { const [w] = p.where; return `${p.whole ? '' : `${w.page} `}${w.detail}`.trim().slice(0, 150); };
  console.log(`\n${r.product ? `${r.product}, ` : ''}${r.target}: ${r.score === null ? 'no points, because no test gave a result' : `grade ${r.grade}, ${r.score} of 100 points`}`);
  for (const level of LEVELS) { const l = r.problems.filter((p) => p.severity === level); if (l.length) console.log(`\n${l.length} ${level}\n${l.slice(0, 12).map((p) => `  ${p.title}${p.pages > 1 ? ` (${p.pages} pages)` : ''}\n    ${place(p)}`).join('\n')}${l.length > 12 ? `\n  and ${l.length - 12} more in the report` : ''}`); }
  if (r.comparison) {
    const c = r.comparison, once = (l) => [...Map.groupBy(l, (p) => `${p.severity}|${p.was || ''}|${p.title}`).values()].map(([p, ...more]) => `  ${p.title}${more.length ? ` (${more.length + 1} places)` : ''}, ${p.severity}${p.was ? `, was ${p.was}` : ''}`), some = (l) => `${l.slice(0, 12).join('\n')}${l.length > 12 ? `\n  and ${l.length - 12} more in the report` : ''}`;
    console.log(`\nSince the last test, ${new Date(c.previousRun).toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short' })}`);
    for (const [name, l] of [['new', once(c.added)], ['fixed', once(c.fixed)]]) console.log(l.length ? `${l.length} ${name}\n${some(l)}` : `Nothing ${name}`);
    if (c.first) console.log(`Tested for the first time, so nobody knows what is new there: ${c.first.map((id) => r.methods.find((m) => m.id === id).name).join(', ')}`);
  }
  const short = (l) => `${l.slice(0, 6).map((p) => `  ${p.title}`).join('\n')}${l.length > 6 ? `\n  and ${l.length - 6} more in the report` : ''}`;
  if (r.unsure.length) console.log(`\n${r.unsure.length} seen only once, so not counted\n${short(r.unsure)}`);
  if (r.fine.length) console.log(`\n${r.fine.length} marked as fine\n${short(r.fine)}`);
  const off = r.methods.filter((m) => !m.ran && !m.blocked);
  if (off.length) console.log(`\nNot run\n${why(off)}`);
  if (gaps.length) console.log(`\nCould not run, or not complete\n${why(gaps)}`);
  if (v.pdf) await require('./src/report').renderPdf(outDir);
  if (v['one-file']) await require('./src/report').renderOne(outDir);
  console.log(`\nReport: ${path.join(outDir, v['one-file'] ? 'report-in-one-file.html' : 'index.html')}`);
  const { code, first } = verdict(r, { level: failOn, onlyNew: v['only-new'] });
  if (v['only-new'] && first) console.log(code ? '' : 'This was the first test, so there is nothing to compare with. The next one is compared with this one.');
  process.stdout.write('', () => process.exit(code)); // not later, when the last connection to the website has ended
})().catch((e) => stop(`The test could not run. ${firstLine(e)}${/^ERR_PARSE_ARGS/.test(e.code || '') ? '\nSee all settings with --help' : ''}`));
