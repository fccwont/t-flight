// FlightGear AC3D + model-XML -> glTF converter (Concorde flight deck: assets/models/concorde_pit.glb).
//
//   node tools/gltf/ac2glb.mjs [--src _dbg/fgconcorde] [--out assets/models/concorde_pit.glb] [--dump]
//
// Walks Models/Concorde_interior.xml (the whole FlightGear flight deck: 3D instruments, pedestal radios, INS, yokes,
// seats, lights, engineer deck...) plus the flight-deck shell objects of Models/concorde.ac, applying every FG
// <offsets> (x/y/z-m, pitch/roll/heading-deg, OSG order: pitch about y, then roll about x, then heading about z) and
// <overlay><params>, and bakes the geometry into one "pit" frame:
//   FlightGear body (x aft, y right, z up, metres)  ->  pit = (X = y, Y = z, Z = x)     (our body axes: right, up, aft)
//   AC3D file axes (y up)                           ->  FG = (ax, -az, ay)
// The FG origin is kept (concorde.ac frame: nose tip at Z -31.28); the aircraft module places / scales the pit.
//
// Static geometry is merged per material ("static" node). Every object that FlightGear animates (rotate / translate /
// textranslate / spin / select / scale / material / pick) stays a separate node, with the animation definitions in
// node.extras.fg = [{ t, p | expr, f, o, interp, min, max, c, a, ... }] (centres / axes converted to the pit frame,
// params aliases resolved, conditions / expressions as compact JSON trees) applied in document order (first = inner).
// FG 2D panels (<panel>: the engineer station) go to scene extras.panels with their pit-frame corners.
//
// AC3D materials -> PBR: texture x rgb base colour, spec / shi -> roughness, trans -> opacity, double-sided flag,
// alpha-tested textures (cut-out needles / bezels) -> MASK; FG "glass" effect -> BLEND. The flight-deck shell keeps
// its baked texture (c_baked.png) and carries the 3-channel FG night lightmap (c_baked_lm_final.png) as emissive
// texture with emissiveFactor 0 (the cockpit look module mixes the channels).
// FlightGear Concorde: GPL v2, (c) the FlightGear Concorde authors (Christian Le Moigne et al., BAWV12 retexture).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import sharp from 'sharp';
import { parseAC, parseXML, kid, kids, num, txt, overlay, resolvePath, setAircraftDir } from './fgac.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const SRC = path.resolve(ROOT, arg('--src', '_dbg/fgconcorde'));
const OUT = path.resolve(ROOT, arg('--out', 'assets/models/concorde_pit.glb'));
const DUMP = process.argv.includes('--dump');
// other aircraft: --entry <model xml relative to --src> walks just that XML (no Concorde shell), e.g. the SR-71
// (node tools/gltf/ac2glb.mjs --src _dbg/fgsr71 --entry Models/Interior/interior.xml --out assets/models/sr71_pit.glb
//  --license "GPL-2.0-or-later, Emmanuel Baranger (helijah), FlightGear Lockheed-SR71")
const ENTRY = arg('--entry', null);
const NESTED = process.argv.includes('--nested-scope');
// --fgtree: order each object's records like FlightGear's scene graph instead of document order. FG wraps the node an
// animation names in a new transform directly above it (SGAnimation::installInGroup), so transforms of a named group /
// AC3D parent are outer to those of its members whatever their place in the XML, and a later animation of the same
// node sits inside the earlier ones (777-9 gear: wheel spin / steering / bogie tilt inner, leg retraction outer)
const FGTREE = process.argv.includes('--fgtree');
const FGONCE = process.argv.includes('--fgonce');
// --opaque <regex>: texture file names whose alpha channel is a shader mask in FG (reflection / gloss), not cut-outs
const NOATLAS = arg('--noatlas', null) ? new RegExp(arg('--noatlas', null), 'i') : null; // texture names kept out of the atlas
const BIGTEX = arg('--bigtex', null) ? new RegExp(arg('--bigtex', null), 'i') : null; // --noatlas skins kept up to 4096 px (777-9 fuselage / wing)
const NORMALS = Object.fromEntries((arg('--normals', '') || '').split(',').filter(Boolean).map((p) => p.toLowerCase().split('=')));
const FORCEALPHA = arg('--alpha', null) ? new RegExp(arg('--alpha', null), 'i') : null;
const OPAQUE = arg('--opaque', null) ? new RegExp(arg('--opaque', null), 'i') : null;
const DROP = arg('--drop', null) ? new RegExp(arg('--drop', null)) : null; // "inst|object" names to leave out
const LICENSE = arg('--license', 'GPL-2.0-or-later, FlightGear Concorde authors');
if (arg('--acdir', null)) setAircraftDir(arg('--acdir', null)); // FG aircraft dir name for "Aircraft/<name>/..." paths (default Concorde)
const DEG = Math.PI / 180;
const axisPts = new Map(); // FG axis line objects: name -> [p1, p2] (pit frame)
let ltSeq = 0; // locked-track record ids (slave records refer to their root)

// ---------------------------------------------------------------------------------------------------- 4x4 (col-major)
const I4 = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const mul = (a, b) => { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[r + 4 * k] * b[k + 4 * c]; o[r + 4 * c] = s; } return o; };
const tr = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
const rot = (ax, a) => {
  const c = Math.cos(a), s = Math.sin(a);
  if (ax === 'x') return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1];
  if (ax === 'y') return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1];
  return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
};
const ap = (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];
const apd = (m, d) => [m[0] * d[0] + m[4] * d[1] + m[8] * d[2], m[1] * d[0] + m[5] * d[1] + m[9] * d[2], m[2] * d[0] + m[6] * d[1] + m[10] * d[2]];
const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
// FG body -> pit
const M0 = [0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1]; // columns: FG x -> pit Z, FG y -> pit X, FG z -> pit Y
// FG <offsets>: translate * Rz(heading) * Rx(roll) * Ry(pitch)  (OSG makeRotate(pitch,Y, roll,X, heading,Z), row vectors)
function offsetsMatrix(o) {
  if (!o) return I4();
  let m = tr(num(o, 'x-m'), num(o, 'y-m'), num(o, 'z-m'));
  m = mul(m, rot('z', num(o, 'heading-deg') * DEG));
  m = mul(m, rot('x', num(o, 'roll-deg') * DEG));
  m = mul(m, rot('y', num(o, 'pitch-deg') * DEG));
  return m;
}

