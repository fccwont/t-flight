// Cirrus Vision SF50 cabin -> assets/models/sf50_pit.glb.
// Own model: cabin lining (offset of the fuselage loft in sf50/shape.mjs, same window outlines), dash, displays, touch
// controllers, pedestal, levers, pedals, side consoles, CAPS handle.  From FlightGear's Cirrus SR22 (E. Baranger, GPL-2.0,
// _dbg/fgga/Cirrus-SR22): the seats (seat.ac), the side yokes (yoke.ac) and the GMC autopilot controller (gmc305.ac).
// Usage (repo root): node tools/gltf/make_sf50pit.mjs      Frame: station frame of make_sf50.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld } from '@gltf-transform/functions';
import { parseAC } from './fgac.mjs';
import { V, clamp, smooth, mix, mesh, vert, surface, append, join, xform, flip, mirrorX, split, rim, inset, lathe, rod, tube, rbox, boundary, outline } from './sf50/geom.mjs';
import * as S from './sf50/shape.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), SR = path.join(ROOT, '_dbg/fgga/Cirrus-SR22/Models/Interior'), OUT = path.join(ROOT, 'assets/models/sf50_pit.glb');
const range = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n), TAU = Math.PI * 2;
const stat = [], nodes = [];
const add = (mat, ...ms) => stat.push(...ms.map((m) => [mat, m]));
const node = (name, pivot, prims, o = {}) => { nodes.push({ name, pivot, prims: prims.map(([k, m]) => [k, xform(m, (p) => V.sub(p, pivot))]), ...o }); };
const pick = (m, f) => { const [a, b] = split(m, f); return { inn: a, out: b }; };
const both = (f) => { f(1, (m) => m); f(-1, mirrorX); };

// ===== lining: the fuselage loft moved inwards =====
const D = 0.042, FL = 0.93, S0 = 1.3, S1 = 4.96;
const g0 = surface([...range(S0, S1, 128)], range(0, TAU, 176), (s, p) => S.fus(s, p), { uv: (s, p) => [s, p] });
const shell0 = pick(g0, S.winF).out;
{
  const lining = (m) => flip(inset(m, D)), atGlass = (p) => S.winF(p) < 0.004;
  const rev = rim(shell0, D, atGlass); add('trim', rev, flip(rev)); // window reveals
  const lip = mesh(); for (const [a, b] of boundary(shell0)) { if (!atGlass(shell0.P[a]) || !atGlass(shell0.P[b])) continue; const A = V.sub(shell0.P[a], V.mul(shell0.N[a], D)), B = V.sub(shell0.P[b], V.mul(shell0.N[b], D)), e = V.mul(V.norm(V.sub(B, A)), 0.0025); append(lip, tube([V.sub(A, e), V.add(B, e)], 0.007, 6, 1, { caps: false, up: [0.3, 1, 0.2] })); } add('gasket', lip);
  const up = pick(shell0, (p) => 1.5 - p[1]), strip = pick(up.out, (p) => 1.462 - p[1]);
  const seam = (m, mat) => add(mat, lining(m));
  { // cabin door seam: a thin dark line on the lining
    let q = [[2.70, 2.17], [2.80, 2.215], [3.08, 2.215], [3.28, 2.14], [3.36, 1.98], [3.35, 1.80], [3.25, 1.42], [3.17, 0.97], [2.41, 0.97], [2.49, 1.42], [2.62, 1.98]];
    for (let k = 0; k < 3; k++) q = q.flatMap((a, n) => { const b = q[(n + 1) % q.length]; return [[a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]]; });
    const L = q.concat([q[0]]).map(([s, Y]) => { const k = (S.fusX(s, Y + 0.01) - S.fusX(s, Y - 0.01)) / 0.02; return [-(S.fusX(s, Y) - (D + 0.001) * Math.sqrt(1 + k * k)), Y, s]; });
    for (let k = 0; k < L.length - 1; k++) add('gasket', rod(L[k], L[k + 1], 0.0022, 0.0022, 5));
  }
  seam(up.inn, 'headliner'); seam(strip.inn, 'gloss'); seam(pick(strip.out, (p) => FL - 0.02 - p[1]).inn, 'sidewall');
}
const inX = (s, Y) => Math.max(0, S.fusX(s, Y) - D * 1.05);
add('carpet', surface(range(1.42, S1, 60), range(-1, 1, 12), (s, t) => [t * inX(s, FL), FL, s], { flip: false, normal: () => [0, 1, 0], uv: (s, t) => [s, t] }));
{ const wall = (s0, k, y1, n) => { const m = surface(range(FL, y1, 20), range(-1, 1, 14), (Y, t) => [t * inX(s0, Y), Y, s0 + (Y - FL) * k], { normal: () => n, uv: (s, t) => [s, t] }); return join(m, flip(m)).P.length ? join(m, flip(xform(m, (p) => p, (q) => V.mul(q, -1)))) : m; }; add('carpetD', wall(1.44, 0.02, 1.62, [0, 0, 1])); add('headliner', wall(S1 - 0.005, 0, S.yTop(S1) - D, [0, 0, -1])); }
{ // overhead spine with reading lights
  const roof = (x, s) => S.yMid(s) + (S.yTop(s) - S.yMid(s)) * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(x) / S.wHalf(s), S.nTop(s))), 1 / S.nTop(s)) - D;
  const m = surface(range(2.72, 4.85, 50), range(0.02, Math.PI - 0.02, 12), (s, a) => { const h = 0.02 * smooth(2.72, 2.85, s) * smooth(4.85, 4.7, s), x = 0.085 * Math.cos(a); return [x, roof(x, s) - h * Math.sqrt(Math.max(0, Math.sin(a))) + 0.001, s]; }, {}); add('headliner', m.N[300][1] > 0 ? flip(m) : m);
  for (const s of [2.95, 3.45, 3.95, 4.4]) both((sg, M) => { const c = [0.045, roof(0.045, s) - 0.012, s]; add('metalK', M(lathe([[0, 0.016], [0.012, 0.018], [0.018, 0.016], [0.018, 0.013]], c, [0, -1, 0], 20))); add('lamp', M(lathe([[0.012, 0.013], [0.014, 0]], c, [0, -1, 0], 16))); });
}

