// Bursa Yüzüncü Yıl Atatürk Stadyumu ("Timsah Arena", OSM relation 7634004). Local frame: origin = centre of the OSM
// outline, -z = pitch axis (true heading 11.3°). Footprint / head outline: OSM; heights read from Commons photos.
import { Mesh, M, THREE, lerp, clamp, smooth } from './kit.mjs';
const PI = Math.PI, H = 11.3 * PI / 180;
export const meta = {
  id: 'bursa-stadyum', name: 'Bursa Yüzüncü Yıl Atatürk Stadyumu (Timsah Arena)', lat: 40.2106 + 7.7 / 111320, lon: 29.0094 + 5.5 / (111320 * Math.cos(40.2106 * PI / 180)), heading: 11.3,
  near: 1900, shadowR: 225, flat: { r: 190, blend: 130, length: 420, width: 350 }, flood: [0.75, 0.85, 0.8],
  confirmed: ['position, footprint, axis and head outline (OSM relation 7634004)', 'pitch 105 x 68 m', 'head top just over 43 m (StadiumDB, via search summary)', 'capacity 43 361', 'green / white PTFE roof, green PVC mesh skirt, glass; seat colours and tier layout (Commons photos + seating plan)'],
  estimated: ['roof rail 26 m, crest 37 m, inner edge 30 m, skirt arches (scaled from photos)', 'bay count 80', 'row count / rake', 'inner roof structure', 'plaza, parking and mast positions'],
  sources: ['https://www.openstreetmap.org/relation/7634004', 'https://commons.wikimedia.org/wiki/Category:Bursa_B%C3%BCy%C3%BCk%C5%9Fehir_Belediye_Stadium', 'https://en.wikipedia.org/wiki/Centennial_Atat%C3%BCrk_Stadium'],
};
// OSM outline, southern half [east, north] around the centre; the body is point symmetric (the northern half carries the head)
const S = [[-107.9, -18.3], [-108, -24.6], [-107.7, -30.9], [-107, -37.2], [-105.8, -43.4], [-104.1, -49.5], [-102, -55.5], [-99.5, -61.3], [-96.6, -67], [-93.3, -72.4], [-89.7, -77.5], [-85.6, -82.4], [-81.3, -87], [-76.6, -91.3], [-71.6, -95.2], [-66.4, -98.8], [-60.9, -102], [-55.2, -104.7], [-49.3, -107.1], [-43.3, -109.1], [-37.2, -110.6], [-0.5, -117.9], [5.8, -118.8], [12.1, -119.3], [18.5, -119.4], [24.8, -119], [31.1, -118.2], [37.3, -116.9], [43.4, -115.1], [49.3, -113], [55.1, -110.5], [60.7, -107.5], [66.1, -104.1], [71.2, -100.4], [76.1, -96.3], [80.6, -91.9], [84.8, -87.2], [88.7, -82.2], [92.2, -76.9], [95.3, -71.4], [98, -65.6], [100.3, -59.7]];
const loc = ([e, n]) => { const x = e - 5.5, z = -(n - 7.7); return [x * Math.cos(H) + z * Math.sin(H), -x * Math.sin(H) + z * Math.cos(H)]; }; // rotate so that the heading becomes -z
const half = S.map(loc), OUT = [...half, ...half.map(([x, z]) => [-x, -z])];
// arc-length resampling with a periodic Catmull-Rom-free linear walk (the outline is dense enough)
const acc = [0]; OUT.forEach((p, i) => { const q = OUT[(i + 1) % OUT.length]; acc.push(acc[i] + Math.hypot(q[0] - p[0], q[1] - p[1])); });
const PER = acc[OUT.length];
const raw = (t) => { const d = ((t % 1) + 1) % 1 * PER; let i = 0; while (acc[i + 1] < d) i++; const f = (d - acc[i]) / (acc[i + 1] - acc[i]), a = OUT[i], b = OUT[(i + 1) % OUT.length]; return [lerp(a[0], b[0], f), lerp(a[1], b[1], f)]; };
const rim = (t) => { const n = 7; let x = 0, z = 0; for (let i = -n; i <= n; i++) { const p = raw(t + i * 0.004); x += p[0]; z += p[1]; } return [x / (2 * n + 1), z / (2 * n + 1)]; };
const inner = (p) => { // roof opening on the same bearing (superellipse 44 x 59 m)
  const a = Math.atan2(p[1] / 59, p[0] / 44), c = Math.cos(a), s = Math.sin(a), e = 2 / 2.6; return [44 * Math.sign(c) * Math.abs(c) ** e, 59 * Math.sign(s) * Math.abs(s) ** e];
};
const RAIL = 26, CREST = 11.5, NB = 80;
const GREEN = 0x2fae88, SKIRT = 0x17705a, WHITE = 0xe9ebe8, CONC = 0xb9b7b0;