// ------------------------------------------------------------------------------------------------------------ state
const acCache = new Map();
const loadAC = (f) => { if (!acCache.has(f)) acCache.set(f, parseAC(f)); return acCache.get(f); };
const instances = []; // { id, name, inst, geo: {matKey: {pos, nrm, uv}}, anims: [], effect }
const panels = [];
const missing = new Set();
const matDefs = new Map(); // key -> { tex, rgb, spec, shi, trans, emis, ds, glass, lm }
let instSeq = 0;

function findTexture(name, acDir) {
  if (!name) return null;
  const cands = [];
  const base = name.replace(/\\/g, '/');
  for (const d of [acDir, path.join(SRC, 'Models'), path.join(SRC, 'Models/Cockpit/Models'), path.join(SRC, 'Models/Textures')]) {
    cands.push(path.join(d, base));
    if (/\.(rgb|rgba|sgi)$/i.test(base)) cands.push(path.join(d, base.replace(/\.(rgb|rgba|sgi)$/i, '.png')));
  }
  for (const c of cands) if (fs.existsSync(c) && !/\.(rgb|rgba|sgi)$/i.test(c)) return path.resolve(c);
  missing.add(`texture ${name} (${path.relative(SRC, acDir)})`);
  return null;
}

// one AC3D object tree instance -> instances (geometry in pit frame)
function addAC(file, M, instName, effects, scope) {
  const ac = loadAC(file), dir = path.dirname(file);
  function walk(o, loc, groupPath) {
    const L = [loc[0] + o.loc[0], loc[1] + o.loc[1], loc[2] + o.loc[2]];
    const myIds = [];
    // FG axis objects (<axis><object-name>X.axis</object-name>: a 2-vertex line, A320 deck): pit-frame end points
    if (o.name && o.verts?.length >= 2 && /axis/i.test(o.name)) axisPts.set(o.name, (o.surfs[0]?.refs?.length >= 2 ? o.surfs[0].refs.slice(0, 2).map((r) => o.verts[r[0]]) : o.verts.slice(0, 2)).map((v) => ap(M, [v[0] + L[0], -(v[2] + L[2]), v[1] + L[1]])));
    if ((o.type === 'poly' || o.type === 'group') && o.surfs.length) { // (some exporters put the geometry on a group: An-225 speed / flap / fuel / rpm dials)
      const id = instSeq++;
      const it = { id, name: o.name, inst: instName, geo: {}, anims: [], chain: [o.name, ...groupPath, instName], file: path.relative(SRC, file).replace(/\\/g, '/') };
      const tex = findTexture(o.texture, dir);
      // vertices -> FG -> pit
      const P = o.verts.map((v) => ap(M, [v[0] + L[0], -(v[2] + L[2]), v[1] + L[1]]));
      // face normals
      const faces = [];
      for (const s of o.surfs) {
        const type = s.flags & 0xf;
        if (type !== 0 || s.refs.length < 3) continue;
        const r = s.refs;
        // Newell normal (robust for quads / n-gons)
        let n = [0, 0, 0];
        for (let k = 0; k < r.length; k++) { const a = P[r[k][0]], b = P[r[(k + 1) % r.length][0]]; n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]); }
        const area = Math.hypot(...n);
        if (area < 1e-14) continue;
        faces.push({ s, n: n.map((x) => x / area), area, smooth: !!(s.flags & 0x10), ds: !!(s.flags & 0x20) });
      }
      // smooth normals with the crease angle
      const vf = new Map();
      faces.forEach((f, fi) => { if (f.smooth) for (const rr of f.s.refs) { const k = rr[0]; if (!vf.has(k)) vf.set(k, []); vf.get(k).push(fi); } });
      const cosC = Math.cos(Math.min(o.crease || 61, 179.9) * DEG);
      for (const f of faces) {
        const mat = ac.mats[f.s.mat] || { rgb: [1, 1, 1], spec: [0.2, 0.2, 0.2], shi: 20, trans: 0, emis: [0, 0, 0] };
        const key = matKey(tex, mat, f.ds, effects.get(o.name) || effects.get(groupPath.find((g) => effects.has(g))) || null);
        const g = (it.geo[key] ??= { pos: [], nrm: [], uv: [] });
        const r = f.s.refs;
        const corner = (k) => {
          const vi = r[k][0];
          let n = f.n;
          if (f.smooth) {
            const s = [0, 0, 0];
            for (const fj of vf.get(vi)) { const o2 = faces[fj]; if (o2.n[0] * f.n[0] + o2.n[1] * f.n[1] + o2.n[2] * f.n[2] >= cosC) { s[0] += o2.n[0] * o2.area; s[1] += o2.n[1] * o2.area; s[2] += o2.n[2] * o2.area; } }
            n = norm(s);
          }
          g.pos.push(...P[vi]);
          g.nrm.push(...n);
          g.uv.push(r[k][1] * o.texrep[0] + o.texoff[0], 1 - (r[k][2] * o.texrep[1] + o.texoff[1]));
        };
        // triangles: fan for convex polygons, ear clipping for concave ones (OSG tessellates them; a fan fills
        // the hole of a frame drawn as one concave outline, e.g. the c172p window frames)
        for (const [a, b, c] of triangulate(r.map((q) => P[q[0]]), f.n)) { corner(a); corner(b); corner(c); }
      }
      if (Object.keys(it.geo).length) { instances.push(it); myIds.push(id); }
    }
    for (const k of o.kids) myIds.push(...walk(k, L, o.name ? [o.name, ...groupPath] : groupPath));
    if (o.name) (scope[o.name] ??= []).push(...myIds);
    return myIds;
  }
  const ids = [];
  for (const r of ac.roots) ids.push(...walk(r, [0, 0, 0], []));
  return ids;
}

