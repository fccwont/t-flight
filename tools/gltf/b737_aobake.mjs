// Bakes per-vertex ambient occlusion into the 737 flight deck (assets/models/b737pit.glb, hakai315) offline in node.
// Usage (repo root): node tools/gltf/b737_aobake.mjs <in.glb> <out.glb> [--stats]
// 1. big triangles (panels, lining, glareshield) are split until no edge is longer than SPLIT (crack-free: an edge is
//    split by its length alone, so both neighbours agree), so the AO has vertices to live on;
// 2. every vertex casts RAYS cosine-weighted rays (own BVH over all opaque triangles, 12 worker threads);
// 3. the result goes into a custom attribute _OCC (normalized uint8, 0 = open, 1 = fully occluded) that
//    sim/aircraft/b737/b737Look.js reads as `_occ` (a missing attribute reads 0 = no darkening).
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRMeshQuantization } from '@gltf-transform/extensions';
import { Worker, isMainThread, parentPort, workerData } from 'worker_threads';
import os from 'os';
import { fileURLToPath } from 'url';

const S = 1.85; // pit units -> body metres
const SPLIT = 0.055 / S; // max edge after subdivision (5.5 cm)
const REACH = 0.42 / S; // AO ray length (42 cm)
const RAYS = 48;

// ------------------------------------------------------------------ worker: trace a range of receiver vertices
function trace({ TR, NB, NI, ORD, P, N, OUT, BUR, from, to }) {
  const stack = new Int32Array(256);
  function cast(ox, oy, oz, dx, dy, dz, tmax) {
    const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz;
    let best = tmax, sp = 0; stack[sp++] = 0;
    while (sp) {
      const n = stack[--sp], o6 = n * 6;
      let t1 = (NB[o6] - ox) * ix, t2 = (NB[o6 + 3] - ox) * ix; let tmin = Math.min(t1, t2), tm = Math.max(t1, t2);
      t1 = (NB[o6 + 1] - oy) * iy; t2 = (NB[o6 + 4] - oy) * iy; tmin = Math.max(tmin, Math.min(t1, t2)); tm = Math.min(tm, Math.max(t1, t2));
      t1 = (NB[o6 + 2] - oz) * iz; t2 = (NB[o6 + 5] - oz) * iz; tmin = Math.max(tmin, Math.min(t1, t2)); tm = Math.min(tm, Math.max(t1, t2));
      if (tm < Math.max(tmin, 0) || tmin > best) continue;
      if (NI[n * 3 + 2]) {
        const s = NI[n * 3], cnt = NI[n * 3 + 1];
        for (let i = s; i < s + cnt; i++) {
          const t = ORD[i] * 9;
          const e1x = TR[t + 3] - TR[t], e1y = TR[t + 4] - TR[t + 1], e1z = TR[t + 5] - TR[t + 2];
          const e2x = TR[t + 6] - TR[t], e2y = TR[t + 7] - TR[t + 1], e2z = TR[t + 8] - TR[t + 2];
          const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
          const det = e1x * px + e1y * py + e1z * pz; if (Math.abs(det) < 1e-14) continue;
          const id = 1 / det, sx = ox - TR[t], sy = oy - TR[t + 1], sz = oz - TR[t + 2];
          const u = (sx * px + sy * py + sz * pz) * id; if (u < 0 || u > 1) continue;
          const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
          const v = (dx * qx + dy * qy + dz * qz) * id; if (v < 0 || u + v > 1) continue;
          const tt = (e2x * qx + e2y * qy + e2z * qz) * id;
          if (tt > 2e-4 && tt < best) best = tt;
        }
      } else {
        // near child last on the stack (popped first)
        const l = NI[n * 3], r = NI[n * 3 + 1];
        const cl = (NB[l * 6] + NB[l * 6 + 3]) * dx + (NB[l * 6 + 1] + NB[l * 6 + 4]) * dy + (NB[l * 6 + 2] + NB[l * 6 + 5]) * dz;
        const cr = (NB[r * 6] + NB[r * 6 + 3]) * dx + (NB[r * 6 + 1] + NB[r * 6 + 4]) * dy + (NB[r * 6 + 2] + NB[r * 6 + 5]) * dz;
        if (cl < cr) { stack[sp++] = r; stack[sp++] = l; } else { stack[sp++] = l; stack[sp++] = r; }
      }
    }
    return best;
  }
  const dirs = [];
  for (let i = 0; i < RAYS; i++) { const u = (i + 0.5) / RAYS, phi = i * 2.399963, r = Math.sqrt(u); dirs.push([r * Math.cos(phi), r * Math.sin(phi), Math.sqrt(1 - u)]); }
  // every material of this model is double-sided and its normals are not reliable (lining / shell normals often point
  // out of the cabin): probe both hemispheres with 16 rays, bake the open side with all rays
  const occAt = (i, sg, step) => {
    let nx = N[i * 3] * sg, ny = N[i * 3 + 1] * sg, nz = N[i * 3 + 2] * sg;
    let tx, ty, tz;
    if (Math.abs(ny) < 0.9) { tx = nz; ty = 0; tz = -nx; } else { tx = 0; ty = -nz; tz = ny; }
    const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
    const bx = ny * tz - nz * ty, by = nz * tx - nx * tz, bz = nx * ty - ny * tx;
    const rot = ((i * 0.618034) % 1) * 6.2832, c = Math.cos(rot), s = Math.sin(rot);
    const ox = P[i * 3] + nx * 0.0015, oy = P[i * 3 + 1] + ny * 0.0015, oz = P[i * 3 + 2] + nz * 0.0015;
    let occ = 0, cnt = 0;
    for (let k = 0; k < RAYS; k += step) {
      const [x0, y0, z] = dirs[k];
      const x = x0 * c - y0 * s, y = x0 * s + y0 * c;
      const dx = tx * x + bx * y + nx * z, dy = ty * x + by * y + ny * z, dz = tz * x + bz * y + nz * z;
      const t = cast(ox, oy, oz, dx || 1e-9, dy || 1e-9, dz || 1e-9, REACH);
      if (t < REACH) { const f = 1 - t / REACH; occ += 0.4 + 0.6 * f * f; }
      cnt++;
    }
    return occ / cnt;
  };
  for (let i = from; i < to; i++) {
    const a = occAt(i, 1, 3), b = occAt(i, -1, 3);
    if (Math.min(a, b) > 0.8) { OUT[i] = 255; BUR[i] = 1; continue; } // buried in other geometry: filled from neighbours
    const occ = occAt(i, a <= b ? 1 : -1, 1) * RAYS;
    OUT[i] = Math.round(255 * Math.min(1, occ / RAYS));
  }
}