// ===== dash: profile sections in (s, Y), blended across x =====
function fillet(pts, seg = 5) { // [[s, Y, r]] -> rounded polyline, same vertex count for every profile
  const o = [];
  pts.forEach((p, i) => {
    if (!i || i === pts.length - 1) { o.push([p[0], p[1]]); return; }
    const a = pts[i - 1], b = pts[i + 1], u = [a[0] - p[0], a[1] - p[1]], v = [b[0] - p[0], b[1] - p[1]], lu = Math.hypot(...u), lv = Math.hypot(...v), t = Math.min(p[2] || 0.004, lu * 0.48, lv * 0.48);
    const A = [p[0] + (u[0] / lu) * t, p[1] + (u[1] / lu) * t], B = [p[0] + (v[0] / lv) * t, p[1] + (v[1] / lv) * t];
    for (let k = 0; k <= seg; k++) { const q = k / seg; o.push([0, 1].map((j) => (1 - q) ** 2 * A[j] + 2 * q * (1 - q) * p[j] + q * q * B[j])); }
  });
  return o;
}
const TILT = 0.17, FACE = { s: 1.855, y0: 1.405 }; // displays lean back
const faceS = (Y) => FACE.s - (Y - FACE.y0) * Math.tan(TILT);
const PRO = { // display cluster (hood, face, ledge, touch-controller slope, lower roll) / the low padded wings of the dash
  c: fillet([[1.36, 1.66], [1.5, 1.7, 0.05], [1.7, 1.742, 0.12], [1.862, 1.726, 0.02], [1.857, 1.703, 0.006], [faceS(1.682), 1.682, 0.012], [faceS(1.41), 1.41, 0.008], [1.875, 1.402, 0.012], [1.99, 1.292, 0.014], [2.0, 1.252, 0.03], [1.9, 1.215, 0.05], [1.62, 1.16, 0.05], [1.5, 1.1]]),
  w: fillet([[1.36, 1.63], [1.5, 1.65, 0.05], [1.62, 1.652, 0.05], [1.74, 1.625, 0.05], [1.8, 1.585, 0.04], [1.835, 1.54, 0.04], [1.85, 1.48, 0.03], [1.85, 1.44, 0.02], [1.835, 1.39, 0.03], [1.8, 1.345, 0.03], [1.74, 1.31, 0.04], [1.6, 1.26, 0.05], [1.5, 1.2]]),
};
const XL = -0.655, XR = 0.355, NPR = PRO.c.length - 1;
{
  const at = (P, t) => { const u = clamp(t, 0, 1) * NPR, i = Math.min(NPR - 1, Math.floor(u)), f = u - i; return [mix(P[i][0], P[i + 1][0], f), mix(P[i][1], P[i + 1][1], f)]; };
  const dashP = (x, t, free) => { const k = Math.max(smooth(XR - 0.005, XR + 0.10, x), smooth(XL + 0.005, XL - 0.10, x)), a = at(PRO.c, t), b = at(PRO.w, t), s = mix(a[0], b[0], k), Y = mix(a[1], b[1], k), lim = inX(clamp(s, S0, S1), Y) + 0.03; return [free ? x : clamp(x, -lim, lim), Y, s]; };
  const xs = [...range(-0.80, XL - 0.11, 4), ...range(XL - 0.10, XL + 0.01, 12), ...range(XL + 0.05, XR - 0.05, 24), ...range(XR - 0.01, XR + 0.11, 14), ...range(XR + 0.14, 0.80, 8)];
  let m = surface(xs, range(0, 1, NPR), dashP, { uv: (x, t) => [x, t * 1.4], normal: (x, t) => { const e = 0.35 / NPR, xx = x, a = V.sub(dashP(xx + 4e-3, t, 1), dashP(xx - 4e-3, t, 1)), b = V.sub(dashP(xx, t + e, 1), dashP(xx, t - e, 1)); const n = V.norm(V.cross(a, b)); return n; } });
{ let d = 0; for (let i = 0; i < m.P.length; i++) d += V.dot(m.N[i], [0, m.P[i][1] - 1.45, m.P[i][2] - 1.65]); if (d < 0) m = flip(m); }
  const top = pick(m, (p) => (p[2] > faceS(p[1]) - 0.004 && p[1] < 1.698 && p[0] > XL - 0.02 && p[0] < XR + 0.02 ? 1 : 1.60 - p[1]));
  add('dashTop', top.inn); add('dash', top.out);
}
// display bezels, screens
const nF = [0, Math.sin(TILT), Math.cos(TILT)], uF = [0, Math.cos(TILT), -Math.sin(TILT)];
const plate = (c, w, h, r, d, n, u, mat) => { const x = V.norm(V.cross(u, n)), m = rbox([w, h, d], [0, 0, 0], r, 3), R = (q) => V.add(V.add(V.mul(x, q[0]), V.mul(u, q[1])), V.mul(n, q[2])); return [mat, xform(m, (p) => V.add(c, R(p)), R)]; };
const quad = (c, w, h, n, u) => { const x = V.norm(V.cross(u, n)), m = mesh(); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) vert(m, V.add(c, V.add(V.mul(x, (a * w) / 2), V.mul(u, (b * h) / 2))), n, [(a + 1) / 2, (1 - b) / 2]); m.I.push(0, 1, 2, 0, 2, 3); return m; };
const screen = (name, c, w, h, n, u, bez, keys) => {
  const x0 = V.norm(V.cross(u, n)), at = (x, y, z) => V.add(c, V.add(V.add(V.mul(x0, x), V.mul(u, y)), V.mul(n, z)));
  stat.push(plate(at(0, 0, -0.002), w + bez * 2, h + bez * 2, 0.007, 0.016, n, u, 'bezel'));
  node(name, at(0, 0, 0.0068), [['screen', quad(at(0, 0, 0.0068), w, h, n, u)]]);
  for (let i = 0; i < keys; i++) stat.push(plate(at(-w / 2 + (w * (i + 0.5)) / keys, -h / 2 - bez * 0.52, 0.007), (w / keys) * 0.62, 0.006, 0.0015, 0.004, n, u, 'key'));
};
const yc = 1.541, cF = (x, Y) => [x, Y, faceS(Y) + 0.004];
screen('scrPFD', cF(-0.415, yc), 0.312, 0.196, nF, uF, 0.016, 12);
screen('scrMFD', cF(-0.045, yc), 0.312, 0.196, nF, uF, 0.016, 12);
stat.push(plate(V.add(cF(-0.230, yc), V.mul(nF, -0.002)), 0.024, 0.205, 0.004, 0.008, nF, uF, 'bezel'));
for (let i = 0; i < 7; i++) stat.push(plate(V.add(cF(-0.230, yc + 0.078 - i * 0.026), V.mul(nF, 0.002)), 0.013, 0.016, 0.002, 0.008, nF, uF, 'key'));
screen('scrSTBY', cF(0.227, 1.598), 0.072, 0.072, nF, uF, 0.007, 0);
const vent = (c, n, r = 0.036) => { // louvred air outlet
  const x = V.norm(V.cross([0, 1, 0], n)), u = V.cross(n, x);
  add('metalK', lathe([[-0.004, r + 0.006], [0.004, r + 0.007], [0.007, r + 0.002], [0.003, r - 0.004], [-0.004, r - 0.006]], c, n, 36)); add('black', lathe([[0.0025, 0], [0.0025, r]], c, n, 24));
  for (let i = -3; i <= 3; i++) { const h = i * r * 0.27, w = Math.sqrt(Math.max(0, r * r * 0.8 - h * h)), q = V.add(c, V.add(V.mul(u, h), V.mul(n, 0.004))); add('gasket', rod(V.add(q, V.mul(x, -w)), V.add(q, V.mul(x, w)), 0.0028, 0.0028, 8)); }
};
vent(V.add(cF(0.195, 1.47), V.mul(nF, 0.002)), nF, 0.026); vent(V.add(cF(0.265, 1.47), V.mul(nF, 0.002)), nF, 0.026);
vent([0.60, 1.52, 1.848], V.norm([-0.1, 0.35, 1]), 0.032);
// three touch controllers on the slope
const sl0 = [1.875, 1.402], sl1 = [1.99, 1.292], sd = V.norm([0, sl0[1] - sl1[1], sl0[0] - sl1[0]]), nS = V.norm([0, sl1[0] - sl0[0], sl0[1] - sl1[1]]), mid = (x, d = 0.004) => V.add([x, (sl0[1] + sl1[1]) / 2, (sl0[0] + sl1[0]) / 2], V.mul(nS, d));
[-0.475, -0.215, 0.045].forEach((x, i) => {
  screen(`scrGTC${i + 1}`, mid(x), 0.176, 0.106, nS, sd, 0.009, 0);
  const k = V.add(mid(x + 0.115, 0), V.mul(sd, 0.03)); node(`gtcKnob${i + 1}`, k, [['knob', lathe([[0, 0.0135], [0.012, 0.0135], [0.015, 0.0125], [0.015, 0.0085], [0.026, 0.0083], [0.028, 0.0065], [0.028, 0]], k, nS, 24)]], { axis: nS });
  for (let j = 0; j < 3; j++) stat.push(plate(V.add(mid(x + 0.115, 0.002), V.mul(sd, -0.004 - j * 0.019)), 0.02, 0.012, 0.002, 0.006, nS, sd, 'key'));
});
// push-button switches in the hood face; legends are drawn at run time
for (let i = 0; i < 18; i++) { const x = -0.57 + i * 0.0425 + (i > 3 ? 0.012 : 0) + (i > 8 ? 0.012 : 0); const p = V.add(cF(x, 1.6605), V.mul(nF, 0.003)); node(`sw${i}`, p, [plate(p, 0.036, 0.0135, 0.0018, 0.009, nF, uF, 'key'), ['legend', quad(V.add(p, V.mul(nF, 0.0048)), 0.0331, 0.0116, nF, uF)]]); }
{ // landing gear handle (wheel knob) in its slot + three greens
  const c = mid(0.262, 0), pv = V.add(c, V.mul(nS, -0.028)), e = V.add(c, V.add(V.mul(nS, 0.046), V.mul(sd, -0.02)));
  stat.push(plate(V.add(c, V.mul(nS, -0.001)), 0.062, 0.128, 0.006, 0.008, nS, sd, 'bezel'), plate(V.add(c, V.mul(nS, 0.0035)), 0.014, 0.088, 0.003, 0.003, nS, sd, 'black'));
  node('gearLever', pv, [['metalK', rod(pv, e, 0.0045, 0.004, 12)], ['white', lathe([[-0.009, 0.006], [-0.009, 0.013], [-0.006, 0.0165], [0.006, 0.0165], [0.009, 0.013], [0.009, 0.006]], e, [1, 0, 0], 28)], ['gasket', lathe([[-0.0095, 0], [-0.0095, 0.0065], [0.0095, 0.0065], [0.0095, 0]], e, [1, 0, 0], 20)]], { axis: [1, 0, 0] });
  for (let i = 0; i < 3; i++) { const p = V.add(c, V.add(V.add(V.mul(sd, i ? 0.04 : 0.053), [i ? (i === 1 ? -0.02 : 0.02) : 0, 0, 0]), V.mul(nS, 0.003))); node(`gearLt${i}`, p, [['ledG', lathe([[0, 0.0042], [0.003, 0.0038], [0.0042, 0]], p, nS, 14)]]); }
}

