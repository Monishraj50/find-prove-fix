// A small demo site with deliberate bugs, for trying the tester locally.
const http = require('http');
const page = (title, body, extra = '') => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">${extra}<title>${title}</title></head><body>${body}</body></html>`;
const nav = `<nav><a href="/">Home</a> | <a href="/about">About</a> | <a href="/products">Products</a> | <a href="/contact">Contact</a> | <a href="/blog">Blog</a></nav>`;
const routes = {
  '/': page('Acme Store', `${nav}<h1>Welcome</h1><p>Best products.</p><img src="/logo.png"><a href="/old-page">Old offers</a>`, '<meta name="viewport" content="width=device-width"><meta name="description" content="Acme">'),
  '/about': page('About', `${nav}<h1>About us</h1><p style="color:#bbb">Low contrast text that is hard to read.</p><div style="width:1200px;background:#eee">Too wide banner</div>`, '<meta name="viewport" content="width=device-width">'),
  '/products': page('Products', `${nav}<h1>Products</h1><ul><li><a href="/products/1">Widget</a></li><li><a href="/products/2">Gadget</a></li></ul><script>undefinedFunction()</script>`, '<meta name="viewport" content="width=device-width">'),
  '/products/1': page('Widget', `${nav}<h1>Widget</h1><button style="width:14px;height:14px;padding:0"></button>`, '<meta name="viewport" content="width=device-width">'),
  '/contact': page('Contact', `${nav}<h1>Contact</h1><form method="get" action="/login"><input name="user"><input type="password" name="pw"><button>Login</button></form>`),
  '/blog': page('', `${nav}<p>No heading here</p><script>console.error("Failed to load comments widget")</script>`, '<meta name="viewport" content="width=device-width">'),
};
http.createServer((req, res) => {
  const p = req.url.split('?')[0];
  if (p === '/products/2') { res.writeHead(500); return res.end('Internal Server Error'); }
  if (routes[p]) { res.writeHead(200, { 'Content-Type': 'text/html', 'X-Powered-By': 'Express' }); return res.end(routes[p]); }
  res.writeHead(404, { 'Content-Type': 'text/html' }); res.end(page('Not found', '<h1>404</h1>'));
}).listen(process.env.DEMO_PORT || 4000, () => console.log('Demo site on http://localhost:' + (process.env.DEMO_PORT || 4000)));
