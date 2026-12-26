// Multi-shot variant of cdpshot.js: load the page once, then for each {name, js} in shots.json evaluate js and capture.
// Usage: node tools/cdpmulti.js "<page?query>" <outPrefix> <shots.json> [waitMs] [readyJs]
// Real-time headless screenshot of the full page (DOM UI included) via the Chrome DevTools Protocol, with optional
// JS run in the page before the shot (open windows, press keys…). Unlike shot.js (virtual time) the page loads
// at real speed, so fetch() / dynamic imports finish normally.
// Usage: node tools/cdpshot.js "<page?query>" <out.png> [waitMs=15000] [js-to-eval-before-shot] [width=1280] [height=720]
const http = require('http'), fs = require('fs'), path = require('path'), { spawn } = require('child_process'), killTree = require('./killtree.js');
const root = path.join(__dirname, '..');
const [page, out, shotsFile, wait = 15000, js = '', W = 1280, H = 720] = process.argv.slice(2);
const shots = JSON.parse(fs.readFileSync(shotsFile, 'utf8'));
if (!page || !out) { console.log('usage: node tools/cdpshot.js "<page?query>" <out.png> [waitMs] [js] [w] [h]'); process.exit(1); }
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.css': 'text/css', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary', '.hdr': 'application/octet-stream' };
const server = http.createServer((req, res) => {
  const file = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  fs.readFile(file, (err, data) => {
    if (err) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
}).listen(0, async () => {
  const port = server.address().port, dbg = 9300 + (process.pid % 500);
  const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
  const userDir = path.join(require('os').tmpdir(), 'tcdp-' + process.pid);
  const proc = spawn(chrome, ['--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', `--remote-debugging-port=${dbg}`,
    `--user-data-dir=${userDir}`, `--window-size=${W},${H}`, 'about:blank']);
  // the temp Chrome profile is ~100 MB: always remove it (1100 leftovers once filled the disk)
  const done = (code) => { killTree(proc); server.close(); setTimeout(() => { try { fs.rmSync(userDir, { recursive: true, force: true }); } catch {} process.exit(code); }, 800); };
  setTimeout(() => { console.log('TIMEOUT'); done(1); }, +wait + (+process.env.CDP_MAX || 240000) + shots.length * 60000);
  let targets;
  for (let i = 0; i < 60 && !targets; i++) {
    await new Promise((r) => setTimeout(r, 500));
    targets = await new Promise((r) => http.get(`http://127.0.0.1:${dbg}/json`, (res) => { let s = ''; res.on('data', (d) => (s += d)); res.on('end', () => { try { r(JSON.parse(s)); } catch { r(null); } }); }).on('error', () => r(null)));
  }
  const t = targets?.find((x) => x.type === 'page');
  if (!t) { console.log('no page target'); return done(1); }
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d.result || d.error); pending.delete(d.id); }
    if (d.method === 'Runtime.consoleAPICalled') console.log('console:', d.params.args.map((a) => a.value ?? a.description).join(' '));
    if (d.method === 'Runtime.exceptionThrown') console.log('exception:', d.params.exceptionDetails?.exception?.description || d.params.exceptionDetails?.text);
  };
  ws.onopen = async () => {
    await send('Runtime.enable');
    await send('Page.enable');
    await send('Emulation.setFocusEmulationEnabled', { enabled: true }); // keep rAF running between captures (sim tests)
    await send('Page.bringToFront');
    await send('Emulation.setDeviceMetricsOverride', { width: +W, height: +H, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: `${process.env.SHOT_BASE || `http://localhost:${port}`}/${page}` }); // SHOT_BASE=http://localhost:8090 targets a running game server
    await new Promise((r) => setTimeout(r, +wait));
    if (js) {
      const r = await send('Runtime.evaluate', { expression: js, awaitPromise: true });
      if (r?.exceptionDetails) console.log('eval error:', r.exceptionDetails.exception?.description);
      await new Promise((r2) => setTimeout(r2, 1500));
    }
    for (const s of shots) {
      const r = await send('Runtime.evaluate', { expression: s.file ? fs.readFileSync(s.file, 'utf8') : (s.js || '0'), awaitPromise: true });
      if (r?.exceptionDetails) console.log('eval error:', s.name, r.exceptionDetails.exception?.description);
      await new Promise((r2) => setTimeout(r2, s.wait || 4000));
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(`${out}${s.name}.png`, Buffer.from(shot.data, 'base64'));
      console.log('screenshot:', `${out}${s.name}.png`);
    }
    done(0);
  };
});
