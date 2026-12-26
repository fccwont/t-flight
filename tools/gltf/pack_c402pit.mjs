// Cessna 402C cockpit and cabin -> assets/models/c402_pit.glb + LICENSE, from two FlightGear cabins:
//   Cessna 310 "c310-family" (magnetic-eagle / TheFGFSEagle, GPL-3.0): lining, glareshield, panel, dials, yokes, pedestal, seats
//   Cessna 421 "Golden Eagle" (helijah, GPL-2.0-or-later): attitude indicator, HSI, radios, radar altimeter, compass
//
//   node tools/gltf/pack_c402pit.mjs [--raw | --fast]      --raw: conversion only (_dbg/c402w/raw.glb), --fast: quick light bake
//
// Sources (read only): _dbg/cand/c310, _dbg/fgga/Cessna-421-Golden-Eagle; working copy: _dbg/c402w/src.
// What is changed here:
//  - the 310's lining is bent onto our fuselage (assets/models/c402.glb): window openings land on the exterior's glass, everything
//    else keeps its distance to the skin; behind the crew the 310's rear window bay is repeated five times up to a new rear wall,
//    the cabin door gets the two trim halves that turn with the door
//  - its front seats are repeated as six single passenger seats
//  - panel 1.21 times wider, own instrument layout; faces with the 402C's ranges (airspeed in knots, manifold pressure, rpm, fuel
//    flow, EGT, CHT, oil, fuel, volts, amperes), dials per engine; switch panel with the 402C's switches
// pit frame: X right, Y up, Z aft (FlightGear y, z, x), the same as assets/models/c402.glb.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { parseAC } from './fgac.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), flag = (k) => process.argv.includes(k);
const C310 = path.join(ROOT, '_dbg/cand/c310/Models'), C421 = path.join(ROOT, '_dbg/fgga/Cessna-421-Golden-Eagle/Models/Interior/Panel/Instruments');
const WORK = '_dbg/c402w/src', DST = path.join(ROOT, WORK, 'Models'), INT = path.join(DST, 'Interior'), RAW = '_dbg/c402w/raw.glb', OUT = 'assets/models/c402_pit.glb';
const DEG = Math.PI / 180, clamp = (x, a, b) => Math.max(a, Math.min(b, x)), mix = (a, b, t) => a + (b - a) * t, smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const tab = (T) => (x) => { let i = 1; while (i < T.length - 1 && x > T[i][0]) i++; const [a, b] = T[i - 1], [c, d] = T[i]; return b + ((d - b) * (x - a)) / (c - a); }; // straight on beyond the ends
const sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len = (a) => Math.hypot(...a);
const lerp3 = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t), dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// ------------------------------------------------------------------------------------------------------------- AC3D in and out
function load(file) { // Map name -> { name, tex, crease, V: pit points, S: [{ flags, mat, refs: [[vertex, u, v]] }] }
  const ac = parseAC(file), out = new Map();
  const walk = (o, l) => {
    const L = o.loc.map((v, i) => v + l[i]);
    if (o.verts.length && o.surfs.length) out.set(o.name, { name: o.name, tex: o.texture, crease: o.crease, V: o.verts.map((v) => [-(v[2] + L[2]), v[1] + L[1], v[0] + L[0]]),
      S: o.surfs.map((s) => ({ flags: s.flags, mat: s.mat, refs: s.refs.map((r) => [r[0], r[1] * o.texrep[0] + o.texoff[0], r[2] * o.texrep[1] + o.texoff[1]]) })) });
    o.kids.forEach((k) => walk(k, L));
  };
  ac.roots.forEach((r) => walk(r, [0, 0, 0]));
  return out;
}
function save(file, from, list) {
  const head = fs.readFileSync(from, 'latin1').split(/\r?\n/).filter((l) => /^(AC3D|MATERIAL)/.test(l)), n = (v) => +v.toFixed(6), o = [...head, 'OBJECT world', `kids ${list.length}`];
  for (const b of list) {
    o.push('OBJECT poly', `name "${b.name}"`); if (b.tex) o.push(`texture "${b.tex}"`);
    o.push(`crease ${b.crease ?? 45}`, `numvert ${b.V.length}`); for (const p of b.V) o.push(`${n(p[2])} ${n(p[1])} ${n(-p[0])}`);
    o.push(`numsurf ${b.S.length}`); for (const s of b.S) { o.push(`SURF 0x${s.flags.toString(16)}`, `mat ${s.mat}`, `refs ${s.refs.length}`); for (const r of s.refs) o.push(`${r[0]} ${n(r[1])} ${n(r[2])}`); }
    o.push('kids 0');
  }
  fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, o.join('\n') + '\n');
}
const polys = (o) => o.S.filter((s) => (s.flags & 15) === 0 && s.refs.length > 2).map((s) => s.refs.map((r) => ({ p: o.V[r[0]], u: r[1], v: r[2] })));
// polygons -> object with shared vertices (smooth shading across them)
function toObj(name, P, { tex = 'interior.png', crease = 40, mat = 0, flags = 0x10 } = {}) {
  const key = new Map(), V = [], id = (p) => { const k = p.map((v) => Math.round(v * 4000)).join(); if (!key.has(k)) { key.set(k, V.length); V.push(p); } return key.get(k); }, S = [];
  for (const q of P) { const refs = q.map((c) => [id(c.p), c.u, c.v]).filter((r, i, a) => r[0] !== a[(i + 1) % a.length][0]); if (new Set(refs.map((r) => r[0])).size > 2) S.push({ flags, mat, refs }); }
  return { name, tex, crease, V, S };
}
const move = (o, d, name = o.name, f = null) => ({ ...o, name, V: o.V.map((p) => { const q = f ? f(p) : p; return [q[0] + d[0], q[1] + d[1], q[2] + d[2]]; }) });

// ------------------------------------------------------------------------------------------------------------ polygons
const cut = (P, f) => { const O = []; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], da = f(a.p), db = f(b.p); if (da >= 0) O.push(a); if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); O.push({ p: lerp3(a.p, b.p, t), u: mix(a.u, b.u, t), v: mix(a.v, b.v, t) }); } } return O; };
const area = (P) => { let n = [0, 0, 0]; for (let i = 1; i + 1 < P.length; i++) { const c = cross(sub(P[i].p, P[0].p), sub(P[i + 1].p, P[0].p)); n = n.map((v, k) => v + c[k] / 2); } return n; };
const both = (P, f) => [cut(P, f), cut(P, (p) => -f(p))].map((q) => (q.length > 2 && len(area(q)) > 1e-7 ? q : null));
const cen = (P) => [0, 1, 2].map((k) => P.reduce((s, q) => s + q.p[k], 0) / P.length);
function ears(P) { // concave outline -> triangles
  if (P.length === 3) return [P];
  const n = area(P), ax = [0, 1, 2].sort((a, b) => Math.abs(n[b]) - Math.abs(n[a]))[0], u = (ax + 1) % 3, w = (ax + 2) % 3, sg = Math.sign(n[ax]) || 1, q = P.map((c) => [c.p[u], c.p[w] * sg]), cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const I = [...P.keys()], T = []; let guard = 0;
  while (I.length > 3 && guard++ < 4000) {
    let best = -1, bq = -1;
    for (let i = 0; i < I.length; i++) { const a = I[(i + I.length - 1) % I.length], b = I[i], c = I[(i + 1) % I.length], s = cr(q[a], q[b], q[c]); if (s <= 1e-12) continue; if (I.some((j) => j !== a && j !== b && j !== c && cr(q[a], q[b], q[j]) > -1e-12 && cr(q[b], q[c], q[j]) > -1e-12 && cr(q[c], q[a], q[j]) > -1e-12)) continue; const e = Math.max(...[[a, b], [b, c], [c, a]].map(([x, y]) => (q[x][0] - q[y][0]) ** 2 + (q[x][1] - q[y][1]) ** 2)), k = s / e; if (k > bq) { bq = k; best = i; } }
    if (best < 0) { // only flat corners left: drop one
      const z = I.findIndex((b, i) => Math.abs(cr(q[I[(i + I.length - 1) % I.length]], q[b], q[I[(i + 1) % I.length]])) < 1e-10); if (z < 0) break; I.splice(z, 1); continue;
    }
    T.push([P[I[(best + I.length - 1) % I.length]], P[I[best]], P[I[(best + 1) % I.length]]]); I.splice(best, 1);
  }
  if (I.length === 3) T.push(I.map((i) => P[i])); else for (let k = 1; k + 1 < I.length; k++) T.push([P[I[0]], P[I[k]], P[I[k + 1]]]);
  return T;
}
// vertices of other polygons that lie on an edge become corners of it: bent surfaces stay closed
function conform(L, tol = 0.0006) {
  const key = new Map(), V = []; for (const P of L) for (const c of P) { const k = c.p.map((v) => Math.round(v * 5000)).join(); if (!key.has(k)) { key.set(k, 1); V.push(c.p); } }
  V.sort((a, b) => a[2] - b[2]); const Z = V.map((p) => p[2]), at = (z) => { let a = 0, b = Z.length; while (a < b) { const m = (a + b) >> 1; if (Z[m] < z) a = m + 1; else b = m; } return a; };
  return L.map((P) => { const O = []; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], d = sub(b.p, a.p), l2 = dot(d, d), H = []; O.push(a); if (l2 < 1e-8) continue; const lo = Math.min(a.p[2], b.p[2]) - tol, hi = Math.max(a.p[2], b.p[2]) + tol;
    for (let k = at(lo); k < Z.length && Z[k] <= hi; k++) { const e = sub(V[k], a.p), t = dot(e, d) / l2; if (t < 0.002 || t > 0.998) continue; if (len(sub(e, d.map((v) => v * t))) < tol) H.push([t, V[k]]); }
    H.sort((x, y) => x[0] - y[0]); let last = -1; for (const [t, p] of H) { if (t - last < 0.001) continue; last = t; O.push({ p, u: mix(a.u, b.u, t), v: mix(a.v, b.v, t) }); } } return O; });
}

// ---------------------------------------------------------------------------------------------------- our fuselage, the 310's lining
const triBin = (T, w = 0.05) => { const B = new Map(); for (const t of T) { const e = [sub(t[1], t[0]), sub(t[2], t[0])], n = cross(...e), l = len(n); if (l < 1e-10) continue; const r = { a: t[0], e1: e[0], e2: e[1], n: n.map((v) => v / l) }, z = t.map((p) => p[2]); for (let k = Math.floor(Math.min(...z) / w); k <= Math.floor(Math.max(...z) / w); k++) (B.get(k) || B.set(k, []).get(k)).push(r); } return { B, w }; };
// all hits of a ray in the plane Z = const: [[distance, |normal . direction|]]
function rays({ B, w }, o, d, lim = 0.25) {
  const H = []; for (const t of B.get(Math.floor(o[2] / w)) || []) {
    const c = Math.abs(dot(t.n, d)); if (c < lim) continue;
    const h = cross(d, t.e2), a = dot(t.e1, h); if (Math.abs(a) < 1e-12) continue; const s = sub(o, t.a), u = dot(s, h) / a; if (u < -1e-5 || u > 1.00001) continue; const q = cross(s, t.e1), v = dot(d, q) / a; if (v < -1e-5 || u + v > 1.00001) continue; const r = dot(t.e2, q) / a; if (r > 0) H.push([r, c]);
  } return H;
}
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS), skinT = [], paneT = [], glassL = [];
{ // skin and window panes of the exterior
  const doc = await io.read(path.join(ROOT, 'assets/models/c402.glb')), glass = paneT;
  const walk = (n, obj) => { obj = n.getExtras()?.obj ?? obj; const m = n.getMesh(); if (m && /^(fuselage|porteB|porteH|vitres|portevitre)$/.test(obj || '')) { const W = n.getWorldMatrix(); for (const pr of m.listPrimitives()) { const P = pr.getAttribute('POSITION'), I = pr.getIndices(), e = [], pt = (i) => { P.getElement(i, e); return [0, 1, 2].map((r) => W[r] * e[0] + W[r + 4] * e[1] + W[r + 8] * e[2] + W[r + 12]); }; const N = I ? I.getCount() : P.getCount(); for (let k = 0; k < N; k += 3) { const t = [0, 1, 2].map((j) => pt(I ? I.getScalar(k + j) : k + j)); if (Math.max(...t.map((p) => p[2])) < -3.6 || Math.min(...t.map((p) => p[2])) > 1.8) continue; (/vitre/.test(obj) ? glass : skinT).push(t); } } } n.listChildren().forEach((c) => walk(c, obj)); };
  for (const s of doc.getRoot().listScenes()) s.listChildren().forEach((c) => walk(c, ''));
  // outlines of the panes on the right side
  const key = new Map(), V = [], id = (p) => { const k = p.map((v) => Math.round(v * 2e4)).join(); if (!key.has(k)) { key.set(k, V.length); V.push(p); } return key.get(k); }, E = new Map(), nb = new Map();
  for (const t of glass) { const r = t.map(id); if (new Set(r).size < 3) continue; for (let i = 0; i < 3; i++) { const a = r[i], b = r[(i + 1) % 3], k = a < b ? a + '_' + b : b + '_' + a; E.set(k, (E.get(k) || 0) + 1); } }
  for (const [k, c] of E) if (c === 1) { const [a, b] = k.split('_').map(Number); (nb.get(a) || nb.set(a, []).get(a)).push(b); (nb.get(b) || nb.set(b, []).get(b)).push(a); }
  const seen = new Set(); for (const s of nb.keys()) { if (seen.has(s)) continue; const l = [s]; seen.add(s); let c = s; for (;;) { const n = nb.get(c).find((x) => !seen.has(x)); if (n == null) break; seen.add(n); l.push(n); c = n; } const L = l.map((i) => V[i]); if (L.length > 8 && L[0][0] > 0) glassL.push(L); }
  glassL.sort((a, b) => a.reduce((s, p) => s + p[2], 0) / a.length - b.reduce((s, p) => s + p[2], 0) / b.length); // windscreen, side window, w1 .. w5
  if (glassL.length !== 7) throw new Error('window panes: ' + glassL.length);
}
const SKIN = triBin(skinT), PANE = triBin(paneT), A310 = load(path.join(C310, 'c310a.ac')), get310 = (n) => { const o = A310.get(n); if (!o) throw new Error('c310a: ' + n); return o; };

