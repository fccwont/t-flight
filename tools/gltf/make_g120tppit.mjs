// Grob G 120TP-A cabin -> assets/models/g120tp_pit.glb. Own model, laid out from the published cockpit photograph (four
// portrait displays, standby, gear panel, centre console with THROTTLE / CONDITION / TRIM / FLAPS, side-by-side carbon seats).
// Usage (repo root): node tools/gltf/make_g120tppit.mjs      Frame: station frame of make_g120tp.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld } from '@gltf-transform/functions';
import { V, clamp, smooth, mix, pchip, mesh, vert, surface, append, join, xform, flip, mirrorX, rotate, split, rim, inset, lathe, rod, tube, rbox, boundary } from './g120tp/geom.mjs';
import * as S from './g120tp/shape.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), WORK = path.join(ROOT, '_dbg/g120tpw/pit'), OUT = path.join(ROOT, 'assets/models/g120tp_pit.glb');
fs.mkdirSync(WORK, { recursive: true }); execFileSync('python', [path.join(ROOT, 'tools/gltf/g120tp/placard.py'), WORK], { stdio: 'inherit' });
const range = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n), TAU = Math.PI * 2;
const stat = [], nodes = [], add = (mat, ...ms) => stat.push(...ms.map((m) => [mat, m]));
const node = (name, pivot, prims, o = {}) => { nodes.push({ name, pivot, prims: prims.map(([k, m]) => [k, xform(m, (p) => V.sub(p, pivot))]), ...o }); };
const pick = (m, f) => { const [a, b] = split(m, f); return { inn: a, out: b }; };
const both = (f) => { f(1, (m) => m); f(-1, mirrorX); };
const orient = (m, test) => { let d = 0; for (let i = 0; i < m.P.length; i++) d += V.dot(m.N[i], test(m.P[i])); return d < 0 ? flip(m) : m; };
const superE = (a, n) => { const c = Math.cos(a), s = Math.sin(a); return [Math.sign(c) * Math.pow(Math.abs(c), 2 / n), Math.sign(s) * Math.pow(Math.abs(s), 2 / n)]; };
const frame = (c, n, u) => { n = V.norm(n); const x = V.norm(V.cross(u, n)); u = V.cross(n, x); return (a, b, z = 0) => V.add(c, V.add(V.add(V.mul(x, a), V.mul(u, b)), V.mul(n, z))); };
const inFrame = (m, c, n, u) => { const F = frame([0, 0, 0], n, u), R = (q) => F(q[0], q[1], q[2]); return xform(m, (p) => V.add(c, R(p)), R); };
const plate = (c, w, h, r, d, n, u, mat) => [mat, inFrame(rbox([w, h, d], [0, 0, 0], r, 3), c, n, u)];
const AT = [2048, 3072], uvR = (r) => (a, b) => [(r[0] + a * r[2]) / AT[0], (r[1] + b * r[3]) / AT[1]]; // atlas region [x, y, w, h]
const quad = (c, w, h, n, u, r) => { const F = frame(c, n, u), m = mesh(), U = r ? uvR(r) : (a, b) => [a, b]; for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) vert(m, F((a * w) / 2, (b * h) / 2), V.norm(n), U((a + 1) / 2, (1 - b) / 2)); m.I.push(0, 1, 2, 0, 2, 3); return m; };
const ribbon = (pts, w, up, th = 0.0016) => tube(pts, 1, 4, 8, { sect: [[-w / 2, -th], [w / 2, -th], [w / 2, th], [-w / 2, th]], up });

// ===== lining: the fuselage loft moved inwards, minus windshield and sliding canopy =====
const D = 0.034, FL = 0.80, S0 = 1.78, S1 = 4.56;
const inX = (s, Y) => Math.max(0, S.fusX(clamp(s, S0, S1), Y) - D * 1.05);
{
  const g0 = surface(range(S0, S1, 150), range(0, TAU, 184), (s, p) => S.fus(s, p), { uv: (s, p) => [s * 3, p * 2] });
  const g1 = pick(g0, (p) => 0.004 - S.canF(p)).inn, shell = pick(g1, (p) => (p[2] < 2.8 ? S.winF(p) : 1)).out, edge = (p) => p[2] < 2.76 && S.winF(p) < 0.004, sill = (p) => Math.abs(S.canF(p) - 0.004) < 0.003;
  const r1 = rim(shell, D, edge), r2 = rim(shell, D, sill); add('lining', r1, flip(r1)); add('metalD', r2, flip(r2));
  const lip = mesh(); for (const [a, b] of boundary(shell)) { if (!edge(shell.P[a]) || !edge(shell.P[b])) continue; const A = V.sub(shell.P[a], V.mul(shell.N[a], D)), B = V.sub(shell.P[b], V.mul(shell.N[b], D)), e = V.mul(V.norm(V.sub(B, A)), 0.0025); append(lip, tube([V.sub(A, e), V.add(B, e)], 0.006, 6, 1, { caps: false, up: [0.3, 1, 0.2] })); } add('rubber', lip);
  const inner = pick(shell, (p) => FL - 0.03 - p[1]).inn, q = pick(inner, (p) => 1.245 - p[1]); add('lining', flip(inset(q.inn, D))); add('sidewall', flip(inset(q.out, D)));
}
add('carpet', surface(range(1.9, 3.75, 40), range(-1, 1, 12), (s, t) => [t * inX(s, FL), FL, s], { normal: () => [0, 1, 0], uv: (s, t) => [s * 3, t * 2] }));
{ // footwell bulkhead, bulkhead behind the seats, baggage shelf
  const wall = (s0, k, y0, y1, n, mat) => { const m = surface(range(y0, y1, 14), range(-1, 1, 14), (Y, t) => { const s = s0 + (Y - y0) * k; return [t * inX(s, Y), Y, s]; }, { normal: () => n, uv: (a, b) => [a * 3, b * 2] }); add(mat, join(m, flip(xform(m, (p) => p, (q) => V.mul(q, -1))))); };
  wall(1.90, 0, FL, 1.62, [0, 0, 1], 'hood'); wall(3.62, 0.42, FL, 1.20, V.norm([0, 0.4, -1]), 'carpet'); wall(S1 - 0.01, 0, 1.1, S.yTop(S1) - D, [0, 0, -1], 'lining');
  add('carpet', surface(range(3.78, S1, 20), range(-1, 1, 10), (s, t) => [t * inX(s, 1.2), 1.2, s], { normal: () => [0, 1, 0], uv: (s, t) => [s * 3, t * 2] }));
  add('metalD', rod([-inX(3.79, 1.2), 1.205, 3.785], [inX(3.79, 1.2), 1.205, 3.785], 0.012, 0.012, 12));
  add('carpetD', rbox([0.205, 0.33, 0.56], [0, 0.955, 2.14], 0.012)); // tunnel over the retracted nose wheel
  both((sg, M) => add('carpetD', M(rbox([0.42, 0.11, 0.48], [0.44, 0.85, 3.262], 0.01)))); // boxes over the main wheel wells, below the seats
}

