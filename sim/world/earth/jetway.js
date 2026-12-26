// Apron-drive passenger bridges: the model (rotunda, telescoping tunnel, lift column with bogie, service stairs, turning
// cab with bellows) for every mapped bridge, and the one that docks to the player's aircraft when called (services.js).
//  pose: { T [x, z] rotunda, C [x, z] cab centre, y0 apron level, yg ground at the rotunda, yc ground at the column,
//          hr / hc floor height at the rotunda / cab above y0, face [x, z] unit vector the cab looks to, ext bellows 0…1,
//          wheel yaw of the bogie, len fixed tunnel section length }
import * as THREE from 'three';
import { extendStandard } from '../shaderlib.js';
import { POOL_PARS, POOL_EMIS, poolUniforms } from './aptdecor.js';

export const CAB = 1.6, GAP = 1.25, HR = 4.4; // half depth of the cab, cab front to fuselage, rotunda floor height
const W = 2.8, H = 2.85, ROW = { wall: 0, roof: 1, fold: 2, haz: 3, steel: 4, tyre: 5, glass: 6, lamp: 7 };
const col = { white: [0.8, 0.81, 0.82], roof: [0.6, 0.61, 0.62], cab: [0.86, 0.86, 0.85], steel: [0.36, 0.37, 0.39], one: [1, 1, 1], light: [0.7, 0.7, 0.68] };

// ------------------------------------------------------------------------------------------------ material
let mat = null;
function sheet(lit) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 512;
  const g = c.getContext('2d'), R = (i, f) => { g.save(); g.translate(0, i * 64); f(); g.restore(); };
  g.fillStyle = lit ? '#000' : '#fff'; g.fillRect(0, 0, 512, 512);
  R(ROW.wall, () => { // u = 6 m: ribbed panels with a glazed band
    if (!lit) { for (let x = 0; x < 512; x += 16) { g.fillStyle = '#d9dadb'; g.fillRect(x, 0, 8, 64); g.fillStyle = '#b4b6b8'; g.fillRect(x + 8, 0, 3, 64); } g.fillStyle = '#8b8e91'; g.fillRect(0, 0, 512, 4); g.fillRect(0, 60, 512, 4); }
    for (let x = 0; x < 512; x += 128) { g.fillStyle = lit ? '#e8c890' : '#1f2c36'; g.fillRect(x + 6, 17, 116, 24); if (!lit) { g.fillStyle = '#3c4f5d'; g.fillRect(x + 6, 17, 116, 7); g.fillStyle = '#6d7174'; g.fillRect(x + 62, 17, 4, 24); } else { g.fillStyle = '#000'; g.fillRect(x + 62, 17, 4, 24); } }
  });
  if (!lit) {
    R(ROW.roof, () => { g.fillStyle = '#dcdcda'; g.fillRect(0, 0, 512, 64); g.fillStyle = '#b9bab9'; for (let x = 0; x < 512; x += 64) g.fillRect(x, 0, 3, 64); g.fillStyle = 'rgba(70,66,58,.16)'; for (let i = 0; i < 40; i++) g.fillRect((i * 97) % 512, (i * 31) % 50, 30, 3); });
    R(ROW.fold, () => { for (let x = 0; x < 512; x += 32) { const q = g.createLinearGradient(x, 0, x + 32, 0); q.addColorStop(0, '#0c0d0e'); q.addColorStop(0.5, '#4a4c4f'); q.addColorStop(1, '#0c0d0e'); g.fillStyle = q; g.fillRect(x, 0, 32, 64); } });
    R(ROW.haz, () => { g.fillStyle = '#e8b80c'; g.fillRect(0, 0, 512, 64); g.fillStyle = '#17181a'; for (let x = -64; x < 512; x += 64) { g.beginPath(); g.moveTo(x, 64); g.lineTo(x + 32, 64); g.lineTo(x + 96, 0); g.lineTo(x + 64, 0); g.fill(); } });
    R(ROW.steel, () => { g.fillStyle = '#e6e6e6'; g.fillRect(0, 0, 512, 64); g.fillStyle = '#c2c2c2'; for (let x = 0; x < 512; x += 128) g.fillRect(x, 0, 4, 64); });
    R(ROW.tyre, () => { g.fillStyle = '#1b1c1d'; g.fillRect(0, 0, 512, 64); g.fillStyle = '#0d0e0e'; for (let x = 0; x < 512; x += 16) g.fillRect(x, 0, 5, 64); });
    R(ROW.glass, () => { g.fillStyle = '#22303b'; g.fillRect(0, 0, 512, 64); g.fillStyle = '#41586a'; g.fillRect(0, 0, 512, 20); g.fillStyle = '#7b7f82'; for (let x = 0; x < 512; x += 128) g.fillRect(x, 0, 6, 64); g.fillRect(0, 0, 512, 4); g.fillRect(0, 60, 512, 4); });
  } else {
    R(ROW.glass, () => { g.fillStyle = '#d9b67c'; for (let x = 0; x < 512; x += 128) g.fillRect(x + 6, 4, 122, 56); });
    R(ROW.lamp, () => { g.fillStyle = '#fff1d6'; g.fillRect(0, 0, 512, 64); });
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}
export function jetwayMaterial(gen) {
  if (mat) return mat;
  const pu = gen ? poolUniforms(gen) : null;
  mat = new THREE.MeshStandardMaterial({ map: sheet(false), emissiveMap: sheet(true), emissive: 0xffffff, emissiveIntensity: 0.8, vertexColors: true, roughness: 0.55, metalness: 0.1, side: THREE.DoubleSide });
  extendStandard(mat, { uniforms: { ...pu }, fragPars: pu ? POOL_PARS : '', emissive: 'totalEmissiveRadiance *= uNight;' + (pu ? POOL_EMIS : ''), key: 'apt-jetway' });
  return mat;
}

