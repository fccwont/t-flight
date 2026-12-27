// Mikoyan MiG-29 (9-12): FlightGear MiG-29_9-12 (GPL-3.0), outside model and the real 9.12 office of one source.
// Two R-27R on the inner pylons, four R-73 on the outer ones (in the game: OM-7 and KM-2).
import fs from 'node:fs';
import { su27fix } from './su27fix.mjs';

const T = { T1: 2, T2: 2, T3: 4, T4: 4, T5: 4, T6: 4 };
const AUTHORS = 'FlightGear MiG-29 (9-12) by Sergey "Mercenary_Mercury" Salov (cockpit, systems, submodels), Enrique Laso Leon (outside model), Oleg Ard (liveries), FGUK crew, Frequent-F1yer and contributors (without its clock AChS-1, which has another licence: replaced by an own one)';

const PIT = '_dbg/mig29w/src912', FLOOR_Y = 0.06;
const LEG = { f: 0.3, main: -0.15, nose: -0.12 }; // stroke, and how far the free hanging leg reaches below the drawn (standing) one
const pts = (n) => { const o = [], v = []; for (const p of n.getMesh().listPrimitives()) { const a = p.getAttribute('POSITION'); for (let i = 0; i < a.getCount(); i++) { a.getElement(i, v); o.push(v.slice()); } } return o; };
const mean = (L) => L.reduce((s, p) => s.map((x, k) => x + p[k] / L.length), [0, 0, 0]);
// the torque links of a main leg: angles of both halves (about the x axis) for every position of the axle
function links(up, low) {
  const P = pts(up), Q = pts(low), top = Math.max(...P.map((p) => p[1])), aft = Math.max(...P.map((p) => p[2])), fwd = Math.min(...Q.map((p) => p[2]));
  const A = mean(P.filter((p) => p[1] > top - 0.03)), J = mean(P.filter((p) => p[2] > aft - 0.03)), B = mean(Q.filter((p) => p[2] < fwd + 0.03)), d = (p, q) => Math.hypot(p[1] - q[1], p[2] - q[2]), ang = (p, q) => Math.atan2(q[2] - p[2], q[1] - p[1]) * 57.29578;
  const L1 = d(A, J), L2 = d(J, B), u = [], w = []; for (let i = 0; i <= 12; i++) { const c = i / 12, y = B[1] + LEG.main + LEG.f * c, D = Math.hypot(A[1] - y, A[2] - B[2]), a = (L1 * L1 - L2 * L2 + D * D) / (2 * D), h = Math.sqrt(Math.max(0, L1 * L1 - a * a)), ey = (y - A[1]) / D, ez = (B[2] - A[2]) / D, q = [0, A[1] + ey * a + -ez * h, A[2] + ez * a + ey * h], q2 = [0, A[1] + ey * a + ez * h, A[2] + ez * a - ey * h], K = q[2] > q2[2] ? q : q2; u.push([c, ang(A, K) - ang(A, J)]); w.push([c, ang([0, y, B[2]], K) - ang(B, J)]); }
  return { A, B, u, w };
}

