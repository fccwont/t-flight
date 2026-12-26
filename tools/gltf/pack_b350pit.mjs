// King Air 350 flight deck and cabin from the FlightGear "KingAir-350" (C-FWES fork, GPL) -> assets/models/b350_pit.glb + LICENSE.
//
//   node tools/gltf/pack_b350pit.mjs [--raw | --fast] [--out file.glb]     --raw: conversion only, --fast: quick daylight bake
//
// Source tree (read only): _dbg/cand/ka350/KingAir-350. A repaired copy is written to _dbg/b350w/src and converted by ac2glb.mjs.
// What is changed here:
//  - only the flight deck, the cabin shell, the seats and the wipers are taken; the source's own exterior is left out
//  - fitted into our exterior (assets/models/b350.glb): 3.5 % smaller, 0.47 m lower, side walls kept inside its skin; along the cabin
//    the windows and the door land on those of the exterior, the two window pairs it does not have are folded away
//  - the flight deck's walls and roof (its windows have another shape in the source) are made from the skin of our exterior, 15 mm further
//    in: roof lining, leather below a belt moulding, carpeted kick strip, a trim ring round every window
//  - rotation axes left over from an older panel (yokes, knobs, trims, fuel / flap / clock / overhead needles) come from the parts
//  - switches turn (the source swaps two objects, two of them without an ON half); every advisory lamp of the sheet gets its lit face
//  - needles for the cabin altitude / differential / climb, suction, pneumatic and oxygen dials, which the source leaves empty
//  - the pilots' seats (blocks in the source) and the inner side of the airstair door (missing) are those of Emmanuel Baranger's
//    FlightGear King Air, our earlier source and still the exterior
//  - property names are our own ("b350/..."), answered by sim/aircraft/b350/b350Props.js
// pit frame: X right, Y up, Z aft (FlightGear y, z, x), the same as assets/models/b350.glb.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { parseAC } from './fgac.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), A = (k) => process.argv.includes(k);
const SRC = path.join(ROOT, '_dbg/cand/ka350/KingAir-350/Models'), OLDIN = path.join(ROOT, '_dbg/fgga/Beechcraft-King-Air/Models/Interior'), OLD = path.join(OLDIN, 'Seats'), WORKREL = '_dbg/b350w/src', DST = path.join(ROOT, WORKREL, 'KingAir-350/Models');
const OUT = A('--out') ? process.argv[process.argv.indexOf('--out') + 1] : 'assets/models/b350_pit.glb', RAW = '_dbg/b350w/raw.glb';

// ---------------------------------------------------------------------------------------------------- vectors, frames
const S = 0.965, X0 = 0.0135, Y0 = -0.47;
const P = ([x, y, z]) => [(x - X0) * S, y * S + Y0, z]; // source pit frame -> our pit frame
const sub = (a, b) => a.map((v, i) => v - b[i]), add = (a, b, k = 1) => a.map((v, i) => v + b[i] * k), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len = (a) => Math.hypot(...a), unit = (a) => a.map((v) => v / (len(a) || 1));
const mean = (V) => [0, 1, 2].map((c) => V.reduce((s, p) => s + p[c], 0) / V.length), box = (V) => [0, 1, 2].map((c) => [Math.min(...V.map((p) => p[c])), Math.max(...V.map((p) => p[c]))]), mid = (V) => box(V).map(([a, b]) => (a + b) / 2);

// ---------------------------------------------------------------------------------------------------- AC3D in and out
function load(file, dirOf = SRC) { // -> [{ name, tex, crease, V: pit points, S: [{ flags, mat, refs: [[vertex, u, v]] }] }]
  const ac = parseAC(path.join(dirOf, file)), out = [];
  const walk = (o, l) => {
    const L = o.loc.map((v, i) => v + l[i]);
    if (o.verts.length && o.surfs.length) out.push({ name: o.name, tex: o.texture, crease: o.crease, V: o.verts.map((v) => [-(v[2] + L[2]), v[1] + L[1], v[0] + L[0]]),
      S: o.surfs.filter((s) => (s.flags & 15) === 0).map((s) => ({ flags: s.flags, mat: s.mat, refs: s.refs.map((r) => [r[0], r[1] * o.texrep[0] + o.texoff[0], r[2] * o.texrep[1] + o.texoff[1]]) })) });
    o.kids.forEach((k) => walk(k, L));
  };
  ac.roots.forEach((r) => walk(r, [0, 0, 0]));
  return out;
}
function save(file, from, list) {
  const head = fs.readFileSync(path.join(SRC, from), 'latin1').split(/\r?\n/).filter((l) => /^(AC3D|MATERIAL)/.test(l)), n = (v) => +v.toFixed(6);
  const o = [...head, 'OBJECT world', `kids ${list.length}`];
  for (const b of list) {
    o.push('OBJECT poly', `name "${b.name}"`); if (b.tex) o.push(`texture "${b.tex}"`);
    o.push(`crease ${b.crease ?? 45}`, `numvert ${b.V.length}`); for (const p of b.V) o.push(`${n(p[2])} ${n(p[1])} ${n(-p[0])}`);
    o.push(`numsurf ${b.S.length}`); for (const s of b.S) { o.push(`SURF 0x${s.flags.toString(16)}`, `mat ${s.mat}`, `refs ${s.refs.length}`); for (const r of s.refs) o.push(`${r[0]} ${n(r[1])} ${n(r[2])}`); }
    o.push('kids 0');
  }
  fs.mkdirSync(path.dirname(path.join(DST, file)), { recursive: true }); fs.writeFileSync(path.join(DST, file), o.join('\n') + '\n');
}
// connected pieces of an object (points welded), pieces closer than gap joined; sorted along Z then X
function pieces(o, gap = 0.001) {
  const key = new Map(), id = o.V.map((p) => { const k = p.map((v) => Math.round(v * 5000)).join(); if (!key.has(k)) key.set(k, key.size); return key.get(k); }), par = [...Array(key.size).keys()], F = (x) => { while (par[x] !== x) x = par[x] = par[par[x]]; return x; };
  for (const s of o.S) for (const r of s.refs) par[F(id[r[0]])] = F(id[s.refs[0][0]]);
  const G = new Map(); for (const s of o.S) { const g = F(id[s.refs[0][0]]); (G.get(g) || G.set(g, []).get(g)).push(s); }
  let L = [...G.values()].map((T) => ({ T, b: box(T.flatMap((s) => s.refs.map((r) => o.V[r[0]]))) }));
  for (let again = true; again;) { again = false; outer: for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) if ([0, 1, 2].every((c) => L[i].b[c][0] - gap < L[j].b[c][1] && L[j].b[c][0] - gap < L[i].b[c][1])) { L[i].T.push(...L[j].T); L[i].b = L[i].b.map((r, c) => [Math.min(r[0], L[j].b[c][0]), Math.max(r[1], L[j].b[c][1])]); L.splice(j, 1); again = true; break outer; } }
  return L.sort((p, q) => p.b[2][0] - q.b[2][0] || p.b[0][0] - q.b[0][0]).map(({ T }) => { const m = new Map(), V = []; const S2 = T.map((s) => ({ ...s, refs: s.refs.map(([i, u, v]) => { if (!m.has(i)) { m.set(i, V.length); V.push(o.V[i]); } return [m.get(i), u, v]; }) })); return { ...o, V, S: S2 }; });
}