// ------------------------------------------------------------------------------------------------ geometry
export class Writer {
  constructor(ox = 0, oy = 0, oz = 0) { this.o = [ox, oy, oz]; this.P = []; this.N = []; this.U = []; this.C = []; this.I = []; }
  quad(a, b, c, d, row, k, ul = 1, u0 = 0) { // a b c d counter-clockwise seen from outside; a-b along u, a = bottom
    const [ox, oy, oz] = this.o, n = this.P.length / 3;
    const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let N = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]; const l = Math.hypot(...N) || 1; N = N.map((q) => q / l);
    const v1 = 1 - (row + 0.05) / 8, v0 = 1 - (row + 0.95) / 8;
    for (const [p, u, v] of [[a, u0, v0], [b, u0 + ul, v0], [c, u0 + ul, v1], [d, u0, v1]]) { this.P.push(p[0] - ox, p[1] - oy, p[2] - oz); this.N.push(...N); this.U.push(u, v); this.C.push(...k); }
    this.I.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }
  // box between two cross sections: at p0 / p1 (bottom middle), x = unit vector across, y up; faces: which row on sides / top / bottom / ends
  beam(p0, p1, x, w, h, R, k, o = {}) {
    const y = [0, 1, 0], P = (p, s, t) => [p[0] + x[0] * s * w / 2 + y[0] * t * h, p[1] + t * h, p[2] + x[2] * s * w / 2];
    const L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]), ul = L / (o.tile || 6), kr = o.roofCol || k;
    this.quad(P(p1, 1, 0), P(p0, 1, 0), P(p0, 1, 1), P(p1, 1, 1), R, k, ul);
    this.quad(P(p0, -1, 0), P(p1, -1, 0), P(p1, -1, 1), P(p0, -1, 1), R, k, ul);
    this.quad(P(p0, -1, 1), P(p1, -1, 1), P(p1, 1, 1), P(p0, 1, 1), o.top ?? R, kr, ul);
    this.quad(P(p0, 1, 0), P(p1, 1, 0), P(p1, -1, 0), P(p0, -1, 0), o.bottom ?? o.top ?? R, o.botCol || kr, ul);
    if (!o.open) { this.quad(P(p0, 1, 0), P(p0, -1, 0), P(p0, -1, 1), P(p0, 1, 1), o.end ?? o.top ?? R, kr, w / 6); this.quad(P(p1, -1, 0), P(p1, 1, 0), P(p1, 1, 1), P(p1, -1, 1), o.end ?? o.top ?? R, kr, w / 6); }
  }
  tube(x, z, y0, y1, r0, r1, n, R, k, tile = 6) {
    for (let i = 0; i < n; i++) { const a = (i / n) * 6.2832, b = ((i + 1) / n) * 6.2832; this.quad([x + Math.cos(b) * r0, y0, z + Math.sin(b) * r0], [x + Math.cos(a) * r0, y0, z + Math.sin(a) * r0], [x + Math.cos(a) * r1, y1, z + Math.sin(a) * r1], [x + Math.cos(b) * r1, y1, z + Math.sin(b) * r1], R, k, (r0 * 6.2832) / n / tile, (i * r0 * 6.2832) / n / tile); }
  }
  disc(x, z, y, r, n, k) { for (let i = 0; i < n; i += 2) { const p = (j) => { const a = (-j / n) * 6.2832; return [x + Math.cos(a) * r, y, z + Math.sin(a) * r]; }; this.quad([x, y, z], p(i), p(i + 1), p(i + 2), ROW.roof, k, 0.4); } }
  wheel(c, ax, r, w) { // axle direction ax (horizontal unit)
    const n = 12, f = [-ax[2], 0, ax[0]], P = (a, s) => [c[0] + f[0] * Math.cos(a) * r + ax[0] * s * w / 2, c[1] + Math.sin(a) * r, c[2] + f[2] * Math.cos(a) * r + ax[2] * s * w / 2];
    for (let i = 0; i < n; i++) { const a = (i / n) * 6.2832, b = ((i + 1) / n) * 6.2832; this.quad(P(a, -1), P(a, 1), P(b, 1), P(b, -1), ROW.tyre, col.one, 0.08, i * 0.08); if (i % 2 === 0) for (const s of [-1, 1]) for (const [k, R, c1] of [[1, ROW.tyre, col.one], [0.5, ROW.steel, col.light]]) { const o = s * (1 + (1 - k) * 0.12), m = [c[0] + ax[0] * o * w / 2, c[1], c[2] + ax[2] * o * w / 2], e = (a) => { const q = P(a, o); return q.map((v, n) => m[n] + (v - m[n]) * k); }; this.quad(m, e(a), e(b), e(((i + 2) / n) * 6.2832), R, c1, 0.01, 0.02); } }
  }
  geometry(g = new THREE.BufferGeometry()) {
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.P), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.N), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.U), 2)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.C), 3));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(this.I), 1)); g.computeBoundingSphere();
    return g;
  }
}
export function writeBridge(w, q) {
  const [tx, tz] = q.T, [cx, cz] = q.C, dx = cx - tx, dz = cz - tz, L = Math.hypot(dx, dz) || 1, u = [dx / L, 0, dz / L], x = [-u[2], 0, u[0]];
  const y0 = q.y0, fl = (d) => y0 + q.hr + (q.hc - q.hr) * Math.min(1, Math.max(0, (d - 2) / Math.max(1, L - 4))), at = (d, s = 0, y = 0) => [tx + u[0] * d + x[0] * s, y, tz + u[2] * d + x[2] * s], on = (d, dy = 0) => at(d, 0, fl(d) + dy);
  // rotunda on its column
  w.tube(tx, tz, q.yg, y0 + q.hr - 0.35, 0.62, 0.62, 12, ROW.steel, col.light);
  w.tube(tx, tz, q.yg, q.yg + 0.5, 1.1, 0.95, 12, ROW.steel, col.steel);
  w.tube(tx, tz, y0 + q.hr - 0.8, y0 + q.hr - 0.3, 0.7, 2.25, 16, ROW.steel, col.steel);
  w.tube(tx, tz, y0 + q.hr - 0.3, y0 + q.hr + H + 0.35, 2.25, 2.25, 20, ROW.wall, col.white);
  w.disc(tx, tz, y0 + q.hr + H + 0.35, 2.4, 20, col.roof); w.tube(tx, tz, y0 + q.hr + H + 0.15, y0 + q.hr + H + 0.4, 2.42, 2.42, 20, ROW.steel, col.steel);
  // telescoping tunnel: the narrow section comes from the rotunda, the wide one carries the cab
  const e = L - CAB + 0.15, len = Math.max(q.len || 0, (e - 1.6) * 0.56), a1 = Math.min(e - 1, 1.6 + len), b0 = Math.max(2.6, e - len);
  w.beam(on(1.6, 0.1), on(a1, 0.1), x, W - 0.5, H - 0.4, ROW.wall, col.white, { top: ROW.roof, roofCol: col.roof, botCol: col.steel, bottom: ROW.steel });
  w.beam(on(b0, -0.12), on(e, -0.12), x, W, H, ROW.wall, col.white, { top: ROW.roof, roofCol: col.roof, botCol: col.steel, bottom: ROW.steel, end: ROW.steel });
  for (const d of [b0 + 0.12, e - 0.3]) w.beam(on(d - 0.12, -0.2), on(d + 0.12, -0.2), x, W + 0.16, H + 0.16, ROW.steel, col.steel); // frames
  for (const s of [-1, 1]) { const o = (d) => { const p = on(d, H - 0.12); return [p[0] + x[0] * s * 1.05, p[1], p[2] + x[2] * s * 1.05]; }; w.beam(o(b0 + 0.3), o(e - 0.2), x, 0.12, 0.16, ROW.steel, col.steel); }
  { const o = (d, h) => { const p = on(d, h); return [p[0] + x[0] * 1.5, p[1], p[2] + x[2] * 1.5]; }; w.beam(o(b0 + 0.2, 0.05), o(e - 0.2, 0.05), x, 0.18, 0.14, ROW.steel, col.steel); } // cable tray
  // lift column + bogie
  const dc = Math.max(4, L - 4.6), yc = q.yc, top = fl(dc);
  for (const s of [-1, 1]) {
    w.beam(at(dc - 0.24, s * (W / 2 + 0.32), yc + 1.15), at(dc + 0.24, s * (W / 2 + 0.32), yc + 1.15), x, 0.42, Math.max(0.5, top - yc - 1.2), ROW.steel, col.light);
    w.beam(at(dc - 0.16, s * (W / 2 + 0.32), yc + 1.2), at(dc + 0.16, s * (W / 2 + 0.32), yc + 1.2), x, 0.28, top - yc + 1.2, ROW.steel, col.white);
  }
  w.beam(at(dc - 0.25, 0, top - 0.5), at(dc + 0.25, 0, top - 0.5), x, W + 1.05, 0.36, ROW.steel, col.steel);
  w.beam(at(dc - 0.3, 0, yc + 0.95), at(dc + 0.3, 0, yc + 0.95), x, W + 1.2, 0.36, ROW.haz, col.one, { top: ROW.steel, roofCol: col.steel, tile: 3 });
  const wy = q.wheel ?? Math.atan2(u[0], u[2]), f = [Math.sin(wy), 0, Math.cos(wy)], ax = [f[2], 0, -f[0]], C0 = at(dc, 0, 0);
  w.beam([C0[0] - f[0] * 0.55, yc + 0.5, C0[2] - f[2] * 0.55], [C0[0] + f[0] * 0.55, yc + 0.5, C0[2] + f[2] * 0.55], ax, 1.9, 0.5, ROW.steel, col.steel);
  for (const s of [-1, 1]) w.wheel([C0[0] + ax[0] * s * 1.25, yc + 0.56, C0[2] + ax[2] * s * 1.25], ax, 0.56, 0.5);
  // cab: turns towards the aircraft, open front with the bellows
  const F = [q.face[0], 0, q.face[1]], cxv = [-F[2], 0, F[0]], yb = y0 + q.hc - 0.12, cp = (d, s = 0, y = 0) => [cx + F[0] * d + cxv[0] * s, yb + y, cz + F[2] * d + cxv[2] * s];
  w.tube(cx, cz, yb - 0.35, yb, 1.5, 1.75, 16, ROW.steel, col.steel);
  w.tube(cx, cz, yb, yb + H + 0.05, 1.72, 1.72, 16, ROW.fold, col.one, 3); // slatted curtain between tunnel and cab
  const CW = 3.5, q4 = (s0, d0, s1, d1, y1, y2, R, k, ul = 1) => w.quad(cp(d0, s0, y1), cp(d1, s1, y1), cp(d1, s1, y2), cp(d0, s0, y2), R, k, ul);
  for (const s of [-1, 1]) {
    q4(s * CW / 2, -0.7, s * CW / 2, CAB, 0, 1.05, ROW.steel, col.cab, 0.5); q4(s * CW / 2, -0.7, s * CW / 2, CAB, 1.05, 2.15, ROW.glass, col.one, 0.5); q4(s * CW / 2, -0.7, s * CW / 2, CAB, 2.15, H + 0.2, ROW.steel, col.cab, 0.5);
    q4(s * CW / 2, CAB, s * 1.28, CAB, 0, H + 0.2, ROW.haz, col.one, 0.1); q4(s * CW / 2, -0.7, s * 0.6, -1.65, 0, H + 0.2, ROW.steel, col.cab, 0.3);
  }
  w.quad(cp(-1.65, -CW / 2, H + 0.2), cp(CAB + 0.25, -CW / 2, H + 0.2), cp(CAB + 0.25, CW / 2, H + 0.2), cp(-1.65, CW / 2, H + 0.2), ROW.roof, col.roof, 0.6);
  w.quad(cp(CAB, -CW / 2, 2.35), cp(CAB, CW / 2, 2.35), cp(CAB, CW / 2, H + 0.2), cp(CAB, -CW / 2, H + 0.2), ROW.steel, col.cab, 0.6);
  w.quad(cp(-1.65, CW / 2, 0), cp(CAB + 0.3, CW / 2, 0), cp(CAB + 0.3, -CW / 2, 0), cp(-1.65, -CW / 2, 0), ROW.steel, col.steel, 0.6);
  w.quad(cp(CAB + 0.3, -1.25, -0.14), cp(CAB + 0.3, 1.25, -0.14), cp(CAB + 0.3, 1.25, 0.02), cp(CAB + 0.3, -1.25, 0.02), ROW.haz, col.one, 0.5);
  w.quad(cp(CAB - 0.5, -0.5, H + 0.0), cp(CAB - 0.5, 0.5, H + 0.0), cp(CAB - 0.25, 0.5, H + 0.0), cp(CAB - 0.25, -0.5, H + 0.0), ROW.lamp, col.one, 0.2); // light over the sill
  const ex = 0.3 + (GAP - 0.25) * (q.ext || 0), n = 5;
  for (let i = 0; i < n; i++) { // bellows: folded arches
    const d0 = CAB + (ex * i) / n, d1 = CAB + (ex * (i + 1)) / n, b0 = i % 2 ? 0.1 : 0, b1 = i % 2 ? 0 : 0.1, sg = (s, a, b, y1a, y2a, y1b, y2b) => w.quad(cp(d0, s * (1.45 - a), y1a), cp(d1, s * (1.45 - b), y1b), cp(d1, s * (1.45 - b), y2b), cp(d0, s * (1.45 - a), y2a), ROW.fold, col.one, 0.12);
    for (const s of [-1, 1]) sg(s, b0, b1, 0, 2.6 - b0, 0, 2.6 - b1);
    w.quad(cp(d0, -1.45 + b0, 2.6 - b0), cp(d1, -1.45 + b1, 2.6 - b1), cp(d1, 1.45 - b1, 2.6 - b1), cp(d0, 1.45 - b0, 2.6 - b0), ROW.fold, col.one, 0.12);
  }
  // service stairs from the tunnel end to the apron (right-hand side)
  const sd = Math.max(3, L - 3.1), sx = W / 2 + 0.75, yt = fl(sd) - 0.12, hS = yt - yc, run = Math.min(hS * 0.95, sd - 2.8);
  if (run > 1.5) {
    const st = Math.max(5, Math.round(hS / 0.32));
    w.beam(at(sd - 0.1, sx, yt - 0.1), at(sd + 0.95, sx, yt - 0.1), x, 0.95, 0.1, ROW.steel, col.steel);
    for (let i = 1; i < st; i++) { const k = i / st, d = sd - 0.1 - run * k, y = yt - hS * k; w.quad(at(d - 0.14, sx - 0.42, y), at(d - 0.14, sx + 0.42, y), at(d + 0.14, sx + 0.42, y), at(d + 0.14, sx - 0.42, y), ROW.steel, col.light, 0.2); }
    for (const s of [-0.45, 0.45]) { w.beam(at(sd - 0.1 - run, sx + s, yc), at(sd - 0.1, sx + s, yt - 0.22), x, 0.06, 0.22, ROW.steel, col.steel); w.beam(at(sd - 0.1 - run, sx + s, yc + 0.98), at(sd - 0.1, sx + s, yt + 0.95), x, 0.05, 0.05, ROW.haz, [1, 0.95, 0.3]); }
    for (const [d, y] of [[sd + 0.9, yt], [sd - 0.1, yt], [sd - 0.1 - run / 2, yt - hS / 2], [sd - 0.05 - run, yc]]) w.beam(at(d - 0.03, sx + 0.45, y), at(d + 0.03, sx + 0.45, y), x, 0.05, 1, ROW.steel, [1, 0.8, 0.1]);
  }
}
// ground footprints for the vehicles: rotunda, bogie, tunnel + cab (clr: only what is taller than the floor)
export function feetOf(q) {
  const dx = q.C[0] - q.T[0], dz = q.C[1] - q.T[1], l = Math.hypot(dx, dz) || 1, u = [dx / l, dz / l], R2 = (x, z, hx, hz, clr = 0) => ({ x, z, ax: [u[1], -u[0]], az: u, hx, hz, clr }), d = Math.max(4, l - 4.6), h = Math.min(q.hr, q.hc) - 0.7;
  return [R2(q.T[0], q.T[1], 1.2, 1.2), R2(q.T[0] + u[0] * d, q.T[1] + u[1] * d, 2.1, 2.1), R2((q.T[0] + q.C[0]) / 2, (q.T[1] + q.C[1]) / 2, 1.6, l / 2, h), R2(q.C[0], q.C[1], 2, 2.2, q.hc - 0.6)];
}
// all bridges of an airport (b.bridges: j.pose), merged per 400 m cell; j.mesh / j.range: its part, to be hidden
export function buildBridges(gen, b) {
  const cells = new Map(), g = new THREE.Group(); g.name = 'jetways';
  for (const j of b.bridges) { const k = Math.floor(j.T[0] / 400) + ',' + Math.floor(j.T[1] / 400); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(j); }
  for (const list of cells.values()) {
    const w = new Writer(b.a.x, 0, b.a.z);
    for (const j of list) { const i0 = w.I.length; writeBridge(w, j.pose); j.range = [i0, w.I.length - i0]; }
    const m = new THREE.Mesh(w.geometry(), jetwayMaterial(gen)); m.castShadow = m.receiveShadow = true; g.add(m);
    for (const j of list) j.mesh = m;
  }
  b.group.add(g);
}
function showStatic(j, on) {
  if (!j.mesh) return;
  const ix = j.mesh.geometry.index, [s, n] = j.range;
  if (on) { if (j.saved) ix.array.set(j.saved, s); j.saved = null; } else { j.saved ||= ix.array.slice(s, s + n); ix.array.fill(0, s, s + n); }
  ix.needsUpdate = true;
}

