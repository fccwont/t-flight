// Cirrus Vision SF50 (G2) outer shape. Station frame, metres: x right, Y up from the parked ground line, s aft from the nose tip.
// Points are [x, Y, s]. Profiles measured from side-view photographs (Wikimedia Commons N651AD, N955M, N776Y), scaled with
// the published length 9.42 m, span 11.79 m, height 3.32 m.
import { fair, V, clamp, smooth, mix, outline } from './geom.mjs';
export const LEN = 9.35;
const qmap = (s) => Math.acos(1 - 2 * clamp(s / LEN, 0, 1)) / Math.PI;
const F = (pts, sg = 0.011) => fair(pts, qmap, sg);
export const yTop = F([[0, 1.143], [0.03, 1.215], [0.146, 1.318], [0.486, 1.442], [0.915, 1.568], [1.32, 1.69], [1.48, 1.745], [1.684, 1.852], [1.93, 1.985], [2.17, 2.105], [2.41, 2.212], [2.7, 2.296], [2.98, 2.342], [3.47, 2.366], [3.95, 2.336], [4.44, 2.24], [4.92, 2.11], [5.41, 1.985], [6.22, 1.85], [7.21, 1.746], [7.84, 1.678], [8.32, 1.622], [8.81, 1.575], [9.1, 1.54], [9.28, 1.5], [LEN, 1.45]]);
export const yBot = F([[0, 1.143], [0.03, 1.065], [0.146, 0.962], [0.486, 0.838], [0.915, 0.77], [1.32, 0.712], [1.8, 0.665], [2.2, 0.635], [3.0, 0.602], [3.6, 0.587], [4.2, 0.587], [4.8, 0.608], [5.41, 0.667], [5.73, 0.714], [6.22, 0.803], [6.7, 0.905], [7.27, 1.02], [7.84, 1.127], [8.24, 1.19], [8.8, 1.262], [9.1, 1.315], [9.28, 1.37], [LEN, 1.45]]);
export const yMid = F([[0, 1.143], [0.5, 1.13], [0.9, 1.14], [1.5, 1.21], [2.3, 1.31], [3.5, 1.35], [5, 1.35], [6.5, 1.36], [8, 1.41], [LEN, 1.45]], 0.02);
export const wHalf = F([[0, 0], [0.03, 0.088], [0.146, 0.215], [0.486, 0.382], [0.915, 0.53], [1.32, 0.645], [1.8, 0.752], [2.3, 0.825], [3.0, 0.862], [3.6, 0.868], [4.2, 0.855], [4.8, 0.795], [5.41, 0.69], [6.22, 0.53], [6.7, 0.442], [7.27, 0.35], [7.84, 0.27], [8.3, 0.215], [8.8, 0.165], [9.1, 0.128], [9.28, 0.077], [LEN, 0]]);
export const nTop = F([[0, 2], [1, 2.05], [2, 2.12], [3.5, 2.12], [5, 2.05], [6, 2], [LEN, 2]], 0.02);
export const nBot = F([[0, 2], [1, 2.1], [2, 2.3], [3.5, 2.45], [5, 2.4], [6.5, 2.15], [8, 2], [LEN, 2]], 0.02);
export function fus(s, phi) {
  s = clamp(s, 1e-5, LEN - 1e-5);
  const ym = yMid(s), w = Math.max(1e-6, wHalf(s)), c = Math.cos(phi), n = Math.sin(phi), h = Math.max(1e-6, c > 0 ? yTop(s) - ym : ym - yBot(s)), e = c > 0 ? nTop(s) : nBot(s);
  const r = Math.pow(Math.pow(Math.abs(n) / w, e) + Math.pow(Math.abs(c) / h, e), -1 / e);
  return [r * n, ym + r * c, s];
}
// |x| of the fuselage skin at (s, Y)
export function fusX(s, Y) { const ym = yMid(s), h = Y > ym ? yTop(s) - ym : ym - yBot(s), e = Y > ym ? nTop(s) : nBot(s), k = Math.abs(Y - ym) / h; return k >= 1 ? 0 : wHalf(s) * Math.pow(1 - Math.pow(k, e), 1 / e); }