// -------------------------------------------------------------------------------------- the inside of our own exterior
const ext = [], paint = [];
{
  const d = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(path.join(ROOT, 'assets/models/b350.glb'));
  const walk = (n, obj) => {
    const e = n.getExtras() || {}; obj = e.obj ?? obj; const me = n.getMesh();
    if (me && (!obj || obj === 'static' || obj === 'porte')) for (const p of me.listPrimitives()) {
      const skinned = obj !== 'porte' && p.getMaterial()?.getName() === 'b350_paint', w = n.getWorldMatrix(), a = p.getAttribute('POSITION'), V = [], v = [], ix = p.getIndices(); for (let i = 0; i < a.getCount(); i++) { a.getElement(i, v); V.push([0, 1, 2].map((c) => w[c] * v[0] + w[4 + c] * v[1] + w[8 + c] * v[2] + w[12 + c])); }
      for (let i = 0, N = ix ? ix.getCount() : a.getCount(); i < N; i += 3) { const t = [0, 1, 2].map((k) => V[ix ? ix.getScalar(i + k) : i + k]); if (t.every((q) => Math.abs(q[0]) < 1.25 && q[2] > -5.6 && q[2] < 3.4)) ext.push(t); if (skinned && t.every((q) => Math.abs(q[0]) < 1.25) && t.some((q) => q[2] > -5.4 && q[2] < -3.2)) paint.push(t); }
    }
    for (const c of n.listChildren()) walk(c, obj);
  };
  for (const s of d.getRoot().listScenes()) for (const n of s.listChildren()) walk(n, null);
}
const YC = -0.42, NA = 180, ZA = -5.1, DZ = 0.05, NZ = 160, prof = [];
for (let k = 0; k < NZ; k++) { // radius of the skin around the line (0, YC): the innermost sheet, wheel wells (below, within 0.6 m) left out
  const z = ZA + k * DZ + 1e-4, seg = [], row = new Array(NA).fill(null);
  for (const t of ext) { const p = []; for (let i = 0; i < 3; i++) { const a = t[i], b = t[(i + 1) % 3]; if ((a[2] - z) * (b[2] - z) < 0) { const q = (z - a[2]) / (b[2] - a[2]); p.push([a[0] + (b[0] - a[0]) * q, a[1] + (b[1] - a[1]) * q - YC]); } } if (p.length === 2) seg.push(p); }
  for (let i = 0; i < NA; i++) { const g = (i / NA) * 2 * Math.PI, c = Math.cos(g), s = Math.sin(g); for (const [a, b] of seg) { const ex = b[0] - a[0], ey = b[1] - a[1], den = c * ey - s * ex; if (Math.abs(den) < 1e-9) continue; const r = (a[0] * ey - a[1] * ex) / den, u = (a[0] * s - a[1] * c) / den; if (r > (s < 0.3 ? 0.6 : 0.15) && u >= -1e-6 && u <= 1 + 1e-6 && (row[i] == null || r < row[i])) row[i] = r; } }
  prof.push(row);
}
const skin = (x, y, z) => { // bilinear, holes skipped
  const g = ((Math.atan2(y - YC, x) / (2 * Math.PI)) * NA + NA) % NA, h = (z - ZA) / DZ; let s = 0, w = 0;
  for (const [i, wi] of [[Math.floor(g), 1 - (g % 1)], [Math.floor(g) + 1, g % 1]]) for (const [k, wk] of [[Math.floor(h), 1 - (h % 1)], [Math.floor(h) + 1, h % 1]]) { const r = prof[k]?.[i % NA]; if (r != null) { s += r * wi * wk; w += wi * wk; } }
  return w > 1e-6 ? s / w : null;
};
let moved = 0, most = 0;
const inside = (p, m) => { const R = skin(...p), r = Math.hypot(p[0], p[1] - YC); if (R == null || r <= R - m) return p; const k = (R - m) / r; moved++; most = Math.max(most, r - R + m); return [p[0] * k, YC + (p[1] - YC) * k, p[2]]; };

// ------------------------------------------------------------------------------------------------- animations (XML)
const X = [], pt = (t, p) => `<${t}><x-m>${p[2].toFixed(5)}</x-m><y-m>${p[0].toFixed(5)}</y-m><z-m>${p[1].toFixed(5)}</z-m></${t}>`, dir = (d) => `<axis><x>${d[2].toFixed(5)}</x><y>${d[0].toFixed(5)}</y><z>${d[1].toFixed(5)}</z></axis>`;
const names = (n) => [].concat(n).map((s) => `<object-name>${s}</object-name>`).join(''), num = (o) => Object.entries(o).map(([k, v]) => (k === 'interp' ? `<interpolation>${v.map(([i, d]) => `<entry><ind>${i}</ind><dep>${d}</dep></entry>`).join('')}</interpolation>` : `<${k}>${v}</${k}>`)).join('');
const rot = (n, prop, c, d, o = { factor: 1 }) => X.push(`<animation><type>rotate</type>${names(n)}<property>${prop}</property>${num(o)}${pt('center', c)}${dir(d)}</animation>`);
const mov = (n, prop, d, factor) => X.push(`<animation><type>translate</type>${names(n)}<property>${prop}</property><factor>${factor}</factor>${dir(d)}</animation>`);
const sel = (n, prop) => X.push(`<animation><type>select</type>${names(n)}<condition><property>${prop}</property></condition></animation>`);
const roll = (n, prop, o, ax = [0, 1]) => X.push(`<animation><type>textranslate</type>${names(n)}<property>${prop}</property>${num(o)}<axis><x>${ax[0]}</x><y>${ax[1]}</y><z>0</z></axis></animation>`);
const turn = (n, prop, c, z, o = { factor: 1 }) => X.push(`<animation><type>texrotate</type>${names(n)}<property>${prop}</property>${num(o)}<center><x>${c[0]}</x><y>${c[1]}</y><z>0</z></center><axis><x>0</x><y>0</y><z>${z}</z></axis></animation>`);
const id = (s) => s.replace(/\.(off|sw|dimmer|dimme)$/, '').replace(/\W/g, '_');

// ================================================================================================== the flight deck
const D = new Map(), out = [];
for (const o of load('flightdeck.ac')) { o.V = o.V.map(P); D.set(o.name, o); }
const get = (n) => { const o = D.get(n); if (!o) throw new Error('no object ' + n); return o; };
const split = (n, name) => { pieces(get(n)).forEach((o, i) => { o.name = name(i, mid(o.V)[0]); D.set(o.name, o); }); D.delete(n); };
const LR = (n) => (i, x) => `${n}.${x < 0 ? 'L' : 'R'}`;
// (the pilot's and the copilot's half of a unit are one object in the source)
for (const n of ['HDG.btn', 'NAV.btn', 'APPR.btn', 'BC.btn', 'CLIMB.btn', 'ALT.btn', 'ALTS.btn', 'VS.btn', 'DSC.btn']) split(n, LR(n));
const PED = (n) => (i, x) => `${n}.${x < mid(get('PBrake').V)[0] - 0.02 ? 'L' : 'R'}`; // pedestal units: left / right of the middle
for (const n of ['HDG.center', 'HDGset.knob1']) split(n, PED(n));
pieces(get('CrsSel.btn2')).forEach((o, i) => { o.name = 'CrsSel.' + 'LR'[i]; D.set(o.name, o); }); D.delete('CrsSel.btn2');
split('Cylinder', (i) => 'Audioknob.' + i); // 0-3 volumes left, 6 7 right, 8 10 transmitter selectors, 9 PA
split('CurveCircle.049', (i) => 'Clock.btn.' + i);
{ const src = get('Extlights.010'), dx = mid(get('Extlights.009').V)[0] - mid(src.V)[0]; D.set('Extlights.009', { ...src, name: 'Extlights.009', V: src.V.map((p) => [p[0] + dx, p[1], p[2]]) }); } // (squashed flat in the source)