// ===== glareshield: padded coaming on a rounded arch, vent housing in the middle, stitched lip =====
const LEAN = 0.075, faceS = (Y) => 2.335 - (Y - 1.24) * Math.tan(LEAN), nF = V.norm([0, Math.sin(LEAN), Math.cos(LEAN)]), uF = [0, Math.cos(LEAN), -Math.sin(LEAN)];
const lipC = (a) => { const e = superE(a, 4.6), x = 0.548 * e[0], b = 0.026 * smooth(0.185, 0.135, Math.abs(x)); return [x, 1.19 + 0.345 * e[1] + b]; }; // a: 0 (right) .. pi (left)
{
  const pro = [[2.33, -0.03], [2.372, -0.030], [2.388, -0.027], [2.399, -0.019], [2.403, -0.009], [2.399, 0.001], [2.388, 0.007], [2.36, 0.011], [2.28, 0.018], [2.16, 0.024], [2.02, 0.018], [1.88, -0.01], [1.80, -0.05]], NP = pro.length - 1;
  const P = (t) => { const u = clamp(t, 0, 1) * NP, i = Math.min(NP - 1, Math.floor(u)), f = u - i, g = (k) => pro[clamp(k, 0, NP)]; return [0, 1].map((j) => { const [a, b, c, d] = [g(i - 1)[j], g(i)[j], g(i + 1)[j], g(i + 2)[j]]; return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a))); }); };
  const nrm = (a) => { const e = 0.01, p = lipC(a - e), q = lipC(a + e), d = [q[0] - p[0], q[1] - p[1]], l = Math.hypot(...d); return [d[1] / l, -d[0] / l]; };
  const hood = (a, t) => { const [s, o] = P(t), c = lipC(a), n = nrm(a), k = smooth(2.3, 1.95, s), x = c[0] + n[0] * o, Y = c[1] + n[1] * o - 0.026 * smooth(0.2, 0.13, Math.abs(c[0])) * smooth(2.2, 2.0, s), lim = inX(s, Y) + 0.012; void k; return [clamp(x, -lim, lim), Y, s]; };
  const an = [...range(-0.02, 0.5, 26), ...range(0.52, Math.PI - 0.52, 90), ...range(Math.PI - 0.5, Math.PI + 0.02, 26)];
  const hm = orient(surface(an, range(0, 1, 60), hood, { uv: (a, t) => [lipC(a)[0] * 4, t * 2.4], eps: 2e-3 }), (p) => [0, p[1] - 1.45, p[2] > 2.36 ? 3 : 0]); add('hood', hm);
  for (const [t, sp] of [[0.52, 0.0075], [0.575, 0.0075]]) { // two rows of stitches
    let L = 0, last = null; const st = mesh(); for (const a of range(0.06, Math.PI - 0.06, 900)) { const p = hood(a, t); if (last) { L += V.len(V.sub(p, last)); if (L > sp) { L = 0; const q = hood(a + 0.004, t), dir = V.norm(V.sub(q, p)), n = nrm(a), o = [n[0] * 0.0006, n[1] * 0.0006, 0]; append(st, rbox([0.0044, 0.0011, 0.0011], [0, 0, 0], 0.0005, 1).P.length ? xform(rod(V.add(p, o), V.add(V.add(p, o), V.mul(dir, 0.0044)), 0.00055, 0.00055, 5), (v) => v) : mesh()); } } last = p; } add('stitch', st);
  }
  // panel face behind the displays, closed to the arch
  const xAt = (Y) => { const k = clamp((Y - 1.19) / 0.345, 0, 1); return 0.548 * Math.pow(Math.max(0, 1 - Math.pow(k, 4.6)), 1 / 4.6); };
  add('dash', surface(range(1.09, 1.533, 40), range(-1, 1, 40), (Y, t) => [t * Math.min(xAt(Y) + 0.002, inX(2.33, Y) + 0.01), Y, faceS(Y)], { normal: () => nF, uv: (Y, t) => [t * 2, Y * 4] }));
  // defog / ventilation grille in its raised housing
  const c = [0, 1.553, 2.396], n = V.norm([0, 0.18, 1]), u = V.norm([0, 1, -0.18]), F = frame(c, n, u);
  stat.push(plate(F(0, 0, -0.006), 0.262, 0.036, 0.006, 0.022, n, u, 'bezel'), plate(F(0, 0, 0.0035), 0.236, 0.021, 0.003, 0.005, n, u, 'black'));
  for (let i = 0; i < 17; i++) stat.push(plate(F(-0.112 + i * 0.014, 0, 0.0065), 0.0022, 0.021, 0.0008, 0.004, n, u, 'key')); stat.push(plate(F(0, 0, 0.0065), 0.236, 0.0022, 0.0008, 0.004, n, u, 'key'));
}
// ===== four portrait displays (6.9 x 9.9 in bezels) and the standby =====
const cF = (x, Y, z = 0) => V.add([x, Y, faceS(Y)], V.mul(nF, z)), YD = 1.366, SCR = [0.1435, 0.2];
const knobP = (r, h) => [[0, r], [h * 0.75, r * 0.97], [h * 0.94, r * 0.86], [h, r * 0.6], [h, 0]];
[-0.338, -0.142, 0.142, 0.338].forEach((x, i) => {
  const c = cF(x, YD, 0.006), F = frame(c, nF, uF), sc = 0.008;
  stat.push(plate(c, 0.178, 0.252, 0.005, 0.014, nF, uF, 'bezel')); add('placard', quad(F(0, 0, 0.0072), 0.172, 0.246, nF, uF, [755, 1295, 860, 1230]));
  stat.push(plate(F(0, sc, 0.0074), SCR[0] + 0.007, SCR[1] + 0.007, 0.002, 0.0016, nF, uF, 'black'));
  node(`scr${i}`, F(0, sc, 0.0086), [['screen', quad(F(0, sc, 0.0086), SCR[0], SCR[1], nF, uF)]]);
  for (const sg of [1, -1]) for (let k = 0; k < 8; k++) { const y = sc + 0.0875 - k * 0.025, p = F(sg * 0.0815, y, 0.0085); node(`key${i}${sg < 0 ? 'L' : 'R'}${k}`, p, [plate(p, 0.0085, 0.0125, 0.0015, 0.005, nF, uF, 'key'), ['placard', quad(F(sg * 0.0815, y, 0.0111), 0.0068, 0.0068, nF, uF, sg < 0 ? [1244, 2560, 64, 64] : [1180, 2560, 64, 64])]]); }
  for (let k = 0; k < 4; k++) { const p = F(-0.0654 + k * 0.0436, -0.109, 0.007); node(`knb${i}${k}`, p, [['knob', lathe(knobP(0.0082, 0.013), p, nF, 26)], ['metalK', lathe([[-0.001, 0.0105], [0.0015, 0.0102], [0.0015, 0.008]], p, nF, 26)], ['white', rod(V.add(p, V.add(V.mul(nF, 0.0132), V.mul(uF, 0.002))), V.add(p, V.add(V.mul(nF, 0.0132), V.mul(uF, 0.007))), 0.0005, 0.0005, 5)]], { axis: nF }); }
});
{ const c = cF(0, 1.448, 0.006), F = frame(c, nF, uF); stat.push(plate(c, 0.084, 0.094, 0.005, 0.014, nF, uF, 'bezel')); stat.push(plate(F(0, 0.006, 0.0074), 0.07, 0.06, 0.002, 0.0016, nF, uF, 'black')); node('scrS', F(0, 0.006, 0.0086), [['screen', quad(F(0, 0.006, 0.0086), 0.066, 0.055, nF, uF)]]); const p = F(0.03, -0.036, 0.007); node('stbyKnob', p, [['knob', lathe(knobP(0.006, 0.01), p, nF, 22)]], { axis: nF }); for (let k = 0; k < 4; k++) stat.push(plate(F(-0.031 + k * 0.0125, -0.036, 0.0075), 0.009, 0.006, 0.0012, 0.004, nF, uF, 'key')); }
// gear panel: wheel handle, lamps, mute
{
  const c = cF(0, 1.306, 0.004), F = frame(c, nF, uF), A = (px, py, z = 0) => F((px - 180) / 6000, (330 - py) / 6000, z);
  stat.push(plate(c, 0.062, 0.112, 0.003, 0.008, nF, uF, 'bezel')); add('placard', quad(F(0, 0, 0.0042), 0.06, 0.11, nF, uF, [1580, 0, 360, 660]));
  [[180, 66], [70, 172], [290, 172]].forEach((q, i) => { const p = A(q[0], q[1], 0.006); node(`gearLt${i}`, p, [plate(p, 0.0135, 0.0075, 0.001, 0.004, nF, uF, 'led')]); }); { const p = A(70, 588, 0.006); node('gearWarn', p, [plate(p, 0.0135, 0.0075, 0.001, 0.004, nF, uF, 'led')]); const q = A(290, 560, 0.006); node('mute', q, [plate(q, 0.01, 0.008, 0.0015, 0.005, nF, uF, 'key')]); }
  add('black', inFrame(rbox([0.009, 0.05, 0.002], [0, 0, 0], 0.001, 2), A(180, 385, 0.0045), nF, uF));
  const pv = A(180, 385, -0.02), e = A(180, 290, 0.03); node('gearLever', pv, [['metalK', rod(pv, V.lerp(pv, e, 0.96), 0.0032, 0.003, 12)], ['white', lathe([[-0.0055, 0.0], [-0.0055, 0.007], [-0.004, 0.0125], [0.004, 0.0125], [0.0055, 0.007], [0.0055, 0]], e, [1, 0, 0], 30)]], { axis: [1, 0, 0] });
}
// ===== lower switch panels and breaker rows =====
const nL = V.norm([0, 0.05, 1]), uL = V.norm([0, 1, -0.05]), nB = V.norm([0, -0.42, 1]), uB = V.norm([0, 1, 0.42]);
const toggle = (name, p, n, u) => { const F = frame(p, n, u); add('metalK', lathe([[0, 0.0062], [0.002, 0.006], [0.002, 0.0042], [0.005, 0.004], [0.0052, 0.002]], p, n, 6)); const pv = F(0, 0, 0.002); node(name, pv, [['chrome', rod(pv, F(0, 0, 0.019), 0.0017, 0.0026, 12, 0.3)]], { axis: V.norm(V.cross(u, n)) }); };
const PNL = { R: [0.302, 1.182], L: [-0.302, 1.182] };
add('dash', orient(surface(range(-0.53, 0.53, 40), [0, 1], (x, t) => [x, mix(1.236, 1.222, t), mix(2.336, 2.352, t)]), () => [0, 1, 1]));
for (const [k, reg] of [['R', [0, 0, 1560, 360]], ['L', [0, 360, 1560, 360]]]) {
  const [x, y] = PNL[k], c = [x, y, 2.352], F = frame(c, nL, uL); stat.push(plate(V.add(c, V.mul(nL, -0.008)), 0.396, 0.094, 0.004, 0.016, nL, uL, 'bezel')); add('placard', quad(F(0, 0, 0.0004), 0.39, 0.09, nL, uL, reg));
  const c2 = [x, 1.098, 2.330], G = frame(c2, nB, uB); stat.push(plate(V.add(c2, V.mul(nB, -0.008)), 0.396, 0.074, 0.003, 0.016, nB, uB, 'bezel')); add('placard', quad(G(0, 0, 0.0004), 0.39, 0.07, nB, uB, k === 'R' ? [0, 720, 1560, 280] : [0, 1000, 1560, 280]));
  for (let r = 0; r < 2; r++) for (let i = 0; i < 10; i++) { const p = G((86 + i * 154) / 4000 - 0.195, 0.035 - (44 + r * 140) / 4000, 0.0004); add('metalK', lathe([[0, 0.0048], [0.0015, 0.0046], [0.0015, 0.0036]], p, nB, 14)); add('knob', lathe([[0.0005, 0.0036], [0.006, 0.0034], [0.007, 0.0026], [0.007, 0]], p, nB, 14)); }
  const at = (px) => F(px / 4000 - 0.195, 0.045 - 205 / 4000, 0.0004);
  if (k === 'R') for (let i = 0; i < 8; i++) toggle(`swR${i}`, at(126 + i * 172), nL, uL);
  else { for (let i = 0; i < 6; i++) toggle(`swL${i}`, at(268 + i * 145), nL, uL); toggle('swL6', at(1204), nL, uL); const p = at(100); node('dimmer', p, [['knob', lathe(knobP(0.0095, 0.014), p, nL, 28)], ['white', rod(V.add(p, [0, 0.002, 0.0142]), V.add(p, [0, 0.008, 0.0142]), 0.0006, 0.0006, 5)]], { axis: nL }); const q = F(1411 / 4000 - 0.195, 0.045 - 90 / 4000, 0.0006); node('clock', q, [['screen', quad(q, 0.027, 0.018, nL, uL)]]); for (const dx of [1390, 1440, 1490]) { const b = F(dx / 4000 - 0.195, 0.045 - 235 / 4000, 0.002); add('key', lathe([[-0.002, 0.004], [0.002, 0.0038], [0.0024, 0]], b, nL, 14)); } }
}
// ===== centre console =====
const N0 = [2.372, 1.232], N1 = [2.462, 0.985], T1 = [2.80, 0.942], nC = V.norm([0, N1[0] - N0[0], N0[1] - N1[1]]), uC = V.norm([0, N0[1] - N1[1], N0[0] - N1[0]]), nT = V.norm([0, T1[0] - N1[0], N1[1] - T1[1]]), uT = V.norm([0, N1[1] - T1[1], N1[0] - T1[0]]);
{
  const path0 = [[2.352, 1.246], [2.368, 1.236], N0, V.lerp(N0, N1, 0.5), [2.452, 1.012], [2.470, 0.988], V.lerp(N1, T1, 0.5), T1, [2.90, 0.934], [3.30, 0.925]].map(([s, Y]) => [0, Y, s]);
  both((sg, M) => { add('frameG', M(tube(path0.map((p) => [0.094, p[1], p[2]]), 1, 4, 8, { sect: [[-0.008, -0.016], [0.006, -0.016], [0.0085, -0.012], [0.0085, 0.006], [0.006, 0.0095], [-0.006, 0.0095], [-0.008, 0.006]].map(([a, b]) => [a, b]), up: [0, 0.4, 1] })));
    const w = mesh(), prof = pchip(path0.filter((p, i) => i !== 1).map((p) => [p[2], p[1]])); const g = surface(range(2.36, 3.30, 40), range(0, 1, 10), (s, t) => [0.098 + 0.004 * Math.sin(t * Math.PI), mix(FL, prof(s) - 0.006, t), s], { uv: (s, t) => [s * 3, t * 2] }); void w; add('carpetD', M(orient(g, () => [1, 0, 0]))); });
  const mid = V.lerp([0, N0[1], N0[0]], [0, N1[1], N1[0]], 0.5), L = Math.hypot(N0[0] - N1[0], N0[1] - N1[1]);
  stat.push(plate(V.add(mid, V.mul(nC, -0.010)), 0.186, L + 0.02, 0.003, 0.016, nC, uC, 'dash')); stat.push(plate(V.add(V.add(mid, V.mul(uC, L * 0.18)), V.mul(nC, -0.001)), 0.166, L * 0.56, 0.003, 0.003, nC, uC, 'dash'));
  // autopilot controller
  const c = V.add(V.add(mid, V.mul(uC, L * 0.30)), V.mul(nC, 0.004)), F = frame(c, nC, uC); stat.push(plate(c, 0.148, 0.051, 0.003, 0.012, nC, uC, 'bezel')); add('placard', quad(F(0, 0, 0.0062), 0.145, 0.048, nC, uC, [0, 2560, 1160, 384]));
  ['HDG', 'NAV', 'AP', 'ALT', 'VS', 'APR', 'x1', 'DN', 'UP', 'x2'].forEach((n, i) => { const cell = [0, 1, 2, 3, 4, 5, 6, 7, 9, 6][i], p = F(-0.0536 + (i % 5) * 0.0268, i < 5 ? 0.011 : -0.011, 0.0075); node(`ap_${n}`, p, [plate(p, 0.0225, 0.0125, 0.0016, 0.006, nC, uC, 'key'), ['placard', quad(V.add(p, V.mul(nC, 0.0031)), 0.0205, 0.0105, nC, uC, [cell * 190 + 10, 2968, 170, 84])]]); });
  // tray
  const tm = V.lerp([0, N1[1], N1[0]], [0, T1[1], T1[0]], 0.5), TL = Math.hypot(N1[0] - T1[0], N1[1] - T1[1]), tc = V.add(tm, V.mul(nT, -0.004)); stat.push(plate(V.add(tc, V.mul(nT, -0.006)), 0.186, TL + 0.03, 0.003, 0.014, nT, uT, 'bezel'));
  const G = frame(tc, nT, uT), TW = 0.18, TH = TL - 0.01, A = (px, py, z = 0.0016) => G((px / 720 - 0.5) * TW, (0.5 - py / 960) * TH, z), K = TH / 960; add('placard', quad(G(0, 0, 0.0014), TW, TH, nT, uT, [0, 1280, 720, 960]));
  const slot = (px, y0, y1, w) => add('black', inFrame(rbox([w, (y1 - y0) * K, 0.0012], [0, 0, 0], 0.0005, 1), A(px, (y0 + y1) / 2), nT, uT));
  slot(150, 40, 860, 0.0085); slot(370, 90, 520, 0.0075); slot(634, 130, 590, 0.006); slot(499, 76, 566, 0.003);
  // levers swing about points below the tray: z of the pivot node = the lever upright in the slot middle
  const piv = (px, py, d) => A(px, py, -d), lev = (px, py, d, h) => ({ pv: piv(px, py, d), top: A(px, py, h) });
  { const { pv, top } = lev(150, 430, 0.13, 0.135), e = V.add(top, [0, 0.016, 0]); // throttle: slab arm, large canted grip with thumb switches
    const grip = orient(surface(range(0, 1, 26), range(0, TAU, 36), (t, a) => { const k = Math.sqrt(Math.max(1e-4, 1 - Math.pow(Math.abs(2 * t - 1), 5))), q = superE(a, 2.8), x = mix(-0.030, 0.036, t); return [e[0] + x * 0.9 + 0.004, e[1] - 0.012 + 0.014 * t + (0.027 - 0.004 * t) * k * q[1] + 0.35 * (x * 0.5), e[2] + (0.021 + 0.004 * t) * k * q[0]]; }), (p) => V.sub(p, e));
    node('thrLever', pv, [['metalD', inFrame(rbox([0.0055, 0.262, 0.013], [0, 0, 0], 0.002, 2), V.lerp(pv, top, 0.5), [0, 0, 1], V.norm(V.sub(top, pv)))], ['grip', grip], ['white', join(rod(V.add(e, [0.012, 0.028, 0.006]), V.add(e, [0.012, 0.036, 0.009]), 0.0062, 0.005, 14), rbox([0.012, 0.008, 0.010], V.add(e, [-0.008, 0.024, 0.012]), 0.003), rod(V.add(e, [0.032, 0.026, 0.004]), V.add(e, [0.033, 0.034, 0.006]), 0.005, 0.004, 14))], ['metalK', rod(V.add(V.lerp(pv, top, 0.78), [-0.022, 0, 0]), V.add(V.lerp(pv, top, 0.78), [0.018, 0, 0]), 0.0042, 0.0042, 12)]], { axis: [1, 0, 0] }); }
  { const { pv, top } = lev(370, 300, 0.10, 0.085); node('condLever', pv, [['metalD', rod(pv, top, 0.0036, 0.0034, 12)], ['redK', orient(surface(range(-1, 1, 16), range(0, TAU, 24), (t, a) => { const k = Math.sqrt(Math.max(1e-4, 1 - t ** 6)), q = superE(a, 3); return [top[0] + 0.0135 * k * q[0], top[1] + 0.004 + 0.015 * t, top[2] + 0.0095 * k * q[1]]; }), (p) => V.sub(p, top))]], { axis: [1, 0, 0] }); }
  { const { pv, top } = lev(634, 360, 0.09, 0.026); node('flapLever', pv, [['metalD', rod(pv, top, 0.0026, 0.0026, 10)], ['grip', rbox([0.03, 0.011, 0.014], top, 0.004)]], { axis: [1, 0, 0] }); }
  { const p = A(499, 320, 0.0024); node('trimPtr', p, [['white', inFrame(join(rbox([0.0125, 0.0028, 0.0016], [0, 0, 0], 0.0006, 1)), p, nT, uT)]], { axis: nT }); }
  { // console top aft of the tray, armrest pad, parking brake
    add('dash', orient(surface(range(2.80, 3.30, 12), [-1, 1], (s, t) => [t * 0.088, mix(0.940, 0.925, (s - 2.8) / 0.5), s]), () => [0, 1, 0])); const pc = [0, 0.985, 3.09];
    add('leather', orient(surface(range(-1, 1, 30), range(0, TAU, 40), (t, a) => { const q = superE(a, 3.4), k = Math.sqrt(Math.max(1e-4, 1 - Math.pow(Math.abs(t), 7))); return [0.058 * k * q[0], pc[1] + 0.036 * k * q[1] + 0.006 * (1 - t * t), pc[2] + 0.185 * t]; }, { uv: (t, a) => [t * 2, a] }), (p) => [p[0], p[1] - pc[1], 0])); add('black', rbox([0.09, 0.05, 0.3], [0, 0.945, 3.09], 0.008));
    const b = [0.066, 0.944, 2.872]; node('parkBrake', b, [['metalK', rod(b, V.add(b, [0, 0.022, 0.004]), 0.0035, 0.0035, 10)], ['redK', rbox([0.022, 0.008, 0.012], V.add(b, [0, 0.026, 0.004]), 0.003)]], { axis: [1, 0, 0] }); }
}

