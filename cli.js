#!/usr/bin/env node
// Usage: node cli.js <url> [--pages 20] [--devices desktop,tablet,mobile]
const { runTest } = require('./src/runner');
const path = require('path');

const args = process.argv.slice(2);
const url = args.find((a) => /^https?:\/\//.test(a));
if (!url) {
  console.log('Usage: node cli.js <url> [--pages 20] [--devices desktop,tablet,mobile]');
  process.exit(1);
}
const opt = (name, def) => {
  const i = args.indexOf('--' + name);
  return i >= 0 ? args[i + 1] : def;
};

runTest(url, {
  maxPages: parseInt(opt('pages', '20'), 10),
  devices: opt('devices', 'desktop,tablet,mobile').split(','),
  onProgress: (p) => console.log(`[${p.phase}] ${p.message}`),
})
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
