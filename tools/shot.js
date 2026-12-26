// Headless screenshot + console log capture for checking the 3D pages without opening a browser.
// Usage: node tools/shot.js "<page path with query>" <out.png> [virtualTimeMs=20000] [width=1280] [height=720]
// Example: node tools/shot.js "flight.html?auto=1&start=0&view=chase" _shots/chase.png
// Prints browser console messages (errors, warnings, logs) to stdout.
const http = require('http'), fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const root = path.join(__dirname, '..');
const [page, out, budget = 20000, w = 1280, h = 720] = process.argv.slice(2);
if (!page || !out) { console.log('usage: node tools/shot.js "<page?query>" <out.png> [ms] [w] [h]'); process.exit(1); }
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.css': 'text/css', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const file = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  fs.readFile(file, (err, data) => {
    if (err) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
}).listen(0, () => {
  const port = server.address().port;
  const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
  const userDir = path.join(require('os').tmpdir(), 'tshot-' + process.pid);
  const args = ['--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-logging=stderr', '--log-level=0',
    `--user-data-dir=${userDir}`, `--window-size=${w},${h}`, `--virtual-time-budget=${budget}`, `--screenshot=${path.resolve(out)}`, `http://localhost:${port}/${page}`];
  const p = spawn(chrome, args);
  let log = '';
  p.stderr.on('data', (d) => (log += d));
  p.on('exit', () => {
    for (const line of log.split('\n')) {
      const m = line.match(/CONSOLE\(\d+\)\] "(.*)", source: (.*)/) || line.match(/INFO:CONSOLE.*?"(.*)"/);
      if (m) console.log('console:', m[1], m[2] ? '@ ' + m[2].replace(/http:\/\/localhost:\d+\//, '') : '');
    }
    console.log(fs.existsSync(out) ? 'screenshot: ' + out : 'NO SCREENSHOT');
    server.close();
    fs.rmSync(userDir, { recursive: true, force: true });
  });
});
