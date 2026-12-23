// Refreshes the list of JavaScript libraries with known security holes: npm run update-data
const fs = require('fs');
const path = require('path');
const SOURCE = 'https://raw.githubusercontent.com/RetireJS/retire.js/master/repository/jsrepository-v4.json';

(async () => {
  const text = process.argv[2] ? fs.readFileSync(process.argv[2], 'utf8') : await (await fetch(SOURCE)).text();
  const repo = JSON.parse(text.replace(/§§version§§/g, '[0-9][0-9.a-z_\\\\-]+')), libraries = {};
  for (const [name, r] of Object.entries(repo)) {
    if (/^(retire-example|dont check)$/.test(name) || !r.vulnerabilities?.length || !r.extractors) continue;
    const x = r.extractors;
    libraries[name] = {
      address: [...(x.uri || []), ...(x.filename || []).map((f) => `/${f}(?:[?#]|$)`)], content: x.filecontent || [],
      holes: r.vulnerabilities.map((v) => ({ from: v.atOrAbove, below: v.below, except: v.excludes, severity: v.severity, id: v.identifiers?.CVE?.[0] || v.identifiers?.githubID || v.identifiers?.summary?.slice(0, 80) })),
    };
  }
  if (Object.keys(libraries).length < 40) throw new Error('The downloaded list looks incomplete, so the old one is kept.');
  fs.writeFileSync(path.join(__dirname, 'js-vulnerabilities.json'), JSON.stringify({ updated: new Date().toISOString().slice(0, 10), libraries }));
  console.log(`${Object.keys(libraries).length} libraries saved.`);
})().catch((e) => { console.error('Update failed:', e.message); process.exit(1); });
