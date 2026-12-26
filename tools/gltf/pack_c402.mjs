// Cessna 402C from the FlightGear Cessna 421 Golden Eagle (helijah / Emmanuel Baranger, GPL-2.0-or-later, FGAddon)
//   -> assets/models/c402.glb (exterior) + LICENSE file; the cabin (c402_pit.glb) is made by pack_c402pit.mjs, called at the end
//
// There is no licensed 402 model; the 401 / 402 / 411 / 421 share the fuselage and tail. What is changed here (sizes
// from the 402C three-view on Wikimedia Commons and the type data: span 13.45 m, length 11.09 m, height 3.49 m):
//  - fuselage: windscreen / nose gear 0.3-0.4 m further aft (longer nose baggage bay), the 421's oval cabin windows are
//    skinned over and five rounded-rectangle windows per side (3rd in the cabin door) + the 402's cockpit side window
//    are cut into the outer skin and the cabin lining, with new reveals and panes
//  - wing: 402C "clean" wing - no tip tanks (object "reservoirs" left out), nacelles and gear further outboard, longer
//    outer panels with more sweep of the leading edge, rounded tips
//  - nacelles: shorter (direct-drive TSIO-520 instead of the geared GTSIO-520), props rigidly moved with them
//  - paint: own neutral livery drawn here (SVG), planar-projected on new UVs; wheels, legs, exhausts keep the FG texture
// The same point maps are applied to the FlightGear animation centres / axes in the XML files.
// Source tree: _dbg/fgga/Cessna-421-Golden-Eagle (FGAddon export). Usage: node tools/gltf/pack_c402.mjs [--ext|--pit]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { parseAC } from './fgac.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = path.join(ROOT, '_dbg/fgga/Cessna-421-Golden-Eagle'), MOD = path.join(SRC, 'Models'), INT = path.join(MOD, 'Interior');
const only = process.argv.includes('--ext') ? 'ext' : process.argv.includes('--pit') ? 'pit' : '';
const lerpTab = (T) => (x) => {
  if (x <= T[0][0]) return x + T[0][1] - T[0][0];
  for (let i = 1; i < T.length; i++) if (x <= T[i][0]) { const [a, b] = T[i - 1], [c, d] = T[i]; return b + ((x - a) * (d - b)) / (c - a); }
  const l = T[T.length - 1];
  return x + l[1] - l[0];
};

// ------------------------------------------------------------------------------------ point maps (FG frame, m)
const FX = lerpTab([[-5.54, -5.54], [-4.81, -4.4], [-3.3, -2.98], [-2.3, -2.25], [-1.9, -1.9]]);
const F = (p) => [FX(p[0]), p[1], p[2]]; // fuselage, cabin lining, nose doors
const NOSEGEAR = (p) => [p[0] + 0.41, p[1], p[2] + 0.1];
const YS = lerpTab([[0.85, 0.85], [1.1, 1.32], [2.8, 3.02], [5.914, 6.55]]);
const SWEEP = (y) => (y > 2.8 ? (0.35 * (y - 2.8)) / 3.114 : 0);
const WING = (p) => { const y = Math.abs(p[1]), s = Math.sign(p[1]) || 1; return [p[0] + (0.15 + SWEEP(y)) * Math.min(1, Math.max(0, (y - 0.55) / 0.3)), s * YS(y), p[2]]; };
const NX = lerpTab([[-3.7, -3.175], [-2.2, -2.05], [-0.5, -0.35], [0.15, 0.34]]);
const NAC = (p) => { const s = Math.sign(p[1]); return [NX(p[0]), p[1] + s * 0.22, p[2]]; }; // nacelle, scoops, intakes
const PROP = (p) => [p[0] + 0.525, p[1] + Math.sign(p[1]) * 0.22, p[2]];
const GEAR = (p) => [p[0] + 0.15, p[1] + Math.sign(p[1]) * 0.22, p[2]];
const ID = (p) => p;
const MAPS = [
  [/^(helice|bol|prop)/, PROP], [/^(roueA|axeA)/, NOSEGEAR], [/^(roue[GD]|axe[GD]|articule|porte[GD]\d)/, GEAR],
  [/^(moteurs|airs|echappes)/, NAC], [/^(ailes$|aileron|volet)/, WING], [/^(ailes2|profondeur|direction|antennes)/, ID],
  [/^(fuselage|porte|vitres)/, F],
];
const mapOf = (name) => (MAPS.find(([re]) => re.test(name)) || [0, ID])[1];