// Own small parts in plain colours: the twin red ejection handles of the K-36DM on their bracket in front of the cushion (the original
// seat has none; they lean forward, so the pilot sees them as two loops) and the two heel plates on the floor
function handles(doc, at = [0, 0.35, -3.668], tilt = -0.52) {
  const P = [], N = [], C = [], I = [], RED = [0.42, 0.016, 0.012], GREY = [0.2, 0.235, 0.245], DARK = [0.02, 0.021, 0.023], ORANGE = [0.55, 0.2, 0.03], c = Math.cos(tilt), s = Math.sin(tilt), FLOOR = 0.0515; let flat = false; const M = (p, w) => { if (flat) return p; const q = [p[0], p[1] * c - p[2] * s, p[1] * s + p[2] * c]; return w ? q.map((v, k) => v + at[k]) : q; };
  const add = (p, n, k) => { P.push(...M(p, true)); N.push(...M(n, false)); C.push(...k, 1); return P.length / 3 - 1; };
  // closed tube along a rounded loop in the plane of the bracket
  const tube = (side, cy, b, e, r, col, seg = 44, m = 10) => { // narrow at the foot, wide on top
    const at_ = (i) => { const w = side * (i / seg) * 2 * Math.PI, f = (v) => Math.sign(v) * Math.abs(v) ** e, y = f(Math.sin(w)), k = ((y + 1) / 2) ** 0.75, x0 = 0.0125, x1 = 0.036 + 0.05 * k; return [side * ((x0 + x1) / 2 + ((x1 - x0) / 2) * f(Math.cos(w))), cy + b * y, 0]; }, base = P.length / 3;
    for (let i = 0; i < seg; i++) { const p = at_(i), q = at_(i + 1), o = at_(i - 1 + seg), d = [q[0] - o[0], q[1] - o[1]], l = Math.hypot(...d) || 1, nx = d[1] / l, ny = -d[0] / l; for (let j = 0; j < m; j++) { const g = (j / m) * 2 * Math.PI, u = Math.cos(g), v = Math.sin(g), n = [nx * u, ny * u, v]; add([p[0] + n[0] * r, p[1] + n[1] * r, n[2] * r], n, col); } }
    for (let i = 0; i < seg; i++) for (let j = 0; j < m; j++) { const a1 = base + i * m + j, b1 = base + i * m + ((j + 1) % m), c1 = base + ((i + 1) % seg) * m + j, d1 = base + ((i + 1) % seg) * m + ((j + 1) % m); I.push(a1, c1, b1, b1, c1, d1); }
  };
  const box = (x0, y0, z0, x1, y1, z1, col) => { for (const [n, q] of [[[0, 0, 1], [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]], [[0, 0, -1], [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]]], [[1, 0, 0], [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]]], [[-1, 0, 0], [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]]], [[0, 1, 0], [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]]], [[0, -1, 0], [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]]]) { const k = q.map((p) => add(p, n, col)); I.push(k[0], k[1], k[2], k[0], k[2], k[3]); } };
  for (const q of [-1, 1]) { tube(q, 0.055, 0.045, 0.66, 0.0105, RED); box(q * 0.025 - 0.014, -0.004, -0.0125, q * 0.025 + 0.014, 0.014, 0.0125, DARK); }
  box(-0.088, -0.05, -0.012, 0.088, -0.003, 0.008, GREY); box(-0.075, -0.098, -0.01, 0.075, -0.05, 0.004, GREY); box(-0.032, -0.09, 0.004, 0.032, -0.014, 0.0095, ORANGE); for (const q of [-1, 1]) box(q * 0.06 - 0.006, -0.03, 0.008, q * 0.06 + 0.006, -0.018, 0.012, DARK);
  // heel plates: scuffed dark metal with raised edges and oval holes
  flat = true; const PLATE = [0.05, 0.053, 0.055], RIM = [0.085, 0.09, 0.093], WORN = [0.11, 0.113, 0.112], HOLE = [0.006, 0.006, 0.007];
  for (const q of [-1, 1]) { const X = q * 0.137, z0 = -4.56, z1 = -3.76, w = 0.054, Y = FLOOR + 0.0045; box(X - w, FLOOR, z0, X + w, Y, z1, PLATE); for (const e of [-1, 1]) box(X + e * w - 0.0035, FLOOR, z0, X + e * w + 0.0035, FLOOR + 0.02, z1, RIM); box(X - w, FLOOR, z0 - 0.006, X + w, FLOOR + 0.028, z0, RIM); for (const e of [-1, 1]) box(X + e * 0.0235 - 0.004, Y, z0 + 0.02, X + e * 0.0235 + 0.004, Y + 0.0006, z1 - 0.02, WORN);
    for (let i = 0; i < 6; i++) for (const e of [-1, 0, 1]) { const cx = X + e * 0.0365, cz = z0 + 0.08 + i * 0.125 + (e ? 0 : 0.055), k = [], h = Y + 0.0009; if (cz > z1 - 0.05) continue; for (let j = 0; j < 12; j++) { const g = (j / 12) * 2 * Math.PI; k.push(add([cx + 0.0075 * Math.cos(g), h, cz - Math.sign(Math.sin(g)) * (Math.abs(Math.sin(g)) > 0.01 ? 0.024 : 0) - 0.0075 * Math.sin(g)], [0, 1, 0], HOLE)); } for (let j = 1; j < 11; j++) I.push(k[0], k[j], k[j + 1]); } }
  const buf = doc.getRoot().listBuffers()[0], acc = (a, k) => doc.createAccessor().setBuffer(buf).setType(k).setArray(a), mat = doc.createMaterial('seat_handles').setRoughnessFactor(0.42).setMetallicFactor(0);
  doc.getRoot().listScenes()[0].addChild(doc.createNode('K-36DM handles').setMesh(doc.createMesh('K-36DM handles').addPrimitive(doc.createPrimitive().setMaterial(mat).setIndices(acc(new Uint32Array(I), 'SCALAR')).setAttribute('POSITION', acc(new Float32Array(P), 'VEC3')).setAttribute('NORMAL', acc(new Float32Array(N), 'VEC3')).setAttribute('COLOR_0', acc(new Float32Array(C), 'VEC4')))));
  return I.length / 3;
}

