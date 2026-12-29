// Writes the file that lets GitHub test every change by itself. The set-up page of the dashboard uses it, and so does the prototype.
(function () {
  'use strict';
  const ACTION = 'Monishraj50/find-prove-fix@main', FILE = '.github/workflows/qa-tester.yml';
  /** A value for the file. Words that YAML could take for something else get quotes. */
  const safe = (v) => (/^[\w./][\w./:*@%+=~ -]*$/.test(v) && !/: |:$|^(yes|no|on|off|true|false|null)$|^[\d.]+$/i.test(v) ? v : `'${v.replace(/'/g, "''")}'`);
  const lines = (text) => String(text || '').split('\n').map((l) => l.trimEnd()).filter((l) => l.trim());
  /** The name of a password says where it belongs, such as QA_MIA_PASSWORD. */
  const nameFor = (who, field) => `QA_${`${who} ${field}`.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 50) || 'PASSWORD'}`;
  /** Passwords do not belong into a file that others can read. Each becomes a name, and GitHub keeps its value. Notes are left out, because a password may stand in one. secret: the words for such fields. */
  function hide(text, secret, names) {
    let who = '';
    return lines(text).filter((l) => !/^\s*#/.test(l)).map((l) => {
      const part = l.match(/^\s*(test|login|account):\s*(.+)$/i);
      if (part) who = /test/i.test(part[1]) ? '' : part[2];
      return l.replace(/^(\s*fill\s+(.+?)\s+with\s+)(\S.*)$/i, (all, start, field, value) => {
        const given = value.match(/^\$([A-Z_][A-Z0-9_]*)$/)?.[1];
        if (given) { if (given !== 'RANDOM') names.set(given, value); return all; }
        if (!secret.test(field)) return all;
        let [name] = [...names].find(([, v]) => v === value) || [];
        if (!name) { const plain = nameFor(who, field); name = plain; for (let n = 2; names.has(name); n++) name = `${plain}_${n}`; names.set(name, value); }
        return `${start}$${name}`;
      });
    });
  }
  /** Takes "https://github.com/me/shop" and the like, and returns me/shop, or ''. */
  const repository = (text) => String(text || '').trim().replace(/^(https?:\/\/)?(www\.)?github\.com\/|^git@github\.com:/i, '').match(/^([\w-]+\/[\w.-]+?)(\.git)?([/?#].*)?$/)?.[1] || '';

  /**
   * s: { branch, web: { build, start, address, login, journeys }, app: { build, file, phone }, code: true, live: address, stop: critical, major or never }.
   * Returns { text, names, checks }. names: the passwords that must be saved on GitHub. checks: what GitHub shows at a change, one for each part.
   */
  function workflow(s, secret = /pass|secret|token|\bpin\b/i) {
    const names = new Map(), level = s.stop && s.stop !== 'critical' ? [`stop-at: ${s.stop}`] : [], minute = 11 + ((s.live || s.web?.address || '').length % 40); // most timers start at the full hour, and then GitHub is late
    const block = (key, list) => (list.length ? [`${key}: |`, ...list.map((l) => `  ${l}`)] : []);
    const job = (id, name, { when, minutes, build, settings, env = [] }) => [
      `  ${id}:`, `    name: ${name}`, ...(when ? [`    if: ${when}`] : []), '    runs-on: ubuntu-latest', `    timeout-minutes: ${minutes}`, '    steps:',
      ...(build ? ['      - uses: actions/checkout@v7', ...build.map((l) => `      - run: ${safe(l)}`)] : []),
      `      - uses: ${ACTION}`, '        with:', ...settings.map((l) => `          ${l}`), ...(env.length ? ['        env:', ...env.map((n) => `          ${n}: \${{ secrets.${n} }}`)] : []),
    ].join('\n');
    const jobs = [];
    if (s.web) {
      const login = hide(s.web.login, secret, names), journeys = hide(s.web.journeys, secret, names), start = String(s.web.start || '').trim();
      jobs.push(job('website', 'Website', { when: s.live && "github.event_name != 'schedule'", minutes: 60, build: lines(s.web.build), env: [...names.keys()], settings: [...(start ? [`start: ${safe(start)}`] : []), `target: ${safe(String(s.web.address || '').trim() || 'http://localhost:3000')}`, ...level, ...block('login', login), ...block('journeys', journeys)] }));
    }
    if (s.app) jobs.push(job('app', 'Android app', { minutes: s.app.phone ? 120 : 30, build: lines(s.app.build), settings: [`target: ${safe(String(s.app.file || '').trim() || 'app/build/outputs/apk/debug/*.apk')}`, ...(s.app.phone ? ['phone: yes'] : []), ...level] }));
    if (s.code) jobs.push(job('code', 'Source code', { minutes: 20, build: [], settings: ['target: .', ...level] }));
    if (s.live) jobs.push(job('live', 'Live website', { when: "github.event_name == 'schedule' || github.event_name == 'workflow_dispatch'", minutes: 60, settings: [`target: ${safe(s.live.trim())}`, 'name: Live website', ...level] }));
    const text = `# Tests this product with QA Tester: every change, every night, and whenever somebody starts it by hand.
name: QA Tester
on:
  pull_request:
  push:
    branches: [${safe(s.branch || 'main')}]
  schedule:
    - cron: '${minute} 3 * * *'
  workflow_dispatch:
    inputs:
      accept:
        description: Everything is fine as it is. Take this result as the new standard
        type: boolean
permissions:
  contents: read
  pull-requests: write
  issues: write
concurrency:
  group: qa-tester-\${{ github.event_name }}-\${{ github.ref }}
  cancel-in-progress: \${{ github.event_name == 'pull_request' }}
jobs:
${jobs.join('\n')}
`;
    return { text, names: [...names.keys()], checks: [s.web && 'Website', s.app && 'Android app', s.code && 'Source code'].filter(Boolean) };
  }
  /** GitHub's own page for a new file, already filled in. An address has a limit, so a very long file must be pasted there. */
  function open(repo, branch, text) {
    const page = `https://github.com/${repo}/new/${(branch || 'main').split('/').map(encodeURIComponent).join('/')}?filename=${encodeURIComponent(FILE)}`, filled = `${page}&value=${encodeURIComponent(text)}`;
    return filled.length < 7500 ? { address: filled, full: true } : { address: page, full: false };
  }

  const all = { workflow, repository, open, FILE };
  if (typeof module !== 'undefined') module.exports = all; else window.QAPipeline = all;
}());