const OFF = 0.015, ZB = 0.0175, J = 1.485, ZJ = -1.48, ZR = 1.42; // lining - skin distance; belt height of the 310; joint front / rear part (310, ours); rear wall
// pane k at station z: [bottom point, top point]
const paneAt = (k, z) => { const L = glassL[k], H = []; for (let i = 0; i < L.length; i++) { const a = L[i], b = L[(i + 1) % L.length]; if ((a[2] < z) !== (b[2] < z)) H.push(lerp3(a, b, (z - a[2]) / (b[2] - a[2]))); } H.sort((a, b) => a[1] - b[1]); return [H[0], H[H.length - 1]]; };
const span = glassL.map((L) => [Math.min(...L.map((p) => p[2])), Math.max(...L.map((p) => p[2]))]), MARG = 0.004;
const beltT = [], topT = []; // window bottom line / top angle along the cabin
for (let k = 1; k < 7; k++) for (const f of k === 6 ? [0.2, 0.6] : [0.2, 0.8]) { const z = mix(...span[k], f), [lo] = paneAt(k, z); beltT.push([z, lo[1] + MARG]); }
const yb = (z) => (z < beltT[0][0] ? beltT[0][1] : tab(beltT)(z));
for (let k = 1; k < 7; k++) for (const f of [0.2, 0.8]) { const z = mix(...span[k], f), [, hi] = paneAt(k, z); topT.push([z, Math.atan2(hi[1] - MARG - yb(z), hi[0]) / DEG]); }
const thTop = tab(topT);
// distance axis -> skin along the angle th (deg) at station z, measured from the belt height, and the lining's place in it
const memo = new Map();
function skinR(z, th, y0 = yb(z)) {
  if (th > 80 && z > -1) { const r = skinR(z, 80, y0), s = Math.sin(80 * DEG) / Math.sin(th * DEG); return r && [r[0] * s, r[1]]; }
  const k = `${z.toFixed(5)}_${th.toFixed(4)}_${y0.toFixed(5)}`; if (memo.has(k)) return memo.get(k);
  const d = [Math.cos(th * DEG), Math.sin(th * DEG), 0], nose = z < -2.7 && th > 3, hit = (B) => rays(B, [0.0007, y0, z], d, nose ? 0.1 : 0.25).filter((h) => h[0] > (nose ? 0.03 : 0.12)).sort((p, q) => p[0] - q[0])[0], S = hit(SKIN), G = hit(PANE), H = S && (!G || S[0] - G[0] < 0.05) ? S : G && [G[0] + 0.007 / G[1], G[1]];
  const r = H ? [H[0], Math.min(2.2, 1 / H[1])] : null;
  memo.set(k, r); return r;
}
const lin = (z, th) => { const r = skinR(z, th); if (!r) return null; return r[0] - OFF * r[1]; };
const halfW = (z, y) => { const r = skinR(z, 0, y); return r ? r[0] - OFF * r[1] : null; };

// the 310's envelope: lining + glass, with the posts between the panes bridged from glass edge to glass edge
const strip = (a, b) => { const T = []; for (let i = 0; i + 1 < a.length; i++) T.push([a[i], a[i + 1], b[i]], [a[i + 1], b[i + 1], b[i]]); return T; };
const WS_REAR = [[0.623, 0.0, 0.436], [0.627, 0.051, 0.494], [0.613, 0.211, 0.589], [0.583, 0.328, 0.658], [0.548, 0.395, 0.699], [0.518, 0.443, 0.713]], SW_FRONT = [[0.643, 0.0, 0.646], [0.639, 0.054, 0.613], [0.633, 0.175, 0.678], [0.606, 0.317, 0.763], [0.578, 0.382, 0.802], [0.547, 0.439, 0.847]];
const SW_REAR = [[0.675, 0.0, 1.403], [0.675, 0.051, 1.434], [0.672, 0.13, 1.434], [0.636, 0.313, 1.434], [0.618, 0.347, 1.434], [0.587, 0.401, 1.384]], RW_FRONT = [[0.67, 0.0, 1.569], [0.672, 0.051, 1.538], [0.669, 0.124, 1.538], [0.634, 0.305, 1.537], [0.609, 0.351, 1.537], [0.584, 0.385, 1.574]];
const env = [...strip(WS_REAR, SW_FRONT), ...strip(SW_REAR, RW_FRONT)];
for (const n of ['Interior', 'CabinDoorInterior', 'WindshieldInterior', 'RightForwardWindowInterior', 'RightRearWindowInterior']) for (const P of polys(get310(n))) for (const t of ears(P)) env.push(t.map((c) => c.p));
const ENV = triBin(env), WALL = triBin([...polys(get310('Interior')), ...polys(get310('CabinDoorInterior'))].flatMap((P) => ears(P).map((t) => t.map((c) => c.p))));
function envR(z, th) { const at = (a) => { const H = rays(ENV, [0.0005, ZB, z], [Math.cos(a * DEG), Math.sin(a * DEG), 0], 0.12); return H.length ? Math.max(...H.map((h) => h[0])) : null; }; const r = at(th); if (r != null) return r; for (let d = 1; d < 25; d += 1) { const a = at(th - d), b = at(th + d); if (a != null || b != null) return a ?? b; } return null; }
const wall310 = tab([[0.17, 0.527], [0.3, 0.53], [0.45, 0.553], [0.545, 0.57], [0.75, 0.588], [0.9, 0.594], [1.1, 0.604], [1.3, 0.611], [1.5, 0.611], [1.8, 0.592], [2.157, 0.566]]); // half width of its side walls
const floor310 = tab([[0.17, -0.615], [0.2, -0.632], [0.54, -0.71], [0.972, -0.672], [0.988, -0.613], [1.57, -0.6], [2.157, -0.585]]);
const DY = -0.147, DP = -0.01, DZ = -3.0; // furniture: down 14.7 cm (panel, pedestal, yokes 1 cm more), 3.00 m forward

// --------------------------------------------------------------------------------------- 310 (station, angle) -> ours, front part
const RAD = 0.62, uv2 = (p) => [p[2], Math.atan2(p[1] - ZB, Math.abs(p[0])) * RAD], ours2 = (p) => [p[2], Math.atan2(p[1] - yb(p[2]), Math.abs(p[0])) * RAD];
const nearest = (L, q) => L.reduce((b, p, i) => (dist(p, q) < dist(L[b], q) ? i : b), 0);
function pairLoop(L, An, M, Bn) { // corners An of loop L <-> corners Bn of loop M (same order), in between by length
  const n = An.length, ia = An.map((q) => nearest(L, q)), ib = Bn.map((q) => nearest(M, q)), out = [];
  const chain = (K, i, j, mid) => { const f = (s) => { const o = [K[i]]; let k = i; while (k !== j) { k = (k + s + K.length) % K.length; o.push(K[k]); } return o; }, a = f(1), b = f(-1); return a.some((p) => mid.includes(p)) ? b : a; };
  const at = (C, t) => { const l = [0]; for (let i = 1; i < C.length; i++) l.push(l[i - 1] + dist(C[i], C[i - 1])); const s = t * l[l.length - 1]; let i = 1; while (i < C.length - 1 && l[i] < s) i++; return lerp3(C[i - 1], C[i], (s - l[i - 1]) / Math.max(1e-9, l[i] - l[i - 1])); };
  for (let k = 0; k < n; k++) { const oth = (I, K) => I.filter((_, m) => m !== k && m !== (k + 1) % n).map((i) => K[i]), a = chain(L, ia[k], ia[(k + 1) % n], oth(ia, L)), b = chain(M, ib[k], ib[(k + 1) % n], oth(ib, M)), N = Math.max(4, a.length); for (let i = 0; i < N; i++) out.push([at(a, i / N), at(b, i / N)]); }
  return out;
}
const L310ws = [[0.022, 0.112, -0.018], [0.022, 0.172, 0.043], [0.022, 0.358, 0.276], [0.022, 0.521, 0.555], [0.211, 0.518, 0.565], [0.375, 0.504, 0.616], [0.435, 0.49, 0.669], [0.474, 0.478, 0.711], [0.518, 0.443, 0.713], [0.548, 0.395, 0.699], [0.583, 0.328, 0.658], [0.606, 0.26, 0.619], [0.613, 0.211, 0.589], [0.627, 0.051, 0.494], [0.626, 0.029, 0.468], [0.623, 0.018, 0.436], [0.594, 0.017, 0.285], [0.578, 0.017, 0.21], [0.559, 0.021, 0.153], [0.533, 0.026, 0.114], [0.468, 0.041, 0.044], [0.333, 0.066, -0.016], [0.228, 0.097, -0.02], [0.095, 0.109, -0.019]];
const L310sw = [[0.587, 0.411, 1.28], [0.587, 0.401, 1.384], [0.597, 0.382, 1.417], [0.618, 0.347, 1.434], [0.636, 0.313, 1.434], [0.672, 0.13, 1.434], [0.675, 0.051, 1.434], [0.675, 0.03, 1.424], [0.675, 0.019, 1.403], [0.675, 0.019, 1.281], [0.666, 0.018, 1.004], [0.653, 0.018, 0.775], [0.643, 0.018, 0.646], [0.641, 0.024, 0.631], [0.639, 0.04, 0.616], [0.639, 0.054, 0.613], [0.638, 0.068, 0.615], [0.633, 0.175, 0.678], [0.606, 0.317, 0.763], [0.578, 0.382, 0.802], [0.553, 0.423, 0.826], [0.547, 0.439, 0.847], [0.548, 0.445, 0.886], [0.563, 0.434, 1.019]];
const L310rw = [[0.542, 0.333, 2.16], [0.544, 0.325, 2.181], [0.553, 0.308, 2.196], [0.567, 0.286, 2.201], [0.582, 0.264, 2.195], [0.608, 0.195, 2.156], [0.631, 0.093, 2.098], [0.634, 0.04, 2.068], [0.635, 0.027, 2.053], [0.637, 0.02, 2.034], [0.652, 0.02, 1.84], [0.67, 0.019, 1.569], [0.672, 0.03, 1.548], [0.672, 0.051, 1.538], [0.669, 0.124, 1.538], [0.634, 0.305, 1.537], [0.609, 0.351, 1.537], [0.593, 0.374, 1.55], [0.584, 0.385, 1.574], [0.566, 0.358, 1.879]];
const shrink = (L, m) => { const c = [0, 1, 2].map((k) => (Math.min(...L.map((p) => p[k])) + Math.max(...L.map((p) => p[k]))) / 2); return L.map((p) => { const d = sub(p, c), l = len(d); return p.map((v, k) => v - (d[k] / l) * m); }); }; // opening a little smaller than the glass
const pairs = [...pairLoop(L310ws, [[0.022, 0.521, 0.555], [0.518, 0.443, 0.713], [0.627, 0.051, 0.494], [0.022, 0.112, -0.018]], glassL[0], [[0.037, 0.373, -2.419], [0.66, 0.196, -2.429], [0.747, -0.134, -2.7], [0.037, -0.043, -2.978]]),
  ...pairLoop(L310sw, [[0.641, 0.024, 0.631], [0.675, 0.03, 1.424], [0.597, 0.382, 1.417], [0.553, 0.423, 0.826]], shrink(glassL[1], MARG), [[0.782, -0.1, -2.33], [0.79, -0.115, -1.675], [0.674, 0.261, -1.703], [0.64, 0.278, -2.165]])].map(([a, b]) => [uv2(a), ours2(b)]);
