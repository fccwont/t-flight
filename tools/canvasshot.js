// Headless screenshot of sim/world/test.html that captures the WebGL canvas itself (POSTed by the page),
// avoiding compositor timeouts with slow SwiftShader frames. Also prints console output.
// Usage: node tools/canvasshot.js "flight.html?auto=1&frames=60" out.png [w] [h]  (page posts its canvas when ?post=1)
const http = require('http'), fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const root = path.join(__dirname, '..');
const [query, out, w = 1280, h = 720] = process.argv.slice(2);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.jpg': 'image/jpeg', '.png': 'image/png', '.css': 'text/css' };
let done = false, chrome;
const server = http.createServer((req, res) => {
  if (req.method === 'POST' && req.url.startsWith('/__shot')) {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      fs.writeFileSync(out, Buffer.concat(chunks));
      res.writeHead(200).end('ok');
      console.log('screenshot:', out);
      done = true;
      setTimeout(() => chrome && chrome.kill(), 300);
    });
    return;
  }
  const file = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  fs.readFile(file, (err, data) => {
    if (err) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
}).listen(0, () => {
  const port = server.address().port;
  const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
  const userDir = path.join(require('os').tmpdir(), 'wshot-' + process.pid);
  const url = `http://localhost:${port}/${query}${query.includes('?') ? '&' : '?'}post=1`;
  chrome = spawn(exe, ['--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-logging=stderr', '--log-level=0',
    `--user-data-dir=${userDir}`, `--window-size=${w},${h}`, '--remote-debugging-port=0', url]);
  let log = '';
  chrome.stderr.on('data', (d) => {
    log += d;
    let i;
    while ((i = log.indexOf('\n')) >= 0) {
      const line = log.slice(0, i); log = log.slice(i + 1);
      const m = line.match(/CONSOLE\(\d+\)\] "(.*)", source: (.*)/) || line.match(/INFO:CONSOLE.*?"(.*)"/);
      if (m) console.log('console:', m[1].slice(0, 1500));
    }
  });
  const timer = setTimeout(() => { console.log('TIMEOUT'); chrome.kill(); }, 900000);
  chrome.on('exit', () => { clearTimeout(timer); server.close(); try { fs.rmSync(userDir, { recursive: true, force: true }); } catch (e) {} if (!done) console.log('NO SCREENSHOT'); });
});
