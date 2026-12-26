// Glazed fixed links between a terminal and its gate towers (Esenboğa type: two tubes, the lower one flat, the upper one
// sloping down to the tower). The plan comes from the closed-ish "jet bridge" ways of OpenStreetMap that start and end on
// the terminal wall. or from the bridge facades of the X-Plane gateway scenery (h 8 = lower, 12-13 = upper level).
// links(m, findLinks(...), o, hi); o = { lo: [y0, y1], up: [y0, y1] | null, h, tint, col }
import { M } from '../kit.mjs';
const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const pip = (R, [x, z]) => { let c = false; for (let i = 0, j = R.length - 1; i < R.length; j = i++) if ((R[i][1] > z) !== (R[j][1] > z) && x < (R[j][0] - R[i][0]) * (z - R[i][1]) / (R[j][1] - R[i][1]) + R[i][0]) c = !c; return c; };
// -> [{ a, e, w, lv: [has lower, has upper] }], a on the terminal side. ways = OSM lines, facs = [{ P: ring, h }] gateway bridge facades
export function findLinks(ways, facs, walls, dw, blocks = []) {
  const L = [], inside = (p) => walls.some((R) => pip(R, p));
  for (const P of ways) {
    if (P.length < 4 || dw(P[0]) > 4 || dw(P.at(-1)) > 4 || Math.max(...P.map(dw)) < 12) continue;
    const a = mid(P[0], P.at(-1)); let e = a, bd = 0;
    for (let i = 0; i + 1 < P.length; i++) { const c = mid(P[i], P[i + 1]), d = dist(a, c); if (d > bd) { bd = d; e = c; } }
    L.push({ a, e, w: dist(P[0], P.at(-1)), lv: [1, 0], osm: 1 });
  }
  for (const { P: P0, h } of facs) {
    const P = dist(P0[0], P0.at(-1)) < 0.3 ? P0.slice(0, -1) : P0; if (P.length !== 4) continue;
    const s = dist(P[0], P[1]) + dist(P[2], P[3]) < dist(P[1], P[2]) + dist(P[3], P[0]), [c, d, w] = s ? [mid(P[0], P[1]), mid(P[2], P[3]), dist(P[0], P[1])] : [mid(P[1], P[2]), mid(P[3], P[0]), dist(P[1], P[2])];
    if (dist(c, d) < 9 || w < 2.4 || w > 9 || inside(mid(c, d)) || Math.min(dw(c), dw(d)) > 7) continue;
    const near = inside(c) || (!inside(d) && dw(c) < dw(d)), q = { a: near ? c : d, e: near ? d : c, w, lv: h > 10 ? [0, 1] : [1, 0] };
    const o = L.find((l) => dist(l.e, q.e) < (l.osm ? 16 : 6) && dist(l.a, q.a) < 16); if (o) { o.lv[0] |= q.lv[0]; o.lv[1] |= q.lv[1]; } else L.push(q);
  }
  // the outer end runs into the gate tower standing there
  for (const l of L) { let b = null, bd = 14; for (const B of blocks) { const c = [0, 1].map((k) => B.reduce((q, p) => q + p[k], 0) / B.length), d = pip(B, l.e) ? 0 : dist(c, l.e); if (d < bd && dist(c, l.a) > 12) { bd = d; b = c; } } if (b) { l.e = b; l.snap = 1; } }
  return L;
}
export function links(m, list, o, hi) {
  const LO = o.lo || [4.5, 4.5], UP = o.up || [8.3, 8.3], H = o.h || 2.85, glass = o.tint ?? 0x586e77, white = o.col ?? 0xe9ebe9, in0 = o.in ?? 1.5, out = o.out ?? 2.5;
  for (const { a, e, w: W, lv, snap } of list) {
    if (o.both) lv[0] = lv[1] = 1;
    const lo = lv[0] ? LO : null, up = lv[1] && o.up !== null ? UP : null, base = lo || up; if (!base) continue;
    const len = dist(a, e), d = [(e[0] - a[0]) / len, (e[1] - a[1]) / len], n = [-d[1], d[0]], w = Math.min(2.6, Math.max(1.6, W / 2 - 0.2));
    const pt = (s, q, y) => [a[0] + d[0] * s + n[0] * q, y, a[1] + d[1] * s + n[1] * q];
    // slanted box between s0 and s1; y0 / y1 = functions of s; only the faces that can be seen
    const slab = (s0, s1, y0, y1, hw, f = 'ltb', uv = false) => {
      const A = (q, y) => pt(s0, q, y(s0)), B = (q, y) => pt(s1, q, y(s1)), U = uv ? [[s0, 0], [s1, 0], [s1, y1(s1) - y0(s1)], [s0, y1(s0) - y0(s0)]] : null, V = uv ? [U[1], U[0], U[3], U[2]] : null;
      if (f.includes('l')) { m.quad(A(hw, y0), B(hw, y0), B(hw, y1), A(hw, y1), U); m.quad(B(-hw, y0), A(-hw, y0), A(-hw, y1), B(-hw, y1), V); }
      if (f.includes('t')) m.quad(A(hw, y1), B(hw, y1), B(-hw, y1), A(-hw, y1));
      if (f.includes('b')) m.quad(A(-hw, y0), B(-hw, y0), B(hw, y0), A(hw, y0));
      if (f.includes('e')) { m.quad(B(hw, y0), B(-hw, y0), B(-hw, y1), B(hw, y1)); m.quad(A(-hw, y0), A(hw, y0), A(hw, y1), A(-hw, y1)); }
    };
    const s0 = -in0, s1 = len + (snap ? 0 : out);
    for (const T of [lo, up]) {
      if (!T) continue;
      const F = (dy) => (s) => T[0] + (T[1] - T[0]) * Math.min(1, Math.max(0, s / len)) + dy;
      for (const [q0, q1] of [[s0, 0], [0, len], [len, s1]]) {
        m.set(M.ACP, white, 0.45, 0.25); slab(q0, q1, F(-0.45), F(0.12), w + 0.1);
        slab(q0, q1, F(H - 0.32), F(H), w + 0.22);
        m.set(M.CURTAIN, glass, 0.65, 0.19); slab(q0, q1, F(0.12), F(H - 0.32), w, 'l', true);
      }
      if (hi) { m.set(M.METAL, white, 0.4); const k = Math.round(len / 3.1); for (let i = 0; i <= k; i++) { const s = i / k * len; for (const q of [-1, 1]) { const y0 = F(0.1)(s), y1 = F(H - 0.3)(s); m.beam(pt(s, q * (w + 0.03), y0), pt(s, q * (w + 0.03), y1), 0.07); } } }
    }
    m.set(M.CONC, 0xc9cbc8, 0.25);
    for (const f of o.cols || [0.34, 0.72]) for (const q of [-1, 1]) {
      const s = f * len, r = 0.28; m.beam(pt(s, q * (w - 0.5), -0.5), pt(s, q * (w - 0.5), base[0] + (base[1] - base[0]) * f - 0.4), r);
      if (up && lo) m.beam(pt(s, q * (w - 0.5), lo[0] + (lo[1] - lo[0]) * f + H - 0.05), pt(s, q * (w - 0.5), up[0] + (up[1] - up[0]) * f - 0.4), r * 0.7);
    }
  }
}