// ------------------------------------------------------------------------------------------------- AC3D helpers
// objects in the FG frame: { name, tex, crease, V: [[x, y, z]], S: [{ flags, mat, refs: [[vi, u, v]] }] }
function load(file) {
  const ac = parseAC(file), out = new Map();
  const walk = (o, l) => {
    const L = o.loc.map((v, i) => v + l[i]);
    if (o.verts.length) {
      out.set(o.name, { name: o.name, tex: o.texture, crease: o.crease, V: o.verts.map((v) => [v[0] + L[0], -(v[2] + L[2]), v[1] + L[1]]),
        S: o.surfs.map((s) => ({ flags: s.flags, mat: s.mat, refs: s.refs.map((r) => [r[0], r[1] * o.texrep[0] + o.texoff[0], r[2] * o.texrep[1] + o.texoff[1]]) })) });
    }
    o.kids.forEach((k) => walk(k, L));
  };
  ac.roots.forEach((r) => walk(r, [0, 0, 0]));
  return { ac, objs: out };
}
function save(file, src, list) {
  const head = fs.readFileSync(src, 'latin1').split(/\r?\n/).filter((l) => /^(AC3D|MATERIAL)/.test(l));
  const o = [...head, 'OBJECT world', `kids ${list.length}`], n = (v) => +v.toFixed(6);
  for (const b of list) {
    o.push('OBJECT poly', `name "${b.name}"`);
    if (b.tex) o.push(`texture "${b.tex}"`);
    o.push(`crease ${b.crease}`, `numvert ${b.V.length}`);
    for (const p of b.V) o.push(`${n(p[0])} ${n(p[2])} ${n(-p[1])}`);
    o.push(`numsurf ${b.S.length}`);
    for (const s of b.S) { o.push(`SURF 0x${s.flags.toString(16)}`, `mat ${s.mat}`, `refs ${s.refs.length}`); for (const r of s.refs) o.push(`${r[0]} ${n(r[1])} ${n(r[2])}`); }
    o.push('kids 0');
  }
  fs.writeFileSync(file, o.join('\n') + '\n');
}
const apply = (b, f) => { b.V = b.V.map((p) => f(p)); return b; };
function weld(b) { // shared vertex index per position: smooth shading across new faces
  const m = new Map(), idx = [], V = [];
  b.V.forEach((p, i) => { const k = p.map((v) => Math.round(v * 5000)).join(); if (!m.has(k)) { m.set(k, V.length); V.push(p); } idx[i] = m.get(k); });
  for (const s of b.S) for (const r of s.refs) r[0] = idx[r[0]];
  b.V = V;
  b.S = b.S.filter((s) => new Set(s.refs.map((r) => r[0])).size >= 3);
  for (const s of b.S) s.refs = s.refs.filter((r, i, a) => r[0] !== a[(i + 1) % a.length][0]);
  return b;
}
const add = (b, faces) => { for (const f of faces) b.S.push({ flags: 0x10, mat: f.mat ?? 0, refs: f.pts.map((q) => { b.V.push(q.p); return [b.V.length - 1, q.u, q.v]; }) }); };
// connected components (by position)
function comps(b) {
  const par = b.V.map((_, i) => i), f = (i) => (par[i] === i ? i : (par[i] = f(par[i]))), key = new Map();
  b.V.forEach((p, i) => { const k = p.map((v) => v.toFixed(4)).join(); if (key.has(k)) par[f(i)] = f(key.get(k)); else key.set(k, i); });
  for (const s of b.S) for (const r of s.refs) par[f(r[0])] = f(s.refs[0][0]);
  const g = new Map();
  for (const s of b.S) { const k = f(s.refs[0][0]); if (!g.has(k)) g.set(k, []); g.get(k).push(s); }
  return [...g.values()].map((S) => { const P = S.flatMap((s) => s.refs.map((r) => b.V[r[0]])), c = [0, 1, 2].map((k) => P.reduce((a, p) => a + p[k], 0) / P.length); return { S, c, x0: Math.min(...P.map((p) => p[0])), x1: Math.max(...P.map((p) => p[0])) }; });
}
const pick = (b, S) => ({ ...b, V: b.V.slice(), S });
const facesOf = (b, S) => S.map((s) => ({ mat: 0, pts: s.refs.map((r) => ({ p: b.V[r[0]], u: r[1], v: r[2] })) }));