// ---------- windows: outlines in the side projection (s, Y), both sides alike ----------
export const WIN = {
  shield: outline([[1.3, 1.86], [1.31, 1.75], [1.44, 1.722], [1.7, 1.642], [1.99, 1.596], [2.27, 1.63], [2.47, 1.735], [2.555, 1.885], [2.53, 2.02], [2.43, 2.105], [2.3, 2.15], [2.16, 2.2], [1.9, 2.3], [1.5, 2.2]]),
  door: outline([[2.752, 1.82], [2.81, 1.68], [2.95, 1.637], [3.13, 1.668], [3.245, 1.79], [3.275, 1.93], [3.2, 2.045], [3.04, 2.088], [2.86, 2.045], [2.77, 1.95]]),
  mid: outline([[3.49, 1.81], [3.54, 1.68], [3.67, 1.638], [3.83, 1.672], [3.925, 1.79], [3.935, 1.92], [3.86, 2.02], [3.72, 2.052], [3.58, 2.01], [3.505, 1.92]]),
  aft: outline([[4.155, 1.8], [4.195, 1.685], [4.31, 1.642], [4.435, 1.672], [4.505, 1.77], [4.505, 1.87], [4.43, 1.952], [4.32, 1.97], [4.21, 1.935], [4.16, 1.875]]),
};
export const POST = 0.034; // half width of the windshield centre post
// signed distance to the nearest glass edge at a fuselage skin point (negative = glass)
export function winF(p) {
  const [x, Y, s] = p;
  if (s < 1.15 || s > 4.7 || Y < 1.45) return 1;
  return Math.min(s < 2.8 ? Math.max(WIN.shield(s, Y), POST + 0.012 * smooth(1.9, 2.25, s) - Math.abs(x)) : 1, s > 2.6 && s < 3.45 ? WIN.door(s, Y) : 1, s > 3.3 && s < 4.1 ? WIN.mid(s, Y) : 1, s > 4 ? WIN.aft(s, Y) : 1);
}