// roof section at ring parameter t: v 0 (rail) .. 1 (junction with the white inner roof) .. 2 (edge of the opening)
function roofPt(t, v, sag = 0) {
  const o = rim(t), i = inner(o), L = Math.hypot(i[0] - o[0], i[1] - o[1]), dx = (i[0] - o[0]) / L, dz = (i[1] - o[1]) / L, TW = 30;
  let d, y;
  if (v <= 1) { const a = PI * v * 0.86; d = TW * (1 - Math.cos(a)) / (1 - Math.cos(PI * 0.86)); y = RAIL + CREST * Math.sin(a) ** 0.8; y -= sag * 2.1 * Math.sin(PI * v) ** 0.7; } else { const k = v - 1, y1 = RAIL + CREST * Math.sin(PI * 0.86) ** 0.8; d = lerp(TW, L, k); y = lerp(y1, 30.5, k) - 2.2 * Math.sin(PI * k) - sag * 0.9 * Math.sin(PI * k); }
  const P = [o[0] + dx * d, y, o[1] + dz * d];
  if (P[2] < -60 && P[0] < 60 && v < 1.6) { const q = underHead(P[0], P[2]); if (q.u > 0.02 && q.u < 0.99) P[1] -= smooth(17, 13, q.d) * (q.u < 0.45 ? 4.6 : lerp(4.6, 6.5, smooth(0.45, 0.7, q.u))) * smooth(0.02, 0.12, q.u); }
  return P;
}
// lower edge of the skirt: arches at the four corners, low in the middle of the sides
const cornerK = (t) => { const p = rim(t), a = Math.atan2(Math.abs(p[1]) / 122, Math.abs(p[0]) / 112) / (PI / 2); return smooth(0.10, 0.5, a) * (1 - smooth(0.5, 0.93, a)) ; };
const skirtLow = (t) => { const p = rim(t), nw = p[0] < 0 && p[1] < 0 ? smooth(0.42, 0.8, Math.atan2(-p[1] / 122, -p[0] / 112) / (PI / 2)) : 0; return lerp(3.8 + 14.5 * Math.sqrt(cornerK(t)), 9, nw); };
// how much a point of the ring lies under the head (0..1) and where along its axis
function underHead(x, z) { let bd = 1e9, bu = 0; for (let i = 0; i <= 60; i++) { const q = HC.getPointAt(i / 60), d = Math.hypot(q.x - x, q.z - z); if (d < bd) { bd = d; bu = i / 60; } } return { d: bd, u: bu }; }
function skirtPt(t, v) { // v 0 rail .. 1 lower edge: bulges out, tucks in below
  const o = rim(t), l = Math.hypot(...o), yl = skirtLow(t), y = lerp(RAIL, yl, v), h = (RAIL - y) / 22.5, r = 0.4 + 2.6 * Math.sin(Math.min(h * 1.7, 1.6) ) - 9.5 * Math.max(0, h - 0.38) ** 1.6;
  return [o[0] + o[0] / l * r - o[0] / l * 1.5, y, o[1] + o[1] / l * r - o[1] / l * 1.5];
}
// rounded rectangle offset outward by d from the front wall (half 43.5 x 61.5, radius 11), parameter 0..1 from +x side centre
const RX = 43.5, RZ = 61.5, RC = 11;
function ringPt(k, d) { // k = [side index 0..7 piecewise]: returns by "station" list below
  return [k.x + k.nx * d, k.z + k.nz * d];
}
const ST = []; // stations: straight blocks of ~11 m, corners in 5 blocks
{
  const nx = 8, nz = 11, ncor = 5;
  const add = (x, z, a) => ST.push({ x, z, nx: Math.cos(a), nz: Math.sin(a) });
  const corner = (cx, cz, a0) => { for (let i = 0; i < ncor * 2; i++) { const a = a0 + (i / (ncor * 2)) * PI / 2; add(cx + Math.cos(a) * RC, cz + Math.sin(a) * RC, a); } };
  const X = RX - RC, Z = RZ - RC;
  for (let i = 0; i < nz; i++) add(RX, lerp(-Z, Z, i / nz), 0);
  corner(X, Z, 0);
  for (let i = 0; i < nx; i++) add(lerp(X, -X, i / nx), RZ, PI / 2);
  corner(-X, Z, PI / 2);
  for (let i = 0; i < nz; i++) add(-RX, lerp(Z, -Z, i / nz), PI);
  corner(-X, -Z, PI);
  for (let i = 0; i < nx; i++) add(lerp(-X, X, i / nx), -RZ, 3 * PI / 2);
  corner(X, -Z, 3 * PI / 2);
}

