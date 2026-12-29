// Speaks to the machine of GitHub: results for later steps, and lines that stand out on the page of the run.
const fs = require('fs');
/** Values for the next steps. They never have several lines. */
const output = (values, file = process.env.GITHUB_OUTPUT) => { const text = Object.entries(values).map(([k, v]) => `${k}=${String(v ?? '').replace(/[\r\n]+/g, ' ')}\n`).join(''); if (file) fs.appendFileSync(file, text); };
const line = (kind, text) => console.log(`::${kind} title=QA Tester::${String(text).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')}`);
const stop = (text) => { line('error', text); process.exit(1); };
module.exports = { output, line, stop };