const thTop310 = tab([[1.485, 32.3], [1.574, 32.2], [1.879, 31.0], [2.16, 30.2]]);
const rearTh = (Z, th, z) => { const a = thTop310(Z), b = thTop(z); return th < a ? (th * b) / a : 90 - ((90 - th) * (90 - b)) / (90 - a); };
for (const th of [0, 8, 16, 24, 32, 40, 50, 62, 75, 90]) pairs.push([[J, th * DEG * RAD], [ZJ, rearTh(J, th, ZJ) * DEG * RAD]]);
for (const Z of [0.64, 0.8, 1.02, 1.28]) pairs.push([[Z, 90 * DEG * RAD], [tab([[0.555, -2.419], [J, ZJ]])(Z), 90 * DEG * RAD]]);
for (const th of [66, 78]) for (const Z of [0.85, 1.15]) pairs.push([[Z, th * DEG * RAD], [tab([[0.555, -2.419], [J, ZJ]])(Z), (th - 1) * DEG * RAD]]);
const TPS = (() => { // thin plate through the pairs
  const P = pairs.filter(([a], i) => !pairs.slice(0, i).some(([b]) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.004)), n = P.length, U = (r2) => (r2 < 1e-12 ? 0 : r2 * Math.log(r2)), N = n + 3, A = Array.from({ length: N }, () => new Float64Array(N + 2));
  for (let i = 0; i < n; i++) { const [a, b] = P[i]; for (let j = 0; j < n; j++) A[i][j] = U((a[0] - P[j][0][0]) ** 2 + (a[1] - P[j][0][1]) ** 2) + (i === j ? 1e-5 : 0); A[i][n] = 1; A[i][n + 1] = a[0]; A[i][n + 2] = a[1]; A[n][i] = 1; A[n + 1][i] = a[0]; A[n + 2][i] = a[1]; A[i][N] = b[0]; A[i][N + 1] = b[1]; }
  for (let c = 0; c < N; c++) { let p = c; for (let r = c + 1; r < N; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r; [A[c], A[p]] = [A[p], A[c]]; for (let r = 0; r < N; r++) { if (r === c) continue; const f = A[r][c] / A[c][c]; if (f) for (let k = c; k < N + 2; k++) A[r][k] -= f * A[c][k]; } }
  const W = A.map((r, i) => [r[N] / r[i], r[N + 1] / r[i]]);
  return (x, s) => { const o = [0, 1].map((k) => W[n][k] + W[n + 1][k] * x + W[n + 2][k] * s); for (let i = 0; i < n; i++) { const u = U((x - P[i][0][0]) ** 2 + (s - P[i][0][1]) ** 2); o[0] += W[i][0] * u; o[1] += W[i][1] * u; } return o; };
})();

// place a lining point: station z, above the belt by angle and depth below the envelope, below it by height and share of the half width
const polar = (z, th, depth, sg) => { const r = lin(z, th); if (r == null) throw new Error(`no skin at z ${z.toFixed(3)} angle ${th.toFixed(1)}`); const q = r - depth; return [sg * q * Math.cos(th * DEG), yb(z) + q * Math.sin(th * DEG), z]; };
function lower(p, z, fl, top = yb(z)) { // p = 310 point below the belt, fl = our floor height under it, top = our height of the belt line there
  const Z = p[2], f0 = floor310(Z), t = (p[1] - f0) / (ZB - f0), y = fl + t * (top - fl), w = halfW(z, Math.max(y, -0.93)), Wg = envR(clamp(Z, 0.6, 2.1), 0.8) ?? 0.665, d = Math.max(0, Wg - wall310(Z)) * (0.35 + 0.65 * clamp(t, 0, 1));
  const a = Math.abs(p[0]), c = 0.125; // round the pedestal (narrower than c) nothing is widened
  return [Math.sign(p[0]) * (a <= c ? a : c + ((a - c) * (w - d - c)) / (wall310(Z) - c)), y, z];
}
const lowZ = tab([[0.17, 0.17 + DZ], [1.0, 1.0 + DZ], [J, ZJ]]), floorFront = (Z) => floor310(Z) + DY;
function mapFront(p) {
  const Z = p[2], sg = Math.sign(p[0]) || 1;
  if (Z > J - 1e-6) return mapRear(p, (x) => ZJ + (x - J));
  if (p[1] < ZB) { // up to the windscreen the belt line follows the foot of the glass
    const [zb, sb] = TPS(Z, 0), z = mix(lowZ(Z), zb, smooth(1 - (ZB - p[1]) / 0.2)), ab = sb / RAD, top = Math.abs(ab) < 0.004 ? yb(zb) : yb(zb) + Math.sin(ab) * lin(zb, ab / DEG); return lower(p, z, floorFront(Z), top);
  }
  const th = Math.atan2(p[1] - ZB, Math.abs(p[0])) / DEG, r = Math.hypot(p[0], p[1] - ZB), [z, s] = TPS(Z, th * DEG * RAD), R = envR(Z, th) ?? r;
  return polar(z, Math.min(90, s / RAD / DEG), Math.max(-0.004, R - r), sg);
}
const FLR = floor310(J) + DY;
function mapRear(p, f, fl2 = f) {
  const Z = p[2], sg = Math.sign(p[0]) || 1;
  if (p[1] < ZB) return lower(p, fl2(Z, p[1]), FLR);
  const z = f(Z), th = Math.atan2(p[1] - ZB, Math.abs(p[0])) / DEG, r = Math.hypot(p[0], p[1] - ZB), R = envR(clamp(Z, 1.4855, 2.2), th) ?? r;
  return polar(z, rearTh(Z, th, z), Math.max(-0.004, R - r), sg);
}

// ----------------------------------------------------------------------------------------------------------------- the lining
const GX = []; for (let x = 0.1; x < 2.3; x += 0.1165) GX.push(x);
const isOpen = (() => { const seg = [L310ws, L310sw, L310rw].flatMap((L) => L.map((a, i) => [a, L[(i + 1) % L.length]])); const left = [[0.636, 0.313, 1.434], [0.614, 0.276, 0.739], [0.616, 0.269, 0.741], [0.629, 0.253, 0.805], [0.647, 0.212, 0.972], [0.65, 0.201, 0.985], [0.654, 0.187, 0.995], [0.657, 0.171, 1.0], [0.66, 0.156, 1.001], [0.665, 0.048, 0.991], [0.665, 0.023, 0.993], [0.666, 0.018, 1.004]]; for (let i = 1; i + 1 < left.length; i++) seg.push([left[i], left[i + 1]]); return (p) => { const q = [Math.abs(p[0]), p[1], p[2]]; return seg.some(([a, b]) => { const d = sub(b, a), t = clamp(dot(sub(q, a), d) / Math.max(1e-9, dot(d, d)), 0, 1); return dist(q, lerp3(a, b, t)) < 0.0025; }); }; })();
function fine(L) { // grid along the cabin, across height below the belt and by angle above it
  let P = L.flatMap((q) => (q.length > 3 ? ears(q) : [q]));
  const slice = (f) => { const O = []; for (const q of P) { const s = q.map((c) => f(c.p)); if (Math.min(...s) > -1e-4 || Math.max(...s) < 1e-4) O.push(q); else O.push(...both(q, f).filter(Boolean)); } P = O; };
  slice((p) => p[0]); slice((p) => p[1] - ZB); for (const x of GX) slice((p) => p[2] - x);
  for (const y of [-0.12, -0.25, -0.38, -0.51]) slice((p) => p[1] - y);
  for (const a of [14, 28, 42, 54, 66, 78]) for (const s of [1, -1]) { const c = Math.cos(a * DEG), n = Math.sin(a * DEG); P = P.flatMap((q) => { const m = cen(q); if (m[0] * s <= 0 || m[1] < ZB) return [q]; const f = (p) => (p[1] - ZB) * c - Math.abs(p[0]) * n, v = q.map((k) => f(k.p)); return Math.min(...v) > -1e-4 || Math.max(...v) < 1e-4 ? [q] : both(q, f).filter(Boolean); }); }
  return conform(P);
}
const src = (n) => polys(get310(n)), interior = src('Interior');
const front310 = fine([...interior, ...src('CabinDoorInterior')].map((P) => cut(P, (p) => J - p[2])).filter((q) => q.length > 2 && len(area(q)) > 1e-8));
const rearSrc = interior.map((P) => cut(cut(P, (p) => -p[0]), (p) => p[2] - J)).filter((q) => q.length > 2 && len(area(q)) > 1e-8);
const half310 = fine(rearSrc.map((P) => cut(P, (p) => 1.878 - p[2])).filter((q) => q.length > 2 && len(area(q)) > 1e-8));
const tail310 = fine(rearSrc.map((P) => cut(cut(P, (p) => p[2] - 1.878), (p) => 2.2455 - p[2])).filter((q) => q.length > 2 && len(area(q)) > 1e-8).filter((q) => { const n = area(q), c = cen(q); return !(c[2] > 2.1 && Math.abs(n[2]) > 0.75 * len(n)); }));
const lining = []; // { q: polygon in our frame, open: [corner is on a window edge] }
const put = (L, f, flip) => { for (const P of L) { const q = P.map((c) => ({ p: f(c.p), u: c.u, v: c.v, open: isOpen(c.p) })); lining.push(flip ? q.reverse() : q); } };
put(front310, mapFront, false); const FRONT = lining.length;
const mids = [ZJ, ...[2, 3, 4, 5].map((k) => (span[k][1] + span[k + 1][0]) / 2), ZR];
for (let k = 0; k < 5; k++) {
  const [a, b] = span[k + 2], a1 = a + MARG, b1 = b - MARG, c = k < 4 ? (a1 + b1) / 2 : a1 + ((1.878 - 1.5375) * (b1 - a1)) / (2.201 - 1.5375);
  const f1 = tab([[J, mids[k]], [1.5375, a1], [1.878, c]]), f2 = tab([[J, mids[k + 1]], [1.5375, b1], [1.878, c]]), end = tab([[1.878, c], [2.201, b1], [2.2455, ZR]]);
  const low = (Z, y) => c + ((Z - 1.878) / (mix(2.157, 2.236, clamp((y + 0.59) / (ZB + 0.59), 0, 1)) - 1.878)) * (ZR - c);
  for (const s of [1, -1]) { // left as it is, right mirrored
    const X = (p) => [p[0] * s, p[1], p[2]];
    put(half310, (p) => mapRear(X(p), f1), s < 0);
    if (k < 4) put(half310, (p) => mapRear(X(p), f2), s > 0); else put(tail310, (p) => { const q = mapRear(X(p), end, low); q[2] = Math.min(q[2], ZR); return q; }, s < 0);
  }
}
// joint of front and rear part: on the right the 310's cabin door ends there and its edge runs up to 3 cm beside the mirrored wall:
// it is laid on the edge of the rear part and takes over its corners (loose edges would be pulled apart by the ironing below)
{
  const at = (p) => Math.abs(p[2] - ZJ) < 1e-5, k = (p) => p.map((v) => Math.round(v * 1e4)).join(); let sewn = 0;
  for (const sg of [1, -1]) {
    const nb = new Map(), P = new Map(), side = (p) => p[0] * sg > -1e-6;
    for (const q of lining.slice(FRONT)) for (let i = 0; i < q.length; i++) { const a = q[i].p, b = q[(i + 1) % q.length].p, A = k(a), B = k(b); if (A === B || !at(a) || !at(b) || !side(a) || !side(b)) continue; P.set(A, a); P.set(B, b); (nb.get(A) || nb.set(A, new Set()).get(A)).add(B); (nb.get(B) || nb.set(B, new Set()).get(B)).add(A); }
    let c = [...P.keys()].filter((q) => Math.abs(P.get(q)[0]) < 1e-3).sort((a, b) => P.get(b)[1] - P.get(a)[1])[0]; const C = [P.get(c)], seen = new Set([c]);
    for (;;) { const n = [...nb.get(c)].find((x) => !seen.has(x)); if (n == null) break; seen.add(n); C.push(P.get(n)); c = n; }
    if (C.length < 20) throw new Error('joint of the lining: ' + C.length);
    const near = (p) => { let b = { d: 0.045 }; for (let i = 0; i + 1 < C.length; i++) { const d = sub(C[i + 1], C[i]), t = clamp(dot(sub(p, C[i]), d) / Math.max(1e-12, dot(d, d)), 0, 1), x = lerp3(C[i], C[i + 1], t), l = dist(x, p); if (l < b.d) b = { d: l, s: i + t, p: x }; } if (b.p) for (const j of [Math.floor(b.s), Math.ceil(b.s)]) if (dist(C[j], b.p) < 0.0015) { b.p = C[j]; b.s = j; } return b; }; // (on a corner when it is that close: the same point must stay one point)
    for (let n = 0; n < FRONT; n++) {
      const q = lining[n]; if (!q.some((e) => at(e.p) && side(e.p))) continue;
      for (const e of q) if (at(e.p) && side(e.p)) { const b = near(e.p); if (b.p) { e.p = b.p; e.s = b.s; } }
      const o = []; q.forEach((e, i) => { o.push(e); const f = q[(i + 1) % q.length]; if (e.s == null || f.s == null) return; const J1 = C.map((_, j) => j).filter((j) => j > Math.min(e.s, f.s) + 1e-4 && j < Math.max(e.s, f.s) - 1e-4); if (e.s > f.s) J1.reverse(); for (const j of J1) { const t = (j - e.s) / (f.s - e.s); o.push({ p: C[j], u: mix(e.u, f.u, t), v: mix(e.v, f.v, t), open: false }); sewn++; } });
      for (const e of o) delete e.s; lining[n] = o;
    }
  }
  for (let n = lining.length - 1; n >= 0; n--) if (lining[n].length < 3 || len(area(lining[n])) < 1e-8 || (n < FRONT && lining[n].every((c) => at(c.p)))) lining.splice(n, 1); // (flattened strips and the end faces of the door)
  console.log('joint sewn, corners taken over', sewn);
}
// posts beside and between the windows: folds of the bent sheet ironed out, window edges stay
{
  const key = (p) => p.map((v) => Math.round(v * 4000)).join(), V = new Map(), ang = (p) => Math.atan2(p[1] - yb(p[2]), Math.abs(p[0])), post = (p) => p[2] > -2.86 && p[2] < 1.36 && Math.abs(p[0]) > 0.42 && p[1] > yb(p[2]) + 0.012;
  const C = conform(lining); lining.length = 0; for (const q of C) lining.push(q);
  for (const q of lining) for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length], A = key(a.p), B = key(b.p); if (!V.has(A)) V.set(A, { p: a.p, fix: !post(a.p), nb: new Map() }); if (!V.has(B)) V.set(B, { p: b.p, fix: !post(b.p), nb: new Map() }); if (A === B) continue; const v = V.get(A), w = V.get(B); if (a.open) v.fix = true; if (b.open) w.fix = true; if (!v.uv) v.uv = [a.u, a.v]; else if (Math.max(Math.abs(v.uv[0] - a.u), Math.abs(v.uv[1] - a.v)) > 0.03) v.seam = true; v.nb.set(B, w); w.nb.set(A, v); }
  let nb = 0; for (const v of V.values()) if (v.seam && !v.fix) { const a = ang(v.p), t = a / DEG - thTop(v.p[2]); if (t > 1.5 && t < 12) { v.th = a; nb++; } } // border trim / headliner: only in and out, or it rises to a peak at every post
  if (nb < 40) throw new Error('border of the window trim: ' + nb);
  for (let it = 0; it < 14; it++) for (const v of V.values()) { if (v.fix || v.nb.size < 3) continue; let w = 0, s = [0, 0, 0]; for (const n of v.nb.values()) { const k = 1 / Math.max(0.004, dist(n.p, v.p)); w += k; s = s.map((x, i) => x + n.p[i] * k); } v.q = lerp3(v.p, s.map((x) => x / w), 0.5); if (v.th != null) { const z = v.p[2], r = Math.hypot(v.q[0], v.q[1] - yb(z)); v.q = [Math.sign(v.p[0]) * r * Math.cos(v.th), yb(z) + r * Math.sin(v.th), z]; } v.p = v.q; }
  for (const q of lining) for (const c of q) { const v = V.get(key(c.p)); if (v?.q) c.n = v.q; } for (const q of lining) for (const c of q) if (c.n) { c.p = c.n; delete c.n; }
}
// leftovers of the 310 above the belt: the ribbed top of its cabin door becomes headliner; the pale rim of that door and the brown edge
// of the rear bulkhead take the colour of the window trim (u, v = place in the picture)
{
  let n = 0; for (const q of lining) {
    const c = cen(q); if (c[1] < yb(c[2]) + 0.005) continue;
    const u = q.reduce((s, e) => s + e.u, 0) / q.length, v = 1 - q.reduce((s, e) => s + e.v, 0) / q.length, over = Math.atan2(c[1] - yb(c[2]), Math.abs(c[0])) / DEG - thTop(c[2]);
    const top = u > 0.24 && u < 0.412 && v > 0.494 && v < 0.549 && over > 3, rim = u > 0.543 && v > 0.294 && v < 0.393, bulk = c[2] > 1.3 && u > 0.45 && u < 0.545 && v > 0.22 && v < 0.375;
    if (top || (rim && over > 6)) for (const e of q) { e.u = 0.0965 + (e.p[2] + 1.96) * 0.21; e.v = 1 - clamp(0.206 + (Math.abs(e.p[0]) - 0.41) * 0.2, 0.18, 0.225); }
    else if (rim || bulk) for (const e of q) { e.u = 0.245; e.v = 0.53; } else continue;
    n++;
  }
  if (n < 60) throw new Error('leftovers of the 310: ' + n); console.log('leftovers recoloured', n);
}
// rear wall: rows between equal heights of the last frame, vinyl and tartan of the side wall below the belt, headliner above
{
  const R = new Map(); for (const q of lining) for (const c of q) if (Math.abs(c.p[2] - ZR) < 0.004 && c.p[0] > 0) { const k = Math.round(c.p[1] * 400); if (!R.has(k) || R.get(k)[0] < c.p[0]) R.set(k, [c.p[0], c.p[1]]); }
  let E = [...R.values()].sort((a, b) => a[1] - b[1]).filter((p, i, a) => !i || p[1] - a[i - 1][1] > 0.012); const top = lin(ZR, 90); E = E.filter((p) => p[1] < yb(ZR) + top - 0.004); E.push([0.0001, yb(ZR) + top]);
  const w = interior.find((P) => { const n = area(P), c = cen(P); return c[0] < -0.5 && c[2] > 1.6 && c[2] < 2 && Math.abs(n[0]) > 0.9 * len(n) && P.some((q) => q.p[1] < -0.5); }), fit = (k, f) => { const A = w.reduce((a, q) => (f(q.p) < f(a.p) ? q : a)), B = w.reduce((a, q) => (f(q.p) > f(a.p) ? q : a)); return (x) => A[k] + ((B[k] - A[k]) * (x - f(A.p))) / (f(B.p) - f(A.p)); }, U = fit('u', (p) => p[2]), Vv = fit('v', (p) => p[1]);
  const hd = interior.filter((P) => { const n = area(P), c = cen(P); return c[1] > 0.5 && Math.abs(n[1]) > 0.9 * len(n) && c[2] > 0.8 && c[2] < 1.8; }).flat(), hu = hd.reduce((s, q) => s + q.u, 0) / hd.length, hv = hd.reduce((s, q) => s + q.v, 0) / hd.length;
  const uvw = (x, y) => { const Y = y < yb(ZR) ? mix(floor310(1.8), ZB, (y - FLR) / (yb(ZR) - FLR)) : 0; return y < yb(ZR) - 1e-6 ? { u: U(1.86 + x * 0.42), v: Vv(Y) } : { u: hu + x * 0.12, v: hv + (y - 0.05) * 0.12 }; };
  for (let i = 0; i + 1 < E.length; i++) { const [a, b] = [E[i], E[i + 1]], low = b[1] <= yb(ZR) + 0.006; for (let k = -4; k < 4; k++) lining.push([[a, k], [a, k + 1], [b, k + 1], [b, k]].map(([e, m]) => { const x = (e[0] * m) / 4, y = e[1], t = uvw(x, low ? Math.min(y, yb(ZR) - 2e-6) : Math.max(y, yb(ZR) + 1e-3)); return { p: [x * 1.012, y + (e === E[0] ? -0.006 : y > yb(ZR) + top - 0.002 ? 0.006 : 0), ZR - 0.005], ...t }; }).reverse()); }
}
for (const q of lining) { const n = area(q); if (Math.abs(n[1]) > 0.8 * len(n) && cen(q)[1] < -0.5) q.forEach((c, i) => { if (c.u < 0.475 && c.v > 0.25 && c.v < 0.34) q[i] = { ...c, v: Math.min(c.v, 0.302) }; }); } // the carpet's part of the sheet ends at 0.308
{ let n = 0; for (const q of lining) for (const c of q) { const [x, y, z] = c.p, X = Math.abs(x); if (Math.abs(z + 2.4186) < 0.003 && X > 0.2595 && X < 0.265 && y > 0.35 && y < 0.356) { c.p = [x, y - 0.0093, z]; n++; } } if (!n) throw new Error('windscreen edge not found'); } // the 310's windscreen has a step of 9 mm in its upper edge
{ // no hole may stay open there: groups of open edges that are neither window edges nor hairlines
  const k = (p) => p.map((v) => Math.round(v * 2000)).join(), nb = new Map(), P = new Map(), seen = new Set(), bad = [];
  for (const e of edges(conform(lining))) { if ((e[0].open && e[1].open) || Math.abs(e[0].p[2] - ZJ) > 0.13 || Math.abs(e[0].p[0]) < 0.1 || e[0].p[1] < -0.7) continue; e.forEach((c, i) => { const A = k(c.p), B = k(e[1 - i].p); P.set(A, c.p); (nb.get(A) || nb.set(A, new Set()).get(A)).add(B); }); }
  for (const s of nb.keys()) {
    if (seen.has(s)) continue; const C = [s], q = [s]; seen.add(s); while (q.length) for (const x of nb.get(q.pop())) if (!seen.has(x)) { seen.add(x); C.push(x); q.push(x); }
    const X = C.map((c) => P.get(c)); let a = X[0], b = X[0]; for (const u of X) for (const v of X) if (dist(u, v) > dist(a, b)) { a = u; b = v; }
    const d = sub(b, a), w = Math.max(...X.map((p) => len(cross(sub(p, a), d)) / Math.max(1e-9, len(d)))); if (w > 0.002) bad.push(a.map((v) => v.toFixed(3)).join(' ') + ' .. ' + b.map((v) => v.toFixed(3)).join(' ') + ', ' + (w * 1000).toFixed(1) + ' mm wide');
  }
  if (bad.length) throw new Error('hole in the lining at the joint: ' + bad.join(' | '));
}
// the cabin door: its two trim halves leave the lining
const DR = { z0: -0.262, z1: 0.327, y1: 0.335, ym: -0.168 }, doorU = [], doorL = [], shell = [];
for (const q of lining) {
  const c = cen(q), n = area(q); if (!(c[0] < -0.3 && c[2] > -0.6 && c[2] < 0.7 && !(Math.abs(n[1]) > 0.8 * len(n) && c[1] < -0.5))) { shell.push(q); continue; }
  let P = [q]; const out = (f) => { const I = []; for (const k of P) { const v = k.map((e) => f(e.p)); if (Math.min(...v) > -1e-5) I.push(k); else if (Math.max(...v) < 1e-5) shell.push(k); else { const [i, o] = both(k, f); if (i) I.push(i); if (o) shell.push(o); } } P = I; };
  out((p) => p[2] - DR.z0); out((p) => DR.z1 - p[2]); out((p) => DR.y1 - p[1]);
  for (const k of P) { const [u, l] = both(k, (p) => p[1] - DR.ym); if (u) doorU.push(u); if (l) doorL.push(l); }
}
// open edges at windows and door are closed towards the skin
const outer = (p, gap) => { const z = p[2], y0 = yb(z), sg = Math.sign(p[0]) || 1; if (p[1] >= y0) { const th = Math.atan2(p[1] - y0, Math.abs(p[0])) / DEG, r = skinR(z, Math.min(90, th)); if (!r) return p; const l = Math.max(Math.hypot(p[0], p[1] - y0), r[0] - gap); return [sg * l * Math.cos(th * DEG), y0 + l * Math.sin(th * DEG), z]; } const r = skinR(z, 0, p[1]); return r ? [sg * Math.max(Math.abs(p[0]), r[0] - gap), p[1], z] : p; };
function edges(P) { const m = new Map(), k = (p) => p.map((v) => Math.round(v * 4000)).join(); for (const q of P) for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length], ka = k(a.p), kb = k(b.p); if (ka === kb) continue; const r = kb + '|' + ka; if (m.has(r)) m.delete(r); else m.set(ka + '|' + kb, [a, b]); } return [...m.values()]; }
const onDoor = (p) => p[0] < -0.3 && p[2] > DR.z0 - 1e-3 && p[2] < DR.z1 + 1e-3 && p[1] < DR.y1 + 1e-3 && (Math.abs(p[2] - DR.z0) < 1e-3 || Math.abs(p[2] - DR.z1) < 1e-3 || Math.abs(p[1] - DR.y1) < 1e-3 || Math.abs(p[1] - DR.ym) < 1e-3);
const reveal = (E, gap) => E.map(([a, b]) => { const A = { ...a, p: outer(a.p, gap) }, B = { ...b, p: outer(b.p, gap) }; return [b, a, A, B]; }).filter((q) => len(area(q)) > 1e-7);
const rev = reveal(edges(conform(shell)).filter(([a, b]) => (a.open && b.open) || (onDoor(a.p) && onDoor(b.p))), 0.0015);
const door = (L) => { const C = conform(L); return [...C, ...reveal(edges(C), 0.006)]; };
console.log('lining', shell.length, 'reveals', rev.length, 'door', doorU.length, doorL.length);

