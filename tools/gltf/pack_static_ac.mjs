// Cheap static airliners for the earth airport generator (sim/world/earth/aptgen.js): each exterior glb is flattened
// into one mesh, its textures baked into vertex colours (base colour factor × texture at the vertex UV), welded and
// simplified with meshoptimizer into three LODs, nose tip at the origin, nose -> -z, wheels on y = 0, metres.
//   node tools/gltf/pack_static_ac.mjs   ->  assets/models/static/airliners.bin
// Format: u32 json length, json { models: [{ name, len, span, lods: [{ nv, ni, off }] }] }, then per LOD:
// Float32 xyz (nv*3), Int8 normal xyz pad (nv*4), Uint8 rgba (nv*4), Uint16|Uint32 indices (ni) — 4-byte aligned.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import sharp from 'sharp';
import { MeshoptSimplifier } from 'meshoptimizer';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
await MeshoptSimplifier.ready;
const REAL = { b737: 39.5 };
const MODELS = [['a320', 26000, 8000, 2200], ['b779', 34000, 10000, 2600], ['b77f', 32000, 10000, 2600], ['a380', 34000, 10000, 2800], ['b744', 24000, 9000, 2600], ['b737', 26000, 8000, 2200]].filter(([n]) => !process.env.ONLY || process.env.ONLY.split(',').includes(n));
const FILE = { b737: 'b737fg' };
// livery materials (sim/aircraft/liveries.js liveryMaterials): their UVs are kept and the vertex gets slot k + 1
// (Uint8 per vertex), so the runtime can paint the real airline textures (getLiveryTexture … { lo: true })
const LIV = { b737: ['737-800'], a320: ['Fuse-Main', 'engine-CFM56'], b779: ['AFR1', 'AFR3', 'AFR4', 'AFR5', 'AFR6', 'AFR8', 'AFR1rac'], b77f: ['AFR1', 'AFR3', 'AFR4', 'AFR5', 'AFR8'] };

// every textured material keeps its UVs: slot = texture layer + 1 (livery materials first), the model's own textures go to
// static/<name>_<layer>.webp and are sampled from one array texture (aptgen.js acLiv)
const TEXSIZE = { b744: 1024, a380: 1024 };
const texCache = new Map();
async function texData(tex) {
  if (!tex) return null;
  if (texCache.has(tex)) return texCache.get(tex);
  let d = null;
  try {
    const img = sharp(Buffer.from(tex.getImage())).resize(48, 48, { fit: 'fill' }).blur(1.2).ensureAlpha().raw();
    const { data, info } = await img.toBuffer({ resolveWithObject: true });
    d = { data, w: info.width, h: info.height };
  } catch (e) { d = null; }
  texCache.set(tex, d);
  return d;
}
const srgb2lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const lin2srgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

