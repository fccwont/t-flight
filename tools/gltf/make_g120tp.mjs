// Grob G 120TP-A exterior -> assets/models/g120tp.glb. Own model: every surface is generated here from the lofts in
// g120tp/shape.mjs (type-certificate dimensions + photographs). Textures and paint schemes: g120tp/paint.py (run here).
// Usage (repo root): node tools/gltf/make_g120tp.mjs [--notex]
// Station frame: x right, y up from the parked ground line, z aft from the spinner tip. Moving parts are nodes at their
// hinge with extras { axis }; sim/aircraft/g120tp/G120TPAircraft.js drives them. Lifting-surface and gear construction
// follows make_sf50.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, quantize } from '@gltf-transform/functions';
import sharp from 'sharp';
import { V, clamp, smooth, mix, mesh, vert, surface, append, join, xform, flip, mirrorX, translate, rotate, split, rim, inset, thick, lathe, rod, tube, rbox, boxSdf, boundary } from './g120tp/geom.mjs';
import * as S from './g120tp/shape.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), WORK = path.join(ROOT, '_dbg/g120tpw/tex'), OUT = path.join(ROOT, 'assets/models/g120tp.glb');
fs.mkdirSync(WORK, { recursive: true });
const range = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n), TAU = Math.PI * 2;
const nodes = [], node = (name, prims = [], o = {}) => { const n = { name, prims, pivot: [0, 0, 0], ...o }; nodes.push(n); return n; };
const ext = [], add = (mat, ...ms) => ext.push(...ms.map((m) => [mat, m]));
const pick = (m, f) => { const [a, b] = split(m, f); return { inn: a, out: b }; };
const both = (f) => { f(1, (m) => m); f(-1, mirrorX); };
const two = (m) => join(m, flip(m));
const UL = 8.6; // fuselage texture: u = s / UL, v = phi / 2 pi

// ===== fuselage =====
const sSt = [...range(S.S0, 1.0, 34), ...range(1.03, 4.7, 134), ...range(4.76, S.LEN - 0.001, 60)];
const NN = (s, p) => { const e = 2e-3, s2 = clamp(s, S.S0 + 0.003, S.LEN - 0.003); return V.norm(V.cross(V.sub(S.fus(s2 + e, p), S.fus(s2 - e, p)), V.sub(S.fus(s2, p + e), S.fus(s2, p - e)))); };
let skin = surface(sSt, range(0, TAU, 184), (s, p) => S.fus(s, p), { uv: (s, p) => [s / UL, p / TAU], normal: NN });
// tail: slanted cut under the rudder
const rudCut = (p) => (p[2] - 7.655) * 0.68 + (p[1] - 1.325) * 0.735; // > 0: rudder side
{ const q = pick(skin, (p) => (p[2] < 7.3 ? -1 : rudCut(p) + 0.006)); skin = q.inn; add('dark', two(surface([0, 1], range(-1, 1, 6), (t, k) => { const s = mix(7.66, 8.0, t), Y = 1.325 - (s - 7.655) * 0.925 - 0.012; return [k * S.fusX(s, Y), Y, s]; }))); }
// air intake under the spinner: raked lip
const lipF = (p) => (p[2] > 0.9 || p[1] > 1.2 ? 1 : p[2] - (S.S0 + Math.max(0, 1.128 - p[1]) * 1.22) - 0.06 * Math.max(0, Math.abs(p[0]) - 0.08));
{ const q = pick(skin, lipF); skin = q.out;
  const lipAt = (p) => { let a = S.S0, b = 0.9; for (let k = 0; k < 40; k++) { const m = (a + b) / 2; if (lipF(S.fus(m, p)) < 0) a = m; else b = m; } return (a + b) / 2; };
  const lp = range(Math.PI * 0.5, Math.PI * 1.5, 90).map((p) => [p, lipAt(p)]).filter(([p, s0]) => s0 > S.S0 + 0.002 && s0 < 0.89);
  const lt = tube(lp.map(([p, s0]) => V.sub(S.fus(s0, p), V.mul(NN(s0, p), 0.009))), 0.0098, 12, 2, { up: [0.02, 0.2, 1] }); lt.U = lt.P.map((q) => [Math.max(q[2], 0.47) / UL, 0.5]); add('paint', lt);
  const inner = (s, p) => { const q0 = S.fus(s, p), n = NN(s, p); return V.sub(q0, V.mul(n, 0.018 + 0.05 * smooth(0.6, 1.0, s))); };
  add('duct', pick(surface(range(0.46, 1.05, 18), range(Math.PI * 0.45, Math.PI * 1.55, 40), inner, { flip: true }), (p) => (p[1] > 1.2 ? 1 : 0.004 - lipF(p))).inn);
  add('black', two(surface([0, 1], range(0, TAU, 40), (t, p) => { const c = inner(1.0, p); return [c[0] * t, 1.1 + (c[1] - 1.1) * t, 1.0]; }, { normal: () => [0, 0, -1] }))); // end of the duct (both sides: one way round it was invisible from the front)
  add('dark', lathe([[0, 0.02], [0, 0.182], [0.02, 0.186]], [0, 1.3, 0.462], [0, 0, 1], 48)); // gearbox bulkhead behind the spinner
}
// exhaust stubs: centre line and half axes; the belly skin inside the outlets is cut away
const EXC = (t) => [0.232 + 0.012 * t, mix(0.872, 0.715, smooth(0, 0.75, t)), mix(1.0, 1.72, t)], EXX = (t) => 0.105 * Math.pow(Math.sin((clamp(0.06 + t * 1.15, 0, 1) * Math.PI) / 2), 0.8), EXY = (t) => 0.082 * Math.pow(Math.sin((clamp(0.05 + t * 0.95, 0, 1) * Math.PI) / 2), 0.9);
skin = pick(skin, (p) => { const t = (p[2] - 1.0) / 0.72; if (t < 0.55 || t > 1.25 || p[1] > 1) return 1; const u = Math.min(t, 1), c = EXC(u); return Math.max(Math.hypot((Math.abs(p[0]) - c[0]) / (EXX(u) * 0.95), (p[1] - c[1]) / (EXY(u) * 0.95)) - 1, (t - 1.0) * 4, (0.62 - t) * 4); }).out;
// gear openings
const NG = { s0: 1.43, s1: 2.53, w: 0.122 }, MG = { s0: 2.95, s1: 3.36, x0: 0.6, x1: 1.15, cx: 0.447, cs: 3.262, r: 0.213 };
const wingLowY = (x, s) => { const f = S.wing(Math.abs(x)), c = (s - f.o[2]) / f.c; return c <= 0.002 || c >= 0.998 ? 9 : S.secPt(f, c, S.hL(f, c))[1]; };
const gap = 0.0025, nBox = (p, g = 0) => (p[1] > 1.0 || p[2] > 2.8 ? 1 : boxSdf(p[2], Math.abs(p[0]), (NG.s0 + NG.s1) / 2, 0, (NG.s1 - NG.s0) / 2 - g, NG.w - g, 0.03));
const circ = (p) => Math.hypot(Math.abs(p[0]) - MG.cx, p[2] - MG.cs) - MG.r, legRect = (p, g = 0) => boxSdf(p[2], Math.abs(p[0]), (MG.s0 + MG.s1) / 2, (MG.x0 + MG.x1) / 2, (MG.s1 - MG.s0) / 2 - g, (MG.x1 - MG.x0) / 2 - g, 0.03);
const mainBox = (p) => Math.min(circ(p), legRect(p));
let r1 = pick(skin, (p) => nBox(p)); skin = r1.out; const noseOpen = r1.inn, noseDoor = pick(r1.inn, (p) => nBox(p, gap)).inn;
r1 = pick(skin, (p) => (p[1] > 0.95 || p[2] < 2.7 || p[2] > 3.8 ? 1 : mainBox(p))); skin = r1.out;
const wellFus = split(r1.inn, (p) => p[1] - wingLowY(p[0], p[2]))[0];
// sliding canopy, windshield
const cnp = pick(skin, (p) => (p[2] < 2.5 || p[2] > 4.8 ? 1 : S.canF(p))), canSkin = pick(cnp.inn, (p) => S.canF(p) + 0.005).inn; skin = cnp.out;
const SEAL = 0.012;
{ const g = pick(skin, S.winF); skin = g.out; const q = pick(skin, (p) => S.winF(p) - SEAL); skin = q.out; add('seal', q.inn, rim(g.inn, 0.016)); add('glass', inset(g.inn, 0.004)); }
{ const f = skin; add('paint', f); const e = (p) => Math.abs(S.canF(p)) < 0.004 && p[2] > 2.6 && p[2] < 4.7; add('seal', rim(f, 0.03, e)); }
{ // canopy: outer skin, inner lining, glass
  const g = pick(canSkin, S.winF), q = pick(g.out, (p) => S.winF(p) - SEAL), full = g.out, ln = join(flip(inset(full, 0.028)), rim(full, 0.028));
  const lip = (p) => [p[0], p[1], p[2]]; void lip;
  const rail = []; both((sg, M) => { rail.push(['dark', M(rbox([0.018, 0.02, 1.1], [S.fusX(3.4, 1.262) - 0.045, 1.262, 3.4], 0.004))]); });
  const hd = []; both((sg, M) => { const Y = 1.285, s = 3.86, x = S.fusX(s, Y); hd.push(['white', M(tube([[x - 0.002, Y, s - 0.1], [x + 0.016, Y, s - 0.06], [x + 0.016, Y - 0.002, s + 0.05], [x - 0.004, Y - 0.004, s + 0.1]], 0.009, 10, 6))]); });
  const spine = S.fus(3.0, 0); // jettison marking is paint; the grab handle sits inside
  void spine;
  node('canopy', [['paint', q.out], ['seal', join(q.inn, rim(g.inn, 0.016))], ['glass', inset(g.inn, 0.004)], ['lining', ln], ...rail, ...hd], { axis: [0, 0, 1] });
}