// Inside of the canopy: frame in cockpit paint, a smooth bow with bolts and a rubber seal over the faceted one, mirrors that reflect in black cases
// triangles that can be seen from behind through the open nozzles: Map primitive -> set of index offsets
function throughNozzles(R) {
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], T = [], seen = new Map();
  for (const n of R.listNodes()) { const m = n.getMesh(); if (!m) continue; const M = n.getWorldMatrix(); for (const p of m.listPrimitives()) {
    const a = p.getAttribute('POSITION'), I = p.getIndices(), w = []; for (let i = 0; i < a.getCount(); i++) { const v = a.getElement(i, []); w.push([0, 1, 2].map((c) => M[c] * v[0] + M[4 + c] * v[1] + M[8 + c] * v[2] + M[12 + c])); }
    for (let i = 0; i + 2 < (I ? I.getCount() : a.getCount()); i += 3) { const t = [0, 1, 2].map((j) => w[I ? I.getScalar(i + j) : i + j]); if (Math.max(...t.map((v) => v[2])) < 5.4 || Math.min(...t.map((v) => Math.abs(v[0]))) > 1.5 || Math.max(...t.map((v) => v[1])) < -1 || Math.min(...t.map((v) => v[1])) > 0.4) continue; T.push({ p, i, fg: !!n.getExtras().fg, a: t[0], e: sub(t[1], t[0]), f: sub(t[2], t[0]) }); }
  } }
  for (const s of [-1, 1]) for (let ax = -48; ax <= 48; ax += 16) for (let ay = -48; ay <= 48; ay += 16) {
    const d = [Math.tan((ax * Math.PI) / 180), Math.tan((ay * Math.PI) / 180), -1];
    for (let i = -12; i <= 12; i++) for (let j = -12; j <= 12; j++) { if (Math.hypot(i, j) > 12) continue;
      const o = [s * 0.843 + i * 0.033, -0.405 + j * 0.033, 7.12]; let k0 = 9, hit = null;
      for (const t of T) { if (t.a[0] * s < 0) continue; const h = cross(d, t.f), A = dot(t.e, h); if (A < 1e-9) continue; const q = sub(o, t.a), u = dot(q, h) / A; if (u < 0 || u > 1) continue; const r = cross(q, t.e), v = dot(d, r) / A; if (v < 0 || u + v > 1) continue; const k = dot(t.f, r) / A; if (k > 1e-4 && k < k0) { k0 = k; hit = t; } }
      if (hit && !hit.fg && k0 < 1.75) { if (!seen.has(hit.p)) seen.set(hit.p, new Set()); seen.get(hit.p).add(hit.i); } }
  }
  return seen;
}
const BOW = { // right half of the edge lines of the original bow, from the middle down to the rail
  A: [[0, 1.217, -3.984], [0.103, 1.212, -3.981], [0.199, 1.185, -3.971], [0.275, 1.137, -3.951], [0.342, 1.059, -3.922], [0.384, 0.966, -3.889], [0.413, 0.849, -3.841]],
  B: [[0, 1.177, -3.969], [0.092, 1.173, -3.965], [0.178, 1.148, -3.957], [0.245, 1.106, -3.939], [0.305, 1.036, -3.914], [0.342, 0.953, -3.884], [0.378, 0.849, -3.841]],
  E: [[0, 1.221, -3.925], [0.097, 1.216, -3.921], [0.188, 1.191, -3.912], [0.26, 1.146, -3.894], [0.329, 1.068, -3.866], [0.368, 0.979, -3.835], [0.387, 0.883, -3.801]],
  F: [[0, 1.241, -3.932], [0.103, 1.235, -3.928], [0.199, 1.209, -3.919], [0.275, 1.161, -3.899], [0.349, 1.079, -3.87], [0.39, 0.985, -3.837], [0.406, 0.883, -3.801]] };