// --- switches: the OFF half turns to where the ON half stands
const FACE = { sub: unit([0, 0.585, 0.811]), main: [0, 0, 1], over: unit([0, -0.995, 0.096]), ped: [0, 1, 0], wall: unit([0.863, 0.5, 0.075]) };
const frame = (V, i, j, k) => { const a = unit(sub(V[j], V[i])), b = sub(V[k], V[i]), n = unit(cross(a, b)); return [a, cross(n, a), n]; };
function hinge(a, b) { // rigid motion from pose a to pose b (same points): axis, angle, centre
  const V = a.V, W = b.V; if (V.length !== W.length) return null;
  let j = 0, k = 0, m = 0; V.forEach((p, i) => { if (len(sub(p, V[0])) > len(sub(V[j], V[0]))) j = i; }); V.forEach((p, i) => { const h = len(cross(sub(p, V[0]), unit(sub(V[j], V[0])))); if (h > m) { m = h; k = i; } });
  const F = frame(V, 0, j, k), G = frame(W, 0, j, k), R = [0, 1, 2].map((r) => [0, 1, 2].map((c) => F[0][c] * G[0][r] + F[1][c] * G[1][r] + F[2][c] * G[2][r]));
  const ang = Math.acos(Math.min(1, Math.max(-1, (R[0][0] + R[1][1] + R[2][2] - 1) / 2))), ax = unit([R[2][1] - R[1][2], R[0][2] - R[2][0], R[1][0] - R[0][1]]);
  const m0 = mean(V), m1 = mean(W), dm = sub(m1, m0), flat = add(dm, ax, -dot(dm, ax)), c = add(add(m0, flat, 0.5), cross(ax, flat), 0.5 / Math.tan(ang / 2)); // centre of a planar turn
  const ap = (p) => { const q = sub(p, c), co = Math.cos(ang), si = Math.sin(ang), x = cross(ax, q), d = dot(ax, q) * (1 - co); return c.map((v, i) => v + q[i] * co + x[i] * si + ax[i] * d); };
  return { ax, ang: (ang * 180) / Math.PI, c, err: Math.max(...V.map((p, i) => len(sub(ap(p), W[i])))) };
}
const foot = (o, n) => { const t = o.V.map((p) => dot(p, n)), lo = Math.min(...t), h = Math.max(...t) - lo; return mean(o.V.filter((_, i) => t[i] < lo + 0.2 * h)); }; // panel end of a lever
const KIND = {}, pair = (n) => { const a = get(n + '.off'), b = D.get(n + '.on') || D.get(n + '.left'), h = b && hinge(a, b); if (b) D.delete(b.name); return h && h.err < 0.004 ? h : null; };
function sw(name, face, ref) { // name: object; ref: object whose OFF / ON pair gives the throw
  const o = get(name), n = FACE[face]; out.push(o); D.delete(name); D.set(name, o);
  if (face === 'over') { if (name.endsWith('.off')) D.delete(name.replace(/off$/, 'on')); rot(name, `b350/sw/${id(name)}`, foot(o, n), [1, 0, 0], { factor: -53, 'offset-deg': 53 }); } // (only shifted in the source; ON = towards aft, as modelled)
  else {
    const h = name.endsWith('.off') ? pair(name.slice(0, -4)) : null; if (h) KIND[face] ||= h; const k = h || KIND[ref || face]; if (!k) throw new Error('no throw for ' + name);
    rot(name, `b350/sw/${id(name)}`, h ? h.c : foot(o, n), k.ax, { factor: (face === 'sub' ? 36 : k.ang).toFixed(2) });
  }
  D.delete(name);
}
for (const n of ['RGen', 'LGen', 'Batt', 'AV', 'RAC', 'LAC', 'Lign', 'Rign', 'Lstarter', 'Rstarter']) sw(n + '.off', 'sub');
for (const n of [...D.keys()].filter((k) => /^(LENGice|RENGice|LACT|RACT|AUTOfthr|PROPtest|WSHDheat[12]|PROPheat[AM]|DEICE|[LR]Fvent|[LR]pitot|STALLwrn|ALTstatic|BRKdeice|BUS|GENtie)\.sw$|^ExtPwr$|^inop\.sw/.test(k))) sw(n, 'sub');
for (const n of ['Taxi', 'StrbL', 'Rland', 'Rcg', 'NavL', 'Logo', 'Lland', 'BcnL']) sw(n + '.off', 'over');
for (const n of [...D.keys()].filter((k) => /^Extlights\./.test(k))) sw(n, 'over');
{ const o = get('Masterpanel.off'); D.delete('Masterpanel.on'); rot(o.name, 'b350/sw/Masterpanel', mid(o.V), [1, 0, 0], { factor: -22, 'offset-deg': 6 }); }
for (const n of ['Pltefis', 'CPltefis']) sw(n + '.off', 'ped');
for (const n of [...D.keys()].filter((k) => /^Tube\.0/.test(k))) sw(n, 'ped');
for (const n of ['Laux', 'Raux', 'Ftransfer', 'FQaux']) sw(n + '.off', 'wall');
KIND.wall2 = KIND.wall; for (const n of ['Fswitch.1', 'Fswitch.5']) sw(n, 'wall', 'wall2');
KIND.main = { ax: [-1, 0, 0], ang: 38 }; for (const n of [...D.keys()].filter((k) => /^Audioswitch/.test(k))) sw(n, 'main');
{ const g = hinge(get('Gearlever.dn'), get('Gearlever.up')); console.log('gear lever', g.ang.toFixed(1), 'deg, error', (g.err * 1000).toFixed(1), 'mm'); rot('Gearlever.dn', 'b350/gear-lever', g.c, g.ax, { factor: -g.ang.toFixed(2), 'offset-deg': g.ang.toFixed(2) }); }
for (const [k, h] of Object.entries(KIND)) console.log('throw', k, h.ang.toFixed(1), 'deg about', h.ax.map((v) => v.toFixed(2)).join(','), h.err != null ? `error ${(h.err * 1000).toFixed(1)} mm` : '');

// --- knobs turn clockwise with a growing value, about their own middle
const knob = (n, face, extra = []) => { const o = get(n), f = Array.isArray(face) ? unit(face) : FACE[face]; rot([n, ...extra], `b350/kn/${id(n)}`, mid(o.V), f.map((v) => -v)); };
for (const n of [...D.keys()].filter((k) => /^(COMM|NAV|ADF|XPDR)\d?\.(frq-high|frq-low|knob2)$|^KLN90B\.(lhknob1?|rhknob1?|pwr)$|^altalert\.knob$|^BaroKnob|^Clock1?\.knob$|^Audioknob\./.test(k))) knob(n, 'main');
for (const n of [...D.keys()].filter((k) => /dimmer?$|^Wiper\.knob$/.test(k))) knob(n, 'over');
knob('DCknob', [0, -0.5, 0.866]);
for (const n of ['Cylinder.013', 'Cylinder.014']) knob(n, 'sub');
for (const n of ['HDGset.knob1.L', 'HDGset.knob1.R', 'CRSset1.knob1', 'CRSset2.knob1', 'Navdata1.knob', 'Navdata2.knob', 'CRS.knob1', 'CRS.knob1.001', 'Navdata1.knob.001', 'Navdata1.knob.003', 'Navdata1.knob.004', 'Circle.109', 'Tube', 'Roll.trim']) knob(n, 'ped');
for (const [n, c] of [['HDG.center.L', 'HDGset.knob1.L'], ['HDG.center.R', 'HDGset.knob1.R'], ['CRS.center', 'CRSset1.knob1'], ['CRS1.center', 'CRSset2.knob1']]) rot(n, `b350/kn/${id(c)}`, mid(get(c).V), [0, -1, 0]);
const pull = (n, d, face = 'sub') => mov(n, `b350/sw/${id(n)}`, FACE[face], d);
for (const n of ['Cylinder.001', 'Cylinder.002', 'Cylinder.011', 'Cylinder.012', 'Cylinder.015', 'Cylinder.016', 'Cylinder.017']) pull(n, 0.013);
for (const n of [...D.keys()].filter((k) => /\.btn\.[LR]$|^gps\w+\.btn$|flipflop$|^RMI\.btn|^altalert\.cancel$|^Warn-test$|^Mstr\.\w+off$/.test(k))) mov(n, `b350/press/${id(n)}`, FACE.main, -0.0016);
for (const n of [...D.keys()].filter((k) => /^(BrgPtr|CrsSel|Pitch\.)/.test(k) || /-toggle$/.test(k))) mov(n, `b350/press/${id(n)}`, FACE.ped, -0.0016);
{ const a = get('Pbrake.off'), b = get('Pbrake.on'), d = box(b.V)[1][1] - box(a.V)[1][1]; mov('Pbrake.on', 'b350/pb', FACE.ped, (-d).toFixed(5)); D.delete('Pbrake.off'); } // (property 1 = pushed in)

