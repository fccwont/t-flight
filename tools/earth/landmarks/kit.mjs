// Geometry kit for the landmark models (docs/EARTH_WORLD.md "Landmarks"). A model is built offline in local metres
// (x right, y up, -z = the catalogue heading), gets baked sky occlusion per vertex (BVH ray casting) and is written as
// a compact indexed mesh for sim/world/earth/landmarks.js. Vertex: position, normal, uv (metres), colour, material id,
// flood (night flood-light amount), aux (material parameter), ao.
import * as THREE from '../../../vendor/three/build/three.module.js';
export { THREE };
export const M = { PLAIN: 0, STONE: 1, LEAD: 2, CURTAIN: 3, MEMB: 4, MESH: 5, PITCH: 6, SEAT: 7, CONC: 8, PAVE: 9, ASPH: 10, WIN: 11, TILE: 12, LAMP: 13, METAL: 14, PLASTER: 15, MARBLE: 16, MEMBIN: 17, GRASS: 18, ROCK: 19, BRICK: 20, FLAG: 21, RUBBLE: 22 };
const PI = Math.PI;
export const lerp = (a, b, t) => a + (b - a) * t, clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const nrm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
// sRGB hex -> linear 0..1
export const hex = (h) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };

export class Mesh {
  constructor() { this.P = []; this.N = []; this.U = []; this.C = []; this.T = []; this.I = []; this.mat = M.PLAIN; this.col = [0.6, 0.6, 0.6]; this.flood = 0; this.aux = 0; this.xf = null; }
  set(mat, col, flood = this.flood, aux = 0) { this.mat = mat; if (col != null) this.col = typeof col === 'number' ? hex(col) : col; this.flood = flood; this.aux = aux; return this; }
  // local transform for the following geometry: position, rotation about y (rad), uniform scale
  at(x = 0, y = 0, z = 0, ry = 0, s = 1) { this.xf = { x, y, z, c: Math.cos(ry), s: Math.sin(ry), k: s }; return this; }
  home() { this.xf = null; return this; }
  v(p, n, u, w, col = this.col) {
    const X = this.xf;
    if (X) { p = [X.x + X.k * (X.c * p[0] + X.s * p[2]), X.y + X.k * p[1], X.z + X.k * (-X.s * p[0] + X.c * p[2])]; n = [X.c * n[0] + X.s * n[2], n[1], -X.s * n[0] + X.c * n[2]]; }
    this.P.push(p[0], p[1], p[2]); this.N.push(n[0], n[1], n[2]); this.U.push(u, w); this.C.push(col[0], col[1], col[2]); this.T.push(this.mat, this.flood, this.aux);
    return this.P.length / 3 - 1;
  }
  tri(a, b, c, uv) { const n = nrm(cross(sub(b, a), sub(c, a))); const q = uv || autoUv([a, b, c], n); const i = this.v(a, n, ...q[0]); this.v(b, n, ...q[1]); this.v(c, n, ...q[2]); this.I.push(i, i + 1, i + 2); }
  // counter-clockwise seen from outside; uv default: u horizontal metres, v = height / slope metres
  quad(a, b, c, d, uv) {
    let n = cross(sub(c, a), sub(d, b)); n = nrm(n);
    const q = uv || autoUv([a, b, c, d], n);
    const i = this.v(a, n, ...q[0]); this.v(b, n, ...q[1]); this.v(c, n, ...q[2]); this.v(d, n, ...q[3]);
    this.I.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  // smooth surface f(s, t) -> [x, y, z] with s, t in 0..1; uv = arc lengths; flip = reverse the facing
  grid(f, ns, nt, { flip = false, closeS = false, uv = null, col = null } = {}) {
    const G = [];
    for (let j = 0; j <= nt; j++) { const r = []; for (let i = 0; i <= ns; i++) r.push(f(i / ns, j / nt)); G.push(r); }
    const Nn = G.map((r) => r.map(() => [0, 0, 0]));
    const add = (j, i, n) => { const q = Nn[j][i]; q[0] += n[0]; q[1] += n[1]; q[2] += n[2]; };
    for (let j = 0; j < nt; j++) for (let i = 0; i < ns; i++) {
      const a = G[j][i], b = G[j][i + 1], c = G[j + 1][i + 1], d = G[j + 1][i], n = cross(sub(c, a), sub(d, b));
      add(j, i, n); add(j, i + 1, n); add(j + 1, i + 1, n); add(j + 1, i, n);
    }
    if (closeS) for (let j = 0; j <= nt; j++) { const a = Nn[j][0], b = Nn[j][ns], m = [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; Nn[j][0] = m; Nn[j][ns] = m; }
    const base = this.P.length / 3, sg = flip ? -1 : 1;
    const su = G.map((r) => { let l = 0; return r.map((p, i) => (l += i ? Math.hypot(...sub(p, r[i - 1])) : 0)); });
    const sv = G[0].map((_, i) => { let l = 0; return G.map((r, j) => (l += j ? Math.hypot(...sub(r[i], G[j - 1][i])) : 0)); });
    for (let j = 0; j <= nt; j++) for (let i = 0; i <= ns; i++) { const n = nrm(Nn[j][i]); const q = uv ? uv(i / ns, j / nt, su[j][i], sv[i][j]) : [su[j][i], sv[i][j]]; this.v(G[j][i], [n[0] * sg, n[1] * sg, n[2] * sg], q[0], q[1], col ? col(i / ns, j / nt) : this.col); }
    const W = ns + 1;
    for (let j = 0; j < nt; j++) for (let i = 0; i < ns; i++) { const a = base + j * W + i, b = a + 1, c = b + W, d = a + W; if (flip) this.I.push(a, c, b, a, d, c); else this.I.push(a, b, c, a, c, d); }
  }
  box(x0, y0, z0, x1, y1, z1, { top = true, bottom = false } = {}) {
    const p = (x, y, z) => [x, y, z];
    this.quad(p(x0, y0, z1), p(x1, y0, z1), p(x1, y1, z1), p(x0, y1, z1)); this.quad(p(x1, y0, z0), p(x0, y0, z0), p(x0, y1, z0), p(x1, y1, z0));
    this.quad(p(x1, y0, z1), p(x1, y0, z0), p(x1, y1, z0), p(x1, y1, z1)); this.quad(p(x0, y0, z0), p(x0, y0, z1), p(x0, y1, z1), p(x0, y1, z0));
    if (top) this.quad(p(x0, y1, z1), p(x1, y1, z1), p(x1, y1, z0), p(x0, y1, z0));
    if (bottom) this.quad(p(x0, y0, z0), p(x1, y0, z0), p(x1, y0, z1), p(x0, y0, z1));
  }
  // beam with a square section between two points
  beam(a, b, r, r2 = r, caps = false) {
    const d = nrm(sub(b, a)), up = Math.abs(d[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0], s = nrm(cross(d, up)), t = cross(s, d);
    const q = (o, k, sx, sy) => [o[0] + (s[0] * sx + t[0] * sy) * k, o[1] + (s[1] * sx + t[1] * sy) * k, o[2] + (s[2] * sx + t[2] * sy) * k];
    const S = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (let i = 0; i < 4; i++) { const m = S[i], n = S[(i + 1) % 4]; this.quad(q(a, r, ...n), q(a, r, ...m), q(b, r2, ...m), q(b, r2, ...n)); }
    if (caps) { this.quad(...S.map((m) => q(b, r2, ...m)).reverse()); this.quad(...S.map((m) => q(a, r, ...m))); }
  }
  // surface of revolution: profile [[r, y], ...] bottom -> top; a break (sharp edge) where a point is repeated
  lathe(prof, seg = 24, { a0 = 0, a1 = 2 * PI, cx = 0, cz = 0, flute = 0, fluteN = 0 } = {}) {
    const runs = [[prof[0]]];
    for (let i = 1; i < prof.length; i++) { const p = prof[i], q = prof[i - 1]; if (p[0] === q[0] && p[1] === q[1]) runs.push([p]); else runs[runs.length - 1].push(p); }
    for (const r of runs) {
      if (r.length < 2) continue;
      this.grid((s, t) => { const k = Math.round(t * (r.length - 1)), a = a0 + (a1 - a0) * s, R = r[k][0] * (flute ? 1 - flute * (0.5 + 0.5 * Math.cos(a * fluteN)) : 1); return [cx + Math.sin(a) * R, r[k][1], cz + Math.cos(a) * R]; }, seg, r.length - 1, { closeS: Math.abs(a1 - a0 - 2 * PI) < 1e-6 });
    }
  }
  // sharp-edged revolution (prisms, stepped cornices): every profile segment is its own strip
  prism(prof, seg, o = {}) { const p2 = []; prof.forEach((p, i) => { p2.push(p); if (i && i < prof.length - 1) p2.push(p); }); const { a0 = 0, cx = 0, cz = 0 } = o; for (let k = 0; k + 1 < prof.length; k++) for (let i = 0; i < seg; i++) { const A = a0 + i / seg * 2 * PI, B = a0 + (i + 1) / seg * 2 * PI, q = (a, r, y) => [cx + Math.sin(a) * r, y, cz + Math.cos(a) * r]; const [r0, y0] = prof[k], [r1, y1] = prof[k + 1]; if (r0 < 1e-3) this.tri(q(A, 0, y0), q(B, r1, y1), q(A, r1, y1)); else if (r1 < 1e-3) this.tri(q(A, r0, y0), q(B, r0, y0), q(A, 0, y1)); else this.quad(q(A, r0, y0), q(B, r0, y0), q(B, r1, y1), q(A, r1, y1)); } }
  // dome: k = height / radius of the profile; ribs via material LEAD (uv.x = arc metres)
  dome(cx, y, cz, r, h, seg = 32, ring = 10, { a0 = 0, a1 = 2 * PI } = {}) {
    this.grid((s, t) => { const a = a0 + (a1 - a0) * s, e = t * PI / 2 * 0.9999; return [cx + Math.sin(a) * r * Math.cos(e), y + h * Math.sin(e), cz + Math.cos(a) * r * Math.cos(e)]; }, seg, ring, { closeS: Math.abs(a1 - a0 - 2 * PI) < 1e-6, uv: (s, t, u, v) => [s * (a1 - a0) * r, v] });
  }
  // polygon ring [[x, z], ...] -> walls; holes not needed. Any orientation.
  walls(ring, y0, y1, open = false) {
    const R = ccw(ring), n = R.length; let u = 0;
    for (let i = 0; i < n - (open ? 1 : 0); i++) { const a = R[i], b = R[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.02) continue; this.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], [[u, y0], [u + L, y0], [u + L, y1], [u, y1]]); u += L; }
  }
  flat(ring, y, { holes = [], down = false } = {}) {
    const c = ring.map((p) => new THREE.Vector2(p[0], p[1])), hs = holes.map((h) => h.map((p) => new THREE.Vector2(p[0], p[1])));
    const tr = THREE.ShapeUtils.triangulateShape(c, hs), all = [...ring, ...holes.flat()], n = [0, down ? -1 : 1, 0], b = this.P.length / 3;
    const Y = typeof y === 'function' ? y : () => y;
    for (const p of all) this.v([p[0], Y(p[0], p[1]), p[1]], n, p[0], p[1]);
    for (const t of tr) { const [p, q, r] = t.map((i) => all[i]); const ar = (q[0] - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (q[1] - p[1]); const up = ar < 0; if (up !== down) this.I.push(b + t[0], b + t[1], b + t[2]); else this.I.push(b + t[0], b + t[2], b + t[1]); }
  }
  extrude(ring, y0, y1, holes) { this.walls(ring, y0, y1); this.flat(ring, y1, { holes }); }
  // arched opening on a wall: wall frame origin o, right r, outward normal n (unit [x,z] pairs), centre u, sill y, width w,
  // total height h (round / pointed arch), depth d: reveal + recessed pane (material given)
  arch(o, r, u, y, w, h, d, pane, { pointed = 0, seg = 8, frame = null, reveal = null, sill = true } = {}) {
    const n = [-r[1], r[0]]; // outward: right-hand rule for walls listed counter-clockwise from above
    const W = (a, b, e) => [o[0] + r[0] * a - n[0] * e, b, o[1] + r[1] * a - n[1] * e];
    const hw = w / 2, pts = [], ah = hw * (1 + pointed);
    const ys = y + h - ah;
    pts.push([u + hw, y], [u + hw, ys]);
    for (let i = 1; i < seg; i++) { const a = i / seg * PI; const cx = Math.cos(a), sy = Math.sin(a); pts.push([u + hw * cx, ys + ah * (pointed ? 1 - Math.pow(Math.abs(cx), 1.35) : sy)]); }
    pts.push([u - hw, ys], [u - hw, y]);
    const keep = [this.mat, this.col, this.flood, this.aux];
    if (reveal) this.set(...reveal);
    for (let i = 0; i < pts.length - (sill ? 0 : 1); i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; this.quad(W(a[0], a[1], -0.02), W(b[0], b[1], -0.02), W(b[0], b[1], d), W(a[0], a[1], d)); }
    this.set(...pane);
    const c = [u, y + h * 0.45];
    for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; this.tri(W(c[0], c[1], d), W(a[0], a[1], d), W(b[0], b[1], d), [[c[0], c[1]], [a[0], a[1]], [b[0], b[1]]]); }
    if (frame) { this.set(...frame.set); const k = frame.w, e = -(frame.out || 0.12); for (let i = 0; i < pts.length - 1; i++) { const a = pts[i], b = pts[i + 1], q = (p) => { const dx = p[0] - u, dy = Math.max(0, p[1] - ys), l = Math.hypot(dx, dy) || 1; return [p[0] + dx / l * k, p[1] + dy / l * k]; }; const A = q(a), B = q(b); this.quad(W(...a, e), W(...A, e), W(...B, e), W(...b, e)); this.quad(W(...A, e), W(...A, 0.02), W(...B, 0.02), W(...B, e)); } }
    [this.mat, this.col, this.flood, this.aux] = keep;
  }
  add(m) { const b = this.P.length / 3; for (const k of ['P', 'N', 'U', 'C', 'T']) { const s = m[k], d = this[k]; for (let i = 0; i < s.length; i++) d.push(s[i]); } for (const i of m.I) this.I.push(i + b); }
  get tris() { return this.I.length / 3; }
}
function autoUv(p, n) {
  if (Math.abs(n[1]) > 0.8) return p.map((q) => [q[0], q[2]]);
  const l = Math.hypot(n[0], n[2]) || 1, r = [n[2] / l, -n[0] / l]; const s = Math.hypot(n[0], n[2]);
  return p.map((q) => [q[0] * r[0] + q[2] * r[1], s > 0.3 ? q[1] / s : q[1]]);
}
export function ccw(ring) { let a = 0; for (let i = 0; i < ring.length; i++) { const p = ring[i], q = ring[(i + 1) % ring.length]; a += p[0] * q[1] - q[0] * p[1]; } return a > 0 ? ring.slice().reverse() : ring.slice(); }
export const area = (ring) => { let a = 0; for (let i = 0; i < ring.length; i++) { const p = ring[i], q = ring[(i + 1) % ring.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a / 2); };
export const centroid = (ring) => { let x = 0, z = 0; for (const p of ring) { x += p[0]; z += p[1]; } return [x / ring.length, z / ring.length]; };

// ------------------------------------------------------------------ sky occlusion
export function bakeAO(m, { rays = 40, dist = 60, ground = true } = {}) {
  const P = m.P, I = m.I, nT = I.length / 3, cen = new Float32Array(nT * 3), bb = new Float32Array(nT * 6), ord = new Uint32Array(nT);
  for (let t = 0; t < nT; t++) { ord[t] = t; for (let k = 0; k < 3; k++) { const a = P[I[t * 3] * 3 + k], b = P[I[t * 3 + 1] * 3 + k], c = P[I[t * 3 + 2] * 3 + k]; bb[t * 6 + k] = Math.min(a, b, c); bb[t * 6 + 3 + k] = Math.max(a, b, c); cen[t * 3 + k] = (a + b + c) / 3; } }
  const nb = [], nl = []; // node bounds (6), [left/start, count (0 = inner)]
  const build = (s, e) => {
    const id = nl.length; nl.push(null); const B = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9], cB = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
    for (let i = s; i < e; i++) { const t = ord[i]; for (let k = 0; k < 3; k++) { B[k] = Math.min(B[k], bb[t * 6 + k]); B[3 + k] = Math.max(B[3 + k], bb[t * 6 + 3 + k]); cB[k] = Math.min(cB[k], cen[t * 3 + k]); cB[3 + k] = Math.max(cB[3 + k], cen[t * 3 + k]); } }
    nb[id] = B;
    const ax = [0, 1, 2].sort((a, b) => (cB[3 + b] - cB[b]) - (cB[3 + a] - cB[a]))[0];
    if (e - s <= 4 || cB[3 + ax] - cB[ax] < 1e-5) { nl[id] = [s, e - s, 0]; return id; }
    const sl = ord.subarray(s, e); sl.sort((a, b) => cen[a * 3 + ax] - cen[b * 3 + ax]); const mid = (s + e) >> 1;
    const L = build(s, mid), R = build(mid, e); nl[id] = [L, 0, R]; return id;
  };
  build(0, nT);
  const NB = new Float32Array(nl.length * 6); nb.forEach((b, i) => NB.set(b, i * 6));
  const st = new Int32Array(128);
  const hit = (ox, oy, oz, dx, dy, dz, tm) => {
    const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz; let sp = 0; st[sp++] = 0;
    while (sp) {
      const n = st[--sp], o = n * 6; let a = (NB[o] - ox) * ix, b = (NB[o + 3] - ox) * ix, t0 = Math.min(a, b), t1 = Math.max(a, b);
      a = (NB[o + 1] - oy) * iy; b = (NB[o + 4] - oy) * iy; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
      a = (NB[o + 2] - oz) * iz; b = (NB[o + 5] - oz) * iz; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
      if (t1 < Math.max(t0, 0) || t0 > tm) continue;
      const L = nl[n]; if (!L[1]) { st[sp++] = L[0]; st[sp++] = L[2]; continue; }
      for (let i = L[0]; i < L[0] + L[1]; i++) {
        const t = ord[i] * 3, A = I[t] * 3, B = I[t + 1] * 3, C = I[t + 2] * 3;
        const e1x = P[B] - P[A], e1y = P[B + 1] - P[A + 1], e1z = P[B + 2] - P[A + 2], e2x = P[C] - P[A], e2y = P[C + 1] - P[A + 1], e2z = P[C + 2] - P[A + 2];
        const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x, det = e1x * px + e1y * py + e1z * pz;
        if (Math.abs(det) < 1e-9) continue; const f = 1 / det, sx = ox - P[A], sy = oy - P[A + 1], sz = oz - P[A + 2], u = f * (sx * px + sy * py + sz * pz); if (u < 0 || u > 1) continue;
        const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, v = f * (dx * qx + dy * qy + dz * qz); if (v < 0 || u + v > 1) continue;
        const tt = f * (e2x * qx + e2y * qy + e2z * qz); if (tt > 0.03 && tt < tm) return true;
      }
    }
    return false;
  };
  // cosine-weighted hemisphere (fibonacci), distance-limited
  const dirs = []; for (let i = 0; i < rays; i++) { const u = (i + 0.5) / rays, a = i * 2.39996323, r = Math.sqrt(u); dirs.push([r * Math.cos(a), r * Math.sin(a), Math.sqrt(1 - u)]); }
  const nV = P.length / 3, ao = new Float32Array(nV), cache = new Map();
  for (let i = 0; i < nV; i++) {
    const n = [m.N[i * 3], m.N[i * 3 + 1], m.N[i * 3 + 2]], key = `${P[i * 3].toFixed(2)},${P[i * 3 + 1].toFixed(2)},${P[i * 3 + 2].toFixed(2)},${n.map((x) => x.toFixed(1)).join()}`;
    const c = cache.get(key); if (c !== undefined) { ao[i] = c; continue; }
    const up = Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], s = nrm(cross(up, n)), t = cross(n, s);
    const ox = P[i * 3] + n[0] * 0.08, oy = P[i * 3 + 1] + n[1] * 0.08, oz = P[i * 3 + 2] + n[2] * 0.08; let k = 0;
    for (const d of dirs) { const dx = s[0] * d[0] + t[0] * d[1] + n[0] * d[2] + 1e-7, dy = s[1] * d[0] + t[1] * d[1] + n[1] * d[2] + 1e-7, dz = s[2] * d[0] + t[2] * d[1] + n[2] * d[2] + 1e-7; if (hit(ox, oy, oz, dx, dy, dz, dist)) continue; k += ground && dy < 0 ? 0.55 : 1; }
    ao[i] = k / rays; cache.set(key, ao[i]);
  }
  m.ao = ao;
}

