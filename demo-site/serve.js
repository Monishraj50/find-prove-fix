// A small shop with planted problems, at least one for every test method. Start: npm run demo
// OLD=1 shows an earlier version of the shop, so that two runs can be compared.
const http = require('http');
const OLD = !!process.env.OLD, PORT = process.env.DEMO_PORT || 4000;

const leaf = (a, b, tall = 0) => `<svg viewBox="0 0 120 120" role="img" aria-label="Drawing of a plant"><rect width="120" height="120" fill="${b}"/><g fill="${a}"><path d="M60 92C20 ${70 - tall} 22 ${30 - tall} 58 ${22 - tall / 2}c12 26 10 48 2 70z"/><path d="M60 92c40-22 38-62 2-70-4 26-6 48-2 70z" opacity=".75"/></g><path d="M40 88h40l-6 26H46z" fill="#c0643c"/><path d="M38 86h44v8H38z" fill="#a9522d"/></svg>`;
const PLANTS = [['monstera', 'Monstera', '#2f7d4f', '#dcefe2', '24.00'], ['fern', 'Boston fern', '#4d9a4a', '#e6f2d9', '16.50'], ['cactus', 'Golden cactus', '#7a9a35', '#f6ecd0', '12.00'], ['lily', 'Peace lily', '#1f6b58', '#d9ecea', '19.90']];
const css = `*{box-sizing:border-box}body{margin:0;font:16px/1.5 Georgia,serif;color:#17301f;background:#fff}header{background:#17402b;color:#fff;padding:14px 24px;display:flex;gap:22px;align-items:center;flex-wrap:wrap}header b{font-size:22px}header a{color:#dff0e3}
main{max-width:1000px;margin:auto;padding:24px}button{font:inherit;background:#17402b;color:#fff;border:0;border-radius:6px;padding:10px 16px;margin:4px}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:18px}.card{border:1px solid #d5e2d8;border-radius:10px;overflow:hidden}.card svg{display:block;width:100%}.card div{padding:12px}
.hero{background:#e4f1e6;border-radius:14px;padding:28px;margin-bottom:22px}.hero h1{font-size:40px;line-height:1.05;margin:0 0 8px}input{font:inherit;padding:9px;border:1px solid #7d9384;border-radius:6px}:focus{outline:none}footer{background:#f1f5f0;padding:18px 24px;margin-top:30px}`;
const nav = `<header><b>Fern &amp; Fig</b><a href="/">Home</a><a href="/plants">Plants</a><a href="/care">Plant care</a><a href="/about">About us</a><a href="/contact">Contact</a><a href="/visit">Visit us</a><a href="/account">Account</a><a href="/logout">Log out</a></header>`;
const page = (title, body, { head = '', h = '<meta name="viewport" content="width=device-width, initial-scale=1">' } = {}) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">${h}${head}<title>${title}</title><style>${css}</style></head><body>${nav}<main>${body}</main><footer>Fern &amp; Fig, a sample shop with planted mistakes. <a href="/terms">Terms</a></footer></body></html>`;

const home = page('Fern &amp; Fig plant shop', `<div class="hero"><h1>${OLD ? 'Plants for every room' : 'Green friends for every room'}</h1><p>Healthy plants, sent to your door in two days.</p>
  <button id="menu">Menu</button><button onclick="openCart()">Cart</button><button onclick="fetch('/api/offers')">Offers</button><button>Help</button><button onclick="fetch('/account',{method:'DELETE'})">Delete account</button><div id="box" hidden>All plants, new plants, pots and soil</div></div>
  <form role="search" action="/search"><label>Search <input type="search" name="q" id="q"></label><button style="width:74px;white-space:nowrap;overflow:hidden">Search shop</button></form><h2>New this week</h2><div class="grid">${PLANTS.map(([id, name, a, b, price], i) => `<div class="card">${i ? leaf(a, b, i * 4) : `<img src="/img/${id}.jpg" alt="${name}" width="200" height="200">`}<div><b>${name}</b><br>${price} euros<br><a href="/plants/${id}">See ${name}</a></div></div>`).join('')}</div>
  <h2>News by email</h2><form action="/subscribe" method="post"><input name="email" placeholder="Your email"><button>Send me news</button></form><p id="count"></p><a href="/old-offers">Last year's offers</a>
  <script src="/js/jquery-1.8.1.min.js"></script>
  <script>document.cookie='_ga=GA1.1.123.456;path=/';document.getElementById('menu').onclick=function(){box.hidden=!box.hidden;(window.kept=window.kept||[]).push(new Array(60000).fill(Math.random()))};
  document.getElementById('q').addEventListener('keydown',function(e){if(e.key==='Escape')this.dropdown.close()});
  fetch('/api/news').then(r=>r.json()).then(d=>{count.textContent=d.items.length+' new plants this week'});if(!navigator.userAgentData.mobile)document.body.dataset.wide=1</script>`,
{ head: '<script src="/js/shop.js"></script><meta name="description" content="House plants, sent to your door in two days."><link rel="manifest" href="/app.webmanifest"><link rel="alternate" hreflang="de" href="/de"><link rel="alternate" hreflang="en" href="/">' });

