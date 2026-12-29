// Slow connections, failures and long use.
const test = require('node:test');
const assert = require('node:assert');
const { good, serve, check, has, none } = require('./helpers');
const { tooSlow } = require('../src/web/resilience');

test('slow phone: a page that waits for a large script is reported', async () => {
  has(await check({ '/': good('<div id="a"></div><script src="/big.js"></script>'), '/big.js': { type: 'text/javascript', body: `/*${'x'.repeat(600000)}*/document.getElementById("a").innerHTML="<p style='font-size:60px'>Finally the main content of this page is here</p>"` } }, { only: ['network'] }), /Slow on a phone with a weak connection/);
});
test('the time that is shown decides how bad it is: 4.0 seconds is always the same', () => assert.deepEqual([undefined, 2549, 2551, 4049, 4051].map(tooSlow), ['', '', 'minor', 'minor', 'major']));
test('recovery: failing API, missing outside service', async () => {
  const text = 'Many words about our wonderful products. '.repeat(6), other = await serve({ '/lib.js': { type: 'text/javascript', body: 'window.lib={show:()=>{}}' } });
  try {
    has(await check({ '/': { body: good(`<div id="l"></div><script>fetch("/api/x").then(r=>r.json()).then(d=>{l.textContent=d.items.join(" ")})</script>`).body }, '/api/x': { type: 'application/json', body: JSON.stringify({ items: [text] }) } }, { only: ['recovery'] }), /Page is empty when its API fails/);
    has(await check({ '/': { body: good(`<p>${text}</p><script src="${other.url.replace('localhost', '127.0.0.1')}/lib.js"></script><script>lib.show()</script>`).body } }, { only: ['recovery'] }), /Script error when an outside service is down lib is not defined/);
    has(await check({ '/': { body: good(`<p>${text}</p><p id="l">Loading</p><script>fetch("/api/x").then(r=>{if(r.ok)l.textContent="42 items"})</script>`).body }, '/api/x': { type: 'application/json', body: '{}' } }, { only: ['recovery'] }), /does not say that data could not be loaded/);
  } finally { await other.close(); }
});
test('memory: a leak is reported, normal use is not', async () => {
  const page = (js) => ({ '/': good(`<button onclick="${js}">Refresh list</button><p id="n">0</p>`) });
  has(await check(page('(window.all=window.all||[]).push(Array.from({length:60000},(_,i)=>({i})));n.textContent=all.length'), { only: ['clicking', 'memory'] }), /Memory keeps growing/);
  none(await check(page('n.textContent=Array.from({length:60000},(_,i)=>({i})).length+Math.random()'), { only: ['clicking', 'memory'] }), /^memory/);
});
test('recovery: a page that explains the failure is not called empty', async () => {
  const text = 'A long list of plants with their prices. '.repeat(10), page = (failed) => ({ '/': good(`<p id="l"></p><script>fetch('/list').then((r)=>{if(!r.ok)throw 0;return r.text()}).then((t)=>{l.textContent=t}).catch(()=>{l.textContent='${failed}'})</script>`), '/list': { type: 'text/plain', body: text } });
  none(await check(page('The list could not be loaded. Try again'), { only: ['recovery'] }), /^recovery/);
  has(await check(page(''), { only: ['recovery'] }), /Page is empty when its API fails/);
});