// ===== pedestal: a swept column out of the dash, tray with the levers, padded armrest =====
const superE = (a, n) => { const c = Math.cos(a), s = Math.sin(a); return [Math.sign(c) * Math.pow(Math.abs(c), 2 / n), Math.sign(s) * Math.pow(Math.abs(s), 2 / n)]; };
const topY = (s) => 1.205 - 0.55 * Math.max(0, s - 1.93) * smooth(1.9, 2.02, s) + 0.55 * smooth(2.28, 2.36, s) * Math.max(0, s - 2.28);
const orient = (m, test) => { let d = 0; for (let i = 0; i < m.P.length; i++) d += V.dot(m.N[i], test(m.P[i])); return d < 0 ? (() => { const f = flip(m); return f; })() : m; };
{
  const ped = orient(surface(range(1.70, 2.74, 60), range(0, TAU, 56), (s, a) => { const e = superE(a, 4.2), end = Math.sqrt(Math.max(0.0004, 1 - clamp((s - 2.64) / 0.1, 0, 1) ** 2)), hw = mix(0.105, 0.088, smooth(1.9, 2.4, s)) * end, th = mix(0.17, 0.05, smooth(1.95, 2.35, s)) * end, t = topY(s) + 0.012 * smooth(2.31, 2.35, s) - (1 - end) * 0.03; return [hw * e[0], t - th + th * e[1], s]; }), (p) => [p[0], p[1] - (topY(p[2]) - 0.08), 0]);
  const pd = pick(ped, (p) => p[2] - 2.325); add('dash', pd.inn); add('pad', pd.out);
  add('dash', orient(surface(range(0, 1, 26), range(0, TAU, 40), (t, a) => { const e = superE(a, 3.2), Y = mix(FL - 0.01, 1.14, t), fl = 0.05 * Math.pow(1 - t, 3) + 0.05 * Math.pow(t, 3), c = mix(1.99, 2.0, t) - 0.05 * Math.sin(t * Math.PI); return [(0.072 + 0.4 * fl) * e[0], Y, c + (0.12 + fl * 1.6) * e[1]]; }), (p) => [p[0], 0, p[2] - 1.98]));
  add('gloss', orient(surface(range(1.97, 2.32, 22), range(-1, 1, 12), (s, t) => { const k = Math.sqrt(Math.max(0, 1 - Math.pow(Math.abs((s - 2.145) / 0.177), 6))); return [t * 0.084 * k, topY(s) + 0.0025 - 0.004 * Math.pow(Math.abs(t), 6), s]; }), () => [0, 1, 0]));
}
{ // thrust lever: chrome post, padded T-grip
  const s0 = 2.215, y0 = topY(s0), pv = [-0.028, y0 - 0.075, s0], g = [-0.028, y0 + 0.075, s0];
  const slot = (x, s, L, w) => { const a = Math.atan(0.55); stat.push(plate([x, topY(s) + 0.003, s], w, L, 0.001, 0.003, [0, Math.cos(a), Math.sin(a)], [0, Math.sin(a), -Math.cos(a)], 'black')); };
  slot(-0.028, 2.205, 0.13, 0.012); slot(0.040, 2.165, 0.07, 0.009);
  node('thrLever', pv, [['chrome', tube([pv, V.lerp(pv, g, 0.55), V.add(g, [0, -0.012, 0])], 0.0085, 16, 6, { r2: 0.0062, up: [1, 0, 0] })], ['chrome', rod(V.add(g, [-0.03, -0.006, 0]), V.add(g, [0.03, -0.006, 0]), 0.0058, 0.0058, 14)], ['pad', orient(surface(range(-1, 1, 22), range(0, TAU, 24), (t, a) => { const k = Math.sqrt(Math.max(1e-4, 1 - t ** 6)); return [g[0] + t * 0.041, g[1] + 0.006 + 0.0125 * k * Math.sin(a), g[2] + 0.004 + 0.02 * k * Math.cos(a)]; }), (p) => V.sub(p, g))], ['key', rod(V.add(g, [-0.04, 0.004, 0.006]), V.add(g, [-0.045, 0.004, 0.006]), 0.005, 0.005, 12)]], { axis: [1, 0, 0] });
  const fp = [0.040, topY(2.165) - 0.02, 2.165], ft = [0.040, topY(2.165) + 0.034, 2.165]; // flap selector
  node('flapLever', fp, [['metalK', rod(fp, ft, 0.0035, 0.003, 10)], ['white', rbox([0.024, 0.009, 0.02], V.add(ft, [0, 0.002, 0]), 0.004)]], { axis: [1, 0, 0] });
  const ec = [0.045, topY(2.262) + 0.002, 2.262]; // engine rotary STOP / RUN / START
  node('engKnob', ec, [['metalK', lathe([[0, 0.019], [0.004, 0.019], [0.005, 0.0165]], ec, [0, 1, 0], 28)], ['knob', lathe([[0.004, 0.0145], [0.015, 0.0135], [0.017, 0.0115], [0.017, 0]], ec, [0, 1, 0], 28)], ['white', rbox([0.0025, 0.0014, 0.011], V.add(ec, [0, 0.0175, -0.005]), 0.0005)]], { axis: [0, 1, 0] });
  const pb = [-0.062, topY(2.28) + 0.002, 2.28];
  node('parkBrake', pb, [['metalK', rod(V.add(pb, [0, -0.01, 0]), V.add(pb, [0, 0.012, 0]), 0.004, 0.004, 10)], ['redK', rbox([0.03, 0.009, 0.011], V.add(pb, [0, 0.015, 0]), 0.004)]], { axis: [0, 1, 0] });
}

