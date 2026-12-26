// Tree impostors: node tools/trees/bake.mjs [names]  (sources: Poly Haven glTF, CC0, in _dbg/trees)
// -> assets/trees/<name>.webp (8 x 8 views, colour + coverage), <name>_n.webp (normals, tree space), trees.json (sizes)
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { spawn } from 'node:child_process'; import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url';
const sharp = createRequire(new URL('../gltf/x.js', import.meta.url))('sharp');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const F = 192, T = '../../_dbg/trees/', SRC = {
  fir_a: ['fir_tree_01', 'fir_tree_01_b_LOD0', 3, 1.5], fir_b: ['fir_tree_01', 'fir_tree_01_c_LOD0'], pine_a: ['pine_sapling_medium', 'pine_sapling_medium_a_LOD0', 4, 1.5], pine_b: ['pine_sapling_medium', 'pine_sapling_medium_b_LOD0', 4, 1.3],
  broad_a: ['jacaranda_tree', 'jacaranda_tree_LOD0', 2], broad_b: ['tree_small_02', 'tree_small_02_LOD0', 3],
};
const ids = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(SRC); let got = null;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json' };
const server = http.createServer((q, res) => { if (q.method === 'POST') { const b = []; q.on('data', (d) => b.push(d)).on('end', () => { got = Buffer.concat(b); res.end('ok'); }); return; } fs.readFile(path.join(root, decodeURIComponent(q.url.split('?')[0])), (e, d) => { if (e) return res.writeHead(404).end(); res.writeHead(200, { 'Content-Type': types[path.extname(q.url.split('?')[0])] || 'application/octet-stream' }); res.end(d); }); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const dbg = 9850 + (process.pid % 100), dir = path.join(os.tmpdir(), 'tcdp-' + process.pid), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const proc = spawn(chrome, ['--headless=new', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--no-first-run', `--remote-debugging-port=${dbg}`, `--user-data-dir=${dir}`, '--window-size=640,360', 'about:blank']);
// colours grow into the empty pixels (no dark fringes when filtered); coverage stays
function bleed(src, S) {
  const o = Buffer.from(src), done = new Uint8Array(S * S); let edge = [];
  for (let i = 0; i < S * S; i++) if (o[i * 4 + 3]) { done[i] = 1; edge.push(i); }
  for (let k = 0; k < 40 && edge.length; k++) { const nx = []; for (const i of edge) { const x = i % S; for (const j of [x ? i - 1 : -1, x < S - 1 ? i + 1 : -1, i - S, i + S]) if (j >= 0 && j < S * S && !done[j]) { done[j] = 1; o[j * 4] = o[i * 4]; o[j * 4 + 1] = o[i * 4 + 1]; o[j * 4 + 2] = o[i * 4 + 2]; nx.push(j); } } edge = nx; }
  return o;
}
let ws, n = 0; const P = new Map(), send = (method, params = {}) => new Promise((r) => { const i = ++n; P.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
try {
  let t; for (let i = 0; i < 40 && !t; i++) { await wait(400); try { t = (await (await fetch(`http://127.0.0.1:${dbg}/json`)).json()).find((x) => x.type === 'page'); } catch { /* starting */ } }
  ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (P.has(d.id)) { P.get(d.id)(d.result || d.error); P.delete(d.id); } };
  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/tools/trees/bake.html` }); await wait(1500);
  const jf = path.join(root, 'assets/trees/trees.json'), J = fs.existsSync(jf) ? JSON.parse(fs.readFileSync(jf)) : {};
  for (const id of ids) {
    const [d, node, copies = 1, wide = 1] = SRC[id], al = {}, tx = path.join(root, '_dbg/trees', d, 'textures'); got = null;
    for (const f of fs.readdirSync(tx)) { const m = f.match(/_(twig|leaves|dead_branches)_alpha/); if (m) al[m[1]] = `${T}${d}/textures/${f}`; }
    const r = await send('Runtime.evaluate', { expression: `(async()=>{for(let i=0;i<50&&!window.bake;i++)await new Promise(r=>setTimeout(r,200));return bake('${T}${d}/${d}.gltf','${node}',${F},${JSON.stringify(al)},${copies},${wide})})()`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails || !got) { console.log('FAILED', id, r.exceptionDetails?.exception?.description || r); continue; }
    const S = F * 8, n = S * S * 4, raw = { raw: { width: S, height: S, channels: 4 } };
    await sharp(bleed(got.subarray(0, n), S), raw).webp({ quality: 86, alphaQuality: 95, exact: true }).toFile(path.join(root, `assets/trees/${id}.webp`));
    await sharp(bleed(got.subarray(n), S), raw).removeAlpha().resize(S / 2, S / 2).webp({ quality: 82 }).toFile(path.join(root, `assets/trees/${id}_n.webp`));
    J[id] = r.result.value; fs.writeFileSync(jf, JSON.stringify(J, null, 1)); console.log(id, JSON.stringify(J[id]));
  }
} finally { try { await send('Browser.close'); } catch { /* closed */ } proc.kill(); server.close(); await wait(2000); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 6, retryDelay: 700 }); process.exit(0); }