// ------------------------------------------------------------------------------------------------ window openings
// outlines in the side view (x aft, z up), from the 402C three-view (77.2 px / m, nose tip px 625, roof line py 117)
const PX = (px, py) => [-5.54 + (px - 625) / 77.2, 0.475 - (py - 117) / 77.2 - 0.02];
function rounded(poly, r, n = 5) {
  const out = [], N = poly.length;
  for (let i = 0; i < N; i++) {
    const a = poly[(i + N - 1) % N], b = poly[i], c = poly[(i + 1) % N];
    const u = [a[0] - b[0], a[1] - b[1]], v = [c[0] - b[0], c[1] - b[1]], lu = Math.hypot(...u), lv = Math.hypot(...v), rr = Math.min(r, lu * 0.45, lv * 0.45);
    const p = [b[0] + (u[0] / lu) * rr, b[1] + (u[1] / lu) * rr], q = [b[0] + (v[0] / lv) * rr, b[1] + (v[1] / lv) * rr];
    for (let k = 0; k <= n; k++) { const t = k / n, w = 1 - t; out.push([w * w * p[0] + 2 * w * t * b[0] + t * t * q[0], w * w * p[1] + 2 * w * t * b[1] + t * t * q[1]]); }
  }
  let area = 0;
  out.forEach((p, i) => { const q = out[(i + 1) % out.length]; area += p[0] * q[1] - q[0] * p[1]; });
  return area < 0 ? out.reverse() : out; // counter-clockwise in (x, z)
}
export const WINDOWS = [
  { id: 'cockpit', poly: rounded([PX(871, 160), PX(873, 146), PX(885, 130), PX(921, 131), PX(926, 137), PX(924, 162)], 0.05) },
  { id: 'w1', poly: rounded([PX(951, 161), PX(951, 135), PX(988, 138), PX(988, 163)], 0.055) },
  { id: 'w2', poly: rounded([PX(996, 164), PX(996, 138.5), PX(1034, 141.5), PX(1034, 166)], 0.055) },
  { id: 'door', poly: rounded([PX(1041, 167), PX(1041, 142.5), PX(1074, 145), PX(1074, 169)], 0.055) },
  { id: 'w4', poly: rounded([PX(1089, 170), PX(1089, 147), PX(1115, 149), PX(1115, 171)], 0.05) },
  { id: 'w5', poly: rounded([PX(1123, 171), PX(1123, 150), PX(1160, 157), PX(1149, 173)], 0.04) },
];
const mix = (a, b, t) => ({ p: a.p.map((v, i) => v + (b.p[i] - v) * t), u: a.u + (b.u - a.u) * t, v: a.v + (b.v - a.v) * t });
// split a convex face (points in the side view) by the line a -> b: [left part, right part]
function split(pts, a, b) {
  const d = (q) => (b[0] - a[0]) * (q.p[2] - a[1]) - (b[1] - a[1]) * (q.p[0] - a[0]);
  const L = [], R = [], e = 1e-7;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length], dp = d(p), dq = d(q);
    if (dp >= -e) L.push(p);
    if (dp <= e) R.push(p);
    if ((dp > e && dq < -e) || (dp < -e && dq > e)) { const m = mix(p, q, dp / (dp - dq)); L.push(m); R.push(m); }
  }
  return [L, R];
}
const area2 = (pts) => { let a = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i].p, q = pts[(i + 1) % pts.length].p; a += p[0] * q[2] - q[0] * p[2]; } return Math.abs(a) / 2; };
// cut the outline out of the faces on one side of the fuselage; returns the cut-out pieces
function cut(b, poly, side) {
  const keep = [], inside = [];
  const x0 = Math.min(...poly.map((p) => p[0])), x1 = Math.max(...poly.map((p) => p[0])), z0 = Math.min(...poly.map((p) => p[1])), z1 = Math.max(...poly.map((p) => p[1]));
  const extra = [];
  for (const s of b.S) {
    const P = s.refs.map((r) => ({ p: b.V[r[0]], u: r[1], v: r[2] }));
    const c = P.reduce((a, q) => a + q.p[1], 0) / P.length * side;
    if (c < 0.3 || P.every((q) => q.p[0] < x0) || P.every((q) => q.p[0] > x1) || P.every((q) => q.p[2] < z0) || P.every((q) => q.p[2] > z1)) { keep.push(s); continue; }
    let touched = false;
    const outs = [];
    for (let k = 1; k < P.length - 1; k++) {
      const tri = [P[0], P[k], P[k + 1]];
      if (area2(tri) < 1e-9) { outs.push(tri); continue; } // (edge-on: rim faces)
      let rest = tri;
      const parts = [];
      for (let i = 0; i < poly.length && rest.length >= 3; i++) {
        const [L, R] = split(rest, poly[i], poly[(i + 1) % poly.length]);
        if (R.length >= 3 && area2(R) > 1e-9) parts.push(R);
        rest = L;
      }
      if (rest.length >= 3 && area2(rest) > 1e-9) { touched = true; inside.push(rest); outs.push(...parts); } else outs.push(tri);
    }
    if (touched) extra.push(...outs.map((pts) => ({ mat: s.mat, pts }))); else keep.push(s);
  }
  b.S = keep;
  add(b, extra);
  return inside;
}
// y of the surface (faces = pieces with .p) at (x, z), nearest piece
function yAt(pieces, x, z) {
  let best = null, bd = 1e9;
  for (const pts of pieces) {
    for (let k = 1; k < pts.length - 1; k++) {
      const [a, b, c] = [pts[0].p, pts[k].p, pts[k + 1].p];
      const D = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
      if (Math.abs(D) < 1e-12) continue;
      const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / D, v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / D, w = 1 - u - v;
      const out = Math.max(0, -u, -v, -w);
      if (out < bd) { bd = out; best = u * a[1] + v * b[1] + w * c[1]; if (out === 0) return best; }
    }
  }
  return best;
}
const poly3 = (poly, pieces, inset = 0) => poly.map(([x, z]) => [x, yAt(pieces, x, z) - inset, z]);

// ------------------------------------------------------------------------------------------------------ geometry
const E = load(path.join(MOD, 'c421.ac')), N = load(path.join(INT, 'interior.ac'));
const ext = E.objs, inn = N.objs;
for (const n of ['HDRportevitre', 'HDRvitres', 'reservoirs']) ext.delete(n);
for (const n of ['HDRintportevitre', 'HDRintvitres']) inn.delete(n);
// "trous" (wells, hinge gaps): each component follows the part it belongs to
{
  const t = ext.get('trous');
  const MAPT = (c) => (Math.abs(c.c[1]) < 0.13 ? (c.c[0] < 0 ? F : ID) : c.c[0] > 3 ? ID : c.x1 < -2.3 ? NAC : c.x0 < -1.7 ? GEAR : WING);
  const parts = comps(t).map((c) => { const b = weld({ ...pick(t, c.S), V: t.V.map((p) => [...p]), S: c.S.map((s) => ({ ...s, refs: s.refs.map((r) => [...r]) })) }); return apply(b, MAPT(c)); });
  ext.delete('trous');
  const m = { name: 'trous', tex: t.tex, crease: t.crease, V: [], S: [] };
  for (const p of parts) { const o = m.V.length; m.V.push(...p.V); for (const s of p.S) m.S.push({ ...s, refs: s.refs.map((r) => [r[0] + o, r[1], r[2]]) }); }
  // unreferenced vertices of the source object: drop
  const used = new Map(), V = [];
  for (const s of m.S) for (const r of s.refs) { if (!used.has(r[0])) { used.set(r[0], V.length); V.push(m.V[r[0]]); } r[0] = used.get(r[0]); }
  m.V = V;
  ext.set('trous', m);
}
for (const [n, b] of ext) if (n !== 'trous') apply(b, mapOf(n));
for (const b of inn.values()) apply(b, F);