const PAGES = {
  '/': home,
  '/plants': page('Plants', `<h1>All plants</h1><p id="note">Loading prices…</p><ul>${PLANTS.map(([id, name]) => `<li><a href="/plants/${id}">${name}</a></li>`).join('')}<li><a href="/plants/orchid">Orchid</a></li></ul><script>fetch('/api/prices').then(r=>r.json()).then(()=>note.remove());showFilters()</script>`),
  '/care': page('Plants', `<h4>How to water your plants</h4><p style="color:#b9c4bb">Most plants like water once a week.</p><p>Lorem ipsum dolor sit amet, consectetur adipiscing elit.</p><p>Written by undefined on ${new Date(0).toISOString().slice(0, 10)}</p><iframe src="about:blank"></iframe>`),
  '/about': page('About us', `<h1>About us</h1><p>We grow plants since 1998.</p>${OLD ? '' : '<div style="width:1250px;background:#e4f1e6;padding:20px;white-space:nowrap">Summer sale: 20% off all ferns, figs and lilies. Only until Sunday, while there are plants left in our greenhouse.</div>'}<div style="height:40px;overflow:hidden;width:260px;font-size:14px">Our greenhouse is open every day from nine in the morning until six in the evening. Come and see us.</div>`),
  '/contact': page('Contact', `<h1>Contact</h1><form action="/contact" method="post"><p>Name <input name="name"></p><p>Email <input name="mail"></p><p>Message <input name="text" id="chat"></p><button>Send</button></form><a href="mailto:hello@">Write to us</a><script>chat.addEventListener('keydown',function(e){if(e.key==='Tab'){e.preventDefault();this.value+='  '}})</script>`, { h: '<meta name="viewport" content="width=device-width, user-scalable=no">' }),
  // Works for most people. Not without a mouse, not with a double tap, and a mistake empties the fields.
  '/visit': page('Visit us', `<h1>Visit our greenhouse</h1><form action="/visit" method="post" id="visit"><p><label>Your name <input name="name"></label></p><p><label>Your email <input name="mail"></label></p><div onclick="visit.submit()" style="display:inline-block;background:#17402b;color:#fff;border-radius:6px;padding:10px 16px;cursor:pointer">Book a visit</div></form>`),
  '/account': page('Log in', `<h1>Log in</h1><form action="/hello" method="get"><p><label>User <input name="user"></label></p><p><label>Password <input type="password" name="password"></label></p><button>Log in</button></form><button style="width:16px;height:16px;padding:0" title=""></button>`),
};
const plant = ([id, name, a, b, price]) => page(name, `<div class="grid"><div class="card">${leaf(a, b)}</div><div><h1>${name}</h1><p>${price} euros</p><button onclick="this.textContent='In your cart'">Put in cart</button></div></div>`, { head: `<meta name="description" content="${name} for your home."><script type="application/ld+json">{"@type":"Product","name":"${name}",}</script>` });
const API = { openapi: '3.0.0', info: { title: 'Shop', version: '1' }, paths: { '/api/news': { get: { responses: { 200: { description: 'ok', content: { 'application/json': { schema: { type: 'object', required: ['items'], properties: { items: { type: 'array', items: { type: 'object', required: ['name', 'price'], properties: { name: { type: 'string' }, price: { type: 'number' } } } } } } } } } } } }, '/api/stock': { get: { responses: { 200: { description: 'ok' } } } } } };

