// Daylight of the Learjet 35A's cabin. Its flight deck is put together in the page (the model's dash and seats plus
// sim/aircraft/jet/lj35Interior.js), so the finished cabin is taken from there, lit by cabinlight.mjs and stored part by part.
//   node tools/gltf/lj35_cabin.mjs [--quick] [--nodump] [--nobake]      (repo root; needs the test page _dbg/small/pit.mjs)
// Result: assets/models/lj35_cabin.bin, read by sim/aircraft/jet/lj35Cabin.js:
//   u32 length of the JSON, JSON { parts: [{ k: 'mesh name#its vertex count', n: vertices, lit, pos, nor, uv, idx, big, tris }] },
//   then the numbers (offsets from the first multiple of 4 after the JSON). Parts that needed no extra vertices carry only lit.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { NodeIO, Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), has = (f) => process.argv.includes(f);
const W = path.join(ROOT, '_dbg/lj35'), DUMP = path.join(ROOT, '_dbg/small/out/lj35_dump.bin'), RAW = path.join(W, 'raw.glb'), LIT = path.join(W, 'lit.glb'), OUT = path.join(ROOT, 'assets/models/lj35_cabin.bin');
fs.mkdirSync(W, { recursive: true });

// ---- runs in the page: every mesh of the cabin (light falls on it) and of the skin around it (keeps light out)
const PAGE = `
const model = sim.ac.model; sim.ac.setInterior?.(true); model.updateMatrixWorld(true);
const inv = new THREE.Matrix4().copy(model.matrixWorld).invert(), near = new THREE.Box3(new THREE.Vector3(-13.5, 0.2, -3), new THREE.Vector3(-2, 5, 3)), box = new THREE.Box3(), M = new THREE.Matrix4();
const parts = [], out = []; let off = 0;
const put = (a) => { const o = off; out.push(new Uint8Array(a.buffer, a.byteOffset, a.byteLength)); off += a.byteLength; if (off % 4) { const p = 4 - off % 4; out.push(new Uint8Array(p)); off += p; } return o; };
const flat = (a, n) => { const f = new Float32Array(a.count * n), g = ['getX', 'getY', 'getZ', 'getW']; for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) f[i * n + k] = a[g[k]](i); return f; };
const cv = document.createElement('canvas'); cv.width = cv.height = 8; const cx = cv.getContext('2d', { willReadFrequently: true }), lin = (c) => (c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4, seen = new Map();
const albedo = (m) => { if (seen.has(m)) return seen.get(m); let c = [m.color?.r ?? 0.3, m.color?.g ?? 0.3, m.color?.b ?? 0.3]; const im = m.map?.image; if (im?.width) try { cx.clearRect(0, 0, 8, 8); cx.drawImage(im, 0, 0, 8, 8); const d = cx.getImageData(0, 0, 8, 8).data, s = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) s[k] += lin(d[i + k]) / 64; c = c.map((v, k) => v * s[k]); } catch (e) { console.warn('texture', m.name, e.message); } c = c.map((v) => +Math.min(1, v).toFixed(4)); seen.set(m, c); return c; };
const dash = model.getObjectByName('LJ35_Dash'), inner = sim.ac.interior.root, pitRoot = sim.ac.cockpit.root, own = new Set(sim.ac.cabinMeshes || []), within = (o, p) => { for (; o; o = o.parent) if (o === p) return true; return false; };
const count = { cabin: 0, skin: 0, left: 0 }, names = new Set();
model.traverse((o) => {
  if (!o.isMesh || !o.geometry?.attributes?.position || o.userData.lj35Hidden) return;
  const m = [].concat(o.material)[0], see = m.transparent || /Glass/.test(m.name || ''); if (see || within(o, pitRoot)) { count.left++; return; }
  const cabin = /^Merged_pit_/.test(o.name) || within(o, dash) || /^lj35int_/.test(o.name) || own.has(o);
  if (cabin && (Array.isArray(o.material) || o.isInstancedMesh)) { count.left++; return; }
  M.multiplyMatrices(inv, o.matrixWorld); if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); box.copy(o.geometry.boundingBox).applyMatrix4(M); if (!box.intersectsBox(near)) return;
  const g = o.geometry, n = g.attributes.position.count, key = o.name + '#' + n; if (cabin && names.has(key)) { console.warn('two parts are called', key); return; } names.add(key);
  if (!g.attributes.normal) g.computeVertexNormals();
  const p = { k: key, cabin, name: m.name || '', two: m.side === THREE.DoubleSide, c: albedo(m), m: M.toArray(), n, pos: put(flat(g.attributes.position, 3)), nor: put(flat(g.attributes.normal, 3)) };
  if (cabin && g.attributes.uv) p.uv = put(flat(g.attributes.uv, 2)); p.other = Object.keys(g.attributes).filter((a) => !/^(position|normal|uv|aAO|_lit)$/.test(a));
  const ix = g.index ? Uint32Array.from(g.index.array) : Uint32Array.from({ length: n }, (_, i) => i); p.ni = ix.length; p.idx = put(ix); parts.push(p); count[cabin ? 'cabin' : 'skin']++;
});
const head = new TextEncoder().encode(JSON.stringify({ parts })), pad = (4 - (head.length + 4) % 4) % 4, all = new Blob([new Uint32Array([head.length]), head, new Uint8Array(pad), ...out]);
await fetch('/_dbg/small/out/lj35_dump.bin', { method: 'PUT', body: all }); return { ...count, MB: +(all.size / 1e6).toFixed(1) };
`;