// polygon (pit-frame points, Newell normal n) -> index triples
function triangulate(pts, n) {
  const N = pts.length;
  const fan = () => { const t = []; for (let k = 1; k < N - 1; k++) t.push([0, k, k + 1]); return t; };
  if (N <= 3) return fan();
  // project on the plane of the dominant normal axis, keeping the winding of the normal
  const ax = Math.abs(n[0]) > Math.abs(n[1]) ? (Math.abs(n[0]) > Math.abs(n[2]) ? 0 : 2) : Math.abs(n[1]) > Math.abs(n[2]) ? 1 : 2;
  const u = (ax + 1) % 3, w = (ax + 2) % 3, sg = n[ax] >= 0 ? 1 : -1;
  const p2 = pts.map((p) => [p[u], p[w] * sg]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  let convex = true;
  for (let i = 0; i < N && convex; i++) if (cross(p2[i], p2[(i + 1) % N], p2[(i + 2) % N]) < -1e-12) convex = false;
  if (convex) return fan();
  const idx = [...Array(N).keys()], tris = [];
  const inTri = (p, a, b, c) => cross(a, b, p) >= -1e-14 && cross(b, c, p) >= -1e-14 && cross(c, a, p) >= -1e-14;
  let guard = 0;
  while (idx.length > 3 && guard++ < N * N) {
    let cut = false;
    for (let i = 0; i < idx.length; i++) {
      const ia = idx[(i + idx.length - 1) % idx.length], ib = idx[i], ic = idx[(i + 1) % idx.length];
      const a = p2[ia], b = p2[ib], c = p2[ic];
      if (cross(a, b, c) <= 1e-14) continue; // reflex (or degenerate) corner
      let ok = true;
      for (const j of idx) if (j !== ia && j !== ib && j !== ic && inTri(p2[j], a, b, c) && !(p2[j][0] === a[0] && p2[j][1] === a[1]) && !(p2[j][0] === c[0] && p2[j][1] === c[1])) { ok = false; break; }
      if (!ok) continue;
      tris.push([ia, ib, ic]);
      idx.splice(i, 1);
      cut = true;
      break;
    }
    if (!cut) break;
  }
  if (idx.length === 3) tris.push([idx[0], idx[1], idx[2]]);
  else if (idx.length > 3) for (let k = 1; k < idx.length - 1; k++) tris.push([idx[0], idx[k], idx[k + 1]]);
  return tris;
}

function matKey(tex, m, ds, effect) {
  const glass = effect === 'glass';
  const rgb = m.rgb || [1, 1, 1];
  const emis = (m.emis || [0, 0, 0]).map((x) => (x >= 0.3 ? x : 0)); // FG adds small emission everywhere: ignore
  const rough = Math.max(0.25, Math.min(0.95, 1 - Math.sqrt(Math.max(0, (m.spec?.[0] ?? 0.2) * Math.min(1, (m.shi ?? 0) / 64))) * 0.8));
  const d = { tex, rgb: rgb.map((x) => +x.toFixed(3)), emis: emis.map((x) => +x.toFixed(2)), rough: +rough.toFixed(2), trans: +(m.trans || 0).toFixed(2), ds: ds || glass, glass, lm: !!tex && /c_baked\.png$/i.test(tex) };
  const key = JSON.stringify(d);
  if (!matDefs.has(key)) matDefs.set(key, d);
  return key;
}

// ------------------------------------------------------------------------------------------------- model XML walker
function jtree(e, params, props) {
  const out = { t: e.tag };
  if (e.attrs.alias) out.v = resolveAlias(e.attrs.alias, props);
  else if (e.kids.length) out.k = e.kids.map((k) => jtree(k, params, props));
  else out.v = e.text;
  return out;
}
function resolveAlias(alias, props) {
  const parts = alias.replace(/^(\.\.\/)+/, '/').split('/').filter(Boolean);
  let e = props;
  for (const p of parts) { e = kid(e, p); if (!e) return alias; }
  return e.text;
}
const propOf = (a, props) => { const p = kid(a, 'property'); return p ? (p.attrs.alias ? resolveAlias(p.attrs.alias, props) : p.text) : null; };

function animRecord(a, props, M) {
  const t = txt(a, 'type');
  const r = { t };
  const p = propOf(a, props);
  if (p) r.p = p.replace(/^\//, '');
  const ex = kid(a, 'expression');
  if (ex) r.expr = jtree(ex, null, props);
  const cond = kid(a, 'condition');
  if (cond) r.cond = jtree(cond, null, props);
  if (kid(a, 'factor')) r.f = num(a, 'factor', 1);
  // FlightGear reads the limits of a rotation only as min-deg / max-deg and of a shift only as min-m / max-m (a plain <min> does nothing there)
  const unit = t === 'rotate' || t === 'spin' ? ['-deg'] : t === 'translate' ? ['-m'] : ['-deg', '-m', ''];
  for (const k of ['offset-deg', 'offset-m', 'offset']) if (kid(a, k)) r.o = num(a, k);
  for (const u of unit) { if (kid(a, 'min' + u)) r.min = num(a, 'min' + u); if (kid(a, 'max' + u)) r.max = num(a, 'max' + u); }
  if (kid(a, 'step')) r.step = num(a, 'step');
  if (kid(a, 'scroll')) r.scroll = num(a, 'scroll');
  const ip = kid(a, 'interpolation');
  if (ip) r.interp = kids(ip, 'entry').map((e) => [num(e, 'ind'), num(e, 'dep')]);
  const ax = kid(a, 'axis');
  if (t === 'textranslate') {
    if (ax) r.a = [num(ax, 'x'), num(ax, 'y')];
  } else if (t === 'texrotate') { // texture-space centre (FG v up) and the z sign of the axis
    const ce = kid(a, 'center');
    r.tc = [ce ? num(ce, 'x') : 0.5, ce ? num(ce, 'y') : 0.5];
    r.az = ax ? Math.sign(num(ax, 'z') || 1) : 1;
  } else if (ax || kid(a, 'center')) {
    let c = [0, 0, 0], d = [0, 0, 1];
    const ce = kid(a, 'center');
    if (ce) c = [num(ce, 'x-m'), num(ce, 'y-m'), num(ce, 'z-m')];
    if (ax && kid(ax, 'x1-m')) {
      const p1 = [num(ax, 'x1-m'), num(ax, 'y1-m'), num(ax, 'z1-m')], p2 = [num(ax, 'x2-m'), num(ax, 'y2-m'), num(ax, 'z2-m')];
      c = p1.map((v, k) => (v + p2[k]) / 2);
      d = p2.map((v, k) => v - p1[k]);
    } else if (ax) d = [num(ax, 'x'), num(ax, 'y'), num(ax, 'z')];
    r.c = ap(M, c).map((v) => +v.toFixed(5));
    r.a = norm(apd(M, d)).map((v) => +v.toFixed(5));
    const axo = ax && kid(ax, 'object-name')?.text;
    if (axo && axisPts.has(axo)) { // axis from a line object (already in the pit frame); <center> still wins if given
      let [p1, p2] = axisPts.get(axo); if (/^(1|true)?$/.test((kid(ax, 'swap-axis-direction')?.text ?? 'false').trim())) [p1, p2] = [p2, p1]; // (direction = order of the line, not of the vertex list)
      if (!ce) r.c = p1.map((v, k) => +((v + p2[k]) / 2).toFixed(5));
      r.a = norm(p2.map((v, k) => v - p1[k])).map((v) => +v.toFixed(5));
    } else if (axo) missing.add(`axis object ${axo}`);
  }
  if (t === 'locked-track') { // FG SGTrackToAnimation (A320 gear side stays / drag struts / torque links): pit-frame data
    const v3 = (k) => { const e = kid(a, k); return e ? [num(e, 'x'), num(e, 'y'), num(e, 'z')] : null; };
    const p3 = (k) => { const e = kid(a, k); return e ? ap(M, [num(e, 'x-m'), num(e, 'y-m'), num(e, 'z-m')]).map((v) => +v.toFixed(5)) : null; };
    r.lock = norm(apd(M, v3('lock-axis') || [0, 1, 0])).map((v) => +v.toFixed(5));
    if (v3('track-axis')) r.track = apd(M, v3('track-axis')).map((v) => +v.toFixed(5));
    r.tgt = txt(a, 'target-name') || undefined;
    r.ltc = p3('target-center') || [0, 0, 0];
    r.slave = txt(a, 'slave-name') || undefined;
    if (r.slave) r.sc = p3('slave-center');
    r.id = ++ltSeq;
  }
  if (t === 'material') {
    const em = kid(a, 'emission');
    if (em) { r.em = [num(em, 'red'), num(em, 'green'), num(em, 'blue')]; const fp = kid(em, 'factor-prop'); if (fp) r.emp = fp.text; }
  }
  if (t === 'pick' || t === 'knob' || t === 'slider') {
    const bind = (b) => ({ cmd: txt(b, 'command'), p: (kid(b, 'property')?.attrs.alias ? resolveAlias(kid(b, 'property').attrs.alias, props) : txt(b, 'property')) || undefined, step: kid(b, 'step') ? num(b, 'step') : undefined, f: kid(b, 'factor') ? num(b, 'factor') : undefined, v: kid(b, 'value') ? txt(b, 'value') : undefined, min: kid(b, 'min') ? num(b, 'min') : undefined, max: kid(b, 'max') ? num(b, 'max') : undefined, wrap: kid(b, 'wrap') ? txt(b, 'wrap') : undefined, vs: kids(b, 'value').length > 1 ? kids(b, 'value').map((x) => x.text) : undefined, script: txt(b, 'script') ? txt(b, 'script').slice(0, 120) : undefined });
    r.act = kids(a, 'action').map((ac) => ({ name: txt(ac, 'name'), btn: txt(ac, 'button'), b: kids(ac, 'binding').map(bind) }));
    // FG <knob>: <increase> / <decrease> binding sets (747-400 gear lever, APU selector, demand pumps): btn 'inc' / 'dec'
    for (const k of ['increase', 'decrease']) { const e = kid(a, k); if (e) r.act.push({ name: k, btn: k === 'increase' ? 'inc' : 'dec', b: kids(e, 'binding').map(bind) }); }
    const hv = kid(a, 'hovered');
    if (hv) r.hover = txt(kid(hv, 'binding'), 'tooltip-id') || undefined;
  }
  return r;
}

function walkXML(file, Mparent, ov, instName, depth = 0, skipOffsets = false) {
  if (!fs.existsSync(file)) { missing.add(`xml ${path.relative(SRC, file)}`); return []; }
  let props = parseXML(fs.readFileSync(file, 'latin1'));
  if (ov) props = overlay(props, ov);
  const dir = path.dirname(file);
  const M = skipOffsets ? Mparent : mul(Mparent, offsetsMatrix(kid(props, 'offsets')));
  const scope = {}; // object / group name -> instance ids
  const effects = new Map();
  for (const ef of kids(props, 'effect')) {
    const inh = txt(ef, 'inherits-from');
    const k = /glass/i.test(inh) ? 'glass' : /flash/i.test(inh) ? 'flash' : /interior|panel/i.test(inh) ? 'interior' : 'other';
    for (const on of kids(ef, 'object-name')) effects.set(on.text, k);
  }
  const all = [];
  const mp = txt(props, 'path');
  if (mp) {
    const acf = resolvePath(mp, dir, SRC);
    if (fs.existsSync(acf) && /\.ac$/i.test(acf)) all.push(...addAC(acf, M, instName, effects, scope));
    else missing.add(`ac ${mp} (${path.relative(SRC, file)})`);
  }
  for (const sm of kids(props, 'model')) {
    const sp = txt(sm, 'path');
    if (!sp) continue;
    const name = txt(sm, 'name') || path.basename(sp, path.extname(sp));
    const sub = resolvePath(sp, dir, SRC);
    const Ms = mul(M, offsetsMatrix(kid(sm, 'offsets')));
    let ids = [];
    if (/\.xml$/i.test(sub)) {
      ids = walkXML(sub, Ms, kid(sm, 'overlay'), name, depth + 1);
      // FG resolves <object-name> over the whole sub-tree: the parent XML may animate objects of its sub-models
      // (c172p.xml moves the panel's Throttle / Mixture) -> nested names join this scope (--nested-scope)
      if (NESTED && ids.scope) for (const [k, v] of Object.entries(ids.scope)) if (k !== name) (scope[k] ??= []).push(...v);
    }
    else if (/\.ac$/i.test(sub) && fs.existsSync(sub)) ids = addAC(sub, Ms, name, new Map(), {});
    else missing.add(`model ${sp}`);
    (scope[name] ??= []).push(...ids);
    if (FGTREE) for (const id of ids) instances.find((i) => i.id === id)?.chain.push(name);
    all.push(...ids);
  }
  for (const pn of kids(props, 'panel')) {
    const corner = (k) => { const e = kid(pn, k); return e ? ap(M, [num(e, 'x-m'), num(e, 'y-m'), num(e, 'z-m')]).map((v) => +v.toFixed(4)) : null; };
    panels.push({ path: txt(pn, 'path').replace(/^Aircraft\/Concorde\//, ''), bl: corner('bottom-left'), br: corner('bottom-right'), tl: corner('top-left') });
  }
  // animations (document order; untyped animations with a <name> only define groups)
  const byId = new Map(instances.map((i) => [i.id, i]));
  for (const a of kids(props, 'animation')) {
    const objs = kids(a, 'object-name').map((o) => o.text);
    const ids = [...new Set(objs.flatMap((o) => scope[o] || []))];
    const t = txt(a, 'type');
    const nm = txt(a, 'name');
    if (nm) (scope[nm] ??= []).push(...ids);
    // FG scene graph: the transform (and the group name) go directly above each named node
    const fgInsert = (rec) => {
      if (!FGTREE) return;
      for (const id of ids) {
        const ch = byId.get(id)?.chain;
        if (!ch) continue;
        const at = [];
        ch.forEach((e, k) => { if (typeof e === 'string' && objs.includes(e)) at.push(k); });
        // --fgonce: FG installs an animation on the outermost matching node only (it does not descend into a matched
        // node), so an object wrapped by a same-named animation group (A320 <name>FlapL1</name>) gets it once
        if (FGONCE && at.length > 1) at.splice(0, at.length - 1);
        for (const k of at.reverse()) ch.splice(k + 1, 0, ...(rec ? [rec] : []), ...(nm ? [nm] : []));
      }
    };
    // static <scale> (overlay "constants/zero" + x/y/z-offset: helijah's instrument sizing) -> baked into the geometry
    // (FG: animation[0] = innermost, so the later rotate / translate centres stay unscaled, as here)
    if (t === 'scale' && !kid(a, 'expression') && (!propOf(a, props) || /constants\/zero/.test(propOf(a, props)))) {
      const sc = num(a, 'x-offset', 1);
      const ce = kid(a, 'center');
      const c = ap(M, ce ? [num(ce, 'x-m'), num(ce, 'y-m'), num(ce, 'z-m')] : [0, 0, 0]);
      for (const id of ids) {
        const it = byId.get(id);
        if (!it || it.scaled) continue;
        it.scaled = true;
        for (const g of Object.values(it.geo)) for (let k = 0; k < g.pos.length; k += 3) for (let j = 0; j < 3; j++) g.pos[k + j] = c[j] + sc * (g.pos[k + j] - c[j]);
      }
      continue;
    }
    if (!t || t === 'range' || t === 'noshadow' || t === 'shader' || t === 'light' || t === 'enable-hot' || t === 'billboard' || t === 'flash' || t === 'dist-scale') { fgInsert(null); continue; }
    const rec = animRecord(a, props, M);
    rec.objs = objs;
    for (const id of ids) byId.get(id)?.anims.push(rec);
    fgInsert(rec);
    // locked-track slave: its own transform directly above the slave node (FG createAnimationGroup)
    if (t === 'locked-track' && rec.slave) {
      const srec = { t: 'lt-slave', id: rec.id };
      for (const it of instances) {
        if (!it.chain.includes(rec.slave)) continue; // the slave node and its whole AC sub-tree
        it.anims.push(srec);
        if (FGTREE) { const k = it.chain.indexOf(rec.slave); it.chain.splice(k < 0 ? 0 : k + 1, 0, srec); }
      }
    }
  }
  all.scope = scope;
  return all;
}

// ------------------------------------------------------------------------------------------------------------- run
if (ENTRY) walkXML(path.join(SRC, ENTRY), M0, null, 'interior', 0);
// 1. the flight-deck shell objects of concorde.ac (same FG frame: both are placed at x + 31.3 in FlightGear)
else {
  const acf = path.join(SRC, 'Models/concorde.ac');
  const ac = loadAC(acf);
  const KEEP = new Set(['Cockpit', 'Cockpit.002', 'Cockpit.003', 'ConsoleForward.001', 'Lantern', 'Tablet_dummy', 'Front_1', 'Side']);
  const keepRoots = [];
  const find = (o) => { if (KEEP.has(o.name)) keepRoots.push(o); else o.kids.forEach(find); };
  ac.roots.forEach(find);
  const saved = ac.roots;
  ac.roots = keepRoots.map((o) => ({ ...o, kids: [] }));
  const M = M0;
  addAC(acf, M, 'shell', new Map([['Cockpit', 'interior'], ['Front_1', 'glass'], ['Side', 'glass']]), {});
  ac.roots = saved;
}
// 2. the interior model (its own <offsets> x 31.3 is the same shift as concorde.ac's -> dropped)
if (!ENTRY) {
  walkXML(path.join(SRC, 'Models/Concorde_interior.xml'), M0, null, 'interior', 0, true);
}

if (DROP) for (let i = instances.length - 1; i >= 0; i--) if (DROP.test(`${instances[i].inst}|${instances[i].name}`)) instances.splice(i, 1);
// --keepbox x0,y0,z0,x1,y1,z1 (pit frame): keep only the objects whose centre lies inside (An-225: the main panel /
// pedestal; the FG engineer / ramp / overhead instruments are left out), --dropinfo lists what was cut
const KEEPBOX = arg('--keepbox', null) ? arg('--keepbox', null).split(',').map(Number) : null;
if (KEEPBOX) {
  const cut = new Map();
  for (let i = instances.length - 1; i >= 0; i--) {
    const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
    for (const g of Object.values(instances[i].geo)) for (let k = 0; k < g.pos.length; k += 3) for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], g.pos[k + a]); mx[a] = Math.max(mx[a], g.pos[k + a]); }
    if (mn[0] > mx[0]) continue;
    const c = mn.map((v, a) => (v + mx[a]) / 2);
    if (c.some((v, a) => v < KEEPBOX[a] || v > KEEPBOX[a + 3])) { cut.set(instances[i].inst, (cut.get(instances[i].inst) || 0) + 1); instances.splice(i, 1); }
  }
  if (process.argv.includes('--dropinfo')) console.log('keepbox cut:', [...cut].map(([k, n]) => `${k}(${n})`).join(' '));
}
// --clip "<regex>:<axis><|><value>[;...]" ("inst|object", pit axis x / y / z): keep only the triangles of the matching
// objects whose centroid passes (737: the nose of the FG fuselage as the flight-deck walls, --clip "shell\|fuselage:z<3.3")
for (const spec of (arg('--clip', '') || '').split(';').filter(Boolean)) {
  const m = spec.match(/^(.*):([xyz])([<>])(-?[\d.]+)$/);
  if (!m) { console.log('bad --clip', spec); continue; }
  const re = new RegExp(m[1]), ax = 'xyz'.indexOf(m[2]), lt = m[3] === '<', v = +m[4];
  for (const it of instances) {
    if (!re.test(`${it.inst}|${it.name}`)) continue;
    for (const g of Object.values(it.geo)) {
      const pos = [], nrm = [], uv = [];
      for (let t = 0; t < g.pos.length; t += 9) {
        const c = (g.pos[t + ax] + g.pos[t + 3 + ax] + g.pos[t + 6 + ax]) / 3;
        if (lt ? c >= v : c <= v) continue;
        pos.push(...g.pos.slice(t, t + 9)); nrm.push(...g.nrm.slice(t, t + 9)); uv.push(...g.uv.slice((t / 9) * 6, (t / 9) * 6 + 6));
      }
      g.pos = pos; g.nrm = nrm; g.uv = uv;
    }
    for (const k of Object.keys(it.geo)) if (!it.geo[k].pos.length) delete it.geo[k];
  }
  for (let i = instances.length - 1; i >= 0; i--) if (!Object.keys(instances[i].geo).length) instances.splice(i, 1);
}
if (FGTREE) for (const it of instances) if (it.anims.length) it.anims = it.chain.filter((e) => typeof e === 'object');
// --separate <regex> ("inst|object"): static objects kept as their own named node (an empty "keep" record) so the
// aircraft module can find them (C-17: the MFD screen faces get the live displays, the deck shell is edited)
const SEPARATE = arg('--separate', null) ? new RegExp(arg('--separate', null)) : null;
if (SEPARATE) for (const it of instances) if (!it.anims.length && SEPARATE.test(`${it.inst}|${it.name}`)) it.anims.push({ t: 'keep' });
const tris = instances.reduce((s, i) => s + Object.values(i.geo).reduce((a, g) => a + g.pos.length / 9, 0), 0);
const animated = instances.filter((i) => i.anims.length);
console.log(`objects ${instances.length} (animated ${animated.length}), tris ${tris | 0}, materials ${matDefs.size}, panels ${panels.length}`);
if (missing.size) console.log('missing:\n  ' + [...missing].slice(0, 60).join('\n  '));
if (DUMP) {
  const bb = (it) => { const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]; for (const g of Object.values(it.geo)) for (let k = 0; k < g.pos.length; k += 3) for (let j = 0; j < 3; j++) { mn[j] = Math.min(mn[j], g.pos[k + j]); mx[j] = Math.max(mx[j], g.pos[k + j]); } return [mn, mx]; };
  for (const it of instances) { const [mn, mx] = bb(it); console.log(it.inst.padEnd(28), it.name.padEnd(24), it.anims.map((a) => a.t + ':' + (a.p || (a.expr ? 'expr' : ''))).join(' ').slice(0, 90), 'X', mn[0].toFixed(2), mx[0].toFixed(2), 'Y', mn[1].toFixed(2), mx[1].toFixed(2), 'Z', mn[2].toFixed(2), mx[2].toFixed(2)); }
  process.exit(0);
}

// ------------------------------------------------------------------------------------------------------- textures
// sRGB (AC3D colours are display values) -> linear for glTF factors / vertex colours
const lin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
// scrolling textures (textranslate drums / tapes) keep their own material
for (const it of instances) {
  if (!it.anims.some((a) => a.t === 'textranslate' || a.t === 'texrotate')) continue;
  const g2 = {};
  for (const [k, g] of Object.entries(it.geo)) { const k2 = k + '|scroll'; if (!matDefs.has(k2)) matDefs.set(k2, { ...matDefs.get(k), scroll: true }); g2[k2] = g; }
  it.geo = g2;
}
const doc = new Document();
const buf = doc.createBuffer();
const texCache = new Map();
let usedWebp = false;
async function texture(file, kind = 'base') {
  const key = file + kind;
  if (texCache.has(key)) return texCache.get(key);
  let img = sharp(file);
  const meta = await img.metadata();
  let alpha = false;
  if (meta.hasAlpha) {
    const st = await sharp(file).extractChannel(3).stats();
    alpha = st.channels[0].min < 250 && !OPAQUE?.test(path.basename(file));
  }
  if (FORCEALPHA?.test(path.basename(file))) alpha = true; // --alpha <regex>: cut-out textures the stats test misses
  const big = /c_baked/i.test(file);
  const keepRes = NOATLAS?.test(path.basename(file)); // big unique skins (--noatlas): own texture, up to 2048 px
  const maxS = big ? (kind === 'lm' ? 2048 : 4096) : keepRes && BIGTEX?.test(path.basename(file)) ? 4096 : keepRes || kind === 'normal' ? 2048 : 1024;
  if (Math.max(meta.width, meta.height) > maxS) img = img.resize({ width: Math.min(meta.width, maxS), height: Math.min(meta.height, maxS), fit: 'fill' });
  let data, mime;
  if (big) alpha = false; // the baked shell is opaque (its alpha channel is unused by FG)
  if (kind === 'normal') alpha = false; // (FG keeps a height / gloss channel in the normal map's alpha)
  if (!alpha || kind === 'lm') { data = await img.removeAlpha().jpeg({ quality: big ? 88 : 92, chromaSubsampling: big ? '4:2:0' : '4:4:4' }).toBuffer(); mime = 'image/jpeg'; }
  else if (keepRes) { data = await img.webp({ quality: 92, alphaQuality: 100, effort: 5 }).toBuffer(); mime = 'image/webp'; usedWebp = true; } // big cut-out skins
  else { data = await img.png({ compressionLevel: 9 }).toBuffer(); mime = 'image/png'; }
  const t = doc.createTexture(path.basename(file)).setImage(data).setMimeType(mime);
  const r = { t, alpha, meta };
  texCache.set(key, r);
  return r;
}

// ---- atlas: every non-tiling instrument texture + the plain colours -> a few 4096 pages (one set per alpha class);
// the material colour moves to COLOR_0 so all those objects share a handful of materials (draw calls)
const uvRange = new Map(); // matKey -> [umin, vmin, umax, vmax]
for (const it of instances) for (const [k, g] of Object.entries(it.geo)) {
  const r = uvRange.get(k) || [1e9, 1e9, -1e9, -1e9];
  for (let i = 0; i < g.uv.length; i += 2) { r[0] = Math.min(r[0], g.uv[i]); r[1] = Math.min(r[1], g.uv[i + 1]); r[2] = Math.max(r[2], g.uv[i]); r[3] = Math.max(r[3], g.uv[i + 1]); }
  uvRange.set(k, r);
}
const PAGE = 4096, PAD = 8;
const atlasTex = new Map(); // tex file -> { alpha, w, h, page, x, y }
const plainKey = (d) => !d.tex && !d.glass && d.trans <= 0.05 && !d.emis.some((x) => x > 0);
const atlasOK = (k, d) => {
  if (!d.tex || d.glass || d.lm || d.scroll || d.trans > 0.05 || d.emis.some((x) => x > 0)) return false;
  if (NOATLAS?.test(path.basename(d.tex))) return false;
  const r = uvRange.get(k);
  return !r || (r[0] >= -0.002 && r[1] >= -0.002 && r[2] <= 1.002 && r[3] <= 1.002);
};
for (const [k, d] of matDefs) {
  if (!atlasOK(k, d) || atlasTex.has(d.tex)) continue;
  const meta = await sharp(d.tex).metadata();
  let alpha = false;
  if (meta.hasAlpha) alpha = (await sharp(d.tex).extractChannel(3).stats()).channels[0].min < 250 && !OPAQUE?.test(path.basename(d.tex));
  const sc = Math.min(1, 1024 / Math.max(meta.width, meta.height));
  atlasTex.set(d.tex, { alpha, w: Math.max(4, Math.round(meta.width * sc)), h: Math.max(4, Math.round(meta.height * sc)) });
}
atlasTex.set('#white', { alpha: false, w: 16, h: 16 }); // the plain colours (opaque class)
const pages = [];
function place(t) {
  const W = t.w + 2 * PAD, H = t.h + 2 * PAD;
  for (const pg of pages.filter((p) => p.alpha === t.alpha)) {
    for (const sh of pg.shelves) if (H <= sh.h && sh.x + W <= PAGE) { t.x = sh.x + PAD; t.y = sh.y + PAD; sh.x += W; pg.items.push(t); return pg; }
    const top = pg.shelves.reduce((a, s) => Math.max(a, s.y + s.h), 0);
    if (top + H <= PAGE) { pg.shelves.push({ y: top, h: H, x: W }); t.x = PAD; t.y = top + PAD; pg.items.push(t); return pg; }
  }
  const pg = { alpha: t.alpha, shelves: [{ y: 0, h: H, x: W }], items: [t], idx: pages.length };
  t.x = PAD; t.y = PAD;
  pages.push(pg);
  return pg;
}
for (const [f, t] of [...atlasTex].sort((a, b) => b[1].h - a[1].h)) { t.file = f; t.page = place(t); }
for (const pg of pages) {
  const used = pg.shelves.reduce((a, s) => Math.max(a, s.y + s.h), 0);
  pg.H = Math.min(PAGE, 1 << Math.ceil(Math.log2(Math.max(used, 64))));
  const comps = [];
  for (const t of pg.items) {
    const im = t.file === '#white' ? sharp({ create: { width: t.w, height: t.h, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } } }) : sharp(t.file).ensureAlpha().resize(t.w, t.h, { fit: 'fill' });
    const b0 = await im.png().toBuffer();
    const b = await sharp(b0).extend({ top: PAD, bottom: PAD, left: PAD, right: PAD, extendWith: 'copy' }).png().toBuffer();
    comps.push({ input: b, left: t.x - PAD, top: t.y - PAD });
  }
  const raw = await sharp({ create: { width: PAGE, height: pg.H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: pg.alpha ? 0 : 1 } } }).composite(comps).png().toBuffer();
  const data = pg.alpha ? await sharp(raw).webp({ quality: 92, alphaQuality: 100, effort: 5 }).toBuffer() : await sharp(raw).removeAlpha().jpeg({ quality: 90, chromaSubsampling: '4:4:4' }).toBuffer();
  pg.tex = doc.createTexture(`atlas${pg.idx}${pg.alpha ? 'a' : ''}`).setImage(data).setMimeType(pg.alpha ? 'image/webp' : 'image/jpeg');
  console.log(`atlas page ${pg.idx} ${pg.alpha ? 'alpha' : 'opaque'} ${PAGE}x${pg.H}: ${pg.items.length} textures, ${(data.length / 1048576).toFixed(1)} MB`);
}
if (pages.some((p) => p.alpha) || usedWebp) { const { EXTTextureWebP } = await import('@gltf-transform/extensions'); doc.createExtension(EXTTextureWebP).setRequired(false); }