// ----------------------------------------------------------------------------------------------- panel, glareshield, furniture
const wallX = (y) => lower([wall310(0.52), y, 0.52], 0.52 + DZ, floorFront(0.52))[0], SX = +(wallX(-0.05) / 0.575).toFixed(4);
const panelZ = (Y) => DZ + 0.492 + (0.164 - (Y - DY - DP)) * 0.0705;
console.log('panel width factor', SX, 'eye line: coaming', (0.201 + DY + DP).toFixed(3), 'belt', yb(-1.8).toFixed(3));
const base310 = tab([[0, -0.0145], [0.095, -0.014], [0.228, -0.014], [0.333, -0.01], [0.468, 0.05], [0.533, 0.121], [0.559, 0.16], [0.578, 0.216], [0.591, 0.285]]);
const baseOurs = (() => { const L = glassL[0].filter((p) => p[1] < -0.04 + 1e-3 && p[2] < -2.69).sort((a, b) => a[0] - b[0]); return { z: tab([[0, -2.979], ...L.map((p) => [p[0], p[2]])]), y: tab([[0, -0.043], ...L.map((p) => [p[0], p[1]])]) }; })();
const wide = (p) => [p[0] * SX, p[1] + DY + DP, p[2] + DZ];
const shield = (p) => { const x = Math.abs(p[0]), b0 = base310(Math.min(x, 0.591)), Zr = 0.47, t = clamp((Zr - p[2]) / Math.max(0.05, Zr - b0), 0, 1.03), q = wide(p), X = Math.abs(q[0]); if (p[2] >= Zr) return q; return [q[0], mix(q[1], baseOurs.y(X) - 0.012, t * t), mix(Zr + DZ, baseOurs.z(X), t)]; };
const flat = (o, name, tex, f) => ({ ...move(o, [0, 0, 0], name, f), tex, S: o.S.map((s) => ({ ...s, mat: 0, refs: s.refs.map((r) => [r[0], 0.5, 0.5]) })) });
const back = ['Pedestal', 'ElevatorTrimWheel', 'ElevatorTrimWheelAxis', 'ElevatorTrimNeedle', 'AileronTrimWheel', 'AileronTrimWheelAxis', 'AileronTrimNeedle', 'RudderTrimWheel', 'RudderTrimWheelAxis', 'RudderTrimNeedle', 'EngineControlsFrictionKnob', 'EngineControlsAxis'].map((n) => move(get310(n), [0, DY + DP, DZ]));
for (const f of back[0].S) { // the pedestal's sides under the panel run off the carpet's part of the sheet
  const V = f.refs.map((r) => back[0].V[r[0]]); if (V.every((q) => Math.abs(Math.abs(q[0]) - 0.082) < 0.002 && q[2] < 0.56 + DZ) && Math.max(...V.map((q) => q[1])) - Math.min(...V.map((q) => q[1])) > 0.3) f.refs = f.refs.map((r, i) => [r[0], 0.1 + (V[i][2] - DZ) * 0.35, 1 - (0.86 - (V[i][1] + 0.87) * 0.3)]);
}
back[0].V = back[0].V.map((q) => [q[0], Math.max(q[1], floorFront(q[2] - DZ) + 0.001), q[2]]); // stands on the floor, not in the wheel well
const by = (at, names) => { const q = mapFront(at), d = sub(q, at); return names.map((n) => move(get310(n), d)); };
const over = [...A310.keys()].filter((n) => /^(OverheadPanel|FrontDomeLight|LeftUVInstrument|RightUVInstrument|RedInstrument|UVInstrument)/.test(n));
const bent = (n) => { const o = get310(n); return { ...o, V: o.V.map(mapFront), ...(/^CircuitBreakerPanelCover$/.test(n) ? { tex: 'interior.png' } : {}), S: o.S.map((s) => ({ ...s, ...(/^CircuitBreakerPanelCover$/.test(n) ? { mat: 0, refs: s.refs.map((r) => [r[0], 0.6, 0.4]) } : {}) })) }; };
const wallParts = [...A310.keys()].filter((n) => /^(CircuitBreakerPanelCover(?!Axis)|LeftAshTray|RightAshTray|Pocket|OpenableWindow(FrameInterior|Handle$|Latch$))/.test(n)).map(bent);
const SEATS = [['pilot', -0.35, -1.48], ['copilot', 0.35, -1.48], ['a1', -0.36, -0.74], ['a2', 0.36, -0.74], ['b2', 0.36, -0.03], ['c2', 0.35, 0.67], ['c1', -0.34, 1.02], ['d2', 0.29, 1.375]];
const seats = SEATS.map(([n, x, z]) => move(get310('FrontLeftSeat'), [x + 0.302, DY, z - 1.52], 'seat-' + n));
fs.rmSync(path.join(ROOT, WORK), { recursive: true, force: true }); fs.mkdirSync(INT, { recursive: true });
const list = [toObj('Lining', [...shell, ...rev]), toObj('door-upper', door(doorU)), toObj('door-lower', door(doorL)), ...wallParts, ...back, ...seats,
  flat(get310('Glareshield'), 'Glareshield', 'glareshield.png', shield), flat(get310('Panel'), 'Panel', 'panel402.png', (q) => (Math.abs(q[0]) < 0.09 && q[1] < -0.2 ? [q[0], ...wide(q).slice(1)] : wide(q))), ((o) => ({ ...o, S: o.S.map((s) => (s.mat === 8 ? { ...s, mat: 3 } : s)) }))(move(get310('GloveboxDoor'), [0, 0, 0], 'GloveboxDoor', (p) => wide([p[0] + 0.105, p[1] - 0.012, p[2]]))),
  ...by([0.0005, 0.598, 1.325], over), ...by([0.24, 0.508, 0.63], ['LeftSunVisor', 'LeftSunVisorAxis', 'LeftSunVisorFrame', 'RightSunVisor', 'RightSunVisorAxis', 'RightSunVisorFrame'])];