const isSide = (c) => c.x0 > -2.9; // window panes other than the windscreen halves
{
  const fus = ext.get('fuselage'), door = ext.get('porteH'), pane = ext.get('vitres'), dpane = ext.get('portevitre');
  const lin = inn.get('interieur'), ldoor = inn.get('intporteH'), ipane = inn.get('intvitres'), idpane = inn.get('intportevitre'), rev = inn.get('inttour'), drev = inn.get('intportetour');
  // old side panes -> skin / lining (the lining's own texture coordinates from the nearest lining corner)
  const relined = (b, faces) => { const C = b.S.flatMap((q) => q.refs.map((r) => [b.V[r[0]], r[1], r[2]])); return faces.map((f) => ({ ...f, pts: f.pts.map((q) => { let m = null, d = 9; for (const c of C) { const e = Math.hypot(c[0][0] - q.p[0], c[0][1] - q.p[1], c[0][2] - q.p[2]); if (e < d) { d = e; m = c; } } return { p: q.p, u: m[1], v: m[2] }; }) })); };
  const wp = comps(pane), iwp = comps(ipane);
  for (const c of wp.filter(isSide)) add(fus, facesOf(pane, c.S));
  for (const c of iwp.filter(isSide)) add(lin, relined(lin, facesOf(ipane, c.S)));
  // backing behind the filled openings (slightly larger, between lining and skin): no light through the T-junctions
  const backing = (b, S, dy) => comps(pick(b, S)).flatMap((c) => facesOf(b, c.S).map((f) => ({ ...f, pts: f.pts.map((q) => ({ ...q, p: [c.c[0] + (q.p[0] - c.c[0]) * 1.12, q.p[1] + Math.sign(c.c[1]) * dy, c.c[2] + (q.p[2] - c.c[2]) * 1.14] })) })));
  for (const c of iwp.filter(isSide)) add(lin, relined(lin, backing(ipane, c.S, 0.004)));
  for (const c of wp.filter(isSide)) add(fus, backing(pane, c.S, -0.004));
  add(ldoor, relined(ldoor, backing(idpane, idpane.S, 0.004)));
  add(door, facesOf(dpane, dpane.S)); add(ldoor, relined(ldoor, facesOf(idpane, idpane.S)));
  pane.S = wp.filter((c) => !isSide(c)).flatMap((c) => c.S);
  ipane.S = iwp.filter((c) => !isSide(c)).flatMap((c) => c.S);
  dpane.S = []; dpane.V = []; idpane.S = []; idpane.V = []; drev.S = []; drev.V = [];
  // reveals: keep the windscreen's and the door frame's
  rev.S = comps(rev).filter((c) => c.x1 - c.x0 > 0.55 && (c.S.length === 21 || c.S.length === 24)).flatMap((c) => c.S);
  for (const b of [fus, door, lin, ldoor]) weld(b);
  // (the lining sits 1.5-2.5 cm inside the skin)
  for (const w of WINDOWS) for (const side of [-1, 1]) {
    const isDoor = w.id === 'door' && side < 0;
    const O = cut(isDoor ? door : fus, w.poly, side), I = cut(isDoor ? ldoor : lin, w.poly, side);
    if (!O.length || !I.length) { console.warn('window', w.id, side, 'outer', O.length, 'inner', I.length); continue; }
    const uv = O[0][0], o3 = poly3(w.poly, O), i3 = poly3(w.poly, I), g3 = poly3(w.poly, O, side * 0.006), h3 = poly3(w.poly, I, -side * 0.002);
    const n = w.poly.length, q = (p) => ({ p, u: uv.u, v: uv.v }), dark = (p) => ({ p, u: 0.02, v: 0.02 });
    const R = isDoor ? drev : rev, G = isDoor ? dpane : pane, H = isDoor ? idpane : ipane;
    const rim = [], gl = [], hl = [];
    for (let k = 0; k < n; k++) {
      const l = (k + 1) % n, f = [dark(o3[k]), dark(i3[k]), dark(i3[l]), dark(o3[l])]; // faces the opening's axis
      rim.push({ mat: 0, pts: side > 0 ? f : f.reverse() });
    }
    // outline is ccw in (x, z); looking from +y (outside right) x runs right -> ccw = outward normal -y: flip for side > 0
    const cap = (P, out) => { const c = [0, 1, 2].map((k) => P.reduce((a, p) => a + p[k], 0) / P.length); c[1] += side * 0.004; return P.map((p, k) => { const f = [c, p, P[(k + 1) % P.length]].map(q); return { mat: 1, pts: out ? f.reverse() : f }; }); };
    gl.push(...cap(g3, side > 0)); hl.push(...cap(h3, side < 0));
    add(R, rim); add(G, gl); add(H, hl);
    w[side < 0 ? 'L' : 'R'] = true;
  }
  for (const b of [fus, door, lin, ldoor]) weld(b);
}
// rounded wing tips
{
  const w = weld(ext.get('ailes')), yT = Math.max(...w.V.map((p) => p[1]));
  for (const s of [-1, 1]) {
    const T = w.V.map((p, i) => [p, i]).filter(([p]) => Math.abs(p[1] * s - yT) < 0.004);
    const xs = T.map(([p]) => p[0]), xa = Math.min(...xs), xb = Math.max(...xs), zc = T.reduce((a, [p]) => a + p[2], 0) / T.length;
    // order the section: upper surface aft -> forward, lower forward -> aft
    const cz = (x) => zc, up = T.filter(([p]) => p[2] >= cz(p[0])).sort((a, b) => b[0][0] - a[0][0]), lo = T.filter(([p]) => p[2] < cz(p[0])).sort((a, b) => a[0][0] - b[0][0]);
    const loop = [...up, ...lo].map(([p]) => p);
    const rings = [[0, 1, 1], [0.05, 0.985, 0.93], [0.1, 0.95, 0.78], [0.145, 0.89, 0.55], [0.17, 0.82, 0.28], [0.175, 0.78, 0.05]];
    const R = rings.map(([dy, kx, kz]) => loop.map((p) => [xb - (xb - p[0]) * kx - (1 - kx) * (xb - xa) * 0.12, s * (yT + dy), zc + 0.012 * (dy / 0.175) + (p[2] - zc) * kz]));
    const f = [], P = (p) => ({ p, u: 0.03, v: 0.45 });
    for (let r = 0; r < R.length - 1; r++) for (let k = 0; k < loop.length; k++) { const l = (k + 1) % loop.length, q = [R[r][k], R[r][l], R[r + 1][l], R[r + 1][k]].map(P); f.push({ mat: 0, pts: s > 0 ? q : q.reverse() }); }
    f.push({ mat: 0, pts: (s > 0 ? R[R.length - 1] : R[R.length - 1].slice().reverse()).map(P) });
    // winding check against the outward direction (up on the upper surface)
    const a = f[loop.length * 1].pts.map((q) => q.p), nz = (a[1][0] - a[0][0]) * (a[2][1] - a[0][1]) - (a[1][1] - a[0][1]) * (a[2][0] - a[0][0]);
    const topFace = a[0][2] > zc;
    if ((nz > 0) !== topFace) for (const g of f) g.pts.reverse();
    add(w, f);
  }
  weld(w);
  console.log('span', (2 * Math.max(...w.V.map((p) => p[1]))).toFixed(3));
}

