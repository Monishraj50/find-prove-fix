// Runs one test in its own process, so that the dashboard stays quick and a test can be stopped at any moment.
const { TESTS } = require('./run');
const { firstLine } = require('./util');

const stopping = new AbortController();
let phone = false;
const tell = (message, then = () => {}) => (process.connected ? process.send(message, then) : then());

function stop() {
  if (stopping.signal.aborted) return;
  stopping.abort();
  if (!phone) process.exit(0); // browsers and programs that were started end with this process
  setTimeout(() => process.exit(0), 90000); // a phone first gets its settings back, normally within seconds
}
process.on('SIGINT', stop); process.on('SIGTERM', stop); process.on('disconnect', stop);

process.on('message', async (m) => {
  if (m === 'stop') return stop();
  const { kind, target, opts } = m;
  let last;
  phone = !!opts.phone;
  try {
    await TESTS[kind].run(target, { ...opts, env: process.env, signal: stopping.signal, onProgress: (e) => tell(e) });
    last = { phase: 'done', message: 'The report is ready', percent: 100 };
  } catch (e) { last = { phase: 'error', message: firstLine(e) }; }
  tell(last, () => process.exit(0));
});
