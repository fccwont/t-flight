// Position map of a textured material: for every texel the model position and normal (float32 x y z nx ny nz), the base
// for painting liveries by projection (tools/gltf/paint_concorde.py).
//   node tools/gltf/uvpos.mjs <glb> <material regexp> <size> <out.bin>
import fs from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dequantize } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
const [glb, re, size, out] = process.argv.slice(2), N = +size, R = new RegExp(re);
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder }).read(glb);
await doc.transform(dequantize());
const buf = new Float32Array(N * N * 6), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; let tris = 0;
for (const n of doc.getRoot().listNodes()) {
  const mesh = n.getMesh(); if (!mesh) continue; const m = n.getWorldMatrix();
  const X = (p, w) => [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + w * m[12 + r]);
  for (const p of mesh.listPrimitives()) {
    if (!R.test(p.getMaterial()?.getName() || '')) continue;
    const P = p.getAttribute('POSITION'), U = p.getAttribute('TEXCOORD_0'), Q = p.getAttribute('NORMAL'), I = p.getIndices(), V = [];
    for (let i = 0; i < P.getCount(); i++) { const a = X(P.getElement(i, []), 1), q = X(Q.getElement(i, []), 0), l = Math.hypot(...q) || 1, u = U.getElement(i, []); V.push([u[0] * N, u[1] * N, ...a, ...q.map((v) => v / l)]); a.forEach((v, k) => { lo[k] = Math.min(lo[k], v); hi[k] = Math.max(hi[k], v); }); }
    for (let t = 0; t < I.getCount(); t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => V[I.getScalar(t + k)]), d = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]); if (!d) continue; tris++;
      const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]) - 1)), x1 = Math.min(N - 1, Math.ceil(Math.max(a[0], b[0], c[0]) + 1)), y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]) - 1)), y1 = Math.min(N - 1, Math.ceil(Math.max(a[1], b[1], c[1]) + 1));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const w1 = ((x + 0.5 - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y + 0.5 - a[1])) / d, w2 = ((b[0] - a[0]) * (y + 0.5 - a[1]) - (x + 0.5 - a[0]) * (b[1] - a[1])) / d, w0 = 1 - w1 - w2, e = -1.2 / Math.sqrt(Math.abs(d)) - 0.002;
        if (w0 < e || w1 < e || w2 < e) continue;
        const o = (y * N + x) * 6; if (buf[o + 3] || buf[o + 4] || buf[o + 5]) { if (w0 < 0 || w1 < 0 || w2 < 0) continue; }
        for (let k = 0; k < 6; k++) buf[o + k] = w0 * a[2 + k] + w1 * b[2 + k] + w2 * c[2 + k];
      }
    }
  }
}
fs.writeFileSync(out, Buffer.from(buf.buffer)); console.log(tris, 'triangles', lo.map((v) => v.toFixed(2)), hi.map((v) => v.toFixed(2)));
