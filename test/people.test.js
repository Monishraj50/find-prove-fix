// Keyboard, zoom, languages, phones and other browsers.
const test = require('node:test');
const assert = require('node:assert');
const { good, check, find, show, has, none, SAFE } = require('./helpers');

test('keyboard: traps, mouse-only controls, invisible and hidden focus', async () => {
  const r = await check({
    '/': good('<style>.x:focus{outline:none}</style><p><a class="x" href="/trap">Trap page</a> <a href="/cover">Covered page</a></p><div onclick="alert(1)">Mouse menu</div>'),
    '/trap': good('<button>One</button><input aria-label="Stuck" onkeydown="if(event.key===\'Tab\')event.preventDefault()"><button>Two</button>'),
    '/cover': good('<div style="position:fixed;top:0;left:0;right:0;height:300px;background:#eee;z-index:5">Bar</div><p style="margin-top:20px"><a href="/">Under the bar</a></p>'),
  }, { only: ['keyboard'] });
  has(r, /Keyboard gets stuck .*"Stuck"/, /works only with a mouse "Mouse menu"/, /focus is not visible "Trap page"/, /hidden behind something "Under the bar"/);
  assert.equal(find(r, /^keyboard/).length, 4, show(find(r, /^keyboard/)));
});
test('keyboard: usual patterns cause no false alarm', async () => {
  const r = await check({ '/': good(`<style>.skip{position:absolute;left:-999px}.skip:focus{left:0}.b:focus{outline:none;box-shadow:0 0 0 3px blue}.w:focus-within{background:gold}.w input{outline:none}.c input{position:absolute;opacity:0}.c input:focus+span{outline:2px solid red}</style>
    <a class="skip" href="#z">Skip</a><button class="b">Shadow</button><div class="w"><input aria-label="In a box"></div><label class="c"><input type="checkbox"><span>Custom box</span></label><input type="date" aria-label="Day"><div role="tablist"><button role="tab">A</button><button role="tab" tabindex="-1">B</button></div><div onclick="1"><a href="#z">Card link</a></div><p id="z">End</p>`) }, { only: ['keyboard'] });
  none(r, /^keyboard/);
});
test('zoom: fixed widths and fixed heights are reported', async () => {
  const r = await check({ '/': good('<div style="width:600px;background:#eee">Wide table</div><button style="width:120px;height:24px;overflow:hidden;white-space:nowrap;padding:0;font:14px sans-serif">Add to basket now</button>') }, { only: ['zoom'] });
  has(r, /sideways at 400% zoom .*Wide table/, /cut off with wider spacing "Add to basket now"/);
  none(await check({ '/': good('<div style="overflow-x:auto"><table><tr>' + '<td>A long cell</td>'.repeat(30) + '</tr></table></div>') }, { only: ['zoom'] }), /^zoom/);
});
test('languages: long words, other time zones and wrong language links', async () => {
  const r = await check({
    '/': good('<button style="width:90px;height:44px;overflow:hidden;white-space:nowrap;font:14px sans-serif">Checkout</button><p id="d"></p><script>const p=new Date(2026,0,5).toLocaleDateString().split("/");d.textContent=p.length===3?"Date "+p[2]:"undefined"</script>', { head: '<link rel="alternate" hreflang="english" href="/"><link rel="alternate" hreflang="de" href="/de"><link rel="alternate" hreflang="fr" href="/fr">' }),
    '/de': good('<p>Hello</p>'),
  }, { only: ['languages'], maxPages: 1 });
  has(r, /Longer translations do not fit "Checkout"/, /Date or number breaks in another region .*undefined/, /Language code is not valid english/, /Language version cannot be opened fr/, /Page language does not match .*\/de/);
});
test('phones: wide content, cut text, small targets, tiny text and huge bars', async () => {
  const r = await check({
    '/': good('<div style="width:900px">wide</div><button aria-label="x" style="width:12px;height:12px;padding:0"></button><button aria-label="y" style="width:12px;height:12px;padding:0"></button><p style="font-size:9px">tiny text</p><div style="position:fixed;bottom:0;left:0;right:0;height:60%;background:#eee">Install our app</div><p><a href="/cut">Cut</a> <a href="/old">Old</a></p>'),
    '/cut': good('<style>html{overflow-x:hidden}</style><p style="width:700px">This text is wider than the screen</p>'), '/old': { headers: SAFE, body: '<!DOCTYPE html><html lang="en"><title>Old</title><h1>Old page</h1></html>' },
  }, { only: ['phones'], devices: ['small', 'mobile'] });
  assert.deepEqual(Object.keys(r.pages[0].screenshots), ['desktop', 'mobile', 'small'], 'always in the same order');
  has(r, /Page scrolls sideways .*wide/, /hard to tap/, /Text is too small "?tiny text/, /covers much of the screen "Install our app" covers 60%/, /not made for phones/, /cut off at the edge/);
});
test('other browsers: errors and empty pages that Chrome does not show', async (t) => {
  const r = await check({ '/': good('<div id="a"></div><script>a.innerHTML="<p>"+"Our whole catalogue with many products. ".repeat(4)+"</p>";if(!window.chrome&&/Firefox/.test(navigator.userAgent)){a.innerHTML="";document.querySelector("h1").remove();onlyChrome()}</script>') }, { only: ['browsers'], browsers: ['firefox', 'webkit'] });
  if (!r.browsers || r.browsers.length < 3) return t.skip('Firefox or WebKit is not installed');
  has(r, /Script error only in Firefox .*onlyChrome/, /Page is empty or incomplete in Firefox/);
  none(r, /Safari engine/);
});