// --- yokes, pedals, levers, trims
for (const n of ['Yoke', 'Yoke1']) {
  const V = get(n).V, z0 = Math.min(...V.map((p) => p[2])), a = mid(V.filter((p) => p[2] < z0 + 0.008)), b = mid(V.filter((p) => p[2] > z0 + 0.518 && p[2] < z0 + 0.537)), d = unit(sub(b, a));
  rot(n, 'b350/yoke-roll', a, d, { factor: -75 }); mov(n, 'b350/yoke-pitch', d, 0.09); console.log(n, 'shaft', a.map((v) => v.toFixed(3)).join(','), '->', d.map((v) => v.toFixed(3)).join(','));
}
mov('RHpedal', 'b350/rudder', [0, 0, -1], 0.05); mov('LHpedal', 'b350/rudder', [0, 0, 1], 0.05);
const QUAD = P([0, -0.22666, -4.43369]);
for (const [n, p, f] of [['Throttle0', 'thr0', -65], ['Throttle1', 'thr1', -65], ['PropP0', 'prop0', -55], ['PropP1', 'prop1', -55], ['Cond0', 'cond0', -55], ['Cond1', 'cond1', -55]]) rot(n, `b350/lev/${p}`, QUAD, [1, 0, 0], { factor: f });
mov('FlapLever', 'b350/flap-lever', [0, -0.906, 0.423], 0.0376); mov('FlapIndicator', 'b350/flap-pos', [0, -0.906, 0.423], 0.0415);
{ // the trim wheel is an ellipse in the source: made round, so that it can turn
  const w = get('Etrim'), c = mid(w.V), b = box(w.V), ry = (b[1][1] - b[1][0]) / 2, rz = (b[2][1] - b[2][0]) / 2, r = 0.118; w.V = w.V.map((p) => [p[0], c[1] + ((p[1] - c[1]) * r) / ry, c[2] + ((p[2] - c[2]) * r) / rz]); rot('Etrim', 'b350/trim-pitch', c, [1, 0, 0], { factor: 150 });
}
rot('Atrim', 'b350/trim-roll', mid(get('Atrim').V), [0, -0.423, -0.906], { factor: 120 }); rot('Rtrim', 'b350/trim-yaw', mid(get('Rtrim').V), [0, -0.643, -0.766], { factor: 120 });

// --- needles. A needle's texture runs from the hub (v 0.152) to the tip (v 0.07); dials with a printed hub turn about the dial
const hub = (n) => { const o = get(n), r = o.S.flatMap((s) => s.refs), v = Math.min(...r.map((q) => q[2])); return mean([...new Set(r.filter((q) => q[2] < v + 0.004).map((q) => q[0]))].map((i) => o.V[i])); };
const G = 'b350/g/', AWAY = [0, 0, -1], OVER = unit([0, 0.5, -0.866]), WALL = unit([-0.863, -0.5, -0.075]), LOW = unit([0, -0.643, -0.766]), at = (x, y, z = -4.65) => P([x, y, z]);
rot('DC-load1', G + 'load0', hub('DC-load1'), OVER, { factor: 105 }); rot('DC-load2', G + 'load1', hub('DC-load2'), OVER, { factor: 105 });
rot('Batt-volt', G + 'volts', at(-0.058, 0.803, -4.179), OVER, { factor: 4 }); rot('Batt-amp', G + 'amps', at(-0.058, 0.803, -4.179), OVER, { factor: -0.8 });
rot('AC-volts', G + 'acvolts', hub('AC-volts'), OVER, { interp: [[0, 0], [100, 0], [130, 88]] });
rot('LHpropAmps', G + 'propamp', hub('LHpropAmps'), OVER, { factor: -2.25 }); rot('RHpropAmps', G + 'propamp', hub('RHpropAmps'), OVER, { factor: 2.25 });
rot('FQneedle.1', G + 'fuel0', at(-0.707, -0.006, -4.22), WALL, { interp: [[0, 0], [2000, 240]] }); rot('FQneedle.2', G + 'fuel1', at(-0.696, -0.006, -4.367), WALL, { interp: [[0, 0], [2000, 240]] });
rot('Flapneedle', G + 'flap', at(-0.08, -0.083, -4.524), LOW, { interp: [[0, 0], [17, 90], [35, 180]] });
[['', -0.22449], ['1', -0.16111]].forEach(([k, x], i) => {
  rot(`ITT${k}.needle`, G + 'itt' + i, at(x, 0.33849), AWAY, { interp: [[0, 0], [200, 0], [400, 30], [800, 180], [1000, 270], [1100, 285]] });
  rot(`Torque${k}.needle`, G + 'trq' + i, at(x, 0.28056), AWAY, { interp: [[0, 0], [2500, 165], [4000, 264], [5000, 330]] });
  rot(`RPM${k}.needle`, G + 'rpm' + i, at(x, 0.22244), AWAY, { interp: [[0, 0], [500, 50], [1000, 104], [1400, 160], [1700, 235], [2000, 315]] });
  rot(`TR${k}.needle`, G + 'ng' + i, at(x, 0.16449), AWAY, { interp: [[0, 0], [110, 250]] });
  rot(`PPH${k}.needle`, G + 'ff' + i, at(x, 0.10638), AWAY, { interp: [[0, 0], [800, 240]] });
  rot(`Oil${k}.needle1`, G + 'oilp' + i, at(x, 0.04794), AWAY, { interp: [[0, 0], [50, -25], [100, -50], [150, -78], [200, -105]] });
  rot(`Oil${k}.needle2`, G + 'oilt' + i, at(x, 0.04794), AWAY, { interp: [[-20, -22], [0, -4], [20, 14], [60, 38], [100, 67], [140, 96]] });
});
const KTS = [[0, 0], [30, 0], [40, 10], [100, 88], [170, 178], [240, 268], [300, 333]], VMO = [[0, 0], [80, 62], [160, 162], [300, 337]], FPM = [[-4000, -170], [-1000, -75], [0, 0], [1000, 75], [4000, 170]];
for (const [i, x] of [[1, -0.53282], [2, 0.33208]]) { rot(`ASI${i}.needle1`, G + 'vmo', at(x, 0.2344), AWAY, { interp: VMO }); rot(`ASI${i}.needle`, G + 'ias', at(x, 0.2344), AWAY, { interp: KTS }); }
for (const [i, x] of [[1, -0.31007], [2, 0.55779]]) { rot(`VSI${i}.needle`, G + 'vsi', at(x, 0.14201), AWAY, { interp: FPM }); rot(`ALTneedle${i}`, G + 'alt', at(x, 0.23214), AWAY, { factor: 0.36 }); }
roll('altnum100', G + 'alt', { factor: 0.001 }); roll('altnum1000', G + 'alt', { factor: 0.0001, step: 1000, scroll: 20 }); roll('altnum10000', G + 'alt', { factor: 0.00001, step: 10000, scroll: 200 });
for (const [i, x, u] of [[1, -0.53451, ''], [2, 0.33186, '.002']]) {
  for (const [n, a, b] of [[1, 'vor', 'adf'], [2, 'vor', 'adf']]) for (const k of [a, b]) { rot(`RMI${i}.needle${n}${k}`, `b350/rmi/${k}${n}`, at(x, 0.14354), AWAY); sel([`RMI${i}.needle${n}${k}`, `RMI.${k}${n}${u}`], `b350/rmi/${i}${k}${n}`); }
}
turn('RMI.compass', G + 'hdg', [0.375, 0.125], -1); sel('RMI.flag', 'b350/rmi/flag');
for (const [i, x] of [[1, -0.6154], [2, 0.6415]]) for (const [n, f] of [['Sc', 6], ['Mn', 0.1], ['Hr', 1 / 120]]) rot(`${n}Hand${i}`, G + 'clock', at(x, 0.222), AWAY, { factor: f });
roll('alerter.d3', G + 'fl', { factor: 0.001, step: 100 }); roll('alerter.d2', G + 'fl', { factor: 0.01, step: 10 }); roll('alerter.d1', G + 'fl', { factor: 0.1, step: 1 });
sel('altalert.light', 'b350/lamp/alert'); sel('altalert.flg', 'b350/lamp/alertoff');
roll('slipball', G + 'slip', { interp: [[-1, -0.0165], [1, 0.0165]] }); roll('magcompass', G + 'mag', { interp: [[0, 0], [360, 0.1749]] }, [-1, 0]);
{ const uv = get('gyro-face').S.flatMap((s) => s.refs); const c = [1, 2].map((k) => (Math.min(...uv.map((r) => r[k])) + Math.max(...uv.map((r) => r[k]))) / 2); console.log('standby horizon uv centre', c.map((v) => v.toFixed(3)).join(',')); roll('gyro-face', G + 'pitch', { interp: [[-85, -0.2644], [85, 0.2644]] }); turn('gyro-face', G + 'bank', c, -1); }
// needles the source has not: drawn with the same sprite, pointing to 12 o'clock at rest
const needle = (n, c, away, r, tail, prop, table) => {
  const f = away.map((v) => -v), up = unit(sub([0, 1, 0], f.map((v) => v * f[1]))), rt = cross(up, f), q = (a, b) => add(add(add(c, rt, a), up, b), f, 0.0011), w = r * 0.055;
  D.set(n, { name: n, tex: 'instruments.png', crease: 45, V: [q(w, r * 0.76), q(-w, r * 0.76), q(-w, -tail), q(w, -tail), q(0, r)], S: [{ flags: 0x10, mat: 1, refs: [[0, 0.132, 0.91], [1, 0.118, 0.91], [2, 0.118, 0.848], [3, 0.132, 0.848]] }, { flags: 0x10, mat: 1, refs: [[1, 0.118, 0.91], [0, 0.132, 0.91], [4, 0.125, 0.931]] }] });
  rot(n, prop, c, away, { interp: table });
};
const SUB2 = unit([0, -0.577, -0.816]);
needle('cabin.fpm', at(-0.0155, -0.083, -4.524), LOW, 0.0195, 0.003, G + 'cabfpm', [[-6000, -270], [-4000, -214], [-2000, -170], [-1000, -138], [-500, -110], [0, -90], [500, -70], [1000, -42], [2000, -10], [4000, 34], [6000, 90]]);
needle('cabin.alt', at(0.0495, -0.083, -4.524), LOW, 0.0205, 0.003, G + 'cabalt', [[0, 0], [5000, 59], [10000, 121], [15000, 180], [20000, 224], [25000, 269], [30000, 293], [35000, 320]]);
needle('cabin.diff', at(0.0495, -0.083, -4.524), LOW, 0.0115, 0.002, G + 'cabdiff', [[0, 0], [6.6, 227], [8, 270]]);
needle('gyro.suction', at(0.548, 0.004, -4.631), SUB2, 0.0165, 0.003, G + 'suction', [[0, -75], [3, -52], [4, -20], [5, 14], [6, 48], [7, 60]]);
needle('pneu.press', at(0.673, 0.004, -4.631), SUB2, 0.0165, 0.003, G + 'pneu', [[0, -90], [10, 0], [20, 90]]);
needle('oxy.press', at(0.61, -0.053, -4.59), SUB2, 0.0165, 0.003, G + 'oxy', [[0, -90], [500, -48], [1000, 0], [1500, 48], [2000, 90]]);
needle('cabin.temp', at(0.147, -0.056, -4.59), unit([0, -0.6, -0.8]), 0.019, 0.003, G + 'cabtemp', [[0, -62], [40, -22], [80, 22], [120, 62]]);