// ===== lifting surfaces =====
const CX = (n, a = 0, b = 1) => range(0, 1, n).map((t) => a + (b - a) * (1 - Math.cos((t * Math.PI) / 2)));
const lifting = (fr, uvf) => {
  const skinU = (y0, y1, ny, xa, xb, up, nx = 26) => surface(range(y0, y1, ny), CX(nx, xa, xb).map(Math.sqrt), (y, r) => { const x = r * r, f = fr(y); return S.secPt(f, x, up === r >= 0 ? S.hU(f, x) : S.hL(f, x)); }, { flip: up, uv: (y, r) => uvf(y, r * r, up), x: (y, r) => r * r, eps: 5e-4 });
  const cap = (y, xa, xb, hu, hl, out) => { const f = fr(y), m = mesh(), n = V.norm(V.mul(V.cross(f.n, [0, 0, 1]), out ? 1 : -1)); const xs = CX(16, xa, xb); xs.forEach((x) => { vert(m, S.secPt(f, x, hu(f, x)), n, uvf(y, x, true)); vert(m, S.secPt(f, x, hl(f, x)), n, uvf(y, x, false)); }); for (let i = 0; i < xs.length - 1; i++) { const a = i * 2; m.I.push(a, a + 1, a + 3, a, a + 3, a + 2); }
    let s = 0; for (let i = 0; i < m.I.length; i += 3) s += V.dot(V.cross(V.sub(m.P[m.I[i + 1]], m.P[m.I[i]]), V.sub(m.P[m.I[i + 2]], m.P[m.I[i]])), n); return s < 0 ? flip(xform(m, (p) => p, (v) => V.mul(v, -1))) : m; };
  const te = (y0, y1, ny, hu, hl) => surface(range(y0, y1, ny), [0, 1], (y, t) => { const f = fr(y); return S.secPt(f, 1, mix(hl(f, 1), hu(f, 1), t)); }, { uv: (y) => uvf(y, 1, true), flip: true });
  const full = (y0, y1, ny, tip = false, root = false, xa = 0, xb = 1) => join(skinU(y0, y1, ny, xa, xb, true), skinU(y0, y1, ny, xa, xb, false), tip ? cap(y1, xa, xb, S.hU, S.hL, true) : mesh(), root ? cap(y0, xa, xb, S.hU, S.hL, false) : mesh(), xb === 1 ? te(y0, y1, ny, S.hU, S.hL) : mesh());
  const fixed = (y0, y1, ny, xl, xu) => ({ skin: join(skinU(y0, y1, ny, 0, xu, true), skinU(y0, y1, ny, 0, xl, false)), cove: surface(range(y0, y1, ny), range(0, 1, 6), (y, t) => { const f = fr(y), x = mix(xl, xu, t * t) - 0.02 * Math.sin(t * Math.PI), h = mix(S.hL(f, xl), S.hU(f, xu) - 0.004, Math.sin((t * Math.PI) / 2)); return S.secPt(f, t === 0 ? xl : x, h); }, { flip: true, uv: (y) => uvf(y, xl, false) }) });
  // moving part from x0 aft; sym: round symmetric nose (tail surfaces), else a nose faired into the upper skin by x1 (flap / aileron)
  const moving = (y0, y1, ny, x0, x1, sym = false) => {
    const k = (x, w) => { const t = clamp((x - x0) / w, 0, 1); return Math.sqrt(1 - (1 - t) ** 2); };
    const hu = sym ? (f, x) => S.hU(f, x) * k(x, 0.03) : (f, x) => { const t = clamp((x - x0) / (x1 - x0), 0, 1), lo = S.hL(f, x); return lo + (S.hU(f, x) - lo) * (0.38 + 0.62 * k(x, x1 - x0) * (0.94 + 0.06 * t)) - (1 - t) * 0.004; };
    const hl = sym ? (f, x) => S.hL(f, x) * k(x, 0.03) : (f, x) => S.hL(f, x) + (S.hU(f, x) - S.hL(f, x)) * 0.38 * (1 - k(x, 0.27 * (1 - x0)));
    const X = (r) => x0 + (1 - x0) * Math.pow(Math.max(0, r), 1.8), sk = (up) => surface(range(y0, y1, ny), range(0, 1, 20), (y, r) => { const x = X(r), f = fr(y); return S.secPt(f, x, up ? hu(f, x) : hl(f, x)); }, { flip: up, uv: (y, r) => uvf(y, X(r), up), eps: 5e-4, x: (y, r) => X(r) });
    return join(sk(true), sk(false), cap(y0, x0, 1, hu, hl, false), cap(y1, x0, 1, hu, hl, true), te(y0, y1, ny, hu, hl));
  };
  return { skinU, cap, full, fixed, moving };
};
const uvW = (y, x, up) => { const f = S.wing(y); return [y / 5.4, (up ? 0.25 : 0.75) + ((f.o[2] + x * f.c - 3.2) / 2.5) * 0.49]; };
const uvT = (y, x, up) => { const f = S.tail(y); return [y / 2, (up ? 0.1 : 0.3) + ((f.o[2] + x * f.c - 7.0) / 1.35) * 0.19]; };
const uvF = (Y, x, up) => { const f = S.fin(Y); return [(f.o[2] + x * f.c - 5.9) / 2.6, (up ? 0.4 : 0.7) + 0.005 + ((2.66 - Y) / 1.7) * 0.29]; }; // up = left (port) side
const W = lifting(S.wing, uvW), T = lifting(S.tail, uvT), Fn = lifting(S.fin, uvF);
const hinge = (fr, y0, y1, x, h) => { const a = S.secPt(fr(y0), x, h(fr(y0), x)), b = S.secPt(fr(y1), x, h(fr(y1), x)); return { a, d: V.norm(V.sub(b, a)) }; };
const wick = (p, d = [0, 0, 0.1]) => ['dark', rod(p, V.add(p, d), 0.0022, 0.0008, 6)];
const FL = { y0: 0.72, y1: 3.06, x: 0.73, xu: 0.80 }, AL = { y0: 3.075, y1: 4.62, x: 0.755, xu: 0.775 };
let mainPiece;
{
  const f1 = W.fixed(FL.y0 - 0.006, FL.y1, 34, FL.x, FL.xu), f2 = W.fixed(FL.y1, AL.y1 + 0.01, 18, AL.x - 0.004, AL.xu), root = pick(W.full(0.3, FL.y0 - 0.006, 40), (p) => S.fusX(p[2], p[1]) - 0.02 - p[0]).inn, tip = W.full(AL.y1 + 0.01, S.SPAN, 40, true, true);
  add('wing', ...[W.cap(FL.y0 - 0.006, FL.x, 1, S.hU, S.hL, true)].flatMap((m) => [m, mirrorX(m)]));
  let skinW = join(f1.skin, f2.skin, root, tip);
  const op = pick(skinW, (p, n) => (n[1] > 0.2 || p[1] > 0.95 || p[0] > 1.4 ? 1 : mainBox(p))), wellW = split(op.inn, (p) => p[1] - S.fusBelow(p[2], p[0]))[0];
  skinW = op.out; const rightHalf = (m) => split(m, (p) => -p[0])[0];
  mainPiece = join(rightHalf(wellFus), wellW);
  // light bay in the tip leading edge
  const eye = (p, k = 1) => { const f = S.wing(clamp(p[0] / Math.cos(0.05), 4, 5.1)); return Math.hypot((p[0] - 4.70) / (0.135 * k), (p[2] - (f.o[2] + 0.035)) / (0.082 * k), (p[1] - f.o[1]) / 0.2) - 1; };
  const lens = pick(skinW, (p) => (p[0] < 4.4 || p[0] > 5 ? 1 : eye(p))), bez = pick(lens.out, (p) => (p[0] < 4.4 || p[0] > 5 ? 1 : eye(p, 1.1)));
  both((sg, M) => {
    const sx = (v) => [sg * v[0], v[1], v[2]], ax = (d) => (sg > 0 ? d : V.mul(sx(d), -1)), R = sg > 0 ? 'R' : 'L';
    add('wing', M(bez.out)); add('dark', M(bez.inn), M(two(join(f1.cove, f2.cove)))); add('lensW', M(lens.inn)); add('bay', M(inset(lens.inn, 0.03)), M(rim(lens.inn, 0.03)));
    { const o = S.wing(4.62).o, L = [4.63, o[1], o[2] + 0.045]; add('chrome', M(lathe([[0.03, 0.006], [0.012, 0.024], [0, 0.03]], L, [0, 0, -1], 24))); add('lens', M(lathe([[0.004, 0.027], [0.009, 0.02], [0.011, 0]], V.sub(L, [0, 0, 0]), [0, 0, -1], 24)));
      const B = [4.755, S.wing(4.76).o[1] + 0.003, S.wing(4.76).o[2] + 0.036]; add(sg > 0 ? 'navG' : 'navR', M(lathe([[-0.02, 0.014], [0, 0.014], [0.012, 0.01], [0.017, 0]], B, V.norm([0.5, 0, -1]), 18))); }
    const h = hinge(S.wing, FL.y0, FL.y1, 0.735, (f, x) => S.hL(f, x) - 0.045), bra = [];
    // hinge brackets under flap and aileron: thin swept plates
    const plate = (u, x0, x1, d, tk = 0.007) => { const f = S.wing(u), A = S.secPt(f, x0, S.hL(f, x0) + 0.01), B = S.secPt(f, x1, S.hL(f, x1) + 0.01), C = [A[0], Math.min(A[1], B[1]) - d, mix(A[2], B[2], 0.72)], D2 = [A[0], C[1], C[2] - 0.05]; const m = mesh(); for (const s of [1, -1]) { const o = [A, B, C, D2].map((p) => vert(m, [p[0] + s * tk, p[1], p[2]], [s, 0, 0], uvW(u, 0.6, false))); m.I.push(...(s > 0 ? [o[0], o[2], o[1], o[0], o[3], o[2]] : [o[0], o[1], o[2], o[0], o[2], o[3]])); }
      const P = [A, B, C, D2]; for (let i = 0; i < 4; i++) { const a = P[i], b = P[(i + 1) % 4], n = V.norm(V.cross([1, 0, 0], V.sub(b, a))), k = [vert(m, [a[0] + tk, a[1], a[2]], n, uvW(u, 0.6, false)), vert(m, [b[0] + tk, b[1], b[2]], n, uvW(u, 0.6, false)), vert(m, [b[0] - tk, b[1], b[2]], n, uvW(u, 0.6, false)), vert(m, [a[0] - tk, a[1], a[2]], n, uvW(u, 0.6, false))]; m.I.push(k[0], k[1], k[2], k[0], k[2], k[3], k[0], k[2], k[1], k[0], k[3], k[2]); } return m; };
    for (const u of [0.95, 1.95, 2.92]) add('wing', M(plate(u, 0.56, 0.79, 0.07)));
    for (const u of [3.4, 4.3]) add('wing', M(plate(u, 0.63, 0.80, 0.045)));
    void bra;
    node('flap' + R, [['wing', M(W.moving(FL.y0, FL.y1 - 0.006, 28, FL.x + 0.004, FL.xu + 0.05))]], { pivot: sx(h.a), axis: ax(h.d) });
    const ha = hinge(S.wing, AL.y0, AL.y1, 0.775, (f, x) => (S.hU(f, x) + S.hL(f, x)) / 2);
    node('aileron' + R, [['wing', M(W.moving(AL.y0, AL.y1, 18, AL.x + 0.004, AL.xu + 0.03))], ...[3.9, 4.55].map((u) => { const q = wick(S.secPt(S.wing(u), 0.995, 0)); return [q[0], M(q[1])]; })], { pivot: sx(ha.a), axis: ax(ha.d) });
    for (const t of [0.35, 0.98]) add('dark', M(wick(S.secPt(S.wing(S.U0 + (S.SPAN - S.U0) * t), 0.99, 0))[1]));
  });
  // pitot boom under the left wing
  { const u = 3.05, f = S.wing(u), a = S.secPt(f, 0.12, S.hL(f, 0.12)), e = [-a[0], a[1] - 0.13, a[2] - 0.02]; add('wing', xform(surface(range(0, 1, 8), range(0, TAU, 16), (t, k) => [-a[0] + 0.007 * Math.sin(k), a[1] + 0.01 - 0.145 * t, a[2] + mix(0.05, 0, t) + mix(0.05, 0.028, t) * Math.cos(k)], { flip: true, uv: () => uvW(3, 0.3, false) }), (p) => p)); add('metal', rod(V.add(e, [0, 0, 0.05]), V.add(e, [0, 0, -0.2]), 0.011, 0.009, 14), rod(V.add(e, [0, 0, -0.2]), V.add(e, [0, 0, -0.42]), 0.007, 0.0055, 12)); }
}
{ // wing / fuselage fairing, tangent to the wing upper skin and the fuselage side
  const top = (y, s) => { const f = S.wing(y); let c = (s - f.o[2]) / f.c; for (let k = 0; k < 4; k++) c += (s - S.secPt(f, c, S.hU(f, c))[2]) / f.c; c = clamp(c, 0.0005, 0.999); return S.secPt(f, c, S.hU(f, c)); };
  const s0 = 2.24, s1 = 4.24, e = (s) => { const a = clamp((s - s0) / 0.9, 0, 1), b = clamp((s1 - s) / 1.1, 0, 1); return a * a * (3 - 2 * a) * b * b * (3 - 2 * b); };
  const yMax = (s) => { let y = 0.5; while (y < 1.3) { const f = S.wing(y + 0.01); if (f.o[2] + 0.012 * f.c > s || f.o[2] + 0.985 * f.c < s) break; y += 0.01; } return y; };
  const T0 = new Map(), Q = (k) => T0.get(k) ?? (T0.set(k, yMax(k / 200)), T0.get(k)), ym = (s) => { const k = Math.floor(s * 200); return mix(Q(k), Q(k + 1), s * 200 - k); };
  const fil = (s, t) => {
    const q = Math.max(0.004, e(s)), w0 = S.fusX(s, 0.95), yA = Math.min(w0 + 0.05 + 0.30 * q, ym(s)), A = top(yA, s), A1 = top(yA - 0.03, s), YB = top(Math.min(w0, ym(s)), s)[1] + 0.03 + 0.15 * q, B = [S.fusX(s, YB), YB, s], B1 = [S.fusX(s, YB - 0.03), YB - 0.03, s];
    const ta = V.norm(V.sub(A1, A)), tb = V.norm(V.sub(B1, B)), la = 0.6 * Math.abs(A[0] - B[0]), lb = 0.6 * Math.abs(B[1] - A[1]), P1 = V.add(A, V.mul(ta, la)), P2 = V.add(B, V.mul(tb, lb)), u = 1 - t;
    return [0, 1, 2].map((k) => u * u * u * A[k] + 3 * u * u * t * P1[k] + 3 * u * t * t * P2[k] + t * t * t * B[k]);
  };
  const m = surface(range(s0, s1, 80), range(0, 1, 16), fil, { uv: (s, t) => { const p = fil(s, 1), y = S.yMid(s); return [s / UL, (Math.atan2(p[0], p[1] - y) + (1 - t) * 0.12) / TAU]; }, eps: 6e-4 });
  let up = 0; for (const n of m.N) up += n[1]; const g = up < 0 ? flip(m) : m;
  add('paint', g); const l = mirrorX(g); l.U = g.U.map(([u, v]) => [u, 1 - v]); add('paint', l);
}
// horizontal tail, elevators, trim tab
const EL = { y0: 0.13, y1: 1.56, x: 0.62, xu: 0.63 }, TB = { y0: 0.3, y1: 0.95, x: 0.86 };
both((sg, M) => {
  const f = T.fixed(EL.y0 - 0.03, EL.y1 + 0.008, 20, EL.x, EL.xu), sx = (v) => [sg * v[0], v[1], v[2]], ax = (d) => (sg > 0 ? d : V.mul(sx(d), -1)), R = sg > 0 ? 'R' : 'L';
  add('tail', M(join(f.skin, T.full(EL.y1 + 0.008, S.TAIL.L, 14, true, true)))); add('dark', M(two(f.cove)));
  const h = hinge(S.tail, EL.y0, EL.y1, 0.65, () => 0), mv = T.moving(EL.y0, EL.y1, 26, EL.x + 0.004, 0.7, true), w = [0.7, 1.45].map((y) => { const q = wick(S.secPt(S.tail(y), 0.995, 0)); return [q[0], M(q[1])]; });
  let body = mv;
  if (sg < 0) { const t = pick(mv, (p, n, u, x) => boxSdf(p[0], (p[2] - S.tail(p[0]).o[2]) / S.tail(p[0]).c, (TB.y0 + TB.y1) / 2, TB.x + 0.1, (TB.y1 - TB.y0) / 2, 0.1, 0)); body = t.out;
    const ht = hinge(S.tail, TB.y0, TB.y1, TB.x, () => 0), tb = pick(mv, (p) => boxSdf(p[0], (p[2] - S.tail(p[0]).o[2]) / S.tail(p[0]).c, (TB.y0 + TB.y1) / 2, TB.x + 0.105, (TB.y1 - TB.y0) / 2 - 0.004, 0.1, 0)).inn;
    node('trimTab', [['tail', xform(M(tb), (p) => V.sub(p, sx(ht.a)))], ['metal', M(xform(rod([0.6, S.TAIL.Y - 0.025, 7.15], [0.6, S.TAIL.Y - 0.03, S.secPt(S.tail(0.6), 0.88, 0)[2]], 0.004, 0.004, 8), (p) => V.sub(p, ht.a)))]], { pivot: V.sub(sx(ht.a), sx(h.a)), axis: ax(ht.d), parent: 'elevatorL', rel: 1 }); }
  node('elevator' + R, [['tail', M(body)], ...w], { pivot: sx(h.a), axis: ax(h.d) });
  { const o = S.tail(1.76), p = [1.79, S.TAIL.Y, o.o[2] + 0.06]; add('lens', M(lathe([[-0.05, 0.012], [0, 0.015], [0.03, 0.011], [0.04, 0]], p, V.norm([1, 0, 0.35]), 16))); }
  // small support strut fairing under the root (elevator lever)
  add('paint', M((() => { const m = tube([[0.10, 1.2, 7.02], [0.16, 1.27, 7.1], [0.26, 1.325, 7.2]], 0.016, 10, 5); m.U = m.P.map(() => [7 / UL, 0.33]); return m; })()));
});
{ // fin with dorsal fillet, rudder with horn balance
  const xh = (Y, d = 0) => { const f = S.fin(Y); return (S.fHI(Y) + d - f.o[2]) / f.c; };
  const sk = (up, Ya, Yb, n, xa, xb) => surface(range(Ya, Yb, n), range(0, 1, 26), (Y, r) => { const f = S.fin(Y), x = mix(xa(Y), xb(Y), r * r); return S.secPt(f, x, up ? S.hU(f, x) : S.hL(f, x)); }, { flip: up, uv: (Y, r) => uvF(Y, mix(xa(Y), xb(Y), r * r), up), eps: 6e-4 });
  const z = () => 0, one = () => 1, H = S.FIN.horn, horn = (Y) => xh(Y, -0.17);
  const capF = (Y, a, b, up) => { const m = mesh(), f = S.fin(Y), n = [0, up ? 1 : -1, 0]; for (const t of range(0, 1, 14)) { const x = mix(a, b, t * t); vert(m, S.secPt(f, x, S.hU(f, x)), n, uvF(Y, x, true)); vert(m, S.secPt(f, x, S.hL(f, x)), n, uvF(Y, x, true)); } for (let i = 0; i < 14; i++) m.I.push(...(up ? [2 * i, 2 * i + 2, 2 * i + 1, 2 * i + 1, 2 * i + 2, 2 * i + 3] : [2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2])); return join(m, flip(m)); };
  add('tail', sk(true, 1.3, H, 44, z, (Y) => xh(Y, -0.006)), sk(false, 1.3, H, 44, z, (Y) => xh(Y, -0.006)), sk(true, H, S.FIN.Y1, 12, z, (Y) => horn(Y) - 0.01), sk(false, H, S.FIN.Y1, 12, z, (Y) => horn(Y) - 0.01), capF(S.FIN.Y1, 0, horn(S.FIN.Y1) - 0.01, true), capF(H, horn(H) - 0.01, xh(H, -0.006), true));
  add('dark', two(surface(range(1.3, H, 20), range(0, 1, 6), (Y, t) => { const f = S.fin(Y), x = xh(Y, -0.006) - 0.02 * Math.sin(t * Math.PI); return S.secPt(f, x, mix(S.hU(f, x), S.hL(f, x), t)); })));
  const X0 = (Y) => xh(Y, 0.0), nose = (Y, x) => { const f = S.fin(Y), w = 0.035 / f.c, t = clamp((x - X0(Y)) / w, 0, 1); return Math.sqrt(1 - (1 - t) ** 2); };
  const rs = (up) => surface(range(0.99, H - 0.006, 44), range(0, 1, 24), (Y, r) => { const f = S.fin(Math.max(Y, 1.0)), x = mix(X0(Y), 1, Math.pow(Math.max(0, r), 1.7)); return S.secPt({ ...f, o: [0, Y, f.o[2]] }, x, (up ? S.hU(f, x) : S.hL(f, x)) * nose(Y, x)); }, { flip: up, uv: (Y, r) => uvF(Y, mix(X0(Y), 1, Math.pow(Math.max(0, r), 1.7)), up), eps: 6e-4 });
  const te = surface(range(1.0, S.FIN.Y1, 30), [0, 1], (Y, t) => { const f = S.fin(Y); return S.secPt(f, 1, mix(S.hL(f, 1), S.hU(f, 1), t)); }, { flip: true, uv: (Y) => uvF(Y, 1, true) });
  let rud = join(rs(true), rs(false)); rud = split(xform(rud, (p) => p), (p) => -(rudCut(p) - 0.006))[0];
  const bot = surface([0, 1], range(-1, 1, 4), (t, k) => { const s = mix(7.665, 8.02, t), Y = 1.325 - (s - 7.655) * 0.925 + 0.01, f = S.fin(Math.max(1, Y)), x = clamp((s - f.o[2]) / f.c, 0, 1); return [k * S.hU(f, x) * f.c, Y, s]; }, { uv: () => uvF(1.05, 0.98, true) });
  const a = [0, 1.34, S.fHI(1.34) + 0.03], b = [0, 2.42, S.fHI(2.42) + 0.03];
  node('rudder', [['tail', join(rud, two(bot), split(te, (p) => 0.006 - rudCut(p))[0], sk(true, H + 0.004, S.FIN.Y1, 12, horn, one), sk(false, H + 0.004, S.FIN.Y1, 12, horn, one), capF(S.FIN.Y1, horn(S.FIN.Y1), 1, true), capF(H + 0.004, horn(H + 0.004), 1, false))], ...[1.7, 2.58].map((Y) => wick(S.secPt(S.fin(Y), 0.995, 0)))], { pivot: a, axis: V.norm(V.sub(b, a)) });
  // front face of the horn gap
  add('dark', two(surface(range(H, S.FIN.Y1 - 0.01, 6), [0, 1], (Y, t) => { const f = S.fin(Y), x = horn(Y) - 0.011; return S.secPt(f, x, mix(S.hU(f, x), S.hL(f, x), t)); })));
  // fin-top antenna, VOR blades on the fin sides
  add('white', rbox([0.03, 0.022, 0.13], [0, S.FIN.Y1 + 0.006, 7.84], 0.01)); both((sg, M) => { const f = S.fin(2.04), x = S.secPt(f, 0.35, S.hL(f, 0.35)); add('white', M(xform(rbox([0.05, 0.008, 0.2], [0, 0, 0], 0.003), (p) => [Math.abs(x[0]) + p[0] + 0.02, x[1] + p[1], x[2] + p[2] * (1 - p[0] * 4)]))); });
}
{ // ventral keel: V section below the rear fuselage
  const Yk = (s) => (s < 6.55 ? mix(S.yBot(5.0) + 0.004, 0.647, Math.pow(clamp((s - 5.0) / 1.55, 0, 1), 1.12)) : mix(0.647, 0.985, clamp((s - 6.55) / 1.46, 0, 1))), r = 0.011;
  const kf = (s, t) => { const Yt = S.yBot(s) + 0.055 + 0.05 * smooth(5.0, 6.2, s), xt = S.fusX(s, Yt), k = Math.min(Yk(s), Yt - 0.02), a = Math.abs(t), sg = Math.sign(t) || 1; if (a < 0.12) { const q = (a / 0.12) * (Math.PI / 2); return [sg * r * Math.sin(q), k + r - r * Math.cos(q), s]; } const q = (a - 0.12) / 0.88; return [sg * mix(r, xt, q * (0.82 + 0.18 * q)), mix(k + r, Yt, q), s]; };
  const uv = (s, t) => { const p = kf(s, t); return [s / UL, (Math.PI - Math.sign(t || 1) * Math.atan2(Math.abs(p[0]) + 0.0, S.yMid(s) - Math.max(p[1], S.yBot(s) + 0.01)) * 1.0) / TAU]; };
  const m = surface(range(5.0, 8.005, 70), [...range(-1, -0.12, 10), ...range(-0.09, 0.09, 6), ...range(0.12, 1, 10)], kf, { uv, eps: 5e-4 }); let d = 0; for (let i = 0; i < m.P.length; i++) d += m.N[i][0] * m.P[i][0]; { const cutK = (g) => pick(g, (p) => rudCut(p) + 0.006).inn; add('paint', cutK(d < 0 ? flip(xform(m, (p) => p, (n) => n)) : m)); }
  const e = kf(8.005, 1); void e; const cp = mesh(); for (const t of range(-1, 1, 24)) { const p = kf(8.005, t); vert(cp, p, [0, 0, 1], uv(8.0, t)); vert(cp, [0, kf(8.005, 1)[1], 8.005], [0, 0, 1], uv(8.0, t)); } for (let i = 0; i < 24; i++) cp.I.push(2 * i, 2 * i + 2, 2 * i + 1); add('paint', pick(two(cp), (p) => rudCut(p) + 0.006).inn);
  add('dark', lathe([[-0.02, 0.012], [0, 0.014], [0.02, 0.012]], [0, 0.655, 6.55], [1, 0, 0], 14));
}

