// Side consoles, throttle, side stick and ACES II seat of the FlightGear F-16 (github.com/NikolaiVChr/f16, GPL-2.0) as loose
// parts for the jets that have no FlightGear office of their own (sim/f22/f16parts.js) -> assets/models/f16_parts.glb.
// Input: _dbg/fgmil/f16pit.glb = Models/Cockpit of the F-16 converted by tools/gltf/ac2glb.mjs. The <select> variants are
// resolved for the block 50 (variant-id 5). Frame: x right, y up, z aft, FG origin. Usage: node tools/gltf/pack_f16parts.mjs
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS } from '@gltf-transform/extensions'; import { simplify, weld, prune } from '@gltf-transform/functions'; import { MeshoptSimplifier } from 'meshoptimizer';
import { evalCond } from '../../sim/aircraft/concorde/fgProps.js';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS), src = await io.read(path.join(ROOT, '_dbg/fgmil/f16pit.glb'));
const props = { 'sim/variant-id': 5, 'sim/variant-engine': 0 }, get = (p) => props[p.replace(/^\//, '').replace(/\[0\]/g, '')] ?? 0;
// [part, instance, object filter]
const PARTS = [['conL', /^LeftConsole$/], ['conR', /^RightConsole$/], ['auxL', /^LeftAuxConsole$/], ['thr', /^Throttle$/], ['stick', /^F-16-FS$/], ['chair', /^chair$/]];
const SKIP = /_canvas_|CANVAS|^light_|_light$|^slf-tst|^pitot-tubes$|^main-chute-ext|^flcs-|^stbygains|^(mal|adv|horiz-|flaperons-|rudder-dot)|freqDisplay|NUCLEAR|nuke/;
const doc = new Document(), buf = doc.createBuffer(), sc = doc.createScene('f16_parts'), mats = new Map(), out = new Map(), boxes = {};
const mat = (m) => { if (mats.has(m)) return mats.get(m); const n = doc.createMaterial(m.getName()).setBaseColorFactor(m.getBaseColorFactor()).setRoughnessFactor(0.75).setMetallicFactor(0).setDoubleSided(true), t = m.getBaseColorTexture();
  if (t) n.setBaseColorTexture(doc.createTexture(t.getName() || m.getName()).setMimeType(t.getMimeType()).setImage(t.getImage())); if (m.getAlphaMode() === 'MASK') n.setAlphaMode('MASK').setAlphaCutoff(0.4); mats.set(m, n); return n; };
const add = (part, prim, M, pick) => {
  const P = prim.getAttribute('POSITION'), N = prim.getAttribute('NORMAL'), U = prim.getAttribute('TEXCOORD_0'), C = prim.getAttribute('COLOR_0'), ix = prim.getIndices().getArray(), key = part + '|' + prim.getMaterial().getName() + (C ? 'c' : '');
  const at = (v, w) => [0, 1, 2].map((k) => M[k] * v[0] + M[4 + k] * v[1] + M[8 + k] * v[2] + w * M[12 + k]);
  let G = null; const map = new Map(); let n = 0; const b = [9, 9, 9, -9, -9, -9];
  for (let i = 0; i < ix.length; i += 3) {
    const v = [0, 1, 2].map((k) => at(P.getElement(ix[i + k], []), 1)); if (pick && !pick([0, 1, 2].map((k) => (v[0][k] + v[1][k] + v[2][k]) / 3))) continue;
    G ||= out.get(key) || out.set(key, { part, m: prim.getMaterial(), p: [], n: [], u: [], c: C ? [] : null, i: [] }).get(key); n++;
    for (let k = 0; k < 3; k++) { const q = ix[i + k]; let j = map.get(q); if (j == null) { j = G.p.length / 3; map.set(q, j); G.p.push(...v[k]); G.n.push(...at(N.getElement(q, []), 0)); G.u.push(...(U ? U.getElement(q, []) : [0, 0])); if (C) G.c.push(...C.getElement(q, []).slice(0, 3)); } G.i.push(j); for (let a = 0; a < 3; a++) { b[a] = Math.min(b[a], v[k][a]); b[a + 3] = Math.max(b[a + 3], v[k][a]); } }
  }
  return n ? b : null;
};
for (const n of src.getRoot().listNodes()) {
  const e = n.getExtras(), m = n.getMesh(); if (!m) continue; const M = n.getWorldMatrix();
  if (!e.inst) { for (const p of m.listPrimitives()) { add('conL', p, M, (c) => c[0] < -0.255 && c[1] < 0.24 && c[2] > -4.5 && c[2] < -3.6); add('conR', p, M, (c) => c[0] > 0.268 && c[1] < 0.22 && c[2] > -4.48 && c[2] < -3.6 && !(c[0] < 0.35 && c[2] < -4.32)); add('auxL', p, M, (c) => c[0] < -0.23 && c[2] < -4.5 && c[1] < 0.4); add('chair', p, M, (c) => Math.abs(c[0]) < 0.25 && c[2] > -4.25 && c[1] > 0.2); } continue; }
  const part = PARTS.find(([, re]) => re.test(e.inst))?.[0]; if (!part || SKIP.test(e.obj)) continue;
  if ((e.fg || []).some((a) => a.t === 'select' && a.cond && !evalCond(a.cond, get))) continue;
  for (const p of m.listPrimitives()) { const b = add(part, p, M); if (b && /switch|knob|^SW_|lever/i.test(e.obj)) boxes[e.obj] = b.map((v) => +v.toFixed(4)); }
}
const nodes = {};
for (const G of out.values()) {
  const A = (a, t) => doc.createAccessor().setBuffer(buf).setType(t).setArray(a), pr = doc.createPrimitive().setMaterial(mat(G.m)).setIndices(A(new Uint32Array(G.i), 'SCALAR')).setAttribute('POSITION', A(new Float32Array(G.p), 'VEC3')).setAttribute('NORMAL', A(new Float32Array(G.n), 'VEC3')).setAttribute('TEXCOORD_0', A(new Float32Array(G.u), 'VEC2'));
  if (G.c) pr.setAttribute('COLOR_0', A(new Float32Array(G.c), 'VEC3'));
  const N = (nodes[G.part] ||= (() => { const mesh = doc.createMesh(G.part), nd = doc.createNode(G.part).setMesh(mesh); sc.addChild(nd); return { mesh, t: 0 }; })()); N.mesh.addPrimitive(pr);
}
await MeshoptSimplifier.ready; await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: 0.35, error: 0.0006, lockBorder: false }), prune());
sc.setExtras({ boxes }); doc.getRoot().getAsset().copyright = 'GPL-2.0, FlightGear F-16 (NikolaiVChr/f16 contributors)';
const f = path.join(ROOT, 'assets/models/f16_parts.glb'); await io.setVertexLayout('separate').write(f, doc);
fs.writeFileSync(f.replace('.glb', '-LICENSE.txt'), `assets/models/f16_parts.glb
F-16 side consoles, throttle, side stick and ejection seat from the FlightGear F-16, https://github.com/NikolaiVChr/f16
(Models/Cockpit), (c) its contributors (see the repository history). Licence: GNU General Public License v2.0,
https://www.gnu.org/licenses/old-licenses/gpl-2.0.html . Converted by tools/gltf/ac2glb.mjs + pack_f16parts.mjs.
`);
for (const n of doc.getRoot().listNodes()) { let t = 0; const b = [9, 9, 9, -9, -9, -9]; for (const p of n.getMesh().listPrimitives()) { t += p.getIndices().getCount() / 3; const a = p.getAttribute('POSITION'), lo = a.getMin([]), hi = a.getMax([]); for (let k = 0; k < 3; k++) { b[k] = Math.min(b[k], lo[k]); b[k + 3] = Math.max(b[k + 3], hi[k]); } } console.log(n.getName(), t | 0, n.getMesh().listPrimitives().length + ' prims', b.map((v) => v.toFixed(2)).join()); }
console.log((fs.statSync(f).size / 1e6).toFixed(1) + 'MB', Object.keys(boxes).length, 'boxes');
