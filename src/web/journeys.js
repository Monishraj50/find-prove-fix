// User journeys: steps in plain English, one per line. Unlike the other tests, these really submit data.
const { walk } = require('./walk');
const { PRIVATE, HIDE, refuseGap, split } = require('../settings');

const STEPS = [
  [/^open\s+(\S+)$/i, 'open'], [/^fill\s+(.+?)\s+with\s+(.*)$/i, 'fill'], [/^choose\s+(.+?)\s+in\s+(.+)$/i, 'choose'],
  [/^check\s+(.+)$/i, 'check'], [/^uncheck\s+(.+)$/i, 'uncheck'], [/^click\s+(.+)$/i, 'click'], [/^press\s+(\S+)$/i, 'press'], [/^wait\s+(\d+)$/i, 'wait'],
  [/^expect no text\s+(.+)$/i, 'noText'], [/^expect text\s+(.+)$/i, 'text'], [/^expect url\s+(.+)$/i, 'url'], [/^expect title\s+(.+)$/i, 'title'],
];
const HELP = 'open /page, fill Email with a@b.com, choose Blue in Color, check Terms, click Log in, press Enter, wait 2, expect text Welcome, expect no text Error, expect url /home, expect title Shop';

/** Text to [{ name, steps }]. $NAME is replaced by an environment variable, so passwords need not be written down. $RANDOM becomes a new number in every run. */
function parseFlows(text, env = {}) {
  const flows = [];
  String(text || '').split('\n').forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const name = line.match(/^(?:test|login|account):\s*(.+)$/i);
    if (name) { flows.push({ name: name[1], steps: [] }); return; }
    if (!flows.length) flows.push({ name: 'Journey 1', steps: [] });
    const [pattern, action] = STEPS.find(([re]) => re.test(line)) || [];
    if (!action) throw new Error(`Journey line ${i + 1} is not understood: "${line}". Use for example: ${HELP}`);
    let [, target, value = ''] = line.match(pattern), door; // door: the login of a protected server that this step opens
    if (action === 'open') ({ target, door } = split(target, env, `Journey line ${i + 1}`));
    const variable = value !== '$RANDOM' && value.match(/^\$([A-Z_][A-Z0-9_]*)$/);
    if (variable && env[variable[1]] === undefined) throw new Error(`Journey line ${i + 1} uses ${value}, but this environment variable is not set`);
    if (variable) value = env[variable[1]];
    const secret = action === 'fill' && (variable || PRIVATE.test(target));
    if (secret && !variable) refuseGap(value, `Journey line ${i + 1}`);
    flows[flows.length - 1].steps.push({ action, target, value, secret, door, line: secret ? `fill ${target} with ${HIDE}` : door ? `open ${target}` : line });
  });
  return flows;
}

/** Runs the journeys one after another as a normal visitor, each in a fresh browser session with a video. */
async function runFlows(browser, startUrl, flows, { shotDir, options, prefix = 'flow', keepSession, patience }) {
  const results = [];
  for (const [i, flow] of flows.entries()) {
    const { name, passed, steps, failedAt, error, proof, screenshot, video, session, url: landed } = await walk(browser, startUrl, flow, { shotDir, options, patience, keepSession, name: `${prefix}${i}`, film: true });
    results.push({ name, passed, steps, ...(!passed && { failedAt, error, proof }), screenshot, video, ...(session && { session, landed }) });
  }
  return results;
}

module.exports = { parseFlows, runFlows, HELP };