// ===== spinner + five-blade propeller =====
const PROP = { Y: 1.3, s: 0.335, r: 1.05 };
{
  const O = [0, 0, 0], sp = lathe([...range(0, 1, 26).map((t) => [-0.335 + 0.42 * t, 0.172 * Math.pow(Math.sin((Math.min(1, t * 1.06) * Math.PI) / 2), 0.80)]), [0.105, 0.17], [0.108, 0.15], [0.108, 0]], O, [0, 0, 1], 64, { crease: 0.7 });
  sp.U = sp.P.map((p) => [clamp((p[2] + 0.335) / UL * 0.6, 0.0005, 0.031), 0.06]);
  const bl = (t, a) => { // t: radius fraction, a: around the section (0 = leading edge)
    t = clamp(t, 0, 1);
    const R = mix(0.125, PROP.r, t), root = smooth(0.16, 0.0, t), ch = mix(mix(0.105, 0.186, smooth(0, 0.42, t)), 0.098, Math.pow(clamp((t - 0.42) / 0.58, 0, 1), 1.5)) * (1 - 0.42 * root) * Math.sqrt(1 - clamp((t - 0.985) / 0.018, 0, 1) ** 2 * 0.5), be = mix(0.98, 0.35, Math.pow(t, 0.62)), th0 = mix(mix(0.2, 0.09, smooth(0.05, 0.4, t)), 0.05, t) * (1 + 1.6 * root) * ch;
    const c = Math.cos(a), x = (c + 1) / 2, cx = (x - 0.62 + 0.0) * ch, cy = th0 * Math.sin(a) * (1 - 0.45 * (1 - x) * (1 - root)) * 0.62 + 0.03 * ch * (1 - (2 * x - 1) ** 2), sw = 0.045 * Math.sin(Math.PI * Math.min(1, t * 1.02)) - 0.055 * t ** 3; // x = 1 at the leading edge
    const e = cx * Math.cos(be) - cy * Math.sin(be) * 0 + sw * Math.cos(be), z = -(cx + sw) * Math.sin(be) - cy * Math.cos(be); return [e + cy * Math.sin(be) * -1, R, z + 0.0]; };
  const b = surface([...range(0, 0.3, 14), ...range(0.33, 0.96, 22), ...range(0.97, 1, 5)], range(0, TAU, 28), bl, { uv: (t, a) => [clamp(t, 0, 1), (a / TAU)], eps: 5e-4 }); let d = 0; for (let i = 0; i < b.P.length; i += 7) d += V.dot(b.N[i], V.sub(b.P[i], [bl(clamp((b.U[i][0]), 0, 1), 0)[0] * 0.5 + bl(clamp(b.U[i][0], 0, 1), Math.PI)[0] * 0.5, b.P[i][1], bl(b.U[i][0], 0)[2] * 0.5 + bl(b.U[i][0], Math.PI)[2] * 0.5]));
  const blade = d < 0 ? flip(b) : b, tipc = surface([0, 1], range(0, TAU, 28), (t, a) => { const p = bl(1, a), q = [(bl(1, 0)[0] + bl(1, Math.PI)[0]) / 2, PROP.r, (bl(1, 0)[2] + bl(1, Math.PI)[2]) / 2]; return V.lerp(q, p, t); }, { normal: () => [0, 1, 0], uv: () => [0.999, 0.3] });
  const all = mesh(), cuff = mesh(); for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU; append(all, rotate(join(blade, two(tipc)), [0, 0, 1], a)); append(cuff, rotate(lathe([[0.1, 0.05], [0.168, 0.05], [0.172, 0.046]], O, [0, 1, 0], 24), [0, 0, 1], a)); }
  node('prop', [['paint', sp], ['blade', all], ['black', cuff]], { pivot: [0, PROP.Y, PROP.s], axis: [0, 0, 1], rel: 1 });
}

