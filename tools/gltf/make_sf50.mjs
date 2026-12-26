// Cirrus Vision SF50 (G2) exterior -> assets/models/sf50.glb. Own model: every surface is generated here from the lofts in
// sf50/shape.mjs (published dimensions + side-view photographs). Textures: sf50/paint.py (run by this script).
// Usage (repo root): node tools/gltf/make_sf50.mjs [--notex]
// Station frame of the file: x right, y up from the parked ground line, z aft from the nose tip. Moving parts are nodes at
// their hinge with extras { axis:[..] } ; sim/aircraft/sf50/SF50Aircraft.js drives them.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, quantize } from '@gltf-transform/functions';
import sharp from 'sharp';
import { V, clamp, smooth, mix, mesh, vert, surface, append, join, xform, flip, mirrorX, translate, rotate, rotAxis, split, rim, inset, thick, lathe, rod, tube, rbox, boxSdf, boundary } from './sf50/geom.mjs';
import * as S from './sf50/shape.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), WORK = path.join(ROOT, '_dbg/sf50mdl'), OUT = path.join(ROOT, 'assets/models/sf50.glb');
fs.mkdirSync(WORK, { recursive: true });
const range = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n), TAU = Math.PI * 2;
const nodes = []; // { name, pivot, axis, prims: [[mat, mesh]], parent }
const node = (name, prims = [], o = {}) => { const n = { name, prims, pivot: [0, 0, 0], ...o }; nodes.push(n); return n; };
const ext = []; // static airframe prims
const add = (mat, ...ms) => ext.push(...ms.map((m) => [mat, m]));

// ===== fuselage =====
const q = (i, n) => (S.LEN * (1 - Math.cos((Math.PI * i) / n))) / 2;
const sSt = []; for (let i = 0; i <= 40; i++) if (q(i, 130) < 1.05) sSt.push(q(i, 130)); for (let s = 1.08; s < 4.75; s += 0.026) sSt.push(s); for (let s = 4.78; s < 8.7; s += 0.05) sSt.push(s); for (let i = 60; i <= 130; i++) if (q(i, 130) > 8.71) sSt.push(q(i, 130));
sSt[0] = 1e-4; sSt[sSt.length - 1] = S.LEN - 1e-4;
const phis = range(0, TAU, 176);
const fuv = (s, p) => [s / 9.4, p / TAU];
const fusM = surface(sSt, phis, (s, p) => S.fus(s, p), { uv: fuv, normal: (s, p) => { const e = 2e-3, s2 = clamp(s, 0.004, S.LEN - 0.004); return V.norm(V.cross(V.sub(S.fus(s2 + e, p), S.fus(s2 - e, p)), V.sub(S.fus(s2, p + e), S.fus(s2, p - e)))); } });

// gear wells / doors (plan view): nose doors (two halves), main: leg door (goes down with the leg) + inboard door
const NG = { s0: 0.42, s1: 1.5, w: 0.185 }, MG = { s0: 3.87, s1: 4.44, s2: 4.74, xi: 0.26, xm: 0.66, xo: 1.3 };
const wingLowY = (x, s) => { const f = S.wing(Math.abs(x)), c = (s - f.o[2]) / f.c; return c <= 0.002 || c >= 0.998 ? 9 : S.secPt(f, c, S.hL(f, c))[1]; };
const gap = 0.004;
let [body, rest] = split(fusM, (p) => (p[1] > 1.15 ? 1 : -boxSdf(p[2], Math.abs(p[0]), (NG.s0 + NG.s1) / 2, 0, (NG.s1 - NG.s0) / 2, NG.w, 0.04)));
// split() returns [f<0, f>=0]: f = -sdf -> f<0 outside the door
const pick = (m, f) => { const [a, b] = split(m, f); return { inn: a, out: b }; };
let r1 = pick(fusM, (p) => (p[1] > 1.0 || p[2] > 2 ? 1 : boxSdf(p[2], Math.abs(p[0]), (NG.s0 + NG.s1) / 2, 0, (NG.s1 - NG.s0) / 2, NG.w, 0.04)));
let noseDoor = pick(fusM, (p) => (p[1] > 1.0 || p[2] > 2 ? 1 : boxSdf(p[2], Math.abs(p[0]), (NG.s0 + NG.s1) / 2, 0, (NG.s1 - NG.s0) / 2 - gap, NG.w - gap, 0.038))).inn;
let skin = r1.out; const noseOpen = r1.inn;
const mainBox = (p, g = 0) => Math.min(boxSdf(p[2], Math.abs(p[0]), (MG.s0 + MG.s1) / 2, (MG.xm + MG.xo) / 2 - 0.01, (MG.s1 - MG.s0) / 2 - g, (MG.xo - MG.xm) / 2 + 0.01 - g, 0.03), boxSdf(p[2], Math.abs(p[0]), (MG.s0 + MG.s2) / 2, (MG.xi + MG.xm) / 2, (MG.s2 - MG.s0) / 2 - g, (MG.xm - MG.xi) / 2 - g, 0.04));
const inner = (p) => boxSdf(p[2], Math.abs(p[0]), (MG.s0 + MG.s2) / 2, (MG.xi + MG.xm) / 2, (MG.s2 - MG.s0) / 2 - gap, (MG.xm - MG.xi) / 2 - gap, 0.036);
const legBox = (p) => boxSdf(p[2], Math.abs(p[0]), (MG.s0 + MG.s1) / 2, (MG.xm + MG.xo) / 2, (MG.s1 - MG.s0) / 2 - gap, (MG.xo - MG.xm) / 2 - gap, 0.03);
r1 = pick(skin, (p) => (p[1] > 0.86 ? 1 : mainBox(p))); skin = r1.out;
const fusVis = (p) => p[1] - wingLowY(p[0], p[2]); // < 0: fuselage skin is the outer (lower) one
const wellFus = split(r1.inn, fusVis)[0];
const NWELL_CUT = pick(skin, (p) => S.winF(p)); // glass opening
const glassAll = NWELL_CUT.inn; skin = NWELL_CUT.out;
const SEAL = 0.012;
const sealM = pick(skin, (p) => S.winF(p) - SEAL); // black gasket ring
add('paint', sealM.out); add('seal', sealM.inn);
add('glass', inset(glassAll, 0.004)); add('seal', rim(glassAll, 0.02));