// --- lamps
const lamp = (n) => sel(n, `b350/lamp/${id(n)}`);
for (const n of ['LFP-lo', 'RFP-lo', 'AP-fail', 'APtrim-fail', 'LAC-bus', 'LAIR-fail', 'LENV-fail', 'LOP-lo', 'RAC-bus', 'RAIR-fail', 'RENV-fail', 'ROP-lo', 'CALT-hi', 'CDIFF-hi', 'CBN-door', 'CRG-door', 'ARMlites', 'Mstr.Ctn', 'Mstr.Warning', 'Nosegear.lamp', 'LHgear.lamp', 'RHgear.lamp']) lamp(n);
for (const n of ['Pullup.test', 'GPWS.gscancel', 'GS.cancld', 'GPWS.inop', 'GPWS.flapOVRD', 'GPWS.stpapr', 'GPWS.inhibit-on', 'TERR.inhibit-on', 'TERR.fail', 'KLN90B.screen']) if (n !== 'KLN90B.screen') sel(n, 'b350/lamp/test');
for (const n of [...D.keys()]) { const m = /^(FD|AP)\.(\w+)$/.exec(n); if (m) sel(n, 'b350/fd/' + m[2].toLowerCase()); }
{ // advisory panel: 9 rows of 7 legends, dark on CTN.panel; the lit faces stand below them in the sheet, the last dark row spread over gaps
  const q = get('CTN.panel').V, c = [P([-0.1288, 0.0163, -4.627]), P([0.0979, 0.0163, -4.627]), P([0.0983, -0.0466, -4.5558]), P([-0.1289, -0.0466, -4.5558])], up = unit(cross(sub(c[1], c[0]), sub(c[3], c[0]))).map((v) => -v), LIT = [['lgen', 'lfuel', 'stallheat', 'batt', 'propgnd', 'rfuel', 'rgen'], ['lfw', 'lcol', 'ltie', 'btie', 'rtie', 'rcol', 'rfw'], ['licefail', 'lbkov', 'hyd', 'skid', 'annpwr', 'rbkov', 'ricefail'], ['lloop', 'lpitot', 'xfrfail', 'steerfail', 'mansteer', 'rpitot', 'rloop'], ['lnoaux', 'afoff', 'lenv', 'trimoff', 'taxi', 'afxdis', 'rnoaux'], ['inbd', 'ydfail', 'rdr', 'tail', 'ext', 'rudboost', 'outbd'], ['lauto', 'lign', 'xfer', 'steer', 'renv', 'rign', 'rauto'], ['lice', 'lbk', '', 'manties', '', 'rbk', 'rice']], DARK8 = { lenv: 0, rdr: 1, xfer: 2, taxi: 3, ext: 5, renv: 6 };
  const f = up[1] > 0 ? up : up.map((v) => -v), pos = (u, v) => add(add(add(c[0], sub(c[1], c[0]), u), sub(c[3], c[0]), v), f, 0.0007); let n = 0;
  LIT.forEach((row, r) => row.forEach((k, col) => { if (!k) return; const R = k in DARK8 ? 8 : r, C = k in DARK8 ? DARK8[k] : col, e = 0.0025, u0 = C / 7 + e, u1 = (C + 1) / 7 - e, v0 = (R + 0.05) / 9, v1 = (R + 0.95) / 9, tu0 = col / 7 + e, tu1 = (col + 1) / 7 - e, tv0 = 0.25 + (r + 0.05) / 36, tv1 = 0.25 + (r + 0.95) / 36, name = 'adv.' + k;
    D.set(name, { name, tex: 'caution-panel.png', crease: 45, V: [pos(u0, v1), pos(u1, v1), pos(u1, v0), pos(u0, v0)], S: [{ flags: 0x10, mat: 3, refs: [[0, tu0, 1 - tv1], [1, tu1, 1 - tv1], [2, tu1, 1 - tv0], [3, tu0, 1 - tv0]] }] }); lamp(name); n++; }));
  for (const k of [...D.keys()]) if (/^CTN\./.test(k) && k !== 'CTN.panel') D.delete(k); console.log('advisory lamps', n, 'panel points', q.length);
}
// --- what our own screens, hit zones and moving parts replace
for (const n of [...D.keys()]) if (/\.pk$|^(eadi|ehsi)[12]\.off$|^Starter[01]$|^KLN90B\.screen$|^Gearlever\.(up|alarm)$|^Seats$|^Ftransfer\.right$|\.on$|^PBrake$|^Fdeck_0$/.test(n) && n !== 'Pbrake.on') D.delete(n);
const PULLIN = /^(Fdeck_1|Fdeck\.floor|Fdeck\.001|Panel|Panel\.002|Fuselage\.005)$/;
for (const o of D.values()) { if (PULLIN.test(o.name)) o.V = o.V.map((p) => inside(p, 0.02)); out.push(o); }
for (const x of [-0.433, 0.441]) { const [o] = load('bigseat.ac', OLD); out.push({ ...o, name: 'Crewseat' + (x < 0 ? '.L' : '.R'), tex: 'crewseat.png', V: o.V.map((p) => [p[0] + x, p[1] - 0.49, p[2] - 3.95]) }); }
console.log('deck objects', out.length, '| points pulled inside the skin', moved, 'by up to', (most * 1000).toFixed(0), 'mm'); moved = most = 0;