// ===== FlightGear SR22 parts =====
function acMesh(file, map, nmap, crease = 40) { // object name -> mesh; FG axes (x aft, y right, z up) through map
  const r = parseAC(path.join(SR, file)), out = {};
  const walk = (o, loc) => {
    const L = V.add(loc, o.loc);
    if (o.surfs.length) {
      const m = mesh(), P = o.verts.map((v) => { const a = V.add(v, L); return [a[0], -a[2], a[1]]; }), fn = [], byV = P.map(() => []);
      o.surfs.forEach((s, i) => { let n = [0, 0, 0]; const q = s.refs.map((k) => P[k[0]]); for (let k = 0; k < q.length; k++) n = V.add(n, V.cross(q[k], q[(k + 1) % q.length])); fn[i] = V.norm(n); s.refs.forEach((k) => byV[k[0]].push(i)); });
      o.surfs.forEach((s, i) => { if ((s.flags & 15) !== 0 || s.refs.length < 3) return; const id = s.refs.map(([v, uu, vv]) => { let n = [0, 0, 0]; for (const j of byV[v]) if (V.dot(fn[j], fn[i]) > Math.cos((crease * Math.PI) / 180)) n = V.add(n, fn[j]); return vert(m, map(P[v]), V.norm(nmap(V.norm(n))), [uu * o.texrep[0] + o.texoff[0], 1 - (vv * o.texrep[1] + o.texoff[1])]); }); for (let k = 1; k < id.length - 1; k++) m.I.push(id[0], id[k], id[k + 1]); });
      let d = 0; for (let k = 0; k < m.I.length; k += 3) d += V.dot(V.cross(V.sub(m.P[m.I[k + 1]], m.P[m.I[k]]), V.sub(m.P[m.I[k + 2]], m.P[m.I[k]])), m.N[m.I[k]]);
      if (d < 0) for (let k = 0; k < m.I.length; k += 3) [m.I[k + 1], m.I[k + 2]] = [m.I[k + 2], m.I[k + 1]];
      out[o.name] = m;
    }
    o.kids.forEach((k) => walk(k, L));
  };
  r.roots.forEach((o) => walk(o, [0, 0, 0]));
  return out;
}
{
  const place = (x, s, k = 1) => add('seat', ...Object.values(acMesh('Seats/seat.ac', (p) => [x + p[1] * 1.16 * k, FL + (p[2] + 0.44) * k, s + p[0] * k], (n) => [n[1], n[2], n[0]], 55)));
  for (const x of [-0.38, 0.38]) { place(x, 2.62); place(x, 3.62); }
  place(0, 3.72, 0.92); for (const x of [-0.27, 0.27]) place(x, 4.5, 0.84);
  for (const sg of [1, -1]) { // side yokes on arms out of the dash
    const o = [sg * 0.60, 1.30, sg > 0 ? 1.98 : 2.06], g = acMesh('Panel/Instruments/yokes/yoke.ac', (p) => [o[0] + sg * p[1] * 2.5, o[1] + p[2] * 1.15, o[2] + p[0] * 1.15], (n) => [sg * n[1], n[2], n[0]]);
    node(sg > 0 ? 'yokeR' : 'yokeL', [o[0], o[1], o[2] - 0.12], [['yoke', join(...Object.values(g))]], { axis: [0, 0, 1] });
    add('metalK', rod([o[0], o[1], o[2] - 0.34], [o[0], o[1], o[2] - 0.13], 0.013, 0.013, 18)); add('gasket', lathe([[0, 0.03], [0.012, 0.028], [0.02, 0.018], [0.03, 0.0135]], [o[0], o[1], o[2] - 0.235], [0, 0, 1], 24));
  }
  // GMC autopilot controller lying on the front of the pedestal slope
  const s0 = 2.055, y0 = topY(s0) + 0.003, sl = Math.atan(0.55), c = Math.cos(sl), s1 = Math.sin(sl);
  const o = acMesh('Panel/Pedestal/Instruments/Gmc305/gmc305.ac', (p) => [p[1], y0 + p[2] * c - p[0] * s1, s0 + p[0] * c + p[2] * s1], (n) => [n[1], n[2] * c - n[0] * s1, n[0] * c + n[2] * s1]);
  for (const [k, m] of Object.entries(o)) { if (k === 'base') { add('gmc', m); continue; } const b = [[9, 9, 9], [-9, -9, -9]]; for (const p of m.P) for (let i = 0; i < 3; i++) { b[0][i] = Math.min(b[0][i], p[i]); b[1][i] = Math.max(b[1][i], p[i]); } node('gmc_' + k, V.lerp(b[0], b[1], 0.5), [['gmc', m]]); }
}