// ===== lifting surfaces =====
const CX = (n, a = 0, b = 1) => range(0, 1, n).map((t) => a + (b - a) * (1 - Math.cos((t * Math.PI) / 2))); // clustered at a
const lifting = (fr, uvf) => {
  const skinU = (y0, y1, ny, xa, xb, up, nx = 26) => surface(range(y0, y1, ny), CX(nx, xa, xb).map(Math.sqrt), (y, r) => { const x = r * r, f = fr(y); return S.secPt(f, x, up === r >= 0 ? S.hU(f, x) : S.hL(f, x)); }, { flip: up, uv: (y, r) => uvf(y, r * r, up), x: (y, r) => r * r, eps: 5e-4 });
  const cap = (y, xa, xb, hu, hl, out) => { const f = fr(y), m = mesh(), n = V.norm(V.mul(V.cross(f.n, [0, 0, 1]), out ? 1 : -1)); const xs = CX(16, xa, xb); xs.forEach((x) => { vert(m, S.secPt(f, x, hu(f, x)), n, uvf(y, x, true)); vert(m, S.secPt(f, x, hl(f, x)), n, uvf(y, x, false)); }); for (let i = 0; i < xs.length - 1; i++) { const a = i * 2; const t = [a, a + 1, a + 3, a, a + 3, a + 2]; m.I.push(...(out ? t : [t[0], t[2], t[1], t[3], t[5], t[4]])); }
    let s = 0; for (let i = 0; i < m.I.length; i += 3) s += V.dot(V.cross(V.sub(m.P[m.I[i + 1]], m.P[m.I[i]]), V.sub(m.P[m.I[i + 2]], m.P[m.I[i]])), n); return s < 0 ? flip(xform(m, (p) => p, (v) => V.mul(v, -1))) : m; };
  const full = (y0, y1, ny, tip = false, root = false) => join(skinU(y0, y1, ny, 0, 1, true), skinU(y0, y1, ny, 0, 1, false), cap(y1, 0, 1, S.hU, S.hL, true), root ? cap(y0, 0, 1, S.hU, S.hL, false) : mesh(), surface(range(y0, y1, ny), [0, 1], (y, t) => { const f = fr(y); return S.secPt(f, 1, mix(S.hL(f, 1), S.hU(f, 1), t)); }, { uv: (y) => uvf(y, 1, true), flip: true }));
  // fixed part ahead of a control surface: upper skin to xu, lower skin to xl, concave cove
  const fixed = (y0, y1, ny, xl, xu) => ({ skin: join(skinU(y0, y1, ny, 0, xu, true), skinU(y0, y1, ny, 0, xl, false)), cove: surface(range(y0, y1, ny), range(0, 1, 6), (y, t) => { const f = fr(y), x = mix(xl, xu, t * t) - 0.02 * Math.sin(t * Math.PI), h = mix(S.hL(f, xl), S.hU(f, xu) - 0.004, Math.sin((t * Math.PI) / 2)); return S.secPt(f, t === 0 ? xl : x, h); }, { flip: true, uv: (y) => uvf(y, xl, false) }) });
  // moving part from x0 aft: round nose, faired into the aerofoil by x1
  const moving = (y0, y1, ny, x0, x1) => {
    const hu = (f, x) => { const t = clamp((x - x0) / (x1 - x0), 0, 1), lo = S.hL(f, x), k = Math.sqrt(1 - (1 - t) ** 2); return lo + (S.hU(f, x) - lo) * (0.38 + 0.62 * k * (0.94 + 0.06 * t)) - (1 - t) * 0.004; }, hl = (f, x) => { const t = clamp((x - x0) / (0.09 * (1 - x0) * 3), 0, 1); return S.hL(f, x) + (S.hU(f, x) - S.hL(f, x)) * 0.38 * (1 - Math.sqrt(1 - (1 - t) ** 2)); };
    const sk = (up) => surface(range(y0, y1, ny), range(0, 1, 18), (y, r) => { const x = x0 + (1 - x0) * Math.pow(Math.max(0, r), 1.8), f = fr(y); return S.secPt(f, x, up ? hu(f, x) : hl(f, x)); }, { flip: up, uv: (y, r) => uvf(y, x0 + (1 - x0) * Math.pow(Math.max(0, r), 1.8), up), eps: 5e-4 });
    return join(sk(true), sk(false), cap(y0, x0, 1, hu, hl, false), cap(y1, x0, 1, hu, hl, true), surface(range(y0, y1, ny), [0, 1], (y, t) => { const f = fr(y); return S.secPt(f, 1, mix(hl(f, 1), hu(f, 1), t)); }, { uv: (y) => uvf(y, 1, true), flip: true }));
  };
  return { skinU, cap, full, fixed, moving };
};
const uvW = (y, x, up) => { const f = S.wing(y); return [y / 6, (up ? 0.25 : 0.75) + ((f.o[2] + x * f.c - 4.6) / 2.05) * 0.245]; };
const uvT = (y, x, up) => { const f = S.tail(y); return [y / 2.8, (up ? 0.25 : 0.75) + (f.o[2] + x * f.c - 8.45) / 2.1 * 0.48]; };
const W = lifting(S.wing, uvW), T = lifting(S.tail, uvT), VN = lifting(S.ventral, () => [0.3, 0.25]);
const both = (f) => { f(1, (m) => m); f(-1, mirrorX); };
const hinge = (fr, y0, y1, x, h) => { const a = S.secPt(fr(y0), x, h(fr(y0), x)), b = S.secPt(fr(y1), x, h(fr(y1), x)); return { a, d: V.norm(V.sub(b, a)) }; };
const two = (m) => join(m, flip(m));
const FL = { y0: 1.02, y1: 3.62, x: 0.735, xu: 0.86 }, AL = { y0: 3.635, y1: 5.44, x: 0.745, xu: 0.775 };
{
  const f1 = W.fixed(FL.y0, FL.y1, 30, FL.x, FL.xu), f2 = W.fixed(FL.y1, AL.y1 + 0.012, 18, AL.x - 0.004, AL.xu);
  const root = W.full(0.45, FL.y0 - 0.008, 18), tip = W.full(AL.y1 + 0.012, S.SPAN, 26, true, true), stub = W.full(0, 0.46, 2);
  let skinW = join(f1.skin, f2.skin, root, tip);
  // main gear opening in the lower skin
  const low = (p, n) => (n[1] > 0.2 || p[1] > 0.98 ? 1 : 0);
  const op = pick(skinW, (p, n) => (low(p, n) ? 1 : mainBox(p))), wellW = split(op.inn, (p) => p[1] - (Math.abs(p[0]) < 0.86 ? S.yMid(p[2]) - fusDepth(p) : 9))[0];
  skinW = op.out;
  // de-icing boots on the leading edge outboard of the root fairing
  const boot = pick(skinW, (p, n, u, x) => (p[0] > 1.52 && p[0] < 5.52 ? x * S.wing(p[0]).c - 0.085 : 1));
  const piece = join(wellFus.P.length ? rightHalf(wellFus) : mesh(), wellW);
  const legDoor = pick(piece, legBox).inn, inDoor = pick(piece, inner).inn;
  globalThis.DOORS = { legDoor, inDoor, piece };
  both((sg, M) => {
    add('wing', M(boot.out)); add('boot', M(boot.inn)); add('dark', M(two(join(f1.cove, f2.cove))));
    add('wing', M(op.out.P.length ? rim(op.out, 0.012, (p) => p[1] < 0.98 && Math.abs(mainBox(p)) < 0.003) : mesh()));
    const h = hinge(S.wing, FL.y0, FL.y1, 0.72, (f, x) => S.hL(f, x) - 0.05), sx = (v) => [sg * v[0], v[1], v[2]];
    const flap = M(W.moving(FL.y0, FL.y1 - 0.008, 24, FL.x + 0.004, FL.xu + 0.03));
    node(sg > 0 ? 'flapR' : 'flapL', [['wing', flap]], { pivot: sx(h.a), axis: sg > 0 ? h.d : V.mul(sx(h.d), -1) });
    const ha = hinge(S.wing, AL.y0, AL.y1, 0.765, (f, x) => (S.hU(f, x) + S.hL(f, x)) / 2);
    node(sg > 0 ? 'aileronR' : 'aileronL', [['wing', M(W.moving(AL.y0, AL.y1, 18, AL.x + 0.004, AL.xu + 0.012))]], { pivot: sx(ha.a), axis: sg > 0 ? ha.d : V.mul(sx(ha.d), -1) });
    // flap track fairings / hinge brackets (three per side) under the wing
    for (const y of [1.35, 2.38, 3.4]) {
      const f = S.wing(y), o = S.secPt(f, 0.66, S.hL(f, 0.66)), m = surface(range(0, 1, 16), range(0, TAU, 20), (t, a) => { const r = Math.sqrt(Math.max(0, Math.sin(Math.PI * Math.pow(t, 0.8)))); return [o[0] + 0.017 * r * Math.cos(a), o[1] + 0.012 - 0.03 * t - 0.055 * r * (0.5 + 0.5 * Math.sin(a)), o[2] - 0.12 + 0.5 * t]; });
      add('wing', M(m));
    }
    // static wicks
    for (const y of [4.6, 5.1, 5.4]) { const f = S.wing(y), p = S.secPt(f, 0.995, 0); (sg > 0 ? nodes.find((n) => n.name === 'aileronR') : nodes.find((n) => n.name === 'aileronL')).prims.push(['dark', M(rod(p, V.add(p, [0, 0.004, 0.1]), 0.0022, 0.0008, 6))]); }
    // nav / strobe light: clear moulding faired into the tip leading edge
    const L = pick(W.full(5.5, 5.78, 14), (p, n, u, x) => Math.max(0.0, 0) + Math.hypot((p[0] - 5.63) / 0.1, (p[2] - S.wing(5.63).o[2]) / 0.085) - 1).inn;
    add(sg > 0 ? 'navG' : 'navR', M(inset(L, -0.0015)));
  });
}
// wing / fuselage fillet: tangent to the wing upper skin and to the fuselage side, fading out at both ends
{
  const top = (y, s) => { const f = S.wing(y); let c = (s - f.o[2]) / f.c; for (let k = 0; k < 4; k++) c += (s - S.secPt(f, c, S.hU(f, c))[2]) / f.c; return S.secPt(f, clamp(c, 0.0005, 0.999), S.hU(f, clamp(c, 0.0005, 0.999))); };
  const s0 = 3.2, s1 = 5.27, e = (s) => { const a = clamp((s - s0) / 1.15, 0, 1), b = clamp((s1 - s) / 1.4, 0, 1); return a * a * (3 - 2 * a) * b * b * (3 - 2 * b); };
  const yMax = (s) => { let y = 0.8; while (y < 1.5) { const f = S.wing(y + 0.01); if (f.o[2] + 0.012 * f.c > s || f.o[2] + 0.985 * f.c < s) break; y += 0.01; } return y; };
  const T0 = new Map(), ym = (s) => { const k = Math.round(s * 200); if (!T0.has(k)) T0.set(k, yMax(k / 200)); const k0 = Math.floor(s * 200), a = T0.get(k0) ?? (T0.set(k0, yMax(k0 / 200)), T0.get(k0)), b = T0.get(k0 + 1) ?? (T0.set(k0 + 1, yMax((k0 + 1) / 200)), T0.get(k0 + 1)); return mix(a, b, s * 200 - k0); };
  const fil = (s, t) => {
    const q = Math.max(0.004, e(s)), yA = Math.min(0.85 + 0.26 * q, ym(s)), A = top(yA, s), A1 = top(yA - 0.03, s), YB = top(0.84, s)[1] + 0.115 * q, B = [S.fusX(s, YB), YB, s], B1 = [S.fusX(s, YB - 0.03), YB - 0.03, s];
    const ta = V.norm(V.sub(A1, A)), tb = V.norm(V.sub(B1, B)), la = 0.62 * Math.abs(A[0] - B[0]), lb = 0.62 * Math.abs(B[1] - A[1]), P1 = V.add(A, V.mul(ta, la)), P2 = V.add(B, V.mul(tb, lb)), u = 1 - t;
    return [0, 1, 2].map((k) => u * u * u * A[k] + 3 * u * u * t * P1[k] + 3 * u * t * t * P2[k] + t * t * t * B[k]);
  };
  const m = surface(range(s0, s1, 70), range(0, 1, 14), fil, { flip: false, uv: (s, t) => { const p = fil(s, t); return [s / 9.4, (Math.PI - Math.asin(clamp(p[0] / 0.9, 0, 1))) / TAU]; }, eps: 6e-4 });
  let up = 0; for (const n of m.N) up += n[1]; const g = up < 0 ? flip(xform(m, (p) => p, (n) => V.mul(n, 1))) : m;
  both((sg, M) => add('paintW', M(g)));
}
function fusDepth(p) { // depth of the fuselage bottom below yMid at |x| (for "which skin is lower")
  const s = p[2], x = Math.abs(p[0]), w = S.wHalf(s), e = S.nBot(s); return x >= w ? -9 : (S.yMid(s) - S.yBot(s)) * Math.pow(1 - Math.pow(x / w, e), 1 / e);
}
function rightHalf(m) { return split(m, (p) => -p[0])[0]; }

