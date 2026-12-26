// Extra 300L cabin -> assets/models/ea300_pit.glb.
// Steel-tube frame, side walls, seat supports, front panel and control sticks: EXTRA-EA300 for FlightGear by Patrizio Melis
// (GPL-2.0, _dbg/cand/ea300), full detail. Built new here, because the source panel is a plain board: rear instrument panel in the
// factory outline and hole pattern (Pilot's Operating Handbook Extra 300L, fig. 7.6.1) with instruments, switches, breakers and
// placards, seats, belts, pedals, throttle, propeller / mixture knobs, trim, fuel selector, vents, canopy frame with handles.
// Then the daylight of the cabin per vertex (cabinlight.mjs). Usage (repo root): node tools/gltf/pack_ea300pit.mjs [--raw | --rays 32]
// Frame: X right, Y up, Z aft, metres = FlightGear (y, z, x) of the exterior model.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld } from '@gltf-transform/functions';
import { ShapeUtils, Vector2 } from '../../vendor/three/build/three.module.js';
import { V, clamp, smooth, mix, mesh, vert, surface, append, join, xform, flip, mirrorX, rotate, split, rim, lathe, rod, tube, rbox } from './g120tp/geom.mjs';
import { parseAC } from './fgac.mjs';
import { art, SWITCH, BREAK } from './pack_ea300art.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), INT = path.join(ROOT, '_dbg/cand/ea300/Models/Interior'), OUT = path.join(ROOT, 'assets/models/ea300_pit.glb'), TMP = path.join(ROOT, '_dbg/ea300w/pit_raw.glb'), SHEET = path.join(ROOT, '_dbg/ea300w/art.png');
const A = await art(SHEET);
const range = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n), TAU = Math.PI * 2, DEG = Math.PI / 180;
const stat = [], nodes = [], add = (mat, ...ms) => stat.push(...ms.map((m) => [mat, m]));
const node = (name, pivot, prims, o = {}) => { nodes.push({ name, pivot, prims: prims.map(([k, m]) => [k, xform(m, (p) => V.sub(p, pivot))]), ...o }); };
const pick = (m, f) => { const [a, b] = split(m, f); return { inn: a, out: b }; };
const both = (f) => { f(1, (m) => m); f(-1, mirrorX); };
const orient = (m, test) => { let d = 0; for (let i = 0; i < m.P.length; i++) d += V.dot(m.N[i], test(m.P[i])); return d < 0 ? flip(m) : m; };
const superE = (a, n) => { const c = Math.cos(a), s = Math.sin(a); return [Math.sign(c) * Math.pow(Math.abs(c), 2 / n), Math.sign(s) * Math.pow(Math.abs(s), 2 / n)]; };
const frame = (c, n, u) => { n = V.norm(n); const x = V.norm(V.cross(u, n)); u = V.cross(n, x); return (a, b, z = 0) => V.add(c, V.add(V.add(V.mul(x, a), V.mul(u, b)), V.mul(n, z))); };
const inFrame = (m, c, n, u) => { const F = frame([0, 0, 0], n, u), R = (q) => F(q[0], q[1], q[2]); return xform(m, (p) => V.add(c, R(p)), R); };
const plate = (c, w, h, r, d, n, u, mat) => [mat, inFrame(rbox([w, h, d], [0, 0, 0], r, 2), c, n, u)];
const uvC = (name) => { const [x, y, w, h] = A.cell[name], e = 0.5; return (a, b) => [(x + e + a * (w - 2 * e)) / A.S, (y + e + b * (h - 2 * e)) / A.S]; };
const quad = (c, w, h, n, u, name) => { const F = frame(c, n, u), m = mesh(), U = name ? uvC(name) : (a, b) => [a, b]; for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) vert(m, F((a * w) / 2, (b * h) / 2), V.norm(n), U((a + 1) / 2, (1 - b) / 2)); m.I.push(0, 1, 2, 0, 2, 3); return m; };
const disc = (c, r, n, u, name, seg = 48, k = 250 / 256) => { const F = frame(c, n, u), m = mesh(), U = name ? uvC(name) : (a, b) => [a, b]; vert(m, c, V.norm(n), U(0.5, 0.5)); for (let i = 0; i <= seg; i++) { const a = (i / seg) * TAU; vert(m, F(r * Math.cos(a), r * Math.sin(a)), V.norm(n), U(0.5 + 0.5 * k * Math.cos(a), 0.5 - 0.5 * k * Math.sin(a))); if (i) m.I.push(0, i, i + 1); } return m; };
const label = (c, name, n, u, k = 1) => quad(c, (A.size[name][0] / 1000) * k, (A.size[name][1] / 1000) * k, n, u, name);
const F3 = (x, y, z) => [y, z, x]; // FlightGear metres -> cabin frame

// ===== parts of the source model
function ac(file, re, { crease = 40, k = 1, at = [0, 0, 0] } = {}) {
  const m = mesh(), walk = (o, l) => {
    const L = l.map((v, i) => v + o.loc[i]);
    if (re.test(o.name || '') && o.surfs.length) {
      const P = o.verts.map((v) => V.add(at, V.mul([-(v[2] + L[2]), v[1] + L[1], v[0] + L[0]], k))), key = P.map((p) => p.map((q) => Math.round(q * 1e4)).join()), faces = [], by = new Map();
      for (const s of o.surfs) { if ((s.flags & 15) !== 0 || s.refs.length < 3) continue; const r = s.refs.map((q) => q[0]), n = [0, 0, 0]; for (let i = 0; i < r.length; i++) { const a = P[r[i]], b = P[r[(i + 1) % r.length]]; n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]); } const area = V.len(n); if (area < 1e-10) continue; const f = { r, n: V.mul(n, 1 / area), area }; faces.push(f); for (const i of r) (by.get(key[i]) || by.set(key[i], []).get(key[i])).push(f); }
      const c = Math.cos(crease * DEG);
      for (const f of faces) {
        const id = f.r.map((i) => { let n = [0, 0, 0]; for (const g of by.get(key[i])) if (V.dot(g.n, f.n) > c) n = V.add(n, V.mul(g.n, g.area)); return vert(m, P[i], V.norm(n), [0, 0]); });
        if (id.length === 3) m.I.push(...id); else { const ax = [0, 1, 2].reduce((b, i) => (Math.abs(f.n[i]) > Math.abs(f.n[b]) ? i : b), 0), [u, w] = [(ax + 1) % 3, (ax + 2) % 3], sg = f.n[ax] > 0 ? 1 : -1; for (const t of ShapeUtils.triangulateShape(f.r.map((i) => new Vector2(P[i][u] * sg, P[i][w])), [])) { const [p, q, r] = t.map((i) => id[i]), g = V.cross(V.sub(m.P[q], m.P[p]), V.sub(m.P[r], m.P[p])); m.I.push(...(V.dot(g, f.n) < 0 ? [p, r, q] : [p, q, r])); } }
      }
    }
    for (const q of o.kids) walk(q, L);
  };
  for (const r of parseAC(path.join(INT, file)).roots) walk(r, [0, 0, 0]);
  if (!m.I.length) throw new Error('nothing: ' + re); return m;
}
const shellAxis = (p) => [-p[0], -0.1 - p[1], 0];
add('tube', ac('interior.ac', /^Inner-Cage/, { crease: 50 }));
{ // side walls: light grey composite below the canopy sill, dark carbon laminate further down
  const sh = orient(ac('interior.ac', /^Interior-Shell\.000$/), shellAxis), g = pick(sh, (p) => (p[2] > 2.28 ? 1 : 0.06 - p[1] + 0.02 * Math.sin(p[2] * 2)));
  add('trim', g.inn); add('carbon', g.out); const ends = ac('interior.ac', /^Interior-Shell\.00[12]$/); add('black', ends, flip(ends));
  const w = ac('interior.ac', /^Interior-Tickness$/); add('trim', w, flip(w));
}
{ const s = ac('interior.ac', /^Seat-Support/); add('bracket', s, flip(s)); }
{ // front seat panel of the source with two dials (parts catalogue: airspeed and altimeter only)
  const p = ac('interior.ac', /^Panel\.00[345]$/); add('panel', p, flip(p));
}

