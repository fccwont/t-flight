// Parts kit for the airport models (terminals + control towers), used by apt/bake.mjs with one hand-written spec per airport
// (apt/specs*.mjs). Local metres: x east, y up, z south (heading 0). A terminal is its real footprint with a roof height
// function, facade bands per side (airside / landside / ends), raised halls, canopies, portals, skylights and roof plant.
import { Mesh, M as M0, THREE, hex, ccw, area, clamp } from '../kit.mjs';
export const M = Object.assign(M0, { AGL: 23, ACP: 24, SEAM: 25, GAR: 26 });
export { Mesh, hex, ccw, area };
const PI = Math.PI, dot = (a, b) => a[0] * b[0] + a[1] * b[1];
export const pip = (r, x, z) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > z) !== (r[j][1] > z) && x < (r[j][0] - r[i][0]) * (z - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
const rnd = (s) => () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
// drop near-duplicate and collinear points
export function clean(ring, tol = 0.6) {
  let r = ring.slice(); if (r.length > 1 && Math.hypot(r[0][0] - r.at(-1)[0], r[0][1] - r.at(-1)[1]) < 0.05) r.pop();
  for (let pass = 0; pass < 4; pass++) {
    const o = [];
    for (let i = 0; i < r.length; i++) {
      const a = o.length ? o.at(-1) : r.at(-1), b = r[i], c = r[(i + 1) % r.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]), L = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
      if (r.length - (i - o.length) > 4 && (l < tol || Math.abs((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / L < tol * 0.35)) continue;
      o.push(b);
    }
    if (o.length === r.length || o.length < 4) break; r = o;
  }
  return ccw(r);
}
export function obb(ring) { // direction of the minimum-area box
  let best = null;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 3) continue;
    const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], v = [-u[1], u[0]], U = ring.map((p) => dot(p, u)), V = ring.map((p) => dot(p, v));
    const A = (Math.max(...U) - Math.min(...U)) * (Math.max(...V) - Math.min(...V)); if (!best || A < best.A) best = { A, u };
  }
  return best.u;
}
const half = (P, d, c, s) => { const o = []; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], fa = (dot(a, d) - c) * s, fb = (dot(b, d) - c) * s; if (fa >= 0) o.push(a); if ((fa > 0 && fb < 0) || (fa < 0 && fb > 0)) { const t = fa / (fa - fb); o.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); } } return o; };
export const clipRect = (P, u, v, [u0, u1, v0, v1]) => { let r = half(P, u, u0, 1); if (r.length) r = half(r, u, u1, -1); if (r.length) r = half(r, v, v0, 1); if (r.length) r = half(r, v, v1, -1); return r; };
export function offset(R, d) { // miter offset of a ccw() ring, outwards for d > 0
  const n = R.length, N = R.map((a, i) => { const b = R[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [-(b[1] - a[1]) / L, (b[0] - a[0]) / L]; });
  return R.map((p, i) => { const a = N[(i + n - 1) % n], b = N[i]; let x = a[0] + b[0], z = a[1] + b[1]; const k = x * b[0] + z * b[1]; const s = k > 0.45 ? d / k : d / 0.9 * 0.7; return [p[0] + x * s, p[1] + z * s]; });
}
// ---------------------------------------------------------------- roofs: { t, dir, rise, n, ... } -> height over the eaves
const ROOF = {
  flat: () => 0,
  vault: (s, r) => { const f = (s * (r.n || 1)) % 1 || (s > 0.5 ? 1 : 0), q = 2 * f - 1; return r.rise * (Math.sqrt(Math.max(0, 1.44 - q * q)) - 0.6633) / 0.5367; },
  gable: (s, r) => { const f = (s * (r.n || 1)) % 1 || (s > 0.5 ? 1 : 0); return r.rise * (1 - Math.abs(2 * f - 1)); },
  butterfly: (s, r) => r.rise * Math.abs(2 * s - 1),
  gull: (s, r) => r.rise * Math.pow(Math.abs(2 * s - 1), 1.8),
  tilt: (s, r) => r.rise * s,
  wave: (s, r) => r.rise * (0.5 + 0.5 * Math.sin((s * (r.n || 1) + (r.ph || 0)) * 2 * PI)),
  swoosh: (s, r) => { const p = r.peak ?? 0.65; return r.rise * (s < p ? Math.sin(s / p * PI / 2) : 1 - (1 - (r.end ?? 0.4)) * (1 - Math.cos((s - p) / (1 - p) * PI / 2))); },
  saw: (s, r) => r.rise * ((s * (r.n || 4)) % 1),
  poly: (s, r) => { const P = r.pts; let i = 0; while (i < P.length - 2 && s > P[i + 1][0]) i++; const a = P[i], b = P[i + 1]; return a[1] + (b[1] - a[1]) * clamp((s - a[0]) / (b[0] - a[0])); },
  hip: (s, r) => r.rise * Math.min(1, Math.min(s, 1 - s) / (r.k || 0.25)),
};
const SHARP = { poly: 1, gable: 1, butterfly: 1, saw: 1, hip: 1, tilt: 1, flat: 1 };
const col = (c) => (typeof c === 'number' ? hex(c) : c);
// material by facade kind
function setKind(m, k, o, S) {
  const c = o.col ?? S.col ?? 0xb9bdc0;
  if (k === 'g') m.set(M.AGL, o.tint ?? S.tint ?? 0x5d7480, 0.8, clamp((o.fh ?? S.fh ?? 4.5) / 16));
  else if (k === 'p') m.set(M.ACP, c, 0.25, clamp((o.pw ?? S.pw ?? 1.5) / 8));
  else if (k === 'r') m.set(M.SEAM, c, 0.25);
  else if (k === 's') m.set(M.MARBLE, c, 0.3, clamp((o.pw ?? 0.6) / 4));
  else if (k === 'b') m.set(M.BRICK, c, 0.25);
  else if (k === 'c') m.set(M.CONC, c, 0.25);
  else if (k === 'k') m.set(M.GAR, o.col ?? 0x8d9499, 0.25);
  else m.set(M.PLAIN, c, 0.25);
}
export class Terminal {
  constructor(m, ring, S, ctx, y0 = 0) {
    Object.assign(this, { m, S, ctx, y0, hi: ctx.hi });
    this.R = clean(ring); this.u = ctx.u; this.v = ctx.v;
    const U = this.R.map((p) => dot(p, this.u)), V = this.R.map((p) => dot(p, this.v));
    this.b = [Math.min(...U), Math.max(...U), Math.min(...V), Math.max(...V)]; if (ctx.vb) { this.b[2] = ctx.vb[0]; this.b[3] = ctx.vb[1]; } if (ctx.ub) { this.b[0] = ctx.ub[0]; this.b[1] = ctx.ub[1]; }
    this.H = S.H; this.roof = S.roof || { t: 'flat' };
    const d = this.roof.dir === 'v' ? 'v' : 'u'; this.d = this[d]; this.d0 = d === 'u' ? this.b[0] : this.b[2]; this.dL = (d === 'u' ? this.b[1] - this.b[0] : this.b[3] - this.b[2]) || 1;
    const rf = this.roof, seg = rf.t === 'flat' || rf.t === 'tilt' ? 1 : rf.t === 'butterfly' ? 2 : rf.t === 'hip' ? 0 : rf.t === 'gable' ? 2 * (rf.n || 1) : rf.t === 'saw' ? (rf.n || 4) : (rf.t === 'vault' ? (this.hi ? 14 : 6) : rf.t === 'wave' ? (this.hi ? 12 : 6) : this.hi ? 18 : 8) * (rf.n || 1);
    this.cuts = rf.t === 'hip' ? [0, rf.k || 0.25, 1 - (rf.k || 0.25), 1] : Array.from({ length: seg + 1 }, (_, i) => i / seg);
    if (rf.t === 'poly') this.cuts = rf.pts.map((q) => q[0]);
    if (rf.lim) this.cuts = [0, ...this.cuts.map((c) => rf.lim[0] + c * (rf.lim[1] - rf.lim[0])), 1];
  }
  uv(fu, fv) { const U = this.b[0] + (this.b[1] - this.b[0]) * fu, V = this.b[2] + (this.b[3] - this.b[2]) * fv; return [this.u[0] * U + this.v[0] * V, this.u[1] * U + this.v[1] * V]; }
  s(p) { return (dot(p, this.d) - this.d0) / this.dL; }
  h(p, bias = 0) { const rf = this.roof; let s = this.s(p) + bias; if (rf.t !== 'tilt' && rf.t !== 'wave') s = clamp(s, 0, rf.t === 'saw' ? 0.99999 : 1); let q = 0; if (rf.tv) q = rf.tv * ((dot(p, this.v) - this.b[2]) / (this.b[3] - this.b[2])); return this.H + ROOF[rf.t](s, rf) + q; }
  // surface over a ring following the roof, lifted by dy
  sheet(R, dy, down = false) {
    const m = this.m, C = this.cuts.slice(), lo = Math.min(...R.map((p) => this.s(p))), hi = Math.max(...R.map((p) => this.s(p))), e = [-this.d[1], this.d[0]];
    C[0] = Math.min(C[0], lo) - 1e-4; C[C.length - 1] = Math.max(C.at(-1), hi) + 1e-4;
    for (let k = 0; k + 1 < C.length; k++) {
      let P = half(R, this.d, this.d0 + C[k] * this.dL, 1); if (P.length) P = half(P, this.d, this.d0 + C[k + 1] * this.dL, -1); if (P.length < 3) continue;
      P = P.filter((p, i) => { const q = P[(i + 1) % P.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-3; }); if (P.length < 3) continue;
      const mid = (C[k] + C[k + 1]) / 2, sharp = SHARP[this.roof.t], tr = THREE.ShapeUtils.triangulateShape(P.map((p) => new THREE.Vector2(p[0], p[1])), []);
      const id = P.map((p) => {
        const s = this.s(p), bias = (mid - s) * (sharp ? 0.6 : 0.03), ds = 0.004, g = (this.h(p, bias + ds) - this.h(p, bias - ds)) / (2 * ds * this.dL);
        const gv = this.roof.tv ? this.roof.tv / (this.b[3] - this.b[2]) : 0;
        let n = [-(g * this.d[0] + gv * this.v[0]), 1, -(g * this.d[1] + gv * this.v[1])]; const l = Math.hypot(...n) * (down ? -1 : 1); n = n.map((x) => x / l);
        const y = this.h(p, sharp ? (mid - s) * 1e-4 : 0) + dy;
        return m.v([p[0], y, p[1]], n, dot(p, e) - dot(this.ctx.o, e), dot(p, this.d) - dot(this.ctx.o, this.d));
      });
      for (const t of tr) { const [a, b, c] = t.map((i) => P[i]), up = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]) < 0; if (up !== down) m.I.push(id[t[0]], id[t[1]], id[t[2]]); else m.I.push(id[t[0]], id[t[2]], id[t[1]]); }
    }
  }
  // split edge a-b at the roof cuts
  split(a, b) { const sa = this.s(a), sb = this.s(b), T = [0, 1]; for (const c of this.cuts) { const t = (c - sa) / (sb - sa); if (t > 0.002 && t < 0.998) T.push(t); } return T.sort((p, q) => p - q); }
  strip(a, b, y0, y1f, off, y0f = null) { // wall strip along a-b, bottom y0 (or y0f), top function
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.05) return; const r = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], n = [-r[1], r[0]], T = this.split(a, b), m = this.m;
    for (let i = 0; i + 1 < T.length; i++) {
      let t0 = T[i], t1 = T[i + 1]; const p = [a[0] + r[0] * L * t0, a[1] + r[1] * L * t0], q = [a[0] + r[0] * L * t1, a[1] + r[1] * L * t1], bs = this.roof.t === 'saw' ? 1e-4 * Math.sign(this.s(q) - this.s(p)) : 0;
      const ya = y0f ? y0f(p, bs) : y0, yb = y0f ? y0f(q, -bs) : y0, yc = Math.max(yb, y1f(q, -bs)), yd = Math.max(ya, y1f(p, bs)); if (yc - yb < 0.01 && yd - ya < 0.01) continue;
      const e0 = i === 0 ? -off * 0.95 : 0, e1 = i === T.length - 2 ? off * 0.95 : 0, W = (z, y, e) => [z[0] + n[0] * off + r[0] * e, y, z[1] + n[1] * off + r[1] * e];
      const u0 = L * t0 + e0, u1 = L * t1 + e1, vb = this.y0;
      m.quad(W(p, ya, e0), W(q, yb, e1), W(q, yc, e1), W(p, yd, e0), [[u0, ya - vb], [u1, yb - vb], [u1, yc - vb], [u0, yd - vb]]);
      if (off > 0.12 && this.hi) { const W0 = (z, y, e) => [z[0] + r[0] * e, y, z[1] + r[1] * e]; m.quad(W(p, yd, e0), W(q, yc, e1), W0(q, yc, e1), W0(p, yd, e0)); if (ya > this.y0 + 0.3) m.quad(W0(p, ya, e0), W0(q, yb, e1), W(q, yb, e1), W(p, ya, e0)); }
    }
  }
  facade(a, b, F) {
    const S = this.S, m = this.m, L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.3) return; const r = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], n = [-r[1], r[0]], y0 = this.y0;
    const at = (u, o = 0) => [a[0] + r[0] * u + n[0] * o, a[1] + r[1] * u + n[1] * o], top = (p, bs) => this.h(p, bs) + 0.02;
    let y = y0 - (y0 ? 0.3 : 2.5); const B = F.b || [[1e3, 'g']];
    for (const [yt, k, o = {}] of B) {
      const y1 = Math.min(1e3, y0 + yt), k2 = L < 2.2 && k === 'g' && !F.gs ? 'g' : k; setKind(m, k2 === 'w' ? 'p' : k2, o, S);
      this.strip(a, b, y, (p, bs) => Math.min(y1, top(p, bs)), o.o ?? (k === 'g' ? 0 : 0.06));
      if (k === 'w' && L > 3) { // punched windows in a solid band: rows of floors
        const fh = o.fh || 3.6, pw = o.p || 3, w = o.w || 1.6, h = o.h || 1.7, sill = o.sill ?? 0.95, nx = Math.floor((L - 0.6) / pw);
        for (let yy = Math.max(y, y0); yy + sill + h < Math.min(y1, this.H + 0.3); yy += fh) for (let i = 0; i < nx; i++) {
          const uc = L / 2 + (i - (nx - 1) / 2) * pw, q0 = at(uc - w / 2, 0.075), q1 = at(uc + w / 2, 0.075), ya = yy + sill, yb = ya + h;
          m.set(M.WIN, o.tint ?? S.tint ?? 0x33424b, 0.55); m.quad([q0[0], ya, q0[1]], [q1[0], ya, q1[1]], [q1[0], yb, q1[1]], [q0[0], yb, q0[1]], [[i * 2.5 + 0.1, yy], [i * 2.5 + 2.4, yy], [i * 2.5 + 2.4, yy + 2.9], [i * 2.5 + 0.1, yy + 2.9]]);
          if (this.hi) { m.set(M.PLAIN, o.fr ?? 0xd8dadb, 0.2); const s0 = at(uc - w / 2 - 0.1, 0.18), s1 = at(uc + w / 2 + 0.1, 0.18), t0 = at(uc - w / 2 - 0.1, 0.06), t1 = at(uc + w / 2 + 0.1, 0.06); m.quad([s0[0], ya - 0.1, s0[1]], [s1[0], ya - 0.1, s1[1]], [s1[0], ya, s1[1]], [s0[0], ya, s0[1]]); m.quad([s0[0], ya, s0[1]], [s1[0], ya, s1[1]], [t1[0], ya, t1[1]], [t0[0], ya, t0[1]]); }
        }
      }
      y = y1; if (y1 > this.H + 60) break;
    }
    // vertical fins / piers along the edge
    for (const f of [].concat(F.fin || [])) {
      if (!this.hi && !f.far) continue; const p = f.p || 6, nf = Math.floor(L / p); if (L < Math.min(p, 4)) continue; m.set(f.k === 'c' ? M.CONC : f.k === 's' ? M.MARBLE : M.METAL, f.col ?? 0xd9dcde, 0.35);
      for (let i = 0; i <= nf; i++) { const uu = (L - nf * p) / 2 + i * p, w = f.w || 0.25, d = f.d || 0.5, yb = y0 + (f.y0 || 0), q = at(uu), yt = f.y1 ? Math.min(y0 + f.y1, this.h(q)) : this.h(q); if (yt < yb + 0.5) continue;
        const c = [at(uu - w / 2), at(uu + w / 2), at(uu + w / 2, d), at(uu - w / 2, d)], P = (k, yy) => [c[k][0], yy, c[k][1]];
        m.quad(P(3, yb), P(2, yb), P(2, yt), P(3, yt)); m.quad(P(2, yb), P(1, yb), P(1, yt), P(2, yt)); m.quad(P(0, yb), P(3, yb), P(3, yt), P(0, yt)); if (f.y1) m.quad(P(3, yt), P(2, yt), P(1, yt), P(0, yt)); }
    }
    for (const f of [].concat(F.rail || [])) { // horizontal sun-shades / bands
      if (!this.hi && !f.far) continue; m.set(M.METAL, f.col ?? 0xd9dcde, 0.3); for (const yy of f.y) { const h = f.h || 0.2, d = f.d || 0.5; if (y0 + yy + h > Math.min(this.h(a), this.h(b))) continue; const c = [at(0), at(L), at(L, d), at(0, d)], P = (k, q) => [c[k][0], y0 + yy + q, c[k][1]]; m.quad(P(3, 0), P(2, 0), P(2, h), P(3, h)); m.quad(P(3, h), P(2, h), P(1, h), P(0, h)); m.quad(P(0, 0), P(1, 0), P(2, 0), P(3, 0)); } }
    if (F.arch && L > F.arch.p) { const A = F.arch, na = Math.floor((L - 0.5) / A.p), o = at(0, 0.08); for (let i = 0; i < na; i++) { const uc = L / 2 + (i - (na - 1) / 2) * A.p; m.set(M.MARBLE, A.col ?? 0xd9c7a0, 0.3, 0.15); if (this.hi || i % 1 === 0) m.arch(o, r, uc, y0 + (A.y || 0.3), A.w, A.h, -0.05, [M.WIN, A.tint ?? 0x2b3940, 0.7], { pointed: A.pt || 0, seg: this.hi ? 8 : 5, sill: false, frame: this.hi ? { set: [M.MARBLE, A.fr ?? 0xe6d8b8, 0.3, 0.15], w: A.fw || 0.4, out: 0.2 } : null }); } }
  }
  build() {
    const { m, S, R, ctx, hi } = this, n = R.length, big = S.th ?? 0.8, over = S.over ?? 0;
    if (S.arc) return this.arc();
    for (let i = 0; i < n; i++) { const a = R[i], b = R[(i + 1) % n]; if (ctx.inner?.(a, b)) continue; const side = ctx.side(a, b), F = S.f[side] || S.f.all || S.f.l || S.f.a; this.facade(a, b, F); }
    const rk = (dn) => { const c = dn ? S.soffit ?? S.rcol ?? 0xc9ccce : S.rcol ?? 0xaeb3b6; if (S.rmat === 'flat') m.set(M.CONC, c, 0); else if (S.rmat === 'memb') m.set(M.MEMB, c, 0.2); else m.set(M.SEAM, c, 0.02); };
    if (this.roof.t === 'flat' && !over) { // parapet roof
      const p = S.par ?? 0.9; if (S.rmat == null) m.set(M.CONC, S.rcol ?? 0x9a9c9c, 0); else rk(); this.sheet(R, 0);
      const In = offset(R, -0.35), Ou = offset(R, 0.1), y1 = this.H + p, yl = this.H - (S.fas ?? 0.5); m.set(M.ACP, S.pcol ?? S.col ?? 0xc6cacc, 0.25, 0.25);
      for (let i = 0; i < n; i++) { const j = (i + 1) % n, q = (P, k, y) => [P[k][0], y, P[k][1]]; m.quad(q(Ou, i, yl), q(Ou, j, yl), q(Ou, j, y1), q(Ou, i, y1)); m.quad(q(Ou, i, y1), q(Ou, j, y1), q(In, j, y1), q(In, i, y1)); if (hi) m.quad(q(In, j, this.H), q(In, i, this.H), q(In, i, y1), q(In, j, y1)); }
    } else {
      const O = ctx.O || (over ? offset(R, over) : R), th = big; rk(); this.sheet(O, th); if (over && (hi || over > 3)) { m.set(M.ACP, S.soffit ?? 0xd6d9da, 0.45, 0.3); this.sheet(O, 0, true); }
      m.set(M.ACP, S.pcol ?? 0xd4d7d9, 0.25, 0.3); for (let i = 0; i < O.length; i++) if (!ctx.inner?.(O[i], O[(i + 1) % O.length])) this.strip(O[i], O[(i + 1) % O.length], 0, (p, bs) => this.h(p, bs) + th + 0.03, 0.01, (p, bs) => this.h(p, bs) - (over ? 0 : 0.3));
    }
    this.extras(); return this;
  }
  // curved terminal: the footprint cut into sectors around the centre of its airside arc, each with a radial frame
  arc() {
    const { S, m, R, ctx } = this, P = []; for (let i = 0; i < R.length; i++) { const a = R[i], b = R[(i + 1) % R.length]; if (ctx.side(a, b) === 'a') P.push(a, b); }
    let sx = 0, sz = 0; for (const p of P) { sx += p[0]; sz += p[1]; } const mx = sx / P.length, mz = sz / P.length; let A = 0, B = 0, C = 0, D = 0, E = 0; // Kasa circle fit
    for (const p of P) { const x = p[0] - mx, z = p[1] - mz, q = x * x + z * z; A += x * x; B += x * z; C += z * z; D += x * q; E += z * q; }
    const det = A * C - B * B, cx = mx + (D * C - E * B) / det / 2, cz = mz + (A * E - B * D) / det / 2, rad = (p) => Math.hypot(p[0] - cx, p[1] - cz), an = (p) => Math.atan2(p[0] - cx, p[1] - cz);
    const O = offset(R, S.over || 0), ref = Math.atan2(this.v[0], this.v[1]), rel = (p) => { let a = an(p) - ref; while (a > PI) a -= 2 * PI; while (a < -PI) a += 2 * PI; return a; };
    const a0 = Math.min(...O.map(rel)) - 1e-3, a1 = Math.max(...O.map(rel)) + 1e-3, N = S.arc.n, rO = Math.max(...R.map(rad));
    for (let k = 0; k < N; k++) {
      const g0 = ref + a0 + (a1 - a0) * k / N, g1 = ref + a0 + (a1 - a0) * (k + 1) / N, gm = (g0 + g1) / 2, n0 = [Math.cos(g0), -Math.sin(g0)], n1 = [Math.cos(g1), -Math.sin(g1)], c0 = cx * n0[0] + cz * n0[1], c1 = cx * n1[0] + cz * n1[1];
      const cut = (Q) => { let q = half(Q, n0, c0, 1); if (q.length) q = half(q, n1, c1, -1); return q; }, Rk = cut(R), Ok = cut(O); if (Rk.length < 3 || area(Rk) < 4) continue;
      const v = [Math.sin(gm), Math.cos(gm)], u = [v[1], -v[0]], dep = area(Rk) / (rO * (g1 - g0)), M2 = dep > (S.arc.deep || 60) ? S.arc.main : S.arc.pier, on = (p, n, c) => Math.abs(p[0] * n[0] + p[1] * n[1] - c) < 0.06;
      const Sk = { ...S, ...M2, arc: null, vol: null, canopy: null }, c = cx * v[0] + cz * v[1], rk = Rk.map(rad), depth = M2?.depth || Math.max(...rk) - Math.min(...rk);
      new Terminal(m, Rk, Sk, { ...ctx, u, v, O: S.over ? Ok : null, vb: [c + rO - depth, c + rO], inner: (p, q) => (on(p, n0, c0) && on(q, n0, c0)) || (on(p, n1, c1) && on(q, n1, c1)) }).build();
    }
    return this;
  }
  inside(p, r = 0) { return pip(this.R, p[0], p[1]) && (!r || [[r, 0], [-r, 0], [0, r], [0, -r]].every((q) => pip(this.R, p[0] + q[0], p[1] + q[1]))); }
  // box in the terminal frame: centre p, half sizes along u / v
  bx(p, hu, hv, y0, y1, o = {}) { const { u, v, m } = this, C = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [p[0] + u[0] * hu * a + v[0] * hv * b, p[1] + u[1] * hu * a + v[1] * hv * b]); const R = ccw(C); m.walls(R, y0, y1); if (o.top !== false) m.flat(R, y1); if (o.bottom) m.flat(R, y0, { down: true }); }
  extras() {
    const { S, m, hi, ctx } = this, rs = rnd(S.seed || 77);
    for (const k of [].concat(S.sky || [])) { // glass skylight strips on the roof: n across dir, width w, from..to
      const nn = k.n || 5, along = k.dir || 'v'; for (let i = 0; i < nn; i++) { const f = (k.a ?? 0) + (k.b != null ? k.b - (k.a ?? 0) : 1) * (i + 0.5) / nn, ns = k.seg || (hi ? 12 : 4);
        for (let j = 0; j < ns; j++) { const g0 = (k.from ?? 0.1) + ((k.to ?? 0.9) - (k.from ?? 0.1)) * j / ns, g1 = (k.from ?? 0.1) + ((k.to ?? 0.9) - (k.from ?? 0.1)) * (j + 1) / ns, A = along === 'v' ? this.uv(f, g0) : this.uv(g0, f), B = along === 'v' ? this.uv(f, g1) : this.uv(g1, f); if (!this.inside(A, k.w / 2) || !this.inside(B, k.w / 2)) continue;
          const L = Math.hypot(B[0] - A[0], B[1] - A[1]), r = [(B[0] - A[0]) / L, (B[1] - A[1]) / L], w = k.w / 2, n = [-r[1] * w, r[0] * w], y = (p) => this.h(p) + (S.th ?? 0.8) * (this.roof.t === 'flat' && !S.over ? 0 : 1), hh = k.h ?? 0.9, a1 = [A[0] + n[0], A[1] + n[1]], a2 = [A[0] - n[0], A[1] - n[1]], b1 = [B[0] + n[0], B[1] + n[1]], b2 = [B[0] - n[0], B[1] - n[1]], ya = y(A), yb = y(B);
          m.set(M.CURTAIN, k.tint ?? 0x6d8791, 0.6, 0.2); m.quad([a1[0], ya, a1[1]], [b1[0], yb, b1[1]], [B[0], yb + hh, B[1]], [A[0], ya + hh, A[1]]); m.quad([b2[0], yb, b2[1]], [a2[0], ya, a2[1]], [A[0], ya + hh, A[1]], [B[0], yb + hh, B[1]]);
          m.set(M.PLAIN, 0xc9cdd0, 0.2); m.tri([a2[0], ya, a2[1]], [a1[0], ya, a1[1]], [A[0], ya + hh, A[1]]); m.tri([b1[0], yb, b1[1]], [b2[0], yb, b2[1]], [B[0], yb + hh, B[1]]); } } }
    for (const k of [].concat(S.dome || [])) { const p = this.uv(k.u, k.v), y = this.h(p) + 0.5; m.set(k.glass ? M.CURTAIN : M.LEAD, k.col ?? (k.glass ? 0x6f8f9c : 0xaab0b3), k.glass ? 0.7 : 0.1, k.glass ? 0.2 : 0.2); m.dome(p[0], y, p[1], k.r, k.h ?? k.r * 0.5, hi ? 28 : 14, hi ? 8 : 4); m.set(M.ACP, 0xd0d3d5, 0.2, 0.25); m.prism([[k.r + 0.3, y - 1.2], [k.r + 0.3, y + 0.25], [k.r - 0.1, y + 0.25]], hi ? 28 : 14, { cx: p[0], cz: p[1] }); }
    if (S.plant && hi) for (let i = 0, k = 0; i < S.plant * 6 && k < S.plant; i++) { const p = this.uv(0.06 + 0.88 * rs(), 0.1 + 0.8 * rs()), a = 1.5 + 3 * rs(), b = 1 + 1.5 * rs(), h = 1.3 + 1.5 * rs(); if (!this.inside(p, a + 1.5)) continue; k++; const y = this.h(p) + (S.over ? S.th ?? 0.8 : 0); m.set(M.SEAM, 0xb4b8ba, 0); this.bx(p, a, b, y + 0.25, y + h); m.set(M.PLAIN, 0x3a3d3f, 0); this.bx([p[0] + this.u[0] * a * 0.4, p[1] + this.u[1] * a * 0.4], 0.7, 0.7, y + h, y + h + 0.18); if (rs() > 0.5) { m.set(M.METAL, 0xc3c7c9, 0); this.bx([p[0] + this.u[0] * (a + 3), p[1] + this.u[1] * (a + 3)], 3, 0.35, y + 0.4, y + 1.1); } }
    for (const k of [].concat(S.vol || [])) { // raised volumes: rect in footprint fractions; clip = cut out of the footprint
      const [a, b, c, d] = k.r, B = this.b, rc = [B[0] + (B[1] - B[0]) * a, B[0] + (B[1] - B[0]) * b, B[2] + (B[3] - B[2]) * c, B[2] + (B[3] - B[2]) * d];
      const P = k.clip === false ? [[a, c], [b, c], [b, d], [a, d]].map((q) => this.uv(...q)) : clipRect(k.in ? offset(this.R, -k.in) : (k.y0 ?? 9) < 1 ? offset(this.R, 0.16) : this.R, this.u, this.v, rc); if (P.length < 3 || area(P) < 5) continue;
      new Terminal(m, P, { f: S.f, tint: S.tint, col: S.col, ...k, seed: (S.seed || 77) + 5 }, ctx, k.y0 ?? Math.max(0, this.H - 0.5)).build();
    }
    for (const k of [].concat(S.tent || [])) for (let i = 0; i < (k.n || 1); i++) { // membrane peaks on the roof
      const p = this.uv(k.u0 + (k.u1 - k.u0) * (k.n > 1 ? i / (k.n - 1) : 0.5), k.v ?? 0.5), y = this.h(p) + 0.6, w = k.w / 2, d = (k.d || k.w) / 2, h = k.h || 5, f = (s, t) => { const a = s * 2 * PI, q = 1 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))), e = 1 - t, x = Math.cos(a) * q * w * e, z = Math.sin(a) * q * d * e; return [p[0] + this.u[0] * x + this.v[0] * z, y + h * Math.pow(t, 1.9), p[1] + this.u[1] * x + this.v[1] * z]; };
      m.set(M.MEMB, k.col ?? 0xeef0ee, 0.6); m.grid(f, hi ? 24 : 8, hi ? 7 : 3, {}); m.set(M.METAL, 0xdddddd, 0.2); m.beam([p[0], y, p[1]], [p[0], y + h + 1.5, p[1]], 0.15); }
    for (const k of [].concat(S.canopy || [])) this.canopy(k);
    for (const k of [].concat(S.portal || [])) this.portal(k);
  }
  // the k-th longest edge of a side: { o, r, n, L }
  edge(side = 'l', k = 0, minB = 0) {
    const R = this.R, E = []; for (let i = 0; i < R.length; i++) { const a = R[i], b = R[(i + 1) % R.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (this.ctx.side(a, b) === side) E.push({ o: a, r: [(b[0] - a[0]) / L, (b[1] - a[1]) / L], n: [-(b[1] - a[1]) / L, (b[0] - a[0]) / L], L }); }
    if (!E.length) for (let i = 0; i < R.length; i++) { const a = R[i], b = R[(i + 1) % R.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = [-(b[1] - a[1]) / L, (b[0] - a[0]) / L], q = dot(n, this.v) * (side === 'l' ? -1 : 1); if (q > 0.6) E.push({ o: a, r: [(b[0] - a[0]) / L, (b[1] - a[1]) / L], n, L }); }
    E.sort((p, q) => q.L - p.L); return E[k] || E[0];
  }
  // full front line of a side: outermost line parallel to the main direction, over the footprint width
  line(side = 'l') { const s = side === 'l' ? -1 : 1, V = side === 'l' ? this.b[2] : this.b[3], n = [this.v[0] * s, this.v[1] * s], r = [n[1], -n[0]], a = dot(r, this.u) > 0 ? this.b[0] : this.b[1]; return { o: [this.u[0] * a + this.v[0] * V, this.u[1] * a + this.v[1] * V], r, n, L: this.b[1] - this.b[0] }; }
  canopy(k) {
    const E = k.line ? this.line(k.e || 'l') : this.edge(k.e || 'l', k.k || 0), { m, hi } = this; if (!E) return; const a = E.L * (k.a?.[0] ?? 0.05), b = E.L * (k.a?.[1] ?? 0.95), D = k.d || 10, H = k.H || 6, th = k.th ?? 0.5, ns = k.t === 'flat' || !k.t ? 1 : hi ? 10 : 5, seg = k.t === 'wave' || k.t === 'vaults' ? (k.n || 5) * (hi ? 8 : 4) : 1;
    const W = (s, d, y) => [E.o[0] + E.r[0] * s + E.n[0] * d, y, E.o[1] + E.r[1] * s + E.n[1] * d], d0 = k.d0 ?? -0.3;
    const f = (s, t) => { const q = k.t === 'arch' ? Math.sin(t * PI) * (k.rise || 1.5) : k.t === 'up' ? t * (k.rise || 2) : k.t === 'down' ? -t * t * (k.rise || 2) : k.t === 'bow' ? Math.sin(t * PI / 2) * (k.rise || 2) : k.t === 'wave' ? (k.rise || 1) * Math.sin(s * (k.n || 5) * 2 * PI) : k.t === 'vaults' ? (k.rise || 2) * Math.sqrt(Math.max(0, 1 - Math.pow(2 * ((s * (k.n || 5)) % 1 || (s > 0.5 ? 1 : 0)) - 1, 2))) : 0; return H + q; };
    const mat = () => (k.glass ? m.set(M.CURTAIN, k.col ?? 0x7f98a2, 0.5, 0.2) : k.memb ? m.set(M.MEMB, k.col ?? 0xe9e9e4, 0.5) : m.set(M.ACP, k.col ?? 0xd8dbdd, 0.4, 0.3));
    mat(); const P = (s, t, y) => W(a + (b - a) * s, d0 + (D - d0) * t, f(s, t) + y);
    m.grid((s, t) => P(s, t, th), seg, ns, { flip: false }); m.grid((s, t) => P(s, t, 0), seg, ns, { flip: true });
    m.set(M.ACP, k.fcol ?? k.col ?? 0xd8dbdd, 0.4, 0.3); for (let i = 0; i < seg; i++) m.quad(P((i + 1) / seg, 1, 0), P(i / seg, 1, 0), P(i / seg, 1, th), P((i + 1) / seg, 1, th));
    for (let j = 0; j < ns; j++) { m.quad(P(0, j / ns, 0), P(0, (j + 1) / ns, 0), P(0, (j + 1) / ns, th), P(0, j / ns, th)); m.quad(P(1, (j + 1) / ns, 0), P(1, j / ns, 0), P(1, j / ns, th), P(1, (j + 1) / ns, th)); }
    if (k.post !== null) { const o = k.post || {}, p = o.p || 12, np = Math.max(1, Math.round((b - a - 3) / p)), pr = o.r || 0.3; for (let i = 0; i <= np; i++) for (const t of o.t || [0.82]) { const s = (1.5 + (b - a - 3) * i / np) / (b - a), g = P(s, t, 0), h = g[1]; m.set(o.k === 's' ? M.MARBLE : o.k === 'c' ? M.CONC : M.METAL, o.col ?? 0xe2e4e5, 0.3, 0.2);
        if (o.type === 'v' && hi) { for (const q of [-1, 1]) m.beam([g[0], 0, g[2]], [g[0] + E.r[0] * q * p * 0.28, h, g[2] + E.r[1] * q * p * 0.28], pr * 0.8); } else if (o.type === 'tree' && hi) { m.beam([g[0], 0, g[2]], [g[0], h * 0.6, g[2]], pr); for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) m.beam([g[0], h * 0.58, g[2]], [g[0] + (E.r[0] * x + E.n[0] * z) * p * 0.25, h, g[2] + (E.r[1] * x + E.n[1] * z) * p * 0.25], pr * 0.5); } else if (o.type === 'sq') m.beam([g[0], 0, g[2]], [g[0], h, g[2]], pr); else m.prism([[pr, 0], [pr, h]], hi ? 10 : 5, { cx: g[0], cz: g[2] }); } }
  }
  portal(k) { // entrance block in front of the facade: frame + recessed glass
    const E = k.line ? this.line(k.e || 'l') : this.edge(k.e || 'l', k.k || 0), m = this.m; if (!E) return; const c = E.L * (k.at ?? 0.5), w = k.w / 2, h = k.h, d = k.d || 4, t = k.t || 1.2, W = (s, e) => [E.o[0] + E.r[0] * (c + s) + E.n[0] * e, E.o[1] + E.r[1] * (c + s) + E.n[1] * e];
    const bx = (s0, s1, e0, e1, y0, y1) => { const R = ccw([W(s0, e0), W(s1, e0), W(s1, e1), W(s0, e1)]); m.walls(R, y0, y1); m.flat(R, y1); if (y0 > 0.5) m.flat(R, y0, { down: true }); };
    setKind(m, k.kind || 'p', { col: k.col }, this.S); bx(-w, -w + t, -0.5, d, -1, h); bx(w - t, w, -0.5, d, -1, h); bx(-w + t, w - t, -0.5, d, h - (k.hb || t), h);
    if (k.gl !== false) { m.set(M.AGL, k.tint ?? this.S.tint ?? 0x5d7480, 0.9, 0.28); const a = W(-w + t, d - (k.rec ?? 1)), b = W(w - t, d - (k.rec ?? 1)); const n = [-(b[1] - a[1]), b[0] - a[0]]; const [p, q] = dot(n, E.n) > 0 ? [a, b] : [b, a]; m.quad([p[0], 0, p[1]], [q[0], 0, q[1]], [q[0], h - (k.hb || t), q[1]], [p[0], h - (k.hb || t), p[1]], [[0, 0], [k.w - 2 * t, 0], [k.w - 2 * t, h - (k.hb || t)], [0, h - (k.hb || t)]]); }
  }
}
// ---------------------------------------------------------------- control towers
// T: { H (top of the cab roof), shaft: { prof [[r, y]…] | r, sides, col, mat, smooth }, neck, floors, cab: { r, h, sides, lean, rcol }, col, band, base }
export function tower(m, x, z, T, hi) {
  const H = T.H, cb = { r: 4.6, h: 4.2, sides: 8, lean: 0.8, over: 0.7, rcol: 0xd5d8da, ...(T.cab || {}) }, sh = { sides: 16, col: 0xcfcbc1, r: 3, k: 'c', ...(T.shaft || {}) }, a0 = (T.rot || 0) * PI / 180, C = { a0, cx: x, cz: z };
  const yr = H - 1, yc = yr - cb.h, neckH = T.neck?.h ?? 4, yn = yc - (T.fl || 0) * 3.6 - 0.6, sg = (n) => (hi ? n : Math.min(n, 12));
  const mat = (k, c, f = 0.3) => m.set(k === 'c' ? M.CONC : k === 'p' ? M.ACP : k === 's' ? M.MARBLE : k === 'b' ? M.BRICK : k === 'r' ? M.SEAM : k === 'g' ? M.AGL : M.PLASTER, c, f, k === 'p' ? 0.25 : k === 'g' ? 0.26 : k === 's' ? 0.15 : 0);
  const body = (P, n, smooth) => (smooth ? m.lathe(P, sg(n), C) : m.prism(P, sg(n), C));
  mat(sh.k, sh.col); const prof = sh.prof ? sh.prof.map(([r, f]) => [r, f <= 1.0001 ? f * (yn - neckH) : f]) : [[sh.r, 0], [sh.r2 ?? sh.r, yn - neckH]]; prof[0] = [prof[0][0], -2.5];
  if (sh.twin) { for (const s of [-1, 1]) m.prism(prof.map(([r, y]) => [r, y]), sg(sh.sides), { a0, cx: x + Math.cos(a0) * sh.twin * s, cz: z - Math.sin(a0) * sh.twin * s }); } else body(prof, sh.sides, sh.smooth ?? sh.sides > 12);
  const rT = prof.at(-1)[0] + (sh.twin || 0) * 0.6; const rn = T.neck?.r ?? cb.r + 0.6; // flare up to the working floors
  mat(T.neck?.k || sh.k, T.neck?.col ?? sh.col); body([[sh.twin ? prof.at(-1)[0] : rT, yn - neckH], ...(T.neck?.curve ? [[rT + (rn - rT) * 0.25, yn - neckH * 0.55], [rT + (rn - rT) * 0.62, yn - neckH * 0.22]] : []), [rn, yn]], T.neck?.sides ?? cb.sides > 10 ? Math.max(cb.sides, 16) : cb.sides, !!T.neck?.curve && sh.sides > 12);
  for (let i = 0; i < (T.fl || 0); i++) { const y = yn + i * 3.6; mat(T.fk || 'p', T.col ?? 0xd8dbdc); m.prism([[rn, y], [rn, y + 1.1]], cb.sides, C); m.set(M.WIN, 0x32444c, 0.5); m.prism([[rn - 0.1, y + 1.1], [rn - 0.1, y + 2.7]], cb.sides, C); mat(T.fk || 'p', T.col ?? 0xd8dbdc); m.prism([[rn, y + 2.7], [rn, y + 3.6]], cb.sides, C); }
  // gallery slab + railing
  const rg = rn + (T.gal ?? 0.9), yg = yc - 0.6; m.set(M.CONC, T.gcol ?? 0xc4c7c8, 0.3); m.prism([[rn - 0.4, yg], [rg, yg], [rg, yc], [cb.r - 0.6, yc]], cb.sides, C);
  if (hi) { m.set(M.METAL, T.rail ?? 0xd0d3d5, 0.2); for (const q of [0.55, 1.05]) m.prism([[rg - 0.08, yc + q], [rg - 0.08, yc + q + 0.06]], cb.sides, C); for (let i = 0; i < cb.sides * 2; i++) { const a = a0 + i / cb.sides * PI, k = i % 2 ? Math.cos(PI / cb.sides) : 1, p = [x + Math.sin(a) * (rg - 0.1) * k, z + Math.cos(a) * (rg - 0.1) * k]; m.beam([p[0], yc, p[1]], [p[0], yc + 1.1, p[1]], 0.035); } }
  // cab: sill, outward leaning glass, corner mullions, roof slab
  mat(T.fk || 'p', T.col ?? 0xd8dbdc); m.prism([[cb.r, yc], [cb.r + cb.lean * 0.2, yc + 0.9]], cb.sides, C);
  m.set(M.WIN, cb.tint ?? 0x20383a, 0.35); m.prism([[cb.r + cb.lean * 0.2, yc + 0.9], [cb.r + cb.lean, yr]], cb.sides, C);
  m.set(M.METAL, cb.mcol ?? 0x9aa0a4, 0.1); for (let i = 0; i < cb.sides * (hi ? 2 : 1); i++) { const a = a0 + (hi ? i / cb.sides * PI : i / cb.sides * 2 * PI), k = hi && i % 2 ? Math.cos(PI / cb.sides) : 1, r0 = (cb.r + cb.lean * 0.2) * k, r1 = (cb.r + cb.lean) * k; m.beam([x + Math.sin(a) * r0, yc + 0.9, z + Math.cos(a) * r0], [x + Math.sin(a) * r1, yr, z + Math.cos(a) * r1], hi && i % 2 ? 0.05 : 0.1); }
  const ro = cb.r + cb.lean + cb.over; m.set(M.ACP, cb.rcol, 0.35, 0.2); m.prism([[cb.r, yr], [ro, yr], [ro, yr + 0.7], [ro - 1.2, yr + 1], [0.01, yr + (cb.rise ?? 1.15)]], cb.sides, C);
  m.set(M.METAL, 0xdedede, 0.1); m.beam([x, yr + 1, z], [x, yr + (T.mast ?? 5), z], 0.1, 0.05); if (hi) { for (const [dx, dz, h] of [[1.6, 0.8, 3], [-1.4, 1.2, 2.5], [-0.6, -1.8, 3.4], [1.8, -1.4, 2.2]]) m.beam([x + dx, yr + 0.9, z + dz], [x + dx, yr + 0.9 + h, z + dz], 0.05); m.set(M.PLAIN, 0xe9e9e9, 0); m.dome(x - 1.9, yr + 1.4, z - 0.4, 0.7, 0.8, 10, 4); m.prism([[0.7, yr + 0.9], [0.7, yr + 1.4]], 10, { cx: x - 1.9, cz: z - 0.4 }); }
  // decorative parts
  if (T.fins && (hi || T.fins.far)) { const f = T.fins; m.set(M.METAL, f.col ?? 0xd8dbdd, 0.4); for (let i = 0; i < f.n; i++) { const a = a0 + i / f.n * 2 * PI, q = (r, y) => [x + Math.sin(a) * r, y, z + Math.cos(a) * r], pr = f.prof || [...prof.map(([r, y]) => [r + 0.3, y]), [rn + 0.3, yn]]; for (let k = 0; k + 1 < pr.length; k++) m.beam(q(...pr[k]), q(...pr[k + 1]), f.w || 0.18); } }
  if (T.lattice) { const f = T.lattice, L = hi ? 1 : 0.5, n = Math.round(f.n * L), P = f.prof, rr = (y) => { for (let i = 0; i + 1 < P.length; i++) if (y <= P[i + 1][1]) { const t = (y - P[i][1]) / (P[i + 1][1] - P[i][1]); return P[i][0] + (P[i + 1][0] - P[i][0]) * (0.5 - 0.5 * Math.cos(t * PI)); } return P.at(-1)[0]; }, y1 = P.at(-1)[1], st = Math.round((f.st || 12) * L); m.set(M.METAL, f.col ?? 0xe4e2da, 0.5); for (const sgn of [-1, 1]) for (let i = 0; i < n; i++) for (let k = 0; k < st; k++) { const q = (j) => { const y = y1 * j / st, a = (i / n + sgn * j / st * (f.turn || 0.25)) * 2 * PI, r = rr(y); return [x + Math.sin(a) * r, y, z + Math.cos(a) * r]; }; m.beam(q(k), q(k + 1), f.w || 0.16); } }
  if (T.band) for (const [y0, y1, c, k] of T.band) { mat(k || 'p', c); const rr = (y) => { let r = prof.at(-1)[0]; for (let i = 0; i + 1 < prof.length; i++) if (y >= prof[i][1] && y <= prof[i + 1][1]) r = prof[i][0] + (prof[i + 1][0] - prof[i][0]) * (y - prof[i][1]) / (prof[i + 1][1] - prof[i][1]); return r + 0.12; }; body([[rr(y0), y0], [rr(y1), y1]], sh.sides, sh.sides > 12); }
  if (T.slit !== null && hi && !sh.twin) { m.set(M.WIN, 0x2b383e, 0.4); const s = T.slit || {}, n = s.n || 1; for (let i = 0; i < n; i++) { const a = a0 + (i + 0.5) / sh.sides * 2 * PI * Math.round(sh.sides / n); for (let y = 6; y < yn - neckH - 3; y += 4) { let r = prof.at(-1)[0]; for (let k = 0; k + 1 < prof.length; k++) if (y >= prof[k][1] && y <= prof[k + 1][1]) r = prof[k][0] + (prof[k + 1][0] - prof[k][0]) * (y - prof[k][1]) / (prof[k + 1][1] - prof[k][1]); r = r * (sh.sides > 12 ? 1 : Math.cos(PI / sh.sides)) + 0.04; const w = s.w || 0.5, d = [Math.sin(a), Math.cos(a)], t = [d[1], -d[0]], q = (e, yy) => [x + d[0] * r + t[0] * e, yy, z + d[1] * r + t[1] * e]; m.quad(q(-w, y), q(w, y), q(w, y + 1.7), q(-w, y + 1.7), [[0.2, 0.2], [2.3, 0.2], [2.3, 2.8], [0.2, 2.8]]); } } }
  return { light: [x, H + 0.4, z], cab: [x, yc + 2, z] };
}