// V-tail (ruddervators) and ventral fins
const RV = { y0: 0.42, y1: 2.38, x: 0.66, xu: 0.685 };
both((sg, M) => {
  const f = T.fixed(RV.y0 - 0.012, RV.y1 + 0.012, 24, RV.x, RV.xu), root = T.full(0.1, RV.y0 - 0.012, 10, false, false), tip = T.full(RV.y1 + 0.012, S.TAIL_L, 18, true, true);
  const all = pick(join(f.skin, root, tip), (p, n, u, x) => { const y = Math.hypot(p[0], p[1] - S.TAIL_B[1]); return y > 0.52 && y < 2.46 ? x * S.tail(y).c - 0.13 : 1; });
  add('tail', M(all.out)); add('boot', M(all.inn)); add('dark', M(two(f.cove)));
  const h = hinge(S.tail, RV.y0, RV.y1, 0.68, () => 0), sx = (v) => [sg * v[0], v[1], v[2]];
  const w = []; for (const y of [1.5, 1.9, 2.25]) { const p = S.secPt(S.tail(y), 0.995, 0); w.push(['dark', M(rod(p, V.add(p, [0, 0, 0.11]), 0.0022, 0.0008, 6))]); }
  node(sg > 0 ? 'ruddervatorR' : 'ruddervatorL', [['tail', M(T.moving(RV.y0, RV.y1, 22, RV.x + 0.004, RV.xu + 0.02))], ...w], { pivot: sx(h.a), axis: sg > 0 ? h.d : V.mul(sx(h.d), -1) });
  const vf = VN.fixed(0.3, 0.6, 8, 0.8, 0.82), hv = hinge(S.ventral, 0.3, 0.6, 0.81, () => 0);
  add('tail', M(join(VN.full(0.05, 0.3, 10), vf.skin, VN.full(0.605, S.VEN_L, 8, true, true)))); add('dark', M(two(vf.cove)));
  node(sg > 0 ? 'ventralR' : 'ventralL', [['tail', M(VN.moving(0.304, 0.601, 6, 0.803, 0.86))]], { pivot: sx(hv.a), axis: sg > 0 ? hv.d : V.mul(sx(hv.d), -1) });
});