function canopyIn(doc, by) {
  const R = doc.getRoot(), buf = R.listBuffers()[0], acc = (a, k) => doc.createAccessor().setBuffer(buf).setType(k).setArray(a), mat = (n, c, r, m) => doc.createMaterial(n).setBaseColorFactor([...c, 1]).setRoughnessFactor(r).setMetallicFactor(m);
  const paint = mat('canopy_in', [0.15, 0.195, 0.207], 0.55, 0), silver = mat('mirror', [0.72, 0.75, 0.78], 0.05, 1), black = mat('mirror_case', [0.02, 0.021, 0.022], 0.5, 0.1), steel = mat('bolts', [0.3, 0.31, 0.32], 0.35, 0.8);
  const V = (f, a, b) => a.map((x, k) => f(x, b?.[k])), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], go = (p, ...m) => { const q = p.slice(); for (const [d, l] of m) for (let k = 0; k < 3; k++) q[k] += d[k] * l; return q; };
  const can = by('Canopy'); let inside = 0;
  // faces of the frame that look at the pilot
  for (const p of can.getMesh().listPrimitives()) { const a = p.getAttribute('POSITION'), N = p.getAttribute('NORMAL'), I = p.getIndices(), keep = [], sel = [];
    for (let i = 0; i < I.getCount(); i += 3) { const q = [0, 1, 2].map((j) => I.getScalar(i + j)), P = mean(q.map((j) => a.getElement(j, []))), n = mean(q.map((j) => N.getElement(j, []))), eye = [0, 0.98, -3.3 + (P[2] + 3.3) * 0.8]; (dot(n, V((x, y) => x - y, eye, P)) > 0 ? sel : keep).push(...q); }
    if (!sel.length) continue; inside += sel.length / 3; can.getMesh().addPrimitive(p.clone().setIndices(acc(new Uint32Array(sel), 'SCALAR')).setMaterial(paint)); if (keep.length) p.setIndices(acc(new Uint32Array(keep), 'SCALAR')); else p.dispose(); }
  // smooth bow: section [front edge, lower face, slope to the glass, edge at the glass] along the four edge lines
  const at = (L, u) => { const g = (i) => { const q = L[Math.min(L.length - 1, Math.abs(i))]; return [i < 0 ? -q[0] : q[0], q[1], q[2]]; }, i = Math.min(Math.floor(u), L.length - 2), t = u - i, [a, b, c, d] = [g(i - 1), g(i), g(i + 1), i + 2 > L.length - 1 ? V((x, y) => 2 * x - y, g(i + 1), g(i)) : g(i + 2)]; return b.map((_, k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t)); };
  const pts_ = (u) => { const w = Math.abs(u), m = (p) => (u < 0 ? [-p[0], p[1], p[2]] : p), [a, b, e, f] = ['A', 'B', 'E', 'F'].map((k) => m(at(BOW[k], w))), r = unit(V((x, y) => x - y, e, f)), s = unit(V((x, y) => x - y, f, a)); return { q: [go(a, [r, 0.004]), go(b, [r, 0.003]), go(b, [r, 0.003], [s, 0.031]), go(e, [r, 0.005], [s, 0.004]), go(f, [r, 0.003], [s, 0.004])], b, r, s }; };
  const parts = { paint: [[], [], []], black: [[], [], []], steel: [[], [], []] }, put = (g, p, n) => { g[0].push(...p); g[1].push(...n); return g[0].length / 3 - 1; }, tri = (g, a, b, c) => { const P = (i) => g[0].slice(i * 3, i * 3 + 3), N = g[1].slice(a * 3, a * 3 + 3), n = cross(V((x, y) => x - y, P(b), P(a)), V((x, y) => x - y, P(c), P(a))); g[2].push(...(dot(n, N) < 0 ? [a, c, b] : [a, b, c])); };
  const SEG = 96, END = 6, CH = 0.0035; let prev = null, prevT = null;
  for (let i = 0; i <= SEG; i++) {
    const u = -END + (2 * END * i) / SEG, S = pts_(u), q = S.q, out = [], mid = mean(q), T = unit(V((x, y) => x - y, pts_(Math.min(END, u + 0.05)).b, pts_(Math.max(-END, u - 0.05)).b)), ring = [];
    for (let k = 0; k < 4; k++) { const d = unit(V((x, y) => x - y, q[k + 1], q[k])); let n = unit(cross(d, T)); if (dot(n, V((x, y) => x - y, mean([q[k], q[k + 1]]), mid)) < 0) n = n.map((x) => -x); out.push([k ? go(q[k], [d, CH]) : q[k], n], [k < 3 ? go(q[k + 1], [d, -CH]) : q[k + 1], n]); }
    const row = out.map(([p, n]) => put(parts.paint, p, n)); if (prev) for (let k = 0; k + 1 < row.length; k++) { tri(parts.paint, prev[k], row[k], row[k + 1]); tri(parts.paint, prev[k], row[k + 1], prev[k + 1]); }
    if (i === 0 || i === SEG) { const n = T.map((x) => (i ? x : -x)), c = q.map((p) => put(parts.paint, p, n)); for (let k = 1; k < 4; k++) tri(parts.paint, c[0], c[k], c[k + 1]); } prev = row;
    // rubber seal between the bow and the windscreen
    const o = go(S.b, [S.r, 0.002], [S.s, -0.001]), e1 = S.r, e2 = unit(cross(T, e1)); for (let j = 0; j < 8; j++) { const g = (j / 8) * 2 * Math.PI, n = V((x, y) => x * Math.cos(g) + y * Math.sin(g), e1, e2); ring.push(put(parts.black, go(o, [n, 0.0055]), n)); } if (prevT) for (let j = 0; j < 8; j++) { const k = (j + 1) % 8; tri(parts.black, prevT[j], ring[j], ring[k]); tri(parts.black, prevT[j], ring[k], prevT[k]); } prevT = ring;
    // bolts on the slope
    if (i % 4 === 2) { const c = mean([q[2], q[3]]), n = out[4][1], x = T, y = unit(cross(n, x)), top = [], low = []; for (let j = 0; j < 10; j++) { const g = (j / 10) * 2 * Math.PI, d = V((a, b) => a * Math.cos(g) + b * Math.sin(g), x, y); top.push(put(parts.steel, go(c, [d, 0.0028], [n, 0.0014]), unit(go(n, [d, 0.35])))); low.push(put(parts.steel, go(c, [d, 0.0034]), d)); } for (let j = 1; j < 9; j++) tri(parts.steel, top[0], top[j], top[j + 1]); for (let j = 0; j < 10; j++) { const k = (j + 1) % 10; tri(parts.steel, low[j], low[k], top[k]); tri(parts.steel, low[j], top[k], top[j]); } }
  }
  // side rails: two rows of bolts, a stiffener, dark lock slots and the seal at the lower edge
  const TOP = [[0.368, 0.893, -3.701], [0.369, 0.918, -3.263], [0.326, 0.952, -2.788], [0.278, 0.975, -2.385]], LOW = [[0.378, 0.78, -3.71], [0.378, 0.805, -3.246], [0.349, 0.849, -2.663], [0.321, 0.862, -2.385]];
  for (const side of [-1, 1]) {
    const m = (p) => [side * p[0], p[1], p[2]], P = (u, v) => { const i = Math.min(2, Math.floor(u)), t = u - i, l = (L) => V((x, y) => x + (y - x) * t, L[i], L[i + 1]), a = l(TOP), b = l(LOW); return m(V((x, y) => x + (y - x) * v, a, b)); };
    const frame = (u, v) => { const c = P(u, v), T = unit(V((x, y) => x - y, P(Math.min(2.98, u + 0.02), v), P(Math.max(0.02, u - 0.02), v))), D = unit(V((x, y) => x - y, P(u, Math.min(1, v + 0.05)), P(u, Math.max(0, v - 0.05)))); let n = unit(cross(T, D)); if (n[0] * side > 0) n = n.map((x) => -x); return { c, T, D: unit(cross(n, T)), n }; };
    const bolt = ({ c, n, T, D }, r = 0.0025) => { const top = [], low = []; for (let j = 0; j < 10; j++) { const g = (j / 10) * 2 * Math.PI, d = V((a, b) => a * Math.cos(g) + b * Math.sin(g), T, D); top.push(put(parts.steel, go(c, [d, r], [n, 0.0021]), unit(go(n, [d, 0.35])))); low.push(put(parts.steel, go(c, [d, r + 0.0006], [n, 0.0007]), d)); } for (let j = 1; j < 9; j++) tri(parts.steel, top[0], top[j], top[j + 1]); for (let j = 0; j < 10; j++) { const k = (j + 1) % 10; tri(parts.steel, low[j], low[k], top[k]); tri(parts.steel, low[j], top[k], top[j]); } };
    for (let i = 0; i < 26; i++) { const u = 0.06 + i * 0.115; if (u < 2.95) { bolt(frame(u, 0.13)); bolt(frame(u, 0.84)); } }
    // flat strips on the face: [part, from, to, upper and lower edge, height]
    const strip = (g, u0, u1, v0, v1, h, seg) => { let old = null; for (let i = 0; i <= seg; i++) { const u = u0 + ((u1 - u0) * i) / seg, A = frame(u, v0), B = frame(u, v1), up = A.D.map((x) => -x), r = [put(g, go(A.c, [A.n, 0.0002]), up), put(g, go(A.c, [A.n, h]), up), put(g, go(A.c, [A.n, h]), A.n), put(g, go(B.c, [B.n, h]), B.n), put(g, go(B.c, [B.n, h]), B.D), put(g, go(B.c, [B.n, 0.0002]), B.D)]; if (old) for (const k of [0, 2, 4]) { tri(g, old[k], r[k], r[k + 1]); tri(g, old[k], r[k + 1], old[k + 1]); } if (i === 0 || i === seg) { const e = A.T.map((x) => (i ? x : -x)), q = [go(A.c, [A.n, 0.0002]), go(A.c, [A.n, h]), go(B.c, [B.n, h]), go(B.c, [B.n, 0.0002])].map((p) => put(g, p, e)); tri(g, q[0], q[1], q[2]); tri(g, q[0], q[2], q[3]); } old = r; } };
    strip(parts.paint, 0.03, 2.95, 0.44, 0.53, 0.004, 40); strip(parts.black, 0.02, 2.96, 0.95, 1.0, 0.006, 40); strip(parts.black, 0.02, 2.96, 0.0, 0.025, 0.004, 40);
    for (const u of [0.42, 1.18, 1.95, 2.62]) { strip(parts.paint, u - 0.075, u + 0.075, 0.58, 0.8, 0.0045, 2); strip(parts.black, u - 0.055, u + 0.055, 0.625, 0.755, 0.0055, 2); for (const [x, y] of [[-0.064, 0.61], [0.064, 0.61], [-0.064, 0.77], [0.064, 0.77]]) { const f = frame(u + x, y); bolt({ ...f, c: go(f.c, [f.n, 0.0037]) }, 0.0016); } }
  }
  const mesh = doc.createMesh('Canopy.bow'); let count = 0; for (const [k, m] of [['paint', paint], ['black', black], ['steel', steel]]) { const [P, N, I] = parts[k]; count += I.length / 3; mesh.addPrimitive(doc.createPrimitive().setMaterial(m).setIndices(acc(new Uint32Array(I), 'SCALAR')).setAttribute('POSITION', acc(new Float32Array(P), 'VEC3')).setAttribute('NORMAL', acc(new Float32Array(N), 'VEC3'))); }
  const e = can.getExtras(); can.getParentNode().addChild(doc.createNode('Canopy.bow').setTranslation(can.getTranslation()).setExtras({ ...e, obj: 'Canopy.bow', fg: JSON.parse(JSON.stringify(e.fg)) }).setMesh(mesh));
  for (const p of by('Antena')?.getMesh().listPrimitives() || []) p.setMaterial(paint); // (its corner of the picture carries a warning sign)
  // mirrors: black case with a visible rim, slightly domed glass
  for (const s of ['C', 'L', 'R']) {
    for (const o of ['Case', 'K']) for (const p of by(`Mirror${s}.${o}`).getMesh().listPrimitives()) p.setMaterial(black);
    const n = by(`Mirror${s}.M`), P = pts(n), c = mean(P); let xx = 0, xy = 0, yy = 0; for (const p of P) { const x = p[0] - c[0], y = p[1] - c[1]; xx += x * x; xy += x * y; yy += y * y; } const g = 0.5 * Math.atan2(2 * xy, xx - yy), l = [Math.cos(g), Math.sin(g)], h = [-l[1], l[0]];
    for (const p of n.getMesh().listPrimitives()) { n.getMesh().addPrimitive(p.clone().setMaterial(black)); const a = p.getAttribute('POSITION').clone(), N = p.getAttribute('NORMAL').clone(), v = []; for (let i = 0; i < a.getCount(); i++) { a.getElement(i, v); const x = v[0] - c[0], y = v[1] - c[1], A = (x * l[0] + y * l[1]) * 0.965, B = (x * h[0] + y * h[1]) * 0.84; a.setElement(i, [c[0] + A * l[0] + B * h[0], c[1] + A * l[1] + B * h[1], v[2] + 0.0008]); N.setElement(i, unit([A * l[0] * 0.8 + B * h[0] * 0.8, A * l[1] * 0.8 + B * h[1] * 0.8, 1])); } p.setAttribute('POSITION', a).setAttribute('NORMAL', N).setMaterial(silver); }
  }
  return `${inside} faces of the frame painted, bow ${count} triangles`;
}