// ---------------------------------------------------------------------------------- walls and roof of the flight deck
const LEND = -3.6; // the lining of the passenger cabin begins here
{
  const SWATCH = { roof: [0.63, 0.93], leather: [0.7, 0.93], kick: [0.63, 0.8], trim: [0.7, 0.8] }; // even colours painted into interior2.png below
  const Q = [], ix = new Map(), idx = (p) => { const k = p.map((v) => Math.round(v * 2000)).join(); if (!ix.has(k)) { ix.set(k, Q.length); Q.push({ p, n: [0, 0, 0] }); } return ix.get(k); };
  const F = paint.map((t) => t.map(idx)).filter(([a, b, c]) => a !== b && b !== c && c !== a), edge = new Map();
  for (const f of F) { const n = cross(sub(Q[f[1]].p, Q[f[0]].p), sub(Q[f[2]].p, Q[f[0]].p)); f.forEach((a, k) => { const b = f[(k + 1) % 3], r = b + '_' + a; Q[a].n = add(Q[a].n, n); if (edge.has(r)) edge.delete(r); else edge.set(a + '_' + b, [a, b]); }); }
  for (const q of Q) q.n = unit(q.n);
  const L = { name: 'Lining', tex: 'interior2.png', crease: 50, V: [], S: [] }, T = { name: 'Windowtrim', tex: 'interior2.png', crease: 40, V: [], S: [] };
  const face = (o, uv, pts) => { o.S.push({ flags: 0x10, mat: 1, refs: pts.map((p) => { const k = uv[0] + '_' + uv[1] + '_' + p.map((v) => Math.round(v * 5000)).join(); o.ids ||= new Map(); if (!o.ids.has(k)) { o.ids.set(k, o.V.length); o.V.push(p); } return [o.ids.get(k), ...uv]; }) }); };
  const cut = (g, c, v, side) => { const o = []; g.forEach((a, i) => { const b = g[(i + 1) % g.length], da = (a.p[c] - v) * side, db = (b.p[c] - v) * side; if (da >= 0) o.push(a); if (da >= 0 !== db >= 0) { const k = da / (da - db); o.push({ p: add(a.p, sub(b.p, a.p), k), n: unit(add(a.n, sub(b.n, a.n), k)) }); } }); return o; };
  const slice = (g, c, a, b) => { g = cut(g, c, a, 1); return g.length > 2 ? cut(g, c, b, -1) : g; }, B0 = -0.212, B1 = -0.19;
  for (const f of F) {
    const g = slice(f.map((i) => Q[i]), 2, -4.985, LEND); if (g.length < 3) continue;
    for (const [uv, a, b] of [[SWATCH.kick, -1.03, -0.76], [SWATCH.leather, -0.76, B0], [SWATCH.roof, B0, 9]]) { const h = slice(g, 1, a, b); if (h.length > 2) face(L, uv, h.map((q) => add(q.p, q.n, -0.015)).reverse()); }
    const h = slice(g, 1, B0, B1); if (h.length < 3) continue; // belt moulding, 6 mm proud
    const up = h.map((q) => add(q.p, q.n, -0.021)); face(T, SWATCH.trim, [...up].reverse());
    h.forEach((q, i) => { const j = (i + 1) % h.length, r = h[j]; for (const y of [B0, B1]) if (Math.abs(q.p[1] - y) < 1e-6 && Math.abs(r.p[1] - y) < 1e-6) face(T, SWATCH.trim, [up[i], up[j], add(r.p, r.n, -0.013), add(q.p, q.n, -0.013)]); });
  }
  const next = new Map(edge.values()), seen = new Set(), W = 0.017; let rings = 0;
  for (const a0 of [...next.keys()]) {
    const R = []; for (let a = a0; a != null && !seen.has(a); a = next.get(a)) { seen.add(a); R.push(a); }
    const c = R.length > 5 ? mean(R.map((i) => Q[i].p)) : null; if (!c || c[1] < -0.3 || c[2] < -4.9 || c[2] > -3.7 || R.length > 40) continue; rings++;
    const prof = R.map((i, k) => { // section of the ring: from the pane inwards, over the lip, down onto the lining
      const { p, n } = Q[i], e = (a, b) => unit(cross(n, sub(Q[b].p, Q[a].p))), m1 = e(R[(k + R.length - 1) % R.length], i), m2 = e(i, R[(k + 1) % R.length]), mm = unit(add(m1, m2)), s = 1 / Math.max(0.5, dot(mm, m1));
      return [[0, 0.002], [0, 0.0175], [0.003, 0.0215], [W - 0.004, 0.0215], [W, 0.019], [W, 0.008]].map(([w, d]) => add(add(p, mm, w * s), n, -d));
    });
    prof.forEach((s, k) => { const t = prof[(k + 1) % prof.length]; for (let j = 0; j < 5; j++) face(T, SWATCH.trim, [s[j], s[j + 1], t[j + 1], t[j]]); });
  }
  out.push(L, T); console.log('flight deck lining: faces', L.S.length, 'trim', T.S.length, 'window rings', rings);
}

// =========================================================================================================== the cabin
const EDGE = [[-6, -6], [-3.6, -3.6], [-3.13, -3.2], [-2.722, -3.2], [-2.628, -2.848], [-2.247, -2.459], [-2.157, -2.318], [-1.775, -1.929], [-1.682, -1.788], [-1.301, -1.399], [-1.189, -1.258], [-0.807, -0.869], [-0.705, -0.728], [-0.323, -0.339], [-0.212, -0.165], [0.21, -0.165], [0.32, 0.013], [1.06, 0.788], [1.393, 1.103], [1.864, 1.576], [2.4, 2.12]];
const along = (z) => { let i = 1; while (i < EDGE.length - 1 && z > EDGE[i][0]) i++; const [a, b] = [EDGE[i - 1], EDGE[i]]; return a[1] + ((b[1] - a[1]) * (z - a[0])) / (b[0] - a[0]); };
const cabin = [], K = new Map(load('KingAir.ac').map((o) => [o.name, o]));
const flatten = (o) => { o.S = o.S.filter((s) => { const p = s.refs.map((r) => o.V[r[0]]); let a = 0; for (let i = 1; i + 1 < p.length; i++) a += len(cross(sub(p[i], p[0]), sub(p[i + 1], p[0]))); return a > 1e-7; }); return o; }; // folded strips
for (const n of ['interior', 'Circle.005']) { const o = K.get(n); o.V = o.V.map((p) => inside(((q) => [q[0], q[1], along(q[2])])(P(p)), n === 'interior' ? 0.012 : 0.02)); if (n === 'interior') o.S = o.S.filter((s) => { const z = s.refs.map((r) => o.V[r[0]][2]); return !(Math.max(...z) - Math.min(...z) < 1e-4 && (Math.abs(z[0] + 3.2) < 1e-3 || Math.abs(z[0] + 0.165) < 1e-3)); }); cabin.push(flatten(o)); } // (and the reveals of the folded windows)
{ // the flight deck has a shell of its own: the cabin's ends where that begins
  const o = K.get('interior'), Z = LEND; o.S = o.S.flatMap((s) => { const out = [], n = s.refs.length; s.refs.forEach((a, i) => { const b = s.refs[(i + 1) % n], p = o.V[a[0]], q = o.V[b[0]]; if (p[2] >= Z) out.push(a); if (p[2] < Z !== q[2] < Z) { const k = (Z - p[2]) / (q[2] - p[2]); o.V.push([0, 1, 2].map((c) => p[c] + (q[c] - p[c]) * k)); out.push([o.V.length - 1, a[1], a[2]]); } }); return out.length > 2 ? [{ ...s, refs: out }] : []; });
}
{ // inner side of the airstair door: cream skin, dark treads, grey edges; turns with the door of the exterior
  const o = load('interior.ac', OLDIN).find((q) => q.name === 'intporte'); o.name = 'Innerdoor'; o.tex = 'interior2.png'; o.V = o.V.map((p) => [p[0] + 0.006, p[1], p[2]]);
  for (const s of o.S) { const p = s.refs.map((r) => o.V[r[0]]), n = unit(cross(sub(p[1], p[0]), sub(p[2], p[0]))), c = mean(p)[0], step = c > -0.665 && s.refs.length === 4 && Math.abs(n[1]) > 0.4 && Math.abs(n[0]) > 0.4, uv = step && n[1] > 0.7 ? [0.65, 0.25] : step || (Math.abs(n[2]) > 0.9 && c > -0.67) ? [0.67, 0.6] : [0.8, 0.75]; for (const r of s.refs) [r[1], r[2]] = uv; }
  out.push(o); rot('Innerdoor', 'b350/door', [-0.69542, -1.00844, 0.40021], [0.09307, 0, 0.99566], { factor: 155 });
}
for (const s of K.get('interior').S) for (const r of s.refs) { r[1] = 0.8; r[2] = 0.75; } // (its picture is stretched into streaks: one even colour, the grain comes from CabinLight)
console.log('shell points pulled inside', moved, 'by up to', (most * 1000).toFixed(0), 'mm');
const rigid = (o, z) => { const c = mid(o.V)[2]; o.V = o.V.map((p) => { const q = P(p); q[2] = z + (p[2] - c) * S; return inside(q, 0.02); }); cabin.push(o); };
pieces(K.get('Cube.002')).forEach((o) => rigid(o, along(mid(o.V)[2]))); // partitions
const ROWS = [-2.9, -2.06, -1.21, -0.47]; pieces(K.get('Circle.000')).forEach((o, i) => rigid(o, ROWS[i >> 1])); rigid(K.get('Circle.001'), 0.3);
for (const n of ['LHwiper', 'RHwiper']) { const o = K.get(n); o.V = o.V.map(P); cabin.push(o); }
for (const o of [...cabin]) if (o.tex === 'interior2.png') { // wood of the partitions and side ledges: a veneer in its true size instead of a stretched stamp
  const wood = (s) => s.refs.reduce((t, r) => t + r[1], 0) / s.refs.length > 0.742 && s.refs.reduce((t, r) => t + r[2], 0) / s.refs.length < 0.49, W = o.S.filter(wood); if (!W.length) continue;
  const long = o.name === 'Circle.005' ? 2 : 1; o.S = o.S.filter((s) => !wood(s));
  cabin.push({ ...o, name: o.name + '.wood', tex: 'veneer.png', S: W.map((s) => { const p = s.refs.map((r) => o.V[r[0]]), n = cross(sub(p[1], p[0]), sub(p[2], p[0])).map(Math.abs), a = [0, 1, 2].filter((c) => c !== long).sort((i, j) => n[i] - n[j])[0]; return { ...s, refs: s.refs.map((r) => [r[0], o.V[r[0]][a] / 0.9 + 0.13, o.V[r[0]][long] / 1.3]) }; }) });
}

