// Talks to GitHub with the short-lived key that every run gets.
const { inTime } = require('../src/util');

const api = (env, method, where, body) => inTime(30000, async (signal) => {
  const r = await fetch((env.GITHUB_API_URL || 'https://api.github.com') + where, { method, headers: { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'qa-tester', ...(env.QA_TOKEN && { authorization: `Bearer ${env.QA_TOKEN}` }), ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body), signal });
  const text = await r.text();
  if (!r.ok) throw Object.assign(new Error(`GitHub answers ${r.status}: ${text.match(/"message": ?"(.*?)"/)?.[1] || ''}`), { status: r.status });
  return text ? JSON.parse(text) : null;
});
module.exports = { api };