// ---------------------------------------------------------------------------------------- paint: UVs + textures
const T1 = 4096, T2 = 2048, SF = 366, SW = 300, ST = 380, SN = 400;
const SIDE = { x0: -5.62, z1: 1.9, h: 1105 }, WG = { y0: -6.8, x0: -2.55, h: 900, v: 2230 }, TL = { y0: -2.69, x0: 3.2 }, NC = { x0: -3.25, z1: -0.25, y0: 1.96 };
const sideUV = (p, s) => [(s < 0 ? (p[0] - SIDE.x0) * SF : T1 - (p[0] - SIDE.x0) * SF) / T1, ((SIDE.z1 - p[2]) * SF + (s < 0 ? 0 : SIDE.h)) / T1];
const wingUV = (p, top) => [((p[1] - WG.y0) * SW) / T1, ((p[0] - WG.x0) * SW + WG.v + (top ? 0 : WG.h)) / T1];
const tailUV = (p) => [((p[1] - TL.y0) * ST) / T2, ((p[0] - TL.x0) * ST) / T2];
const nacUV = (p, k) => [((p[0] - NC.x0) * SN) / T2, (k === 's' ? 620 + (NC.z1 - p[2]) * SN : (k === 't' ? 950 : 1360) + (Math.abs(p[1]) - NC.y0) * SN) / T2];
const REGION = [[/^(fuselage|direction|porteA[GD]|porteB|porteH)$/, 'side'], [/^(ailes|aileron.|volet..|porte[GD]\d)$/, 'wing'], [/^(ailes2|profondeur)$/, 'tail'], [/^(moteurs|moteurs\.001|airs)$/, 'nac']];
const painted = [];
for (const [name, b] of [...ext]) {
  const reg = REGION.find(([re]) => re.test(name))?.[1];
  if (!reg) continue;
  const A = { ...b, tex: reg === 'side' || reg === 'wing' ? 'c402_paint1.png' : 'c402_paint2.png', S: [] }, K = { ...b, S: [] };
  for (const s of b.S) {
    const P = s.refs.map((r) => b.V[r[0]]), u = s.refs.reduce((a, r) => a + r[1], 0) / s.refs.length, v = 1 - s.refs.reduce((a, r) => a + r[2], 0) / s.refs.length;
    const black = u > 0.9 && v > 0.8, inner = reg === 'wing' && u > 0.13 && u < 0.65 && v > 0.505 && v < 0.565;
    if (black || inner) { K.S.push(s); continue; }
    let n = [0, 0, 0];
    for (let k = 0; k < P.length; k++) { const a = P[k], c = P[(k + 1) % P.length]; n[0] += (a[1] - c[1]) * (a[2] + c[2]); n[1] += (a[2] - c[2]) * (a[0] + c[0]); n[2] += (a[0] - c[0]) * (a[1] + c[1]); }
    const l = Math.hypot(...n) || 1; n = n.map((q) => q / l);
    const cy = P.reduce((a, p) => a + p[1], 0) / P.length, sd = Math.abs(cy) > 0.004 ? Math.sign(cy) : Math.sign(n[1]) || 1;
    const f = reg === 'side' ? (p) => sideUV(p, sd) : reg === 'wing' ? (p) => wingUV(p, n[2] > 0) : reg === 'tail' ? tailUV : (p) => nacUV(p, n[2] > 0.87 ? 't' : n[2] < -0.87 ? 'b' : 's');
    A.S.push({ ...s, refs: s.refs.map((r) => { const q = f(b.V[r[0]]); return [r[0], q[0], 1 - q[1]]; }) });
  }
  // shared vertices keep the smooth shading across the UV seams (the UVs are per corner)
  ext.delete(name);
  painted.push(A);
  if (K.S.length) painted.push(K);
}