export default {
  src: '_dbg/mig29w/fg912/shfsn', acdir: 'MiG-29_9-12', entry: 'Models/MiG-29.xml', args: ['--noatlas', '^(MiG-29|Insignia)', '--bigtex', '^MiG-29'],
  drop: /^(?!interior\||Pilot\||APU-470_[LR]\||R-27R_[LR]\||APU-73-1_[3-6]\||R-73_[3-6]\||Drag_Parachute\|)|Mirror\w\.Rt$|\|(MiG-29\.BN\w+)$/,
  fixed: { ...Object.fromEntries(Object.entries(T).map(([k, v]) => [`mig29/weapons/podv/${k}`, v])), '/sim/current-view/internal': 0, 'sim/current-view/internal': 0, '/position/altitude-ft': 3500, 'position/altitude-ft': 3500, 'fdm/jsbsim/fcs/canopy-emerg-cmd': 0, 'mig29/o/sv1': 0 },
  async edit(doc) {
    const R = doc.getRoot(), anim = R.listNodes().find((n) => n.getName() === 'animated'), by = (o) => anim.listChildren().find((n) => n.getExtras().obj === o);
    // value tables from low to high: FlightGear sorts them itself, those of the intake doors and louvres are written the other way round
    for (const n of R.listNodes()) { const e = n.getExtras(); if (e.fg?.some((q) => q.interp)) n.setExtras({ ...e, fg: e.fg.map((q) => (q.interp ? { ...q, interp: [...q.interp].sort((u, v) => u[0] - v[0]) } : q)) }); }
    // pictures: Soviet scheme of tools/gltf/jets/mig29_liv.py
    for (const x of R.listTextures()) { const k = /(MiG-29_1|MiG-29_2|Insignia)(?!\d)/.exec(`${x.getName()} ${x.getURI()}`), f = k && `_dbg/mig29w/skin/su_${{ 'MiG-29_1': 1, 'MiG-29_2': 2, Insignia: 'i' }[k[1]]}.png`; if (f && fs.existsSync(f)) x.setImage(new Uint8Array(fs.readFileSync(f))).setMimeType('image/png'); }
    // materials by what they are: skin parts as they are (white), tyres, hubs, nozzle petals, radome
    for (const m of R.listMaterials()) {
      const n = m.getName(), c = m.getBaseColorFactor(), W = [1, 1, 1, 1], rough = m.getRoughnessFactor(); if (n === 'Insignia') { m.setBaseColorFactor(W); continue; } if (!/^MiG-29_[12]/.test(n)) continue;
      if (/_glass$/.test(n)) { m.setBaseColorFactor([0.37, 0.37, 0.37, 0.13]).setRoughnessFactor(0.05); continue; } if (m.getAlphaMode() === 'BLEND') { m.setName('lens').setAlphaMode('OPAQUE').setBaseColorTexture(null).setBaseColorFactor([0.52, 0.56, 0.57, 1]).setRoughnessFactor(0.12).setMetallicFactor(0.2); continue; }
      if (c[0] < 0.002 && c[1] < 0.002) { m.setName('tyre').setBaseColorTexture(null).setBaseColorFactor([0.018, 0.018, 0.019, 1]).setRoughnessFactor(0.92); continue; }
      if (c[0] > 0.002 && c[0] < 0.1) { m.setName(n + '_noz').setBaseColorFactor(W).setMetallicFactor(0.65).setRoughnessFactor(0.45); continue; }
      m.setBaseColorFactor(W); if (rough < 0.3 && /_2$/.test(n)) m.setName(n + '_strut').setMetallicFactor(0.5).setRoughnessFactor(0.3); else m.setRoughnessFactor(0.52); // hubs: the green is in the picture (mig29_liv.py)
    }
    // inside of the nozzles (flame holders, turbine disc, liner): soot instead of the grey of the skin picture
    const seen = throughNozzles(R), soot = doc.createMaterial('nozzle_in').setBaseColorFactor([0.03, 0.028, 0.027, 1]).setRoughnessFactor(0.85).setMetallicFactor(0.1); let dark = 0;
    for (const n of R.listNodes()) { if (n.getExtras().fg || !n.getMesh()) continue; for (const p of n.getMesh().listPrimitives()) {
      const S = seen.get(p); if (!S) continue; const a = p.getAttribute('POSITION'), I = p.getIndices(), M = n.getWorldMatrix(), g = (i) => { const v = a.getElement(i, []); return [0, 1, 2].map((c) => M[c] * v[0] + M[4 + c] * v[1] + M[8 + c] * v[2] + M[12 + c]); }, T = I ? I.getCount() : a.getCount(), keep = [], sel = [];
      for (let i = 0; i + 2 < T; i += 3) { const q = [0, 1, 2].map((j) => (I ? I.getScalar(i + j) : i + j)), P = q.map(g), z = mean(P)[2]; (S.has(i) || (z > 5.4 && z < 6.3 && Math.max(...P.map((v) => Math.hypot(Math.abs(v[0]) - 0.843, v[1] + 0.255 + 0.094 * (v[2] - 5.5)))) < (z < 5.75 ? 0.5 : 0.42)) ? sel : keep).push(...q); }
      if (!sel.length) continue; dark += sel.length / 3; const buf = R.listBuffers()[0], acc = (l) => doc.createAccessor().setBuffer(buf).setType('SCALAR').setArray(new Uint32Array(l)); const q = p.clone().setIndices(acc(sel)).setMaterial(soot); n.getMesh().addPrimitive(q); if (keep.length) p.setIndices(acc(keep)); else p.dispose();
    } }
    console.log('nozzle inside:', dark, 'triangles');
    { let petal = null; for (const n of anim.listChildren()) if (/^Nozzle[LR]I\d+$/.test(n.getExtras().obj)) for (const p of n.getMesh().listPrimitives()) { petal ||= p.getMaterial().clone().setName('nozzle_petal').setBaseColorFactor([0.3, 0.28, 0.27, 1]).setMetallicFactor(0.4).setRoughnessFactor(0.6); p.setMaterial(petal); } }
    // the tubes are open in the original: a dark turbine face behind the flame holders
    { const P = [], N = [], I = [], buf = R.listBuffers()[0], acc = (v, k) => doc.createAccessor().setBuffer(buf).setType(k).setArray(v); for (const s of [-1, 1]) { const b = P.length / 3; P.push(s * 0.843, -0.255, 5.5); N.push(0, 0, 1); for (let i = 0; i < 24; i++) { const g = (i / 24) * 2 * Math.PI; P.push(s * 0.843 + 0.41 * Math.cos(g), -0.255 + 0.41 * Math.sin(g), 5.5); N.push(0, 0, 1); I.push(b, b + 1 + i, b + 1 + ((i + 1) % 24)); } }
      R.listScenes()[0].addChild(doc.createNode('turbine').setMesh(doc.createMesh('turbine').addPrimitive(doc.createPrimitive().setMaterial(soot).setIndices(acc(new Uint32Array(I), 'SCALAR')).setAttribute('POSITION', acc(new Float32Array(P), 'VEC3')).setAttribute('NORMAL', acc(new Float32Array(N), 'VEC3'))))); }
    console.log('canopy:', canopyIn(doc, by));
    // wheels turn, main legs give way, torque links fold; the legs reach a little deeper when they hang free
    for (const n of anim.listChildren()) {
      const e = n.getExtras(); if (e.inst !== 'interior') continue; let fg = e.fg.map((a) => (a.t === 'rotate' && /rollspeed-ms$/.test(a.p) ? { t: 'spin', p: a.p, f: 1, c: a.c, a: a.a } : a));
      const side = /^Main_(tyre|wheel)_([LR])$|^Main_gr_(oleo|compass_|compass_low_)([LR])$/.exec(e.obj), s = side && (side[2] || side[4]);
      if (s) {
        const p = `gear/gear[${s === 'L' ? 1 : 2}]/compression-norm`, move = { t: 'translate', p, f: LEG.f, o: LEG.main, a: [0, 1, 0] };
        if (side[3]?.startsWith('compass')) { const K = links(by(`Main_gr_compass_${s}`), by(`Main_gr_compass_low_${s}`)); if (side[3] === 'compass_') fg.unshift({ t: 'rotate', p, interp: K.u, c: K.A, a: [1, 0, 0] }); else fg.unshift({ t: 'rotate', p, interp: K.w, c: K.B, a: [1, 0, 0] }, move); }
        else { const i = fg.findIndex((a) => a.t === 'spin'); fg.splice(i + 1, 0, move); }
      }
      fg = fg.map((a) => (a.p === 'gear/gear[0]/compression-norm' ? { ...a, o: a.t === 'translate' ? LEG.nose : (-(a.f || 0) * -LEG.nose) / LEG.f } : a)); n.setExtras({ ...e, fg });
    }
  },
  paint: /^(MiG-29|Insignia)/, paintMax: 2048, texMax: 2048,
  // the office: source prepared by tools/gltf/jets/mig29_src.py (day half of the panel pictures, real paint colour, lamps as parts)
  pit: {
    src: PIT, entry: 'Models/Cockpit/Cockpit.xml', args: ['--noatlas', '^cockpit_9-12', '--bigtex', '^cockpit_9-12', '--separate', '\\|(ILSGlass|IPV\\.ekran)$'], sharpTex: /^(atlas|cockpit)/,
    // crew, symbols of both displays (drawn by the game), light cones, panes over the dials
    drop: /^(Pilot|ILS-31i|IPV-31i|LabelText)\||\|(ST-1\.RLight|SM-1BM\.lightcone|ILSHud|Schel_pr_g|CH_Glass|IPV\.Ps2G|glass|[\w.-]+\.(front)?glass1?)$/,
    fixed: { '/sim/rendering/rembrandt/enabled': 0, 'sim/rendering/rembrandt/enabled': 0, 'mig29/systems/cockpitlighting/texturep': 0 },
    eyes: [[0, 1.05, -3.29], [0, 0.98, -3.6], [0, 0.82, -3.35]], dropLight: /ILSGlass/, bake: ['--split', '0.09', '--fine', '0.022', '--max', '200000'],
    async edit(doc, { anim }) {
      const lamp = new Set(JSON.parse(fs.readFileSync(PIT + '/lamps.json')).map((l) => l[1])), R = doc.getRoot(), buf = R.listBuffers()[0], first = new Map(); let k = 0;
      // lamps: warning and signal lights shine as lamps (not like the lettering), one brightness for all
      for (const n of anim.listChildren()) {
        const e = n.getExtras(); if (!e.fg) continue; let fg = e.fg.map((a) => (a.t === 'material' && /cockpitlighting\/(tablo|annunciators)-norm/.test(a.emp || '') ? { ...a, emp: 'mig29/lamp/bright' } : a));
        if (lamp.has(e.obj) && !/^CH_/.test(e.obj) && !fg.some((a) => a.t === 'material' && a.emp === 'mig29/lamp/bright')) { fg = fg.filter((a) => a.t !== 'material'); fg.push({ t: 'material', em: [1, 1, 1], emp: 'mig29/lamp/bright' }); k++; } n.setExtras({ ...e, fg });
      }
      su27fix(doc);
      // night: levers, buttons, screws and handles do not shine from behind; dials get a material of their own (thin lettering), the light half of the horizon a calmer one
      const DIAL = /^(IP-52|KPP|PNP-72-12|ISTR4-2|ACHS-1|UAP-7|SPO-15LMcp29|IKZh-1|IKG-1|UV-30-3|RV-21|Voltmetr|US-1600|UMS-2\.5|M-2A|ITG-1_[LR]|IPK|DA-200|KI-13|ITE-2|LTTs_counter)\|/, TAPE = /^KPP\|KPP\.PitchAngleScale/, DEAD = /(screws?\d*|buttons?\d*|lever\w*|block\w*|blockbase\w*|\.r\d|\.bb?\d|PTA|DU-7\.d|DU-7\.case|frontline|R-862\.v|gc\.stick)$|^interior\|(RUS|RUD|RUF|ASF|avar|ced|sta$|Pedal|drag_chute|fuselage|ILS31Len|tpk|agra)/i, own = new Map(); let dead = 0;
      const light = (a) => a.t === 'material' && (/lighting|panel-norm|instruments?-norm|brightness-norm/i.test(a.emp || '') || (!a.emp && !a.cond)), as = (m, k, r) => { const key = m.getName() + k; if (!own.has(key)) own.set(key, m.clone().setName(key).setRoughnessFactor(Math.min(1, m.getRoughnessFactor() + r))); return own.get(key); };
      for (const n of anim.listChildren()) { const e = n.getExtras(), key = `${e.inst}|${e.obj}`; if (!e.fg?.some(light)) continue; if (DEAD.test(key)) { n.setExtras({ ...e, fg: e.fg.filter((a) => !light(a)) }); dead++; continue; } if (DIAL.test(key)) for (const p of n.getMesh()?.listPrimitives() || []) { const m = p.getMaterial(); if (/^atlas/.test(m?.getName() || '')) p.setMaterial(TAPE.test(key) ? as(m, '_tape', 0.006) : as(m, '_dial', 0.003)); } }
      console.log('night:', dead, 'parts without light,', [...own.keys()].join(' '));
      // switches that share one dummy property in the original get their own
      const OWN = [[/^pgsp\|pgsp\.(button1|cz01)$/, 'pgsp/fpb'], [/^pgsp\|pgsp\.(lever1|cz0[23])$/, 'pgsp/lever'], [/^pgsp\|pgsp\.(button2|cz04)$/, 'pgsp/svs2'], [/^pgsp\|pgsp\.(button9|cz13)$/, 'pgsp/imit1'], [/^pgsp\|pgsp\.(button10|cz14)$/, 'pgsp/imit2'], [/^hcgp\|/, 'hcgp/cabin'], [/^ppld\|/, 'ppld/knob'], [/^Tablo-4\|Tablo-4\.Ready$/, 'lamp-ready'], [/^Tablo-4\|Tablo-4\.Dispen$/, 'lamp-dispen']];
      for (const n of anim.listChildren()) { const e = n.getExtras(), o = OWN.find(([re]) => re.test(`${e.inst}|${e.obj}`)); if (o) n.setExtras(JSON.parse(JSON.stringify(e).replace(/"mig29\/(controls\/n|o\/snv|lamps\/n)"/g, `"mig29/controls/${o[1]}"`))); }
      // one material for every picture of the shell, its shade goes into the points
      for (const n of R.listNodes()) for (const p of n.getMesh()?.listPrimitives() || []) {
        const m = p.getMaterial(), name = m?.getName(); if (!/^cockpit_9-12_\d$/.test(name || '')) continue; const c = m.getBaseColorFactor(); if (!first.has(name)) first.set(name, doc.createMaterial(name).setBaseColorTexture(m.getBaseColorTexture()).setAlphaMode('MASK').setAlphaCutoff(0.4).setRoughnessFactor(0.55).setMetallicFactor(0));
        const N = p.getAttribute('POSITION').getCount(), a = new Float32Array(N * 4); const V = p.getAttribute('POSITION'), Q = p.getAttribute('NORMAL'), v = [], q = []; for (let i = 0; i < N; i++) { V.getElement(i, v); Q?.getElement(i, q); const d = /mig29c$/.test(n.getExtras().obj || '') && q[1] > 0.9 && v[1] < FLOOR_Y ? 0.42 : 1; a.set([c[0] * d, c[1] * d, c[2] * d, 1], i * 4); } /* the floor is dark, scuffed metal */
        p.setAttribute('COLOR_0', doc.createAccessor().setBuffer(buf).setType('VEC4').setArray(a)).setMaterial(first.get(name));
      }
      console.log('lamps:', k, 'seat handles:', handles(doc), 'triangles');
    },
    title: `MiG-29 (9-12), cockpit: ${AUTHORS}`,
  },
  title: `MiG-29 (9-12), outside model: ${AUTHORS}`,
  license: 'GPL-3.0, https://github.com/ShFsn/MiG-29_9-12',
};
