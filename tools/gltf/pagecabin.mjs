// Daylight inside cockpits that are put together in the page (F-117, B-2, SR-71): takes the finished cockpit out of the running
// game, works the light out with cabinlight.mjs and stores it part by part for sim/aircraft/pageCabin.js.
//   node tools/gltf/pagecabin.mjs <f117|b2|sr71> [--quick] [--rays n] [--nodump] [--keep]     (repo root; waits for the locks itself)
// Result: assets/models/<id>_cabin.bin (format: see pageCabin.js). Has to be repeated when the cockpit's shapes change; moved
// or repainted parts only need it when the change is large.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { NodeIO, Document } from '@gltf-transform/core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), id = process.argv[2], has = (f) => process.argv.includes(f), arg = (f, d) => (has(f) ? process.argv[process.argv.indexOf(f) + 1] : d);
// eyes: heads of the crew in body metres (what they can see gets the fine triangles); near: half size of the space around the first eye that is looked at
const CFG = {
  f117: { near: [2.4, 1.9, 3.2], max: 170000 },
  b2: { near: [3.2, 2.2, 4.2], max: 200000, eyes: 'pair' },
  sr71: { near: [2.0, 1.9, 3.0], max: 170000 },
}, C = CFG[id]; if (!C) { console.error('usage: node tools/gltf/pagecabin.mjs <' + Object.keys(CFG).join('|') + '>'); process.exit(1); }
const W = path.join(ROOT, '_dbg/out'), DUMP = path.join(W, `${id}_dump.bin`), RAW = path.join(W, `${id}_raw.glb`), LIT = path.join(W, `${id}_lit.glb`), OUT = path.join(ROOT, `assets/models/${id}_cabin.bin`);
fs.mkdirSync(W, { recursive: true });
const nap = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms), held = [], lock = (n) => { const d = path.join(ROOT, '_dbg', n); for (;;) { try { fs.mkdirSync(d); held.push(d); return; } catch { nap(700); } } }, unlock = () => { while (held.length) try { fs.rmdirSync(held.pop()); } catch { /* gone */ } };
process.on('exit', unlock); for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(1));

