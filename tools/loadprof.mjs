// Page-load profiler on the real GPU: stage times (?loadprof=1 lines of sim/main.js), network volume and the CPU
// self/inclusive time per function until the loading screen closes.
// Usage: node tools/loadprof.mjs "<page?query>" [maxSec=120]      SHOT_BASE=http://localhost:8080 uses a running server
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { spawn } from 'node:child_process'; import killTree from './killtree.js'; import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), [page, maxSec = 120] = process.argv.slice(2);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.css': 'text/css', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.wasm': 'application/wasm' };
const server = http.createServer((q, r) => { let f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (process.env.OLD && /sim[\\/](main|world[\\/]gfx)\.js$/.test(f)) f = path.join(root, process.env.OLD, path.basename(f)); // OLD=<dir>: main.js / gfx.js of an earlier version (A/B)
  fs.readFile(f, (e, d) => { if (e) return r.writeHead(404).end(); r.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); r.end(d); }); });
await new Promise((r) => server.listen(0, r));
const dbg = 9800 + (process.pid % 190), dir = path.join(os.tmpdir(), 'tcdp-' + process.pid);
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const proc = spawn(exe, ['--headless=new', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--no-first-run', `--remote-debugging-port=${dbg}`, `--user-data-dir=${dir}`, '--window-size=1920,1080', 'about:blank']);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let t; for (let i = 0; i < 60 && !t; i++) { await sleep(300); try { t = (await (await fetch(`http://127.0.0.1:${dbg}/json`)).json()).find((x) => x.type === 'page'); } catch { /* starting */ } }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
let id = 0; const pend = new Map();
const send = (method, params = {}) => new Promise((r) => { pend.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) { pend.get(d.id)?.(d.result || d.error); pend.delete(d.id); }
  if (d.method === 'Runtime.consoleAPICalled') { const s = d.params.args.map((a) => a.value ?? a.description).join(' '); if (!/toNonIndexed/.test(s)) console.log(s.slice(0, 260)); }
  if (d.method === 'Runtime.exceptionThrown') console.log('EXC', d.params.exceptionDetails?.exception?.description?.slice(0, 300)); };
for (const d of ['Runtime', 'Page', 'Profiler']) await send(d + '.enable');
await send('Emulation.setFocusEmulationEnabled', { enabled: true });
await send('Profiler.setSamplingInterval', { interval: 1000 }); await send('Profiler.start');
const T0 = Date.now(); await send('Page.navigate', { url: `${process.env.SHOT_BASE || `http://localhost:${server.address().port}`}/${page}` });
const ev = async (e) => (await send('Runtime.evaluate', { expression: e, returnByValue: true }))?.result?.value;
while (Date.now() - T0 < maxSec * 1000 && !(await ev(`!!window.sim&&document.getElementById('loading').classList.contains('hidden')`))) await sleep(200);
console.log(`\n== loading screen closed after ${((Date.now() - T0) / 1000).toFixed(1)} s`);
await sleep(+(process.env.AFTER || 12) * 1000);
console.log(await ev(`(()=>{if(!window.__pg)return'';const P=sim.renderer.info.programs,old=[...window.__pg].map(p=>[p,p.cacheKey.split(',')]);const out=[];for(const p of P)if(!window.__pg.has(p)){const k=p.cacheKey.split(',');let b=null,bd=1e9;for(const [q,o] of old){if(q.type!==p.type)continue;let d=Math.abs(o.length-k.length)*5;for(let i=0;i<k.length;i++)if(o[i]!==k[i])d++;if(d<bd){bd=d;b=o}}out.push('POST '+p.type+' '+p.name+' diff '+bd+': '+(b?k.map((v,i)=>v!==b[i]?i+'/'+k.length+' '+String(b[i]).slice(0,40)+' > '+v.slice(0,40):0).filter(Boolean).slice(0,6).join(' ; '):'new type'))}return 'programs after first frames '+P.length+'\\n'+out.join('\\n')})()`));
const { profile } = await send('Profiler.stop');
console.log(await ev(`(()=>{const e=performance.getEntriesByType('resource'),k={};let B=0;for(const r of e){B+=r.encodedBodySize;const x=(r.name.split('?')[0].match(/\\.[a-z0-9]+$/)||['?'])[0];(k[x]??=[0,0])[0]++;k[x][1]+=r.encodedBodySize}return e.length+' requests, '+(B/1e6).toFixed(1)+' MB: '+Object.entries(k).sort((a,b)=>b[1][1]-a[1][1]).slice(0,9).map(([x,[n,b]])=>x+' '+n+'/'+(b/1e6).toFixed(1)+'MB').join(', ')+'\\n'+e.sort((a,b)=>b.encodedBodySize-a.encodedBodySize).slice(0,14).map(r=>'  '+(r.encodedBodySize/1e6).toFixed(1)+' MB '+Math.round(r.startTime)+'..'+Math.round(r.responseEnd)+' ms '+r.name.split('/').slice(3).join('/')).join('\\n')+'\\nGPU '+(()=>{const g=sim.renderer.getContext(),x=g.getExtension('WEBGL_debug_renderer_info');return x?g.getParameter(x.UNMASKED_RENDERER_WEBGL):'?'})()})()`));
const N = new Map(profile.nodes.map((n) => [n.id, n])), self = new Map(), par = new Map();
for (const n of profile.nodes) for (const c of n.children || []) par.set(c, n.id);
profile.samples.forEach((s, i) => self.set(s, (self.get(s) || 0) + (profile.timeDeltas[i] || 0) / 1000));
const S = {}, I = {}, name = (n) => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').slice(3).join('/').split('?')[0]}:${n.callFrame.lineNumber + 1}`;
for (const [i, ms] of self) { S[name(N.get(i))] = (S[name(N.get(i))] || 0) + ms; const seen = new Set(); for (let k = i; k; k = par.get(k)) { const q = name(N.get(k)); if (!seen.has(q)) { seen.add(q); I[q] = (I[q] || 0) + ms; } } }
const top = (o, n) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `  ${v.toFixed(0).padStart(7)} ms  ${k}`).join('\n');
console.log('SELF\n' + top(S, 28) + '\nINCLUSIVE\n' + top(I, 60));
if (process.env.REPEAT) { // same browser profile again: shader cache filled, as on the player's next start
  console.log('== second load'); await send('Page.navigate', { url: 'about:blank' }); await sleep(1500);
  await send('Page.navigate', { url: `${process.env.SHOT_BASE || `http://localhost:${server.address().port}`}/${page}` }); await sleep(+process.env.REPEAT * 1000);
}
ws.close(); killTree(proc); server.close(); await sleep(1500); for (let i = 0; i < 8 && fs.existsSync(dir); i++) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* locked */ } await sleep(700); } process.exit(0);