// ------------------------------------------------------------------ file: "LMK1", then per LOD: header + arrays
export function pack(lods) {
  const parts = [], u32 = (...a) => parts.push(Buffer.from(Uint32Array.from(a).buffer)), f32 = (...a) => parts.push(Buffer.from(Float32Array.from(a).buffer));
  u32(0x314b4d4c, lods.length);
  for (const m of lods) {
    const n = m.P.length / 3, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], m.P[i * 3 + k]); hi[k] = Math.max(hi[k], m.P[i * 3 + k]); }
    const sc = [0, 1, 2].map((k) => Math.max(hi[k] - lo[k], 1e-3) / 65535);
    u32(n, m.I.length); f32(...lo, ...sc);
    // planar, delta-coded for gzip
    const pos = new Uint16Array(n * 3), uv = new Int16Array(n * 2), b8 = new Uint8Array(n * 10);
    for (let k = 0; k < 3; k++) { let p = 0; for (let i = 0; i < n; i++) { const q = Math.round((m.P[i * 3 + k] - lo[k]) / sc[k]); pos[k * n + i] = (q - p) & 0xffff; p = q; } }
    for (let k = 0; k < 2; k++) { let p = 0; for (let i = 0; i < n; i++) { const q = Math.max(-32700, Math.min(32700, Math.round(m.U[i * 2 + k] * 50))); uv[k * n + i] = q - p; p = q; } }
    const put = (k, i, v) => { b8[k * n + i] = Math.max(0, Math.min(255, Math.round(v))); };
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) { put(k, i, m.N[i * 3 + k] * 127 + 128); put(3 + k, i, Math.sqrt(clamp(m.C[i * 3 + k])) * 255); }
      put(6, i, m.T[i * 3]); put(7, i, m.T[i * 3 + 1] * 255); put(8, i, m.T[i * 3 + 2] * 255); put(9, i, (m.ao ? m.ao[i] : 1) * 255);
    }
    const idx = new Int32Array(m.I.length); let p = 0; m.I.forEach((v, i) => { idx[i] = v - p; p = v; });
    for (const a of [pos, uv, b8, idx]) { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength); parts.push(b); if (b.length % 4) parts.push(Buffer.alloc(4 - b.length % 4)); }
  }
  return Buffer.concat(parts);
}
