// Tiny static file server: `node serve.js` then open http://localhost:8080/
// (Browsers block loading textures / models / ES modules from file://, so the 3D sim needs this.)
const http = require('http'), fs = require('fs'), path = require('path');
const discord = require('./tools/app/discord.js');
const root = __dirname, port = +process.argv[2] || 8080;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.hdr': 'application/octet-stream', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream', '.wasm': 'application/wasm', '.ktx2': 'image/ktx2', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav' };
// POST /presence: the game's own page reports aircraft + region for Discord (this computer and this origin only)
const local = /^(127\.0\.0\.1|localhost)(:\d+)?$/;
function presence(req, res) {
  const h = req.headers;
  if (req.method !== 'POST' || !local.test(h.host || '') || h.origin !== `http://${h.host}`) return res.writeHead(403).end();
  let b = '';
  req.on('data', (d) => { b += d; if (b.length > 2000) req.destroy(); });
  req.on('end', () => { let on = false; try { on = discord.report(JSON.parse(b)); } catch { /* bad json */ } res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ on })); });
}
http.createServer((req, res) => {
  if (req.url === '/presence') return presence(req, res);
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p.endsWith('/')) p += 'index.html';
  const file = path.join(root, path.normalize(p));
  if (!file.startsWith(root)) return res.writeHead(403).end();
  fs.readFile(file, (err, data) => {
    if (err) return res.writeHead(404).end('Not found');
    res.writeHead(200, { 'Content-Type': types[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}).listen(port, () => console.log(`T-Flight server: http://localhost:${port}/flight.html`));