// ===== seats: carbon shell, quilted pads, five-point harness =====
const SX = 0.272;
{
  const pathP = [[0, 2.735, 0.985], [0.16, 2.88, 0.968], [0.32, 3.05, 0.962], [0.40, 3.135, 0.985], [0.47, 3.185, 1.05], [0.6, 3.235, 1.21], [0.78, 3.305, 1.45], [0.9, 3.35, 1.61], [1, 3.375, 1.735]], ps = pchip(pathP.map((p) => [p[0], p[1]])), py = pchip(pathP.map((p) => [p[0], p[2]]));
  const W = pchip([[0, 0.205], [0.3, 0.225], [0.45, 0.225], [0.62, 0.228], [0.76, 0.22], [0.85, 0.165], [0.93, 0.118], [1, 0.104]]), Bz = pchip([[0, 0.05], [0.3, 0.075], [0.45, 0.11], [0.6, 0.095], [0.75, 0.075], [0.85, 0.045], [1, 0.03]]);
  const fr = (v) => { const e = 0.004, a = clamp(v - e, 0, 1), b = clamp(v + e, 0, 1), d = [ps(b) - ps(a), py(b) - py(a)], l = Math.hypot(...d); return [-d[1] / l, d[0] / l]; }; // normal toward the occupant (forward / up)
  const at = (t, v, h) => { const n = fr(v), z = Bz(v) * Math.pow(smooth(0.5, 1.02, Math.abs(t)), 1.2) + h; return [W(v) * t, py(v) + n[1] * z, ps(v) + n[0] * z]; };
  const ts = [...range(-1, -0.5, 14), ...range(-0.45, 0.45, 12), ...range(0.5, 1, 14)], uv = (t, v) => [t * 24, v * 130];
  const front = orient(surface(ts, range(0, 1, 70), (t, v) => at(t, v, 0), { uv }), (p) => [0, 0.5, -1]), back = orient(surface(ts, range(0, 1, 70), (t, v) => { const q = at(t, v, 0), n = fr(v); return [q[0] * 1.03, q[1] - n[1] * 0.018, q[2] - n[0] * 0.018]; }, { uv }), (p) => [0, -0.5, 1]);
  const edge = [...range(0, 1, 40).map((v) => at(-1, v, -0.008)), ...range(-0.9, 0.9, 14).map((t) => at(t, 1, -0.008)), ...range(1, 0, 40).map((v) => at(1, v, -0.008))], bead = tube(edge, 0.0125, 10, 2, { up: [1, 0.2, 0.3] });
  const seams = [0.13, 0.26, 0.53, 0.66, 0.79], pad = (v0, v1, w, th) => orient(surface(range(-1, 1, 34), range(0, 1, 46), (t, k) => { const v = mix(v0, v1, k), e = Math.min(1, Math.pow(Math.max(0, 1 - Math.pow(Math.abs(t), 9)), 0.4)) * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(2 * k - 1), 16)), 0.4); let g = 0; for (const sv of seams) g += 0.006 * Math.exp(-(((v - sv) / 0.008) ** 2)); g += 0.0045 * Math.exp(-(((Math.abs(t) - 0.62) / 0.025) ** 2)); return at(t * w, v, 0.004 + Math.max(0, th - g) * e); }, { uv: (t, k) => [t * 3, mix(v0, v1, k) * 8] }), () => [0, 0.5, -1]);
  const cloth = join(pad(0.015, 0.405, 0.86, 0.05), pad(0.44, 0.835, 0.84, 0.042)), head = pad(0.865, 0.985, 0.82, 0.05);
  // harness
  const on = (t, v, h) => at(t, v, h), sh = (sg) => ribbon([on(sg * 0.42, 0.97, 0.062), on(sg * 0.40, 0.86, 0.062), on(sg * 0.40, 0.74, 0.056), on(sg * 0.33, 0.6, 0.06), on(sg * 0.2, 0.48, 0.066), on(sg * 0.08, 0.40, 0.07)], 0.046, [0, 0.3, -1]), lap = (sg) => ribbon([on(sg * 0.86, 0.36, 0.02), on(sg * 0.6, 0.36, 0.058), on(sg * 0.3, 0.365, 0.064), on(sg * 0.07, 0.37, 0.07)], 0.046, [0, 1, -0.5]);
  const bk = on(0, 0.375, 0.076), nb = V.norm([0, 1, -0.55]), harness = join(sh(1), sh(-1), lap(1), lap(-1), ribbon([on(0, 0.36, 0.068), on(0, 0.27, 0.058), on(0, 0.15, 0.058), on(0, 0.03, 0.05)], 0.042, [0, 1, -0.2]));
  const buckle = join(lathe([[-0.004, 0.026], [0.006, 0.026], [0.009, 0.022], [0.009, 0.0]], bk, nb, 28)), knob = inFrame(rbox([0.034, 0.008, 0.006], [0, 0, 0.012], 0.002), bk, nb, [1, 0, 0]);
  const rail = join(...[-0.15, 0.15].map((x) => rbox([0.024, 0.05, 0.62], [x, 0.83, 3.0], 0.004)), ...[-0.15, 0.15].flatMap((x) => [rod([x, 0.84, 2.80], [x, 0.955, 2.84], 0.012, 0.012, 12), rod([x, 0.84, 3.2], [x, 0.99, 3.17], 0.012, 0.012, 12)]));
  const brace = join(...[-0.13, 0.13].map((x) => tube([[x, 0.84, 3.4], [x, 1.1, 3.36], [x, 1.42, 3.335]], 0.013, 12, 6)));
  for (const x of [-SX, SX]) { const M = (m) => xform(m, (p) => [p[0] + x, p[1], p[2]]); add('carbon', M(front), M(back)); add('rubber', M(bead)); add('cloth', M(cloth)); add('leather', M(head)); add('belt', M(harness)); add('chrome', M(buckle)); add('metalK', M(knob), M(rail), M(brace)); }
  // striped seat-adjust handles beside the console
  for (const x of [-0.128, 0.128]) { const c = [x, 0.99, 2.74], n = V.norm([0, 1, 0.55]), u = V.norm([0, 0.55, -1]); stat.push(plate(c, 0.022, 0.1, 0.003, 0.008, n, u, 'knob')); add('placard', inFrame(quad([0, 0, 0.0043], 0.096, 0.02, [0, 0, 1], [0, 1, 0], [1322, 2562, 376, 116]), c, n, [1, 0, 0])); add('metalK', rod([x, 0.93, 2.72], V.add(c, [0, -0.004, 0.02]), 0.005, 0.005, 10)); }
}
// ===== sticks, pedals, side consoles, canopy handles =====
both((sg, M) => {
  const pv = [SX, 0.86, 2.70], T = [SX, 1.13, 2.655], h = V.norm([0, 1, 0.12]), R = sg > 0 ? 'R' : 'L', mm = (l) => l.map(([k, m]) => [k, M(m)]);
  const g = orient(surface(range(0, 1, 34), range(0, TAU, 32), (t, a) => { const sw = 1 + 0.10 * Math.sin(t * TAU * 2.0 + 2.6) * (Math.cos(a) < 0 ? 1 : 0), r = mix(0.0165, 0.0205, t) * sw * Math.sqrt(Math.max(1e-4, 1 - Math.pow(Math.max(0, (t - 0.9) / 0.1), 2) * 0.9)) * Math.sqrt(Math.max(1e-4, 1 - Math.pow(Math.max(0, (0.05 - t) / 0.05), 2) * 0.6)), c = V.add(T, V.add(V.mul(h, t * 0.125), [0, 0, -0.012 * Math.sin(t * 2.2)])); return [c[0] + r * 0.92 * Math.sin(a), c[1] + (Math.cos(a) * r) * 0.1, c[2] + r * 1.22 * Math.cos(a)]; }), (p) => [p[0] - T[0], 0, p[2] - T[2]]);
  const hd = V.add(T, [0, 0.13, 0.002]), top = orient(surface(range(-1, 1, 18), range(0, TAU, 32), (t, a) => { const k = Math.sqrt(Math.max(1e-4, 1 - Math.pow(Math.abs(t), 4))); return [hd[0] + 0.025 * k * Math.sin(a), hd[1] + 0.02 * t + 0.006 * k * Math.cos(a), hd[2] + 0.028 * k * Math.cos(a)]; }), (p) => V.sub(p, hd));
  node('stick' + R, [sg * pv[0], pv[1], pv[2]], mm([['metalD', tube([pv, [SX, 0.95, 2.668], [SX, 1.05, 2.645], T], 0.0115, 16, 7, { up: [1, 0, 0] })], ['grip', join(g, top)], ['white', join(lathe([[0, 0.0062], [0.004, 0.006], [0.006, 0.0078], [0.009, 0.0072], [0.0098, 0]], V.add(hd, [-0.006, 0.017, 0.010]), V.norm([0, 1, 0.5]), 18))], ['redK', lathe([[0, 0.0052], [0.005, 0.0048], [0.006, 0]], V.add(hd, [0.013, 0.013, 0.014]), V.norm([0.3, 1, 0.6]), 16)], ['metalK', rbox([0.009, 0.02, 0.008], V.add(hd, [0, -0.022, -0.026]), 0.003)]]), { axis: [1, 0, 0] });
  add('rubber', M(lathe([[-0.06, 0.075], [-0.045, 0.074], [-0.04, 0.055], [-0.03, 0.058], [-0.024, 0.043], [-0.014, 0.046], [-0.008, 0.031], [0.004, 0.033], [0.012, 0.02], [0.03, 0.013]], [SX, 0.862, 2.70], [0, 1, -0.05], 32)));
  for (const dx of [-0.085, 0.085]) { const c = [SX + dx, 0.955, 2.06], n = V.norm([0, 0.38, 1]), u = V.norm([0, 1, -0.38]), nm = `pedal${R}${(dx < 0) === (sg > 0) ? 'l' : 'r'}`, F = frame(c, n, u); node(nm, [sg * c[0], c[1], c[2]], mm([plate(c, 0.084, 0.115, 0.007, 0.01, n, u, 'metalD'), ['rubber', join(...[-0.04, -0.024, -0.008, 0.008, 0.024, 0.04].map((y) => inFrame(rbox([0.074, 0.006, 0.005], [0, 0, 0], 0.002, 2), F(0, y, 0.0065), n, u)))], ['metalK', tube([F(0, -0.03, -0.01), F(0, -0.09, -0.02), F(0, -0.14, -0.01)], 0.009, 10, 5)]]), { axis: [1, 0, 0] }); }
  // side console + armrest along the wall
  add('sidewall', M(orient(surface(range(2.40, 3.55, 40), range(0, 1, 10), (s, t) => { const w = inX(s, 1.1); return [w - 0.075 + 0.012 * (1 - t), mix(FL, 1.085, t), s]; }, { uv: (s, t) => [s * 3, t * 2] }), () => [-1, 0, 0])));
  add('leather', M(orient(surface(range(-1, 1, 50), range(0, TAU, 32), (t, a) => { const s = 2.98 + 0.53 * t, q = superE(a, 3.6), k = Math.sqrt(Math.max(1e-4, 1 - Math.pow(Math.abs(t), 12))); return [inX(s, 1.1) - 0.035 + 0.05 * k * q[0], 1.096 + 0.022 * k * q[1], s]; }, { uv: (t, a) => [t * 4, a] }), (p) => [0, p[1] - 1.096, 0])));
  { const c = [inX(2.62, 1.36) - 0.004, 1.36, 2.62]; void c; }
  const v0 = [0.475, 1.44, 2.35]; add('metalK', M(lathe([[-0.01, 0.034], [0.004, 0.034], [0.007, 0.029], [0.002, 0.026]], v0, V.norm([-0.25, 0.1, 1]), 32))); add('black', M(lathe([[0.001, 0], [0.001, 0.027]], v0, V.norm([-0.25, 0.1, 1]), 24))); { const F = frame(v0, V.norm([-0.25, 0.1, 1]), [0, 1, 0]); for (const y of [-0.016, -0.005, 0.006, 0.017]) { const w = Math.sqrt(0.026 ** 2 - y * y); add('key', M(rod(F(-w, y, 0.003), F(w, y, 0.003), 0.0018, 0.0018, 6))); } } // air outlet
});
{ // canopy latch lever on the left sill, magnetic compass on the windshield frame
  const x = -(inX(2.60, 1.215) - 0.006), p = [x, 1.205, 2.60]; stat.push(plate(p, 0.09, 0.035, 0.005, 0.008, [1, 0, 0], [0, 1, 0], 'bezel')); const pv = V.add(p, [0.006, 0, 0.02]); node('canopyLever', pv, [['redK', tube([pv, V.add(pv, [0.012, 0, -0.012]), V.add(pv, [0.016, 0.003, -0.06])], 0.0055, 12, 6, { up: [0, 1, 0] })]], { axis: [1, 0, 0] });
  const c = [0, S.yTop(2.70) - D - 0.028, 2.70]; add('knob', orient(surface(range(-1, 1, 16), range(0, TAU, 28), (t, a) => { const k = Math.sqrt(Math.max(1e-4, 1 - t ** 4)), q = superE(a, 3); return [0.03 * k * q[0], c[1] + 0.024 * k * q[1], c[2] + 0.03 * t]; }), (p2) => V.sub(p2, c))); add('knob', rod(c, [0, c[1] + 0.034, 2.70], 0.008, 0.008, 12)); node('compass', [0, c[1], c[2] + 0.0305], [['screen', quad([0, c[1], c[2] + 0.0305], 0.04, 0.02, [0, 0, 1], [0, 1, 0])]]); }

