// Grob G 120TP-A outer shape. Station frame, metres: x right, Y up from the parked ground line, s aft from the spinner tip.
// Points are [x, Y, s]. Measured from eight Wikimedia Commons photographs (side, underside, three-quarter) whose cameras were
// solved together with 14 shared landmarks, scaled with the type-certificate dimensions: span 10.31, length 8.42, height 2.64 m.
import { fair, pchip, clamp, smooth, mix, outline } from './geom.mjs';
export const S0 = 0.455, LEN = 8.03;
const F = (pts, sg = 0.045) => fair(pts, (x) => x, sg);
export const yTop = F([[S0, 1.472], [0.52, 1.492], [0.6, 1.51], [0.72, 1.528], [0.96, 1.552], [1.49, 1.578], [1.80, 1.602], [1.98, 1.662], [2.16, 1.748], [2.29, 1.812], [2.45, 1.88], [2.62, 1.943], [2.85, 1.998], [3.14, 2.028], [3.38, 2.035], [3.65, 2.022], [3.93, 1.98], [4.31, 1.868], [4.54, 1.782], [4.75, 1.712], [5.1, 1.655], [5.4, 1.63], [5.94, 1.592], [6.4, 1.562], [7, 1.53], [7.6, 1.5], [LEN, 1.47]]);
export const yBot = F([[S0, 1.0], [0.55, 0.972], [0.66, 0.952], [0.75, 0.94], [0.95, 0.892], [1.12, 0.852], [1.5, 0.79], [1.9, 0.755], [2.3, 0.72], [2.84, 0.68], [3.3, 0.662], [3.8, 0.668], [4.3, 0.7], [4.76, 0.768], [5.4, 0.845], [6.2, 0.905], [7, 0.96], [7.6, 1.0], [LEN, 1.03]]);
export const yMid = F([[S0, 1.27], [1, 1.23], [1.9, 1.2], [3, 1.15], [4, 1.15], [5, 1.2], [6.3, 1.26], [LEN, 1.22]], 0.12);
export const wHalf = F([[S0, 0.19], [0.52, 0.232], [0.6, 0.282], [0.72, 0.34], [1.0, 0.44], [1.35, 0.52], [1.9, 0.585], [2.4, 0.615], [3.0, 0.626], [3.6, 0.612], [4.0, 0.572], [4.4, 0.502], [4.8, 0.42], [5.35, 0.322], [5.75, 0.255], [6.3, 0.182], [7.0, 0.115], [7.6, 0.075], [LEN, 0.05]]);
export const nTop = F([[S0, 2], [1, 2.15], [1.8, 2.3], [2.6, 2.2], [3.4, 2.12], [4.4, 2.05], [LEN, 2]], 0.15);
export const nBot = F([[S0, 2], [0.8, 2.2], [1.4, 2.7], [2.4, 3.0], [3.6, 2.9], [4.6, 2.5], [6, 2.1], [LEN, 2]], 0.15);
export function fus(s, phi) {
  s = clamp(s, S0, LEN);
  const ym = yMid(s), w = Math.max(1e-6, wHalf(s)), c = Math.cos(phi), n = Math.sin(phi), h = Math.max(1e-6, c > 0 ? yTop(s) - ym : ym - yBot(s)), e = c > 0 ? nTop(s) : nBot(s);
  const r = Math.pow(Math.pow(Math.abs(n) / w, e) + Math.pow(Math.abs(c) / h, e), -1 / e);
  return [r * n, ym + r * c, s];
}
export function fusX(s, Y) { const ym = yMid(s), h = Y > ym ? yTop(s) - ym : ym - yBot(s), e = Y > ym ? nTop(s) : nBot(s), k = Math.abs(Y - ym) / h; return k >= 1 ? 0 : wHalf(s) * Math.pow(1 - Math.pow(k, e), 1 / e); }
export const fusBelow = (s, x) => { x = Math.abs(x); const w = wHalf(s), e = nBot(s); return x >= w ? 9 : yMid(s) - (yMid(s) - yBot(s)) * Math.pow(1 - Math.pow(x / w, e), 1 / e); };

