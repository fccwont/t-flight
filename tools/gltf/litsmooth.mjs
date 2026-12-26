// Takes the ray noise out of baked cabin light (attribute _LIT, tools/gltf/cabinlight.mjs) and keeps its real edges.
//   node tools/gltf/litsmooth.mjs <in.glb> [out.glb]        a finished file; new bakes do it themselves
// 144 rays leave about +-0.04 in the square-root coded light of a vertex, clouds of a hand's width on a plain wall. Each
// vertex is averaged with its neighbours, the less the more their light, contact shading or normals really differ.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// P, N: 3 per vertex; I: triangle corners; L: 4 per vertex, square-root coded 0..1. Returns a new L.
export function smoothLit(P, N, I, L, { rounds = 10, noise = 0.1, contact = 0.2, buried = 0.4 } = {}) {
  const n = P.length / 3, at = new Map(), G = new Int32Array(n), gp = [], gn = [], gx = [], gc = [];
  for (let i = 0; i < n; i++) { // vertices split only for texture or shading reasons count as one
    const k = `${Math.round(P[i * 3] * 5e3)},${Math.round(P[i * 3 + 1] * 5e3)},${Math.round(P[i * 3 + 2] * 5e3)}`, l = at.get(k) || at.set(k, []).get(k);
    let g = l.find((q) => gn[q * 3] * N[i * 3] + gn[q * 3 + 1] * N[i * 3 + 1] + gn[q * 3 + 2] * N[i * 3 + 2] > 0.85);
    if (g === undefined) { g = gc.length; l.push(g); gc.push(0); for (let c = 0; c < 3; c++) { gp.push(P[i * 3 + c]); gn.push(N[i * 3 + c]); } gx.push(0, 0, 0, 0); }
    G[i] = g; gc[g]++; for (let c = 0; c < 4; c++) gx[g * 4 + c] += L[i * 4 + c];
  }
  const m = gc.length; let x = Float64Array.from(gx); for (let g = 0; g < m; g++) for (let c = 0; c < 4; c++) x[g * 4 + c] /= gc[g];
  const seen = new Set(), A = [], B = [], W = [], S = new Float64Array(m);
  for (let t = 0; t < I.length; t += 3) for (let k = 0; k < 3; k++) {
    let a = G[I[t + k]], b = G[I[t + (k + 1) % 3]]; if (a === b) continue; if (a > b) [a, b] = [b, a]; const key = a * m + b; if (seen.has(key)) continue; seen.add(key);
    const d = gn[a * 3] * gn[b * 3] + gn[a * 3 + 1] * gn[b * 3 + 1] + gn[a * 3 + 2] * gn[b * 3 + 2]; if (d < 0.5) continue;
    const w = d ** 6 / (0.01 + Math.hypot(gp[a * 3] - gp[b * 3], gp[a * 3 + 1] - gp[b * 3 + 1], gp[a * 3 + 2] - gp[b * 3 + 2])); A.push(a); B.push(b); W.push(w); S[a] += w; S[b] += w;
  }
  const code = (v, g) => Math.sqrt(v[g * 4] ** 2 + v[g * 4 + 1] ** 2);
  // a corner that sits inside another part (under a window seal, behind an armrest) is black and drags the visible triangle
  // next to it down, a row of dark teeth: it takes the light of its neighbours in the open instead
  const hid = Array.from({ length: m }, (_, g) => x[g * 4 + 3] < buried), y0 = new Float64Array(m * 4), q0 = new Float64Array(m); let filled = 0;
  for (let e = 0; e < A.length; e++) { const a = A[e], b = B[e]; if (hid[a] === hid[b]) continue; const [h, o] = hid[a] ? [a, b] : [b, a]; for (let c = 0; c < 4; c++) y0[h * 4 + c] += W[e] * x[o * 4 + c]; q0[h] += W[e]; }
  for (let g = 0; g < m; g++) if (hid[g] && q0[g]) { filled++; for (let c = 0; c < 4; c++) x[g * 4 + c] = y0[g * 4 + c] / q0[g]; }
  smoothLit.filled = (smoothLit.filled || 0) + filled;
  for (let r = 0; r <= rounds; r++) {
    const y = new Float64Array(m * 4), q = new Float64Array(m), own = 0.35;
    for (let g = 0; g < m; g++) { const s = S[g] * own || 1; q[g] = s; for (let c = 0; c < 4; c++) y[g * 4 + c] = x[g * 4 + c] * s; }
    for (let e = 0; e < A.length; e++) {
      const a = A[e], b = B[e], d = (code(x, a) - code(x, b)) / (r ? noise : noise * 2), f = (x[a * 4 + 3] - x[b * 4 + 3]) / contact, w = W[e] * Math.exp(-d * d - f * f);
      for (let c = 0; c < 4; c++) { y[a * 4 + c] += w * x[b * 4 + c]; y[b * 4 + c] += w * x[a * 4 + c]; } q[a] += w; q[b] += w;
    }
    for (let g = 0; g < m; g++) for (let c = 0; c < 4; c++) y[g * 4 + c] /= q[g];
    x = y;
  }
  const out = new Float32Array(n * 4); for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) out[i * 4 + c] = x[G[i] * 4 + c];
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { NodeIO } = await import('@gltf-transform/core'), { ALL_EXTENSIONS } = await import('@gltf-transform/extensions'), [IN, OUT = IN] = process.argv.slice(2);
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS), doc = await io.read(IN); let parts = 0, change = 0, count = 0;
  for (const me of doc.getRoot().listMeshes()) for (const p of me.listPrimitives()) {
    const l = p.getAttribute('_LIT'), P = p.getAttribute('POSITION'), N = p.getAttribute('NORMAL'); if (!l || !P || !N || !p.getIndices()) continue;
    const arr = (a) => { const s = a.getElementSize(), o = new Float32Array(a.getCount() * s), e = []; for (let i = 0; i < a.getCount(); i++) { a.getElement(i, e); for (let k = 0; k < s; k++) o[i * s + k] = e[k]; } return o; };
    const L = arr(l); if (L.every((v) => v === 1)) continue; const S = smoothLit(arr(P), arr(N), p.getIndices().getArray(), L), q = new Uint8Array(S.length);
    for (let i = 0; i < q.length; i++) { q[i] = Math.round(Math.min(1, Math.max(0, S[i])) * 255); change += Math.abs(S[i] - L[i]); } count += q.length; l.setArray(q).setNormalized(true); parts++;
  }
  await io.write(OUT, doc); console.log(`${path.basename(OUT)}: ${parts} parts, mean change ${(change / count).toFixed(4)}, ${smoothLit.filled || 0} hidden corners filled, ${(fs.statSync(OUT).size / 1e6).toFixed(1)} MB`);
}