const out = [];
for (const [name, ...budgets] of MODELS) {
  const layers = (LIV[name] || []).slice(), layerTex = [], layerMask = [];
  const file = path.join(root, 'assets/models', (FILE[name] || name) + '.glb');
  const doc = await io.read(file);
  const P = [], N = [], C = [], I = [], UV = [], SL = [];
  let skipped = 0;
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const M = node.getWorldMatrix();
    const nm = (node.getName() + ' ' + mesh.getName()).toLowerCase();
    if (/cabin|seat|pilot|cockpit|_pit|shadow|beacon|strobe|glow|spiral|lod[12]/.test(nm)) { skipped++; continue; }
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMode() !== 4) continue;
      const pos = prim.getAttribute('POSITION'), nor = prim.getAttribute('NORMAL'), uv = prim.getAttribute('TEXCOORD_0'), col = prim.getAttribute('COLOR_0');
      if (!pos) continue;
      const mat = prim.getMaterial();
      const bc = mat ? mat.getBaseColorFactor() : [0.8, 0.8, 0.8, 1];
      if (mat && mat.getAlphaMode() === 'BLEND' && bc[3] < 0.35) { skipped++; continue; }
      const glass = mat && mat.getAlphaMode() === 'BLEND';
      if (mat && /spiral|^transparent$|^lightfuselage$/i.test(mat.getName())) { skipped++; continue; }
      const td = await texData(mat?.getBaseColorTexture());
      let slot = 0;
      if (mat?.getBaseColorTexture() && uv && !glass) {
        const mn = mat.getName();
        if (!layers.includes(mn)) layers.push(mn);
        slot = layers.indexOf(mn) + 1;
        layerTex[slot - 1] ||= mat.getBaseColorTexture(); layerMask[slot - 1] = mat.getAlphaMode() === 'MASK';
      }
      const base = P.length / 3, n = pos.getCount(), v = [0, 0, 0], nn = [0, 0, 0], t = [0, 0], cc = [1, 1, 1, 1];
      for (let i = 0; i < n; i++) {
        pos.getElement(i, v);
        const x = M[0] * v[0] + M[4] * v[1] + M[8] * v[2] + M[12], y = M[1] * v[0] + M[5] * v[1] + M[9] * v[2] + M[13], z = M[2] * v[0] + M[6] * v[1] + M[10] * v[2] + M[14];
        P.push(x, y, z);
        if (nor) { nor.getElement(i, nn); const a = M[0] * nn[0] + M[4] * nn[1] + M[8] * nn[2], b = M[1] * nn[0] + M[5] * nn[1] + M[9] * nn[2], c = M[2] * nn[0] + M[6] * nn[1] + M[10] * nn[2], l = Math.hypot(a, b, c) || 1; N.push(a / l, b / l, c / l); } else N.push(0, 1, 0);
        let r = bc[0], g = bc[1], b = bc[2];
        if (td && uv) {
          uv.getElement(i, t);
          const px = ((Math.floor((t[0] - Math.floor(t[0])) * td.w)) % td.w + td.w) % td.w, py = ((Math.floor((t[1] - Math.floor(t[1])) * td.h)) % td.h + td.h) % td.h, k = (py * td.w + px) * 4;
          r *= srgb2lin(td.data[k] / 255); g *= srgb2lin(td.data[k + 1] / 255); b *= srgb2lin(td.data[k + 2] / 255);
        }
        if (col) { col.getElement(i, cc); r *= cc[0]; g *= cc[1]; b *= cc[2]; }
        if (glass) { r = 0.03; g = 0.04; b = 0.05; }
        C.push(r, g, b);
        if (slot && uv) { uv.getElement(i, t); UV.push(t[0], t[1]); SL.push(slot); } else { UV.push(0, 0); SL.push(0); }
      }
      // one colour per part (average): sampled liveries turn blotchy on the simplified mesh
      { let sr = 0, sg = 0, sb = 0; for (let i = base; i < base + n; i++) { sr += C[i * 3]; sg += C[i * 3 + 1]; sb += C[i * 3 + 2]; }
        sr /= n; sg /= n; sb /= n; for (let i = base; i < base + n; i++) { C[i * 3] = sr; C[i * 3 + 1] = sg; C[i * 3 + 2] = sb; } }
      const idx = prim.getIndices();
      const det = M[0] * (M[5] * M[10] - M[6] * M[9]) - M[4] * (M[1] * M[10] - M[2] * M[9]) + M[8] * (M[1] * M[6] - M[2] * M[5]);
      const flip = det < 0;
      if (idx) for (let i = 0; i + 2 < idx.getCount(); i += 3) { const a = idx.getScalar(i), b = idx.getScalar(i + 1), c = idx.getScalar(i + 2); flip ? I.push(base + a, base + c, base + b) : I.push(base + a, base + b, base + c); }
      else for (let i = 0; i + 2 < n; i += 3) flip ? I.push(base + i, base + i + 2, base + i + 1) : I.push(base + i, base + i + 1, base + i + 2);
    }
  }
  // frame: the fin (highest vertices) sits at the tail end of the fuselage axis and centred across it
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < P.length; i += 3) { x0 = Math.min(x0, P[i]); x1 = Math.max(x1, P[i]); y0 = Math.min(y0, P[i + 1]); y1 = Math.max(y1, P[i + 1]); z0 = Math.min(z0, P[i + 2]); z1 = Math.max(z1, P[i + 2]); }
  let fx = 0, fz = 0, tn = 0;
  for (let i = 0; i < P.length; i += 3) if (P[i + 1] > y0 + (y1 - y0) * 0.85) { fx += P[i] - (x0 + x1) / 2; fz += P[i + 2] - (z0 + z1) / 2; tn++; }
  fx /= tn * (x1 - x0); fz /= tn * (z1 - z0);
  const alongX = name === 'b737' ? false : Math.abs(fx) > Math.abs(fz);
  const tailPos = (alongX ? fx : fz) > 0; // tail towards +axis
  // map to: nose at -z, tail +z; origin x centre, y = wheels, z = nose tip
  const sc = REAL[name] ? REAL[name] / (alongX ? x1 - x0 : z1 - z0) : 1;
  const L = (alongX ? x1 - x0 : z1 - z0) * sc, S = (alongX ? z1 - z0 : x1 - x0) * sc;
  const Q = new Float32Array(P.length), NN = new Float32Array(N.length);
  for (let i = 0; i < P.length; i += 3) {
    let a = alongX ? P[i] : P[i + 2], b = alongX ? P[i + 2] : P[i]; // a along, b across
    let na = alongX ? N[i] : N[i + 2], nb = alongX ? N[i + 2] : N[i];
    const amin = alongX ? x0 : z0, amax = alongX ? x1 : z1, bc = alongX ? (z0 + z1) / 2 : (x0 + x1) / 2;
    const zz = tailPos ? a - amin : amax - a;
    if (!tailPos) na = -na;
    // keep handedness: (x right, y up, z back) — when along is flipped, mirror across too to stay proper
    let xx = b - bc, nx = nb;
    const mirror = (alongX ? 1 : -1) * (tailPos ? 1 : -1) < 0;
    if (alongX) { xx = -xx; nx = -nx; } // x-along models: across axis z -> right = -z when tail = +x
    if (mirror) { /* rotation only: handled by the sign above */ }
    Q[i] = xx * sc; Q[i + 1] = (P[i + 1] - y0) * sc; Q[i + 2] = zz * sc;
    NN[i] = nx; NN[i + 1] = N[i + 1]; NN[i + 2] = na;
  }
  // a rotation must keep det = +1: x-along: (along, y, across) -> (z, y, -x) when tail +x; tail -x: z = -a, x = +across
  if (alongX && !tailPos) for (let i = 0; i < Q.length; i += 3) { Q[i] = -Q[i]; NN[i] = -NN[i]; }
  if (!alongX && !tailPos) for (let i = 0; i < Q.length; i += 3) { Q[i] = -Q[i]; NN[i] = -NN[i]; }
  // weld (position + colour quantised)
  const key = new Map(), remap = new Uint32Array(Q.length / 3), WP = [], WN = [], WC = [], WU = [], WS = [];
  for (let i = 0; i < Q.length / 3; i++) {
    const k = `${Math.round(Q[i * 3] * 200)},${Math.round(Q[i * 3 + 1] * 200)},${Math.round(Q[i * 3 + 2] * 200)},${Math.round(C[i * 3] * 20)},${Math.round(C[i * 3 + 1] * 20)},${Math.round(C[i * 3 + 2] * 20)},${SL[i]},${Math.round(NN[i * 3] * 3)},${Math.round(NN[i * 3 + 1] * 3)},${Math.round(NN[i * 3 + 2] * 3)},${Math.round(UV[i * 2] * 2048)},${Math.round(UV[i * 2 + 1] * 2048)}`;
    let j = key.get(k);
    if (j === undefined) { j = WP.length / 3; key.set(k, j); WP.push(Q[i * 3], Q[i * 3 + 1], Q[i * 3 + 2]); WN.push(NN[i * 3], NN[i * 3 + 1], NN[i * 3 + 2]); WC.push(C[i * 3], C[i * 3 + 1], C[i * 3 + 2]); WU.push(UV[i * 2], UV[i * 2 + 1]); WS.push(SL[i]); }
    remap[i] = j;
  }
  const idx0 = new Uint32Array(I.map((i) => remap[i]));
  const pos = new Float32Array(WP), colA = new Float32Array(WC.length / 3 * 9);
  // simplification attributes: colour, UV, slot (UV seams / slot borders weigh heavily so the livery mapping survives)
  for (let v = 0; v < WC.length / 3; v++) colA.set([WC[v * 3], WC[v * 3 + 1], WC[v * 3 + 2], WU[v * 2], WU[v * 2 + 1], WS[v], WN[v * 3], WN[v * 3 + 1], WN[v * 3 + 2]], v * 9);
  const lods = [];
  for (const budget of budgets) {
    const far = budget === budgets[2];
    let [ix] = MeshoptSimplifier.simplifyWithAttributes(idx0, pos, 3, colA, 9, far ? [0.2, 0.2, 0.2, 0.2, 0.2, 1, 0.05, 0.05, 0.05] : [0.4, 0.4, 0.4, 2, 2, 4, 0.25, 0.25, 0.25], null, budget * 3, budget === budgets[0] ? 0.01 : 0.05, far ? ['Prune', 'Permissive'] : budget === budgets[0] ? [] : ['Prune']); // (no pruning up close: it took door leaves and hatches out)
    if (process.env.VERB) console.log(`  ${name} strict ${ix.length / 3} of ${budget}`);
    // (LOD0: up to 48k strict triangles; the permissive pass tears small insets such as the 777's doors)
    if (ix.length / 3 > (budget === budgets[0] ? 48000 : budget * 1.6)) [ix] = MeshoptSimplifier.simplifyWithAttributes(idx0, pos, 3, colA, 9, [0.3, 0.3, 0.3, 0.6, 0.6, 2, 0.1, 0.1, 0.1], null, budget * 3, 0.05, ['Prune', 'Permissive']);
    // (LOD0: a stuck attribute simplification up to 2x the budget beats the sloppy fallback — b779 came out mangled)
    if (ix.length / 3 > (budget === budgets[0] ? 60000 : budget * 2)) { console.log(`  ${name}: attribute simplify stuck at ${ix.length / 3} tris -> sloppy`); [ix] = MeshoptSimplifier.simplifySloppy(idx0, pos, 3, null, budget * 3, 0.05); }
    // compact
    const used = new Map(), p = [], nrm = [], c = [], ii = [], uvo = [], slo = [];
    for (const v of ix) {
      let j = used.get(v);
      if (j === undefined) { j = p.length / 3; used.set(v, j); p.push(WP[v * 3], WP[v * 3 + 1], WP[v * 3 + 2]); nrm.push(WN[v * 3], WN[v * 3 + 1], WN[v * 3 + 2]); c.push(WC[v * 3], WC[v * 3 + 1], WC[v * 3 + 2]); uvo.push(WU[v * 2], WU[v * 2 + 1]); slo.push(WS[v]); }
      ii.push(j);
    }
    lods.push({ p, nrm, c, ii, uv: uvo, sl: slo });
  }
  console.log(`${name}: ${I.length / 3} tris (${skipped} parts skipped) -> ${lods.map((l) => l.ii.length / 3).join(' / ')} tris, length ${L.toFixed(1)} m span ${S.toFixed(1)} m, ${alongX ? 'x' : 'z'}-along tail ${tailPos ? '+' : '-'}`);
  const sz = TEXSIZE[name] || 512, tex = [];
  fs.mkdirSync(path.join(root, 'assets/models/static'), { recursive: true });
  for (let k = 0; k < layers.length; k++) {
    const f = `${name}_${k}.webp`, img = layerTex[k] && sharp(Buffer.from(layerTex[k].getImage())).resize(sz, sz, { fit: 'fill' });
    if (img) await (layerMask[k] ? img : img.removeAlpha()).webp({ quality: 86 }).toFile(path.join(root, 'assets/models/static', f));
    tex.push(img ? f : null);
  }
  console.log(`  layers: ${layers.join(', ')}`);
  out.push({ name, len: +L.toFixed(2), span: +S.toFixed(2), liv: (LIV[name] || []).length, texSize: sz, tex, lods });
}
// pack
const chunks = [], meta = { models: [] };
let off = 0;
const push = (buf) => { const pad = (4 - (buf.byteLength % 4)) % 4; chunks.push(Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength)); if (pad) chunks.push(Buffer.alloc(pad)); const o = off; off += buf.byteLength + pad; return o; };
for (const m of out) {
  const mm = { name: m.name, len: m.len, span: m.span, liv: m.liv, texSize: m.texSize, tex: m.tex, lods: [] };
  for (const l of m.lods) {
    const nv = l.p.length / 3;
    const n8 = new Int8Array(nv * 4), c8 = new Uint8Array(nv * 4);
    for (let i = 0; i < nv; i++) { for (let k = 0; k < 3; k++) { n8[i * 4 + k] = Math.round(l.nrm[i * 3 + k] * 127); c8[i * 4 + k] = Math.round(Math.min(1, lin2srgb(Math.min(1, l.c[i * 3 + k]))) * 255); } c8[i * 4 + 3] = 255; }
    const big = nv > 65535;
    const o = push(new Float32Array(l.p));
    push(n8); push(c8);
    push(big ? new Uint32Array(l.ii) : new Uint16Array(l.ii));
    const lod = { nv, ni: l.ii.length, off: o, i32: big };
    if (l.sl.some((v) => v)) { lod.uvOff = push(new Float32Array(l.uv)); lod.slotOff = push(new Uint8Array(l.sl)); }
    mm.lods.push(lod);
  }
  meta.models.push(mm);
}
const js = Buffer.from(JSON.stringify(meta));
const jpad = (4 - (js.length % 4)) % 4;
const head = Buffer.alloc(4); head.writeUInt32LE(js.length + jpad);
fs.mkdirSync(path.join(root, 'assets/models/static'), { recursive: true });
const dst = path.join(root, `assets/models/static/${process.env.OUT || 'airliners.bin'}`);
fs.writeFileSync(dst, Buffer.concat([head, js, Buffer.alloc(jpad, 32), ...chunks]));
console.log('->', dst, (fs.statSync(dst).size / 1024).toFixed(0), 'kB');