// ---- runs in the page: every solid mesh of the cockpit (light falls on it) and of the aircraft around it (keeps light out)
const PAGE = `
const T = sim.THREE, ac = sim.ac, G = ac.cockpit.group, body = ac.body; G.visible = true; body.updateWorldMatrix(true, true);
const e = ac.eye?.isVector3 ? ac.eye.toArray() : ac.eye || [0, 0, 0], N = ${JSON.stringify(C.near)}, near = new T.Box3(new T.Vector3(e[0] - N[0], e[1] - N[1], e[2] - N[2]), new T.Vector3(e[0] + N[0], e[1] + N[1], e[2] + N[2]));
const inv = new T.Matrix4().copy(body.matrixWorld).invert(), box = new T.Box3(), M = new T.Matrix4(), parts = [], out = []; let off = 0;
const put = (a) => { const o = off; out.push(new Uint8Array(a.buffer, a.byteOffset, a.byteLength)); off += a.byteLength; if (off % 4) { const p = 4 - off % 4; out.push(new Uint8Array(p)); off += p; } return o; };
const flat = (a, n) => { const f = new Float32Array(a.count * n), g = ['getX', 'getY', 'getZ', 'getW']; for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) f[i * n + k] = a[g[k]](i); return f; };
const cv = document.createElement('canvas'); cv.width = cv.height = 8; const cx = cv.getContext('2d', { willReadFrequently: true }), lin = (c) => (c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4, seen = new Map();
const albedo = (m) => { if (seen.has(m)) return seen.get(m); let c = [m.color?.r ?? 0.3, m.color?.g ?? 0.3, m.color?.b ?? 0.3]; const im = m.map?.image; if (im?.width) try { cx.clearRect(0, 0, 8, 8); cx.drawImage(im, 0, 0, 8, 8); const d = cx.getImageData(0, 0, 8, 8).data, s = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) s[k] += lin(d[i + k]) / 64; c = c.map((v, k) => v * s[k]); } catch (err) { console.warn('texture', m.name, err.message); } c = c.map((v) => +Math.min(1, Math.max(0.03, v)).toFixed(4)); seen.set(m, c); return c; };
const within = (o, p) => { for (; o; o = o.parent) if (o === p) return true; return false; }, shown = (o) => { for (; o && o !== body; o = o.parent) if (!o.visible) return false; return true; }, count = { cabin: 0, skin: 0, left: 0 }, attrs = {};
body.traverse((o) => {
  if (!o.isMesh || !o.geometry?.attributes?.position || o.isSkinnedMesh) return; const inner = within(o, G), m = [].concat(o.material)[0];
  const see = m.transparent || m.blending === T.AdditiveBlending || m.transmission > 0 || (inner && !m.isMeshStandardMaterial); if (see || !shown(o) || (inner && (Array.isArray(o.material) || o.isInstancedMesh || o.userData.cab === undefined))) { count.left++; return; }
  M.multiplyMatrices(inv, o.matrixWorld); const g = o.geometry; if (!g.boundingBox) g.computeBoundingBox(); box.copy(g.boundingBox).applyMatrix4(M); if (!box.intersectsBox(near)) return;
  const n = g.attributes.position.count, key = inner ? o.userData.cab + '#' + n : 'skin ' + o.name + ' ' + parts.length; if (!g.attributes.normal) g.computeVertexNormals();
  const p = { k: key, cabin: inner, name: m.name || '', two: m.side === T.DoubleSide, c: albedo(m), m: M.toArray(), n, pos: put(flat(g.attributes.position, 3)), nor: put(flat(g.attributes.normal, 3)) };
  if (inner && g.attributes.uv) p.uv = put(flat(g.attributes.uv, 2)); p.other = inner ? Object.keys(g.attributes).filter((a) => !/^(position|normal|uv|_lit)$/.test(a)) : []; for (const a of p.other) attrs[a] = (attrs[a] || 0) + 1;
  const ix = g.index ? Uint32Array.from(g.index.array) : Uint32Array.from({ length: n }, (_, i) => i); p.ni = ix.length; p.idx = put(ix); parts.push(p); count[inner ? 'cabin' : 'skin']++;
});
const head = new TextEncoder().encode(JSON.stringify({ parts, eye: e })), pad = (4 - (head.length + 4) % 4) % 4, all = new Blob([new Uint32Array([head.length]), head, new Uint8Array(pad), ...out]);
await fetch('/_dbg/out/${id}_dump.bin', { method: 'PUT', body: all }); console.log('DUMP', JSON.stringify({ ...count, attrs, MB: +(all.size / 1e6).toFixed(1), eye: e }));
`;
export function readParts(file) {
  const b = fs.readFileSync(file), n = b.readUInt32LE(0), H = JSON.parse(b.subarray(4, 4 + n).toString('utf8')), at = 4 + n + ((4 - (n + 4) % 4) % 4), base = b.buffer.slice(b.byteOffset + at, b.byteOffset + b.length);
  return { ...H, f32: (o, c) => new Float32Array(base, o, c), u32: (o, c) => new Uint32Array(base, o, c) };
}

if (!has('--nodump')) {
  const S = path.join(W, `${id}_dump.json`); fs.rmSync(DUMP, { force: true });
  fs.writeFileSync(S, JSON.stringify([{ name: 'dump', js: `(async()=>{for(let i=0;i<200&&!(window.sim&&sim.ac&&sim.ac.cockpit);i++)await new Promise(r=>setTimeout(r,250));${PAGE}})()`, settle: 1500, sample: 50 }]));
  lock('gpu.lock'); const r = spawnSync(process.execPath, ['tools/gpuperf.js', `f22.html?ac=${id}&auto=1&view=cockpit&nowarm=1&world=island&time=11&start=runway&quality=low&renderScale=0.5&nobatch=1&nocabin=1`, S, '3000', '640', '360'], { cwd: ROOT, env: { ...process.env, LOG: '1', MAXSEC: '170' }, encoding: 'utf8', maxBuffer: 1 << 26 }); unlock();
  console.log((r.stdout || '').split('\n').filter((l) => /DUMP|xception|eval error|TIMEOUT/.test(l)).join('\n').slice(0, 1500)); if (!fs.existsSync(DUMP)) { console.error('the page delivered nothing:\n' + (r.stdout || '').slice(-1800)); process.exit(1); }
}

