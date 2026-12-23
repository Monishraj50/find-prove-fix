#!/usr/bin/env node
// Usage: node cli.js <url | app.apk> [--pages 20] [--devices desktop,tablet,mobile] [--no-explore]
//        [--browsers firefox,webkit] [--flows journeys.txt] [--authorized]
// --authorized adds the load test and security scan: use it only on sites you may test.
const { runTest } = require('./src/runner');
const { runApkTest } = require('./src/apk');
const path = require('path');

const args = process.argv.slice(2);
const url = args.find((a) => /^https?:\/\//.test(a));
const apk = args.find((a) => /\.apk$/i.test(a) && !/^https?:/.test(a));
if (!url && !apk) {
  console.log('Usage: node cli.js <url | app.apk> [--pages 20] [--devices desktop,tablet,mobile] [--no-explore]');
  process.exit(1);
}
const opt = (name, def) => {
  const i = args.indexOf('--' + name);
  return i >= 0 ? args[i + 1] : def;
};

const onProgress = (p) => console.log(`[${p.phase}] ${p.message}`);
(apk ? runApkTest(apk, { onProgress }) : runTest(url, {
  maxPages: parseInt(opt('pages', '20'), 10),
  devices: opt('devices', 'desktop,tablet,mobile').split(','),
  explore: !args.includes('--no-explore'),
  authorized: args.includes('--authorized'),
  browsers: opt('browsers', '').split(',').filter(Boolean),
  flows: opt('flows') && require('fs').readFileSync(opt('flows'), 'utf8'),
  onProgress,
}))
  .then(({ report, outDir }) => {
    console.log(`\nScore: ${report.score}/100 (grade ${report.grade})`);
    console.log(`Critical ${report.totals.critical} · Major ${report.totals.major} · Minor ${report.totals.minor}`);
    console.log(`Report: ${path.join(outDir, 'index.html')}`);
    process.exit(report.totals.critical > 0 ? 2 : 0); // non-zero exit lets CI fail the build
  })
  .catch((e) => {
    console.error('Test run failed:', e.message);
    process.exit(1);
  });