// ---------- lifting surfaces: frame(y) -> { o: leading edge point, n: thickness direction, c: chord, t, m, p } ----------
export const SPAN = 5.895;
const D2R = Math.PI / 180;
export function wing(y) {
  const G = 4 * D2R, yy = Math.max(0, y), t = clamp((yy - 5.5) / (SPAN - 5.5), 0, 1), fl = clamp((1.5 - yy) / 0.8, 0, 1), k = fl * fl, ka = clamp((0.98 - yy) / 0.3, 0, 1) ** 2;
  let le = 3.45 + 0.034 * yy - 0.4 * k, c = 1.95 - 0.139 * yy, Y = 0.765 + Math.tan(G) * yy;
  let te = le + 0.4 * k + c + 0.1 * ka;
  le += 0.5 * Math.pow(t, 2.6); te += 0.1 * t * t; Y += 0.1 * t * t; // raked, slightly upturned tip
  c = te - le;
  const g = G + 0.45 * t * t;
  const th = (mix(0.155, 0.125, yy / 5.5) * (1.95 - 0.139 * yy)) * (1 + 0.4 * k) * mix(0.45, 1, smooth(0.25, 0.72, yy)) * (1 - 0.35 * t) * Math.sqrt(Math.max(1e-4, 1 - clamp((yy - 5.86) / (SPAN - 5.86), 0, 1) ** 2));
  return { o: [y, Y - 0.02 * k, le], n: [-Math.sin(g), Math.cos(g), 0], c, t: th / c, m: 0.02 * (1 - ka * 0.7) * (1 - t), tw: (2 - 3 * yy / 5.9) * D2R * (1 - t * 0.5) };
}
export const TAIL_G = 42.5 * D2R, TAIL_L = 2.67, TAIL_B = [0, 1.49];
export function tail(y) {
  const t = clamp((y - 2.42) / (TAIL_L - 2.42), 0, 1), f = clamp((0.5 - y) / 0.4, 0, 1);
  const le = 7.74 + 0.38 * y - 0.32 * f * f + 0.13 * Math.pow(t, 3), te = 9.03 + 0.147 * y;
  const c = te - le, th = 0.095 * (1.24 - 0.215 * y) * (1 + 0.7 * f * f) * Math.sqrt(Math.max(1e-4, 1 - clamp((y - (TAIL_L - 0.03)) / 0.03, 0, 1) ** 2));
  return { o: [Math.cos(TAIL_G) * y, TAIL_B[1] + Math.sin(TAIL_G) * y, le], n: [-Math.sin(TAIL_G), Math.cos(TAIL_G), 0], c, t: th / c, m: 0, tw: 0 };
}
const VG = -30 * D2R; export const VEN_L = 0.68;
export function ventral(y) {
  const t = clamp((y - 0.56) / (VEN_L - 0.56), 0, 1), le = 6.95 + 2.45 * y + 0.12 * t * t, te = 9.1 + 0.1 * y, c = te - le;
  return { o: [0.03 + Math.cos(VG) * y, 1.36 + Math.sin(VG) * y, le], n: [-Math.sin(VG), Math.cos(VG), 0], c, t: (0.05 * Math.sqrt(Math.max(1e-4, 1 - clamp((y - (VEN_L - 0.02)) / 0.02, 0, 1) ** 2))) / c, m: 0, tw: 0 };
}
export const thickN = (x) => 5 * (0.2969 * Math.sqrt(Math.max(0, x)) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
export const camb = (x, m, p = 0.4) => (x < p ? (m / (p * p)) * (2 * p * x - x * x) : (m / ((1 - p) ** 2)) * (1 - 2 * p + 2 * p * x - x * x));
export const hU = (f, x) => camb(x, f.m) + f.t * thickN(x) + 0.0009, hL = (f, x) => camb(x, f.m) - f.t * thickN(x) - 0.0009;
// point at chord fraction x, height h (chords) of a frame
export function secPt(f, x, h) { const c = Math.cos(f.tw), s = Math.sin(f.tw), a = (x - 0.25) * c + h * s + 0.25, b = h * c - (x - 0.25) * s; return [f.o[0] + f.n[0] * b * f.c, f.o[1] + f.n[1] * b * f.c, f.o[2] + a * f.c]; }

// ---------- dorsal nacelle ----------
export const NAC = { s0: 4.93, s1: 7.215, fan: 5.5 };
const nT = fair([[4.93, 2.55], [5.1, 2.582], [5.25, 2.583], [5.73, 2.51], [6.46, 2.34], [7.03, 2.15], [7.215, 2.085]], (x) => x, 0.07), nB = fair([[4.93, 2.165], [5.1, 2.11], [5.41, 2.03], [5.73, 1.975], [6.46, 1.88], [7.03, 1.805], [7.215, 1.79]], (x) => x, 0.07), nW = fair([[4.93, 0.205], [5.1, 0.245], [5.41, 0.285], [5.9, 0.298], [6.46, 0.268], [7.03, 0.19], [7.215, 0.158]], (x) => x, 0.07);
export function nac(s, phi, k = 1, d = 0) { const a = nT(s), b = nB(s), r = ((a - b) / 2) * k - d; return [(nW(s) * k - d) * Math.sin(phi), (a + b) / 2 + r * Math.cos(phi), s]; }
export const nacC = (s) => (nT(s) + nB(s)) / 2;
export const lipK = (s) => { const d = clamp((s - NAC.s0) / 0.13, 0, 1); return 0.875 + 0.125 * Math.sqrt(1 - (1 - d) ** 2); };
export { V };
