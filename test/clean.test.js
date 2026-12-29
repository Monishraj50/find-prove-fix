// The most important test: a site without faults must get a perfect report from every method.
const test = require('node:test');
const assert = require('node:assert');
const { cleanSite } = require('./clean-site');
const { serve, problems, find, show, tmp } = require('./helpers');
const { runTest } = require('../src/web');

test('a site without faults gives no problems, with every method switched on', { timeout: 510000 }, async () => {
  let origin = '';
  const site = await serve(cleanSite(() => origin));
  origin = site.url;
  try {
    const { report: r } = await runTest(site.url, {
      authorized: true, seed: 3, load: { users: 5, seconds: 2 }, stress: { maxUsers: 20 }, outDir: `${tmp()}/a`,
      flows: 'test: Find the shop\nclick Shop\nexpect text Blue cup\nexpect title All cups', api: 'GET /api/products -> 200 has Blue cup',
    });
    assert.equal(problems(r), '');
    assert.equal(r.grade, 'A');
    const notRun = r.methods.filter((m) => !m.ran).map((m) => m.id);
    assert.deepEqual(notRun.filter((id) => !['regression', 'browsers', 'access'].includes(id)), [], 'every method must have run');
    assert.equal(site.hits.filter((h) => !/^(GET|HEAD|OPTIONS|TRACE)/.test(h) && !/graphql/.test(h)).join(), '', 'nothing may be written');
    assert.equal(show(find(r, /could not finish|stopped early/)), '');
  } finally { await site.close(); }
});