save(path.join(INT, 'c402int.ac'), path.join(C310, 'c310a.ac'), list.filter((o) => o.S.length));

// ----------------------------------------------------------------------------------------------------------- sources, textures
const copy = (from, to, re = /\.(ac|xml|png)$/i) => { fs.mkdirSync(to, { recursive: true }); for (const e of fs.readdirSync(from, { withFileTypes: true })) { const a = path.join(from, e.name), b = path.join(to, e.name); if (e.isDirectory()) copy(a, b, re); else if (re.test(e.name)) fs.copyFileSync(a, b); } };
copy(path.join(C310, 'Interior/Panel'), path.join(INT, 'Panel')); copy(path.join(C310, 'Interior/pedals'), path.join(INT, 'pedals')); copy(path.join(C310, 'Interior/map-light'), path.join(INT, 'map-light'));
{ const f = path.join(INT, 'Panel/Controls/yoke/yoke-pedal.png'), { data: D, info } = await sharp(f).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); // yokes black like the 402's (white plastic of the sheet)
  for (let i = 0; i < D.length; i += 4) { const lo = Math.min(D[i], D[i + 1], D[i + 2]), hi = Math.max(D[i], D[i + 1], D[i + 2]), t = smooth((lo - 215) / 25) * (hi - lo < 14 ? 1 : 0); for (let c = 0; c < 3; c++) D[i + c] = Math.round(mix(D[i + c], [47, 47, 49][c], t)); }
  await sharp(D, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toFile(f + '.tmp'); fs.renameSync(f + '.tmp', f); }
for (const [side, l, r, own] of [['left', '#2f7d3e', '#d3ad28', 'LEFT'], ['right', '#d3ad28', '#2f7d3e', 'RIGHT']]) { // fuel selector plates: the 402C's tanks, colours of paint instead of pure RGB
  const w = (a, c) => { const q = [a, a + 90].map((d) => [256 + 256 * Math.cos(d * DEG), 256 + 256 * Math.sin(d * DEG)]); return `<path d="M256 256L${q[0]}A256 256 0 0 1 ${q[1]}Z" fill="${c}" stroke="#e8e6de" stroke-width="12"/>`; }, t = (x, y, L, h) => L.map((v, i) => `<text x="${x}" y="${y + (i - (L.length - 1) / 2) * h * 1.12 + h * 0.36}" font-family="Bahnschrift, Arial" font-size="${h}" font-weight="600" text-anchor="middle" fill="#101010">${v}</text>`).join('');
  await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" fill="#1b1b1c"/>${w(45, '#b4271f')}${w(135, l)}${w(225, '#1b1b1c')}${w(315, r)}<circle cx="256" cy="256" r="96" fill="#1b1b1c"/>${t(86, 256, ['LEFT', 'MAIN', '103 GAL'], 32)}${t(426, 256, ['RIGHT', 'MAIN', '103 GAL'], 32)}${t(256, 424, [own + ' ENGINE', 'OFF'], 34)}</svg>`)).png().toFile(path.join(INT, `Panel/Controls/fuel-selector/${side}-fuel-selector.png`));
}
const I = path.join(INT, 'Panel/Instruments');
for (const d of ['kfc200', 'kns80', 'KT76A', 'kx165', 'radar-alt', 'comp']) copy(path.join(C421, d), path.join(I, 'k-' + d));
// the weave painted into headliner and vinyl reads as wood grain: smoothed away, the game's light puts real cloth / leather detail there
async function calm(f, W0, jobs) {
  const { data: D, info: { width: w, height: h, channels: ch } } = await sharp(path.join(C310, f)).removeAlpha().raw().toBuffer({ resolveWithObject: true }), box = ([u0, v0, u1, v1]) => [u0 * w, v0 * h, u1 * w, v1 * h].map(Math.round);
  const median = (r) => { const [x0, y0, x1, y1] = box(r), L = [[], [], []]; for (let y = y0; y < y1; y += 3) for (let x = x0; x < x1; x += 3) for (let c = 0; c < 3; c++) L[c].push(D[(y * w + x) * ch + c]); return L.map((l) => l.sort((a, b) => a - b)[l.length >> 1]); };
  for (const [ref, rad, rects] of jobs) { const m = median(ref); for (const r of rects) {
    const [x0, y0, x1, y1] = box(r), n = x1 - x0, k = y1 - y0, wt = new Float32Array(n * k), R = Math.round((rad * w) / W0);
    for (let y = 0; y < k; y++) for (let x = 0; x < n; x++) { const i = ((y + y0) * w + x + x0) * ch, d = Math.max(...m.map((v, c) => Math.abs(D[i + c] - v))); wt[y * n + x] = 1 - smooth((d - 28) / 34); }
    const S = (f) => { const I = new Float64Array((n + 1) * (k + 1)); for (let y = 0; y < k; y++) { let s = 0; for (let x = 0; x < n; x++) { s += f(y * n + x); I[(y + 1) * (n + 1) + x + 1] = I[y * (n + 1) + x + 1] + s; } } return (x, y) => { const a = Math.max(0, x - R), b = Math.min(n, x + R + 1), c = Math.max(0, y - R), d = Math.min(k, y + R + 1); return I[d * (n + 1) + b] - I[c * (n + 1) + b] - I[d * (n + 1) + a] + I[c * (n + 1) + a]; }; };
    const den = S((i) => wt[i]), px = (i, c) => (((i / n) | 0) + y0) * w * ch + ((i % n) + x0) * ch + c;
    for (let c = 0; c < 3; c++) { const num = S((i) => wt[i] * D[px(i, c)]), O = new Uint8Array(n * k); for (let y = 0; y < k; y++) for (let x = 0; x < n; x++) { const i = y * n + x, v = D[px(i, c)], d = den(x, y); O[i] = Math.round(d > 1 ? v + (num(x, y) / d - v) * wt[i] * 0.93 : v); } for (let i = 0; i < n * k; i++) D[px(i, c)] = O[i]; }
  } }
  return { D, w, h, ch, box };
}
const savePng = ({ D, w, h, ch }, f) => sharp(D, { raw: { width: w, height: h, channels: ch } }).png().toFile(path.join(INT, f));
{
  const tan = [0.52, 0.166, 0.98, 0.208], A = await calm('interior.png', 2048, [[[0.05, 0.02, 0.48, 0.2], 34, [[0.004, 0, 0.508, 0.24]]], [tan, 30, [[0.508, 0.04, 1, 0.216], [0.295, 0.216, 0.545, 0.373], [0.508, 0.393, 1, 0.574], [0.678, 0.706, 1, 1], [0.47, 0.93, 0.68, 1]]]]);
  { const [a, b, c, d] = A.box([0.012, 0.004, 0.507, 0.238]); for (let y = b; y < d; y++) for (let x = a; x < c; x++) for (let k = 0; k < 3; k++) { const i = (y * A.w + x) * A.ch + k; A.D[i] = Math.min(255, Math.round(A.D[i] * [1.12, 1.1, 1.08][k])); } } // headliner a little lighter
  const [x0, y0, x1, y1] = A.box([0.67, 0.545, 0.79, 0.67]); for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) for (let c = 0; c < 3; c++) { const i = (y * A.w + x) * A.ch + c; if (A.D[i] < 34) A.D[i] = 44; } // breaker cover: dark grey like the pedestal
  await savePng(A, 'interior.png');
  const B = await calm('front-seats.png', 512, [[[0.02, 0.02, 0.5, 0.55], 14, [[0, 0, 0.565, 0.872], [0.565, 0, 1, 1]]]]), [u0, v0, u1, v1] = B.box([0, 0.872, 0.567, 1]); for (let y = v0; y < v1; y++) for (let x = u0; x < u1; x++) for (let c = 0; c < 3; c++) { const i = (y * B.w + x) * B.ch + c; B.D[i] = Math.round(B.D[i] * [0.72, 0.71, 0.68][c]); } // seat frame: grey metal, not white
  await savePng(B, 'front-seats.png');
}
const plain = (f, c) => sharp({ create: { width: 32, height: 32, channels: 3, background: c } }).png().toFile(path.join(INT, f));
await plain('panel402.png', { r: 63, g: 64, b: 66 }); await plain('glareshield.png', { r: 33, g: 33, b: 35 });

