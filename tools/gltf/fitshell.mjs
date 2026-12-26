// Keeps a cabin lining inside the skin of another model: used when the cabin and the exterior come from different sources.
//   const fit = await fitShell('assets/models/sr22.glb', { z0: -1.9, z1: 0.6, y: 0.2, gap: 0.012 });
//   p = fit([right, up, aft]);          // same frame as the glb; points already inside come back unchanged
// A point outside the skin, or closer than `gap`, is pulled towards the cabin axis (x = 0, y, z0..z1) until it sits `gap` inside.
// Points that would have to move further than `max` stay: something else than the skin is in the way there (wing spar, wheel well).
import fs from 'node:fs';

export async function skinTriangles(file, { skip = /^$/, z0 = -4, z1 = 4, half = 1.6 } = {}) {
  const { NodeIO } = await import('@gltf-transform/core'), { ALL_EXTENSIONS } = await import('@gltf-transform/extensions'), io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  try { const m = await import('meshoptimizer'); await m.MeshoptDecoder.ready; io.registerDependencies({ 'meshopt.decoder': m.MeshoptDecoder }); } catch { /* plain files do not need it */ }
  if (!fs.existsSync(file)) throw new Error('no such model: ' + file);
  const doc = await io.read(file), T = [];
  for (const n of doc.getRoot().listNodes()) {
    const me = n.getMesh(); if (!me) continue; const ud = n.getExtras() || {}; if (skip.test(`${n.getName()}|${ud.inst ?? ''}|${ud.obj ?? ''}`)) continue;
    const M = n.getWorldMatrix();
    for (const p of me.listPrimitives()) {
      const a = p.getAttribute('POSITION'), ix = p.getIndices(), c = ix ? ix.getCount() : a.getCount(), e = [], V = (i) => { a.getElement(ix ? ix.getScalar(i) : i, e); return [M[0] * e[0] + M[4] * e[1] + M[8] * e[2] + M[12], M[1] * e[0] + M[5] * e[1] + M[9] * e[2] + M[13], M[2] * e[0] + M[6] * e[1] + M[10] * e[2] + M[14]]; };
      for (let i = 0; i < c; i += 3) { const q = [V(i), V(i + 1), V(i + 2)]; if (q.every((v) => v[2] < z0) || q.every((v) => v[2] > z1) || q.every((v) => Math.abs(v[0]) > half)) continue; T.push(...q[0], ...q[1].map((v, k) => v - q[0][k]), ...q[2].map((v, k) => v - q[0][k])); }
    }
  }
  return Float64Array.from(T);
}

// distance (in lengths of d) to the first triangle from o along d, up to tmax
export function firstHit(T, o, d, tmax = 1e9) {
  let best = tmax;
  for (let t = 0; t < T.length; t += 9) {
    const px = d[1] * T[t + 8] - d[2] * T[t + 7], py = d[2] * T[t + 6] - d[0] * T[t + 8], pz = d[0] * T[t + 7] - d[1] * T[t + 6], det = T[t + 3] * px + T[t + 4] * py + T[t + 5] * pz; if (Math.abs(det) < 1e-14) continue;
    const i = 1 / det, sx = o[0] - T[t], sy = o[1] - T[t + 1], sz = o[2] - T[t + 2], u = (sx * px + sy * py + sz * pz) * i; if (u < -1e-6 || u > 1 + 1e-6) continue;
    const qx = sy * T[t + 5] - sz * T[t + 4], qy = sz * T[t + 3] - sx * T[t + 5], qz = sx * T[t + 4] - sy * T[t + 3], v = (d[0] * qx + d[1] * qy + d[2] * qz) * i; if (v < -1e-6 || u + v > 1 + 1e-6) continue;
    const h = (T[t + 6] * qx + T[t + 7] * qy + T[t + 8] * qz) * i; if (h > 1e-6 && h < best) best = h;
  }
  return best;
}

export async function fitShell(file, { z0, z1, y = 0.2, gap = 0.012, max = 0.12, skip } = {}) {
  const T = await skinTriangles(file, { skip, z0: z0 - 1.5, z1: z1 + 1.5 }), stat = { seen: 0, moved: 0, far: 0, most: 0 };
  const f = (p) => {
    const az = Math.min(z1, Math.max(z0, p[2])), o = [0, y, az], d = [p[0], p[1] - y, p[2] - az], L = Math.hypot(...d); stat.seen++; if (L < 0.08) return p;
    const h = firstHit(T, o, d, 1 + gap / L) * L; if (h >= L + gap) return p;
    const by = L + gap - h; if (by > max) { stat.far++; return p; } stat.moved++; stat.most = Math.max(stat.most, by); const k = (h - gap) / L; return [d[0] * k, y + d[1] * k, az + d[2] * k];
  };
  f.stat = stat; return f;
}