// ===== side consoles, pedals, CAPS =====
both((sg, M) => {
  add('pad', M(orient(surface(range(2.16, 3.05, 40), range(0, TAU, 30), (s, a) => { const e = superE(a, 3.4), end = Math.sqrt(Math.max(0.0004, (1 - clamp((s - 2.93) / 0.12, 0, 1) ** 2) * (1 - clamp((2.24 - s) / 0.08, 0, 1) ** 2))); return [inX(s, 1.2) - 0.05 + 0.085 * end * e[0], 1.215 + 0.045 * e[1] * end, s]; }), (p) => [0, p[1] - 1.215, 0]))); // armrest
  add('sidewall', M(orient(surface(range(2.2, 3.0, 20), range(0, 1, 6), (s, t) => [inX(s, 1.2) - 0.105 + 0.02 * t, mix(FL, 1.2, t), s]), () => [-1, 0, 0])));
  for (const dx of [-0.075, 0.075]) { const c = [sg * 0.38 + dx, 1.05, 1.64]; node(`pedal${sg < 0 ? 'L' : 'R'}${dx < 0 ? 'l' : 'r'}`, c, [plate(c, 0.082, 0.12, 0.008, 0.012, V.norm([0, 0.45, 1]), V.norm([0, 1, -0.45]), 'metalK'), ['gasket', join(...[-0.04, -0.02, 0, 0.02, 0.04].map((h) => rbox([0.072, 0.006, 0.006], V.add(c, [0, h * 0.91 + 0.003, 0.0065 - h * 0.41]), 0.002)))], ['metalK', tube([V.add(c, [0, -0.03, -0.01]), V.add(c, [0, 0.03, -0.09]), V.add(c, [0, 0.12, -0.14])], 0.009, 10, 5)]], { axis: [1, 0, 0] }); }
});
{ // CAPS: red T-handle in the ceiling between the crew seats
  const s = 2.6, y = S.yTop(s) - D - 0.014, c = [0, y, s], z = s; add('trim', rbox([0.11, 0.022, 0.15], [0, y + 0.008, s], 0.006)); add('black', rbox([0.078, 0.004, 0.108], [0, y - 0.003, s], 0.002));
  node('capsHandle', c, [['redK', tube([[-0.036, y - 0.018, z], [0, y - 0.024, z], [0.036, y - 0.018, z]], 0.0095, 14, 6)], ['redK', rod([0, y - 0.022, z], [0, y, z], 0.007, 0.007, 12)], ['redK', rod([-0.036, y - 0.018, z], [-0.03, y - 0.002, z], 0.006, 0.006, 10)], ['redK', rod([0.036, y - 0.018, z], [0.03, y - 0.002, z], 0.006, 0.006, 10)]]);
}

