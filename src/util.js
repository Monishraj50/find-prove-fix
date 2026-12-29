// Small helpers shared by every test module.

/** One finding. `title` must stay the same between runs (numbers go in `detail`), so runs can be compared. proof: what the check knows about the place, see proof.js. */
const issue = (method, severity, title, detail = '', fix = '', proof) => ({ method, severity, title, detail: String(detail ?? '').slice(0, 600), fix, ...(proof && { proof }) });

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Gives a job some time, and a signal that tells it to stop. AbortSignal.timeout is not enough for this, because its clock does not keep the program awake:
 * when the other side hangs up at a bad moment, fetch waits for nothing, and Node.js ends the program without a word and with the code 0.
 */
async function inTime(ms, job) {
  const stop = new AbortController(), late = new Error(`No answer within ${ms / 1000} seconds`);
  let clock;
  try { return await Promise.race([job(stop.signal), new Promise((_, no) => { clock = setTimeout(() => { stop.abort(late); no(late); }, ms); })]); } finally { clearTimeout(clock); }
}

/** Runs fn over items, `size` at a time. */
async function pool(items, size, fn) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) { const i = next++; await fn(items[i], i); }
  }));
}

/** Random numbers that repeat for the same seed, so a random test can be run again exactly. */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** "a, b, c and 4 more" */
const some = (list, n = 3) => list.slice(0, n).join(', ') + (list.length > n ? ` and ${list.length - n} more` : '');
const kb = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.round(n / 1000)} KB`);
/** Seconds with one digit. The number that people read also decides about the level, so "4.0 seconds" is not a small problem today and a large one tomorrow. */
const seconds = (ms) => +(ms / 1000).toFixed(1);
const firstLine = (e) => String(e?.message ?? e).split('\n')[0];

/** Runs one check. A check that breaks says so and does not stop the others. Returns what went wrong, or null. worked: the names of the tests that got through are added here. */
async function attempt(method, issues, fn, worked) {
  try { issues.push(...((await fn()) || [])); worked?.add(method); return null; } catch (e) { const broke = { ...issue(method, 'info', 'This check could not finish', firstLine(e), '', { hint: true }), broke: true }; issues.push(broke); return broke; }
}

/** A setting that must be a number. Nothing means the normal value. */
const number = (v, name, min, max, normal) => { if (v === undefined || v === null || v === '') return normal; const n = Number(v); if (!Number.isFinite(n) || n < min || n > max) throw new Error(`${name} must be a number from ${min} to ${max}`); return n; };

module.exports = { attempt, issue, wait, inTime, pool, seeded, some, kb, seconds, firstLine, number };