export function build(lod) {
  const m = new Mesh(), hi = lod === 'near';
  // ---------------------------------------------------------------- roof ring + inner roof
  const su = hi ? 4 : 1, sv = hi ? 8 : 4, bays = hi ? NB : NB / 2;
  for (let b = 0; b < bays; b++) {
    const f = (s) => (b + s) / bays, sag = (s) => (hi ? 4 * s * (1 - s) : 0);
    m.set(M.MEMB, GREEN, 0.34); m.grid((s, t) => roofPt(f(s), t, sag(s)), su, sv, { flip: true });
    m.set(M.MEMB, WHITE, 0.4); m.grid((s, t) => roofPt(f(s), 1 + t, sag(s)), su, hi ? 6 : 2, { flip: true });
    const mid = rim(f(0.5)), uh = mid[1] < 0 ? underHead(...mid) : { d: 99, u: 0 }, noSkirt = uh.d < 18 && uh.u > 0.05 && uh.u < 0.62;
    if (!noSkirt) { m.set(M.MESH, SKIRT, 0.5); m.grid((s, t) => skirtPt(f(s), t), hi ? 3 : 1, hi ? 7 : 3, {}); }
    if (hi) {
      m.set(M.MEMBIN, 0xe4e6e2, 0.55); m.grid((s, t) => { const p = roofPt(f(s), 0.35 + 1.65 * t, sag(s)); p[1] -= 0.6; return p; }, 3, 10, { flip: false });
      // white rope edges on the arches, rail tube, skirt ribs
      m.set(M.METAL, 0xd8dedb, 0.5); let a = null;
      for (let i = 0; i <= 14; i++) { const p = roofPt(f(0), i / 14 * 2); p[1] += 0.06; if (a) m.beam(a, p, 0.09); a = p; }
      a = null; if (!noSkirt) for (let i = 0; i <= 7; i++) { const q = skirtPt(f(0), i / 7), l = Math.hypot(q[0], q[2]), p = [q[0] * (1 + 0.1 / l), q[1], q[2] * (1 + 0.1 / l)]; if (a) m.beam(a, p, 0.13); a = p; }
      m.set(M.METAL, 0xdfe5e2, 0.6); if (!noSkirt) { m.beam(skirtPt(f(0), 0), skirtPt(f(1), 0), 0.22); m.beam(skirtPt(f(0), 1), skirtPt(f(1), 1), 0.24); }
      // inside: arch truss chords under every second bay, tension ring with catwalk + floodlights
      m.set(M.METAL, 0xb8bcbc, 0.4);
      if (b % 2 === 0) { let q0 = null, r0 = null; for (let i = 0; i <= 8; i++) { const v = 0.5 + 1.5 * i / 8, q = roofPt(f(0), v), r = [q[0], q[1] - 2.0 - 2.4 * Math.sin(PI * i / 8), q[2]]; q[1] -= 1.5; if (q0) { m.beam(q0, q, 0.12); m.beam(r0, r, 0.1); if (i % 2) m.beam(r0, q, 0.06); else m.beam(q0, r, 0.06); } q0 = q; r0 = r; } }
      const e0 = roofPt(f(0), 2), e1 = roofPt(f(1), 2); m.set(M.METAL, 0x8d9292, 0.4);
      for (const [dy, r] of [[0, 0.32], [-2.9, 0.26]]) m.beam([e0[0], e0[1] + dy, e0[2]], [e1[0], e1[1] + dy, e1[2]], r);
      m.beam([e0[0], e0[1], e0[2]], [e0[0], e0[1] - 2.9, e0[2]], 0.1); m.beam([e0[0], e0[1] - 2.9, e0[2]], [e1[0], e1[1], e1[2]], 0.07);
      const q = 1.012; m.set(M.CONC, 0x6d7070, 0.2); m.quad([e0[0] * q, e0[1] - 2.7, e0[2] * q], [e0[0] * 1.035, e0[1] - 2.7, e0[2] * 1.035], [e1[0] * 1.035, e1[1] - 2.7, e1[2] * 1.035], [e1[0] * q, e1[1] - 2.7, e1[2] * q]);
      m.set(M.LAMP, [1, 0.98, 0.94], 0, 0.95);
      for (const s of [0.2, 0.4, 0.6, 0.8]) { const x = lerp(e0[0], e1[0], s), z = lerp(e0[2], e1[2], s), y = e0[1] - 1.6, l = Math.hypot(x, z), ux = x / l, uz = z / l, w = 0.42; const c = [x - ux * 0.5, y, z - uz * 0.5]; m.quad([c[0] + uz * w, y - 0.4, c[2] - ux * w], [c[0] - uz * w, y - 0.4, c[2] + ux * w], [c[0] - uz * w - ux * -0.3, y + 0.4, c[2] + ux * w + uz * 0.3], [c[0] + uz * w + ux * 0.3, y + 0.4, c[2] - ux * w + uz * 0.3]); }
    }
  }
  // ---------------------------------------------------------------- facade behind the skirt: plinth, leaning columns, glazing
  const nf = hi ? 160 : 40, rr = (t, d) => { const o = rim(t), l = Math.hypot(...o); return [o[0] * (1 - d / l), o[1] * (1 - d / l)]; };
  for (let i = 0; i < nf; i++) {
    const a = i / nf, b = (i + 1) / nf, q = (d0, y0, d1, y1) => { const A = rr(a, d0), B = rr(b, d0), C = rr(b, d1), D = rr(a, d1); m.quad([B[0], y0, B[1]].map(Number), [A[0], y0, A[1]], [D[0], y1, D[1]], [C[0], y1, C[1]], [[(i + 1) * PER / nf, y0], [i * PER / nf, y0], [i * PER / nf, y1], [(i + 1) * PER / nf, y1]]); };
    m.set(M.CONC, 0xc9c8c2, 0.5); q(5, 0.1, 5, 2.2); q(5, 2.2, 5, 4.6); // plinth wall
    m.set(M.PAVE, 0xa9a6a0, 0.5); q(5, 4.6, 17, 4.6); // concourse slab
    m.set(M.CURTAIN, 0x2c5a55, 0.75, 0.2); q(17, 4.6, 13, 13.5); q(13, 13.5, 9.5, 25.5);
    if (hi) {
      m.set(M.CONC, 0xd5d4cf, 0.6); q(12.6, 12.9, 12.6, 13.9);
      if (i % 2 === 0) { const A = rr(a, 6), B = rr(a, 12.4), C = rr(a + 0.0016, 6), D = rr(a + 0.0016, 12.4); void C; void D; m.set(M.CONC, 0xcfcdc6, 0.6); m.beam([A[0], 4.6, A[1]], [B[0], 13.2, B[1]], 0.42, 0.32); m.set(M.METAL, 0xc4c9c7, 0.4); const E = rr(a, 2.2); if (skirtLow(a) > 9) m.beam([B[0], 13.2, B[1]], [E[0], Math.max(skirtLow(a), 13), E[1]], 0.16); }
      // parapet of the concourse, doors in the plinth
      m.set(M.METAL, 0xdadcd8, 0.4); q(5, 4.6, 5, 5.7);
      if (i % 4 === 1) { m.set(M.WIN, 0x24413f, 0.7); const o = 4.93; const A = rr(a, o), B = rr(b, o); m.quad([B[0], 0, B[1]], [A[0], 0, A[1]], [A[0], 3.1, A[1]], [B[0], 3.1, B[1]]); }
    }
  }
  // grand stairs up to the concourse at the four corner arches
  if (hi) for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    const o = [84 * sx, 92 * sz], l = Math.hypot(...o), ux = o[0] / l, uz = o[1] / l, px = -uz, pz = ux, W = 14, r0 = (() => { let best = 0, bd = 9; for (let i = 0; i < 400; i++) { const p = rim(i / 400), d = Math.abs(Math.atan2(p[1], p[0]) - Math.atan2(o[1], o[0])); if (d < bd) { bd = d; best = Math.hypot(...p); } } return best; })() - 5.2;
    if (sx === -1 && sz === -1) continue; // the head building stands there
    m.set(M.CONC, 0xb4b1aa, 0.5);
    for (let k = 0; k < 14; k++) { const y1 = 4.6 * (1 - k / 14), y0 = y1 - 4.6 / 14, a = r0 + k * 0.62, b = a + 0.62, P = (r, w, y) => [ux * r + px * w, y, uz * r + pz * w]; m.quad(P(a, -W, y1), P(a, W, y1), P(b, W, y1), P(b, -W, y1)); m.quad(P(b, W, y1), P(b, W, y0), P(b, -W, y0), P(b, -W, y1)); }
    m.set(M.CONC, 0xd2d0ca, 0.5); for (const w of [-W - 0.4, W]) { const P = (r, q, y) => [ux * r + px * q, y, uz * r + pz * q], e = r0 + 14 * 0.62; m.quad(P(r0, w, -1), P(e, w, -1), P(e, w, 1), P(r0, w, 5.6)); m.quad(P(r0, w + 0.4, 5.6), P(e, w + 0.4, 1), P(e, w + 0.4, -1), P(r0, w + 0.4, -1)); m.quad(P(r0, w, 5.6), P(e, w, 1), P(e, w + 0.4, 1), P(r0, w + 0.4, 5.6)); }
  }
  // ---------------------------------------------------------------- bowl
  const n = ST.length, sideOf = (s) => Math.abs(s.nx) > 0.999 && Math.abs(s.z) < 50.6;
  const ROW = hi ? 1 : 6;
  // tier profile: rows as [d, y] of the tread's front edge; type 's' = E/W sides (two tiers + box level), 'e' = ends
  const prof = (type) => { const R = []; let d = 0.6, y = 1.4; if (type === 'e') { for (let i = 0; i < 50; i++) { R.push([d, y]); d += 0.86; y += lerp(0.36, 0.58, i / 49); } } else { for (let i = 0; i < 21; i++) { R.push([d, y]); d += 0.86; y += lerp(0.34, 0.44, i / 20); } R.push(null); d += 0.2; y += 3.4; for (let i = 0; i < 25; i++) { R.push([d, y]); d += 0.86; y += lerp(0.5, 0.6, i / 24); } } return R; };
  const PE = prof('e'), PS = prof('s');
  const topOf = (P) => { const q = P[P.length - 1]; return [q[0] + 0.86, q[1]]; };
  for (let i = 0; i < n; i++) {
    const a = ST[i], b = ST[(i + 1) % n], side = sideOf(a) && sideOf(b) || (sideOf(a) && Math.abs(b.nx) > 0.999) || (sideOf(b) && Math.abs(a.nx) > 0.999), P = side ? PS : PE, straight = a.nx === b.nx && a.nz === b.nz;
    const A = (d, y, u = 0) => { const p = ringPt(a, d); const q = ringPt(b, d); const L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [p[0] + (q[0] - p[0]) / L * u, y, p[1] + (q[1] - p[1]) / L * u]; };
    const B = (d, y, u = 0) => { const p = ringPt(b, d); const q = ringPt(a, d); const L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [p[0] + (q[0] - p[0]) / L * u, y, p[1] + (q[1] - p[1]) / L * u]; };
    // facing the pitch: seen from inside, b is left of a for increasing angle -> quads wind B -> A
    const cc = 0xbcb9b2; m.set(M.CONC, cc, 0.75);
    m.quad(B(0, -0.5), A(0, -0.5), A(0, 1.4), B(0, 1.4)); m.quad(B(0, 1.4), A(0, 1.4), A(0.6, 1.4), B(0.6, 1.4));
    let prev = null;
    const vip = side && a.nx < 0 && Math.abs((a.z + b.z) / 2) < 17; // west stand: black VIP seats in the centre
    const aisleA = straight || i % 2 === 0, seatC = vip ? [0.012, 0.013, 0.014] : [0.62, 0.64, 0.62];
    for (let r = 0; r < P.length; r += 1) {
      const c = P[r];
      if (!c) { // box level: dark glass front, slab edge
        const p = prev, y0 = p[1], d0 = p[0] + 0.86; m.set(M.CURTAIN, 0x1b2422, 0.8, 0.25); m.quad(B(d0, y0), A(d0, y0), A(d0, y0 + 2.6), B(d0, y0 + 2.6)); m.set(M.CONC, 0xdcdcd8, 0.8); const q = P[r + 1]; m.quad(B(d0 - 1.3, y0 + 2.6), A(d0 - 1.3, y0 + 2.6), A(d0 - 1.3, q[1]), B(d0 - 1.3, q[1])); m.quad(B(d0 - 1.3, q[1]), A(d0 - 1.3, q[1]), A(q[0], q[1]), B(q[0], q[1])); m.quad(B(d0, y0 + 2.6), A(d0, y0 + 2.6), A(d0 - 1.3, y0 + 2.6), B(d0 - 1.3, y0 + 2.6)); prev = q; prev = [q[0], q[1] - 0.001]; continue;
      }
      if (!hi && r % ROW) { continue; }
      const nx = !hi ? (P.slice(r, r + ROW).filter(Boolean).length < ROW && P.indexOf(null) > r ? P[P.indexOf(null) - 1] : P[r + ROW]) : P[r + 1];
      const dE = hi ? c[0] + 0.86 : (nx ? nx[0] : topOf(P)[0]), yN = hi ? (nx ? nx[1] : null) : (nx ? nx[1] : topOf(P)[1]);
      if (!hi) { m.set(M.SEAT, seatC, 0.8, 0.3); m.quad(B(c[0], c[1] + 0.5), A(c[0], c[1] + 0.5), A(dE, yN + 0.5), B(dE, yN + 0.5)); prev = c; continue; }
      m.set(M.CONC, cc, 0.75); m.quad(B(c[0], c[1]), A(c[0], c[1]), A(dE, c[1]), B(dE, c[1]));
      if (yN != null) m.quad(B(dE, c[1]), A(dE, c[1]), A(dE, yN), B(dE, yN));
      // seats: gap for the stairs at the block edge a, vomitories cut into the lower / upper third
      const ia = aisleA ? 1.25 : 0, vom = (r >= 14 && r < 19 || r >= 31 && r < 36) && i % 4 === 2 && !side, L = Math.hypot(B(c[0], 0)[0] - A(c[0], 0)[0], B(c[0], 0)[2] - A(c[0], 0)[2]);
      const u0 = vom ? Math.min(L, ia + 3.2) : ia; if (L - u0 < 0.6) { prev = c; continue; }
      const sL = (dd, yy) => B(dd, yy), sR = (dd, yy) => A(dd, yy, u0), len = L - u0, y = c[1];
      m.set(M.SEAT, seatC, 0.8, 0); m.quad(sL(c[0] + 0.72, y + 0.36), sR(c[0] + 0.72, y + 0.36), sR(c[0] + 0.80, y + 0.86), sL(c[0] + 0.80, y + 0.86), [[0, 0], [len, 0], [len, 1], [0, 1]]);
      m.set(M.SEAT, seatC, 0.8, 1); m.quad(sL(c[0] + 0.34, y + 0.45), sR(c[0] + 0.34, y + 0.45), sR(c[0] + 0.72, y + 0.42), sL(c[0] + 0.72, y + 0.42), [[0, 0], [len, 0], [len, 1], [0, 1]]);
      m.quad(sL(c[0] + 0.34, y + 0.30), sR(c[0] + 0.34, y + 0.30), sR(c[0] + 0.34, y + 0.45), sL(c[0] + 0.34, y + 0.45), [[0, 0], [len, 0], [len, 1], [0, 1]]);
      if (vom && (r === 14 || r === 31)) { const q = P[r + 4]; m.set(M.CONC, 0xd9d8d3, 0.7); const u = ia + 3.1; m.quad(A(q[0], y, u), A(q[0], y, ia), A(q[0], q[1] + 1.4, ia), A(q[0], q[1] + 1.4, u)); m.quad(A(c[0], y, u), A(q[0], y, u), A(q[0], q[1] + 1.3, u), A(c[0], y + 1.2, u)); m.quad(A(q[0], y, ia), A(c[0], y, ia), A(c[0], y + 1.2, ia), A(q[0], q[1] + 1.3, ia)); m.set(M.PLAIN, 0x101211, 0.2); m.quad(A(q[0] - 0.05, y + 0.1, u - 0.4), A(q[0] - 0.05, y + 0.1, ia + 0.4), A(q[0] - 0.05, y + 2.3, ia + 0.4), A(q[0] - 0.05, y + 2.3, u - 0.4)); }
      // stair treads in the aisle: lighter half steps + handrail post
      if (aisleA) { m.set(M.CONC, 0xd8d5cc, 0.75); m.quad(A(c[0] + 0.43, y + 0.22, 1.15), A(c[0] + 0.43, y + 0.22, 0.05), A(c[0] + 0.86, y + 0.22, 0.05), A(c[0] + 0.86, y + 0.22, 1.15)); m.quad(A(c[0] + 0.43, y, 1.15), A(c[0] + 0.43, y, 0.05), A(c[0] + 0.43, y + 0.22, 0.05), A(c[0] + 0.43, y + 0.22, 1.15)); }
      prev = c;
    }
    // back wall + grey cladding up to the roof, stand closed towards the outside
    const [dt, yt] = topOf(P); m.set(M.CONC, 0xd6d6d1, 0.7); m.quad(B(dt, yt - 0.6), A(dt, yt - 0.6), A(dt, yt + 2.2), B(dt, yt + 2.2)); m.set(M.CURTAIN, 0x1d2826, 0.8, 0.25); m.quad(B(dt + 0.4, yt + 2.2), A(dt + 0.4, yt + 2.2), A(dt + 0.4, yt + 4.4), B(dt + 0.4, yt + 4.4)); m.set(M.METAL, 0x8f8d86, 0.6); m.quad(B(dt + 0.2, yt + 4.4), A(dt + 0.2, yt + 4.4), A(dt + 5, 30.5), B(dt + 5, 30.5));
    // front parapet of the lower tier: advertising board ribbon (plain club green, no brands)
    if (hi) { m.set(M.PLAIN, 0x0d5a3c, 0.9); const bb = -3.1; m.quad(B(bb, 0), A(bb, 0), A(bb, 0.95), B(bb, 0.95)); m.quad(A(bb + 0.25, 0), B(bb + 0.25, 0), B(bb, 0.95), A(bb, 0.95)); m.set(M.METAL, 0xc9cecb, 0.7); m.beam(A(0.2, 2.35), B(0.2, 2.35), 0.035); m.beam(A(0.2, 1.4), A(0.2, 2.35), 0.035); }
  }
  // radial walls where the two-tier sides meet the single-tier ends
  for (const sx of [1, -1]) for (const sz of [1, -1]) {
    const x0 = RX, z = (RZ - RC) * sz; m.set(M.CONC, 0xe2e2de, 0.75);
    const F = (P) => P.filter(Boolean).map(([d, y]) => [d, y]); const e = F(PE), s = F(PS);
    for (let k = 0; k < Math.min(e.length, s.length) - 1; k++) { const p = [sx * (x0 + e[k][0]), z], q = [sx * (x0 + e[k + 1][0]), z], lo0 = Math.min(e[k][1], s[k][1]), lo1 = Math.min(e[k + 1][1], s[k + 1][1]), h0 = Math.max(e[k][1], s[k][1]) + 1.1, h1 = Math.max(e[k + 1][1], s[k + 1][1]) + 1.1; for (const o of [-0.15, 0.15]) { const w = [[p[0], lo0, z + o], [q[0], lo1, z + o], [q[0], h1, z + o], [p[0], h0, z + o]]; if ((o > 0) === (sx > 0)) m.quad(...w); else m.quad(w[1], w[0], w[3], w[2]); } const t = [[p[0], h0, z + 0.15], [q[0], h1, z + 0.15], [q[0], h1, z - 0.15], [p[0], h0, z - 0.15]]; if (sx > 0) m.quad(...t); else m.quad(t[3], t[2], t[1], t[0]); }
  }
  // ---------------------------------------------------------------- pitch, surround, goals, dugouts, corner screens
  m.set(M.PITCH, 0x4b7236, 1.0);
  const px = hi ? 10 : 2, pz = hi ? 14 : 2; m.grid((s, t) => [lerp(-37.5, 37.5, s), 0.06, lerp(56, -56, t)], px, pz, { uv: (s, t) => [lerp(-37.5, 37.5, s), lerp(-56, 56, t)] });
  m.set(M.GRASS, 0x3b6b33, 0.9); m.flat([[-RX, -RZ], [RX, -RZ], [RX, RZ], [-RX, RZ]], 0.0);
  if (hi) {
    for (const s of [1, -1]) { const z = 52.5 * s; m.set(M.METAL, 0xf4f4f4, 1); m.beam([-3.66, 0, z], [-3.66, 2.5, z], 0.06); m.beam([3.66, 0, z], [3.66, 2.5, z], 0.06); m.beam([-3.72, 2.5, z], [3.72, 2.5, z], 0.06); m.set(M.METAL, 0xd8d8d8, 0.7); for (let i = 0; i <= 18; i++) { const x = lerp(-3.66, 3.66, i / 18); m.beam([x, 2.45, z + 0.9 * s], [x, 0.05, z + 2 * s], 0.012); m.beam([x, 2.48, z], [x, 2.45, z + 0.9 * s], 0.012); } for (let i = 0; i <= 6; i++) { const f = i / 6; m.beam([-3.66, lerp(2.45, 0.05, f), z + lerp(0.9, 2, f) * s], [3.66, lerp(2.45, 0.05, f), z + lerp(0.9, 2, f) * s], 0.012); } }
    for (const z of [-13, 13]) { m.set(M.METAL, 0xe8eae8, 0.8); m.box(-41.8, 0, z - 6, -41.6, 2.1, z + 6); m.box(-41.8, 2.1, z - 6, -39.6, 2.2, z + 6, { bottom: true }); m.set(M.PLAIN, 0x0d5a3c, 0.8); m.box(-41.5, 0.1, z - 5.6, -40.9, 1.1, z + 5.6); }
    for (const [sx, sz] of [[1, 1], [-1, -1], [1, -1], [-1, 1]]) { const a = Math.atan2(sz, sx), cx = 32.5 * sx + Math.cos(a) * 53, cz = 50.5 * sz + Math.sin(a) * 53; m.at(cx, 27.5, cz, Math.PI / 2 - a + Math.PI); m.set(M.METAL, 0x2a2c2c, 0.3); m.box(-6, -2.8, -0.6, 6, 2.8, 0.2, { bottom: true }); m.set(M.LAMP, [0.35, 0.02, 0.02], 0, 0.35); m.quad([-5.6, -2.4, 0.26], [5.6, -2.4, 0.26], [5.6, 2.4, 0.26], [-5.6, 2.4, 0.26]); m.home(); }
  }
  head(m, hi);
  plaza(m, hi);
  return m;
}

