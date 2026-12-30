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
export const PAINT = { gull: '#6c7276', floor: '#4c5154', panel: '#222528', bezel: '#1b1d1f', rubber: '#141516', steel: '#9da2a5', dark: '#3c4043', red: '#9a2018', yellow: '#d2a51c', white: '#dadbd2', tip: '#c9cac0', screw: '#4a4f52', pad: '#101112' };
export class Office extends Kit {
  constructor() { super({ id: 'f18', px: 5 }); for (const [n, c] of Object.entries(PAINT)) this.patch(n, c); this.area = new Room(this.size, this._py - 2); this.used = new Set(); this.legends = {}; }
  spot(w, h) { const q = this.area.take(w + 1.6, h + 1.6); if (!q) throw new Error(`no room for ${w.toFixed(0)} x ${h.toFixed(0)} mm in the picture`); return [q[0] + 0.8, q[1] + 0.8]; }
  sheet(w, h, bg = null) { const [x, y] = this.spot(w, h), s = new Face(this, '', w, h, x, y, { o: [0, 0, 0] }); if (bg) s.paint(box(w / 2, h / 2, w, h), bg); return s; }
  // plane face with room in the picture: at = lower left corner, U and V its directions, w and h in millimetres
  plane(name, w, h, at, U, V) { const [x, y] = this.spot(w, h); return this.face(name, w, h, x, y, { at, U, V }); }
  // a panel with its real lettering; own: draws it anew instead
  legend(key, own = null) {
    const k = Object.keys(META.panels).find((s) => s.includes(key)); if (!k) throw new Error('no panel ' + key); const p = META.panels[k], W = p.W * 1000, H = p.H * 1000, f = this.plane(key, W, H, add(p.origin, OFF), p.ex, p.ey), file = `_dbg/f18/leg/${k.replace(/[^A-Za-z0-9]+/g, '_')}.png`;
    f.paint(box(W / 2, H / 2, W, H), PAINT.panel); if (!own) f._g(`<image width="${W}" height="${H}" preserveAspectRatio="none" href="data:image/png;base64,${fs.readFileSync(file).toString('base64')}"/>`);
    f.holes = p.holes.map((q) => ({ u: q.c[0] * 1000, v: q.c[1] * 1000, w: q.w * 1000, h: q.h * 1000 })); own?.(f); this.legends[key] = f; return f;
  }
  // fixed part: paint = name of a colour or a face whose picture lies on it
  fix(p, paint, crease) { p = typeof p === 'number' ? part(p) : p; if (!p || this.used.has(p.i)) return this; this.used.add(p.i); this.add(geo(p, crease), typeof paint === 'string' ? this.uv(paint) : paint.uvAt); return this; }
  // moving part made of several: [[part, paint] ...]
  group(obj, L, fg) { const g = { P: [], N: [], U: [] }; for (const [p0, paint] of L) { const p = typeof p0 === 'number' ? part(p0) : p0; if (!p || this.used.has(p.i)) continue; this.used.add(p.i); this.add(geo(p), typeof paint === 'string' ? this.uv(paint) : paint.uvAt, g); } if (g.P.length) this.part(obj, g, fg); return g; }
}

// ---------------------------------------------------------------------------------------------------- switches of the source
const LEVER = /Toggle Lever|MS24524 Lever/;
// direction on a panel: U = up or forward, D, L, R
export const way = (n, d) => { const v = { U: [0, 0.45, -1], D: [0, -0.45, 1], R: [1, 0, 0], L: [-1, 0, 0] }[d]; return nrm(sub(v, n.map((x) => x * dot(v, n)))); };
// all parts of a switch of the trainer's list: the lever and its tip
export function lever(key) {
  const s = META.interactive[key]; if (!s) throw new Error('no switch ' + key); const lo = add(s.lo, OFF), hi = add(s.hi, OFF), c = add(s.center, OFF);
  const L = PARTS.filter((p) => (LEVER.test(p.name) || (p.name === p.asm && p.t < 700)) && p.mid.every((x, k) => x > lo[k] - 0.003 && x < hi[k] + 0.003)); return { s, lo, hi, c, L };
}
export { Face, box, circle, smooth, move, solid, RAD, THREE };
