// The parts of the OpenHornet reference cockpit (F/A-18C in real size, https://www.OpenHornet.com, CC BY-NC-SA 4.0) in a size a game can use:
// screws and nuts nobody sees go, the others get few triangles, what is hidden behind the panels goes too.
//   node tools/gltf/jets/f18_oh.mjs            _dbg/f18/oh/ref.json + ref.bin (made by f18_step.mjs from the STEP file) -> _dbg/f18/oh/pit.json + pit.bin
// Frame of the result: the model frame of the outside model (x right, y up, z aft, metres).
import fs from 'node:fs';
import { MeshoptSimplifier } from 'meshoptimizer';

const DIR = '_dbg/f18/oh/', J = JSON.parse(fs.readFileSync(DIR + 'ref.json', 'utf8')), B = fs.readFileSync(DIR + 'ref.bin'), t0 = Date.now();
export const EYE = [0, 1.255, -3.52]; // (over the head-up display unit as in the real one: its upper edge 11 degrees below the horizon)
const put = (x, y, z) => [-x, z - 2.47, y - 10.10];
// springs, wires and rings inside the boxes (the other hidden parts are found by the pictures below)
const DROP = /^(Pogo|Solder|O-Ring|Retaining|Toggle switch pin|0\.138|No\. \d+ (Split|Flat)|GEN TIE Sticker)/;
const RULE = [ // name -> largest error in millimetres
  [/Phillips|Hex Head|Socket Head|^9\d+A\d+|MS21382|MS35333|MS204|Rivet|Washer/, 0.5], [/DZUS/, 0.45], [/^MS250|Threads/, 0.35], [/Toggle Lever|MS24524/, 0.16], [/Guard|cover/, 0.18], [/MS22073/, 0.25], [/Light Plate|Mount Plate|Mount Ref|SOLID/, 0.12],
];
await MeshoptSimplifier.ready;

// ---- parts of every assembly
const parts = []; for (const a of J.root.c[0].c) { const go = (n) => { for (const i of n.m || []) parts.push({ asm: a.name, i }); for (const c of n.c || []) go(c); }; go(a); }
const f32 = (o, n) => new Float32Array(B.buffer, B.byteOffset + o, n), u32 = (o, n) => new Uint32Array(B.buffer, B.byteOffset + o, n), out = []; let before = 0, after = 0;
for (const { asm, i } of parts) {
  const m = J.meshes[i], name = m.name || asm; before += m.t; if (DROP.test(m.name)) continue;
  const P = f32(m.p, m.n * 3), N = f32(m.nm, m.n * 3), I = u32(m.i, m.t * 3), at = new Map(), pos = [], idx = new Uint32Array(I.length);
  // one point per place (the normals are made anew)
  for (let k = 0; k < I.length; k++) { const v = I[k] * 3, key = `${Math.round(P[v] * 1e5)},${Math.round(P[v + 1] * 1e5)},${Math.round(P[v + 2] * 1e5)}`; let q = at.get(key); if (q === undefined) { q = pos.length / 3; at.set(key, q); pos.push(...put(P[v], P[v + 1], P[v + 2])); } idx[k] = q; } void N;
  const V = new Float32Array(pos), size = Math.hypot(...m.hi.map((x, k) => x - m.lo[k])), mm = (RULE.find(([r]) => r.test(name)) || [0, size > 0.3 ? 0.3 : size > 0.05 ? 0.15 : 0.12])[1];
  const [S] = MeshoptSimplifier.simplify(idx, V, 3, 0, mm / 1000, ['ErrorAbsolute']); if (S.length < 3) continue; after += S.length / 3;
  out.push({ name, asm, i, c: m.color || null, V, S });
  if (asm === 'COMPOUND') { const F = new Uint32Array(S.length); for (let t = 0; t < S.length; t += 3) { F[t] = S[t]; F[t + 1] = S[t + 2]; F[t + 2] = S[t + 1]; } out.push({ name, asm, i: i + 10000, c: m.color || null, V, S: F }); } // (skins without thickness: their inner side)
}
console.log(`${parts.length} parts, ${before} triangles -> ${out.length} parts, ${after} triangles, ${((Date.now() - t0) / 1000).toFixed(1)} s`);