save('deck.ac', 'flightdeck.ac', out); save('cabin.ac', 'KingAir.ac', cabin);
for (const f of ['interior.png', 'interior2.png', 'cabin.png', 'seat.png', 'instruments.png', 'caution-panel.png', 'wiper.png', 'transparent.png']) if (fs.existsSync(path.join(SRC, f))) fs.copyFileSync(path.join(SRC, f), path.join(DST, f));
{ // pictures: even cream for the walls, wood on the partitions, the crew seats' pinstripe cloth as leather in the colour of the cabin
  const box4 = (r, W, H) => ({ left: Math.round(r[0] * W), top: Math.round(r[1] * H), width: Math.round((r[2] - r[0]) * W), height: Math.round((r[3] - r[1]) * H) });
  const f2 = path.join(DST, 'interior2.png'), m2 = await sharp(f2).metadata(), W = m2.width, H = m2.height, put = [];
  const flat = (r, c) => { const b = box4(r, W, H); put.push({ input: { create: { width: b.width, height: b.height, channels: 3, background: { r: c[0], g: c[1], b: c[2] } } }, left: b.left, top: b.top }); };
  flat([0.74, 0, 0.88, 0.5], [226, 219, 206]); flat([0.592, 0.285, 0.75, 0.5], [120, 120, 118]);
  flat([0.6, 0.02, 0.66, 0.12], [218, 213, 203]); flat([0.67, 0.02, 0.73, 0.12], [176, 165, 149]); flat([0.6, 0.14, 0.66, 0.26], [116, 107, 96]); flat([0.67, 0.14, 0.73, 0.26], [74, 71, 67]); // lining of the flight deck
  { const b = box4([0.592, 0.505, 0.737, 1], W, H); put.push({ input: await sharp(f2).extract(b).modulate({ saturation: 0.4, brightness: 0.5 }).png().toBuffer(), left: b.left, top: b.top }); } // (pink carpet)
  const tint = async (f, r, c, k = 1) => { // even the colour out, keep the weave
    const m = await sharp(f).metadata(), b = box4(r, m.width, m.height), { data, info } = await sharp(f).removeAlpha().extract(b).raw().toBuffer({ resolveWithObject: true }); let s = 0; for (const v of data) s += v; s /= data.length;
    for (let i = 0; i < data.length; i += 3) { const l = 1 + k * ((data[i] + data[i + 1] + data[i + 2]) / 3 / s - 1); for (let j = 0; j < 3; j++) data[i + j] = Math.max(0, Math.min(255, c[j] * l)); }
    return { input: await sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } }).png().toBuffer(), left: b.left, top: b.top };
  }, RUG = [140, 129, 114];
  put.push(await tint(f2, [0, 0, 0.592, 1], RUG, 0.8), await tint(f2, [0.594, 0.505, 0.737, 1], [142, 131, 116], 0.8));
  fs.writeFileSync(path.join(DST, 'veneer.png'), await sharp((await tint(path.join(ROOT, 'assets/electric/textures/plywood_diff.jpg'), [0, 0, 1, 1], [142, 97, 63], 1.0)).input).resize(1024, 1024).rotate(90).png().toBuffer()); // (Poly Haven, CC0)
  { // passenger seats: the painted grain is stretched into bark, so it goes; the grey seams become brown ones
    const { data, info } = await sharp(path.join(SRC, 'seat.png')).removeAlpha().median(7).blur(0.8).raw().toBuffer({ resolveWithObject: true });
    for (let i = 0; i < data.length; i += 3) { const k = Math.min(1, Math.max(0, (data[i + 2] / (data[i] || 1) - 0.735) / 0.06)) * 0.75; [82, 68, 56].forEach((c, q) => { data[i + q] = Math.min(255, (data[i + q] + (c - data[i + q]) * k) * [1.47, 1.54, 1.59][q]); }); } // (and lighter: a cream leather)
    fs.writeFileSync(path.join(DST, 'seat.png'), await sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } }).png().toBuffer());
  }
  { const f1 = path.join(DST, 'interior.png'), m1 = await sharp(f1).metadata(), b = box4([0.374, 0.168, 0.403, 0.208], m1.width, m1.height); const rug = await tint(f1, [0.221, 0.127, 0.371, 0.394], RUG, 0.9); 
    const navy = async (r) => { const b = box4(r, m1.width, m1.height), { data, info } = await sharp(f1).removeAlpha().extract(b).raw().toBuffer({ resolveWithObject: true }); for (let i = 0; i < data.length; i += 3) if (data[i + 2] > data[i] + 3 && data[i + 2] < 90) { const l = (data[i] + data[i + 1] + data[i + 2]) / 3 + 10; data[i] = l * 1.03; data[i + 1] = l; data[i + 2] = l * 0.96; } return { input: await sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } }).png().toBuffer(), left: b.left, top: b.top }; };
    fs.writeFileSync(f1, await sharp(f1).composite([await navy([0.13, 0.16, 0.235, 0.31]), await navy([0.37, 0.16, 0.48, 0.31]), rug, await tint(f1, [0.1392, 0, 0.2131, 0.0405], [60, 59, 57], 0.8), { input: { create: { width: b.width, height: b.height, channels: 3, background: { r: 150, g: 145, b: 135 } } }, left: b.left, top: b.top }]).png().toBuffer()); }
  const old = path.join(OLD, 'seat.png'), mo = await sharp(old).metadata(), wb = box4([0.74, 0.55, 0.985, 0.8], W, H);
  put.push({ input: await sharp(old).extract(box4([0.26, 0.02, 0.495, 0.98], mo.width, mo.height)).resize(wb.width, wb.height, { fit: 'fill' }).modulate({ saturation: 0.5, brightness: 0.95 }).png().toBuffer(), left: wb.left, top: wb.top });
  const b2 = await sharp(f2).removeAlpha().composite(put).png().toBuffer(); fs.writeFileSync(f2, b2);
  const { data, info } = await sharp(path.join(OLD, 'bigseat.png')).removeAlpha().resize(1024, 1024).raw().toBuffer({ resolveWithObject: true }), soft = await sharp(path.join(OLD, 'bigseat.png')).removeAlpha().resize(1024, 1024).median(9).blur(1.2).raw().toBuffer();
  for (let y = 0; y < 1024; y++) for (let x = 0; x < 1024; x++) { const u = x / 1024, v = y / 1024; const i = (y * 1024 + x) * info.channels, l = (soft[i] + soft[i + 1] + soft[i + 2]) / 3; if (u > 0.6 && ((v > 0.372 && v < 0.735) || (v < 0.372 && l > 110 && l < 225))) { const k = Math.max(0.3, Math.min(1.05, 0.25 + l / 170)); data[i] = 138 * k; data[i + 1] = 126 * k; data[i + 2] = 110 * k; continue; } // bolsters
    if (!((u < 0.465 && v < 0.478) || (u > 0.465 && v < 0.372)) || l > 110) { const g = ((data[i] + data[i + 1] + data[i + 2]) / 3) * 0.74; data[i] = g * 1.03; data[i + 1] = g; data[i + 2] = g * 0.95; continue; } const k = Math.max(0.3, Math.min(1, l / 34)); data[i] = 158 * k; data[i + 1] = 145 * k; data[i + 2] = 127 * k; }
  await sharp(data, { raw: { width: 1024, height: 1024, channels: info.channels } }).png().toFile(path.join(DST, 'crewseat.png'));
}
fs.writeFileSync(path.join(DST, 'deck.xml'), `<?xml version="1.0"?>\n<PropertyList>\n<path>deck.ac</path>\n${X.join('\n')}\n</PropertyList>\n`);
fs.writeFileSync(path.join(DST, 'pit.xml'), '<?xml version="1.0"?>\n<PropertyList>\n<path>cabin.ac</path>\n<model><name>Deck</name><path>deck.xml</path></model>\n</PropertyList>\n');
const LIC = 'GPL-2.0-or-later / GPL-3.0, KingAir-350 for FlightGear by SM, D-ECHO, Lesbof, Bomber, it0uchpods, GabrielYV, IAHM-COL, JWocky, C-FWES; crew seats, inner door and flight deck walls by Emmanuel Baranger; modified for T-Flight';
execFileSync(process.execPath, [path.join(ROOT, 'tools/gltf/ac2glb.mjs'), '--src', WORKREL + '/KingAir-350', '--acdir', 'KingAir-350', '--entry', 'Models/pit.xml', '--nested-scope', '--noatlas', '^(interior2?|cabin|seat|crewseat|veneer|instruments|caution-panel)\\.png$', '--opaque', '^(interior2?|cabin|seat|crewseat|veneer)\\.png$', '--license', LIC, '--out', A('--raw') ? OUT : RAW], { cwd: ROOT, stdio: 'inherit' });
if (!A('--raw')) execFileSync(process.execPath, [path.join(ROOT, 'tools/gltf/cabinlight.mjs'), RAW, OUT, '--eye', '-0.34,0.09,-3.95', '--eye', '0.34,0.09,-3.95', '--eye', '0,0.05,-1.6', '--eye', '0,0.05,0.4', '--blockers', 'assets/models/b350.glb@0,0,0', '--split', '0.15', '--fine', '0.036', '--max', '130000', ...(A('--fast') ? ['--rays', '32', '--bounces', '3', '--low', '1'] : [])], { cwd: ROOT, stdio: 'inherit' });
// The walls are long thin strips in the source: the grain of the baked light (144 rays) shows as streaks along them. Averaged over a few
// centimetres of the same surface (weight: area, distance, facing, height above the surface), in place in the finished file.
function calm(file, mats, R = 0.1, sigma = 0.042) {
  const b = fs.readFileSync(file), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n)), bin = 28 + n; let total = 0;
  const at = (i) => { const a = j.accessors[i], v = j.bufferViews[a.bufferView]; return { count: a.count, off: bin + (v.byteOffset || 0) + (a.byteOffset || 0), st: v.byteStride || 0, type: a.componentType }; };
  for (const p of j.meshes.flatMap((m) => m.primitives)) {
    if (!mats.test(j.materials[p.material]?.name || '') || p.attributes._LIT == null) continue;
    const V = at(p.attributes.POSITION), M = at(p.attributes.NORMAL), L = at(p.attributes._LIT), I = at(p.indices), N = V.count; if (V.type !== 5126 || M.type !== 5120 || L.type !== 5121) throw new Error('calm: layout');
    const P = new Float32Array(N * 3), Q = new Float32Array(N * 3), S = new Float32Array(N * 4), area = new Float32Array(N), G = new Map(), key = (x, y, z) => ((x + 512) << 20) ^ ((y + 512) << 10) ^ (z + 512), c = (v) => Math.floor(v / R);
    for (let i = 0; i < N; i++) { for (let k = 0; k < 3; k++) { P[i * 3 + k] = b.readFloatLE(V.off + i * V.st + k * 4); Q[i * 3 + k] = b.readInt8(M.off + i * M.st + k) / 127; } for (let k = 0; k < 4; k++) S[i * 4 + k] = (b[L.off + i * L.st + k] / 255) ** 2; const q = key(c(P[i * 3]), c(P[i * 3 + 1]), c(P[i * 3 + 2])); (G.get(q) || G.set(q, []).get(q)).push(i); }
    const ix = (i) => (I.type === 5125 ? b.readUInt32LE(I.off + i * 4) : b.readUInt16LE(I.off + i * 2));
    for (let i = 0; i < I.count; i += 3) { const [a, d, e] = [ix(i), ix(i + 1), ix(i + 2)], g = (u) => [P[u * 3], P[u * 3 + 1], P[u * 3 + 2]], s = len(cross(sub(g(d), g(a)), sub(g(e), g(a)))) / 6; area[a] += s; area[d] += s; area[e] += s; }
    for (let i = 0; i < N; i++) {
      const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], u = Q[i * 3], v = Q[i * 3 + 1], w = Q[i * 3 + 2], o = [0, 0, 0, 0]; let sum = 0;
      for (let a = -1; a < 2; a++) for (let d = -1; d < 2; d++) for (let e = -1; e < 2; e++) for (const q of G.get(key(c(x) + a, c(y) + d, c(z) + e)) || []) {
        const X = P[q * 3] - x, Y = P[q * 3 + 1] - y, Z = P[q * 3 + 2] - z, r = X * X + Y * Y + Z * Z; if (r > R * R) continue; const f = u * Q[q * 3] + v * Q[q * 3 + 1] + w * Q[q * 3 + 2]; if (f < 0.5) continue;
        const h = X * u + Y * v + Z * w, k = (area[q] + 1e-6) * Math.exp(-r / (2 * sigma * sigma) - (h * h) / 0.0003) * f ** 6; sum += k; for (let l = 0; l < 4; l++) o[l] += k * S[q * 4 + l];
      }
      for (let l = 0; l < 4; l++) b[L.off + i * L.st + l] = Math.round(Math.sqrt(o[l] / sum) * 255);
    }
    total += N;
  }
  fs.writeFileSync(file, b); console.log('light evened out at', total, 'vertices');
}
if (!A('--raw')) calm(path.resolve(ROOT, OUT), /^interior2$/);
if (!A('--raw')) fs.writeFileSync(path.join(ROOT, 'assets/models/b350_pit-LICENSE.txt'), `b350_pit.glb: flight deck, cabin and instruments of the FlightGear aircraft "KingAir-350" (repository of C-FWES).
Authors: SM (Sharath Mahadevan), D-ECHO, Lesbof, Bomber, it0uchpods (Joshua Davidson), GabrielYV, IAHM-COL, JWocky (2015-2017), C-FWES (2021 and later).
Pilots' seats and inner side of the cabin door: Emmanuel Baranger (helijah.free.fr), FlightGear aircraft "Beechcraft-King-Air", GNU General Public License version 2.
Walls and roof of the flight deck: made from the skin of assets/models/b350.glb (same author and licence). Wood veneer: Poly Haven (CC0).
Licence: GNU General Public License, version 2 or (at your option) any later version as stated in the README; the repository carries the GPL version 3 text.
Changed for T-Flight in December 2026 (tools/gltf/pack_b350pit.mjs, the complete modification script): fitted into another exterior model, cabin windows and seats moved,
rotation axes repaired, switches made to turn, further needles and lamps, new colours for seats, carpet and wood, daylight baked into the vertices, converted to glTF.
Full licence text: https://www.gnu.org/licenses/gpl-3.0.html
`);