// dial faces: drawn in millimetres over the round part of a gauge's sheet, angles clockwise from 12 o'clock
const FONT = 'Bahnschrift, Arial', W = '#f1f1ee', GRN = '#31b04a', YEL = '#f2d21b', RED = '#e0251b', BLU = '#3f92ea';
class Face {
  constructor() { this.s = []; }
  at(a, r, c = [0, 0]) { return [c[0] + Math.sin(a * DEG) * r, c[1] - Math.cos(a * DEG) * r].map((v) => v.toFixed(3)); }
  line(a, r0, r1, w, col = W, c) { const p = this.at(a, r0, c), q = this.at(a, r1, c); this.s.push(`<line x1="${p[0]}" y1="${p[1]}" x2="${q[0]}" y2="${q[1]}" stroke="${col}" stroke-width="${w}"/>`); }
  arc(a0, a1, r, w, col = W, c) { const [lo, hi] = a0 < a1 ? [a0, a1] : [a1, a0], p = this.at(lo, r, c), q = this.at(hi, r, c); this.s.push(`<path d="M${p[0]} ${p[1]}A${r} ${r} 0 ${hi - lo > 180 ? 1 : 0} 1 ${q[0]} ${q[1]}" fill="none" stroke="${col}" stroke-width="${w}"/>`); }
  text(t, x, y, h, col = W, wt = 500) { this.s.push(`<text x="${x}" y="${(y + h * 0.36).toFixed(3)}" font-family="${FONT}" font-size="${h}" font-weight="${wt}" fill="${col}" text-anchor="middle">${t}</text>`); }
  ticks(f, a, b, st, r0, r1, w, c) { for (let v = a; v <= b + 1e-6; v += st) this.line(f(v), r0, r1, w, W, c); }
  nums(f, L, r, h, fmt = (v) => v, c = [0, 0]) { for (const v of L) { const [x, y] = this.at(f(v), r, c); this.text(fmt(v), x, +y, h); } }
}
async function paint(dir, png, out, obj, R, draw) { // R: painted radius in mm
  const o = load(path.join(I, dir, `${dir}.ac`)).get(obj), pts = []; for (const s of o.S) for (const r of s.refs) if (s.refs.length > 2) { const p = o.V[r[0]]; pts.push([p[0] * 1000, p[1] * 1000, r[1], 1 - r[2]]); }
  const Rm = Math.max(...pts.map((p) => Math.hypot(p[0], p[1]))), su = 0.5 / Rm, sv = -su, cu = 0.5, cv = 0.5; // the sheet spans the gauge's full diameter (the rim's polygons lie elsewhere on it)
  if (pts.filter((p) => Math.abs(p[2] - cu - su * p[0]) < 0.01 && Math.abs(p[3] - cv - sv * p[1]) < 0.01).length < pts.length * 0.25) throw new Error(`${dir}: the face does not span its sheet`);
  const file = path.join(I, dir, png), { width: w, height: h } = await sharp(file).metadata(), K = 2, f = new Face(); draw(f);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w * K}" height="${h * K}"><g transform="translate(${cu * w * K} ${cv * h * K}) scale(${su * w * K} ${-sv * h * K})"><circle r="${R}" fill="#060606"/>${f.s.join('')}</g></svg>`;
  await sharp(await sharp(file).resize(w * K, h * K).png().toBuffer()).composite([{ input: Buffer.from(svg) }]).png().toFile(path.join(I, dir, out));
}
const asi = tab([[0, 0], [40, 20], [180, 272], [260, 338]]), map = (v) => (v - 25) * 7.5, ff = (v) => (v - 20) * 7.5, egt = (v) => (v - 1350) * 0.42857, rpm = (v) => (v - 1750) * 0.09, seq = (a, b, s) => { const o = []; for (let v = a; v <= b + 1e-6; v += s) o.push(v); return o; };
const chtA = tab([[50, 1], [70, 3], [90, 6], [110, 10], [130, 15], [150, 21], [450, 111], [470, 117], [490, 122], [510, 126], [530, 129], [550, 131]]), cht = (v) => chtA(v) - 66;
await paint('asi', 'asi.png', 'asi402.png', 'Face', 36.4, (f) => {
  f.arc(asi(80), asi(200), 34.2, 2.2, GRN); f.arc(asi(200), asi(231), 34.2, 2.2, YEL); f.arc(asi(68), asi(149), 31.8, 2, W); f.ticks(asi, 40, 260, 10, 26.6, 30.4, 0.55); f.ticks(asi, 40, 260, 20, 25, 30.4, 0.9); f.nums(asi, [...seq(40, 220, 20), 260], 20.6, 4.6);
  f.line(asi(231), 25, 36, 1.3, RED); f.line(asi(104), 25, 36, 1.2, BLU); f.line(asi(80), 25, 36, 1.0, RED); f.text('AIRSPEED', 0, -10.5, 3); f.text('KNOTS', 0, 10.5, 3);
});
const dual = (fn, a, b, mn, mj, num, marks, title, fmt) => (f) => { for (const [x, y, c] of marks.arcs) f.arc(fn(x), fn(y), 34.2, 2.2, c); f.ticks(fn, a, b, mn, 29.6, 33, 0.5); f.ticks(fn, a, b, mj, 27.8, 33, 1); f.nums(fn, num, 23, 5, fmt); for (const x of marks.red) f.line(fn(x), 27, 36, 1.4, RED); title.forEach(([t, y, h]) => f.text(t, 0, y, h)); };
await paint('manifold-pressure', 'manifold-pressure.png', 'map402.png', 'Face', 36.4, dual(map, 5, 45, 1, 5, seq(5, 45, 5), { arcs: [[17, 32.5, GRN]], red: [39] }, [['MANIFOLD', -11.4, 3.2], ['PRESSURE', -7.6, 3.2], ['IN. HG.', 10.5, 2.8]]));
await paint('manifold-pressure', 'manifold-pressure.png', 'ff402.png', 'Face', 36.4, dual(ff, 0, 40, 1, 5, seq(0, 40, 10), { arcs: [[6, 19, GRN]], red: [35.5] }, [['FUEL FLOW', -10.5, 3.4], ['GAL / HR', 10.5, 3]]));
await paint('manifold-pressure', 'manifold-pressure.png', 'egt402.png', 'Face', 36.4, dual(egt, 1000, 1700, 20, 100, seq(1000, 1700, 100), { arcs: [], red: [1650] }, [['EXH. GAS TEMP', -10.5, 3], ['&#176;F X 100', 10.5, 3]], (v) => v / 100));
await paint('rpm', 'rpm.png', 'rpm402.png', 'Face', 36.4, dual(rpm, 0, 3500, 100, 500, seq(0, 3500, 500), { arcs: [[2100, 2450, GRN]], red: [2700] }, [['R.P.M.', -10.5, 4], ['HUNDREDS', 10.5, 2.6]], (v) => v / 100));
for (const [s, t] of [['L', 'LEFT ENGINE'], ['R', 'RIGHT ENGINE']]) {
  await paint('cht', 'cht.png', `cht402${s}.png`, 'Face', 24.6, (f) => { const c = [0, 10]; f.arc(cht(200), cht(460), 24.4, 1.6, GRN, c); f.ticks(cht, 50, 550, 25, 21, 23.4, 0.4, c); f.ticks(cht, 100, 500, 100, 19.8, 23.4, 0.7, c); f.nums(cht, [100, 200, 300, 400, 500], 16.6, 3.3, (v) => v, c); f.line(cht(460), 19.5, 25.4, 1.1, RED, c); f.text('CYL. HEAD', 0, 13.6, 3); f.text('TEMP. &#176;F', 0, 17, 3); f.text(t, 0, 20.6, 2.2); });
  await paint('engine-combo', 'engine-combo.png', `combo402${s}.png`, 'Face', 36.4, (f) => {
    const t1 = (v) => (v - 50) * 0.6 - 60, op = (v) => 180 + v * 1.8, fp = (v) => 180 - v * 7.2, a = [-6, 15], b = [6, 15];
    f.arc(t1(75), t1(240), 31, 1.8, GRN); f.ticks(t1, 50, 250, 10, 26.6, 29.4, 0.45); f.ticks(t1, 50, 250, 50, 25.4, 29.4, 0.9); f.nums(t1, [50, 100, 150, 200, 250], 21.4, 3.8); f.line(t1(240), 25, 32.4, 1.1, RED); f.text('OIL TEMP &#176;F', 0, -11.5, 2.8);
    f.arc(op(10), op(30), 18.4, 1.6, YEL, a); f.arc(op(30), op(80), 18.4, 1.6, GRN, a); f.ticks(op, 0, 100, 10, 14.8, 17.4, 0.45, a); f.ticks(op, 0, 100, 50, 13.6, 17.4, 0.9, a); f.line(op(10), 13.6, 19.4, 1, RED, a); f.line(op(100), 13.6, 19.4, 1, RED, a); f.text('50', -16.2, 15, 3.2); f.text('100', -9.6, 4.2, 3); f.text('0', -9.4, 26.4, 3); f.text('OIL', -9.5, 11.5, 2.6); f.text('PSI', -9.5, 18.4, 2.4);
    f.arc(fp(6), fp(16), 18.4, 1.6, GRN, b); f.ticks(fp, 0, 25, 2.5, 14.8, 17.4, 0.45, b); f.ticks(fp, 0, 25, 10, 13.6, 17.4, 0.9, b); f.text('10', 16.4, 18.6, 3.2); f.text('20', 14.6, 7, 3.2); f.text('0', 9.4, 26.4, 3); f.text('FUEL', 9.6, 11.5, 2.6); f.text('PSI', 9.6, 18.4, 2.4); f.text(t, 0, -7.6, 2.4);
  });
}
await paint('fuel-quantity', 'fuel-quantity.png', 'fuel402.png', 'Face', 36.4, (f) => {
  for (const [s, c] of [[1, [-31, 0]], [-1, [31, 0]]]) { const g = (v) => s * (134.5 - v * 0.809); f.arc(g(0), g(110), 24.6, 0.7, W, c); f.ticks(g, 0, 110, 10, 21.6, 24.6, 0.6, c); f.arc(g(0), g(10), 25.8, 1.8, YEL, c); f.line(g(0), 20.5, 26.6, 1.1, RED, c); f.nums(g, [20, 40, 60, 80, 100], 17.6, 3.3, (v) => v, c); const e = f.at(g(-6), 23, c), F = f.at(g(116), 23, c); f.text('E', e[0], +e[1], 3.6); f.text('F', F[0], +F[1], 3.6); f.text(s > 0 ? 'L' : 'R', s * -13, -24, 4.4); }
  f.text('FUEL', 0, -29.5, 4); f.text('U.S. GAL', 0, 29.5, 3);
});
const amp = (r, a, b, mn, mj, arcs, red, title) => (f) => { const c = [0, 18], g = (v) => -36 + ((v - a) * 72) / (b - a); for (const [x, y, col] of arcs) f.arc(g(x), g(y), 34.4, 1.8, col, c); f.ticks(g, a, b, mn, 29.4, 32.6, 0.45, c); f.ticks(g, a, b, mj, 28.4, 32.6, 0.8, c); f.nums(g, seq(a, b, mj), 24.6, 4, (v) => v, c); for (const x of red) f.line(g(x), 28, 35.4, 1, RED, c); f.text(title, 0, 7, 3.8); };
await paint('ammeter', 'ammeter.png', 'volts402.png', 'Face', 24.6, amp(0, 20, 32, 1, 4, [[26, 29, GRN]], [30], 'VOLTS'));
await paint('ammeter', 'ammeter.png', 'ampsL.png', 'Face', 24.6, amp(0, 0, 100, 10, 50, [], [100], 'L ALT AMPS')); await paint('ammeter', 'ammeter.png', 'ampsR.png', 'Face', 24.6, amp(0, 0, 100, 10, 50, [], [100], 'R ALT AMPS'));