// ---- one plain file for the light calculation
const D = readParts(DUMP);
{
  const { parts, f32, u32 } = D, doc = new Document(), buf = doc.createBuffer(), scene = doc.createScene('cabin'), mats = new Map(), tri = [0, 0];
  const mat = (p) => { const k = `${p.cabin ? 'cabin' : 'skin'}|${p.c.join()}|${p.two}`; if (!mats.has(k)) mats.set(k, doc.createMaterial(k).setBaseColorFactor([...p.c, 1]).setDoubleSided(p.two)); return mats.get(k); };
  const acc = (t, a) => doc.createAccessor().setType(t).setArray(a.slice()).setBuffer(buf);
  for (const p of parts) {
    const q = doc.createPrimitive().setMaterial(mat(p)).setAttribute('POSITION', acc('VEC3', f32(p.pos, p.n * 3))).setAttribute('NORMAL', acc('VEC3', f32(p.nor, p.n * 3))).setIndices(acc('SCALAR', u32(p.idx, p.ni)));
    if (p.uv != null) q.setAttribute('TEXCOORD_0', acc('VEC2', f32(p.uv, p.n * 2)));
    scene.addChild(doc.createNode(p.k).setMatrix(p.m).setMesh(doc.createMesh(p.k).addPrimitive(q))); tri[p.cabin ? 0 : 1] += p.ni / 3;
  }
  await new NodeIO().write(RAW, doc); console.log(`${parts.filter((p) => p.cabin).length} cockpit parts with ${Math.round(tri[0])} triangles, ${parts.filter((p) => !p.cabin).length} parts around it with ${Math.round(tri[1])}`);
}
lock('bake.lock');
{
  const [x, y, z] = D.eye, eyes = C.eyes === 'pair' ? [[x, y, z], [-x, y, z]] : [[x, y, z], [x - 0.12, y - 0.02, z - 0.08], [x + 0.12, y - 0.02, z - 0.08], [x, y - 0.12, z + 0.05]];
  const r = spawnSync(process.execPath, [path.join(ROOT, 'tools/gltf/cabinlight.mjs'), RAW, LIT, ...eyes.flatMap((e) => ['--eye', e.map((v) => +v.toFixed(3)).join()]), '--outside', '^skin', '--split', '0.08', '--fine', '0.02', '--max', String(C.max), '--low', '1', '--rays', has('--quick') ? '32' : arg('--rays', '128'), '--bounces', has('--quick') ? '3' : '4', '--threads', '4'], { cwd: ROOT, stdio: 'inherit' });
  if (r.status) { console.error('light calculation failed', r.status); process.exit(1); }
}
unlock();

// ---- back into parts
{
  const was = new Map(D.parts.filter((p) => p.cabin).map((p) => [p.k, p])), doc = await new NodeIO().read(LIT), list = [], out = []; let off = 0, split = 0, verts = 0, lost = 0;
  const put = (a) => { const o = off, b = Buffer.from(a.buffer, a.byteOffset, a.byteLength); out.push(b); off += b.length; if (off % 4) { const n = 4 - off % 4; out.push(Buffer.alloc(n)); off += n; } return o; };
  const f = (a) => { const s = a.getElementSize(), n = a.getCount(), o = new Float32Array(n * s), e = []; for (let i = 0; i < n; i++) { a.getElement(i, e); for (let k = 0; k < s; k++) o[i * s + k] = e[k]; } return o; };
  for (const node of doc.getRoot().listNodes()) {
    const old = was.get(node.getName()); if (!old) continue; const q = node.getMesh().listPrimitives()[0], n = q.getAttribute('POSITION').getCount(), lit = q.getAttribute('_LIT')?.getArray(); if (!lit) { lost++; continue; } const e = { k: old.k, n, lit: put(new Uint8Array(lit)) };
    if (n !== old.n) {
      if (old.other.length) console.log('attributes lost in a part with finer triangles:', old.k, old.name, old.other.join());
      e.pos = put(f(q.getAttribute('POSITION'))); e.nor = put(Int8Array.from(f(q.getAttribute('NORMAL')), (v) => Math.round(Math.max(-1, Math.min(1, v)) * 127))); if (q.getAttribute('TEXCOORD_0')) e.uv = put(f(q.getAttribute('TEXCOORD_0')));
      const ix = q.getIndices().getArray(); e.big = n > 65535; e.tris = ix.length / 3; e.idx = put(e.big ? Uint32Array.from(ix) : Uint16Array.from(ix)); split++;
    }
    verts += n; list.push(e);
  }
  const head = Buffer.from(JSON.stringify({ parts: list })), n = Buffer.alloc(4); n.writeUInt32LE(head.length); fs.writeFileSync(OUT, Buffer.concat([n, head, Buffer.alloc((4 - (head.length + 4) % 4) % 4), ...out]));
  console.log(`${path.relative(ROOT, OUT)}: ${list.length} parts (${split} with finer triangles, ${lost} without light), ${verts} vertices, ${(fs.statSync(OUT).size / 1e6).toFixed(1)} MB`);
}
if (!has('--keep')) for (const f of [DUMP, RAW, LIT]) fs.rmSync(f, { force: true });