// ===== write =====
const doc = new Document(); doc.createBuffer(); const scene = doc.createScene('sf50_pit');
const M = {
  headliner: [[0.50, 0.485, 0.46], 0.95], sidewall: [[0.30, 0.30, 0.295], 0.72], trim: [[0.42, 0.41, 0.39], 0.85], gasket: [[0.018, 0.018, 0.019], 0.6], gloss: [[0.012, 0.012, 0.014], 0.12], carpet: [[0.07, 0.07, 0.072], 1], carpetD: [[0.03, 0.03, 0.032], 1],
  dash: [[0.235, 0.24, 0.245], 0.68], dashTop: [[0.062, 0.064, 0.068], 0.88], pad: [[0.40, 0.395, 0.385], 0.62], bezel: [[0.022, 0.023, 0.025], 0.42], key: [[0.045, 0.047, 0.05], 0.5], knob: [[0.03, 0.031, 0.033], 0.45], screen: [[0.004, 0.004, 0.005], 0.12], legend: [[0.03, 0.03, 0.032], 0.5],
  black: [[0.006, 0.006, 0.006], 0.9], metalK: [[0.34, 0.35, 0.36], 0.38, 0.85], chrome: [[0.86, 0.87, 0.88], 0.14, 1], white: [[0.78, 0.78, 0.76], 0.45], lamp: [[0.9, 0.88, 0.82], 0.3], ledG: [[0.02, 0.10, 0.03], 0.25], redK: [[0.46, 0.02, 0.015], 0.42],
  seat: [[0.50, 0.455, 0.40], 0.6, 0, 'Seats/Seat.png'], yoke: [[1, 1, 1], 0.55, 0, 'Panel/Instruments/yokes/yoke.png'], gmc: [[1, 1, 1], 0.5, 0, 'Panel/Pedestal/Instruments/Gmc305/gmc305.png'],
};
const mats = {}; for (const [k, [c, r, m = 0, t]] of Object.entries(M)) { mats[k] = doc.createMaterial(k).setBaseColorFactor([...c, 1]).setRoughnessFactor(r).setMetallicFactor(m); if (t) mats[k].setBaseColorTexture(doc.createTexture(path.basename(t)).setImage(fs.readFileSync(path.join(SR, t))).setMimeType('image/png')); }
let tris = 0;
const build = (name, prims) => { const by = new Map(); for (const [k, m] of prims) { if (!m.I.length) continue; if (!mats[k]) throw new Error('material ' + k); if (!by.has(k)) by.set(k, mesh()); append(by.get(k), m); } const G = doc.createMesh(name); for (const [k, m] of by) { if (m.P.some((p) => !p.every(Number.isFinite)) || m.N.some((p) => !p.every(Number.isFinite))) console.warn('NaN in', name, k); tris += m.I.length / 3; const acc = (a, t) => doc.createAccessor().setType(t).setArray(new Float32Array(a.flat())); G.addPrimitive(doc.createPrimitive().setMaterial(mats[k]).setAttribute('POSITION', acc(m.P, 'VEC3')).setAttribute('NORMAL', acc(m.N, 'VEC3')).setAttribute('TEXCOORD_0', acc(m.U, 'VEC2')).setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(m.I)))); } return G; };
scene.addChild(doc.createNode('cabin').setMesh(build('cabin', stat)));
for (const n of nodes) scene.addChild(doc.createNode(n.name).setTranslation(n.pivot).setMesh(build(n.name, n.prims)).setExtras({ axis: n.axis || null }));
await doc.transform(weld());
await new NodeIO().registerExtensions(ALL_EXTENSIONS).write(OUT, doc);
fs.writeFileSync(path.join(ROOT, 'assets/models/sf50_pit-LICENSE.txt'), `assets/models/sf50_pit.glb - Cirrus Vision SF50 cabin
Lining, dash, displays, touch controllers, pedestal, levers, pedals and consoles: own model, generated by
tools/gltf/make_sf50pit.mjs. Seats (seat.ac, Seat.png), side yokes (yoke.ac, yoke.png) and the autopilot controller
(gmc305.ac, gmc305.png): FlightGear aircraft "Cirrus-SR22" by Emmanuel Baranger, GNU General Public License version 2.
Because it contains those parts, the file as a whole is under the GNU GPL version 2:
https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
`);
console.log('sf50_pit.glb', (fs.statSync(OUT).size / 1e6).toFixed(2), 'MB', tris, 'tris', nodes.length, 'nodes');