// switch panel placard: the 310's sheet (4270 px per metre), stretched with the panel
const SW1 = 0.0975, SW2 = 0.0575, SWX = { batt: [0.017, 0.034, 0.051], pump: [0.075, 0.093], mag: [0.118, 0.136, 0.154, 0.172], av: 0.197, pitot: 0.215, light: [0.017, 0.034, 0.051, 0.075, 0.093], start: [0.127, 0.163], dim: 0.206 };
{
  const s = [], px = (y) => y * 4270, pz = (z) => (0.12 - z) * 4270, T = (t, y, z, h = 13.5, c = '#fff') => s.push(`<text transform="translate(${px(y).toFixed(1)} ${(pz(z) + h * 0.36).toFixed(1)}) scale(${(1 / SX).toFixed(4)} 1)" font-family="${FONT}" font-size="${h}" font-weight="500" fill="${c}" text-anchor="middle">${t}</text>`), L = (y0, z0, y1, z1) => s.push(`<line x1="${px(y0)}" y1="${pz(z0)}" x2="${px(y1)}" y2="${pz(z1)}" stroke="#fff" stroke-width="2"/>`);
  L(0, 0.0785, 0.23, 0.0785); L(0, 0.036, 0.23, 0.036); for (const y of [0.063, 0.1055, 0.1845]) { L(y, 0.12, y, 0.036); }
  ['L ALT', 'BATT', 'R ALT'].forEach((t, i) => T(t, SWX.batt[i], SW1 + 0.0155)); T('OFF', SWX.batt[1], SW1 - 0.0145, 12); T('FUEL BOOST', 0.084, SW1 + 0.0175, 13); ['L', 'R'].forEach((t, i) => T(t, SWX.pump[i], SW1 + 0.0125, 12)); T('OFF', 0.084, SW1 - 0.0145, 12);
  T('L MAGNETOS', 0.127, SW1 + 0.0175, 13); T('R MAGNETOS', 0.163, SW1 + 0.0175, 13); ['L', 'R', 'L', 'R'].forEach((t, i) => T(t, SWX.mag[i], SW1 + 0.0125, 12)); T('OFF', 0.145, SW1 - 0.0145, 12); T('AVIONICS', SWX.av, SW1 + 0.0155, 12); T('PITOT', SWX.pitot + 0.002, SW1 + 0.0155, 12); T('OFF', 0.206, SW1 - 0.0145, 12);
  ['NAV', 'BCN', 'STROBE', 'TAXI', 'LAND'].forEach((t, i) => T(t, SWX.light[i], SW2 + 0.0155, 13)); T('OFF', 0.034, SW2 - 0.0145, 12); T('OFF', 0.084, SW2 - 0.0145, 12); T('L START', SWX.start[0], SW2 + 0.0155, 13); T('R START', SWX.start[1], SW2 + 0.0155, 13); T('PANEL LIGHTS', SWX.dim, SW2 + 0.0168, 11.5); T('OFF', SWX.dim - 0.011, SW2 - 0.0145, 10); T('BRT', SWX.dim + 0.012, SW2 - 0.0145, 10);
  await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"><rect width="1024" height="1024" fill="#0c0c0d"/>${s.join('')}</svg>`)).png().toFile(path.join(INT, 'Panel/Controls/left-switches-panel.png'));
  const f = path.join(INT, 'Panel/Controls/left-switches-panel.ac'), o = load(f).get('LeftSwitchesPanel'); save(f.replace('.ac', '402.ac'), f, [{ ...o, V: o.V.map((p) => [p[0] * SX, p[1], p[2]]) }]);
}
// gauge sheets and properties of the variants
const xml = (f) => fs.readFileSync(f, 'latin1').replace(/<!--[\s\S]*?-->/g, '');
function variant(dir, name, png, map = (s) => s) { // <dir>/<name>.xml + .ac with another face sheet
  const ac = fs.readFileSync(path.join(I, dir, `${dir}.ac`), 'latin1'); fs.writeFileSync(path.join(I, dir, `${name}.ac`), ac.replaceAll(`"${dir}.png"`, `"${png}"`));
  fs.writeFileSync(path.join(I, dir, `${name}.xml`), map(xml(path.join(I, dir, `${dir}.xml`)).replace(new RegExp(`<path>\\s*${dir}\\.ac\\s*</path>`), `<path>${name}.ac</path>`)));
}
const must = (s, a, b) => { const t = s.replace(a, b); if (t === s) throw new Error(`nothing to replace: ${a}`); return t; };
const interp = (L) => `<interpolation>${L.map(([a, b]) => `<entry><ind>${a}</ind><dep>${b}</dep></entry>`).join('')}</interpolation>`;
const swapInterp = (s, L) => s.replace(/<interpolation>[\s\S]*?<\/interpolation>/, interp(L)), factorTo = (s, L) => s.replace(/<factor>\s*(5\.4|0\.07)\s*<\/factor>/g, interp(L));
variant('asi', 'asi402', 'asi402.png', (s) => swapInterp(s, [[0, 0], [40, 20], [180, 272], [260, 338]]).replace('indicated-speed-mph', 'indicated-speed-kt'));
variant('manifold-pressure', 'map402', 'map402.png', (s) => factorTo(s, [[0, 2], [5, 12], [45, 312], [47, 324]]));
variant('manifold-pressure', 'ff402', 'ff402.png', (s) => factorTo(s, [[0, 12], [40, 312], [42, 324]]).replaceAll('instrumentation/manifold-pressure/indicated-manifold-pressure-inhg', 'c402/fuel-flow-gph'));
variant('manifold-pressure', 'egt402', 'egt402.png', (s) => factorTo(s, [[950, 4], [1000, 12], [1700, 312], [1720, 320]]).replaceAll('instrumentation/manifold-pressure/indicated-manifold-pressure-inhg', 'c402/egt-degf'));
variant('rpm', 'rpm402', 'rpm402.png', (s) => factorTo(s, [[0, 0], [3500, 315]]));
for (const [i, s] of ['L', 'R'].entries()) {
  variant('cht', 'cht402' + s, `cht402${s}.png`, (x) => x.replace(/(<indicated-cht-degf-prop>)[\s\S]*?(<\/indicated-cht-degf-prop>)/, `$1c402/cht-degf[${i}]$2`));
  variant('engine-combo', 'combo402' + s, `combo402${s}.png`, (x) => must(x.replaceAll('engine-combo[0]', `engine-combo[${i}]`), /<ind>\s*200\s*<\/ind>\s*<dep>\s*180\s*<\/dep>/, '<ind>100</ind><dep>180</dep>'));
  variant('ammeter', 'amps' + s, `amps${s}.png`, (x) => must(swapInterp(x, [[0, -36], [100, 36]]), 'instrumentation/ammeter/indicated-battery-amps', `c402/alternator-amps[${i}]`));
}
variant('ammeter', 'volts402', 'volts402.png', (x) => must(swapInterp(x, [[19.5, -39], [20, -36], [32, 36]]), 'instrumentation/ammeter/indicated-battery-amps', 'c402/bus-volts'));
variant('fuel-quantity', 'fuel402', 'fuel402.png', (x) => must(must(x, '<factor>1.78</factor>', '<factor>0.809</factor>'), '<factor>-1.78</factor>', '<factor>-0.809</factor>').split('<animation>').map((t) => (/<type>\s*rotate/.test(t) && /RightNeedle</.test(t) ? must(t, 'gal_us[0]', 'gal_us[1]') : t)).join('<animation>'));

// ----------------------------------------------------------------------------------------------------------------- the panel
// [model, X, Y of its centre, depth in front of the panel sheet, name, params]
const F10 = 0.0098, N2 = { 'selected-radial-deg': 'instrumentation/nav[1]/radials/selected-deg', 'to-flag': 'instrumentation/nav[1]/to-flag', 'from-flag': 'instrumentation/nav[1]/from-flag', 'loc-deflection-norm': 'instrumentation/nav[1]/heading-needle-deflection-norm', 'gs-deflection-norm': 'instrumentation/nav[1]/gs-needle-deflection-norm', 'loc-serviceable': 'instrumentation/nav[1]/cdi/serviceable', 'gs-serviceable': 'instrumentation/nav[1]/gs/serviceable' };
const LAYOUT = [
  ['Instruments/k-radar-alt/kra10a.xml', -0.549, -0.137, 0.0005], ['Instruments/asi/asi402.xml', -0.452, -0.100, F10, 'asi'], ['Instruments/k-kfc200/ki256.xml', -0.353, -0.100, 0.0008], ['Instruments/alt/alt.xml', -0.255, -0.100, F10, 'altimeter'],
  ['Instruments/cdi/cdi.xml', -0.549, -0.219, F10, 'nav2', N2], ['Instruments/tc/tc.xml', -0.452, -0.193, F10, 'tc'], ['Instruments/k-kfc200/ki252a.xml', -0.353, -0.199, 0.0008], ['Instruments/vsi/vsi.xml', -0.255, -0.193, F10, 'vsi'],
  ['Instruments/manifold-pressure/map402.xml', -0.155, -0.064, F10, 'map'], ['Instruments/rpm/rpm402.xml', -0.065, -0.064, F10, 'rpm'], ['Instruments/manifold-pressure/ff402.xml', -0.155, -0.154, F10, 'ff'], ['Instruments/manifold-pressure/egt402.xml', -0.065, -0.154, F10, 'egt'],
  ['Instruments/cht/cht402L.xml', -0.155, -0.234, F10, 'chtL'], ['Instruments/cht/cht402R.xml', -0.065, -0.234, F10, 'chtR'],
  ['Instruments/k-kx165/kx165-1.xml', 0.104, -0.047, -0.0070], ['Instruments/k-kx165/kx165-2.xml', 0.104, -0.100, -0.0070], ['Instruments/k-kns80/kns80.xml', 0.104, -0.158, -0.0010], ['Instruments/k-KT76A/KT76A.xml', 0.098, -0.250, -0.0028],
  ['Instruments/engine-combo/combo402L.xml', 0.236, -0.064, F10, 'comboL'], ['Instruments/engine-combo/combo402R.xml', 0.236, -0.154, F10, 'comboR'], ['Instruments/fuel-quantity/fuel402.xml', 0.236, -0.244, F10, 'fuel'],
  ['Instruments/asi/asi402.xml', 0.331, -0.100, F10, 'asi'], ['Instruments/k-kfc200/ki256.xml', 0.430, -0.100, 0.0008], ['Instruments/clock/clock.xml', 0.519, -0.119, F10, 'clock'],
  ['Instruments/alt/alt.xml', 0.331, -0.193, F10, 'altimeter'], ['Instruments/k-kfc200/ki252a.xml', 0.430, -0.199, 0.0008], ['Instruments/cdi/cdi.xml', 0.529, -0.198, F10, 'nav2', N2],
  ['Instruments/ammeter/volts402.xml', 0.318, -0.272, F10, 'volts'], ['Instruments/ammeter/ampsL.xml', 0.446, -0.272, F10, 'ampsL'], ['Instruments/ammeter/ampsR.xml', 0.508, -0.272, F10, 'ampsR'], ['Instruments/vacuum/vacuum.xml', 0.570, -0.279, F10, 'suction'], ['Instruments/oat/oat.xml', 0.608, -0.158, F10, 'oat'],
  ['Instruments/flap-pos/flap-pos.xml', 0.236, -0.316, F10, 'flap-pos'], ['Instruments/stall-warning/stall-warning.xml', -0.612, -0.186, F10, 'stall'],
];
const PITCH = -Math.atan(0.0705) / DEG;
const model = (p, x, y, z, { name, params, pitch, heading, roll } = {}) => `<model>${name ? `<name>${name}</name>` : ''}<path>${p}</path><offsets><x-m>${z.toFixed(5)}</x-m><y-m>${x.toFixed(5)}</y-m><z-m>${y.toFixed(5)}</z-m>${pitch ? `<pitch-deg>${pitch.toFixed(3)}</pitch-deg>` : ''}${heading ? `<heading-deg>${heading}</heading-deg>` : ''}${roll ? `<roll-deg>${roll}</roll-deg>` : ''}</offsets>${params ? `<overlay><params>${Object.entries(params).map(([k, v]) => `<${k}>${v}</${k}>`).join('')}</params></overlay>` : ''}</model>`;
for (const f of fs.readdirSync(path.join(INT, 'Panel/Controls/engine')).filter((n) => /lever\.ac$/.test(n))) { const q = path.join(INT, 'Panel/Controls/engine', f); fs.writeFileSync(q, fs.readFileSync(q, 'latin1').replace(/^(MATERIAL "PropRPMHandle[^"]*" rgb) \S+ \S+ \S+/m, '$1 0.02 0.07 0.3').replace(/^(MATERIAL "MixtureLeverHandle[^"]*" rgb) \S+ \S+ \S+/m, '$1 0.5 0.03 0.025')); } // knob colours of paint
for (const k of ['left', 'right']) { const d = path.join(INT, 'Panel/Controls/engine'); fs.writeFileSync(path.join(d, `${k}-prop-rpm-lever.xml`), xml(path.join(d, 'prop-rpm-lever.xml')).replace(/<path alias=[^>]*\/>/, `<path>${k}-prop-rpm-lever.ac</path>`)); }
{ // VOR indicator: 18 mm deep, its dial would lie behind the panel sheet: as deep as the others; the LOC flag leaves its window downwards
  const f = path.join(I, 'cdi/cdi.xml'), a = path.join(I, 'cdi/cdi.ac');
  fs.writeFileSync(f, must(xml(f), /<expression>\s*<product>\s*<difference>[\s\S]*?<\/product>\s*<\/expression>/, '<property>c402/nav2-flag</property><factor>90</factor>').split('<animation>').map((t) => (/<type>\s*rotate/.test(t) && /LOCOffFlag</.test(t) ? must(t, /<factor>\s*12\s*<\/factor>/, '<factor>-12</factor>') : t)).join('<animation>'));
  save(a, a, [...load(a).values()].map((b) => ({ ...b, V: b.V.map((p) => [p[0], p[1], p[2] < 0 ? p[2] * 0.66 : p[2]]), S: b.name === 'LOCOffFlag' ? b.S.map((q) => ({ ...q, refs: [...q.refs].reverse() })) : b.S }))); // (the 310's LOC flag faces away from the pilot)
}
const old = (x, y, z) => [y, z + DY + DP, x + DZ], C = 'Controls/', P = [];
for (const [f, x, y, d, name, params] of LAYOUT) P.push(model(f, x, y, panelZ(y) + d, { name, params, pitch: PITCH }));
for (const [n, s] of [['LeftYoke', -1], ['RightYoke', 1]]) P.push(model(C + 'yoke/yoke.xml', s * 0.32 * SX, -0.1 + DY + DP, panelZ(-0.1 + DY + DP) - 0.002, { name: n, pitch: PITCH }));
[['LeftThrottleLever', 'throttle-lever', { 'throttle-prop': 'controls/engines/engine[0]/throttle' }], ['RightThrottleLever', 'throttle-lever', { 'throttle-prop': 'controls/engines/engine[1]/throttle' }], ['LeftPropRPMLever', 'left-prop-rpm-lever', { 'prop-pitch-prop': 'controls/engines/engine[0]/propeller-pitch' }], ['RightPropRPMLever', 'right-prop-rpm-lever', { 'prop-pitch-prop': 'controls/engines/engine[1]/propeller-pitch' }], ['LeftMixtureLever', 'mixture-lever', { 'mixture-prop': 'controls/engines/engine[0]/mixture' }], ['RightMixtureLever', 'mixture-lever', { 'mixture-prop': 'controls/engines/engine[1]/mixture' }]]
  .forEach(([n, f, params], i) => P.push(model(`${C}engine/${f}.xml`, ...old(0.598, [-0.058, -0.034, -0.011, 0.011, 0.034, 0.058][i], -0.29), { name: n, pitch: 56, params })));