// ===== exhausts, belly items, antennas =====
both((sg, M) => {
  const c = EXC, rx = EXX, ry = EXY;
  const sh = (k) => surface(range(0, 1, 26), range(0, TAU, 40), (t, a) => { const o = c(t), rk = 0.17 * t * t * (0.5 + 0.5 * Math.cos(a)); return [o[0] + rx(t) * k * Math.sin(a), o[1] + ry(t) * k * Math.cos(a), o[2] + (t > 0.5 ? rk * (t - 0.5) * 1.2 : 0)]; }, { uv: (t, a) => [t, a / TAU] });
  const o = sh(1), i = sh(0.93); add('exhaust', M(o)); add('black', M(flip(pick(i, (p) => 1.3 - p[2]).inn))); // outlet: dark inside
  add('exhaust', M(two(surface([0, 1], range(0, TAU, 40), (q, a) => { const A = o.P[26 * 41 + Math.round((a / TAU) * 40)], B = i.P[26 * 41 + Math.round((a / TAU) * 40)]; return V.lerp(A, B, q); }, { normal: () => [0, 0, 1] }))));
  add('black', M(two(surface([0, 1], range(0, TAU, 40), (q, a) => { const o1 = c(0.72); return [o1[0] + rx(0.72) * 0.92 * q * Math.sin(a), o1[1] + ry(0.72) * 0.92 * q * Math.cos(a), o1[2]]; }, { normal: () => [0, 0, 1] }))));
  // boarding step (tube) and lower steps behind the wing
  { const Y = S.yBot(4.42), x = 0.36, w = [[x, S.yMid(4.42) - 0.38, 4.42], [x + 0.03, Y - 0.05, 4.47], [x + 0.045, Y - 0.115, 4.55], [x + 0.05, Y - 0.125, 4.62], [x + 0.05, Y - 0.125, 4.78]]; const m = tube(w, 0.018, 12, 7); m.U = m.P.map(() => [4.4 / UL, sg > 0 ? 0.4 : 0.4]); add('white', M(m)); }
});
const bladeAnt = (c, h, ch, sw, up = 1) => surface(range(0, 1, 12), range(0, TAU, 18), (t, a) => { const k = Math.sqrt(Math.max(1e-3, 1 - Math.pow(t, 8))) * (1 - 0.45 * t); return [c[0] + 0.007 * k * Math.sin(a), c[1] + up * h * t, c[2] + sw * t + ch * 0.5 * k * Math.cos(a)]; }, { flip: up > 0 });
for (const [s, h, ch, sw] of [[3.95, 0.11, 0.13, 0.1], [4.55, 0.1, 0.1, 0.03], [4.95, 0.085, 0.13, 0.05]]) add('white', bladeAnt([0, S.yBot(s) + 0.008, s], h, ch, sw, -1));
add('white', bladeAnt([0, S.yTop(0.69) - 0.005, 0.69], 0.055, 0.07, 0.012), lathe([[0, 0.05], [0.006, 0.05], [0.012, 0.04], [0.013, 0]], [0, S.yTop(1.62) - 0.002, 1.62], [0, 1, -0.02], 28));
{ // ELT / antenna fairing on the spine: flat wedge with a raked end
  const st = [...range(4.62, 5.3, 16), 5.32, 5.36, 5.4], h = (s) => (S.yTop(4.62) + 0.006 - 0.012 * (s - 4.62)) - S.yTop(s), k = (s) => (s < 5.3 ? Math.max(0.002, h(s)) : h(s) * clamp((5.4 - s) / 0.1, 0.02, 1));
  const m = surface(st, [-1, -0.98, -0.9, -0.82, ...range(-0.7, 0.7, 6), 0.82, 0.9, 0.98, 1], (s, t) => { const w = 0.085, a = Math.abs(t), q = clamp((1 - a) / 0.16, 0, 1), y0 = S.yMid(s) + (S.yTop(s) - S.yMid(s)) * Math.sqrt(Math.max(0, 1 - (w * t / S.wHalf(s)) ** 2)); return [w * t * (1 - 0.06 * q), Math.max(y0 - 0.002, y0 + k(s) * Math.sqrt(1 - (1 - q) ** 2)), s]; }, { uv: (s, t) => [s / UL, ((t * 0.08) / TAU + 1) % 1] }); m.U = m.P.map((p) => [p[2] / UL, 0.004]); add('paint', m.N[60][1] < 0 ? flip(m) : m);
}
add('beacon', lathe([[0, 0.03], [0.012, 0.03], [0.026, 0.022], [0.034, 0.008], [0.035, 0]], [0, S.yBot(4.2) + 0.004, 4.2], [0, -1, 0], 20));