// ===== flat plates with holes and a fine bevel: outline / holes in plate millimetres (x right, d down)
const arcPts = (cx, cy, r, a0, a1, n) => range(a0, a1, n).map((a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)]), circle = (x, y, r, n = 44) => Array.from({ length: n }, (_, i) => [x + r * Math.cos((i / n) * TAU), y + r * Math.sin((i / n) * TAU)]);
function round(pts) { // [x, y, r] corners -> polyline with arcs
  const out = [], N = pts.length; for (let i = 0; i < N; i++) { const [x, y, r = 0] = pts[i], a = pts[(i + N - 1) % N], b = pts[(i + 1) % N]; if (!r) { out.push([x, y]); continue; } const u = [a[0] - x, a[1] - y], v = [b[0] - x, b[1] - y], lu = Math.hypot(...u), lv = Math.hypot(...v), th = Math.acos(clamp((u[0] * v[0] + u[1] * v[1]) / lu / lv, -1, 1)), t = Math.min(r / Math.tan(th / 2), lu * 0.49, lv * 0.49), n = Math.max(2, Math.round((Math.PI - th) / 0.2)); const p = [x + (u[0] / lu) * t, y + (u[1] / lu) * t], q = [x + (v[0] / lv) * t, y + (v[1] / lv) * t]; for (let k = 0; k <= n; k++) { const s = k / n, w = 1 - s; out.push([w * w * p[0] + 2 * w * s * x + s * s * q[0], w * w * p[1] + 2 * w * s * y + s * s * q[1]]); } }
  return out.filter((p, i) => { const q = out[(i + 1) % out.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.05; });
}
const areaOf = (P) => P.reduce((s, p, i) => { const q = P[(i + 1) % P.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
function offset(P, d) { const s = areaOf(P) > 0 ? 1 : -1, N = P.length, en = (i) => { const a = P[i], b = P[(i + 1) % N], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [((b[1] - a[1]) / l) * s, (-(b[0] - a[0]) / l) * s]; }; return P.map((p, i) => { const a = en((i + N - 1) % N), b = en(i), k = 1 + a[0] * b[0] + a[1] * b[1]; return [p[0] + ((a[0] + b[0]) / Math.max(k, 0.4)) * d, p[1] + ((a[1] + b[1]) / Math.max(k, 0.4)) * d]; }); } // d > 0: outwards
function sheetPlate(outline, holes, at, n, { t = 2.2, bev = 0.5 } = {}) { // at(x, d, out mm) -> point; n = face normal
  const m = mesh(), front = offset(outline, -bev), H = holes.map((h) => offset(h, bev)), all = [front, ...H], base = [];
  for (const L of all) { base.push(m.P.length); for (const p of L) vert(m, at(p[0], p[1], 0), n, [p[0] / 100, p[1] / 100]); } const flat = all.flat();
  for (const f of ShapeUtils.triangulateShape(front.map((p) => new Vector2(...p)), H.map((h) => h.map((p) => new Vector2(...p))))) { const g = V.cross(V.sub(m.P[f[1]], m.P[f[0]]), V.sub(m.P[f[2]], m.P[f[0]])); m.I.push(...(V.dot(g, n) < 0 ? [f[0], f[2], f[1]] : f)); } void flat;
  const wall = (A0, B0, z0, z1, out) => { const N = A0.length; for (let i = 0; i < N; i++) { const j = (i + 1) % N, q = [at(...A0[i], z0), at(...A0[j], z0), at(...B0[j], z1), at(...B0[i], z1)]; let g = V.norm(V.cross(V.sub(q[1], q[0]), V.sub(q[2], q[0]))); const c = V.sub(at(A0[i][0], A0[i][1], 0), at(...out(i), 0)); if (V.dot(g, V.add(V.mul(c, 1e3), V.mul(n, 0.01))) < 0) g = V.mul(g, -1); const k = m.P.length; for (const p of q) vert(m, p, g, [0, 0]); const w = V.cross(V.sub(q[1], q[0]), V.sub(q[2], q[0])); m.I.push(...(V.dot(w, g) > 0 ? [k, k + 1, k + 2, k, k + 2, k + 3] : [k, k + 2, k + 1, k, k + 3, k + 2])); } };
  wall(front, outline, 0, -bev, (i) => offset(front, -1)[i]); wall(outline, outline, -bev, -t, (i) => offset(outline, -1)[i]); holes.forEach((h, k) => { wall(H[k], h, 0, -bev, (i) => offset(H[k], 1)[i]); wall(h, h, -bev, -t, (i) => offset(h, 1)[i]); }); return m;
}
// flat pointer: outline in mm round its pivot, extruded
const needle = (c, pts, z0, z1, a = 0) => { const s = Math.sin(a), k = Math.cos(a), at = (x, d, o) => V.add(c, [(x * k - d * s) / 1000, (-(x * s) - d * k) / 1000, (z1 + o) / 1000]); return sheetPlate(pts, [], at, [0, 0, 1], { t: z1 - z0, bev: 0.12 }); };
const lance = (len, tail, w0, w1, tip) => [[-w0 * 0.42, tail], [w0 * 0.42, tail], [w0 / 2, 0], [w1 / 2, -(len - tip)], [0.12, -len], [-0.12, -len], [-w1 / 2, -(len - tip)], [-w0 / 2, 0]];
const cap = (c, r, z0, z1, seg = 24) => lathe([[z0, r], [z1 - 0.0004, r], [z1, r - 0.0005], [z1, 0]], c, [0, 0, 1], seg);

// ===== rear instrument panel
const K = 0.951e-3, ZP = 1.2563, TOP = 0.4613, P = (x, d, o = 0) => [x * K, TOP - d * K, ZP + o / 1000], nP = [0, 0, 1], uP = [0, 1, 0];
const HALF = [[122, 0, 34], [328, 121, 34], [329, 201, 3], [222, 201], ...arcPts(222, 214, 13, -Math.PI / 2, -1.5 * Math.PI, 12).slice(1, -1), [222, 227], [236, 227, 2.5], [236, 236], [219, 236], [200, 281, 3], [196, 289, 4]];
const OUTL = round([...HALF, ...HALF.slice().reverse().map(([x, y, r]) => [-x, y, r])]);
const INST = { amp: [-171, 76, 26], asi: [-94, 50, 40], compass: [0, 50, 29], oil: [95, 50, 40], edm: [171, 76, 29], com: [281, 150, 29], rpm: [189, 150, 40], g: [95, 135, 40], mpff: [0, 135, 40], alt: [-94, 135, 40], fuelA: [-193, 150, 26], fuelW: [-281, 150, 26] };
add('panel', sheetPlate(OUTL, Object.values(INST).map(([x, y, r]) => circle(x, y, r)), P, nP, { t: 2.4, bev: 0.6 }));
add('groove', quad(P(0, 236.4, 0.15), 437 * K, 0.0007, nP, uP)); // seam above the breaker strip
const slotScrew = (c, r, mat, a = 0.5) => { add(mat, lathe([[0, r], [r * 0.32, r * 0.93], [r * 0.52, r * 0.62], [r * 0.56, 0]], c, nP, 18)); for (const t of [a, a + Math.PI / 2]) { const F = frame(V.add(c, [0, 0, r * 0.57]), nP, [Math.sin(t), Math.cos(t), 0]), m = mesh(); for (const [x, y] of [[-0.12, -0.62], [0.12, -0.62], [0.12, 0.62], [-0.12, 0.62]]) vert(m, F(x * r, y * r), nP, [0, 0]); m.I.push(0, 1, 2, 0, 2, 3); add('groove', m); } };
for (const [x, y] of [[155, 25], [220, 65], [285, 105], [320, 192], [198, 214], [47, 9]]) for (const s of [1, -1]) slotScrew(P(s * x, y), 0.0043, 'steel', (x * 0.37 + s) % 3);

// AN instruments sit behind the panel (four screws), VDO gauges come from the front with their own ring
const Z0 = -4.4;
function instrument(name, { cell = name, screws = true, front = false, glass = true, at = INST[name], skip = -1, to = P, k = K * 1000, hole = null } = {}) {
  const [x, y, r0] = at, R = r0 * k, c = to(x, y), z = (o) => V.add(c, [0, 0, o / 1000]), rd = R - (front ? 2.2 : 3.4);
  add('black', lathe([[-0.085, 0], [-0.085, (R * 0.93) / 1000], [-0.004, (R * 0.96) / 1000]], c, nP, 28));
  if (front) add('bezel', lathe([[0, R + 2.6], [1.8, R + 2.5], [2.9, R + 1.6], [3.0, R + 0.6], [2.2, R - 0.8], [Z0 + 0.4, rd + 0.3], [Z0, rd - 0.1]].map(([a, b]) => [a / 1000, b / 1000]), c, nP, 48));
  else add('bezel', lathe([[-1.0, R + 0.2], [-1.0, R - 0.5], [-1.5, R - 1.2], [Z0 + 0.5, rd + 0.3], [Z0, rd - 0.1]].map(([a, b]) => [a / 1000, b / 1000]), c, nP, 48));
  if (!hole) add('dial', disc(z(Z0), rd / 1000, nP, uP, cell)); else { const [w, h, q] = hole, U = uvC(cell), f = sheetPlate(circle(0, 0, rd, 64), [round([[-w, -h, q], [w, -h, q], [w, h, q], [-w, h, q]])], (x0, d, o) => V.add(z(Z0), [x0 / 1000, -d / 1000, o / 1000]), nP, { t: 1.2, bev: 0.1 }); f.U = f.P.map((p) => U(0.5 + ((p[0] - c[0]) / rd) * 500 * (250 / 256), 0.5 - ((p[1] - c[1]) / rd) * 500 * (250 / 256))); add('dial', f); }
  if (glass) { const g = mesh(), rg = (front ? R - 0.9 : R - 0.8) / 1000, zg = front ? 0.0012 : -0.0008; vert(g, V.add(c, [0, 0, zg + 0.0009]), nP, [0.5, 0.5]); for (const q of [0.55, 1]) for (let i = 0; i <= 40; i++) { const a = (i / 40) * TAU, n = V.norm([Math.cos(a) * q * 0.09, Math.sin(a) * q * 0.09, 1]); vert(g, V.add(c, [Math.cos(a) * rg * q, Math.sin(a) * rg * q, zg + 0.0009 * (1 - q * q)]), n, [0.5 + 0.5 * q * Math.cos(a), 0.5 + 0.5 * q * Math.sin(a)]); } for (let i = 0; i < 40; i++) g.I.push(0, 1 + i, 2 + i, 1 + i, 42 + i, 43 + i, 1 + i, 43 + i, 2 + i); add('glass', g); }
  if (screws) { const s = r0 > 35 ? 31.5 : 23.4; [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([a, b], i) => i !== skip && slotScrew(to(x + a * s, y + b * s), 0.0029, 'screw', i + x)); }
  return { c, z, rd };
}
const pointer = (name, c, prims) => node(name, c, prims, { axis: nP });
{ const i = instrument('asi'); pointer('asiN', i.c, [['needle', needle(i.c, lance(29.5, 9, 4.2, 1.7, 5), -3.4, -2.9)], ['black', cap(i.c, 0.0042, -0.0036, -0.0022)]]); }
{
  const i = instrument('alt', { skip: 3 });
  pointer('altC', i.c, [['needle', needle(i.c, [[-0.35, 4], [0.35, 4], [0.3, -24], [2.6, -31.5], [-2.6, -31.5], [-0.3, -24]], -4.1, -3.8)]]);
  pointer('altB', i.c, [['needle', needle(i.c, [[-1.5, 8], [1.5, 8], [1.6, 0], [3.0, -13], [0.2, -19.5], [-0.2, -19.5], [-3.0, -13], [-1.6, 0]], -3.6, -3.1)]]);
  pointer('altA', i.c, [['needle', needle(i.c, lance(30.5, 10, 3.6, 1.8, 6), -2.8, -2.3)], ['black', cap(i.c, 0.0038, -0.0036, -0.0017)]]);
  const w = 34.6 / 250; add('screen', quad(i.z(Z0 + 0.25), 0.0118, 0.0058, nP, uP)); stat.pop(); node('baroW', V.add(i.c, [112 * w / 1000, 0, (Z0 + 0.25) / 1000]), [['screen', quad(V.add(i.c, [112 * w / 1000, 0, (Z0 + 0.25) / 1000]), 0.0122, 0.0062, nP, uP)]]);
  const k = P(-94 - 30.5, 135 + 30.5); add('bezel', lathe([[-0.002, 0.0074], [0.0012, 0.0072], [0.0018, 0.006], [0.0018, 0]], k, nP, 26)); node('baroK', V.add(k, [0, 0, 0.0018]), [['knob', knurl(V.add(k, [0, 0, 0.0018]), 0.0052, 0.0105, nP)]], { axis: nP });
}
{ const i = instrument('oil'), a = V.add(i.c, [-0.0088, 0, 0]), b = V.add(i.c, [0.0088, 0, 0]); void a; void b; for (const [n, s] of [['oilP', -1], ['oilT', 1]]) { void s; pointer(n, i.c, [['needle', needle(i.c, lance(27.5, 6, 3.2, 1.3, 4), -3.6 + (s > 0 ? 0.6 : 0), -3.2 + (s > 0 ? 0.6 : 0))], ...(s > 0 ? [['black', cap(i.c, 0.0046, -0.0036, -0.0018)]] : [])]); } }
{ const i = instrument('rpm', { screws: false, front: true }); pointer('rpmN', i.c, [['needle', needle(i.c, lance(29, 9, 3.8, 1.5, 5), -3.4, -2.9)], ['black', cap(i.c, 0.0046, -0.0036, -0.0020)]]); }
{ const i = instrument('mpff'); pointer('mapN', i.c, [['needle', needle(i.c, lance(29, 5, 3.8, 1.5, 5), -3.0, -2.5)], ['black', cap(i.c, 0.0046, -0.0036, -0.0018)]]); pointer('ffN', i.c, [['needleO', needle(i.c, lance(27, 5, 3.4, 1.4, 4), -3.8, -3.4)]]); }
{
  const i = instrument('g', { skip: 3 }); pointer('gMin', i.c, [['needleO', needle(i.c, lance(26, 6, 2.2, 1.1, 4), -4.1, -3.8)]]); pointer('gMax', i.c, [['needleO', needle(i.c, lance(26, 6, 2.2, 1.1, 4), -3.6, -3.3)]]);
  pointer('gN', i.c, [['needle', needle(i.c, lance(29, 9, 3.8, 1.6, 5), -3.0, -2.5)], ['black', cap(i.c, 0.0042, -0.0036, -0.0018)]]);
  const k = P(95 - 30.5, 135 + 30.5); add('bezel', lathe([[-0.002, 0.0074], [0.0012, 0.0072], [0.0018, 0.006], [0.0018, 0]], k, nP, 26)); node('gReset', V.add(k, [0, 0, 0.0018]), [['knob', knurl(V.add(k, [0, 0, 0.0018]), 0.0052, 0.009, nP)]], { axis: nP });
}
{ const i = instrument('amp', { screws: false, front: true }); pointer('ampN', i.c, [['needleO', needle(i.c, lance(18, 5, 3, 1.3, 3), -3.4, -2.9)], ['black', cap(i.c, 0.0058, -0.0036, -0.0016)]]); }
for (const n of ['fuelA', 'fuelW']) { const i = instrument(n, { screws: false, front: true }); pointer(n + 'N', i.c, [['needleO', needle(i.c, lance(18, 5, 3, 1.3, 3), -3.4, -2.9)], ['black', cap(i.c, 0.0058, -0.0036, -0.0016)]]); }
{ // compass: the window is a real opening in the face, the card drum turns behind it
  const i = instrument('compass', { hole: [18.4, 8.9, 1.6] }), r = 0.030, U = uvC('card'), m = mesh(), c = V.add(i.c, [0, 0, -0.0370]);
  for (let j = 0; j <= 72; j++) { const a = (j / 72) * TAU, n = [Math.sin(a), 0, Math.cos(a)]; for (const y of [-1, 1]) vert(m, V.add(c, [n[0] * r, y * 0.0074, n[2] * r]), n, U(j / 72, y > 0 ? 0 : 1)); if (j) { const q = (j - 1) * 2; m.I.push(q, q + 2, q + 3, q, q + 3, q + 1); } }
  node('card', c, [['dial', m]], { axis: [0, 1, 0] });
  add('black', disc(V.add(i.c, [0, 0, -0.024]), (i.rd - 0.2) / 1000, nP, uP)); add('needleO', quad(V.add(i.c, [0, 0, -0.0052]), 0.0006, 0.0166, nP, uP));
}
{ const i = instrument('edm', { front: false, screws: true }); const w = i.rd / 250 / 1000, c = V.add(i.z(Z0 + 0.3), [0, 27 * w, 0]); node('scrEDM', c, [['screen', quad(c, 376 * w, 206 * w, nP, uP)]]); for (const [n, x] of [['edmStep', -110], ['edmLF', 110]]) { const p = V.add(i.z(Z0), [x * w, -124 * w, 0]); node(n, p, [['knob', lathe([[0, 0.0030], [0.0030, 0.0029], [0.0036, 0.0022], [0.0036, 0]], p, nP, 20)]]); } }
{ // radio: window, volume and frequency knobs, two keys
  const i = instrument('com', { front: false, screws: true }), w = i.rd / 250 / 1000, c = V.add(i.z(Z0 + 0.3), [0, 76 * w, 0]); node('scrCOM', c, [['screen', quad(c, 286 * w, 92 * w, nP, uP)]]);
  for (const [n, x] of [['comMde', -52], ['comSto', 52]]) { const p = V.add(i.z(Z0), [x * w, 196 * w, 0]); node(n, p, [['knob', lathe([[0, 0.0021], [0.0040, 0.0020], [0.0046, 0.0014], [0.0046, 0]], p, nP, 16)]]); }
  for (const [n, x, r, h] of [['comVol', -122, 0.0058, 0.0125], ['comFrq', 122, 0.0066, 0.0135]]) { const p = V.add(i.z(Z0), [x * w, -106 * w, 0]); node(n, p, [['knob', knurl(p, r, h, nP)], ['needle', quad(V.add(p, [0, r * 0.55, h + 0.0002]), 0.0009, r * 0.62, nP, uP)]], { axis: nP }); }
}
function knurl(c, r, h, n, seg = 18) { // turned knob with grip ribs
  const u = Math.abs(n[1]) > 0.8 ? [0, 0, -1] : [0, 1, 0], F = frame(c, n, u), prof = [[0, 0.98], [0.12, 1], [0.78, 0.97], [0.93, 0.86], [1, 0.62]], m = mesh(), N = seg * 4; // rib profile round the edge
  const rr = (i, k) => r * k * (1 - 0.055 * (i % 4 === 0 || i % 4 === 1 ? 0 : 1)); for (const [a, k] of prof) for (let i = 0; i <= N; i++) { const t = (i / N) * TAU; vert(m, F(rr(i, k) * Math.cos(t), rr(i, k) * Math.sin(t), a * h), V.norm(V.sub(F(Math.cos(t), Math.sin(t), a > 0.9 ? 0.9 : 0), c)), [0, 0]); }
  for (let j = 0; j < prof.length - 1; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + N + 1; m.I.push(a, a + 1, b + 1, a, b + 1, b); } const e = (prof.length - 1) * (N + 1), k = vert(m, F(0, 0, h * 1.01), n, [0, 0]); for (let i = 0; i < N; i++) { const p = vert(m, m.P[e + i], n, [0, 0]), q = vert(m, m.P[e + i + 1], n, [0, 0]); m.I.push(k, p, q); } return m;
}
{ // magneto / starter key with its ring label
  const c = P(-236, 104); add('dial', disc(V.add(c, [0, 0, 0.0004]), 0.0195, nP, uP, 'key')); add('bezel', lathe([[0, 0.0202], [0.0007, 0.0199], [0.0007, 0.0193]], c, nP, 40)); add('chrome', lathe([[0, 0.0115], [0.0022, 0.0112], [0.0034, 0.0098], [0.0034, 0.0066], [0.0026, 0.0062], [0.0026, 0]], c, nP, 32)); add('groove', quad(V.add(c, [0, 0, 0.0028]), 0.0015, 0.0085, nP, uP));
  const p = V.add(c, [0, 0, 0.0026]), at = (x, d, o) => V.add(p, [(o + 1.0) / 1000, -d / 1000, 0.0095 + x / 1000]), bow = round([[-8, -9.5, 5], [13, -9.5, 7], [13, 9.5, 7], [-8, 9.5, 5]]);
  const b1 = sheetPlate(bow, [circle(6.5, 0, 3.2, 18)], at, [1, 0, 0], { t: 2.0, bev: 0.3 }); node('key', p, [['steel', join(b1, mirrorBack(b1, p[0]), rod(p, V.add(p, [0, 0, 0.004]), 0.0032, 0.0032, 10))]], { axis: nP });
}
function mirrorBack(m, x0) { return xform(flip(m), (p) => [2 * x0 - p[0], p[1], p[2]], (n) => [-n[0], n[1], n[2]]).I.length ? (() => { const o = xform(m, (p) => [2 * x0 - p[0], p[1], p[2]], (n) => [-n[0], n[1], n[2]]); for (let i = 0; i < o.I.length; i += 3) [o.I[i + 1], o.I[i + 2]] = [o.I[i + 2], o.I[i + 1]]; return o; })() : mesh(); }
{ const c = P(-236, 139); add('chrome', lathe([[0, 0.0066], [0.0016, 0.0062], [0.0024, 0.0052], [0.0016, 0.0048]], c, nP, 28)); node('lampLV', c, [['lamp', lathe([[0.0008, 0.0049], [0.0032, 0.0043], [0.0050, 0.0027], [0.0056, 0]], c, nP, 22)]]); add('placard', label(P(-205, 139 - 28, 0.3), 'lowv', nP, uP)); stat.pop(); add('placard', label(P(-236, 126.8, 0.25), 'lowv', nP, uP, 0.86)); }
// switches: 11 positions at 25 mm, the unused ones plugged
for (let i = 0; i < 11; i++) {
  const c = P(-125 + i * 25, 195);
  if (i >= SWITCH.length) { add('screw', lathe([[0, 0.0062], [0.0009, 0.0060], [0.0014, 0.0050], [0.0014, 0]], c, nP, 22)); continue; }
  add('chrome', lathe([[0, 0.0066], [0.0021, 0.0064], [0.0021, 0.0046], [0.0048, 0.0044], [0.0050, 0.0026]], c, nP, 6)); add('steel', lathe([[0.0021, 0.0046], [0.0050, 0.0044], [0.0052, 0.0028]], c, nP, 20));
  const p = V.add(c, [0, 0, 0.0030]); node('sw' + i, p, [['chrome', rod(p, V.add(p, [0, 0, 0.012]), 0.0017, 0.0017, 12)], [i < 2 ? 'orange' : 'plastic', lathe([[0.0062, 0], [0.0062, 0.0026], [0.0074, 0.0031], [0.0205, 0.0036], [0.0220, 0.0030], [0.0224, 0]], p, nP, 18)]], { axis: [1, 0, 0] });
  add('placard', label(P(-125 + i * 25, 181.6, 0.25), 'sw' + i, nP, uP, 0.98));
}
// circuit breakers: 13 at 25 mm, rating on the button
BREAK.forEach(([id, , a], i) => {
  const c = P(-150 + i * 25, 258); add('steel', lathe([[0, 0.0066], [0.0014, 0.0064], [0.0014, 0.0050]], c, nP, 6)); add('bezel', lathe([[0.0012, 0.0052], [0.0030, 0.0050], [0.0030, 0.0040]], c, nP, 22));
  node('cb_' + id, c, [['plastic', lathe([[0.0030, 0.0038], [0.0062, 0.0037], [0.0068, 0.0032], [0.0068, 0]], c, nP, 22)], ['needle', lathe([[-0.006, 0.0036], [0.0029, 0.0036]], c, nP, 18)], ['placard', quad(V.add(c, [0, 0, 0.00695]), 0.0044, 0.0044, nP, uP, 'amp' + a)]], { axis: nP });
  add('placard', label(P(-150 + i * 25, 269.4, 0.25), 'cb' + i, nP, uP, 0.95));
});
{ // slip ball between switches and breakers
  const R = 0.105, C = P(0, 227.5), a0 = 16.5 * DEG, at = (a, y, z) => [C[0] + (R + y) * Math.sin(a), C[1] + R - (R + y) * Math.cos(a) - 0.0012, C[2] + z], U = uvC('slip'), H = 0.0056;
  add('bezel', inFrame(rbox([0.0735, 0.0205, 0.0036], [0, 0, 0], 0.0032, 2), V.add(C, [0, 0.0006, 0.0012]), nP, uP));
  add('dial', orient(surface(range(-a0, a0, 28), [-1, 1], (a, y) => at(a, y * H, 0.0033), { uv: (a, y) => U(0.5 + a / a0 / 2, 0.5 + y / 2), normal: () => nP }), () => nP));
  for (const s of [-1, 1]) slotScrew([C[0] + s * 0.0335, C[1] + 0.0006, C[2] + 0.003], 0.0021, 'screw'); node('ball', at(0, 0, 0.0042), [['ball', lathe(range(-90, 90, 10).map((t) => [0.0034 * Math.sin(t * DEG), 0.0050 * Math.cos(t * DEG)]), at(0, 0, 0.0042), nP, 20)]], { slip: R });
  add('glass', orient(surface(range(-a0, a0, 24), range(-1, 1, 6), (a, y) => at(a, y * H, 0.0052 + 0.0028 * Math.sqrt(Math.max(0, 1 - y * y))), { eps: 1e-2 }), () => nP));
}
for (const [n, x, d, k = 1] of [['va', -157, 38.5, 0.98], ['nosmoke', -276, 114.5, 0.95], ['solo', 243, 103], ['wing', -237, 189], ['reg', 281, 190], ['gset', 64, 177, 0.9], ['max', 237, 121, 0.8]]) if (n !== 'max' && n !== 'gset') add('placard', label(P(x, d, 0.25), n, nP, uP, k));

// hood: skin from the panel edge forward, closed in front (seen from outside and from the front seat)
{
  const top = OUTL.filter(([, y]) => y < 201.5), L = top.slice(top.reduce((b, p, i) => (p[0] < top[b][0] - 1e-6 || (p[0] === top[b][0] && p[1] > top[b][1]) ? i : b, 0), 0)), ring = [...L, ...top.slice(0, top.length - L.length)].filter(([x, y]) => !(y > 200 && Math.abs(x) < 300)).sort((a, b) => Math.atan2(a[0], 160 - a[1]) - Math.atan2(b[0], 160 - b[1]));
  const at = (p, t) => { const s = t * 0.27, k = 1 - 0.05 * t * t; return [p[0] * K * k * 0.9985, TOP - 0.0004 - p[1] * K - 0.03 * t * t * (1 - p[1] / 230), ZP - 0.0022 - s]; }, m = mesh(), N = ring.length, T = range(0, 1, 9);
  for (const t of T) ring.forEach((p, i) => { const a = at(ring[Math.max(0, i - 1)], t), b = at(ring[Math.min(N - 1, i + 1)], t), c = V.sub(at(p, t + 0.01), at(p, t - 0.01)); vert(m, at(p, t), V.norm(V.cross(c, V.sub(b, a))), [i / N, t]); });
  for (let j = 0; j < T.length - 1; j++) for (let i = 0; i < N - 1; i++) { const a = j * N + i, b = a + N; m.I.push(a, b, b + 1, a, b + 1, a + 1); } const h = orient(m, (p) => [p[0], p[1] - 0.3, 0]); add('hood', h, flip(xform(h, (p) => [p[0] * 0.992, p[1] - 0.0015, p[2]])));
  const f = mesh(), c = vert(f, [0, 0.32, ZP - 0.27], [0, 0, -1], [0, 0]); ring.forEach((p) => vert(f, at(p, 1), [0, 0, -1], [0, 0])); for (let i = 1; i < N; i++) f.I.push(c, i + 1, i); add('hood', orient(f, () => [0, 0, -1]));
}
// cheek plates with eyeball vents between panel and side wall
both((s, M) => {
  const at = (x, d, o) => [0.317 + x / 1000, 0.300 - d / 1000, ZP - 0.004 + o / 1000 - x * 0.00018], n = V.norm([0.18, 0, 1]), out = round([[0, -6, 6], [60, 16, 12], [74, 60, 6], [72, 132, 14], [6, 150, 8]]), c = at(35, 72, 0);
  add('panel', M(sheetPlate(out, [circle(35, 72, 20, 36)], at, n, { t: 2.2, bev: 0.5 })));
  add('black', M(lathe([[-0.012, 0.0205], [0.0008, 0.0232], [0.0030, 0.0226], [0.0034, 0.0204], [-0.0005, 0.0186], [-0.008, 0.0184]], c, n, 36))); const e = [s * c[0], c[1], c[2] - 0.004], ax = [s * n[0], 0, n[2]];
  { const [n2, x, d, k] = s > 0 ? ['poh', 38, 113, 0.92] : ['max', 37, 113, 1.08], q0 = at(x, d, 0), [w, h] = A.size[n2]; add('placard', inFrame(quad([0, 0, 0], (w / 1000) * k, (h / 1000) * k, [0, 0, 1], uP, n2), V.add([s * q0[0], q0[1], q0[2]], V.mul(ax, 0.0005)), ax, uP)); }
  node('vent' + (s > 0 ? 'R' : 'L'), e, [['steel', lathe(range(0, 72, 9).map((t) => [0.0178 * Math.cos((90 - t) * DEG) * 0 + 0.0178 * Math.sin(t * DEG), 0.0178 * Math.cos(t * DEG)]), e, ax, 32)], ['black', lathe([[0.0171, 0.0085], [0.0178, 0.0080], [0.0120, 0.0072], [0.0120, 0]], e, ax, 24)]], { axis: ax });
  const q = quad([0, 0, 0], 0.018, 0.009, [0, 0, 1], uP, 'vent'); add('placard', inFrame(q, V.add([s * at(33, 38, 0)[0], at(33, 38, 0)[1], at(33, 38, 0)[2]], V.mul(ax, 0.0004)), ax, uP)); for (const [x, d] of [[16, 14], [62, 34], [60, 122], [15, 134]]) { const p = at(x, d, 0); slotScrew([s * p[0], p[1], p[2] + 0.0002], 0.0036, 'steel', x); }
});

// ===== floor, control runs, foot trays, pedals
const floorY = (z) => -0.612 + 0.1188 * z;
{ const m = orient(surface(range(0.02, 2.05, 40), range(-0.235, 0.235, 14), (z, x) => [x, floorY(z), z], { uv: (z, x) => [z * 3, x * 3] }), () => [0, 1, 0]); add('floor', m, flip(xform(m, (p) => V.sub(p, [0, 0.004, 0])))); both((s, M) => add('bracket', M(rod([0.226, floorY(0.02) + 0.006, 0.02], [0.226, floorY(2.05) + 0.006, 2.05], 0.006, 0.006, 8)))); }
add('blackM', rod(F3(0.36, 0, -0.553), F3(1.40, 0, -0.43), 0.0125, 0.0125, 16)); for (const z of [0.55, 1.18, 1.52]) add('steel', lathe([[-0.012, 0.0125], [-0.011, 0.019], [0.011, 0.019], [0.012, 0.0125]], [0, mix(-0.553, -0.43, (z - 0.36) / 1.04), z], V.norm([0, 0.118, 1]), 20)); // elevator push rod
both((s, M) => {
  for (const [z0, z1, y, px] of [[0.70, 1.12, -0.375, 0.198], [-0.16, 0.25, -0.505, 0.198]]) { // foot tray with side flanges
    const c = [px, y, (z0 + z1) / 2]; add('blackM', M(rbox([0.094, 0.004, z1 - z0], c, 0.002, 1)), M(rbox([0.004, 0.03, z1 - z0], [px - 0.046, y + 0.014, c[2]], 0.002, 1)), M(rbox([0.004, 0.03, z1 - z0], [px + 0.046, y + 0.014, c[2]], 0.002, 1))); add('steel', M(rod([px - 0.03, y - 0.012, z0 + 0.03], [px - 0.03, y - 0.012, z1 - 0.03], 0.005, 0.005, 10)));
    add('bracket', M(rod([px - 0.05, y - 0.02, z1 - 0.06], [0.262, y - 0.03, z1 - 0.06], 0.008, 0.008, 10)), M(rod([px - 0.05, y - 0.02, z0 + 0.05], [0.262, y - 0.03, z0 + 0.05], 0.008, 0.008, 10)));
    const pv = [px, y + 0.01, z0 + 0.09], n = V.norm([0, 0.34, 1]), u = V.norm([0, 1, -0.34]), pc = [px, y + 0.155, z0 + 0.03], Q = frame(pc, n, u), name = `ped${z0 > 0 ? 'R' : 'F'}${s > 0 ? 'r' : 'l'}`, W = (m) => M(m);
    node(name, [s * pv[0], pv[1], pv[2]], [['blackM', W(join(inFrame(rbox([0.084, 0.034, 0.005], [0, 0, 0], 0.002, 2), pc, n, u), inFrame(rbox([0.084, 0.022, 0.004], [0, 0, 0], 0.002, 2), Q(0, -0.034, -0.003), V.norm([0, 0.75, 1]), V.norm([0, 1, -0.75])), rod(Q(-0.03, 0, -0.004), [px - 0.034, pv[1], pv[2]], 0.0065, 0.0065, 10), rod(Q(0.03, 0, -0.004), [px + 0.034, pv[1], pv[2]], 0.0065, 0.0065, 10), rod([px - 0.044, pv[1], pv[2]], [px + 0.044, pv[1], pv[2]], 0.009, 0.009, 14)))], ['placard', inFrame(quad([0, 0, 0], 0.072, 0.0253, [0, 0, 1], uP, 'extra'), [s * Q(0, 0, 0.0027)[0], Q(0, 0, 0.0027)[1], Q(0, 0, 0.0027)[2]], n, u)], ['chrome', W(rod(Q(0, 0.004, -0.012), [px, y + 0.03, z0 - 0.02], 0.004, 0.004, 10))]], { axis: [1, 0, 0] });
  }
});
// control sticks of the source, 1.35 x (0.49 m), leather boots
for (const [n, x, z] of [['stickR', 1.33178, -0.42198], ['stickF', 0.41008, -0.54693]]) {
  const p = F3(x, 0, z), o = { k: 1.35, at: p, crease: 45 }; node(n, p, [['blackM', ac('Yoke/yoke.ac', /^Yoke\.00[019]$/, o)], ['grip', ac('Yoke/yoke.ac', /^Yoke\.(006|010)$/, o)], ['redK', ac('Yoke/yoke.ac', /^Yoke\.00[28]$/, o)], ['steel', ac('Yoke/yoke.ac', /^Yoke\.00[347]$/, o)]], { axis: [1, 0, 0] });
  add('blackM', lathe([[-0.05, 0.026], [-0.012, 0.026], [-0.006, 0.02]], p, [0, 1, 0], 24)); const folds = [[-0.045, 0.088], [-0.036, 0.094], [-0.022, 0.074], [-0.012, 0.079], [0.004, 0.058], [0.014, 0.062], [0.034, 0.042], [0.046, 0.045], [0.072, 0.027], [0.105, 0.021], [0.112, 0.0225], [0.120, 0.0205]];
  const b = lathe(folds, p, [0, 1, 0], 40, { crease: 2 }); b.P = b.P.map((q, i) => { const a = Math.atan2(q[0], q[2] - p[2]), k = 1 + 0.05 * Math.sin(a * 5 + q[1] * 60) + 0.03 * Math.sin(a * 9 - q[1] * 90), f = smooth(0.12, 0.02, q[1] - p[1]); void i; return [q[0] * mix(1, k, f), q[1], p[2] + (q[2] - p[2]) * mix(1, k, f)]; }); add('leather', b);
}

// ===== seats: composite shell with side bolsters and a cut-out for the stick, cushions, harness
function seat(tag, base, lean) { // base [y, z] of the seat back foot, lean = back slope dz/dy
  const [y0, z0] = base, d = V.norm([0, 1, lean]), H = 0.80, prof = [[y0 - 0.060, z0 - 0.424], [y0 + 0.020, z0 - 0.420], [y0 + 0.048, z0 - 0.392], [y0 + 0.046, z0 - 0.33], [y0 + 0.012, z0 - 0.2], [y0 - 0.012, z0 - 0.09], [y0 + 0.012, z0 - 0.018], [y0 + 0.085, z0 + 0.03]];
  for (const t of [0.2, 0.34, 0.48, 0.62, 0.72]) prof.push([y0 + d[1] * t + 0.03 * Math.sin(t * 3.6) * 0.5, z0 + d[2] * t]); prof.push([y0 + d[1] * H, z0 + d[2] * H + 0.004], [y0 + d[1] * H + 0.012, z0 + d[2] * H + 0.028], [y0 + d[1] * H - 0.004, z0 + d[2] * H + 0.044]);
  const NP = prof.length - 1, at = (t) => { const u = clamp(t, 0, 1) * NP, i = Math.min(NP - 1, Math.floor(u)), f = u - i, g = (k) => prof[clamp(k, 0, NP)]; return [0, 1].map((j) => { const [a, b, c, e] = [g(i - 1)[j], g(i)[j], g(i + 1)[j], g(i + 2)[j]]; return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - e + f * (3 * (b - c) + e - a))); }); };
  const nrm = (t) => { const a = at(t - 0.004), b = at(t + 0.004), v = [b[0] - a[0], b[1] - a[1]], l = Math.hypot(...v) || 1; return [v[1] / l, -v[0] / l]; }; // towards the pilot
  const width = (t) => 0.208 - 0.026 * smooth(0.62, 1, t) - 0.012 * smooth(0.1, 0, t), S = (x, t) => { const w = width(t), k = x * w, [y, z] = at(t), n = nrm(t), b = (0.062 * smooth(0.05, 0.16, t) * smooth(1.0, 0.86, t) + 0.012) * smooth(0.62, 1, Math.abs(x)) ** 1.6 + 0.028 * smooth(0.35, 0.85, Math.abs(x)) * smooth(0.02, 0.1, t) * smooth(0.45, 0.2, t); return [k, y + n[0] * b, z + n[1] * b]; };
  let sh = orient(surface(range(-1, 1, 44), range(0, 1, 88), S, { eps: 2e-3 }), (p) => [0, 0.5, z0 - 0.3 - p[2]]);
  sh = pick(sh, (p) => { const zz = p[2] - (z0 - 0.43), ax = Math.abs(p[0]); if (p[1] > y0 + 0.3) return 1; const qx = ax - 0.078 + 0.04, qz = Math.abs(zz - 0.06) - 0.115 + 0.04; return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - 0.04; }).out; // around the stick
  const back = flip(xform(sh, (p) => p)); back.P = sh.P.map((p, i) => V.sub(p, V.mul(sh.N[i], 0.0045))); add('seat', sh, back, rim(sh, 0.0045));
  const holes = []; for (const x of [-0.085, 0.085]) holes.push(x); // harness slots
  const pad = (t0, t1, w, th, mat) => { // cushion lying on the shell between two profile positions
    const g = surface(range(-1, 1, 30), range(-1, 1, 40), (a, b) => { const e = Math.max(0, 1 - Math.pow(Math.abs(a), 7)) ** 0.5 * Math.max(0, 1 - Math.pow(Math.abs(b), 9)) ** 0.5, t = mix(t0, t1, (b + 1) / 2), n = nrm(t), [y, z] = at(t), seam = 1 - 0.18 * Math.exp(-(((a * w) / 0.006) ** 2)) - 0.14 * Math.exp(-(((Math.abs(b) - 0.36) / 0.02) ** 2)); return [a * w, y + n[0] * (0.006 + th * e * seam), z + n[1] * (0.006 + th * e * seam)]; }, { uv: (a, b) => [a * w * 10, b * 3], eps: 4e-3 });
    add(mat, orient(g, (p) => [0, 0.5, z0 - 0.3 - p[2]])); const e = []; for (let i = 0; i <= 80; i++) { const q = superE((i / 80) * TAU, 9), t = mix(t0, t1, (q[1] + 1) / 2), n = nrm(t), [y, z] = at(t); e.push([q[0] * w, y + n[0] * 0.011, z + n[1] * 0.011]); } add('piping', tube(e, 0.0032, 6, 1, { caps: false, up: [0.2, 0.7, -0.6] }));
  };
  pad(0.235, 0.455, 0.15, 0.034, 'cloth'); pad(0.525, 0.90, 0.15, 0.036, 'cloth');
  // five straps: two shoulder belts over the back, two pairs of lap belts, crotch strap; ratchet buckle on the cushion
  const on = (x, t, h) => { const n = nrm(t), [y, z] = at(t); return [x, y + n[0] * h, z + n[1] * h]; }, sect = (w) => [[-w / 2, -0.0008], [w / 2, -0.0008], [w / 2, 0.0008], [-w / 2, 0.0008]], flatS = (w) => sect(w).map(([a, b]) => [b, -a]), strap = (pts, w = 0.046) => add('web', tube(pts, 1, 4, 7, { sect: flatS(w), up: [1, 0, 0] })), lap = (pts, w = 0.046, t = 0.4) => { const n = nrm(t); add('web', tube(pts, 1, 4, 7, { sect: flatS(w), up: [0, -n[1], n[0]] })); };
  for (const s of [-1, 1]) {
    strap([on(s * 0.085, 1, -0.03), on(s * 0.085, 1, 0.006), on(s * 0.085, 0.955, 0.012), on(s * 0.084, 0.90, 0.026), on(s * 0.08, 0.8, 0.046), on(s * 0.074, 0.7, 0.047), on(s * 0.062, 0.6, 0.046), on(s * 0.05, 0.535, 0.034), on(s * 0.04, 0.47, 0.03), on(s * 0.026, 0.43, 0.045)]);
    lap([on(s * 0.198, 0.44, 0.045), on(s * 0.17, 0.435, 0.05), on(s * 0.12, 0.425, 0.05), on(s * 0.06, 0.405, 0.047), on(s * 0.012, 0.395, 0.047)]); lap([on(s * 0.198, 0.40, 0.043), on(s * 0.165, 0.385, 0.052), on(s * 0.11, 0.365, 0.052), on(s * 0.05, 0.35, 0.049), on(s * 0.006, 0.345, 0.049)]);
    const adj = on(s * 0.081, 0.82, 0.049), n = nrm(0.82); { const nn = [0, n[0], n[1]], tt = [0, -n[1], n[0]]; for (const q of [-0.009, 0.009]) stat.push(plate(V.add(adj, V.mul(tt, q)), 0.056, 0.0075, 0.002, 0.0045, nn, tt, 'steel')); for (const e of [-1, 1]) stat.push(plate(V.add(adj, [e * 0.0258, 0, 0]), 0.0045, 0.025, 0.002, 0.0045, nn, tt, 'steel')); }
  }
  strap([on(0, 0.30, 0.012), on(0, 0.32, 0.044), on(0, 0.345, 0.049), on(0, 0.38, 0.05)], 0.04); { const c = on(0, 0.385, 0.054), n = nrm(0.385), nn = [0, n[0], n[1]]; add('steel', lathe([[-0.004, 0.0], [-0.004, 0.024], [0.004, 0.0245], [0.0075, 0.021], [0.0075, 0.0]], c, nn, 30)); add('blackM', lathe([[0.0075, 0.016], [0.0115, 0.015], [0.0125, 0.011], [0.0125, 0]], c, nn, 24)); const r = on(0.065, 0.385, 0.056); stat.push(plate(r, 0.085, 0.024, 0.004, 0.0055, nn, [0, -n[1], n[0]].map((v) => Math.abs(v) < 1e-9 ? 0 : v), 'steel')); stat.push(plate(V.add(r, V.mul(nn, 0.006)), 0.066, 0.017, 0.004, 0.006, nn, [0, -n[1], n[0]], 'blackM')); }
  void tag; void holes;
}
seat('R', [-0.345, 1.70], 0.534); seat('F', [-0.47, 0.80], 0.36);

// ===== left side: throttle, propeller and mixture knobs
{
  const pv = [-0.243, -0.36, 1.50], tip = [-0.243, -0.035, 1.50], G0 = [-0.240, -0.055, 1.497], gd = V.norm([0.05, 1, 0.0]);
  add('blackM', rbox([0.006, 0.09, 0.16], [-0.257, -0.352, 1.50], 0.002, 1)); add('steel', lathe([[-0.014, 0.0], [-0.014, 0.013], [0.012, 0.013], [0.016, 0.009], [0.016, 0]], pv, [1, 0, 0], 22)); add('blackM', rbox([0.012, 0.012, 0.30], [-0.262, -0.31, 1.50], 0.002, 1));
  const lev = tube([pv, [-0.244, -0.24, 1.502], [-0.246, -0.13, 1.503], [-0.242, -0.06, 1.498]], 1, 4, 6, { sect: [[-0.004, -0.013], [0.004, -0.013], [0.004, 0.013], [-0.004, 0.013]], up: [0, 0, 1] });
  // hand grip: oval, finger ribs in front, flange below, cap on top
  const grip = surface(range(0, 1, 78), range(0, TAU, 30), (t, a) => { const h = t * 0.118, w = 0.0165 + 0.0035 * Math.sin(t * Math.PI) + 0.0015 * smooth(0.86, 1, t), l = 0.0215 + 0.004 * Math.sin(t * Math.PI * 0.95), rib = 0.0012 * Math.max(0, Math.sin(t * 11 * TAU)) * smooth(0.06, 0.12, t) * smooth(0.95, 0.88, t) * smooth(-0.35, 0.35, -Math.cos(a)), c = V.add(G0, V.mul(gd, h)); return [c[0] + (w + rib * 0.4) * Math.sin(a), c[1], c[2] + (l + rib) * Math.cos(a) - 0.012 * t]; }, { eps: 2e-3 });
  const topC = V.add(G0, V.add(V.mul(gd, 0.118), [0, 0, -0.012])), dome = surface(range(0, 1, 6), range(0, TAU, 30), (t, a) => [topC[0] + 0.018 * Math.cos((t * Math.PI) / 2) * Math.sin(a), topC[1] + 0.007 * Math.sin((t * Math.PI) / 2), topC[2] + 0.0225 * Math.cos((t * Math.PI) / 2) * Math.cos(a)], { eps: 4e-3 });
  const fl = lathe([[-0.012, 0.0], [-0.012, 0.018], [-0.008, 0.031], [-0.003, 0.034], [0.002, 0.030], [0.005, 0.021]], G0, gd, 32); const out = (p) => V.sub(p, [G0[0], p[1], G0[2] - 0.006]);
  node('throttle', pv, [['blackM', lev], ['grip', join(orient(grip, out), orient(dome, () => [0, 1, 0]), fl)]], { axis: [1, 0, 0] });
  const b = V.add(topC, [0, 0.0045, 0.002]); node('smokeBtn', b, [['bezel', lathe([[0, 0.0098], [0.0028, 0.0094], [0.0034, 0.008], [0.0026, 0.0072]], b, [0, 1, 0.12], 24)], ['redK', lathe([[0.001, 0.0066], [0.0052, 0.0062], [0.0062, 0.0048], [0.0062, 0]], b, [0, 1, 0.12], 20)]], { parent: 'throttle' }); void tip;
  add('placard', label([-0.283, 0.040, 1.49], 'thr', V.norm([0.7, 0.75, 0.12]), [0, 0, -1])); add('blackM', inFrame(rbox([0.015, 0.09, 0.0016], [0, 0, -0.0012], 0.0006, 1), [-0.283, 0.040, 1.49], V.norm([0.7, 0.75, 0.12]), [0, 0, -1]));
  // bracket under the longeron, vernier controls with push button centre
  const n = V.norm([0.1, 0.28, 1]), u = V.norm([0, 1, -0.28]), c = [-0.247, 0.032, 1.322], Q = frame(c, n, u); add('panel', inFrame(rbox([0.078, 0.134, 0.003], [0, 0, 0], 0.0014, 1), c, n, u)); both(() => 0); add('bracket', rod([-0.262, 0.118, 1.318], Q(-0.02, 0.05, -0.004), 0.006, 0.006, 10)); for (const [x, y] of [[-0.033, 0.061], [0.033, 0.061], [-0.033, -0.061], [0.033, -0.061]]) { const p = Q(x, y, 0.0016); add('steel', lathe([[0, 0.0031], [0.0012, 0.0029], [0.0018, 0]], p, n, 14)); }
  for (const [name, y, mat, lab] of [['propK', 0.020, 'blueK', 'prop'], ['mixK', -0.043, 'redK', 'mix']]) {
    const p = Q(0, y, 0.0016); add('steel', lathe([[0, 0.0105], [0.004, 0.0105], [0.004, 0.008], [0.009, 0.0078], [0.010, 0.0062]], p, n, 6)); const a = (z) => V.add(p, V.mul(n, z));
    node(name, p, [['chrome', rod(p, a(0.014), 0.0045, 0.0045, 16)], [mat, knurl(a(0.012), 0.0148, 0.020, n, 16)], ['chrome', lathe([[0.0315, 0.0068], [0.0345, 0.0064], [0.0352, 0.005], [0.0352, 0]], p, n, 22)]], { axis: n }); add('placard', label(Q(0, y + 0.0235, 0.0019), lab, n, u));
  }
}
// ===== right side: trim lever with its scale, fuel selector
{
  const pv = [0.268, 0.005, 1.40], top = [0.262, 0.150, 1.40]; add('blackM', rbox([0.006, 0.05, 0.11], [0.279, 0.005, 1.40], 0.002, 1)); add('steel', lathe([[-0.010, 0], [-0.010, 0.011], [0.008, 0.011], [0.011, 0]], pv, [1, 0, 0], 20));
  node('trim', pv, [['blackM', tube([pv, [0.270, 0.06, 1.40], [0.268, 0.11, 1.40], top], 0.0048, 12, 6, { up: [0, 0, 1] })], ['ball', lathe(range(-90, 90, 14).map((t) => [0.0135 * Math.sin(t * DEG), 0.0135 * Math.cos(t * DEG)]), top, [0, 1, 0], 26)]], { axis: [1, 0, 0] });
  const n = V.norm([-0.55, 0.83, 0.05]), u = V.norm([0.83, 0.55, 0]); add('placard', label([0.298, 0.1385, 1.40], 'trim', n, u)); add('blackM', inFrame(rbox([0.088, 0.0145, 0.0016], [0, 0, -0.0012], 0.0006, 1), [0.298, 0.1385, 1.40], n, u));
  const c = [0.244, -0.075, 1.50], ns = V.norm([-0.72, 0.62, 0.30]), us = V.norm([0.62, 0.78, 0]), Q = frame(c, ns, us); add('blackM', inFrame(rbox([0.072, 0.072, 0.004], [0, 0, 0], 0.0018, 2), c, ns, us)); add('placard', label(Q(0, 0, 0.0023), 'sel', ns, us)); for (const x of [-1, 1]) for (const y of [-1, 1]) add('steel', lathe([[0, 0.0026], [0.001, 0.0024], [0.0015, 0]], Q(x * 0.029, y * 0.029, 0.0023), ns, 12));
  add('steel', lathe([[0.002, 0.012], [0.008, 0.0115], [0.010, 0.009]], c, ns, 24)); const h = Q(0, 0, 0.010), hp = round([[-6.5, 8, 5], [6.5, 8, 5], [5, -19, 2], [0, -27, 1.5], [-5, -19, 2]]), at = (x, d, o) => Q(x / 1000, -d / 1000, 0.016 + o / 1000);
  node('fuelSel', h, [['redK', join(sheetPlate(hp, [], at, ns, { t: 6.5, bev: 1.1 }), lathe([[-0.004, 0.0085], [0.0002, 0.0085]], h, ns, 20))], ['needle', quad(Q(0, 0.0165, 0.01612), 0.0022, 0.012, ns, us)]], { axis: ns });
}

// ===== moving canopy frame inside the glass, seal, locking handles (left), hinge arms (right)
{
  const L = [[0.069, 0, 0.403], [0.070, 0.073, 0.401], [0.074, 0.164, 0.397], [0.077, 0.196, 0.393], [0.093, 0.232, 0.386], [0.112, 0.253, 0.379], [0.146, 0.284, 0.365], [0.177, 0.308, 0.353], [0.211, 0.325, 0.340], [0.245, 0.338, 0.329], [0.280, 0.349, 0.322], [0.314, 0.359, 0.315], [0.350, 0.368, 0.311], [0.377, 0.374, 0.309], [0.426, 0.381, 0.304], [0.548, 0.385, 0.295], [0.727, 0.380, 0.283], [0.966, 0.373, 0.268], [1.170, 0.368, 0.251], [1.385, 0.362, 0.237], [1.570, 0.355, 0.227], [1.738, 0.348, 0.215], [1.875, 0.341, 0.206], [1.945, 0.336, 0.207], [1.974, 0.334, 0.227], [2.005, 0.322, 0.278], [2.040, 0.304, 0.334], [2.077, 0.280, 0.396], [2.117, 0.245, 0.461], [2.155, 0.190, 0.525], [2.188, 0.120, 0.577], [2.206, 0.041, 0.608], [2.210, 0, 0.614]].map((p) => F3(...p));
  const loop = [...L, ...L.slice(1, -1).reverse().map((p) => [-p[0], p[1], p[2]])], N = loop.length, C = [0, 0.33, 1.15], secs = []; // section: 24 mm along the glass, 9 mm deep
  for (let i = 0; i < N; i++) { const t = V.norm(V.sub(loop[(i + 1) % N], loop[(i + N - 1) % N])), up = V.norm([loop[i][0] * 0.35, 1, 0]), z = loop[i][2], end = smooth(0.42, 0.2, z) + smooth(1.95, 2.08, z); let g = V.norm(V.lerp(V.norm([loop[i][0] * 0.55, 0.9, 0]), V.norm([loop[i][0] * 0.4, 0.5, z < 1 ? 0.9 : -0.9]), clamp(end, 0, 1))); g = V.norm(V.sub(g, V.mul(t, V.dot(g, t)))); let n = V.norm(V.cross(t, g)); if (V.dot(n, V.sub(loop[i], C)) > 0) n = V.mul(n, -1); void up; secs.push([loop[i], g, n]); }
  const S = [[-0.010, 0.002], [0.016, 0.002], [0.019, 0.004], [0.019, 0.009], [0.016, 0.0115], [-0.010, 0.0115]], m = mesh(), q = S.length; secs.push(secs[0]); let len = 0;
  secs.forEach(([p, g, n], i) => { if (i) len += V.len(V.sub(p, secs[i - 1][0])); S.forEach(([a, b], j) => { const a0 = S[(j + q - 1) % q], a1 = S[(j + 1) % q], tg = [a1[0] - a0[0], a1[1] - a0[1]], nn = V.norm(V.add(V.mul(g, tg[1]), V.mul(n, -tg[0]))); vert(m, V.add(p, V.add(V.mul(g, a), V.mul(n, b))), nn, [len, j / q]); }); });
  for (let i = 0; i < N; i++) for (let j = 0; j < q; j++) { const k = (j + 1) % q, a = i * q + j, b = i * q + k, c = a + q, d = b + q; m.I.push(a, b, d, a, d, c); } let s = 0; for (let i = 0; i < m.I.length; i += 3) { const [a, b, c] = m.I.slice(i, i + 3).map((k) => m.P[k]); s += V.dot(V.cross(V.sub(b, a), V.sub(c, a)), m.N[m.I[i]]); } const fr = s < 0 ? (() => { const o = xform(m, (p) => p); for (let i = 0; i < o.I.length; i += 3) [o.I[i + 1], o.I[i + 2]] = [o.I[i + 2], o.I[i + 1]]; return o; })() : m;
  const seal = tube([...loop, loop[0]].map((p, i) => V.add(p, V.add(V.mul(secs[i][1], 0.0185), V.mul(secs[i][2], 0.0035)))), 0.0028, 6, 1, { caps: false, up: [0.31, 0.9, 0.2] }), hinge = F3(1.02, 0.38814, 0.2359), prims = [['frame', fr], ['rubber', seal]];
  const latch = [];
  for (const [tag, z] of [['R', 1.52], ['F', 0.62]]) { // handle: base plate on the frame, lever that swings down to lock
    const i = L.findIndex((p) => p[2] > z), a = L[i - 1], b = L[i], c0 = V.lerp(a, b, (z - a[2]) / (b[2] - a[2])), c = [-(c0[0] - 0.0125), c0[1] + 0.004, z], n = V.norm([1, 0.35, 0]), u = V.norm([-0.35, 1, 0]), Q = frame(c, n, u);
    latch.push(['blackM', inFrame(rbox([0.062, 0.026, 0.004], [0, 0, 0], 0.0018, 2), c, n, u)]); if (tag === 'R') latch.push(['placard', label(Q(-0.0, 0.0205, 0.0004), 'canopy', n, u, 0.95)]);
    const p = Q(0.016, 0, 0.002); node('latch' + tag, p, [['steel', lathe([[0, 0.0088], [0.007, 0.0084], [0.009, 0.006], [0.009, 0]], p, n, 22)], ['redK', tube([V.add(p, V.mul(n, 0.006)), V.add(Q(-0.01, 0, 0.010), [0, 0, 0]), Q(-0.045, -0.001, 0.016), Q(-0.066, -0.002, 0.017)], 0.0052, 12, 5, { up: u })]], { axis: n, parent: 'canopyIn' });
  }
  node('canopyIn', hinge, [...prims, ...latch], { axis: V.norm(V.sub(F3(1.58322, 0.36345, 0.20313), F3(0.45368, 0.41286, 0.26878))) });
}
// front instruments: same dials, one size
{ const to = (x, d, o = 0) => [x / 1000, 0.258 - d / 1000, 0.236 + 0.0035 + 0.0052 + o / 1000]; const back = inFrame(rbox([0.212, 0.1, 0.003], [0, 0, 0], 0.0014, 1), [0, 0.258, 0.2365], nP, uP); add('panel', back);
  for (const [n, x] of [['asi', -52], ['alt', 52]]) { const i = instrument(n, { at: [x, 0, 39], to, k: 1, front: true, screws: false }); add('bezel', lathe([[-0.0055, 0.0418], [0, 0.0416]], i.c, nP, 48)); if (n === 'asi') pointer('fAsi', i.c, [['needle', needle(i.c, lance(29.5, 9, 4.2, 1.7, 5), -3.4, -2.9)], ['black', cap(i.c, 0.0042, -0.0036, -0.0022)]]); else { pointer('fAltB', i.c, [['needle', needle(i.c, [[-1.5, 8], [1.5, 8], [1.6, 0], [3.0, -13], [0.2, -19.5], [-0.2, -19.5], [-3.0, -13], [-1.6, 0]], -3.6, -3.1)]]); pointer('fAltA', i.c, [['needle', needle(i.c, lance(30.5, 10, 3.6, 1.8, 6), -2.8, -2.3)], ['black', cap(i.c, 0.0038, -0.0036, -0.0017)]]); } } }

// ===== write =====
const doc = new Document(); doc.createBuffer(); const scene = doc.createScene('ea300_pit'), sheet = doc.createTexture('sheet').setImage(fs.readFileSync(SHEET)).setMimeType('image/png');
const M = { // linear base colour, roughness, metalness, texture
  tube: [[0.62, 0.60, 0.54], 0.42], trim: [[0.30, 0.31, 0.325], 0.55], carbon: [[0.030, 0.031, 0.034], 0.42], panel: [[0.098, 0.106, 0.116], 0.52], hood: [[0.072, 0.077, 0.084], 0.72], frame: [[0.30, 0.31, 0.325], 0.45], floor: [[0.018, 0.0185, 0.0195], 0.7], bracket: [[0.42, 0.42, 0.40], 0.5], seat: [[0.20, 0.21, 0.225], 0.5],
  black: [[0.010, 0.010, 0.0105], 0.8], blackM: [[0.016, 0.016, 0.0175], 0.38], bezel: [[0.013, 0.0132, 0.014], 0.45], plastic: [[0.014, 0.0142, 0.015], 0.4], knob: [[0.014, 0.0142, 0.015], 0.46], grip: [[0.018, 0.018, 0.019], 0.52], leather: [[0.020, 0.0195, 0.019], 0.55], rubber: [[0.014, 0.014, 0.0145], 0.8], screw: [[0.018, 0.018, 0.019], 0.35, 0.4], groove: [[0.004, 0.004, 0.004], 0.9],
  steel: [[0.55, 0.56, 0.57], 0.3, 0.95], chrome: [[0.80, 0.81, 0.82], 0.14, 1], orange: [[0.86, 0.13, 0.015], 0.4], redK: [[0.60, 0.018, 0.014], 0.38], blueK: [[0.012, 0.10, 0.42], 0.38], ball: [[0.008, 0.008, 0.009], 0.18], lamp: [[0.24, 0.010, 0.008], 0.2],
  cloth: [[0.060, 0.064, 0.066], 0.95], piping: [[0.030, 0.031, 0.033], 0.85], web: [[0.026, 0.027, 0.030], 0.85], needle: [[0.86, 0.86, 0.83], 0.55], needleO: [[0.90, 0.20, 0.03], 0.5], screen: [[0.004, 0.004, 0.005], 0.12], glass: [[1, 1, 1], 0.04], dial: [[1, 1, 1], 0.7, 0, 1], placard: [[1, 1, 1], 0.55, 0, 1],
};
const mats = {}; for (const [k, [c, r, m = 0, t]] of Object.entries(M)) { mats[k] = doc.createMaterial(k).setBaseColorFactor([...c, 1]).setRoughnessFactor(r).setMetallicFactor(m); if (t) mats[k].setBaseColorTexture(sheet); } mats.glass.setAlphaMode('BLEND').setBaseColorFactor([1, 1, 1, 0.1]);
let tris = 0;
const build = (name, prims) => { const by = new Map(); for (const [k, m] of prims) { if (!m.I.length) continue; if (!mats[k]) throw new Error('material ' + k); if (!by.has(k)) by.set(k, mesh()); append(by.get(k), m); } const G = doc.createMesh(name); for (const [k, m] of by) { if (m.P.some((p) => !p.every(Number.isFinite)) || m.N.some((p) => !p.every(Number.isFinite))) console.warn('NaN in', name, k); tris += m.I.length / 3; const acc = (a, t) => doc.createAccessor().setType(t).setArray(new Float32Array(a.flat())); G.addPrimitive(doc.createPrimitive().setMaterial(mats[k]).setAttribute('POSITION', acc(m.P, 'VEC3')).setAttribute('NORMAL', acc(m.N, 'VEC3')).setAttribute('TEXCOORD_0', acc(m.U, 'VEC2')).setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(m.I)))); } return G; };
scene.addChild(doc.createNode('cabin').setMesh(build('cabin', stat)));
for (const n of nodes) scene.addChild(doc.createNode(n.name).setTranslation(n.pivot).setMesh(build(n.name, n.prims)).setExtras({ axis: n.axis || null, ...(n.parent ? { parent: n.parent } : {}), ...(n.slip ? { slip: n.slip } : {}) }));
doc.getRoot().getAsset().copyright = 'GPL-2.0, Patrizio Melis: EXTRA-EA300 for FlightGear (github.com/cobe571/EXTRA-EA300), modified for T-Flight'; doc.getRoot().getAsset().generator = 'pack_ea300pit.mjs';
await doc.transform(weld());
await new NodeIO().registerExtensions(ALL_EXTENSIONS).write(TMP, doc);
console.log('raw', (fs.statSync(TMP).size / 1e6).toFixed(2), 'MB', tris, 'tris', nodes.length, 'nodes');
const arg = process.argv.indexOf('--rays');
if (process.argv.includes('--raw')) fs.copyFileSync(TMP, OUT);
else execFileSync(process.execPath, [path.join(ROOT, 'tools/gltf/cabinlight.mjs'), TMP, OUT, '--eye', '0,0.545,1.80', '--eye', '0,0.47,0.90', '--eye', '0,0.1,1.45', '--blockers', 'assets/models/ea300.glb@0,0,0', '--split', '0.12', '--fine', '0.03', '--max', '150000', ...(arg > 0 ? ['--rays', process.argv[arg + 1]] : [])], { cwd: ROOT, stdio: 'inherit' });