P.push(model(C + 'parking-brake/parking-brake.xml', -0.541 * SX, -0.34 + DY + DP, 0.46 + DZ, { name: 'ParkingBrakeHandle', pitch: -15, heading: -10 }));
P.push(model(C + 'fuel-selector/left-fuel-selector.xml', ...old(0.866, -0.05, -0.675), { name: 'LeftFuelSelector', pitch: -4.7 }), model(C + 'fuel-selector/right-fuel-selector.xml', ...old(0.866, 0.05, -0.675), { name: 'RightFuelSelector', pitch: -4.7 }));
{ // switch panel
  const y0 = -0.29 + DY + DP, S = [], at = (f, y, z, name, params) => S.push(model(f, y * SX, z, 0, { name, params })), sw = (y, z, name, property) => at('switches/two-position.xml', y, z, name, { property });
  at('switches/three-switch-bar.xml', 0.034, SW1, 'BarA'); at('switches/four-switch-bar.xml', 0.145, SW1, 'BarM');
  [['LeftAlternatorSwitch', 'gen1'], ['BatterySwitch', 'battery'], ['RightAlternatorSwitch', 'gen2']].forEach(([n, k], i) => sw(SWX.batt[i], SW1, n, `c402/sw/${k}`));
  sw(SWX.pump[0], SW1, 'LeftFuelBoostPumpSwitch', 'c402/sw/pump1'); sw(SWX.pump[1], SW1, 'RightFuelBoostPumpSwitch', 'c402/sw/pump2');
  ['LeftLeftMagnetoSwitch', 'LeftRightMagnetoSwitch', 'RightLeftMagnetoSwitch', 'RightRightMagnetoSwitch'].forEach((n, i) => sw(SWX.mag[i], SW1, n, `c402/sw/${['mag1L', 'mag1R', 'mag2L', 'mag2R'][i]}`));
  sw(SWX.av, SW1, 'AvionicsSwitch', 'c402/sw/avionics'); sw(SWX.pitot, SW1, 'PitotHeatSwitch', 'c402/sw/pitot');
  ['Nav', 'Beacon', 'Strobe', 'Taxi', 'Landing'].forEach((n, i) => sw(SWX.light[i], SW2, n + 'LightSwitch', `c402/sw/${n.toLowerCase()}`));
  at('starter-button/starter-button.xml', SWX.start[0], SW2, 'LeftStarterButton', { property: 'c402/sw/start1' }); at('starter-button/starter-button.xml', SWX.start[1], SW2, 'RightStarterButton', { property: 'c402/sw/start2' });
  at('map-light-rheostat/map-light-rheostat402.xml', SWX.dim, SW2, 'PanelLightRheostat');
  const k = path.join(INT, 'Panel/Controls/map-light-rheostat'), o = load(path.join(k, 'map-light-rheostat.ac')); save(path.join(k, 'map-light-rheostat402.ac'), path.join(k, 'map-light-rheostat.ac'), [...o.values()].map((b) => ({ ...b, V: b.V.map((p) => p.map((v) => v * 0.55)) })));
  fs.writeFileSync(path.join(k, 'map-light-rheostat402.xml'), xml(path.join(k, 'map-light-rheostat.xml')).replace('map-light-rheostat.ac', 'map-light-rheostat402.ac').replace('controls/lighting/map/intensity-norm', 'c402/sw/dim').replace('<factor>180</factor>', '<factor>270</factor><offset-deg>-135</offset-deg>'));
  fs.writeFileSync(path.join(INT, 'Panel/Controls/switches402.xml'), `<?xml version="1.0"?>\n<PropertyList><path>left-switches-panel402.ac</path>\n${S.join('\n')}\n</PropertyList>\n`);
  P.push(model(C + 'switches402.xml', -0.567 * SX, y0, panelZ(y0 + 0.06) + 0.0022, { name: 'LeftSwitchesPanel', pitch: PITCH }));
}
P.push(model('Instruments/k-comp/comp.xml', 0, 0.184, -2.611));
fs.writeFileSync(path.join(INT, 'Panel/panel402.xml'), `<?xml version="1.0"?>\n<PropertyList>\n${P.join('\n')}\n</PropertyList>\n`);
for (const f of fs.readdirSync(I).filter((d) => d.startsWith('k-')).flatMap((d) => fs.readdirSync(path.join(I, d)).filter((n) => /\.xml$/.test(n)).map((n) => path.join(I, d, n)))) { const s = fs.readFileSync(f, 'latin1'), t = s.replace(/<path>\s*Aircraft\/[^<]*\/([^/<]+\.(?:ac|xml))\s*<\/path>/g, '<path>$1</path>'); if (t !== s) fs.writeFileSync(f, t); }

// ----------------------------------------------------------------------------------------------------------- entry file, conversion
const keep = /<object-name>\s*(ElevatorTrim(Wheel|Needle)|AileronTrim(Wheel|Needle)|RudderTrim(Wheel|Needle)|EngineControlsFrictionKnob|LeftSunVisor|RightSunVisor|RedInstrumentLightRheostat|UVInstrumentLightRheostat|FrontDomeLightSwitch)\s*<\/object-name>/;
const anim = [...xml(path.join(C310, 'c310a.xml')).matchAll(/<animation>[\s\S]*?<\/animation>/g)].map((m) => m[0]).filter((a) => keep.test(a) && /<type>\s*(knob|rotate|slider)\s*</.test(a)).map((a) => a.replace(/<action>[\s\S]*?<\/action>/g, '').replace(/<hovered>[\s\S]*?<\/hovered>/g, ''));
const hinge = (n, f, a, b) => `<animation><type>rotate</type><object-name>${n}</object-name><property>c402/door-norm</property><factor>${f}</factor><axis><x1-m>${a[0]}</x1-m><y1-m>${a[1]}</y1-m><z1-m>${a[2]}</z1-m><x2-m>${b[0]}</x2-m><y2-m>${b[1]}</y2-m><z2-m>${b[2]}</z2-m></axis></animation>`;
const ped = (s) => model('pedals/pedals.xml', s * 0.35, -0.578 + DY, 0.314 + DZ, { name: s < 0 ? 'LeftPedals' : 'RightPedals', pitch: 13.3 }), ml = mapFront([-0.575, -0.03, 0.6]);
fs.writeFileSync(path.join(INT, 'c402.xml'), `<?xml version="1.0"?>\n<PropertyList>\n<path>c402int.ac</path>\n${anim.join('\n')}\n${hinge('door-upper', -110, [-0.163, -0.525, 0.351], [0.228, -0.526, 0.351])}\n${hinge('door-lower', 125, [-0.185, -0.583, -0.859], [0.25, -0.561, -0.859])}\n<model><name>Panel</name><path>Panel/panel402.xml</path></model>\n${ped(-1)}\n${ped(1)}\n${model('map-light/map-light.xml', ml[0] + 0.004, ml[1], ml[2], { name: 'MapLight', roll: -8 })}\n</PropertyList>\n`);
// parts turning about a line object: FlightGear takes the direction from the order of the line's references and <swap-axis-direction/>,
// the converter from the vertex list (wrong way round for this aircraft's gauges): written out as two points
for (const f of ((w = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? w(path.join(d, e.name)) : /\.xml$/.test(e.name) ? [path.join(d, e.name)] : []))) => w(INT))()) {
  const s = xml(f), ac = s.match(/<path>\s*([^<]+\.ac)\s*<\/path>/)?.[1]; if (/pedals\.xml$/.test(f)) continue; /* the 310's toe brakes tilt the wrong way, the converter's direction is right */ if (!ac || !/<axis>\s*<object-name>/.test(s) || !fs.existsSync(path.join(path.dirname(f), ac))) continue;
  const O = load(path.join(path.dirname(f), ac));
  fs.writeFileSync(f, s.replace(/<axis>\s*<object-name>\s*([^<]+?)\s*<\/object-name>([\s\S]*?)<\/axis>/g, (m, n, rest) => { const o = O.get(n); if (!o) { console.log('no axis object', n, 'in', ac); return m; } const q = o.S[0].refs.slice(0, 2).map((r) => o.V[r[0]]); if (/swap-axis-direction/.test(rest)) q.reverse(); return `<axis>${q.map(([y, z, x], i) => `<x${i + 1}-m>${x.toFixed(6)}</x${i + 1}-m><y${i + 1}-m>${y.toFixed(6)}</y${i + 1}-m><z${i + 1}-m>${z.toFixed(6)}</z${i + 1}-m>`).join('')}</axis>`; }));
}
const LIC = 'GPL-3.0; Cessna 310 cabin: magnetic-eagle (TheFGFSEagle), ysopflying, chad3006 and the c310-family contributors; Cessna 421 instruments: Emmanuel Baranger (helijah), GPL-2.0-or-later; modified into a Cessna 402C for T-Flight';
const run = (f, a) => execFileSync(process.execPath, [path.join(ROOT, 'tools/gltf', f), ...a], { cwd: ROOT, stdio: 'inherit' });
run('ac2glb.mjs', ['--src', WORK, '--acdir', 'c310-family', '--entry', 'Models/Interior/c402.xml', '--nested-scope', '--noatlas', '^(interior|front-seats|panel402|glareshield|yoke-pedal)\\.png$', '--out', RAW, '--license', LIC]);
if (flag('--raw')) process.exit(0);
const EYES = ['-0.36,0.18,-1.80', '0.36,0.18,-1.80', '0.36,0.12,-1.06', '-0.34,0.12,0.70'];
run('cabinlight.mjs', [RAW, OUT, ...EYES.flatMap((e) => ['--eye', e]), '--blockers', 'assets/models/c402.glb@0,0,0', '--split', '0.17', '--fine', '0.04', '--max', '76000', ...(flag('--fast') ? ['--rays', '32', '--bounces', '3'] : [])]);
fs.writeFileSync(path.join(ROOT, 'assets/models/c402_pit-LICENSE.txt'), `assets/models/c402_pit.glb: cockpit, cabin and instruments of our Cessna 402C, made from two FlightGear aircraft.
1. Cessna 310 ("c310-family", https://github.com/TheFGFSEagle/c310-family): cabin lining, seats, glareshield, instrument panel, engine and
   flight instruments, switches, yokes, pedals, pedestal. Authors: magnetic-eagle (TheFGFSEagle), ysopflying, chad3006 and contributors.
   Licence: GNU General Public License, version 3, https://www.gnu.org/licenses/gpl-3.0.html
2. Cessna 421 Golden Eagle (FGAddon, https://sourceforge.net/p/flightgear/fgaddon/HEAD/tree/trunk/Aircraft/Cessna-421-Golden-Eagle/):
   attitude indicator, HSI, KX 165 / KNS 80 / KT 76A radios, radar altimeter, compass. (c) 2011 Emmanuel Baranger (helijah) and contributors.
   Licence: GNU General Public License, version 2 or (at your option) any later version.
The combined file is distributed under the GNU General Public License, version 3.
Changed for T-Flight in December 2026 (tools/gltf/pack_c402pit.mjs = the complete modification script): lining bent onto the 402C fuselage and
continued over five window bays, new rear wall and door trims, seats repeated, wider panel with another layout, dial faces redrawn for the
402C's ranges, new switch panel lettering, daylight baked into the vertices, converted to glTF.
Not an official Cessna / Textron product; not for real flight.
`);
