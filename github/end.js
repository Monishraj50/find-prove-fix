// The last step: this run becomes green or red.
const { read } = require('./memory');
const { stop } = require('./say');
const p = read(process.argv[2]), r = read(p.folder, 'result.json') || { code: 1 };
if (r.code) stop(`${r.title || 'The test had no result'}. ${r.why || 'The summary of this run says more.'}`);