async function textures() {
  // side view drawing: metres -> px
  const X = (x) => ((x - SIDE.x0) * SF).toFixed(1), Z = (z) => ((SIDE.z1 - z) * SF).toFixed(1);
  const path2 = (P, close = true) => 'M' + P.map(([x, z]) => `${X(x)} ${Z(z)}`).join('L') + (close ? 'Z' : '');
  const px = (a) => a.map(([x, y]) => PX(x, y));
  const LN = 'fill="none" stroke="#8f9499" stroke-width="1.7" stroke-opacity=".8"', RV = 'fill="none" stroke="#b4b8bb" stroke-width="1.6" stroke-dasharray="1.6 8" stroke-linecap="round"';
  const WHITE = '#eef0ef', NAVY = '#1c3557', GOLD = '#b08a4c', GREY = '#c4c9cc';
  // cheat line: from the nose tip along the cabin, sweeping up the fin (Catmull-Rom through [x, z centre, half width])
  const spline = (P, n = 14) => { const o = []; for (let i = 0; i < P.length - 1; i++) { const a = P[Math.max(0, i - 1)], b = P[i], c = P[i + 1], d = P[Math.min(P.length - 1, i + 2)]; for (let k = 0; k < n; k++) { const t = k / n; o.push(b.map((_, j) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t))); } } o.push(P[P.length - 1]); return o; };
  const band = (P) => { const s = spline(P); return path2([...s.map(([x, z, w]) => [x, z + w]), ...s.reverse().map(([x, z, w]) => [x, z - w])]); };
  const main = [[-5.6, -0.66, 0.02], [-4.9, -0.52, 0.035], [-3.9, -0.45, 0.045], [-2.9, -0.43, 0.05], [-1.0, -0.42, 0.055], [1.0, -0.36, 0.055], [2.5, -0.18, 0.065], [3.45, 0.17, 0.09], [4.2, 0.86, 0.15], [5.0, 1.75, 0.2], [5.3, 2.1, 0.22]];
  const off = (P, d, w) => P.map(([x, z, h], i) => [x + (i > 6 ? 0.55 * (h + d) : 0), z - (i > 6 ? 0.55 : 1) * (h + d), w]);
  // fin de-ice boot: along the leading edge of the skin itself
  const fin = painted.find((b) => b.name === 'fuselage').V.filter((p) => p[0] > 3 && p[2] > 0.62), leX = (z) => Math.min(...fin.filter((p) => Math.abs(p[2] - z) < 0.12).map((p) => p[0] - (p[2] - z) * 0.9));
  const boot = [[leX(0.72) - 0.3, 0.72], [leX(0.72) + 0.09, 0.72], [leX(1.62) + 0.08, 1.62], [leX(1.62) - 0.3, 1.62]];
  console.log('fin LE', leX(0.72).toFixed(2), leX(1.2).toFixed(2), leX(1.62).toFixed(2));
  const lines = [
    path2(px([[749, 155], [816, 155], [816, 183], [749, 183]])), path2(px([[671, 164], [716, 156], [716, 188], [663, 185]])), // nose baggage doors
    path2(px([[1037, 134], [1086, 139], [1083, 231], [1034, 228]])), path2(px([[1037, 174], [1084, 176]]), false), // cabin door
    path2(px([[866, 169], [869, 142], [884, 124], [929, 127], [925, 172]])), // cockpit side window frame
    path2([[2.6, -0.62], [2.6, 0.62]], false), path2([[1.45, -0.8], [1.45, 0.4]], false), path2([[-3.02, -1.05], [-3.02, -0.2]], false),
    path2([[4.72, -0.13], [3.52, -0.13]], false),
    path2(px([[1366, 203], [1409, 137], [1431, 138], [1404, 203]])), // rudder trim tab
  ];
  const rivets = [-2.55, -1.72, -0.75, 0.42, 0.88, 2.02, 3.1].map((x) => path2([[x, -1.05], [x, x > 1 ? 0.5 : 0.45]], false)).concat([path2([[-3.0, -0.72], [3.2, -0.52]], false), path2([[-1.6, 0.36], [2.6, 0.24]], false)]);
  const win = WINDOWS.map((w) => `<path d="${path2(w.poly)}" fill="#0d1013" stroke="#22262a" stroke-width="9"/><path d="${path2(w.poly)}" fill="none" stroke="#c9cdd0" stroke-width="2" stroke-opacity=".0"/>`).join('');
  // the texture of one side; text runs left -> right on both (the right side is mirrored back)
  const side = (s) => {
    const y = s < 0 ? 0 : SIDE.h, tx = (x, z, t, size, extra = '') => `<text transform="${s < 0 ? `translate(${X(x)} ${Z(z)})` : `translate(${X(x)} ${Z(z)}) scale(-1 1)`}" font-family="Arial" font-size="${size}" text-anchor="middle" ${extra}>${t}</text>`;
    return `<svg x="0" y="${y}" width="${T1}" height="${SIDE.h}" viewBox="0 0 ${T1} ${SIDE.h}"><g ${s < 0 ? '' : `transform="translate(${T1} 0) scale(-1 1)"`}>
      <rect width="${T1}" height="${SIDE.h}" fill="${WHITE}"/>
      <path d="${path2([[-5.7, -0.86], [-4, -0.86], [4.8, -0.7], [4.8, -1.2], [-5.7, -1.2]])}" fill="${GREY}" opacity=".0"/>
      <path d="${band(main)}" fill="${NAVY}"/><path d="${band(off(main, 0.035, 0.011))}" fill="${GOLD}"/><path d="${band(off(main, 0.075, 0.007))}" fill="${NAVY}"/>
      <path d="${path2(boot)}" fill="#17191b"/>
      ${rivets.map((d) => `<path d="${d}" ${RV}/>`).join('')}${lines.map((d) => `<path d="${d}" ${LN}/>`).join('')}${win}
      ${tx(1.55, -0.7, 'TC-TFL', 100, `font-weight="700" fill="${NAVY}" letter-spacing="3"`)}
      ${tx(-3.75, -0.70, '402C', 44, `font-weight="700" font-style="italic" fill="${NAVY}"`)}
      <path d="${path2([[-3.6, -1.1], [-3.55, -0.98], [-2.7, -0.96], [-2.2, -1.1]])}" fill="#777" opacity=".12"/></g></svg>`;
  };
  // wing: px from (y, x)
  const Y = (y) => ((y - WG.y0) * SW).toFixed(1), WX = (x) => ((x - WG.x0) * SW).toFixed(1);
  const wing = (top) => {
    const half = (s) => {
      const p = (P, close = true) => 'M' + P.map(([x, y]) => `${Y(s * y)} ${WX(x)}`).join('L') + (close ? 'Z' : '');
      const le = (y) => (y < 3.02 ? -2.22 + 0.02 * (y - 1) : -2.17 + ((y - 3.02) / 3.53) * 0.42), st = (y, c) => le(y) + c;
      return `${top ? `<path d="${p([[-2.6, 3.0], [-2.6, 6.45], [le(6.45) + 0.1, 6.45], [le(3) + 0.13, 3.0]])}" fill="#17191b"/><path d="${p([[-2.6, 0.95], [-2.6, 1.95], [le(1.9) + 0.12, 1.95], [le(1) + 0.12, 0.95]])}" fill="#17191b"/>` : `<path d="${p([[-2.6, 3.0], [-2.6, 6.45], [le(6.45) + 0.06, 6.45], [le(3) + 0.08, 3.0]])}" fill="#17191b"/>`}
        <path d="${p([[-2.6, 6.56], [-2.6, 6.8], [0.4, 6.8], [0.4, 6.56]])}" fill="${NAVY}"/><path d="${p([[-2.6, 6.5], [-2.6, 6.53], [0.4, 6.53], [0.4, 6.5]])}" fill="${GOLD}"/>
        ${[1.45, 3.35, 3.9, 4.45, 5.0, 5.55, 6.1].map((y) => `<path d="${p([[le(y) + 0.14, y], [-0.5, y]], false)}" ${RV}/>`).join('')}
        ${[[0.62, 0], [1.05, 0]].map(([c]) => `<path d="${p([[st(0.9, c), 0.9], [st(3.02, c), 3.02], [st(6.5, c * 0.62), 6.5]], false)}" ${RV}/>`).join('')}
        <path d="${p([[st(3.02, 0.62), 3.02], [st(4.9, 0.53), 4.9], [st(4.9, 0.9), 4.9], [st(3.02, 1.05), 3.02]])}" ${LN}/>
        ${top ? `<circle cx="${Y(s * 5.35)}" cy="${WX(le(5.35) + 0.42)}" r="16" ${LN}/>` : `<rect x="${(+Y(s * 4.2) - 22).toFixed(1)}" y="${WX(-1.5)}" width="44" height="60" rx="8" ${LN}/><path d="${p([[-1.95, 2.72], [-0.3, 2.78], [-0.3, 3.02], [-1.95, 2.92]])}" fill="#5a5046" opacity=".10"/>`}`;
    };
    return `<svg x="0" y="${WG.v + (top ? 0 : WG.h)}" width="${T1}" height="${WG.h}" viewBox="0 0 ${T1} ${WG.h}"><rect width="${T1}" height="${WG.h}" fill="${top ? WHITE : '#e6e9e8'}"/>${half(1)}${half(-1)}
      ${top ? '' : `<text transform="translate(${Y(-4.85)} ${WX(-0.98)}) scale(-1 1)" font-family="Arial" font-weight="700" font-size="150" text-anchor="middle" fill="${NAVY}" letter-spacing="6">TC-TFL</text>`}</svg>`;
  };
  const svg1 = `<svg xmlns="http://www.w3.org/2000/svg" width="${T1}" height="${T1}">${side(-1)}${side(1)}${wing(true)}${wing(false)}</svg>`;
  const ty = (y) => ((y - TL.y0) * ST).toFixed(1), txx = (x) => ((x - TL.x0) * ST).toFixed(1), nx = (x) => ((x - NC.x0) * SN).toFixed(1);
  const tl = [-1, 1].map((s) => { const p = (P, c = true) => 'M' + P.map(([x, y]) => `${ty(s * y)} ${txx(x)}`).join('L') + (c ? 'Z' : ''); return `<path d="${p([[3.1, 0.45], [3.1, 2.5], [3.52, 2.5], [3.4, 0.45]])}" fill="#17191b"/><path d="${p([[3.1, 2.56], [4.8, 2.56], [4.8, 2.8], [3.1, 2.8]])}" fill="${NAVY}"/>${[0.9, 1.4, 1.9, 2.35].map((y) => `<path d="${p([[3.45, y], [4.7, y]], false)}" ${RV}/>`).join('')}<path d="${p([[4.42, 0.55], [4.42, 1.6], [4.75, 1.6]], false)}" ${LN}/>`; }).join('');
  const ns = (z) => (620 + (NC.z1 - z) * SN).toFixed(1);
  const nb = (z, w, c) => { const P = [[-3.3, z - 0.02], [-2.6, z + 0.045], [-1.6, z + 0.05], [-0.6, z + 0.0], [0.4, z - 0.09]]; return `<path d="M${P.map(([x, q]) => `${nx(x)} ${ns(q + w)}`).join('L')}L${P.reverse().map(([x, q]) => `${nx(x)} ${ns(q - w)}`).join('L')}Z" fill="${c}"/>`; };
  const cowl = (y0, y1) => `<path d="M${nx(-2.98)} ${y0}V${y1}M${nx(-1.98)} ${y0}V${y1}M${nx(-0.55)} ${y0}V${y1}" ${LN}/>`;
  const svg2 = `<svg xmlns="http://www.w3.org/2000/svg" width="${T2}" height="${T2}"><rect width="${T2}" height="${T2}" fill="${WHITE}"/>${tl}
    ${nb(-0.60, 0.04, NAVY)}${nb(-0.665, 0.008, GOLD)}${cowl(620, 940)}<path d="M${nx(-2.98)} ${ns(-0.44)}H${nx(-1.98)}" ${LN}/>
    <rect x="0" y="945" width="1500" height="405" fill="${WHITE}"/>${cowl(945, 1350)}<rect x="${nx(-2.5)}" y="${950 + 120}" width="150" height="55" ${LN}/><rect x="${nx(-2.5)}" y="${950 + 215}" width="150" height="55" ${LN}/><circle cx="${nx(-2.75)}" cy="1100" r="13" ${LN}/>
    <rect x="0" y="1355" width="1500" height="410" fill="#e2e5e4"/>${cowl(1355, 1765)}<path d="M${nx(-2.2)} 1590 L${nx(-0.2)} 1545 L${nx(-0.2)} 1660 Z" fill="#54493d" opacity=".12"/></svg>`;
  await sharp(Buffer.from(svg1)).png({ compressionLevel: 6 }).toFile(path.join(MOD, 'c402_paint1.png'));
  await sharp(Buffer.from(svg2)).png({ compressionLevel: 6 }).toFile(path.join(MOD, 'c402_paint2.png'));
  // the FG skin (legs, wheels, wells): its orange -> primer grey
  const { data, info } = await sharp(path.join(MOD, 'texture.png')).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += 3) { const [r, g, b] = [data[i], data[i + 1], data[i + 2]]; if (r - b > 45 && r > g * 1.25 && i / 3 / info.width < info.height * 0.87) { const l = Math.min(255, 60 + r * 0.45 + g * 0.6); data[i] = l; data[i + 1] = l * 1.0; data[i + 2] = l * 0.97; } }
  await sharp(data, { raw: info }).png().toFile(path.join(MOD, 'c402_parts.png'));
}