// final material per matKey: { mat, uv: (u, v) -> [u', v'] | null, col: linear rgb | null, key }
const finals = new Map();
const atlasMats = new Map();
const lmFile = path.join(SRC, 'Models/c_baked_lm_final.png');
for (const [key, d] of matDefs) {
  if (atlasOK(key, d) || plainKey(d)) {
    const t = atlasTex.get(d.tex || '#white'), pg = t.page;
    const mk = `${pg.idx}|${d.ds}`;
    let m = atlasMats.get(mk);
    if (!m) {
      m = doc.createMaterial(`atlas${pg.idx}${pg.alpha ? 'a' : ''}${d.ds ? '_ds' : ''}`).setBaseColorTexture(pg.tex).setRoughnessFactor(0.55).setMetallicFactor(0).setDoubleSided(!!d.ds);
      m.setAlphaMode(pg.alpha ? 'MASK' : 'OPAQUE');
      if (pg.alpha) m.setAlphaCutoff(0.4);
      m.setExtras({ atlas: true });
      atlasMats.set(mk, m);
    }
    const H = pg.H;
    const uv = d.tex ? (u, v) => [(t.x + u * t.w) / PAGE, (t.y + v * t.h) / H] : () => [(t.x + t.w / 2) / PAGE, (t.y + t.h / 2) / H];
    finals.set(key, { mat: m, uv, col: d.rgb.map(lin), key: mk });
    continue;
  }
  const m = doc.createMaterial(`${d.tex ? path.basename(d.tex, path.extname(d.tex)) : 'col'}${d.glass ? '_glass' : ''}${d.scroll ? '_scroll' : ''}`);
  m.setBaseColorFactor([...d.rgb.map(lin), d.glass ? Math.max(0.12, 1 - Math.max(d.trans, 0.85)) : 1 - d.trans]);
  m.setRoughnessFactor(d.glass ? 0.05 : d.rough).setMetallicFactor(0);
  m.setDoubleSided(!!d.ds);
  if (d.emis.some((x) => x > 0)) m.setEmissiveFactor(d.emis.map(lin));
  let mode = 'OPAQUE';
  if (d.tex) { const t = await texture(d.tex); m.setBaseColorTexture(t.t); if (t.alpha) mode = 'MASK'; }
  // --normals a.png=a-normal.png,...: FG effect normal maps (OpenGL convention, like glTF) on the skins
  const nf = d.tex && NORMALS[path.basename(d.tex).toLowerCase()];
  if (nf && fs.existsSync(path.join(path.dirname(d.tex), nf))) m.setNormalTexture((await texture(path.join(path.dirname(d.tex), nf), 'normal')).t);
  if (d.glass || d.trans > 0.05) mode = 'BLEND';
  m.setAlphaMode(mode);
  if (mode === 'MASK') m.setAlphaCutoff(0.4);
  if (d.lm) { const lt = await texture(lmFile, 'lm'); m.setEmissiveTexture(lt.t).setEmissiveFactor([0, 0, 0]); m.setExtras({ fgLightmap: true }); }
  finals.set(key, { mat: m, uv: null, col: null, key: 'own|' + key });
}