// ===== dorsal nacelle, intake, nozzle, pylon =====
{
  const uvN = (s, p) => [0.02 + ((s - 4.9) / 2.35) * 0.96, p / TAU];
  const sN = [...range(0, 1, 16).map((t) => S.NAC.s0 + 0.13 * (1 - Math.cos((t * Math.PI) / 2))), ...range(5.1, S.NAC.s1, 44)].filter((v, i, a) => !i || v > a[i - 1] + 1e-6);
  const outer = surface(sN, range(0, TAU, 72), (s, p) => S.nac(s, p, S.lipK(s)), { uv: uvN, eps: 3e-4, normal: null });
  const [lipO, cowl] = split(outer, (p) => p[2] - 5.02);
  add('nacelle', cowl); add('chrome', lipO);
  // inner lip + duct, faired to the round fan case
  const fc = [0, S.nacC(S.NAC.fan) + 0.01, S.NAC.fan], fr = 0.232;
  const duct = (s, p) => { const t = clamp((s - S.NAC.s0) / (S.NAC.fan - S.NAC.s0), 0, 1), d = clamp((s - S.NAC.s0) / 0.1, 0, 1), a = S.nac(S.NAC.s0, p, 0.875, 0.024 * Math.sqrt(1 - (1 - d) ** 2)), k = smooth(0.12, 1, t); return [mix(a[0], fc[0] + fr * Math.sin(p), k), mix(a[1], fc[1] + fr * Math.cos(p), k), s]; };
  const ds = [...range(0, 1, 12).map((t) => S.NAC.s0 + 0.1 * (1 - Math.cos((t * Math.PI) / 2))), ...range(5.06, S.NAC.fan + 0.12, 14)];
  const [lipI, dct] = split(surface(ds, range(0, TAU, 64), duct, { flip: true, eps: 3e-4 }), (p) => p[2] - 5.0);
  add('chrome', lipI); add('duct', dct);
  // fan: 20 swept, twisted blades + spinner; stator ring behind
  const blade = surface(range(0, 1, 10), range(0, TAU, 14), (t, a) => { const r = mix(0.075, fr - 0.004, t), tw = mix(0.55, 1.12, t), ch = mix(0.05, 0.075, Math.sin(t * 2.2)), cx = ch * Math.cos(a), cy = 0.0035 * Math.sin(a) * (1 - 0.5 * t) + 0.006 * Math.cos(a) ** 2, z = cx * Math.cos(tw) + cy * Math.sin(tw) + 0.018 * t * t, tt = -cx * Math.sin(tw) + cy * Math.cos(tw); return [tt, r, z]; });
  const fan = mesh(); for (let i = 0; i < 20; i++) append(fan, rotate(blade, [0, 0, 1], (i / 20) * TAU));
  const spin = lathe([[-0.13, 0], [-0.125, 0.018], [-0.1, 0.042], [-0.06, 0.063], [-0.02, 0.075], [0.03, 0.079]], [0, 0, 0], [0, 0, 1], 32);
  const swirl = tube(range(0, 1, 10).map((t) => { const r = 0.012 + 0.05 * t, z = -0.128 + 0.062 * Math.pow(t, 1.35), a = t * 4.4; return [r * Math.cos(a), r * Math.sin(a), z]; }), 0.005, 6, 3);
  node('fan', [['fan', fan], ['dark', spin], ['white', swirl]], { pivot: [0, fc[1], S.NAC.fan + 0.03], axis: [0, 0, 1] });
  add('black', lathe([[0, 0], [0, fr + 0.01]], [0, fc[1], S.NAC.fan + 0.13], [0, 0, 1], 32));
  // nozzle: rim, inner wall, exhaust cone
  const inn = surface(range(6.45, S.NAC.s1, 12), range(0, TAU, 56), (s, p) => S.nac(s, p, 1, 0.014 + 0.02 * smooth(7.1, 6.5, s)), { flip: true }), rimN = surface([0, 1], range(0, TAU, 56), (t, p) => S.nac(S.NAC.s1, p, 1, 0.014 * t));
  add('nozzle', inn); add('metal', rimN); add('nozzle', lathe([[0, 0.13], [0.05, 0.128], [0.2, 0.1], [0.42, 0.045], [0.5, 0.015], [0.505, 0]], [0, S.nacC(6.75) + 0.0, 6.62], V.norm([0, -0.16, 1]), 32));
  add('black', surface([0, 1], range(0, TAU, 40), (t, p) => { const c = S.nac(6.5, p, 1, 0.03); return [c[0] * t, S.nacC(6.5) + (c[1] - S.nacC(6.5)) * t, 6.5]; }, { normal: () => [0, 0, 1] }));
  // pylon: fillet tangent to the fuselage and to the nacelle
  const e = (s) => { const d = clamp((s - 5.08) / 0.75, 0, 1); return Math.sqrt(Math.max(1e-5, 1 - (1 - d) ** 2)); }, s1 = S.NAC.s1 + 0.0;
  const pyl = (s, t) => {
    const w = 0.33 * e(s) * mix(1, 0.62, smooth(6, 7.2, s)), pf = Math.asin(clamp(w / Math.max(0.2, S.wHalf(s)), 0, 0.95)), A = S.fus(s, pf), A1 = S.fus(s, pf - 0.05), pn = Math.PI - 0.95 * e(s), B = S.nac(s, pn), B1 = S.nac(s, pn + 0.05);
    const ta = V.norm(V.sub(A1, A)), tb = V.norm(V.sub(B1, B)), gapY = Math.max(0.01, B[1] - A[1]), la = Math.min(0.75 * A[0], 0.3), lb = Math.min(0.62 * B[0], 0.3), P1 = V.add(A, V.mul(ta, la)), P2 = V.add(B, V.mul(tb, lb)), u = 1 - t;
    P1[1] = Math.min(P1[1], A[1] + gapY * 0.5);
    return [0, 1, 2].map((k) => u * u * u * A[k] + 3 * u * u * t * P1[k] + 3 * u * t * t * P2[k] + t * t * t * B[k]);
  };
  both((sg, M) => {
    add('paintP', M(surface(range(5.081, s1, 46), range(0, 1, 16), pyl, { flip: true, uv: (s, t) => [s / 9.4, 0.03 * (1 - t)], eps: 4e-4 })));
    const m = mesh(); for (const t of range(0, 1, 16)) { const p = pyl(s1, t); vert(m, p, [0, 0, 1], [0, 0]); { const yb = S.nac(s1, Math.PI)[1], yc = S.nacC(s1), k = (yc - p[1]) / (yc - yb); vert(m, [p[1] > yb ? Math.min(p[0], S.nac(s1, Math.PI / 2)[0] * Math.sqrt(Math.max(0, 1 - k * k))) : 0, p[1], p[2]], [0, 0, 1], [0, 0]); } } for (let i = 0; i < 16; i++) m.I.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 2, i * 2 + 3, i * 2 + 1); add('dark2', M(m));
    // cooler intake on the cowl side
    const c = S.nac(5.42, 1.42), sc = (k) => surface(range(0, 1, 20), range(0, Math.PI, 14), (t, a) => { const h = k * 0.045 * Math.sqrt(Math.max(0, 1 - Math.pow(Math.max(0, t), 1.8))), ww = 0.036 * k * (1 - 0.35 * t); const base = S.nac(5.27 + 0.36 * t, 1.42 + (Math.cos(a) * ww) / 0.27); return [base[0] + h * Math.sin(a) - 0.002, base[1], base[2]]; }, { flip: true, uv: () => [0.5, 0.25] });
    add('nacelle', M(sc(1))); add('black', M(flip(translate(sc(0.86), [0, 0, 0.004]))));
    const lp = mesh(); for (const a of range(0, Math.PI, 14)) { const h = 0.045 * Math.sin(a), b = S.nac(5.27, 1.42 + (Math.cos(a) * 0.036) / 0.27); vert(lp, [b[0] + h - 0.002, b[1], b[2]], [0, 0, -1], [0, 0]); vert(lp, [b[0] + h * 0.86 - 0.002, b[1] * 0.14 / 1 + c[1] * 0 + b[1] * 0.86, b[2] + 0.004], [0, 0, -1], [0, 0]); } void lp;
  });
}
// ===== antennas, probes, lights =====
const bladeAnt = (c, h, ch, sw, up = 1) => surface(range(0, 1, 12), range(0, TAU, 18), (t, a) => { const k = Math.sqrt(Math.max(1e-3, 1 - Math.pow(t, 8))) * (1 - 0.45 * t); return [c[0] + 0.006 * k * Math.sin(a), c[1] + up * h * t, c[2] + sw * t + ch * 0.5 * k * Math.cos(a)]; }, { flip: up > 0 });
{
  add('white', bladeAnt([0, S.nac(5.27, 0)[1] - 0.005, 5.27], 0.075, 0.1, 0.01)); // GPS / XM blade
  const w = S.nac(5.78, 0); add('white', rod(V.add(w, [0, -0.01, 0]), V.add(w, [0, 0.03, 0.02]), 0.014, 0.007, 12), rod(V.add(w, [0, 0.025, 0.015]), V.add(w, [0, 0.42, 0.33]), 0.004, 0.0015, 8)); // whip
  for (const [s, h] of [[5.62, 0.085], [6.35, 0.07]]) add('white', bladeAnt([0, S.yBot(s) + 0.006, s], h, 0.13, 0.05, -1));
  for (const sg of [1, -1]) { // pitot probes on the nose sides
    const p = S.fus(1.62, sg * 2.0 + (sg < 0 ? TAU : 0)), o = V.add(p, [sg * 0.05, -0.02, 0]);
    add('metal', tube([V.add(p, [-sg * 0.01, 0, 0.05]), V.add(p, [sg * 0.03, -0.012, 0.03]), V.add(o, [0, 0, -0.02])], 0.008, 10, 6), rod(V.add(o, [0, 0, -0.02]), V.add(o, [0, 0, -0.17]), 0.0085, 0.006, 12));
  }
  const tl = S.fus(9.2, 0.0); add('lens', lathe([[-0.03, 0.02], [0, 0.021], [0.02, 0.016], [0.028, 0]], [0, 1.45, 9.335], [0, 0, 1], 18)); void tl;
  // red beacon on the nacelle top, ground recognition light in the wing root
  const b = S.nac(5.45, 0); add('beacon', lathe([[0, 0.03], [0.012, 0.03], [0.026, 0.022], [0.034, 0.008], [0.035, 0]], V.add(b, [0, -0.004, 0]), [0, 1, 0], 20));
}