// ===== landing gear =====
const tyre = (R, Rr, w) => { const a = [], g = 0.004; a.push([-w * 0.36, Rr], [-w * 0.42, Rr + 0.012], [-w * 0.5, mix(Rr, R, 0.42)], [-w * 0.5, mix(Rr, R, 0.6)], [-w * 0.44, mix(Rr, R, 0.85)], [-w * 0.34, R - 0.006]); for (const x of [-0.19, 0, 0.19]) a.push([(x - 0.03) * w, R], [(x - 0.022) * w, R - g], [(x + 0.022) * w, R - g], [(x + 0.03) * w, R]); a.push([w * 0.34, R - 0.006], [w * 0.44, mix(Rr, R, 0.85)], [w * 0.5, mix(Rr, R, 0.6)], [w * 0.5, mix(Rr, R, 0.42)], [w * 0.42, Rr + 0.012], [w * 0.36, Rr]); return a; };
function wheel(R, Rr, w, holes) {
  const X = [1, 0, 0], O = [0, 0, 0], o = [['tyre', lathe(tyre(R, Rr, w), O, X, 56, { crease: 0.7 })]];
  const rimP = (s) => lathe([[s * w * 0.4, Rr + 0.004], [s * w * 0.43, Rr], [s * w * 0.4, Rr - 0.007], [s * w * 0.26, Rr - 0.012], [s * w * 0.2, Rr * 0.8], [s * w * 0.22, Rr * 0.52], [s * w * 0.33, Rr * 0.4], [s * w * 0.36, Rr * 0.33], [s * w * 0.36, 0]], O, X, 48);
  o.push(['rim', join(rimP(1), rimP(-1))]); const hl = mesh(), bl = mesh();
  for (const s of [1, -1]) for (let i = 0; i < holes; i++) { const a = (i / holes) * TAU, r = Rr * 0.66, c = [s * w * 0.212, r * Math.cos(a), r * Math.sin(a)]; append(hl, lathe([[s * 0.003, 0], [s * 0.003, Rr * 0.125]], c, X, 14)); const b = [s * w * 0.27, Rr * 0.47 * Math.cos(a + 0.3), Rr * 0.47 * Math.sin(a + 0.3)]; append(bl, rod(b, V.add(b, [s * 0.012, 0, 0]), 0.006, 0.006, 6)); }
  o.push(['black', hl], ['metal', bl]); return o;
}
const well = (piece, y1) => { const m = mesh(); for (const [a, b] of boundary(piece)) { const A = piece.P[a], B = piece.P[b], n = V.norm(V.cross([0, 1, 0], V.sub(B, A))), k = vert(m, A, n, [0, 0]); vert(m, B, n, [0, 0]); vert(m, [B[0], y1, B[2]], n, [0, 0]); vert(m, [A[0], y1, A[2]], n, [0, 0]); m.I.push(k, k + 1, k + 2, k, k + 2, k + 3); } return two(join(m, xform(piece, (p) => [p[0], y1, p[2]], () => [0, -1, 0]))); };
{ // nose gear: retracts aft; one black heat-shielded door between the exhausts, hinged at its front edge
  const P = [0, 1.0, 1.42], ax = [0, 0.178, 1.475], R = 0.178, dir = V.norm(V.sub([0, 0.42, 1.449], P)), at = (d) => V.add(P, V.mul(dir, d)), lo = (m) => xform(m, (p) => V.sub(p, P));
  // the wheel lies in the tunnel under the centre console: narrower above the skin, lower at the aft end
  add('well', xform(well(noseOpen, 1.11), (p) => { const k = smooth(0.71, 0.78, p[1]) * smooth(1.75, 1.9, p[2]); return [p[0] * (1 - 0.24 * k), p[1] > 1.1 ? 1.11 - 0.2 * smooth(2.34, 2.45, p[2]) : p[1], p[2]]; }));
  node('noseLeg', [['white', lo(rod(at(-0.03), at(0.40), 0.032, 0.032, 24))], ['white', lo(rod(at(0.34), at(0.41), 0.039, 0.039, 24))], ['white', lo(rod(V.add(P, [-0.1, 0, 0]), V.add(P, [0.1, 0, 0]), 0.02, 0.02, 16))], ['metal', lo(rod(at(0.12), V.add(P, [0, -0.02, 0.32]), 0.013, 0.013, 12))]], { pivot: P, axis: [1, 0, 0], rel: 1 });
  const A0 = at(0.38), A1 = at(0.605), lf = (m) => xform(m, (p) => V.sub(p, A0)), fk = [['chrome', lf(rod(A0, A1, 0.022, 0.022, 20))], ['white', lf(rod(V.add(A1, [0, 0.03, 0]), V.add(A1, [0, -0.01, 0]), 0.034, 0.034, 20))]];
  // black composite fork
  fk.push(['forkBlack', lf(rbox([0.18, 0.035, 0.07], V.add(A1, [0, -0.018, 0]), 0.01))]);
  for (const s of [1, -1]) fk.push(['forkBlack', lf((() => { const a = V.add(A1, [s * 0.08, -0.01, 0]), b = V.add(ax, [s * 0.08, -0.02, 0]); return surface(range(0, 1, 8), range(0, TAU, 20), (t, q) => { const c = V.lerp(a, b, t), w = mix(0.038, 0.03, t), e = Math.abs(Math.cos(q)) ** 0.5 * Math.sign(Math.cos(q)), g = Math.abs(Math.sin(q)) ** 0.5 * Math.sign(Math.sin(q)); return [c[0] + 0.009 * g, c[1], c[2] + w * e]; }, { flip: false }); })())]);
  fk.push(['metal', lf(rod(V.add(ax, [-0.1, 0, 0]), V.add(ax, [0.1, 0, 0]), 0.014, 0.014, 14))]);
  const j0 = V.add(at(0.38), [0, 0, -0.034]), j1 = V.add(A1, [0, 0.015, -0.036]), jm = V.add(V.lerp(j0, j1, 0.5), [0, 0, -0.095]);
  fk.push(['white', lf(tube([j0, V.lerp(j0, jm, 0.5), jm], 0.01, 8, 3))], ['white', lf(tube([j1, V.lerp(j1, jm, 0.5), jm], 0.01, 8, 3))]);
  node('noseFork', fk, { pivot: V.sub(A0, P), axis: V.mul(dir, -1), parent: 'noseLeg', rel: 1 });
  node('noseWheel', wheel(R, 0.082, 0.118, 6), { pivot: V.sub(ax, A0), axis: [1, 0, 0], parent: 'noseFork', rel: 1 });
  const H = [0, S.yBot(NG.s0) + 0.01, NG.s0 + 0.01], t = thick(noseDoor, 0.02), l = (m) => xform(m, (p) => V.sub(p, H));
  node('noseDoor', [['heat', l(t.outer)], ['dark', l(t.inner)], ...[1.75, 2.1, 2.45].map((s) => ['metal', l(rod([0.06, S.yBot(s) + 0.02, s], [0.06, S.yBot(s) + 0.09, s - 0.02], 0.005, 0.005, 8))])], { pivot: H, axis: [1, 0, 0], rel: 1 });
}
{ // main gear: trailing link, retracts inboard; wheels stay visible in round wells; outer door fixed to the leg
  const MP = [1.07, 0.80, 3.06], knee = [1.06, 0.33, 3.04], MW = [1.086, 0.19, 3.233], MR = 0.19, m2 = (m) => xform(m, (p) => V.sub(p, MP));
  const legDoor = pick(pick(mainPiece, (p) => legRect(p, gap)).inn, (p) => -(circ(p) - gap)).inn;
  const parts = [['white', m2(rod(V.add(MP, [0, 0, -0.1]), V.add(MP, [0, 0, 0.24]), 0.03, 0.03, 20))], ['white', m2(tube([MP, V.add(V.lerp(MP, knee, 0.5), [0, 0, -0.01]), knee], 0.04, 20, 8, { r2: 0.032, up: [1, 0, 0] }))], ['white', m2(rod(V.add(knee, [-0.05, 0, 0]), V.add(knee, [0.05, 0, 0]), 0.032, 0.032, 20))], ['metal', m2(rod(V.add(MP, [-0.02, -0.26, 0]), V.add(MP, [-0.11, -0.06, 0.02]), 0.014, 0.014, 12))], ['black', m2(tube([V.add(MP, [-0.03, -0.05, 0.05]), V.add(MP, [-0.045, -0.25, 0.04]), V.add(knee, [-0.05, 0.06, 0.05]), V.add(knee, [-0.055, -0.03, 0.08])], 0.006, 8, 6))]];
  const back = (m) => rotate(m, [0, 0, 1], Math.PI / 2, [0, 0, 0]), td = thick(legDoor, 0.01), a2 = (m) => xform(m, (p) => V.sub(p, knee));
  node('mainLegR', [...parts, ['wing', back(m2(td.outer))], ['white', back(m2(td.inner))]], { pivot: MP, axis: [0, 0, 1], rel: 1 });
  const inb = [-0.1, 0, 0], arm = [['white', a2(tube([V.add(knee, [-0.03, 0, 0]), V.add(V.lerp(knee, MW, 0.45), [-0.085, 0.01, 0]), V.add(MW, inb)], 0.026, 16, 7, { r2: 0.026, up: [0, 1, 0] }))], ['metal', a2(rod(V.add(MW, [-0.125, 0, 0]), V.add(MW, [0.065, 0, 0]), 0.017, 0.017, 16))], ['rim', a2(lathe([[0, 0.03], [0, 0.076], [0.026, 0.08], [0.03, 0.03]], V.add(MW, [-0.082, 0, 0]), [1, 0, 0], 32))], ['dark', a2(rbox([0.045, 0.05, 0.08], V.add(MW, [-0.085, 0.07, 0.03]), 0.012))]];
  node('mainArmR', arm, { pivot: V.sub(knee, MP), axis: [1, 0, 0], parent: 'mainLegR', rel: 1 });
  node('mainWheelR', wheel(MR, 0.085, 0.15, 9), { pivot: V.sub(MW, knee), axis: [1, 0, 0], parent: 'mainArmR', rel: 1 });
  const sTop = V.add(MP, [-0.01, -0.09, 0.09]), sBot = V.add(V.lerp(knee, MW, 0.6), [-0.075, 0.03, 0]), L = V.len(V.sub(sBot, sTop));
  node('shockR', [['white', rod([0, 0, 0], [0, 0, L * 0.6], 0.025, 0.025, 20)], ['white', rod([-0.02, 0, 0], [0.02, 0, 0], 0.018, 0.018, 12)]], { pivot: V.sub(sTop, MP), axis: [0, 0, 1], parent: 'mainLegR', aim: 'rodR', rel: 1 });
  node('rodR', [['chrome', rod([0, 0, 0], [0, 0, L * 0.62], 0.016, 0.016, 16)], ['white', rod([-0.02, 0, 0], [0.02, 0, 0], 0.018, 0.018, 12)]], { pivot: V.sub(sBot, knee), axis: [0, 0, 1], parent: 'mainArmR', aim: 'shockR', rel: 1 });
  { const Y1 = 0.885, m = mesh(), low = (x, s) => Math.min(wingLowY(x, s), S.fusBelow(s, x), 0.88), wall = (P, inside) => { for (let i = 0; i < P.length; i++) { const [a, b] = [P[i], P[(i + 1) % P.length]], c = [(a[0] + b[0]) / 2, 0.8, (a[1] + b[1]) / 2]; if (inside(c)) continue; const n = V.norm([b[1] - a[1], 0, a[0] - b[0]]), k = vert(m, [a[0], low(...a), a[1]], n, [0, 0]); vert(m, [b[0], low(...b), b[1]], n, [0, 0]); vert(m, [b[0], Y1, b[1]], n, [0, 0]); vert(m, [a[0], Y1, a[1]], n, [0, 0]); m.I.push(k, k + 1, k + 2, k, k + 2, k + 3); } const o = vert(m, [P.reduce((q, p) => q + p[0], 0) / P.length, Y1, P.reduce((q, p) => q + p[1], 0) / P.length], [0, -1, 0], [0, 0]); P.forEach((p) => vert(m, [p[0], Y1, p[1]], [0, -1, 0], [0, 0])); P.forEach((_, i) => m.I.push(o, o + 1 + i, o + 1 + ((i + 1) % P.length))); };
    wall(range(0, TAU, 48).slice(0, -1).map((a) => [MG.cx + MG.r * Math.cos(a), MG.cs + MG.r * Math.sin(a)]), (p) => legRect(p) < 0);
    const ring = []; for (const t of range(0, 1, 12)) ring.push([mix(MG.x0, MG.x1, t), MG.s0]); for (const t of range(0, 1, 8).slice(1)) ring.push([MG.x1, mix(MG.s0, MG.s1, t)]); for (const t of range(0, 1, 12).slice(1)) ring.push([mix(MG.x1, MG.x0, t), MG.s1]); for (const t of range(0, 1, 8).slice(1, -1)) ring.push([MG.x0, mix(MG.s1, MG.s0, t)]);
    wall(ring, (p) => circ(p) < 0); const w = two(m); add('well', w, mirrorX(w)); }
  for (const n of [...nodes]) if (/^(mainLeg|mainArm|mainWheel|shock|rod)R$/.test(n.name)) { const sw = (s) => s && s.replace(/R$/, 'L'); node(sw(n.name), n.prims.map(([k, m]) => [k, mirrorX(m)]), { pivot: [-n.pivot[0], n.pivot[1], n.pivot[2]], axis: n.axis, parent: sw(n.parent), aim: sw(n.aim), rel: 1 }); }
}
for (const n of nodes) if (!n.rel) n.prims = n.prims.map(([k, m]) => [k, xform(m, (p) => V.sub(p, n.pivot))]);

