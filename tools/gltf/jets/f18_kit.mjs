// Tools for the office of the F/A-18C (f18_pit.mjs): the reduced parts of the OpenHornet reference cockpit (f18_oh.mjs), the real lettering of
// its panels (hornet-vr-trainer, https://github.com/bpdbdc/hornet-vr-trainer), both CC BY-NC-SA 4.0, on the modelling kit (kit.mjs).
// Everything in the model frame of the outside model: x right, y up, z aft, metres.
import fs from 'node:fs';
import * as THREE from '../../../vendor/three/build/three.module.js';
import { Kit, Face, box, circle, smooth, move, solid, RAD } from './kit.mjs';

const DIR = '_dbg/f18/oh/'; export const OFF = [0, 1.13, -3.48];
export const sub = (a, b) => a.map((x, i) => x - b[i]), add = (a, b, k = 1) => a.map((x, i) => x + b[i] * k), dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0), len = (a) => Math.hypot(...a), nrm = (a) => { const l = len(a) || 1; return a.map((x) => x / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], lerp = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
export const PARTS = JSON.parse(fs.readFileSync(DIR + 'pit.json', 'utf8')), META = JSON.parse(fs.readFileSync('_dbg/f18/web/cockpit_meta.json', 'utf8'));
const BIN = fs.readFileSync(DIR + 'pit.bin'), byI = new Map(PARTS.map((p) => [p.i, p]));
for (const p of PARTS) p.mid = p.lo.map((x, k) => (x + p.hi[k]) / 2);
export const part = (i) => byI.get(i);
// triangles of a part: { v: three points, m: normal, l: size }
export function tris(p) {
  const P = new Float32Array(BIN.buffer, BIN.byteOffset + p.p, p.n * 3), I = new Uint32Array(BIN.buffer, BIN.byteOffset + p.x, p.t * 3), T = [];
  for (let t = 0; t < I.length; t += 3) { const v = [0, 1, 2].map((k) => [P[I[t + k] * 3], P[I[t + k] * 3 + 1], P[I[t + k] * 3 + 2]]), m = cross(sub(v[1], v[0]), sub(v[2], v[0])), l = len(m); if (l < 1e-13) continue; T.push({ v, m: m.map((x) => x / l), l }); } return T;
}
export const geo = (p, crease = 32) => smooth(tris(p), crease, 1e5);
// other meshes with an index (files of single parts: _dbg/f18/oh/mf.json by _dbg/f18/mf.py), M: matrix to the model frame
let MF = null; export function extra(name, M, crease = 40) {
  MF ||= { j: JSON.parse(fs.readFileSync(DIR + 'mf.json', 'utf8')), b: fs.readFileSync(DIR + 'mf.bin') }; const e = MF.j.find((x) => x.file.includes(name)); if (!e) throw new Error('no part ' + name);
  const P = new Float32Array(MF.b.buffer.slice(MF.b.byteOffset + e.p, MF.b.byteOffset + e.p + e.n * 12)), I = new Uint32Array(MF.b.buffer.slice(MF.b.byteOffset + e.x, MF.b.byteOffset + e.x + e.t * 12)); return { P, I, M, crease };
}

// free rectangles of the picture: every new piece goes where the least is wasted
class Room {
  constructor(w, h) { this.free = [[0, 0, w, h]]; }
  take(w, h) {
    let best = null; for (const [x, y, W, H] of this.free) if (w <= W && h <= H) { const s = Math.min(W - w, H - h), l = Math.max(W - w, H - h); if (!best || s < best[2] || (s === best[2] && l < best[3])) best = [x, y, s, l]; } if (!best) return null; const [bx, by] = best, out = [];
    for (const [x, y, W, H] of this.free) { if (bx >= x + W || bx + w <= x || by >= y + H || by + h <= y) { out.push([x, y, W, H]); continue; } if (bx > x) out.push([x, y, bx - x, H]); if (bx + w < x + W) out.push([bx + w, y, x + W - bx - w, H]); if (by > y) out.push([x, y, W, by - y]); if (by + h < y + H) out.push([x, by + h, W, y + H - by - h]); }
    this.free = out.filter((a, i) => a[2] > 2 && a[3] > 2 && !out.some((b, k) => k !== i && a[0] >= b[0] && a[1] >= b[1] && a[0] + a[2] <= b[0] + b[2] && a[1] + a[3] <= b[1] + b[3] && (k < i || a.some((q, n) => q !== b[n])))); return [bx, by];
  }
}

// paints (sRGB): dark gull grey of the tub, black panels as in the lettering pictures
export const PAINT = { gull: '#6c7276', floor: '#26292b', panel: '#222528', bezel: '#1b1d1f', rubber: '#141516', steel: '#9da2a5', dark: '#3c4043', red: '#9a2018', yellow: '#d2a51c', white: '#dadbd2', tip: '#c9cac0', screw: '#4a4f52', pad: '#101112' };
// the trainer keeps the lettering pictures upright in a frame of their own; [degrees, right, up] of that frame on the real plate, found by the plate's outline
const FIT = { SPIN: [8.65, 2.97, -7.92], 'MASTER ARM': [3.6, 1.41, -2.05], UFC: [0, 0, 15.42], 'HUD PANEL': [0, 0, 1.03], IFEI: [0.21, -3.78, -4.3], 'HUD VIDEO': [-0.75, -0.16, 1.08], 'DISP-EMC': [-11.36, -12.07, 15.71], 'RWR CONTROL': [-0.84, -0.33, 0.95], 'JETT STATION': [0.19, 0.09, -0.03], 'LANDING GEAR': [25.34, 19.07, -15.53], 'SELECT JETT': [-15.73, -14.52, 29.35], 'LDG CHKLST': [7.35, 2.63, -6.16], 'AV COOL': [-13.87, -3.53, 14.22], 'ECS LEGEND': [-18.41, -11.1, 25.3], 'INTR LT': [-7.84, -5.06, 10.21], DEFOG: [-3.15, -0.93, 3.25], _ELEC: [7.67, 3.94, -9.06], 'FIRE TEST': [-27.85, -5.34, 19.61], COMM: [-4.52, -6.85, 6.02], 'FUEL PANEL': [5.38, 3.82, -6.61], 'FCS PANEL': [-0.27, -0.13, 0.34], 'EXT LT': [-7.21, -2.33, 8.11], OBOGS: [26.98, 15.44, -6.2], 'APU ENG': [6.42, 2.83, -5.57], 'ANT SEL': [-1.71, -0.6, 1.36], 'MC HYD': [-5.92, -1.27, 6.27] };
export class Office extends Kit {
  constructor() { super({ id: 'f18', px: 5 }); for (const [n, c] of Object.entries(PAINT)) this.patch(n, c); this.area = new Room(this.size, this._py - 2); this.used = new Set(); this.legends = {}; }
  spot(w, h) { const q = this.area.take(w + 1.6, h + 1.6); if (!q) throw new Error(`no room for ${w.toFixed(0)} x ${h.toFixed(0)} mm in the picture`); return [q[0] + 0.8, q[1] + 0.8]; }
  sheet(w, h, bg = null) { const [x, y] = this.spot(w, h), s = new Face(this, '', w, h, x, y, { o: [0, 0, 0] }); if (bg) s.paint(box(w / 2, h / 2, w, h), bg); return s; }
  // plane face with room in the picture: at = lower left corner, U and V its directions, w and h in millimetres
  plane(name, w, h, at, U, V) { const [x, y] = this.spot(w, h); return this.face(name, w, h, x, y, { at, U, V }); }
  // a panel with its real lettering (the picture's first corner is the plate's origin, ex to the right, ey down); own: draws it anew instead
  legend(key, own = null) {
    const k = Object.keys(META.panels).find((s) => s.includes(key)); if (!k) throw new Error('no panel ' + key); const p = META.panels[k], W = p.W * 1000, H = p.H * 1000, [turn, du, dv] = FIT[key] || [0, 0, 0], c = Math.cos(turn * RAD), t = Math.sin(turn * RAD), ey = p.ey.map((x) => -x), f = this.plane(key, W, H, add(add(add(add(p.origin, OFF), p.ey, p.H), p.ex, du / 1000), ey, dv / 1000), add(p.ex.map((x) => x * c), ey, t), add(ey.map((x) => x * c), p.ex, -t)), file = `_dbg/f18/leg/${k.replace(/[^A-Za-z0-9]+/g, '_')}.png`;
    f.paint(box(W / 2, H / 2, W, H), PAINT.panel); if (!own) f._g(`<image width="${W}" height="${H}" preserveAspectRatio="none" href="data:image/png;base64,${fs.readFileSync(file).toString('base64')}"/>`);
    f.holes = p.holes.map((q) => ({ u: q.c[0] * 1000, v: H - q.c[1] * 1000, w: q.w * 1000, h: q.h * 1000 })); own?.(f); this.legends[key] = f; return f;
  }
  // fixed part: paint = name of a colour or a face whose picture lies on it
  fix(p, paint, crease) { p = typeof p === 'number' ? part(p) : p; if (!p || this.used.has(p.i)) return this; this.used.add(p.i); this.add(geo(p, crease), typeof paint === 'string' ? this.uv(paint) : paint.uvAt); return this; }
  // moving part made of several: [[part, paint] ...]
  group(obj, L, fg) { const g = { P: [], N: [], U: [] }; for (const [p0, paint] of L) { const p = typeof p0 === 'number' ? part(p0) : p0; if (!p || this.used.has(p.i)) continue; this.used.add(p.i); this.add(geo(p), typeof paint === 'string' ? this.uv(paint) : paint.uvAt, g); } if (g.P.length) this.part(obj, g, fg); return g; }
}

// ---------------------------------------------------------------------------------------------------- helpers on parts
export const pts = (ids) => [].concat(ids).flatMap((i) => (part(i) ? tris(part(i)).flatMap((t) => t.v) : [])), mean = (L) => L.reduce((s, p) => add(s, p), [0, 0, 0]).map((x) => x / L.length);
export const boxOf = (P, f) => { const q = P.map((p) => [dot(sub(p, f.o), f.uAx) * 1000, dot(sub(p, f.o), f.vAx) * 1000, dot(sub(p, f.o), f.n) * 1000]), r = (k, g) => g(...q.map((x) => x[k])); return { u0: r(0, Math.min), u1: r(0, Math.max), v0: r(1, Math.min), v1: r(1, Math.max), w0: r(2, Math.min), w1: r(2, Math.max) }; };
export const origin = (f) => (f.o ||= f.at(0, 0, 0));
export const spin = (K, f, P) => { origin(f); const b = boxOf(P, f); return { ...b, u: (b.u0 + b.u1) / 2, v: (b.v0 + b.v1) / 2 }; };

// lever of a switch: turns towards dir = [right, up] of the face f for its last position; how it stands in the source is measured
export function lever(K, name, ids, f, dir, pos = [0, 1], { ang = 15, paint = 'steel', prop, act = true, base = 0.12 } = {}) {
  const P = pts(ids); if (!P.length) { console.log('no part for the switch', name); return; } const s = P.map((p) => dot(p, f.n)), lo = Math.min(...s), hi = Math.max(...s), a0 = mean(P.filter((p, i) => s[i] < lo + base * (hi - lo))), a1 = mean(P.filter((p, i) => s[i] > hi - 0.15 * (hi - lo)));
  const L = nrm(sub(a1, a0)), d = nrm(f.uAx.map((x, k) => x * dir[0] + f.vAx[k] * dir[1])), e = cross(f.n, d), up = dot(L, f.n), th = Math.atan2(dot(L, d), up) / RAD, off = Math.atan2(dot(L, e), up) / RAD; if (Math.abs(off) > 5) console.log(`switch ${name}: leans ${off.toFixed(0)} degrees across its way, ${th.toFixed(0)} along it`);
  const p = prop || `f18/sw/${name}`, n = pos.length - 1; K.group(`t_${name}`, [].concat(ids).map((i) => [i, paint]), [{ t: 'rotate', p, interp: [[pos[0], -ang - th], [pos[n], ang - th]], c: a0, a: e }, ...(act ? [{ t: 'pick', act: [{ btn: '0', b: [n > 1 ? { cmd: 'property-adjust', p, f: 1, min: pos[0], max: pos[n] } : { cmd: 'property-toggle', p }] }] }] : [])]);
}
// cover over a switch, drawn open in the source; base: the plate it is hinged on
export function cover(K, name, id, base, f, paint = 'red') {
  const P = pts(id), s = P.map((p) => dot(p, f.n)), lo = Math.min(...s), hi = Math.max(...s), h = mean(P.filter((p, i) => s[i] < lo + 0.12 * (hi - lo))), tip = mean(P.filter((p, i) => s[i] > hi - 0.12 * (hi - lo))), b = mean(pts(base)); let d = sub(b, h); d = nrm(sub(d, f.n.map((x) => x * dot(d, f.n)))); const L = nrm(sub(tip, h)), th = Math.atan2(dot(L, d), dot(L, f.n)) / RAD, p = `f18/g/${name}`;
  K.group(`g_${name}`, [[id, paint]], [{ t: 'rotate', p, interp: [[0, 84 - th], [1, 0]], c: h, a: cross(f.n, d) }, { t: 'pick', act: [{ btn: '0', b: [{ cmd: 'property-toggle', p }] }] }]);
}
// knob: ang = positions clockwise from the top (a selector) or [from, to] of a turning knob; mark: white line on its top
export function knob(K, name, ids, f, { ang = [-140, 140], step = 0.1, steps = false, mark = true, paint = 'rubber', w = 0.9, now = 0 } = {}) {
  const P = pts(ids); if (!P.length) { console.log('no part for the knob', name); return; } const b = spin(K, f, P), p = `f18/n/${name}`, c = f.at(b.u, b.v, b.w0), n = ang.length - 1, r = Math.min(b.u1 - b.u0, b.v1 - b.v0) / 2, fg = [{ t: 'knob', p, interp: steps ? ang.map((a, i) => [i, now - a]) : [[0, now - ang[0]], [1, now - ang[1]]], c, a: f.n, act: [{ btn: '0', b: [{ cmd: 'property-adjust', p, f: steps ? 1 : step, min: 0, max: steps ? n : 1 }] }] }];
  const g = K.group(`n_${name}`, [].concat(ids).map((i) => [i, paint]), fg); if (mark) { const a = -now * RAD, q = (x, y) => [b.u + x * Math.cos(a) - y * Math.sin(a), b.v + x * Math.sin(a) + y * Math.cos(a)]; f.put(solid([q(-w / 2, r * 0.3), q(w / 2, r * 0.3), q(w / 2, r * 0.97), q(-w / 2, r * 0.97)], null, b.w1 - 0.4, b.w1 + 0.15, 0, 1), g, 'white'); }
}
// push button made of parts of the source
export function press(K, name, ids, f, paint = 'rubber', { way = 0.0012, lamp = null } = {}) { const p = `f18/k/${name}`; K.group(`k_${name}`, [].concat(ids).map((i) => [i, paint]), [...(lamp ? [glow(lamp)] : []), { t: 'translate', p, f: -way, a: f.n }, { t: 'pick', act: [{ btn: '0', b: [{ cmd: 'property-assign', p, v: 1 }] }] }]); }
export const glow = (name) => ({ t: 'material', cond: { t: 'condition', k: [{ t: 'equals', k: [{ t: 'property', v: `f18/lamp/${name}` }, { t: 'value', v: 1 }] }] }, em: [1, 1, 1] });
// display: outlines [[u, v] ...] at depth w, one picture for all of them
export function glass(K, obj, f, L, w) { const tri = []; for (const q of L) for (let i = 1; i + 1 < q.length; i++) tri.push(f.at(...q[0], w), f.at(...q[i], w), f.at(...q[i + 1], w)); K.screens.push({ obj, P: [tri[0], tri[1], tri[2], tri[2]], n: f.n, tri }); }
// face in front of a part: w = 0 at its foremost point (numbers from depth.py)
export const at3 = (K, name, W, H, at, U, V) => { const f = K.plane(name, W, H, at, U, V); origin(f); return f; };

// directions on a surface that looks towards n: U level, V up (on a console: towards the nose), both turned by some degrees to the left
export function level(n, turn = 0) { n = nrm(n); const u = nrm(cross(Math.abs(n[1]) < 0.8 ? [0, 1, 0] : [0, 0, -1], n)), v = cross(n, u), c = Math.cos(turn * RAD), t = Math.sin(turn * RAD); return [add(u.map((x) => x * c), v, t), add(v.map((x) => x * c), u, -t)]; }
// how far the foremost surface of the source lies in front of the frame at (a, b), millimetres; nothing beyond lim
const CACHE = new Map();
export function top(f, a, b, lim = 5) {
  const P = f.at(a, b, 0); let best = -1e9; for (const p of PARTS) { const c = p.mid, r = len(p.hi.map((x, k) => (x - p.lo[k]) / 2)), d = sub(c, P), al = dot(d, f.n); if (len(d.map((x, k) => x - f.n[k] * al)) > r) continue; if (!CACHE.has(p.i)) CACHE.set(p.i, tris(p));
    for (const t of CACHE.get(p.i)) { const den = dot(t.m, f.n); if (den < 0.05) continue; const w = dot(sub(t.v[0], P), t.m) / den; if (w * 1000 > lim || w * 1000 < best) continue; const q = add(P, f.n, w); if ([0, 1, 2].every((j) => dot(cross(sub(t.v[(j + 1) % 3], t.v[j]), sub(q, t.v[j])), t.m) >= -1e-10)) best = w * 1000; } } return best;
}
// lines of text on a face, their upper side towards the world's direction up (a lettering picture may lie on its side)
export function write3(f, u, v, L, h, { up = [0, 1, 0], ...o } = {}) { const a = dot(up, f.uAx), b = dot(up, f.vAx), l = Math.hypot(a, b) || 1, x = a / l, y = b / l; L = [].concat(L); const k = h * 1.36; L.forEach((s, i) => { const m = ((L.length - 1) / 2 - i) * k; f.text(u + x * m, v + y * m, s, h, { ...o, rot: Math.atan2(x, y) / RAD }); }); return f; }
// a part with a picture of its own, seen from the side it looks to: [face, box of the part on it]
export function own(K, id, n, bg, turn = 0) { const [U, V] = level(n, turn), P = pts(id), q = { o: P[0], uAx: U, vAx: V, n: nrm(n) }, b = boxOf(P, q), W = b.u1 - b.u0, H = b.v1 - b.v0, at = add(add(add(P[0], U, b.u0 / 1000), V, b.v0 / 1000), nrm(n), b.w1 / 1000), f = K.plane(`own${id}`, W, H, at, U, V); origin(f); if (bg) f.paint(box(W / 2, H / 2, W, H), bg); return f; }

export { Face, box, circle, smooth, move, solid, RAD, THREE };