// jet-bridge stubs mapped into a footprint: morphological opening (radius r) on a 1 m grid, outline traced and straightened
export function despike(ring, r = 7) {
  const q = 1, x0 = Math.min(...ring.map((p) => p[0])) - r * 2, z0 = Math.min(...ring.map((p) => p[1])) - r * 2, W = Math.ceil((Math.max(...ring.map((p) => p[0])) + r * 2 - x0) / q), H = Math.ceil((Math.max(...ring.map((p) => p[1])) + r * 2 - z0) / q);
  let G = new Uint8Array(W * H); // scanline fill
  for (let j = 0; j < H; j++) { const z = z0 + (j + 0.5) * q, X = []; for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; if ((a[1] > z) !== (b[1] > z)) X.push(a[0] + (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1])); } X.sort((a, b) => a - b); for (let k = 0; k + 1 < X.length; k += 2) for (let i = Math.max(0, Math.ceil((X[k] - x0) / q - 0.5)); i < W && x0 + (i + 0.5) * q < X[k + 1]; i++) G[j * W + i] = 1; }
  // exact Euclidean distance (two passes) to the cells of value v
  const dist = (S, v) => { const D = new Float32Array(W * H).fill(1e9), f = new Float32Array(Math.max(W, H)), go = (n, get, set) => { for (let i = 0; i < n; i++) f[i] = get(i); const vv = new Int32Array(n), zz = new Float32Array(n + 1); let k = 0; vv[0] = 0; zz[0] = -1e20; zz[1] = 1e20; for (let p = 1; p < n; p++) { let s; do { const t = vv[k]; s = ((f[p] + p * p) - (f[t] + t * t)) / (2 * p - 2 * t); } while (s <= zz[k] && --k >= 0); k++; vv[k] = p; zz[k] = s; zz[k + 1] = 1e20; } k = 0; for (let p = 0; p < n; p++) { while (zz[k + 1] < p) k++; const t = vv[k]; set(p, (p - t) * (p - t) + f[t]); } }; for (let i = 0; i < W; i++) go(H, (j) => (S[j * W + i] === v ? 0 : 1e8), (j, d) => { D[j * W + i] = d; }); for (let j = 0; j < H; j++) go(W, (i) => D[j * W + i], (i, d) => { D[j * W + i] = d; }); return D; };
  let D = dist(G, 0); const E = D.map ? Uint8Array.from(D, (d) => (d > r * r ? 1 : 0)) : 0; D = dist(E, 1); G = Uint8Array.from(D, (d) => (d <= (r + 0.7) * (r + 0.7) ? 1 : 0));
  // largest outline: follow cell borders
  const at = (i, j) => i >= 0 && j >= 0 && i < W && j < H && G[j * W + i], seen = new Set(); let best = [];
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (at(i, j) && !at(i, j - 1) && !seen.has(j * W + i)) { let x = i, y = j, d = 0; const P = []; let g = 0; do { P.push([x, y]); if (d === 0) seen.add(y * W + x); const [dx, dy] = [[1, 0], [0, 1], [-1, 0], [0, -1]][d]; x += dx; y += dy; const L = [[x, y - 1], [x, y], [x - 1, y], [x - 1, y - 1]][d], Rr = [[x, y], [x - 1, y], [x - 1, y - 1], [x, y - 1]][d]; if (at(...L)) d = (d + 3) % 4; else if (!at(...Rr)) d = (d + 1) % 4; } while ((x !== i || y !== j || d !== 0) && ++g < 1e6); if (P.length > best.length) best = P; }
  const pts = best.map(([x, y]) => [x0 + x * q, z0 + y * q]), dp = (a, b, tol) => { let m = 0, k = -1; const A = pts[a], B = pts[b], L = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1; for (let i = a + 1; i < b; i++) { const e = L < 1.5 ? Math.hypot(pts[i][0] - A[0], pts[i][1] - A[1]) : Math.abs((B[0] - A[0]) * (pts[i][1] - A[1]) - (B[1] - A[1]) * (pts[i][0] - A[0])) / L; if (e > m) { m = e; k = i; } } return m > tol ? [...dp(a, k, tol), ...dp(k, b, tol)] : [A]; };
  const mid = pts.length >> 1; return clean([...dp(0, mid, 1.6), ...dp(mid, pts.length - 1, 1.6)], 1.2);
}
