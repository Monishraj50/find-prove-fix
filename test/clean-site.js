// A small site that does everything right. No test may find a problem on it.
const { PNG } = require('pngjs');

const CSS = `body{font:16px/1.5 system-ui,sans-serif;margin:0 auto;max-width:60rem;padding:1rem;color:#222;background:#fff}
a{color:#0645ad}nav a,footer a{display:inline-block;padding:10px}button,input,textarea,select{font:inherit;padding:10px 16px;min-height:44px;max-width:100%;box-sizing:border-box}
button{background:#0645ad;color:#fff;border:0;border-radius:6px}:focus-visible{outline:3px solid #d9480f;outline-offset:2px}img{max-width:100%;height:auto}label{display:block;margin:12px 0 4px}[hidden]{display:none}`;
const JS = `const $ = (s) => document.querySelector(s);
$('#more')?.addEventListener('click', () => { const t = $('#details'); t.hidden = !t.hidden; $('#more').setAttribute('aria-expanded', String(!t.hidden)); });
const list = $('#products');
if (list) fetch('/api/products').then((r) => { if (!r.ok) throw new Error('failed'); return r.json(); })
  .then((items) => { list.replaceChildren(...items.map((p) => { const li = document.createElement('li'); li.textContent = p.name + ', ' + new Intl.NumberFormat(undefined, { style: 'currency', currency: 'EUR' }).format(p.price); return li; })); })
  .catch(() => { list.textContent = 'The products could not be loaded. Please try again.'; });
navigator.serviceWorker?.register('/sw.js').catch(() => {});`;
const SW = `self.addEventListener('install', (e) => { e.waitUntil(caches.open('v1').then((c) => c.addAll(['/', '/site.css', '/site.js']))); self.skipWaiting(); });
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => { if (e.request.method === 'GET') e.respondWith(fetch(e.request).catch(async () => (await caches.match(e.request)) || (await caches.match('/')))); });`;

const icon = (size) => { const png = new PNG({ width: size, height: size }); png.data.fill(120); return PNG.sync.write(png); };

function cleanSite(origin = () => 'http://localhost') {
  const HEADERS = {
    'content-security-policy': "default-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'self'", 'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin', 'cache-control': 'no-cache',
  };
  const page = (address, title, description, body, status = 200) => ({ status, headers: HEADERS, body: `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><meta name="description" content="${description}"><link rel="canonical" href="${origin()}${address}"><meta property="og:title" content="${title}"><meta property="og:description" content="${description}"><meta property="og:image" content="${origin()}/icon-512.png">
<link rel="icon" href="/icon-192.png"><link rel="manifest" href="/app.webmanifest"><link rel="stylesheet" href="/site.css"><script src="/site.js" defer></script></head>
<body><header><a href="#content">Skip to content</a><nav aria-label="Main"><a href="/">Start</a><a href="/shop">Shop</a><a href="/contact">Contact</a></nav></header>
<main id="content" tabindex="-1"><h1>${title}</h1>${body}</main><footer><p>© ${new Date().getFullYear()} Example shop</p><a href="/privacy">Privacy policy</a></footer></body></html>` });
  const file = (type, body) => ({ type, headers: { 'cache-control': 'public, max-age=86400', 'x-content-type-options': 'nosniff' }, body });
  return {
    '/': page('/', 'Hand-made cups', 'Cups and bowls, made by hand in a small workshop.', '<p>We make cups and bowls by hand. Every piece is a little different, and all of them are safe for the dishwasher.</p><img src="/icon-192.png" width="192" height="192" alt="A blue cup"><p><button type="button" id="more" aria-expanded="false">How we work</button></p><div id="details" hidden><p>We mix the clay, form it, dry it for a week and burn it twice.</p></div>'),
    '/shop': page('/shop', 'All cups and bowls', 'Prices and sizes of all our cups and bowls.', '<p>These are the pieces that are ready to be sent today.</p><ul id="products"><li>Loading the products</li></ul>'),
    '/contact': page('/contact', 'Write to us', 'Send a message to our workshop.', '<p>We answer within two days.</p><form action="/contact" method="post"><label for="name">Your name</label><input id="name" name="name" autocomplete="name" required><label for="email">Your email</label><input id="email" name="email" type="email" autocomplete="email" required><label for="message">Message</label><textarea id="message" name="message" required></textarea><p><button type="submit">Send message</button></p></form>'),
    '/privacy': page('/privacy', 'Privacy policy', 'What we store about you, and why.', '<p>We only use your address to answer your message, and delete it after 30 days.</p>'),
    '/api/products': { type: 'application/json', headers: { 'cache-control': 'no-cache' }, body: '[{"id":1,"name":"Blue cup","price":24.5},{"id":2,"name":"Large bowl","price":38}]' },
    '/site.css': file('text/css', CSS), '/site.js': file('text/javascript', JS), '/sw.js': { type: 'text/javascript', headers: { 'cache-control': 'no-cache' }, body: SW },
    '/icon-192.png': file('image/png', icon(192)), '/icon-512.png': file('image/png', icon(512)),
    '/app.webmanifest': file('application/manifest+json', JSON.stringify({ name: 'Hand-made cups', short_name: 'Cups', start_url: '/', display: 'standalone', icons: [192, 512].map((n) => ({ src: `/icon-${n}.png`, sizes: `${n}x${n}`, type: 'image/png' })) })),
    '/robots.txt': () => ({ type: 'text/plain', body: `User-agent: *\nDisallow: /private/\nSitemap: ${origin()}/sitemap.xml\n` }),
    '/sitemap.xml': () => ({ type: 'application/xml', body: `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${['/', '/shop', '/contact', '/privacy'].map((a) => `<url><loc>${origin()}${a}</loc></url>`).join('')}</urlset>` }),
    '*': (q) => (/%$|\[\]/.test(q.url) && !q.url.startsWith('/?') ? { ...page('/', 'Address not understood', 'This address is not valid.', '<p>Please check the address.</p>'), status: 400 } : page('/', 'Page not found', 'This page does not exist.', '<p>The page may have moved. Go back to the <a href="/">start page</a>.</p>', 404)),
  };
}
module.exports = { cleanSite };