// ------------------------------------------------------------------------------------------------ the player's bridge
const ease = (t) => t * t * (3 - 2 * t), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), mix = (a, b, t) => a + (b - a) * t;
export class PlayerBridge {
  constructor(scene, world, message) { Object.assign(this, { scene, world, message, state: 'none', j: null, t: 0 }); }
  get busy() { return this.state === 'coming' || this.state === 'work' || this.state === 'leaving'; }
  // F: aircraft frame (services.js _frame), T: door data; bad(box): does it touch the aircraft or something parked
  find(F, T, bad) {
    this.reset();
    const gen = this.world.aptGen;
    if (!gen || !T) return null;
    const P = F.at(T.L1, -T.dw), out = F.r.clone().negate(), C = P.clone().addScaledVector(out, CAB + GAP), g = this.world.groundAt(P.x, P.z).height;
    let best = null;
    for (const b of gen.built.values()) for (const j of b.bridges || []) {
      if (j.used || !j.pose) continue;
      const vx = j.T[0] - C.x, vz = j.T[1] - C.z, L = Math.hypot(vx, vz);
      if (L < 7.5 || L > 46 || vx * out.x + vz * out.z < 2) continue;
      const dock = { ...j.pose, C: [C.x, C.z], hc: g + T.sill - 0.04 - j.pose.y0, face: [-out.x, -out.z], ext: 1 };
      if (Math.abs(dock.hc - dock.hr) > L * 0.14 || feetOf(dock).slice(1, 3).some(bad)) continue;
      if (!best || L < best.L) best = { j, dock, L, out };
    }
    if (!best) return null;
    const { j, dock } = best, p = j.pose, L0 = Math.hypot(p.C[0] - p.T[0], p.C[1] - p.T[1]);
    const Cp = [dock.C[0] + out.x * 4.5, dock.C[1] + out.z * 4.5], pol = (c) => [Math.hypot(c[0] - p.T[0], c[1] - p.T[1]), Math.atan2(c[1] - p.T[1], c[0] - p.T[0])];
    dock.len = Math.max(p.len || 0, (Math.max(L0, best.L, pol(Cp)[0]) - CAB - 1.4) * 0.56);
    const A = pol(p.C), B = pol(Cp), dA = wrap(B[1] - A[1]);
    Object.assign(this, { j, dock, A, B, dA, Cp, state: 'idle', k: 0 });
    this.t1 = Math.max(8, Math.hypot(B[0] - A[0], dA * Math.max(A[0], B[0])) / 0.85); this.t2 = 13; this.t3 = 4;
    // ground it needs on the way there (vehicles keep off)
    this.feet = [...feetOf(p).slice(0, 1), ...feetOf(dock)];
    for (let k = 0; k <= 6; k++) this.feet.push(feetOf(this.pose((this.t1 * k) / 6))[1]);
    return this;
  }
  get total() { return this.t1 + this.t2 + this.t3; }
  pose(t) { // t seconds into the docking
    const p = this.j.pose, d = this.dock, k1 = ease(Math.min(1, t / this.t1)), k2 = ease(Math.min(1, Math.max(0, (t - this.t1) / this.t2))), k3 = Math.min(1, Math.max(0, (t - this.t1 - this.t2) / this.t3));
    const L = mix(this.A[0], this.B[0], k1), a = this.A[1] + this.dA * k1, c = [p.T[0] + Math.cos(a) * L, p.T[1] + Math.sin(a) * L], C = [mix(c[0], d.C[0], k2), mix(c[1], d.C[1], k2)];
    const f0 = Math.atan2(p.face[1], p.face[0]), f = f0 + wrap(Math.atan2(d.face[1], d.face[0]) - f0) * k1;
    return { ...d, C, hc: mix(p.hc, d.hc, k1), face: [Math.cos(f), Math.sin(f)], ext: k3, wheel: this.wheel };
  }
  _draw() {
    let q = this.pose(this.k);
    const e = this.pose(this.k + 0.3), vx = e.C[0] - q.C[0], vz = e.C[1] - q.C[1];
    if (Math.hypot(vx, vz) > 0.01) { const w = Math.atan2(vx, vz); this.wheel = this.wheel == null ? w : this.wheel + wrap(w - this.wheel) * 0.15; q.wheel = this.wheel; }
    const l = Math.hypot(q.C[0] - q.T[0], q.C[1] - q.T[1]) || 1, d = Math.max(4, l - 4.6) / l;
    q.yc = this.world.groundAt(mix(q.T[0], q.C[0], d), mix(q.T[1], q.C[1], d)).height;
    const w = new Writer(q.T[0], q.y0, q.T[1]); writeBridge(w, q);
    if (!this.mesh) { this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), jetwayMaterial(this.world.aptGen)); this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.name = 'playerJetway'; this.scene.add(this.mesh); }
    const old = this.mesh.geometry; this.mesh.geometry = w.geometry(); old.dispose();
    this.mesh.position.set(q.T[0], q.y0, q.T[1]); this.mesh.visible = true;
  }
  call() {
    if (this.state !== 'idle') return;
    this.state = 'coming'; this.k = 0; showStatic(this.j, false); this._draw();
    this.message(`Körük yanaşıyor, ~${Math.round(this.total)} sn`, 2.5);
  }
  dismiss() { if (this.state === 'coming' || this.state === 'work') { this.state = 'leaving'; this.message('Körük ayrılıyor', 2); } }
  update(dt) {
    if (this.state !== 'coming' && this.state !== 'leaving') return;
    const on = this.state === 'coming';
    this.k = Math.min(this.total, Math.max(0, this.k + (on ? dt : -dt * 1.3)));
    if ((this.t -= dt) <= 0 || this.k === 0 || this.k === this.total) { this.t = 1 / 40; this._draw(); }
    if (on && this.k >= this.total) { this.state = 'work'; this.message('Körük bağlandı', 2.5); }
    if (!on && this.k <= 0) { this.state = 'idle'; this._hide(); }
  }
  _hide() { if (this.mesh) this.mesh.visible = false; if (this.j) showStatic(this.j, true); }
  reset() { if (this.j) this._hide(); this.j = this.dock = this.feet = null; this.state = 'none'; this.k = 0; this.wheel = null; }
  row() {
    const s = this.state, info = s === 'idle' ? 'Kapıda hazır' : s === 'coming' ? `Yanaşıyor, ~${Math.ceil(this.total - this.k)} sn` : s === 'work' ? 'Bağlı' : 'Ayrılıyor';
    return { id: 'jetway', name: 'Körük', info, state: s, can: s === 'idle' ? 'call' : s === 'leaving' ? null : 'dismiss' };
  }
}