// ---------------------------------------------------------------------------------------------------------- XML
// animation centres / axis end points through the same maps; dropped: materials, picks, sounds, effects, lights
function xmlBlocks(file) { return fs.readFileSync(file, 'latin1').replace(/<!--[\s\S]*?-->/g, ''); }
function mapAnims(src, mapFor, keep) {
  const out = [];
  for (const m of src.matchAll(/<animation>([\s\S]*?)<\/animation>/g)) {
    let a = m[1];
    const type = (a.match(/<type>\s*(\S+?)\s*<\/type>/) || [, ''])[1], names = [...a.matchAll(/<object-name>\s*(.*?)\s*<\/object-name>/g)].map((q) => q[1]);
    if (!keep(type, names, a)) continue;
    const f = mapFor(names[0] || '');
    const pt = (tx, ty, tz) => {
      const g = (t) => a.match(new RegExp(`<${t}>\\s*(-?[\\d.]+)\\s*</${t}>`));
      const q = [g(tx), g(ty), g(tz)];
      if (!q[0] || !q[1] || !q[2]) return;
      const r = f(q.map((v) => +v[1]));
      [tx, ty, tz].forEach((t, i) => { a = a.replace(q[i][0], `<${t}>${r[i].toFixed(5)}</${t}>`); });
    };
    pt('x-m', 'y-m', 'z-m'); pt('x1-m', 'y1-m', 'z1-m'); pt('x2-m', 'y2-m', 'z2-m');
    out.push(`<animation>${a}</animation>`);
  }
  return out;
}
const GROUP = { TrainAvant: NOSEGEAR, RoueAvant: NOSEGEAR, TrainGauche: GEAR, TrainDroit: GEAR, RoueGauche: GEAR, RoueDroite: GEAR, HeliceCompleteG: PROP, HeliceCompleteD: PROP };

