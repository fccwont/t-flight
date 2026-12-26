// Menu card pictures from the showroom models (tools/showbake.mjs): node tools/cardthumb.mjs [ids...]  -> assets/ui/cards/<id>.webp (transparent)
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { spawn } from 'node:child_process'; import killTree from './killtree.js'; import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url';
const sharp = createRequire(new URL('./gltf/x.js', import.meta.url))('sharp');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), LIV = { b737: 'thy', a320: 'thy', b779: 'thy' };
const ids = process.argv.length > 2 ? process.argv.slice(2) : fs.readdirSync(path.join(root, 'assets/ui/show')).map((f) => path.parse(f).name);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json' };
const server = http.createServer((q, res) => fs.readFile(path.join(root, decodeURIComponent(q.url.split('?')[0])), (e, d) => { if (e) return res.writeHead(404).end(); res.writeHead(200, { 'Content-Type': types[path.extname(q.url.split('?')[0])] || 'application/octet-stream' }); res.end(d); }));
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const dbg = 9850 + (process.pid % 100), dir = path.join(os.tmpdir(), 'tcdp-' + process.pid), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const proc = spawn(chrome, ['--headless=new', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--no-first-run', `--remote-debugging-port=${dbg}`, `--user-data-dir=${dir}`, '--window-size=640,360', 'about:blank']);
let ws, n = 0; const P = new Map(), send = (method, params = {}) => new Promise((r) => { const i = ++n; P.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
try {
  let t; for (let i = 0; i < 40 && !t; i++) { await wait(400); try { t = (await (await fetch(`http://127.0.0.1:${dbg}/json`)).json()).find((x) => x.type === 'page'); } catch { /* starting */ } }
  ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (P.has(d.id)) { P.get(d.id)(d.result || d.error); P.delete(d.id); } };
  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/tools/show.html` }); await wait(1500);
  for (const id of ids) {
    const r = await send('Runtime.evaluate', { expression: `(async()=>{for(let i=0;i<50&&!window.thumb;i++)await new Promise(r=>setTimeout(r,200));return thumb(${JSON.stringify(id)},${JSON.stringify(LIV[id] || 'default')})})()`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) { console.log('FAILED', id, r.exceptionDetails.exception?.description); continue; }
    const b = await sharp(Buffer.from(r.result.value.split(',')[1], 'base64')).trim({ threshold: 4 }).webp({ quality: 88 }).toBuffer(); fs.writeFileSync(path.join(root, `assets/ui/cards/${id}.webp`), b); console.log(id, b.length);
  }
} finally { try { await send('Browser.close'); } catch { /* closed */ } killTree(proc); server.close(); await wait(2500); (() => { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }); } catch { /* the browser may still hold a file */ } })(); process.exit(0); }