// ===== landing gear =====
// station frame helpers, built for the right side, mirrored for the left
const tyre = (R, Rr, w) => { const a = []; const g = 0.004; // side wall, shoulder, tread with grooves
  a.push([-w * 0.36, Rr], [-w * 0.42, Rr + 0.012], [-w * 0.5, mix(Rr, R, 0.42)], [-w * 0.5, mix(Rr, R, 0.6)], [-w * 0.44, mix(Rr, R, 0.85)], [-w * 0.34, R - 0.006]);
  for (const x of [-0.19, 0, 0.19]) a.push([(x - 0.03) * w, R], [(x - 0.022) * w, R - g], [(x + 0.022) * w, R - g], [(x + 0.03) * w, R]);
  a.push([w * 0.34, R - 0.006], [w * 0.44, mix(Rr, R, 0.85)], [w * 0.5, mix(Rr, R, 0.6)], [w * 0.5, mix(Rr, R, 0.42)], [w * 0.42, Rr + 0.012], [w * 0.36, Rr]); return a; };
function wheel(R, Rr, w, holes) { // axis = x, centred on the origin
  const X = [1, 0, 0], O = [0, 0, 0], o = [['tyre', lathe(tyre(R, Rr, w), O, X, 56, { crease: 0.7 })]];
  const rimP = (s) => lathe([[s * w * 0.4, Rr + 0.004], [s * w * 0.43, Rr], [s * w * 0.4, Rr - 0.007], [s * w * 0.26, Rr - 0.012], [s * w * 0.2, Rr * 0.8], [s * w * 0.22, Rr * 0.52], [s * w * 0.33, Rr * 0.4], [s * w * 0.36, Rr * 0.33], [s * w * 0.36, 0]], O, X, 48);
  o.push(['rim', join(rimP(1), rimP(-1))]);
  const hl = mesh(), bl = mesh(); for (const s of [1, -1]) for (let i = 0; i < holes; i++) { const a = (i / holes) * TAU, r = Rr * 0.66, c = [s * w * 0.212, r * Math.cos(a), r * Math.sin(a)]; append(hl, lathe([[s * 0.003, 0], [s * 0.003, Rr * 0.125]], c, X, 14)); const b = [s * w * 0.27, Rr * 0.47 * Math.cos(a + 0.3), Rr * 0.47 * Math.sin(a + 0.3)]; append(bl, rod(b, V.add(b, [s * 0.012, 0, 0]), 0.006, 0.006, 6)); }
  o.push(['black', hl], ['metal', bl]); return o;
}
// well liner from the opening piece itself: vertical walls from its edge up to a flat roof
const well = (piece, y1) => { const m = mesh(); for (const [a, b] of boundary(piece)) { const A = piece.P[a], B = piece.P[b], n = V.norm(V.cross([0, 1, 0], V.sub(B, A))), k = vert(m, A, n, [A[2], A[1]]); vert(m, B, n, [B[2], B[1]]); vert(m, [B[0], y1, B[2]], n, [B[2], y1]); vert(m, [A[0], y1, A[2]], n, [A[2], y1]); const g = V.cross(V.sub(m.P[k + 1], m.P[k]), V.sub(m.P[k + 2], m.P[k])); m.I.push(...(V.dot(g, n) > 0 ? [k, k + 1, k + 2, k, k + 2, k + 3] : [k, k + 2, k + 1, k, k + 3, k + 2])); } const r = xform(piece, (p) => [p[0], y1, p[2]], () => [0, -1, 0]); return join(m, r); };
{
  // --- nose gear: forward retracting, oleo leg + fork, landing / taxi light on the leg
  const P = [0, 1.0, 1.44], ax = [0, 0.178, 1.336], R = 0.178, lo = (p) => V.sub(p, P), dir = V.norm(V.sub([0, 0.42, 1.385], P));
  add('well', two(well(noseOpen, 1.2)), rbox([0.3, 0.02, 0.02], [0, 1.18, 0.9], 0.004), rbox([0.3, 0.02, 0.02], [0, 1.18, 0.7], 0.004));
  const at = (d) => V.add(P, V.mul(dir, d)), leg = [];
  leg.push(['white', lo2(rod(at(-0.03), at(0.42), 0.034, 0.034, 24))], ['white', lo2(rod(at(0.36), at(0.43), 0.041, 0.041, 24))], ['white', lo2(rod(V.add(P, [-0.12, 0, 0]), V.add(P, [0.12, 0, 0]), 0.022, 0.022, 16))]);
  leg.push(['metal', lo2(rod(at(0.1), V.add(P, [0, -0.02, -0.3]), 0.014, 0.014, 12))]);
  leg.push(['lens', lo2(lathe([[0, 0.034], [0.006, 0.03], [0.009, 0]], V.add(at(0.26), [0, 0, -0.075]), [0, 0, -1], 24))], ['metal', lo2(lathe([[0, 0], [0.0, 0.03], [0.045, 0.036], [0.05, 0.036]], V.add(at(0.26), [0, 0, -0.027]), [0, 0, -1], 24))]);
  function lo2(m) { return xform(m, lo); }
  const n1 = node('noseLeg', leg, { pivot: P, axis: [1, 0, 0] });
  // sliding part (steers about the leg): chrome piston, fork, wheel
  const fk = []; const A0 = at(0.4), A1 = at(0.66), lf = (m) => xform(m, (p) => V.sub(p, A0));
  fk.push(['chrome', lf(rod(A0, A1, 0.024, 0.024, 20))], ['white', lf(rod(V.add(A1, [0, 0.03, 0]), V.add(A1, [0, -0.035, 0]), 0.036, 0.036, 20))]);
  for (const s of [1, -1]) fk.push(['white', lf(tube([V.add(A1, [0, -0.005, 0]), V.add(A1, [s * 0.05, -0.02, -0.004]), V.add(ax, [s * 0.071, 0.1, 0.004]), V.add(ax, [s * 0.071, 0, 0])], 0.017, 12, 7, { r2: 0.019, up: [0, 0, 1] }))]);
  fk.push(['metal', lf(rod(V.add(ax, [-0.092, 0, 0]), V.add(ax, [0.092, 0, 0]), 0.013, 0.013, 14))]);
  const fork = node('noseFork', fk, { pivot: V.sub(A0, P), axis: V.mul(dir, -1), parent: n1.name });
  // torque links behind the leg
  const j0 = V.add(at(0.4), [0, 0, 0.035]), j1 = V.add(A1, [0, 0, 0.036]), jm = V.add(V.lerp(j0, j1, 0.5), [0, 0, 0.1]);
  fk.push(['white', lf(tube([j0, V.lerp(j0, jm, 0.5), jm], 0.011, 8, 3))], ['white', lf(tube([j1, V.lerp(j1, jm, 0.5), jm], 0.011, 8, 3))]);
  node('noseWheel', wheel(R, 0.082, 0.115, 6), { pivot: V.sub(ax, A0), axis: [1, 0, 0], parent: fork.name });
  // doors: two halves hinged at their outer edges
  for (const sg of [1, -1]) {
    const half = split(noseDoor, (p) => 0.002 - sg * p[0])[0], hp = [sg * (NG.w - 0.004), 0, 0], y = S.fus(1.0, Math.PI - 0.3)[1]; hp[1] = y; hp[2] = 1.0;
    const ya = S.fus(NG.s0, 0)[1]; void ya;
    // hinge line follows the lower skin (rising toward the nose)
    const a = edgePt(NG.s0), b = edgePt(NG.s1); function edgePt(s) { const w = Math.min(NG.w, S.wHalf(s) * 0.98), e = S.nBot(s), h = S.yMid(s) - S.yBot(s); return [sg * w, S.yMid(s) - h * Math.pow(1 - Math.pow(w / S.wHalf(s), e), 1 / e), s]; }
    const t = thick(half, 0.008), l = (m) => xform(m, (p) => V.sub(p, a));
    node(sg > 0 ? 'noseDoorR' : 'noseDoorL', [['paint', l(t.outer)], ['white', l(t.inner)]], { pivot: a, axis: V.norm(V.sub(b, a)) });
  }
  // --- main gear: trailing link, inboard retracting; the leg door is fixed to the leg
  const MP = [1.22, 0.8, 4.12], MW = [1.235, 0.215, 4.47], knee = [1.215, 0.33, 4.17], MR = 0.215;
  const { legDoor, inDoor } = globalThis.DOORS, m2 = (m) => xform(m, (p) => V.sub(p, MP));
  const parts = [];
  parts.push(['white', m2(rod(V.add(MP, [0, 0, -0.2]), V.add(MP, [0, 0, 0.2]), 0.03, 0.03, 20))], ['white', m2(tube([MP, V.add(V.lerp(MP, knee, 0.5), [0, 0, -0.012]), knee], 0.043, 20, 8, { r2: 0.034, up: [1, 0, 0] }))], ['white', m2(rod(V.add(knee, [-0.055, 0, 0]), V.add(knee, [0.055, 0, 0]), 0.034, 0.034, 20))]);
  parts.push(['metal', m2(rod(V.add(MP, [-0.03, -0.12, 0.0]), V.add(MP, [-0.3, 0.0, 0.02]), 0.016, 0.016, 12))]); // side brace / actuator
  parts.push(['black', m2(tube([V.add(MP, [0.03, -0.05, 0.05]), V.add(MP, [0.04, -0.25, 0.06]), V.add(knee, [0.05, 0.06, 0.06]), V.add(knee, [0.06, -0.01, 0.1])], 0.006, 8, 6))]); // brake hose
  // leg door in the closed (retracted) pose: rotate the skin piece about the pivot into the leg-down pose
  const back = (m) => rotate(m, [0, 0, 1], Math.PI / 2 * 1.0, [0, 0, 0]);
  const td = thick(legDoor, 0.01);
  // trailing arm + shock + wheel hang on a node at the knee
  const arm = [], a2 = (m) => xform(m, (p) => V.sub(p, knee)), inb = [-0.105, 0, 0];
  arm.push(['white', a2(tube([V.add(knee, [-0.02, 0, 0]), V.add(V.lerp(knee, MW, 0.4), [-0.06, 0.012, 0]), V.add(V.lerp(knee, MW, 0.75), [-0.1, 0.012, 0]), V.add(MW, inb)], 0.03, 16, 7, { r2: 0.028, up: [0, 1, 0] }))], ['metal', a2(rod(V.add(MW, [-0.13, 0, 0]), V.add(MW, [0.07, 0, 0]), 0.018, 0.018, 16))]);
  arm.push(['rim', a2(lathe([[0, 0.03], [0, 0.084], [0.03, 0.088], [0.034, 0.03]], V.add(MW, [-0.085, 0, 0]), [1, 0, 0], 32))], ['dark', a2(rbox([0.05, 0.06, 0.09], V.add(MW, [-0.09, 0.075, -0.03]), 0.012))]); // brake
  node('mainLegR', [...parts, ['wing', back(m2(td.outer))], ['white', back(m2(td.inner))]], { pivot: MP, axis: [0, 0, 1] });
  node('mainArmR', arm, { pivot: V.sub(knee, MP), axis: [1, 0, 0], parent: 'mainLegR' });
  node('mainWheelR', wheel(MR, 0.098, 0.155, 10), { pivot: V.sub(MW, knee), axis: [1, 0, 0], parent: 'mainArmR' });
  // shock strut: body on the leg, rod on the arm (aimed at each other at runtime)
  const sTop = V.add(MP, [-0.0, -0.13, 0.05]), sBot = V.add(V.lerp(knee, MW, 0.55), [-0.075, 0.03, 0]), L = V.len(V.sub(sBot, sTop));
  node('shockR', [['white', rod([0, 0, 0], [0, 0, L * 0.6], 0.027, 0.027, 20)], ['white', rod([-0.02, 0, 0], [0.02, 0, 0], 0.02, 0.02, 12)]], { pivot: V.sub(sTop, MP), axis: [0, 0, 1], parent: 'mainLegR', aim: 'rodR' });
  node('rodR', [['chrome', rod([0, 0, 0], [0, 0, L * 0.62], 0.017, 0.017, 16)], ['white', rod([-0.02, 0, 0], [0.02, 0, 0], 0.02, 0.02, 12)]], { pivot: V.sub(sBot, knee), axis: [0, 0, 1], parent: 'mainArmR', aim: 'shockR' });
  const id = thick(inDoor, 0.01), hy = inDoor.P.filter((p) => Math.abs(p[0] - MG.xi) < 0.05).map((p) => p[1]), H = [MG.xi, Math.min(...hy), 4.2], li = (m) => xform(m, (p) => V.sub(p, H));
  node('mainDoorR', [['paint', li(id.outer)], ['white', li(id.inner)]], { pivot: H, axis: [0, 0, 1] });
  { const w = well(globalThis.DOORS.piece, 0.9); const lin = pick(flip(rbox([MG.xo - MG.xi + 0.04, 0.32, MG.s2 - MG.s0 + 0.04], [(MG.xo + MG.xi) / 2, 0.735, (MG.s2 + MG.s0) / 2], 0.02)), (p) => (p[1] < 0.7 ? 1 : -1)).inn; add('well', two(w), mirrorX(two(w)), lin, mirrorX(lin)); }
  // left side = mirror image
  for (const n of [...nodes]) if (/^(mainLeg|mainArm|mainWheel|shock|rod|mainDoor)R$/.test(n.name)) { const sw = (s) => s && s.replace(/R$/, 'L'); node(sw(n.name), n.prims.map(([k, m]) => [k, mirrorX(m)]), { pivot: [-n.pivot[0], n.pivot[1], n.pivot[2]], axis: n.axis, parent: sw(n.parent), aim: sw(n.aim) }); }
}
// the parts with a hinge are modelled in station coordinates unless they were already made relative
const REL = /Leg|Arm|Wheel|shock|rod|Door|fan|Fork/;
for (const n of nodes) if (!REL.test(n.name)) n.prims = n.prims.map(([k, m]) => [k, xform(m, (p) => V.sub(p, n.pivot))]);