// Two customers. The shop checks that somebody is logged in, but not who.
const ORDERS = { 501: ['Mia Green', 'mia@example.com', '4 Garden Street', 'Monstera'], 502: ['Tom Brook', 'tom@example.com', '18 River Road', 'Peace lily'] };
const visits = [];
let busy = 0;
const server = http.createServer((req, res) => {
  const u = new URL(req.url.replace(/%(?![\da-f]{2})/gi, '%25'), 'http://x'), p = u.pathname, json = 'application/json', html = 'text/html; charset=utf-8';
  const send = (status, body, type = html, extra = {}) => { res.writeHead(status, { 'content-type': type, 'x-powered-by': 'Express 4.16', ...extra }); res.end(req.method === 'HEAD' ? undefined : body); };
  if (p === '/visit' && req.method === 'POST') {
    let body = '';
    req.on('data', (d) => { body += d; }).on('end', () => {
      const f = new URLSearchParams(body), name = String(f.get('name')).replace(/[<&]/g, '');
      if (!/@/.test(f.get('mail'))) return send(200, PAGES['/visit'].replace('</form>', '<p>Error 22</p></form>'));
      const number = visits.push(name);
      return setTimeout(() => send(200, page('Your visit', `<h1>See you soon, ${name}</h1><p>Your visit has the number ${number}.</p>`)), 500);
    });
    return;
  }
  if (!['GET', 'HEAD'].includes(req.method)) { console.log('CHANGED BY', req.method, p); return send(200, '{}', json); }
  // Pages are drawn eight at a time. More visitors have to wait, and with very many the server gives up.
  if (busy > 70) return send(503, 'Too many visitors');
  busy++;
  const answer = () => {
    busy--;
    if (p === '/%') return send(500, '<pre>URIError: URI malformed\n    at decodeURIComponent (<anonymous>)\n    at open (/srv/shop/server.js:41:17)</pre>');
    if (p === '/api/offers') return send(500, 'Internal Server Error', 'text/plain');
    if (p === '/api/prices') return send(200, '<html>Please log in</html>', json);
    if (p === '/api/news') return send(200, JSON.stringify({ items: PLANTS.map(([, name, , , price]) => ({ name, price })) }), json);
    if (p === '/api/stock') return send(404, '{}', json);
    if (p === '/openapi.json') return send(200, JSON.stringify(API), json);
    if (p === '/.env') return send(200, 'DB_PASSWORD=sample\nMAIL_KEY=sample\n', 'text/plain');
    if (p === '/js/jquery-1.8.1.min.js') return send(200, '/*! jQuery v1.8.1 jquery.com | jquery.org/license */\n(function(w){w.jQuery=w.$=function(){return{}};w.jQuery.fn=w.jQuery.prototype={jquery:"1.8.1"}})(window);', 'text/javascript');
    // The key is made up, and put together here so that GitHub does not take it for a real one
    if (p === '/js/shop.js') return send(200, `/* ${'shop code '.repeat(70000)}*/\nconst mapsKey = "AIzaSyD-${'sample-'.repeat(4)}123";\n//# sourceMappingURL=shop.js.map`, 'text/javascript');
    if (p === '/js/shop.js.map') return send(200, '{"version":3,"sources":["src/shop.ts"],"sourcesContent":["// internal"],"mappings":""}', json);
    if (p === '/app.webmanifest') return send(200, JSON.stringify({ name: 'Fern & Fig', start_url: '/', display: 'browser', icons: [{ src: '/img/icon-96.png', sizes: '96x96' }] }), 'application/manifest+json');
    if (p === '/robots.txt') return send(200, 'User-agent: *\nAllow: /\n', 'text/plain');
    if (p === '/search') return send(200, page('Search', `<h1>Results for ${u.searchParams.get('q') || ''}</h1><p>Nothing found.</p>`));
    if (p === '/go') return send(302, '', html, { location: u.searchParams.get('to') || '/' });
    const user = String(u.searchParams.get('user')).replace(/[<&]/g, '');
    if (p === '/hello') return send(200, page('Your account', `<h1>Hello ${user}</h1>${user === 'tom' ? '<a href="/orders/502">My order</a>' : '<a href="/orders/501">My order</a>'} <a href="/go?to=/plants">Go on shopping</a>`), html, { 'set-cookie': `session=abc-${encodeURIComponent(user)}; Path=/` });
    const order = ORDERS[p.match(/^\/orders\/(\d+)$/)?.[1]];
    if (order) return /session=abc-/.test(req.headers.cookie) ? send(200, page('Your order', `<h1>Your order</h1><p>${order[3]}, sent to ${order[0]}, ${order[2]}, ${order[1]}</p>`)) : send(302, '', html, { location: '/account' });
    if (p === '/plants/cactus') return send(500, 'Internal Server Error', 'text/plain');
    const one = PLANTS.find(([id]) => p === `/plants/${id}`);
    if (one) return send(200, plant(one));
    if (PAGES[p]) return send(200, PAGES[p], html, p === '/account' && !/session=/.test(req.headers.cookie) ? { 'set-cookie': 'session=guest; Path=/' } : {});
    send(404, `<h1>Not Found</h1>\n<p>The requested URL was not found on this server.</p>`);
  };
  setTimeout(answer, 4 + Math.max(0, busy - 8) * 16);
}).on('error', (e) => { if (process.send && e.code === 'EADDRINUSE') server.listen(0, '127.0.0.1'); else throw e; }) // the dashboard takes any free port
  .on('listening', () => { const { port } = server.address(); console.log(`Demo shop on http://localhost:${port}`); process.send?.(port); })
  .listen(PORT, '127.0.0.1');
process.on('disconnect', () => process.exit()); // it ends with the dashboard that started it
