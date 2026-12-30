// Runs a page of this project in Chrome without a window and calls something in it:
//   node tools/native/page.mjs <page> "<expression, may be a promise>" [seconds]     prints its result
// The page may store files with fetch('/put/<name>', { method: 'PUT', body }): they go to the folder OUT (_dbg/out when not given).
// It stops by itself when less than MINFREE (1500) MB of memory are left.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { spawn } from 'node:child_process'; import { createRequire } from 'node:module';
const killTree = createRequire(import.meta.url)('../killtree.js');
const [page, what, limit = 100] = process.argv.slice(2), root = process.cwd(), OUT = path.resolve(process.env.OUT || '_dbg/out'); fs.mkdirSync(OUT, { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.css': 'text/css', '.glb': 'model/gltf-binary' };
const server = http.createServer((q, r) => {
  if (!/^(::ffff:)?127\.0\.0\.1$|^::1$/.test(q.socket.remoteAddress)) return void r.writeHead(403).end();
  if (q.method === 'PUT') { const f = /^\/put\/([\w-][\w.-]*)$/.exec(q.url); if (!f) return void r.writeHead(403).end(); return void q.pipe(fs.createWriteStream(path.join(OUT, f[1]))).on('finish', () => r.writeHead(200).end()); }
  const f = path.normalize(path.join(root, decodeURIComponent(q.url.split('?')[0]))); if (!f.startsWith(root)) return void r.writeHead(403).end();
  fs.readFile(f, (e, d) => { if (e) { if (process.env.LOG) console.log('404', q.url); return void r.writeHead(404).end(); } r.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); r.end(d); });
}).listen(0, '127.0.0.1', async () => {
  const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p)), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tcdp-')), dbg = 9300 + (process.pid % 500);
  const p = spawn(chrome, ['--headless=new', '--use-angle=d3d11', '--no-first-run', '--no-default-browser-check', '--disable-background-timer-throttling', '--js-flags=--max-old-space-size=4096', `--remote-debugging-port=${dbg}`, `--user-data-dir=${dir}`, '--window-size=640,360', 'about:blank']);
  const spare = +(process.env.MINFREE ?? 1500), look = setInterval(() => { if (os.freemem() / 1048576 < spare) { console.log('LOW MEMORY, stopped'); done(3); } }, 1000), late = setTimeout(() => { console.log('TIMEOUT'); done(2); }, limit * 1000);
  let over = false; const done = (code) => { if (over) return; over = true; clearInterval(look); clearTimeout(late); killTree(p); server.close(); let n = 0; const rm = () => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* still in use */ } if (fs.existsSync(dir) && ++n < 8) setTimeout(rm, 700); else process.exit(code); }; setTimeout(rm, 700); };
  process.on('SIGINT', () => done(1)); process.on('SIGTERM', () => done(1));
  let t = null; for (let i = 0; i < 60 && !t; i++) { await new Promise((r) => setTimeout(r, 250)); try { t = (await (await fetch(`http://127.0.0.1:${dbg}/json`)).json()).find((x) => x.type === 'page'); } catch { /* not up yet */ } }
  if (!t) { console.log('no page'); return done(1); }
  const ws = new WebSocket(t.webSocketDebuggerUrl), open = new Map(); let id = 0;
  const send = (method, params = {}) => new Promise((r) => { open.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  const run = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) { console.log('error:', r.exceptionDetails.exception?.description || r.exceptionDetails.text); return undefined; } return r.result?.value; };
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) { open.get(d.id)?.(d.result || {}); open.delete(d.id); } else if (d.method === 'Runtime.consoleAPICalled' && (process.env.LOG || d.params.type === 'error')) console.log(`${d.params.type}:`, d.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 400)); else if (d.method === 'Runtime.exceptionThrown') console.log('exception:', d.params.exceptionDetails?.exception?.description || d.params.exceptionDetails?.text); };
  ws.onopen = async () => {
    await send('Runtime.enable'); await send('Page.enable'); await send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/${page}` });
    for (let i = 0; i < 400 && !(await run('!!window.ready')); i++) await new Promise((r) => setTimeout(r, 150));
    const v = await run(what); if (v !== undefined) console.log(typeof v === 'string' ? v : JSON.stringify(v)); done(0);
  };
});