// ===== interior shell handed to the cockpit builder =====
fs.writeFileSync(path.join(WORK, 'shape.json'), JSON.stringify({ n: 512, m: 512, note: '|x|, Y on (s, phi) grid' }));
{ const n = 1024, m = 512, B = new Float32Array(n * m * 3); for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const p = S.fus(((i + 0.5) / n) * 9.4, ((j + 0.5) / m) * TAU), k = (j * n + i) * 3; B[k] = p[0]; B[k + 1] = p[1]; B[k + 2] = S.winF(p); } fs.writeFileSync(path.join(WORK, 'fus.f32'), Buffer.from(B.buffer)); }
if (!process.argv.includes('--notex')) execFileSync('python', [path.join(ROOT, 'tools/gltf/sf50/paint.py'), WORK], { stdio: 'inherit' });

// ===== write =====
const doc = new Document(); doc.createBuffer(); const scene = doc.createScene('sf50');
const img = async (f, q = 90) => { const p = path.join(WORK, f); return fs.existsSync(p) ? await sharp(p).jpeg({ quality: q, chromaSubsampling: '4:4:4' }).toBuffer() : null; };
const TEX = {}; for (const f of ['fus_col.png', 'fus_nrm.png', 'wing_col.png', 'wing_nrm.png', 'tail_col.png', 'tail_nrm.png', 'nac_col.png', 'nac_nrm.png']) { const b = await img(f, /nrm/.test(f) ? 92 : 91); if (b) TEX[f] = doc.createTexture(f).setImage(b).setMimeType('image/jpeg'); }
const M = {
  paint: { t: 'fus', c: [1, 1, 1], r: 0.24, m: 0 }, paintP: { t: 'fus', noN: 1, r: 0.24, m: 0 }, paintW: { c: [0.855, 0.87, 0.88], r: 0.24, m: 0 }, wing: { t: 'wing', r: 0.26, m: 0 }, tail: { t: 'tail', r: 0.26, m: 0 }, nacelle: { t: 'nac', r: 0.24, m: 0 },
  white: { c: [0.86, 0.87, 0.87], r: 0.35, m: 0 }, glass: { c: [0.035, 0.042, 0.045], r: 0.04, m: 0, a: 0.55 }, seal: { c: [0.012, 0.012, 0.013], r: 0.55, m: 0 }, boot: { c: [0.05, 0.052, 0.055], r: 0.5, m: 0 },
  chrome: { c: [0.86, 0.87, 0.88], r: 0.12, m: 1 }, metal: { c: [0.55, 0.56, 0.57], r: 0.35, m: 1 }, duct: { c: [0.42, 0.43, 0.44], r: 0.45, m: 0.3 }, fan: { c: [0.42, 0.43, 0.45], r: 0.3, m: 0.95 },
  nozzle: { c: [0.2, 0.185, 0.17], r: 0.45, m: 0.9 }, dark: { c: [0.05, 0.05, 0.052], r: 0.6, m: 0 }, dark2: { c: [0.03, 0.03, 0.032], r: 0.7, m: 0 }, black: { c: [0.008, 0.008, 0.008], r: 0.9, m: 0 }, well: { c: [0.3, 0.31, 0.3], r: 0.7, m: 0 },
  tyre: { c: [0.022, 0.022, 0.023], r: 0.85, m: 0 }, rim: { c: [0.5, 0.51, 0.52], r: 0.38, m: 0.8 }, lens: { c: [0.75, 0.78, 0.8], r: 0.08, m: 0 }, navR: { c: [0.5, 0.02, 0.015], r: 0.08, m: 0 }, navG: { c: [0.02, 0.35, 0.09], r: 0.08, m: 0 }, beacon: { c: [0.45, 0.015, 0.01], r: 0.1, m: 0 },
};
const mats = {}; for (const [k, d] of Object.entries(M)) { const m = (mats[k] = doc.createMaterial(k).setRoughnessFactor(d.r).setMetallicFactor(d.m).setBaseColorFactor([...(d.t && TEX[d.t + '_col.png'] ? [1, 1, 1] : d.c || [0.85, 0.85, 0.85]), d.a || 1])); if (d.a) m.setAlphaMode('BLEND'); if (d.t && TEX[d.t + '_col.png']) { m.setBaseColorTexture(TEX[d.t + '_col.png']); if (!d.noN && TEX[d.t + '_nrm.png']) m.setNormalTexture(TEX[d.t + '_nrm.png']); } }
let tris = 0;
const makeMesh = (name, prims) => {
  const by = new Map(); for (const [k, m] of prims) { if (!m.I.length) continue; if (!by.has(k)) by.set(k, mesh()); append(by.get(k), m); }
  const G = doc.createMesh(name);
  for (const [k, m] of by) {
    if (m.P.some((p) => !p.every(Number.isFinite)) || m.N.some((p) => !p.every(Number.isFinite))) console.warn('NaN in', name, k);
    tris += m.I.length / 3; const acc = (a, t) => doc.createAccessor().setType(t).setArray(new Float32Array(a.flat()));
    G.addPrimitive(doc.createPrimitive().setMaterial(mats[k]).setAttribute('POSITION', acc(m.P, 'VEC3')).setAttribute('NORMAL', acc(m.N, 'VEC3')).setAttribute('TEXCOORD_0', acc(m.U, 'VEC2')).setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(m.I))));
  }
  return G;
};
scene.addChild(doc.createNode('airframe').setMesh(makeMesh('airframe', ext)));
const made = {}; for (const n of nodes) { made[n.name] = doc.createNode(n.name).setTranslation(n.pivot).setMesh(makeMesh(n.name, n.prims)).setExtras({ axis: n.axis, aim: n.aim }); }
for (const n of nodes) (n.parent ? made[n.parent] : scene).addChild(made[n.name]);
await doc.transform(weld(), quantize({ quantizePosition: 16, quantizeNormal: 10, quantizeTexcoord: 14 }));
await new NodeIO().registerExtensions(ALL_EXTENSIONS).write(OUT, doc);
console.log('sf50.glb', (fs.statSync(OUT).size / 1e6).toFixed(2), 'MB', tris, 'tris', nodes.length, 'moving nodes');