// ---------- glazing: outlines in the side projection (s, Y), both sides alike ----------
export const WIN = {
  shield: outline([[1.84, 1.66], [1.93, 1.605], [2.08, 1.535], [2.22, 1.455], [2.35, 1.4], [2.46, 1.378], [2.6, 1.378], [2.655, 1.43], [2.668, 1.6], [2.672, 1.8], [2.655, 1.95], [2.63, 2.05], [2.5, 2.25], [2.1, 2.2], [1.85, 1.85]]),
  rear: outline([[2.862, 1.45], [2.90, 1.378], [3.1, 1.362], [3.4, 1.358], [3.65, 1.368], [3.85, 1.42], [4.0, 1.52], [4.075, 1.65], [4.065, 1.775], [3.96, 1.878], [3.78, 1.95], [3.55, 1.995], [3.35, 2.04], [3.05, 2.08], [2.94, 2.03], [2.895, 1.88], [2.868, 1.65]]),
};
export const SPINE = (s) => 0.085 + 0.05 * smooth(3.0, 3.9, s); // half width of the painted canopy spine
export function winF(p) { // signed distance to the nearest glass edge at a skin point (negative = glass)
  const [x, Y, s] = p; if (s < 1.7 || s > 4.3 || Y < 1.2) return 1;
  return Math.min(s < 2.8 ? WIN.shield(s, Y) : 1, s > 2.7 ? Math.max(WIN.rear(s, Y), SPINE(s) - Math.abs(x)) : 1);
}
// sliding canopy (negative = canopy)
export const CAN = { s0: 2.77, y0: 1.252 };
const aft = pchip([[1.2, 3.9], [1.252, 4.02], [1.3, 4.13], [1.42, 4.28], [1.57, 4.41], [1.72, 4.485], [1.9, 4.52], [2.2, 4.53]]);
export const canF = (p) => Math.max(CAN.s0 - p[2], CAN.y0 - p[1], (p[2] - aft(p[1])) * 0.8);