if (!isMainThread) {
  trace(workerData);
  parentPort.postMessage('done');
} else {
  const [inF, outF, flag] = process.argv.slice(2);
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const doc = await io.read(inF);
  const root = doc.getRoot();
  const t0 = Date.now();
  // nodes with meshes, world matrices, the cockpit's own drop rule (b737Cockpit.load)
  const items = [];
  const mul = (m, x, y, z) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
  const useCount = new Map();
  for (const node of root.listNodes()) { const me = node.getMesh(); if (me) useCount.set(me, (useCount.get(me) || 0) + 1); }
  for (const node of root.listNodes()) {
    let mesh = node.getMesh(); if (!mesh) continue;
    if (useCount.get(mesh) > 1) { mesh = mesh.clone(); for (const p of mesh.listPrimitives()) for (const s of p.listSemantics()) p.setAttribute(s, p.getAttribute(s).clone()); node.setMesh(mesh); }
    const M = node.getWorldMatrix();
    let mx = -1e9, mnz = 1e9;
    for (const p of mesh.listPrimitives()) { const a = p.getAttribute('POSITION').getArray(); for (let i = 0; i < a.length; i += 3) { const w = mul(M, a[i], a[i + 1], a[i + 2]); mx = Math.max(mx, w[0]); mnz = Math.min(mnz, w[2]); } }
    const drop = mx > 3 || mnz < -3;
    items.push({ node, mesh, M, drop });
  }
  console.log('items', items.length, 'dropped', items.filter((i) => i.drop).length, 'ms', Date.now() - t0);
  // ---- subdivision (receivers)
  let before = 0, after = 0;
  function subdivide(prim, sc) {
    const pos = Array.from(prim.getAttribute('POSITION').getArray());
    const nor = prim.getAttribute('NORMAL') ? Array.from(prim.getAttribute('NORMAL').getArray()) : null;
    const uv = prim.getAttribute('TEXCOORD_0') ? Array.from(prim.getAttribute('TEXCOORD_0').getArray()) : null;
    let idx = prim.getIndices() ? Array.from(prim.getIndices().getArray()) : [...Array(pos.length / 3).keys()];
    before += pos.length / 3;
    const L2 = (SPLIT / sc) ** 2;
    const len2 = (a, b) => { const dx = pos[a * 3] - pos[b * 3], dy = pos[a * 3 + 1] - pos[b * 3 + 1], dz = pos[a * 3 + 2] - pos[b * 3 + 2]; return dx * dx + dy * dy + dz * dz; };
    for (let pass = 0; pass < 7; pass++) {
      const mid = new Map();
      const M = (a, b) => {
        const k = a < b ? a * 4194304 + b : b * 4194304 + a;
        let m = mid.get(k);
        if (m === undefined) {
          m = pos.length / 3;
          for (let c = 0; c < 3; c++) pos.push((pos[a * 3 + c] + pos[b * 3 + c]) / 2);
          if (nor) { let x = nor[a * 3] + nor[b * 3], y = nor[a * 3 + 1] + nor[b * 3 + 1], z = nor[a * 3 + 2] + nor[b * 3 + 2]; const l = Math.hypot(x, y, z) || 1; nor.push(x / l, y / l, z / l); }
          if (uv) uv.push((uv[a * 2] + uv[b * 2]) / 2, (uv[a * 2 + 1] + uv[b * 2 + 1]) / 2);
          mid.set(k, m);
        }
        return m;
      };
      const out = []; let any = false;
      for (let t = 0; t < idx.length; t += 3) {
        const a = idx[t], b = idx[t + 1], c = idx[t + 2];
        const sab = len2(a, b) > L2, sbc = len2(b, c) > L2, sca = len2(c, a) > L2;
        const n = sab + sbc + sca;
        if (!n) { out.push(a, b, c); continue; }
        any = true;
        if (n === 3) { const ab = M(a, b), bc = M(b, c), ca = M(c, a); out.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca); continue; }
        if (n === 1) {
          if (sab) { const m = M(a, b); out.push(a, m, c, m, b, c); } else if (sbc) { const m = M(b, c); out.push(a, b, m, a, m, c); } else { const m = M(c, a); out.push(a, b, m, m, b, c); }
          continue;
        }
        // two edges: rotate so the unsplit edge is c-a
        let [p, q, r] = !sca ? [a, b, c] : !sab ? [b, c, a] : [c, a, b];
        const m1 = M(p, q), m2 = M(q, r);
        out.push(m1, q, m2, p, m1, m2, p, m2, r);
      }
      idx = out;
      if (!any) break;
    }
    after += pos.length / 3;
    const big = pos.length / 3 > 65535;
    prim.getAttribute('POSITION').setArray(new Float32Array(pos));
    if (nor) prim.getAttribute('NORMAL').setArray(new Float32Array(nor));
    if (uv) prim.getAttribute('TEXCOORD_0').setArray(new Float32Array(uv));
    if (prim.getIndices()) prim.getIndices().setArray(big ? new Uint32Array(idx) : new Uint32Array(idx));
    else prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(idx)).setBuffer(root.listBuffers()[0]));
  }
  const glassy = (mat) => !mat || mat.getAlphaMode() === 'BLEND' || /glass/i.test(mat.getName());
  for (const it of items) if (!it.drop) for (const p of it.mesh.listPrimitives()) if (!glassy(p.getMaterial())) { const t1 = Date.now(), b0 = after; subdivide(p, Math.hypot(it.M[0], it.M[1], it.M[2])); if (Date.now() - t1 > 1000) console.log('slow', it.node.getName(), p.getAttribute('POSITION').getCount(), after - b0, Date.now() - t1); }
  console.log('vertices', before, '->', after, 'ms', Date.now() - t0);
  if (flag === '--stats') process.exit(0);
  // ---- occluders (world = pit model space)
  const tris = [];
  for (const it of items) {
    if (it.drop || /^Text/.test(it.node.getName())) continue;
    for (const p of it.mesh.listPrimitives()) {
      if (glassy(p.getMaterial())) continue;
      const a = p.getAttribute('POSITION').getArray(), ix = p.getIndices()?.getArray();
      const W = []; for (let i = 0; i < a.length; i += 3) W.push(mul(it.M, a[i], a[i + 1], a[i + 2]));
      const n = ix ? ix.length : W.length;
      for (let t = 0; t < n; t += 3) for (let k = 0; k < 3; k++) tris.push(...W[ix ? ix[t + k] : t + k]);
    }
  }
  const NT = tris.length / 9;
  const TR = new Float32Array(new SharedArrayBuffer(NT * 36)); TR.set(tris); tris.length = 0;
  console.log('occluder tris', NT);
  // ---- BVH: spatial-midpoint split on the longest centroid axis, leaves <= 4
  const ORD = new Uint32Array(new SharedArrayBuffer(NT * 4)), cen = new Float32Array(NT * 3);
  for (let i = 0; i < NT; i++) { ORD[i] = i; for (let k = 0; k < 3; k++) cen[i * 3 + k] = (TR[i * 9 + k] + TR[i * 9 + 3 + k] + TR[i * 9 + 6 + k]) / 3; }
  const nb = [], ni = [];
  function build(s, e) {
    const id = ni.length / 3; ni.push(0, 0, 0); nb.push(0, 0, 0, 0, 0, 0);
    let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9], cmn = [1e9, 1e9, 1e9], cmx = [-1e9, -1e9, -1e9];
    for (let i = s; i < e; i++) {
      const t = ORD[i];
      for (let v = 0; v < 9; v += 3) for (let k = 0; k < 3; k++) { const q = TR[t * 9 + v + k]; if (q < mn[k]) mn[k] = q; if (q > mx[k]) mx[k] = q; }
      for (let k = 0; k < 3; k++) { const q = cen[t * 3 + k]; if (q < cmn[k]) cmn[k] = q; if (q > cmx[k]) cmx[k] = q; }
    }
    for (let k = 0; k < 3; k++) { nb[id * 6 + k] = mn[k]; nb[id * 6 + 3 + k] = mx[k]; }
    if (e - s <= 4) { ni[id * 3] = s; ni[id * 3 + 1] = e - s; ni[id * 3 + 2] = 1; return id; }
    const ax = cmx[0] - cmn[0] > cmx[1] - cmn[1] ? (cmx[0] - cmn[0] > cmx[2] - cmn[2] ? 0 : 2) : (cmx[1] - cmn[1] > cmx[2] - cmn[2] ? 1 : 2);
    const sp = (cmn[ax] + cmx[ax]) / 2;
    let i = s, j = e - 1;
    while (i <= j) { if (cen[ORD[i] * 3 + ax] < sp) i++; else { const tmp = ORD[i]; ORD[i] = ORD[j]; ORD[j] = tmp; j--; } }
    let m = i;
    if (m === s || m === e) m = (s + e) >> 1; // all centroids equal on that axis
    const l = build(s, m), r = build(m, e);
    ni[id * 3] = l; ni[id * 3 + 1] = r; ni[id * 3 + 2] = 0;
    return id;
  }
  build(0, NT);
  const NB = new Float32Array(new SharedArrayBuffer(nb.length * 4)); NB.set(nb);
  const NI = new Int32Array(new SharedArrayBuffer(ni.length * 4)); NI.set(ni);
  console.log('bvh nodes', NI.length / 3, 'ms', Date.now() - t0);
  // ---- receivers: all vertices of all kept primitives, world space
  const recv = [];
  let NV = 0;
  for (const it of items) {
    if (it.drop) continue;
    for (const p of it.mesh.listPrimitives()) { const c = p.getAttribute('POSITION').getCount(); recv.push({ p, it, off: NV, c, skip: glassy(p.getMaterial()) || !p.getAttribute('NORMAL') }); NV += c; }
  }
  const P = new Float32Array(new SharedArrayBuffer(NV * 12)), N = new Float32Array(new SharedArrayBuffer(NV * 12)), OUT = new Uint8Array(new SharedArrayBuffer(NV)), BUR = new Uint8Array(new SharedArrayBuffer(NV));
  for (const r of recv) {
    if (r.skip) continue;
    const a = r.p.getAttribute('POSITION').getArray(), n = r.p.getAttribute('NORMAL').getArray(), M = r.it.M;
    for (let i = 0; i < r.c; i++) {
      const w = mul(M, a[i * 3], a[i * 3 + 1], a[i * 3 + 2]);
      P.set(w, (r.off + i) * 3);
      // normal: upper 3x3 (uniform-scale / rotation only in this model) then normalise
      const x = n[i * 3], y = n[i * 3 + 1], z = n[i * 3 + 2];
      let nx = M[0] * x + M[4] * y + M[8] * z, ny = M[1] * x + M[5] * y + M[9] * z, nz = M[2] * x + M[6] * y + M[10] * z;
      const l = Math.hypot(nx, ny, nz) || 1; N.set([nx / l, ny / l, nz / l], (r.off + i) * 3);
    }
  }
  console.log('receivers', NV);
  const W = Math.max(1, os.cpus().length - 1), CH = 20000;
  let next = 0, doneN = 0;
  await new Promise((res) => {
    const spawn = () => {
      if (next >= NV) return false;
      const from = next, to = Math.min(NV, next + CH); next = to;
      const w = new Worker(fileURLToPath(import.meta.url), { workerData: { TR, NB, NI, ORD, P, N, OUT, BUR, from, to } });
      w.on('message', () => { doneN += to - from; w.terminate(); if (((doneN / CH) | 0) % 10 === 0) process.stdout.write(`\r${(100 * doneN / NV).toFixed(0)}% ${((Date.now() - t0) / 1000) | 0}s `); if (!spawn() && doneN >= NV) res(); });
      w.on('error', (e) => { console.error(e); process.exit(1); });
      return true;
    };
    for (let i = 0; i < W; i++) spawn();
  });
  console.log('\ntraced', ((Date.now() - t0) / 1000).toFixed(0), 's');
  // buried vertices take the mean of their open neighbours (else their dark value smears over visible triangles),
  // then one light one-ring smoothing pass against ray noise
  function fixup(v, bur, ix) {
    if (!ix) return v;
    const n = v.length, adj = Array.from({ length: n }, () => []);
    for (let t = 0; t < ix.length; t += 3) for (let k = 0; k < 3; k++) { const a = ix[t + k], b = ix[t + (k + 1) % 3]; adj[a].push(b); adj[b].push(a); }
    const f = Float32Array.from(v), ok = Uint8Array.from(bur, (x) => 1 - x);
    for (let pass = 0; pass < 6; pass++) {
      let left = 0;
      for (let i = 0; i < n; i++) {
        if (ok[i]) continue;
        let s = 0, c = 0; for (const j of adj[i]) if (ok[j]) { s += f[j]; c++; }
        if (c) { f[i] = s / c; ok[i] = 2; } else left++;
      }
      for (let i = 0; i < n; i++) if (ok[i] === 2) ok[i] = 1;
      if (!left) break;
    }
    for (let i = 0; i < n; i++) if (!ok[i]) f[i] = 60; // isolated buried part: mild
    const g = new Float32Array(n);
    for (let i = 0; i < n; i++) { let s = 0; for (const j of adj[i]) s += f[j]; g[i] = adj[i].length ? 0.5 * f[i] + 0.5 * s / adj[i].length : f[i]; }
    return Uint8Array.from(g, (x) => Math.round(x));
  }
  // ---- write _OCC (every opaque primitive, so batching keys stay equal)
  const buf = root.listBuffers()[0];
  let withAO = 0;
  for (const r of recv) {
    if (r.skip) continue;
    const arr = fixup(OUT.slice(r.off, r.off + r.c), BUR.subarray(r.off, r.off + r.c), r.p.getIndices()?.getArray());
    r.p.setAttribute('_OCC', doc.createAccessor().setType('SCALAR').setArray(arr).setNormalized(true).setBuffer(buf));
    withAO++;
  }
  console.log('primitives with AO', withAO, '/', recv.length);
  // smaller file: the model is untextured (UVs unused by the sim), normals as normalized int8 (KHR_mesh_quantization)
  doc.createExtension(KHRMeshQuantization).setRequired(true);
  for (const r of recv) {
    const uv = r.p.getAttribute('TEXCOORD_0'); if (uv) { r.p.setAttribute('TEXCOORD_0', null); }
    const n = r.p.getAttribute('NORMAL'); if (!n || n.getComponentType() !== 5126) continue;
    const a = n.getArray(), q = new Int8Array(a.length);
    for (let i = 0; i < a.length; i++) q[i] = Math.max(-127, Math.min(127, Math.round(a[i] * 127)));
    r.p.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(q).setNormalized(true).setBuffer(buf));
  }
  for (const a of root.listAccessors()) if (!a.listParents().some((p) => p !== root)) a.dispose();
  await io.write(outF, doc);
  console.log('written', outF, ((Date.now() - t0) / 1000).toFixed(0), 's');
}