export function readParts(file) {
  const b = fs.readFileSync(file), n = b.readUInt32LE(0), H = JSON.parse(b.subarray(4, 4 + n).toString('utf8')), at = 4 + n + ((4 - (n + 4) % 4) % 4), base = b.buffer.slice(b.byteOffset + at, b.byteOffset + b.length);
  return { parts: H.parts, f32: (o, c) => new Float32Array(base, o, c), u32: (o, c) => new Uint32Array(base, o, c) };
}

if (!has('--nodump')) {
  fs.writeFileSync(path.join(W, 'dump.js'), PAGE); fs.rmSync(DUMP, { force: true });
  const s = execFileSync(process.execPath, ['_dbg/small/pit.mjs', 'lj35dump', 'lj35', '0,0', 'ao=0'], { cwd: ROOT, env: { ...process.env, JSFILE: '_dbg/lj35/dump.js', MAXSEC: '240' }, encoding: 'utf8' });
  console.log(s.split('\n').filter((l) => /JSFILE|warn|ERR|two parts|texture/.test(l)).join('\n'));
  if (!fs.existsSync(DUMP)) { console.error('the page delivered nothing:\n' + s.slice(-2000)); process.exit(1); }
}

// ---- one plain file for the light calculation
{
  const { parts, f32, u32 } = readParts(DUMP), doc = new Document(), buf = doc.createBuffer(), scene = doc.createScene('cabin'), mats = new Map(), tri = [0, 0];
  const mat = (p) => { const k = `${p.cabin ? 'cabin' : 'skin'}|${p.c.join()}|${p.two}`; if (!mats.has(k)) mats.set(k, doc.createMaterial(k).setBaseColorFactor([...p.c, 1]).setDoubleSided(p.two)); return mats.get(k); };
  const acc = (t, a) => doc.createAccessor().setType(t).setArray(a.slice()).setBuffer(buf);
  for (const p of parts) {
    if (p.other.length) console.log('attributes left out:', p.k, p.other.join());
    const q = doc.createPrimitive().setMaterial(mat(p)).setAttribute('POSITION', acc('VEC3', f32(p.pos, p.n * 3))).setAttribute('NORMAL', acc('VEC3', f32(p.nor, p.n * 3))).setIndices(acc('SCALAR', u32(p.idx, p.ni)));
    if (p.uv != null) q.setAttribute('TEXCOORD_0', acc('VEC2', f32(p.uv, p.n * 2)));
    scene.addChild(doc.createNode(p.k).setMatrix(p.m).setMesh(doc.createMesh(p.k).addPrimitive(q))); tri[p.cabin ? 0 : 1] += p.ni / 3;
  }
  await new NodeIO().write(RAW, doc); console.log(`${parts.filter((p) => p.cabin).length} cabin parts with ${Math.round(tri[0])} triangles, ${parts.filter((p) => !p.cabin).length} parts of the skin with ${Math.round(tri[1])}`);
}

if (!has('--nobake')) execFileSync(process.execPath, [path.join(ROOT, 'tools/gltf/cabinlight.mjs'), RAW, LIT, '--eye', '-9.72,2.72,0.27', '--eye', '-9.72,2.72,-0.27', '--eye', '-7.55,2.62,0.32', '--eye', '-5.75,2.6,0', '--outside', '^skin', '--split', '0.12', '--fine', '0.03', '--max', '190000', '--low', '1', ...(has('--quick') ? ['--rays', '32', '--bounces', '3'] : [])], { cwd: ROOT, stdio: 'inherit' });

// ---- back into parts
{
  const { parts } = readParts(DUMP), was = new Map(parts.filter((p) => p.cabin).map((p) => [p.k, p])), doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(LIT), list = [], out = []; let off = 0, split = 0, verts = 0;
  const put = (a) => { const o = off, b = Buffer.from(a.buffer, a.byteOffset, a.byteLength); out.push(b); off += b.length; if (off % 4) { const n = 4 - off % 4; out.push(Buffer.alloc(n)); off += n; } return o; };
  const f = (a) => { const s = a.getElementSize(), n = a.getCount(), o = new Float32Array(n * s), e = []; for (let i = 0; i < n; i++) { a.getElement(i, e); for (let k = 0; k < s; k++) o[i * s + k] = e[k]; } return o; };
  for (const node of doc.getRoot().listNodes()) {
    const old = was.get(node.getName()); if (!old) continue; const q = node.getMesh().listPrimitives()[0], n = q.getAttribute('POSITION').getCount(), lit = q.getAttribute('_LIT').getArray(), e = { k: old.k, n, lit: put(new Uint8Array(lit)) };
    if (n !== old.n) {
      e.pos = put(f(q.getAttribute('POSITION'))); e.nor = put(Int8Array.from(f(q.getAttribute('NORMAL')), (v) => Math.round(Math.max(-1, Math.min(1, v)) * 127))); if (q.getAttribute('TEXCOORD_0')) e.uv = put(f(q.getAttribute('TEXCOORD_0')));
      const ix = q.getIndices().getArray(); e.big = n > 65535; e.tris = ix.length / 3; e.idx = put(e.big ? Uint32Array.from(ix) : Uint16Array.from(ix)); split++;
    }
    verts += n; list.push(e);
  }
  const head = Buffer.from(JSON.stringify({ parts: list })), n = Buffer.alloc(4); n.writeUInt32LE(head.length); fs.writeFileSync(OUT, Buffer.concat([n, head, Buffer.alloc((4 - (head.length + 4) % 4) % 4), ...out]));
  console.log(`${path.relative(ROOT, OUT)}: ${list.length} parts (${split} with finer triangles), ${verts} vertices, ${(fs.statSync(OUT).size / 1e6).toFixed(1)} MB`);
}