// ---------- lifting surfaces: frame(u) -> { o: leading-edge point, n: thickness direction, c, t, m, tw } ----------
// wing: u = arc length along the span line; blended winglet from U0 to the tip (x 5.155, Y 1.32)
const D2R = Math.PI / 180, G = 2.75 * D2R; export const U0 = 4.66, YR = 0.752;
const X0 = U0 * Math.cos(G), Y0 = YR + U0 * Math.sin(G), TX = 5.15 - X0, TY = 1.32 - Y0;
const th = (t, e) => G + (e - G) * Math.pow(smooth(-0.12, 0.92, t), 1.25);
const integ = (e, t1 = 1, N = 200) => { let x = 0, y = 0; for (let i = 0; i < N; i++) { const a = th(((i + 0.5) / N) * t1, e); x += Math.cos(a) * t1 / N; y += Math.sin(a) * t1 / N; } return [x, y]; };
let lo = 0.3, hi = 1.55; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2, [x, y] = integ(m); if (y / x < TY / TX) lo = m; else hi = m; }
export const TIPA = (lo + hi) / 2; const LW = TX / integ(TIPA)[0]; export const SPAN = U0 + LW;
const TAB = Array.from({ length: 101 }, (_, i) => integ(TIPA, i / 100, 60).map((v) => v * LW));
export const wLE = (u) => { const k = Math.max(0, 1.1 - u); return 2.5 + 0.028 * (u - 1.1) - 0.40 * (Math.sqrt(k * k + 0.0009) - 0.03) * (u < 1.1 ? 1 : 0); };
export const wTE = (u) => 4.25 - 0.173 * u;
export function wing(u) {
  const y = Math.max(0, u), t = clamp((y - U0) / LW, 0, 1);
  let x = u * Math.cos(G), Y = YR + y * Math.sin(G), g = G;
  if (t > 0) { const q = t * 100, i = Math.min(99, Math.floor(q)), f = q - i; x = X0 + mix(TAB[i][0], TAB[i + 1][0], f); Y = Y0 + mix(TAB[i][1], TAB[i + 1][1], f); g = th(t, TIPA); }
  let le = wLE(y), te = wTE(y);
  if (t > 0) { const e0 = wLE(U0), t0 = wTE(U0); le = e0 + 0.55 * Math.pow(t, 1.35) + 0.012 * t; te = t0 - 0.06 * t - 0.05 * Math.sin(Math.PI * t) ; }
  const c = te - le, tk = mix(0.158, 0.13, clamp(y / 4.6, 0, 1)), end = Math.sqrt(Math.max(4e-4, 1 - clamp((y - (SPAN - 0.02)) / 0.02, 0, 1) ** 2));
  const cr = wTE(y) - (2.5 + 0.028 * (y - 1.1)); // reference chord without the glove: keeps the root thickness sane
  const T = tk * (t > 0 ? c : cr) * (1 - 0.3 * t) * end;
  return { o: [x, Y, le], n: [-Math.sin(g), Math.cos(g), 0], c, t: T / c, m: 0.018 * (1 - t), tw: (1.6 - 2.2 * clamp(y / 4.6, 0, 1)) * D2R * (1 - t) };
}
export const TAIL = { L: 1.815, Y: 1.352 };
export function tail(y) { // horizontal tail
  const t = clamp((y - 1.70) / (TAIL.L - 1.70), 0, 1), le = 6.47 + 0.205 * y + 0.07 * t ** 3, te = 7.545 - 0.09 * y, c = te - le;
  const T = 0.095 * c * Math.sqrt(Math.max(4e-4, 1 - clamp((y - (TAIL.L - 0.03)) / 0.03, 0, 1) ** 2));
  return { o: [y, TAIL.Y, le], n: [0, 1, 0], c, t: T / c, m: 0, tw: 0 };
}
export const FIN = { Y0: 1.0, Y1: 2.622, horn: 2.43 };
export const fLE = (Y) => { const a = 6.97 + 0.942 * (Y - 1.834), b = 5.97 + (Y - 1.6) * 4.3, d = b - a, k = 0.05; return 0.5 * (a + b - Math.sqrt(d * d + k * k)); }; // steep edge + dorsal fillet
export const fTE = (Y) => 8.03 + 0.2407 * (Y - 1.0), fHI = (Y) => 7.65 + 0.252 * (Y - 1.32);
export function fin(Y) {
  const t = clamp((Y - 2.56) / (FIN.Y1 - 2.56), 0, 1), le = Math.max(5.9, fLE(Y)) + 0.05 * t ** 3, te = fTE(Y), c = te - le, base = te - (6.97 + 0.942 * (Math.max(Y, 1.45) - 1.834));
  const T = 0.092 * base * Math.sqrt(Math.max(4e-4, 1 - clamp((Y - (FIN.Y1 - 0.022)) / 0.022, 0, 1) ** 2));
  return { o: [0, Y, le], n: [-1, 0, 0], c, t: T / c, m: 0, tw: 0 };
}
export const thickN = (x) => 5 * (0.2969 * Math.sqrt(Math.max(0, x)) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
export const camb = (x, m, p = 0.4) => (x < p ? (m / (p * p)) * (2 * p * x - x * x) : (m / ((1 - p) ** 2)) * (1 - 2 * p + 2 * p * x - x * x));
export const hU = (f, x) => camb(x, f.m) + f.t * thickN(x) + 0.0012, hL = (f, x) => camb(x, f.m) - f.t * thickN(x) - 0.0012;
export function secPt(f, x, h) { const c = Math.cos(f.tw), s = Math.sin(f.tw), a = (x - 0.25) * c + h * s + 0.25, b = h * c - (x - 0.25) * s; return [f.o[0] + f.n[0] * b * f.c, f.o[1] + f.n[1] * b * f.c, f.o[2] + a * f.c]; }