// ---- what can be seen from the places where the head can be: pictures with numbers instead of colours, six sides of a cube around each eye
const W = 900, Z = new Float32Array(W * W), ID = new Int32Array(W * W), total = out.reduce((a, o) => a + o.S.length / 3, 0), seen = new Uint8Array(total), first = []; { let k = 0; for (const o of out) { first.push(k); k += o.S.length / 3; } }
const EYES = []; for (const x of [-0.16, 0, 0.16]) for (const [y, z] of [[0, 0], [0.10, -0.12], [-0.16, -0.22], [0.02, 0.12]]) EYES.push([EYE[0] + x, EYE[1] + y, EYE[2] + z]); EYES.push([-0.24, 1.02, -3.55], [0.24, 1.02, -3.55], [0, 0.86, -3.75]);
const SIDE = [[[1, 0, 0], [0, 1, 0], [0, 0, -1]], [[-1, 0, 0], [0, 1, 0], [0, 0, 1]], [[0, 0, 1], [0, 1, 0], [1, 0, 0]], [[0, 0, -1], [0, 1, 0], [-1, 0, 0]], [[1, 0, 0], [0, 0, -1], [0, -1, 0]], [[1, 0, 0], [0, 0, 1], [0, 1, 0]]]; // right, up, forward
const NEAR = 0.05, dot = (a, x, y, z) => a[0] * x + a[1] * y + a[2] * z;
for (const E of EYES) for (const [R, U, F] of SIDE) {
  Z.fill(0); ID.fill(-1);
  out.forEach((o, oi) => {
    const { V, S } = o, n = V.length / 3, X = new Float32Array(n), Y = new Float32Array(n), D = new Float32Array(n); for (let k = 0; k < n; k++) { const x = V[k * 3] - E[0], y = V[k * 3 + 1] - E[1], z = V[k * 3 + 2] - E[2], d = dot(F, x, y, z); D[k] = d; if (d > NEAR) { X[k] = (dot(R, x, y, z) / d * 0.5 + 0.5) * W; Y[k] = (0.5 - dot(U, x, y, z) / d * 0.5) * W; } }
    for (let t = 0; t < S.length; t += 3) {
      const a = S[t], b = S[t + 1], c = S[t + 2]; if (!(D[a] > NEAR && D[b] > NEAR && D[c] > NEAR)) continue; const ax = X[a], ay = Y[a], bx = X[b], by = Y[b], cx = X[c], cy = Y[c], A = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax); if (A >= 0) continue; // (seen from behind)
      const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5)), x1 = Math.min(W - 1, Math.floor(Math.max(ax, bx, cx) - 0.5)), y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5)), y1 = Math.min(W - 1, Math.floor(Math.max(ay, by, cy) - 0.5)); if (x1 < x0 || y1 < y0) continue; const ia = 1 / D[a], ib = 1 / D[b], ic = 1 / D[c];
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const px = x + 0.5, py = y + 0.5, u = ((bx - px) * (cy - py) - (by - py) * (cx - px)) / A, v = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) / A, w = 1 - u - v; if (u < -1e-6 || v < -1e-6 || w < -1e-6) continue; const q = u * ia + v * ib + w * ic, k = y * W + x; if (q > Z[k]) { Z[k] = q; ID[k] = first[oi] + t / 3; } }
    }
  });
  for (let k = 0; k < ID.length; k++) if (ID[k] >= 0) seen[ID[k]] = 1;
}
console.log(`seen from ${EYES.length} places: ${seen.reduce((a, b) => a + b, 0)} triangles, ${((Date.now() - t0) / 1000).toFixed(1)} s`);

// ---- a triangle stays when it or a neighbour of its own part was seen, or when it lies in the plane of one that was seen (small ones slip through the points of the pictures)
const key = (o, t) => { const g = (k) => [o.V[o.S[t + k] * 3], o.V[o.S[t + k] * 3 + 1], o.V[o.S[t + k] * 3 + 2]], [a, b, c] = [g(0), g(1), g(2)], u = b.map((x, k) => x - a[k]), v = c.map((x, k) => x - a[k]), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1; return { n: n.map((x) => x / l), d: (n[0] * a[0] + n[1] * a[1] + n[2] * a[2]) / l, m: [0, 1, 2].map((k) => (a[k] + b[k] + c[k]) / 3) }; };
const res = [], buf = []; let at = 0, kept = 0; out.forEach((o, oi) => {
  const T = o.S.length / 3, see = seen.subarray(first[oi], first[oi] + T); if (!see.some((x) => x)) return; const by = new Map(); for (let t = 0; t < T; t++) for (let k = 0; k < 3; k++) { const v = o.S[t * 3 + k]; if (!by.has(v)) by.set(v, []); by.get(v).push(t); }
  let stay = Uint8Array.from(see); for (let round = 0; round < 2; round++) { const next = Uint8Array.from(stay); for (let t = 0; t < T; t++) if (!stay[t]) { const q = key(o, t * 3); for (let k = 0; k < 3 && !next[t]; k++) for (const u of by.get(o.S[t * 3 + k])) if (stay[u]) { const p = key(o, u * 3); if (round === 0 || p.n[0] * q.n[0] + p.n[1] * q.n[1] + p.n[2] * q.n[2] > 0.9) { next[t] = 1; break; } } } stay = next; }
  // faces that look away from every eye
  const I = []; for (let t = 0; t < T; t++) { if (!stay[t]) continue; if (!see[t]) { const q = key(o, t * 3); if (!EYES.some((e) => q.n[0] * (e[0] - q.m[0]) + q.n[1] * (e[1] - q.m[1]) + q.n[2] * (e[2] - q.m[2]) > 0)) continue; } I.push(o.S[t * 3], o.S[t * 3 + 1], o.S[t * 3 + 2]); }
  const map = new Map(), P = [], X = I.map((v) => { let q = map.get(v); if (q === undefined) { q = map.size; map.set(v, q); P.push(o.V[v * 3], o.V[v * 3 + 1], o.V[v * 3 + 2]); } return q; }); if (!X.length) return; kept += X.length / 3;
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let k = 0; k < P.length; k++) { lo[k % 3] = Math.min(lo[k % 3], P[k]); hi[k % 3] = Math.max(hi[k % 3], P[k]); } const r = (a) => a.map((x) => +x.toFixed(4));
  res.push({ name: o.name, asm: o.asm, i: o.i, c: o.c && o.c.map((x) => +x.toFixed(3)), p: at, n: P.length / 3, x: at + P.length * 4, t: X.length / 3, lo: r(lo), hi: r(hi) }); buf.push(Buffer.from(new Float32Array(P).buffer), Buffer.from(new Uint32Array(X).buffer)); at += P.length * 4 + X.length * 4;
});
fs.writeFileSync(DIR + 'pit.bin', Buffer.concat(buf)); fs.writeFileSync(DIR + 'pit.json', JSON.stringify(res));
console.log(`${res.length} parts, ${kept} triangles stay, ${(at / 1e6).toFixed(1)} MB, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
const by = new Map(); for (const r of res) by.set(r.asm, (by.get(r.asm) || 0) + r.t); console.log([...by].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${v} ${k}`).join(' ; '));