// ===== write =====
const doc = new Document(); doc.createBuffer(); const scene = doc.createScene('g120tp_pit');
const png = (f) => doc.createTexture(f).setImage(fs.readFileSync(path.join(WORK, f + '.png'))).setMimeType('image/png');
const M = {
  hood: [[0.066, 0.068, 0.072], 0.85], dash: [[0.125, 0.128, 0.134], 0.62], lining: [[0.10, 0.102, 0.106], 0.8], sidewall: [[0.058, 0.06, 0.063], 0.8], frameG: [[0.20, 0.205, 0.215], 0.5], leather: [[0.022, 0.022, 0.024], 0.6], cloth: [[0.030, 0.031, 0.034], 0.95], belt: [[0.036, 0.042, 0.060], 0.85],
  carpet: [[0.035, 0.036, 0.038], 1], carpetD: [[0.028, 0.029, 0.031], 1], rubber: [[0.016, 0.016, 0.017], 0.75], stitch: [[0.42, 0.42, 0.42], 0.8], bezel: [[0.017, 0.0175, 0.019], 0.48], key: [[0.030, 0.031, 0.033], 0.5], knob: [[0.022, 0.0225, 0.024], 0.42], grip: [[0.018, 0.018, 0.019], 0.38], screen: [[0.004, 0.004, 0.005], 0.12],
  black: [[0.006, 0.006, 0.006], 0.9], metalK: [[0.34, 0.35, 0.36], 0.38, 0.85], metalD: [[0.12, 0.122, 0.128], 0.4, 0.6], chrome: [[0.86, 0.87, 0.88], 0.14, 1], white: [[0.78, 0.78, 0.76], 0.4], led: [[0.10, 0.02, 0.015], 0.3], redK: [[0.50, 0.018, 0.014], 0.36],
  placard: [[1, 1, 1], 0.6, 0, 'placard'], carbon: [[0.9, 0.9, 0.9], 0.3, 0, 'carbon'],
};
const mats = {}; for (const [k, [c, r, m = 0, t]] of Object.entries(M)) { mats[k] = doc.createMaterial(k).setBaseColorFactor([...c, 1]).setRoughnessFactor(r).setMetallicFactor(m); if (t) mats[k].setBaseColorTexture(png(t)); }
let tris = 0;
const build = (name, prims) => { const by = new Map(); for (const [k, m] of prims) { if (!m.I.length) continue; if (!mats[k]) throw new Error('material ' + k); if (!by.has(k)) by.set(k, mesh()); append(by.get(k), m); } const G = doc.createMesh(name); for (const [k, m] of by) { if (m.P.some((p) => !p.every(Number.isFinite)) || m.N.some((p) => !p.every(Number.isFinite))) console.warn('NaN in', name, k); tris += m.I.length / 3; const acc = (a, t) => doc.createAccessor().setType(t).setArray(new Float32Array(a.flat())); G.addPrimitive(doc.createPrimitive().setMaterial(mats[k]).setAttribute('POSITION', acc(m.P, 'VEC3')).setAttribute('NORMAL', acc(m.N, 'VEC3')).setAttribute('TEXCOORD_0', acc(m.U, 'VEC2')).setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(m.I)))); } return G; };
scene.addChild(doc.createNode('cabin').setMesh(build('cabin', stat)));
for (const n of nodes) scene.addChild(doc.createNode(n.name).setTranslation(n.pivot).setMesh(build(n.name, n.prims)).setExtras({ axis: n.axis || null }));
await doc.transform(weld());
await new NodeIO().registerExtensions(ALL_EXTENSIONS).write(OUT, doc);
console.log('g120tp_pit.glb', (fs.statSync(OUT).size / 1e6).toFixed(2), 'MB', tris, 'tris', nodes.length, 'nodes');