if (usedWebp && !doc.getRoot().listExtensionsUsed().some((e) => e.extensionName === 'EXT_texture_webp')) { const { EXTTextureWebP } = await import('@gltf-transform/extensions'); doc.createExtension(EXTTextureWebP).setRequired(false); }

// ------------------------------------------------------------------------------------------------------- geometry
function gather(list, into = new Map()) {
  for (const [k, g] of list) {
    const f = finals.get(k);
    const o = into.get(f.key) || into.set(f.key, { mat: f.mat, pos: [], nrm: [], uv: [], col: f.col ? [] : null }).get(f.key);
    for (const v of g.pos) o.pos.push(v);
    for (const v of g.nrm) o.nrm.push(v);
    for (let i = 0; i < g.uv.length; i += 2) { const [u, v] = f.uv ? f.uv(g.uv[i], g.uv[i + 1]) : [g.uv[i], g.uv[i + 1]]; o.uv.push(u, v); }
    if (o.col) for (let i = 0; i < g.pos.length / 3; i++) o.col.push(f.col[0], f.col[1], f.col[2]);
  }
  return into;
}
function prim(g) {
  const n = g.pos.length / 3;
  const p = doc.createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(g.pos)).setBuffer(buf))
    .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(g.nrm)).setBuffer(buf))
    .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(g.uv)).setBuffer(buf))
    .setMaterial(g.mat);
  if (g.col) p.setAttribute('COLOR_0', doc.createAccessor().setType('VEC3').setArray(new Float32Array(g.col)).setBuffer(buf));
  const idx = n > 65535 ? new Uint32Array(n) : new Uint16Array(n);
  for (let i = 0; i < n; i++) idx[i] = i;
  p.setIndices(doc.createAccessor().setType('SCALAR').setArray(idx).setBuffer(buf));
  return p;
}
const scene = doc.createScene('concorde_pit');
const stat = new Map();
for (const it of instances) if (!it.anims.length) gather(Object.entries(it.geo), stat);
const sm = doc.createMesh('static');
for (const g of stat.values()) sm.addPrimitive(prim(g));
scene.addChild(doc.createNode('static').setMesh(sm));
const animRoot = doc.createNode('animated');
scene.addChild(animRoot);
for (const it of animated) {
  const me = doc.createMesh(it.name);
  for (const g of gather(Object.entries(it.geo)).values()) me.addPrimitive(prim(g));
  animRoot.addChild(doc.createNode(`${it.inst}|${it.name}`).setMesh(me).setExtras({ inst: it.inst, obj: it.name, fg: it.anims }));
}
scene.setExtras({ panels, frame: ENTRY ? `pit = (FG y, FG z, FG x) in the ${ENTRY} frame` : 'pit = (FG y, FG z, FG x) in the concorde.ac frame (nose tip Z -31.28)', license: LICENSE });

const { weld, dedup, prune } = await import('@gltf-transform/functions');
await doc.transform(prune(), dedup(), weld());
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
await io.write(OUT, doc);
console.log(`wrote ${path.relative(ROOT, OUT)} ${(fs.statSync(OUT).size / 1048576).toFixed(1)} MB, static prims ${stat.size}, animated nodes ${animated.length}, materials ${doc.getRoot().listMaterials().length}`);