function convert(args) { execFileSync(process.execPath, [path.join(ROOT, 'tools/gltf/ac2glb.mjs'), '--src', '_dbg/fgga/Cessna-421-Golden-Eagle', '--acdir', 'Cessna-421-Golden-Eagle', ...args], { cwd: ROOT, stdio: 'inherit' }); }
const LIC = 'GPL-2.0-or-later, Emmanuel Baranger (helijah) and FlightGear contributors: Cessna 421 Golden Eagle (FGAddon), modified into a Cessna 402C for T-Flight';

if (only !== 'pit') {
  const list = [...painted, ...ext.values()].filter((b) => b.S.length);
  for (const b of list) if (b.tex === 'texture.png') b.tex = 'c402_parts.png';
  await textures();
  save(path.join(MOD, '_c402.ac'), path.join(MOD, 'c421.ac'), list);
  let s = xmlBlocks(path.join(MOD, 'c421.xml')).replace(/sim\/multiplay\/generic\/float\[([456])\]/g, (m, i) => `gear/gear[${i - 4}]/rollspeed-ms`)
    .replace(/sim\/multiplay\/generic\/float\[7\]/g, 'c402/steer-deg-norm').replace(/sim\/multiplay\/generic\/float\[0\]/g, 'c402/door-norm');
  const an = mapAnims(s, (n) => GROUP[n] || mapOf(n), (t, n, a) => (['rotate', 'translate', 'spin'].includes(t) || (!t && /<name>/.test(a) && n.length)));
  fs.writeFileSync(path.join(MOD, '_c402.xml'), `<?xml version="1.0"?>\n<PropertyList>\n<path>_c402.ac</path>\n${an.join('\n')}\n</PropertyList>\n`);
  convert(['--entry', 'Models/_c402.xml', '--fgtree', '--noatlas', '^c402_', '--bigtex', '^c402_paint', '--opaque', '^c402_', '--separate', String.raw`\|(vitres|fuselage)$`, '--out', 'assets/models/c402.glb', '--license', LIC, ...process.argv.slice(2).filter((a) => a === '--dump')]);
}
if (only !== 'ext') execFileSync(process.execPath, [path.join(ROOT, 'tools/gltf/pack_c402pit.mjs')], { cwd: ROOT, stdio: 'inherit' }); // cabin: Cessna 310 cockpit
for (const [f, what] of only === 'pit' ? [] : [['c402', 'exterior']]) fs.writeFileSync(path.join(ROOT, `assets/models/${f}-LICENSE.txt`), `assets/models/${f}.glb
Cessna 402C ${what}, a modified version of the FlightGear "Cessna-421-Golden-Eagle" (FGAddon,
https://sourceforge.net/p/flightgear/fgaddon/HEAD/tree/trunk/Aircraft/Cessna-421-Golden-Eagle/),
(c) 2011 Emmanuel Baranger (helijah) and the FlightGear contributors.
Licence: GNU General Public License v2 or later, https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
Changes (December 2026, tools/gltf/pack_c402.mjs = the complete modification script): 402C windows, wing without tip
tanks and with longer outer panels, shorter nacelles, longer nose bay, new paint scheme, converted to glTF.
Not an official Cessna / Textron product; fictional registration.
`);