// ------------------------------------------------------------------ crocodile head: snout along the OSM head outline
const HA = [[-62, 88], [-46, 105], [-26, 119], [-8, 129.5], [8, 137], [20, 142.5], [30.5, 147.5]].map(loc); // axis, neck -> tip
const HC = new THREE.CatmullRomCurve3(HA.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal');
function head(m, hi) {
  const HL = HC.getLength(), tipL = 13;
  const fr = (u) => { const p = HC.getPointAt(clamp(u)), t = HC.getTangentAt(clamp(u)); return { x: p.x, z: p.z, tx: t.x, tz: t.z, rx: -t.z, rz: t.x }; }; // r = right of the travel direction
  const at = (f, side, y, fwd = 0) => [f.x + f.rx * side + f.tx * fwd, y, f.z + f.rz * side + f.tz * fwd];
  // half width: neck 15, slightly pinched behind the nostrils, bulb at the tip, elliptic end
  const uT = 1 - tipL / HL, wid = (u) => { const w = lerp(15, 11.5, smooth(0.25, 0.75, u)) - 1.1 * Math.exp(-(((u - 0.78) / 0.07) ** 2)); return u < uT ? w : w * Math.sqrt(Math.max(0, 1 - ((u - uT) / (1 - uT)) ** 2)) ; };
  const rail = (u) => lerp(26, 29.5, smooth(0, 0.7, u));
  const crown = (u) => { const fore = 11 * (1 - smooth(0.34, 0.64, u)) * smooth(-0.03, 0.07, u), nose = 3.4 * Math.exp(-(((u - 0.9) / 0.055) ** 2)); return Math.max(0.6, fore + nose) * (u > uT ? Math.sqrt(Math.max(0, 1 - ((u - uT) / (1 - uT)) ** 2.4)) : 1); };
  const drop = (u) => lerp(16.5, 6.8, smooth(0, 0.95, u)); // skirt depth
  const nS = hi ? 72 : 18, nR = 18;
  const topP = (u, v) => { const f = fr(u), w = wid(u), a = Math.abs(v), bump = 1 - a ** 2.2; const eye = 1.6 * Math.exp(-(((u - 0.3) / 0.09) ** 2)) * Math.exp(-(((a - 0.5) / 0.22) ** 2)); const s = u * nR, sg = hi ? 0.4 * 4 * (s - Math.floor(s)) * (1 - s + Math.floor(s)) : 0; return at(f, v * w, rail(u) + crown(u) * bump + eye - sg * bump); };
  m.set(M.MEMB, GREEN, 0.36); m.grid((s, t) => topP(s * 0.9995, 1 - 2 * t), nS, hi ? 16 : 6, { flip: false });
  // skirt around: down the right side, round the nose, back on the left
  const skP = (s, t) => { const right = s < 0.5, u = right ? s * 2 : 2 - s * 2, uu = Math.min(u, 0.9995), f = fr(uu), w = wid(uu) + (0.9 * Math.sin(Math.min(1, t * 1.25) * PI) - 2.2 * t * t) * Math.min(1, wid(uu) / 6), fw = uu > uT ? (0.9 * Math.sin(Math.min(1, t * 1.25) * PI) - 2.4 * t * t) * ((uu - uT) / (1 - uT)) : 0; return at(f, (right ? 1 : -1) * w, rail(uu) - drop(uu) * t, fw); };
  // denser sampling near the nose (u -> 1): remap so that the elliptic end is round
  const rm = (s) => { const a = s < 0.5 ? s * 2 : 2 - s * 2, e = 1 - tipL / HL, k = a < 0.72 ? a / 0.72 * e : e + (1 - e) * Math.sin((a - 0.72) / 0.28 * PI / 2); return s < 0.5 ? k / 2 : 1 - k / 2; };
  m.set(M.MESH, SKIRT, 0.55); m.grid((s, t) => skP(rm(s), t), hi ? 120 : 30, hi ? 7 : 3, { flip: true });
  // soffit: funnel from the lower skirt edge inwards / down to the building (dark steel mesh)
  const sof = (s, t) => { const a = skP(s, 1), u = s < 0.5 ? s * 2 : 2 - s * 2, f = fr(clamp(Math.min(u, 0.80))), c = at(f, (s < 0.5 ? 1 : -1) * 2.8, 11.5); return [lerp(a[0], c[0], t), lerp(a[1], c[1], t), lerp(a[2], c[2], t)]; };
  m.set(M.METAL, 0x6e6660, 0.4); m.grid((s, t) => sof(rm(s), t), hi ? 80 : 20, 3, { flip: true });
  if (!hi) { headBuilding(m, fr, at, hi); return; }
  // ribs + rails
  m.set(M.METAL, 0xd9e0dd, 0.55);
  for (let k = 1; k <= nR * 2 + 7; k++) { const s = rm(k / (nR * 2 + 8)); let a = null; for (let i = 0; i <= 6; i++) { const q = skP(s, i / 6), o = skP(s, i / 6); const c = fr(clamp(Math.min(s < 0.5 ? s * 2 : 2 - s * 2, uT))); const dx = o[0] - c.x, dz = o[2] - c.z, l = Math.hypot(dx, dz) || 1; const p = [q[0] + dx / l * 0.1, q[1], q[2] + dz / l * 0.1]; if (a) m.beam(a, p, 0.14); a = p; } }
  { let a = null, b = null; for (let i = 0; i <= 110; i++) { const s = rm(i / 110), p = skP(s, 0), q = skP(s, 1); if (a) { m.beam(a, p, 0.2); m.beam(b, q, 0.22); } a = p; b = q; } }
  for (let k = 1; k < nR; k++) { let a = null; for (let i = 0; i <= 14; i++) { const p = topP(k / nR, 1 - i / 7); p[1] += 0.07; if (a) m.beam(a, p, 0.09); a = p; } }
  // eyes: raised crescent brows over the forehead (arched tube + pale membrane), left and right
  for (const sd of [-1, 1]) {
    const L = 15, uc = 0.31, N = 14, base = [], top = [];
    for (let i = 0; i <= N; i++) { const q = i / N, u = uc + (q - 0.5) * L / HL, f = fr(u), v = sd * (0.62 - 0.10 * Math.sin(PI * q)), b = topP(u, v), h = 3.6 * Math.sin(PI * q) ** 0.8; base.push(b); top.push([b[0] - f.rx * sd * -h * 0.28, Math.min(43.4, b[1] + h), b[2] - f.rz * sd * -h * 0.28]); }
    m.set(M.MEMB, 0xb9d6cb, 0.5); for (let i = 0; i < N; i++) m.quad(base[i], base[i + 1], top[i + 1], top[i]);
    m.set(M.METAL, 0x3aa384, 0.5); for (let i = 0; i < N; i++) m.beam(top[i], top[i + 1], 0.24);
  }
  // nostrils
  for (const sd of [-1, 1]) { const p = topP(0.915, sd * 0.42), f = fr(0.915); m.set(M.PLAIN, 0x17332b, 0.2); const r = []; for (let i = 0; i < 10; i++) { const a = i / 10 * 2 * PI, u = 0.915 + Math.cos(a) * 1.1 / HL, v = sd * 0.42 + Math.sin(a) * 0.075, q = topP(u, v); r.push([q[0], q[1] + 0.08, q[2]]); } void p; void f; for (let i = 1; i < 9; i++) m.tri(r[0], r[i], r[i + 1]); }
  // V columns between the soffit and the building
  m.set(M.METAL, 0xe3e3df, 0.6);
  for (const sd of [-1, 1]) for (let k = 0; k < 6; k++) { const u = 0.36 + k * 0.082, f = fr(u), g = fr(u + 0.035), h = fr(u - 0.035), b = at(f, sd * 6.2, 11.2); for (const q of [g, h]) { const uu = q === g ? u + 0.035 : u - 0.035; m.beam(b, at(q, sd * (wid(uu) - 3.2), rail(uu) - drop(uu) + 0.4), 0.42, 0.34); } }
  headBuilding(m, fr, at, hi);
}
function headBuilding(m, fr, at, hi) {
  // two-storey white building under the head: plinth, green glass, swept white canopy (photo: from the Mudanya road)
  const N = hi ? 26 : 8, w = (q) => 15.5 * Math.sqrt(Math.max(0, 1 - Math.max(0, (q - 0.55) / 0.45) ** 2.4)) + 1.2, U = (q) => 0.12 + q * 0.66;
  const line = (off) => { const L = [], R = []; for (let i = 0; i <= N; i++) { const q = i / N, f = fr(U(q)); const a = at(f, w(q) + off, 0), b = at(f, -w(q) - off, 0); L.push([a[0], a[2]]); R.push([b[0], b[2]]); } return [...L, ...R.reverse()]; };
  const base = line(1.2), glass = line(0), can = line(3.2);
  m.set(M.CONC, 0xe4e4e0, 0.7); m.walls(base, -6, 2.6); m.flat(base, 2.6);
  m.set(M.CURTAIN, 0x2f8068, 0.95, 0.22); m.walls(glass, 2.6, 8.2);
  const top = (x, z) => 11.2 + 0.7 * Math.sin((x + z) / 9);
  m.set(M.METAL, 0xf0f0ed, 0.8); const R = can; for (let i = 0; i < R.length; i++) { const a = R[i], b = R[(i + 1) % R.length]; const q = [[a[0], 8.2, a[1]], [b[0], 8.2, b[1]], [b[0], top(...b), b[1]], [a[0], top(...a), a[1]]]; let ar = 0; for (let k = 0; k < R.length; k++) { const p = R[k], s = R[(k + 1) % R.length]; ar += p[0] * s[1] - s[0] * p[1]; } if (ar < 0) m.quad(...q); else m.quad(q[1], q[0], q[3], q[2]); }
  m.flat(can, 11.3); m.flat(can, 8.2, { down: true });
}

// ------------------------------------------------------------------ plaza, parking, masts
// ground between the river (Nilüfer), the metro line and Yeni Stadyum Caddesi (OSM)
const PAD = [[-118, -108], [-88, -141], [-20, -150], [60, -146], [118, -122], [146, -62], [156, 0], [152, 72], [92, 132], [24, 184], [-56, 238], [-104, 200], [-146, 118], [-146, 60], [-130, -20]];
const PARK = [[[-100, 142], [66, 142], [22, 176], [-54, 228], [-98, 192], [-120, 158]], [[128, -56], [143, -56], [152, 2], [147, 66], [130, 82]]];
export const MASTS = [[-124, -70], [-136, 20], [-138, 100], [-84, 190], [-10, 160], [60, 150], [112, 108], [148, 50], [150, -20], [126, -100], [40, -146], [-50, -146]];
function plaza(m, hi) {
  const ring = (d) => { const r = []; for (let i = 0; i < 96; i++) { const p = rim(i / 96), l = Math.hypot(...p); r.push([p[0] * (1 + d / l), p[1] * (1 + d / l)]); } return r; };
  const P0 = ring(-5), P1 = ring(16);
  m.set(M.PAVE, 0xa39e95, 0.35, 0.15); m.grid((s, t) => { const i = Math.round(s * 96) % 96; return [lerp(P0[i][0], P1[i][0], t), 0.12, lerp(P0[i][1], P1[i][1], t)]; }, 96, 5, { flip: true, uv: (s, t) => { const i = Math.round(s * 96) % 96; return [lerp(P0[i][0], P1[i][0], t), lerp(P0[i][1], P1[i][1], t)]; } });
  m.set(M.PAVE, 0x8f8b84, 0.28, 0.3); m.flat(PAD, 0.05, { holes: [P1] });
  // car parks (south of the stadium and along the east side)
  m.set(M.ASPH, 0x4a4b4d, 0.28, 0.5); for (const k of PARK) m.flat(k, 0.09);
  if (!hi) return;
  m.set(M.CONC, 0xb7b4ad, 0.3); for (let i = 0; i < 96; i++) { const a = P1[i], b = P1[(i + 1) % 96]; m.beam([a[0], 0.12, a[1]], [b[0], 0.12, b[1]], 0.14); }
  for (const [x, z] of MASTS) { m.set(M.METAL, 0xb9bec0, 0.3); m.at(x, 0, z); m.lathe([[0.42, 0], [0.16, 37]], 8); m.set(M.METAL, 0x6b6f70, 0.2); m.lathe([[1.3, 37], [1.3, 37.3], [1.3, 37.3], [0.1, 37.35]], 10); m.set(M.LAMP, [1, 0.9, 0.75], 0, 0.9); for (let i = 0; i < 8; i++) { const a = i / 8 * 2 * PI, c = Math.cos(a), s = Math.sin(a); m.quad([c * 1.2 - s * 0.3, 36.6, s * 1.2 + c * 0.3], [c * 1.2 + s * 0.3, 36.6, s * 1.2 - c * 0.3], [c * 1.7 + s * 0.3, 37, s * 1.7 - c * 0.3], [c * 1.7 - s * 0.3, 37, s * 1.7 + c * 0.3]); } m.home(); }
  around(m);
  // parked cars: low bevelled boxes in the bays (~35 % full)
  let seed = 7; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296); const col = [0xd8d9da, 0x8f9396, 0x2b2d30, 0xb9bcbf, 0x7a1d1a, 0x27426b, 0xe8e8e6, 0x4d5154];
  const inR = (P1, x, z) => { let c = false; for (let i = 0, j = P1.length - 1; i < P1.length; j = i++) if ((P1[i][1] > z) !== (P1[j][1] > z) && x < (P1[j][0] - P1[i][0]) * (z - P1[i][1]) / (P1[j][1] - P1[i][1]) + P1[i][0]) c = !c; return c; };
  for (let x = -150; x < 168; x += 2.5) for (let z = -192; z < 256; z += 16) for (const dz of [2.7 + 2.5, 16 - 5.2]) { if (rnd() > 0.33) continue; const cx = x + 1.25, cz = z + dz; let bad = false; for (const [a, b] of [[-3, -4], [3, 4], [-3, 4], [3, -4]]) if (!PARK.some((k) => inR(k, cx + a, cz + b))) bad = true; if (bad) continue; m.at(cx, 0.05, cz, rnd() < 0.5 ? 0 : PI); m.set(M.METAL, col[Math.floor(rnd() * 8)], 0.25); car(m); m.home(); }
}
// neighbours with an OSM footprint (heights estimated): gate canopies, ticket office, school, state hospital
const GATES = [[[-81, 199], [-90, 198], [-102, 199], [-114, 201], [-124, 205], [-125, 209], [-122, 213], [-114, 214], [-101, 213], [-88, 210], [-80, 206], [-79, 203]], [[127, -95], [125, -87], [125, -74], [127, -62], [130, -52], [134, -51], [138, -54], [140, -61], [140, -75], [138, -88], [134, -96], [131, -97]], [[64, -203], [69, -196], [78, -186], [88, -179], [97, -175], [100, -176], [102, -181], [97, -188], [88, -198], [77, -205], [69, -209], [66, -207]]];
const TICKET = [[-50, 196], [-53, 201], [-52, 208], [-47, 212], [-41, 212], [-36, 208], [-34, 202], [-36, 196], [-42, 193], [-48, 194]];
const SCHOOL = [[158, 208], [174, 201], [170, 192], [180, 187], [191, 212], [183, 215], [192, 235], [174, 244]];
const HOSP = [[492, 51], [423, 86], [469, 139], [365, 228], [320, 175], [277, 239], [257, 226], [286, 183], [244, 134], [262, 118], [299, 162], [303, 158], [281, 132], [387, 42], [405, 63], [409, 60], [375, 21], [394, 4], [436, 54], [482, 31]];
function floors(m, ring, y0, n, fh, wall, glass) { for (let k = 0; k < n; k++) { const y = y0 + k * fh; m.set(M.PLASTER, wall, 0.25); m.walls(ring, y, y + 1.0); m.walls(ring, y + 2.6, y + fh); m.set(M.CURTAIN, glass, 0.6, 0.35); m.walls(inset(ring, 0.18), y + 1.0, y + 2.6); } m.set(M.CONC, 0xaaa8a2, 0.1); m.flat(ring, y0 + n * fh - 0.9); m.set(M.PLASTER, wall, 0.2); m.walls(inset(ring, 0.3).reverse(), y0 + n * fh - 0.9, y0 + n * fh); }
const inset = (ring, d) => { const c = ring.reduce((a, p) => [a[0] + p[0] / ring.length, a[1] + p[1] / ring.length], [0, 0]); return ring.map((p) => { const l = Math.hypot(p[0] - c[0], p[1] - c[1]); return [p[0] + (c[0] - p[0]) / l * d, p[1] + (c[1] - p[1]) / l * d]; }); };
function around(m) {
  for (const g of GATES) { const c = g.reduce((a, p) => [a[0] + p[0] / g.length, a[1] + p[1] / g.length], [0, 0]); m.set(M.MEMB, 0xe6eae6, 0.4); m.flat(g, 5.2); m.flat(g, 4.8, { down: true }); m.set(M.METAL, GREEN, 0.4); m.walls(g, 4.8, 5.25); m.set(M.METAL, 0xc6cac8, 0.3); for (let i = 0; i < g.length; i += 2) { const p = [lerp(g[i][0], c[0], 0.25), lerp(g[i][1], c[1], 0.25)]; m.beam([p[0], 0, p[1]], [p[0], 4.8, p[1]], 0.14); } for (let i = 0; i < 9; i++) { const a = g[Math.floor(i / 9 * g.length)], p = [lerp(a[0], c[0], 0.6), lerp(a[1], c[1], 0.6)]; m.box(p[0] - 0.3, 0, p[1] - 0.6, p[0] + 0.3, 1.2, p[1] + 0.6); } }
  m.set(M.CURTAIN, 0x2a4a45, 0.8, 0.2); m.walls(TICKET, 0, 3.4); m.set(M.METAL, 0xe2e5e2, 0.5); m.walls(TICKET, 3.4, 4.2); m.flat(TICKET, 4.2);
  floors(m, SCHOOL, 0, 4, 3.5, 0xd9c9a4, 0x2b3a44);
  floors(m, HOSP, 0, 2, 4.2, 0xd6d7d4, 0x35505c); const top = inset(HOSP, 7); floors(m, top, 8.4, 6, 3.7, 0xe3e3df, 0x35505c);
}
function car(m) {
  const c = m.col; const sec = [[-2.1, 0.35, 0.62], [-2.05, 0.35, 0.86], [-0.95, 0.3, 0.98]]; void sec;
  m.box(-0.86, 0.28, -2.1, 0.86, 0.85, 2.1); // body
  m.set(M.WIN, 0x12171a, 0); const a = [[-0.8, 0.85, 1.55], [0.8, 0.85, 1.55], [0.66, 1.42, 0.95], [-0.66, 1.42, 0.95]], b = [[0.8, 0.85, -1.2], [-0.8, 0.85, -1.2], [-0.66, 1.42, -0.55], [0.66, 1.42, -0.55]];
  m.quad(...a); m.quad(...b); m.quad(a[1], b[0], b[3], a[2]); m.quad(b[1], a[0], a[3], b[2]);
  m.set(M.METAL, c, 0.25); m.quad(a[3], a[2], b[3], b[2]);
}
const D = (r, deg) => [Math.sin(deg * PI / 180) * r, -Math.cos(deg * PI / 180) * r]; void D;
export const lights = MASTS.map(([x, z]) => ({ p: [x, 37, z], c: [1, 0.9, 0.75], s: 1.2, i: 4 }));
export const pad = PAD; // no trees
export const clear = Array.from({ length: 24 }, (_, i) => [Math.cos(i / 12 * PI) * 335, Math.sin(i / 12 * PI) * 335]); // OSM has no other building here: drops the generic fill
