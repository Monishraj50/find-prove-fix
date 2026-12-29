// Tries whether each of these browsers can start on this machine: node start-browsers.js chromium firefox
const { launch } = require('../src/web/browser');

(async () => { for (const name of process.argv.slice(2)) await (await launch(name)).close(); })().catch((e) => { console.log(e.message); process.exitCode = 1; });
