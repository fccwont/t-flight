// Outer skin of the B-2 round the crew station, in the body frame (x right, y up, z aft, metres), read from the outside model
// (assets/models/b2.glb): used for the lining of the cabin (b2_shell.mjs) and to keep the light out while it is baked.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

export async function skinOf(file = 'assets/models/b2.glb') {
  await MeshoptDecoder.ready; const d = await new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder }).read(file), air = [], glass = [], v = [];
  for (const n of d.getRoot().listNodes()) {
    const m = n.getMesh(); if (!m) continue; const M = n.getWorldMatrix(); for (const p of m.listPrimitives()) {
      const k = p.getMaterial()?.getName() || '', to = /airframe/i.test(k) && /airframe/i.test(n.getName() + (n.getParentNode?.()?.getName?.() || '')) ? air : /canopy|glass/i.test(k + n.getName() + (n.getParentNode?.()?.getName?.() || '')) ? glass : null; if (!to) continue;
      const a = p.getAttribute('POSITION'), x = p.getIndices(), at = (i) => { a.getElement(x ? x.getScalar(i) : i, v); const q = [0, 1, 2].map((c) => M[c] * v[0] + M[4 + c] * v[1] + M[8 + c] * v[2] + M[12 + c]); return [0.1 * q[2], 0.1 * (q[1] - 1), -0.1 * (q[0] + 2)]; };
      for (let i = 0; i < (x ? x.getCount() : a.getCount()); i += 3) to.push([at(i), at(i + 1), at(i + 2)]);
    }
  }
  return { air, glass };
}
export const hit = (o, d, [a, b, c]) => { const e1 = b.map((x, k) => x - a[k]), e2 = c.map((x, k) => x - a[k]), p = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]], det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2]; if (Math.abs(det) < 1e-12) return 0; const s = o.map((x, k) => x - a[k]), u = (s[0] * p[0] + s[1] * p[1] + s[2] * p[2]) / det; if (u < 0 || u > 1) return 0; const q = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]], w = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / det; if (w < 0 || u + w > 1) return 0; return (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) / det; };
// skin that has nothing above it, inside the box of the crew station (the model's own crude interior is under it)
export function topSkin(air, X = 1.75, Y = -0.6, Z = [-8.35, -3.3]) {
  const near = air.filter((t) => t.some((p) => Math.abs(p[0]) < X + 0.6 && p[2] > Z[0] - 0.8 && p[2] < Z[1] + 0.8 && p[1] > Y - 0.3)), out = [];
  for (const t of near) { const c = [0, 1, 2].map((k) => (t[0][k] + t[1][k] + t[2][k]) / 3); if (!(Math.abs(c[0]) < X && c[1] > Y && c[2] > Z[0] && c[2] < Z[1])) continue; const o = [c[0], c[1] + 0.005, c[2]]; if (near.some((q) => q !== t && hit(o, [0, 1, 0], q) > 0)) continue; out.push(t); }
  return out;
}