// ===== textures =====
{ const n = 1024, m = 512, B = new Float32Array(n * m * 4); for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const s = ((i + 0.5) / n) * UL, p = S.fus(s, ((j + 0.5) / m) * TAU), k = (j * n + i) * 4; p[2] = s; B[k] = p[0]; B[k + 1] = p[1]; B[k + 2] = S.winF(p); B[k + 3] = s > 2.5 && s < 4.8 ? S.canF(p) : 1; } fs.writeFileSync(path.join(WORK, 'fus.f32'), Buffer.from(B.buffer)); }
if (!process.argv.includes('--notex')) execFileSync('python', [path.join(ROOT, 'tools/gltf/g120tp/paint.py'), WORK, path.join(ROOT, 'assets/liveries/g120tp')], { stdio: 'inherit' });

// ===== write =====
const doc = new Document(); doc.createBuffer(); const scene = doc.createScene('g120tp');
const TEX = {}; for (const f of ['paint_col', 'paint_nrm', 'wing_col', 'wing_nrm', 'tail_col', 'tail_nrm', 'blade_col']) { const p = path.join(WORK, f + '.png'); if (fs.existsSync(p)) TEX[f] = doc.createTexture(f).setImage(await sharp(p).jpeg({ quality: 91, chromaSubsampling: '4:4:4' }).toBuffer()).setMimeType('image/jpeg'); }
const M = {
  paint: { t: 'paint', r: 0.24 }, spinner: { t: 'paint', r: 0.2, noN: 1 }, wing: { t: 'wing', r: 0.25 }, tail: { t: 'tail', r: 0.25 }, blade: { t: 'blade', r: 0.42 },
  white: { c: [0.84, 0.85, 0.85], r: 0.35 }, glass: { c: [0.03, 0.036, 0.04], r: 0.03, a: 0.34 }, seal: { c: [0.012, 0.012, 0.013], r: 0.55 }, lining: { c: [0.09, 0.092, 0.095], r: 0.75 },
  chrome: { c: [0.86, 0.87, 0.88], r: 0.12, m: 1 }, metal: { c: [0.55, 0.56, 0.57], r: 0.35, m: 1 }, exhaust: { c: [0.74, 0.725, 0.70], r: 0.24, m: 1 }, duct: { c: [0.06, 0.06, 0.062], r: 0.6 },
  dark: { c: [0.045, 0.045, 0.047], r: 0.6 }, black: { c: [0.008, 0.008, 0.008], r: 0.9 }, heat: { c: [0.013, 0.013, 0.014], r: 0.62 }, well: { c: [0.34, 0.35, 0.34], r: 0.7 }, bay: { c: [0.1, 0.1, 0.105], r: 0.4 }, forkBlack: { c: [0.018, 0.018, 0.019], r: 0.4 },
  tyre: { c: [0.022, 0.022, 0.023], r: 0.85 }, rim: { c: [0.5, 0.51, 0.52], r: 0.38, m: 0.8 }, lens: { c: [0.75, 0.78, 0.8], r: 0.08 }, lensW: { c: [0.8, 0.84, 0.86], r: 0.03, a: 0.22 }, navR: { c: [0.5, 0.02, 0.015], r: 0.08 }, navG: { c: [0.02, 0.35, 0.09], r: 0.08 }, beacon: { c: [0.45, 0.015, 0.01], r: 0.1 },
};
const mats = {}; for (const [k, d] of Object.entries(M)) { const t = d.t && TEX[d.t + '_col'], m = (mats[k] = doc.createMaterial(k).setRoughnessFactor(d.r).setMetallicFactor(d.m || 0).setBaseColorFactor([...(t ? [1, 1, 1] : d.c || [0.85, 0.85, 0.85]), d.a || 1])); if (d.a) m.setAlphaMode('BLEND'); if (t) { m.setBaseColorTexture(t); if (!d.noN && TEX[d.t + '_nrm']) m.setNormalTexture(TEX[d.t + '_nrm']); } }
let tris = 0;
const makeMesh = (name, prims) => {
  const by = new Map(); for (const [k, m] of prims) { if (!m.I.length) continue; if (!mats[k]) throw new Error('material ' + k); if (!by.has(k)) by.set(k, mesh()); append(by.get(k), m); }
  const g = doc.createMesh(name);
  for (const m of by.values()) { // cut edges can leave zero-length normals (NaN on screen): take them from the faces around
    const bad = new Set(); m.N.forEach((n, i) => { if (!(Math.hypot(...n) > 0.5)) bad.add(i); }); if (!bad.size) continue;
    const sum = new Map(); for (let i = 0; i < m.I.length; i += 3) { const t = [m.I[i], m.I[i + 1], m.I[i + 2]]; if (!t.some((v) => bad.has(v))) continue; const f = V.cross(V.sub(m.P[t[1]], m.P[t[0]]), V.sub(m.P[t[2]], m.P[t[0]])); for (const v of t) if (bad.has(v)) sum.set(v, V.add(sum.get(v) || [0, 0, 0], f)); }
    for (const i of bad) { const f = sum.get(i), l = f ? Math.hypot(...f) : 0; m.N[i] = l > 1e-12 ? f.map((q) => q / l) : [0, 1, 0]; }
  }
  for (const [k, m] of by) { if (m.P.some((p) => !p.every(Number.isFinite)) || m.N.some((p) => !p.every(Number.isFinite)) || m.U.some((p) => !p.every(Number.isFinite))) console.warn('NaN in', name, k); tris += m.I.length / 3; const acc = (a, t) => doc.createAccessor().setType(t).setArray(new Float32Array(a.flat())); g.addPrimitive(doc.createPrimitive().setMaterial(mats[k]).setAttribute('POSITION', acc(m.P, 'VEC3')).setAttribute('NORMAL', acc(m.N, 'VEC3')).setAttribute('TEXCOORD_0', acc(m.U, 'VEC2')).setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(m.I)))); }
  return g;
};
scene.addChild(doc.createNode('airframe').setMesh(makeMesh('airframe', ext)));
const made = {}; for (const n of nodes) made[n.name] = doc.createNode(n.name).setTranslation(n.pivot).setMesh(makeMesh(n.name, n.prims)).setExtras({ axis: n.axis, aim: n.aim });
for (const n of nodes) (n.parent ? made[n.parent] : scene).addChild(made[n.name]);
await doc.transform(weld(), quantize({ quantizePosition: 16, quantizeNormal: 10, quantizeTexcoord: 14 }));
await new NodeIO().registerExtensions(ALL_EXTENSIONS).write(OUT, doc);
console.log('g120tp.glb', (fs.statSync(OUT).size / 1e6).toFixed(2), 'MB', tris, 'tris', nodes.length, 'moving nodes');
