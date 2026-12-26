// Ground service equipment + ground crew for the earth airport generator (sim/world/earth/aptgen.js _aircraft):
//  * procedural GSE models (bevelled boxes / cylinders / extrusions, UV-mapped on one canvas atlas with generic operator
//    paint + Turkish / English lettering — no real company marks): towbarless + towbar pushback tugs, belt loaders,
//    high-lift catering trucks (lifted to the served door), fuel tankers, hydrant dispensers, apron buses, baggage
//    tractors + carts with bags, ULD dolly trains with LD3 containers, container loaders, GPUs, passenger stairs,
//    lavatory + potable water trucks, follow-me car, de-icing truck, ARFF fire trucks, chocks, cones, pallets
//  * placement per aircraft type from its door / cargo door / fuel point / gear positions, by stand state (turnaround,
//    ready for pushback, remote stand with stairs + buses, arriving gate with a marshaller), oriented-box overlap
//    checks against aircraft (fuselage, engines, wings by height), jet bridge feet, buildings, each other, pavement
//  * ground crew: low-poly people (hi-vis vests, ear defenders), one InstancedMesh per airport, vertex-animated in the
//    shader (idle / walk along a path / marshaller wands / wing walker / loader), cut beyond ~400 m
//  * LOD: detailed instanced meshes per type near the camera (shadows), one merged low-detail mesh for everything
//    further out (1 draw call; the vertex shader drops vehicles that are drawn detailed)
import * as THREE from 'three';
import { extendStandard } from '../shaderlib.js';
import { LightSet, MODE } from '../lights.js';
import { POOL_PARS, POOL_EMIS, poolUniforms } from './aptdecor.js';
import { fgReady, fgseGeo, fgseTexture } from './fgse.js';

const NEAR = 250, FAR = 2600, SMALL = 400, CREW = 400;

// ------------------------------------------------------------------------------------------------ atlas
// 8 x 8 cells of 128 px. Rows 0-1 are tinted by the instance colour (operator paint), column 7 of rows 2-7 glows at
// night (lamps, wands). Text is dark so it survives the tint.
const CELLS = [
  'PAINT', 'STRIPE', 'GS_TEXT', 'CATER', 'FUEL_TANK', 'BUS_SIDE', 'WATER', 'LAV',
  'VEST', 'DEICE', 'PANEL', 'GPU_SIDE', 'BAGCART', 'STAIRS_SIDE', 'BUS_FRONT', 'PAINT2',
  'GLASS', 'CAB_WIN', 'TYRE', 'WHEEL', 'METAL', 'DARK', 'ALU', 'AMBER',
  'HAZARD', 'CHEVRON', 'GRILLE', 'BELT', 'ULD_SIDE', 'ULD_DOOR', 'BAGS', 'HEAD',
  'SKIN', 'TROUSERS', 'BOOT', 'EARDEF', 'HAIR', 'FIRE_SIDE', 'FOLLOW', 'TAIL',
  'CONE', 'CHOCK', 'RUBBER', 'YELLOW', 'WHITE', 'RED', 'SEAT', 'BLUE',
  'PALLET', 'SHUTTER', 'FOLLOW_SIGN', 'WINDOW_SIDE', 'GLOVE', 'ORANGE', 'GREEN', 'WAND',
  'HELMET', 'SHIRT', 'X3', 'X4', 'X5', 'X6', 'X7', 'X8',
];
const CI = Object.fromEntries(CELLS.map((n, i) => [n, i]));
let atlasTex = null;
function atlas() {
  if (atlasTex) return atlasTex;
  const S = 1024, C = 128, cv = document.createElement('canvas'); cv.width = S; cv.height = S;
  const g = cv.getContext('2d');
  const cell = (name, fn) => { const i = CI[name], x = (i % 8) * C, y = Math.floor(i / 8) * C; g.save(); g.beginPath(); g.rect(x, y, C, C); g.clip(); g.translate(x, y); fn(g); g.restore(); };
  const fill = (c) => (q) => { q.fillStyle = c; q.fillRect(0, 0, C, C); };
  const noise = (q, a = 0.05, n = 260) => { for (let k = 0; k < n; k++) { q.fillStyle = `rgba(0,0,0,${Math.random() * a})`; q.fillRect(Math.random() * C, Math.random() * C, 1 + Math.random() * 3, 1 + Math.random() * 3); } };
  const text = (q, t, y, size, col = '#1b1f27', w = C - 10) => { q.fillStyle = col; q.font = `bold ${size}px Arial, Helvetica, sans-serif`; q.textAlign = 'center'; q.textBaseline = 'middle'; const m = q.measureText(t).width; q.save(); q.translate(C / 2, y); if (m > w) q.scale(w / m, 1); q.fillText(t, 0, 0); q.restore(); };
  const paint = (q, base = '#f4f4f2') => { q.fillStyle = base; q.fillRect(0, 0, C, C); noise(q, 0.035); };
  const band = (q, y, h) => { q.fillStyle = '#3a3e45'; q.fillRect(0, y, C, h); for (let x = 0; x < C; x += 16) { q.fillStyle = x % 32 ? '#e8e8e8' : '#c9302c'; q.fillRect(x, y + h, 16, 6); } };
  cell('PAINT', (q) => paint(q));
  cell('STRIPE', (q) => { paint(q); band(q, 98, 24); });
  cell('GS_TEXT', (q) => { paint(q); band(q, 100, 22); text(q, 'YER HİZMETLERİ', 50, 24); text(q, 'GROUND HANDLING', 76, 13, '#3d4450'); });
  cell('CATER', (q) => { paint(q); q.fillStyle = '#2b3340'; q.fillRect(0, 96, C, 10); text(q, 'İKRAM', 42, 34); text(q, 'CATERING', 74, 18, '#3d4450'); q.strokeStyle = '#9aa0a8'; q.lineWidth = 1; for (const x of [4, 124]) { q.beginPath(); q.moveTo(x, 0); q.lineTo(x, C); q.stroke(); } });
  cell('FUEL_TANK', (q) => { paint(q, '#eeeeec'); q.fillStyle = '#c62f25'; q.fillRect(0, 84, C, 8); text(q, 'JET A-1', 46, 28); q.fillStyle = '#f08a1c'; q.fillRect(86, 100, 30, 20); q.fillStyle = '#111'; q.font = 'bold 9px Arial'; q.textAlign = 'center'; q.fillText('30', 101, 107); q.fillText('1863', 101, 117); text(q, 'YANICI · FLAMMABLE', 110, 9, '#3d4450', 70); });
  cell('BUS_SIDE', (q) => { paint(q); q.fillStyle = '#20262e'; q.fillRect(0, 18, C, 66); q.fillStyle = 'rgba(160,190,215,0.35)'; for (let x = 0; x < C; x += 32) q.fillRect(x + 4, 20, 26, 30); q.fillStyle = '#d9dcdf'; for (let x = 0; x < C; x += 32) q.fillRect(x, 18, 4, 66); band(q, 104, 10); text(q, 'APRON', 94, 9, '#3d4450'); });
  cell('WATER', (q) => { paint(q); q.fillStyle = '#1f6fb5'; q.fillRect(0, 88, C, 12); text(q, 'İÇME SUYU', 44, 22); text(q, 'POTABLE WATER', 70, 13, '#1f4f85'); });
  cell('LAV', (q) => { paint(q); q.fillStyle = '#5b6a3a'; q.fillRect(0, 88, C, 12); text(q, 'ATIK SU', 44, 24); text(q, 'LAVATORY SERVICE', 70, 11, '#3d4450'); });
  cell('VEST', (q) => { paint(q, '#f2f2ee'); q.fillStyle = '#c9ccd0'; q.fillRect(0, 44, C, 12); q.fillRect(0, 78, C, 12); q.fillRect(28, 0, 10, 44); q.fillRect(90, 0, 10, 44); });
  cell('DEICE', (q) => { paint(q); band(q, 100, 18); text(q, 'BUZ ÇÖZME', 44, 22); text(q, 'DE-ICING', 72, 16, '#3d4450'); });
  cell('PANEL', (q) => { paint(q); q.strokeStyle = 'rgba(40,45,55,0.45)'; q.lineWidth = 2; q.strokeRect(8, 8, 52, 112); q.strokeRect(68, 8, 52, 112); q.fillStyle = 'rgba(40,45,55,0.5)'; q.fillRect(50, 60, 6, 12); q.fillRect(110, 60, 6, 12); });
  cell('GPU_SIDE', (q) => { paint(q); q.fillStyle = '#4a4f57'; for (let y = 14; y < 60; y += 7) q.fillRect(12, y, 104, 3); text(q, '400 Hz · 90 kVA', 80, 13); text(q, 'GPU', 104, 20); });
  cell('BAGCART', (q) => { paint(q, '#e8e8e4'); q.fillStyle = '#3b4150'; q.fillRect(0, 0, C, 16); q.fillRect(0, 0, 8, C); q.fillRect(C - 8, 0, 8, C); q.fillStyle = 'rgba(40,46,58,0.85)'; q.fillRect(8, 16, C - 16, 70); const cols = ['#24304a', '#7a1f22', '#1f1f22', '#3c5a2a', '#5a5f66', '#8a5a1f', '#2a2a6a']; for (let k = 0; k < 16; k++) { q.fillStyle = cols[k % 7]; q.fillRect(10 + (k % 5) * 22 + (k > 9 ? 8 : 0), 86 + Math.floor(k / 5) * 13, 20, 12); } });
  cell('STAIRS_SIDE', (q) => { paint(q); q.strokeStyle = '#30353d'; q.lineWidth = 6; q.beginPath(); q.moveTo(0, C); q.lineTo(C, 0); q.stroke(); band(q, 110, 8); });
  cell('BUS_FRONT', (q) => { paint(q); q.fillStyle = '#1c2229'; q.fillRect(6, 10, 116, 62); q.fillStyle = 'rgba(160,190,215,0.3)'; q.fillRect(10, 14, 50, 30); q.fillStyle = '#ff9a20'; q.fillRect(30, 2, 68, 7); q.fillStyle = '#ddd'; q.fillRect(10, 96, 18, 10); q.fillRect(100, 96, 18, 10); band(q, 112, 8); });
  cell('PAINT2', (q) => { paint(q); q.fillStyle = '#c8ccd2'; q.fillRect(0, 70, C, 58); });
  cell('GLASS', (q) => { const gr = q.createLinearGradient(0, 0, 0, C); gr.addColorStop(0, '#5c6b7a'); gr.addColorStop(0.5, '#1d2731'); gr.addColorStop(1, '#141a20'); q.fillStyle = gr; q.fillRect(0, 0, C, C); });
  cell('CAB_WIN', (q) => { q.fillStyle = '#16191d'; q.fillRect(0, 0, C, C); const gr = q.createLinearGradient(0, 0, 0, C); gr.addColorStop(0, '#6b7d8e'); gr.addColorStop(0.6, '#212c36'); gr.addColorStop(1, '#141a20'); q.fillStyle = gr; q.fillRect(9, 9, C - 18, C - 26); });
  cell('TYRE', (q) => { fill('#141414')(q); q.fillStyle = '#222'; for (let x = 0; x < C; x += 10) q.fillRect(x, 0, 5, C); });
  cell('WHEEL', (q) => { fill('#141414')(q); q.fillStyle = '#9a9ea3'; q.beginPath(); q.arc(64, 64, 36, 0, 7); q.fill(); q.fillStyle = '#5f646a'; q.beginPath(); q.arc(64, 64, 14, 0, 7); q.fill(); q.fillStyle = '#2a2c2f'; for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; q.beginPath(); q.arc(64 + Math.cos(a) * 24, 64 + Math.sin(a) * 24, 4, 0, 7); q.fill(); } });
  cell('METAL', (q) => { fill('#7d8187')(q); noise(q, 0.08); });
  cell('DARK', (q) => { fill('#2a2c30')(q); noise(q, 0.1); });
  cell('ALU', (q) => { fill('#b9bdc2')(q); q.fillStyle = 'rgba(255,255,255,0.15)'; for (let y = 0; y < C; y += 4) q.fillRect(0, y, C, 1); noise(q, 0.05); });
  cell('AMBER', fill('#ff9a1a'));
  cell('HAZARD', (q) => { fill('#f2c014')(q); q.fillStyle = '#141414'; for (let k = -C; k < C * 2; k += 32) { q.beginPath(); q.moveTo(k, 0); q.lineTo(k + 16, 0); q.lineTo(k + 16 - C, C); q.lineTo(k - C, C); q.fill(); } });
  cell('CHEVRON', (q) => { fill('#f4f4f4')(q); q.fillStyle = '#d2231c'; for (let k = -C; k < C * 2; k += 32) { q.beginPath(); q.moveTo(k, 0); q.lineTo(k + 16, 0); q.lineTo(k + 16 + C, C); q.lineTo(k + C, C); q.fill(); } });
  cell('GRILLE', (q) => { fill('#2a2d31')(q); q.fillStyle = '#16181b'; for (let y = 30; y < 92; y += 8) q.fillRect(30, y, 68, 4); q.fillStyle = '#e8eef2'; q.fillRect(6, 40, 20, 16); q.fillRect(102, 40, 20, 16); q.fillStyle = '#ff9a1a'; q.fillRect(6, 60, 20, 8); q.fillRect(102, 60, 20, 8); q.fillStyle = '#111'; q.fillRect(0, 108, C, 20); });
  cell('BELT', (q) => { fill('#1c1c1c')(q); q.fillStyle = '#2e2e2e'; for (let y = 0; y < C; y += 12) q.fillRect(0, y, C, 4); q.fillStyle = '#b0b4b8'; q.fillRect(0, 0, 8, C); q.fillRect(C - 8, 0, 8, C); });
  cell('ULD_SIDE', (q) => { fill('#aeb3b8')(q); q.fillStyle = 'rgba(70,75,82,0.6)'; for (let x = 8; x < C; x += 20) q.fillRect(x, 0, 3, C); q.fillStyle = '#d8dadc'; q.fillRect(0, 0, C, 6); q.fillRect(0, C - 8, C, 8); q.fillStyle = '#20242a'; q.font = 'bold 15px Arial'; q.textAlign = 'center'; q.fillText('AKE 41207', 64, 30); });
  cell('ULD_DOOR', (q) => { fill('#9aa0a6')(q); q.fillStyle = 'rgba(40,58,110,0.85)'; q.fillRect(6, 10, 116, 108); q.strokeStyle = 'rgba(220,220,220,0.5)'; q.lineWidth = 2; for (let k = 0; k < C; k += 14) { q.beginPath(); q.moveTo(k, 10); q.lineTo(k, 118); q.stroke(); q.beginPath(); q.moveTo(6, k); q.lineTo(122, k); q.stroke(); } });
  cell('BAGS', (q) => { const cols = ['#24304a', '#7a1f22', '#1f1f22', '#3c5a2a', '#5a5f66', '#8a5a1f', '#2a2a6a', '#b8b0a0']; for (let k = 0; k < 40; k++) { q.fillStyle = cols[k % 8]; q.fillRect((k % 5) * 26, Math.floor(k / 5) * 16, 24, 15); } });
  cell('HEAD', fill('#fff6e0'));
  cell('SKIN', (q) => fill('#b58866')(q));
  cell('TROUSERS', (q) => { fill('#1f2633')(q); q.fillStyle = '#c9ccd0'; q.fillRect(0, 96, C, 8); q.fillRect(0, 110, C, 8); });
  cell('BOOT', fill('#151515'));
  cell('EARDEF', fill('#c8261e'));
  cell('HAIR', fill('#2a1d14'));
  cell('FIRE_SIDE', (q) => { fill('#c01a14')(q); noise(q, 0.05); q.fillStyle = '#f2c014'; q.fillRect(0, 86, C, 10); q.fillStyle = '#f4f4f4'; q.fillRect(0, 96, C, 6); text(q, 'İTFAİYE', 50, 26, '#f4f4f4'); text(q, 'ARFF', 74, 14, '#f4f4f4'); });
  cell('FOLLOW', (q) => { fill('#f2c014')(q); q.fillStyle = '#141414'; for (let x = 0; x < C; x += 16) for (let y = 64; y < 96; y += 16) if (((x + y) / 16) % 2) q.fillRect(x, y, 16, 16); });
  cell('TAIL', fill('#ff2a1a'));
  cell('CONE', (q) => { fill('#f05a14')(q); q.fillStyle = '#f2f2f2'; q.fillRect(0, 34, C, 16); q.fillRect(0, 66, C, 12); });
  cell('CHOCK', (q) => { fill('#e8b812')(q); noise(q, 0.12); });
  cell('RUBBER', fill('#18191a'));
  cell('YELLOW', (q) => { fill('#efb914')(q); noise(q, 0.05); });
  cell('WHITE', fill('#f2f2f0'));
  cell('RED', (q) => { fill('#c01a14')(q); noise(q, 0.05); });
  cell('SEAT', fill('#33363b'));
  cell('BLUE', fill('#2a5cff'));
  cell('PALLET', (q) => { const cols = ['#c9b48a', '#a8916a', '#e0d6c0', '#8a7a5a']; for (let k = 0; k < 16; k++) { q.fillStyle = cols[k % 4]; q.fillRect((k % 4) * 32, Math.floor(k / 4) * 32, 31, 31); } q.strokeStyle = 'rgba(20,20,20,0.8)'; q.lineWidth = 2; for (let k = -C; k < C * 2; k += 18) { q.beginPath(); q.moveTo(k, 0); q.lineTo(k + C, C); q.stroke(); q.beginPath(); q.moveTo(k + C, 0); q.lineTo(k, C); q.stroke(); } });
  cell('SHUTTER', (q) => { fill('#b9bdc2')(q); q.fillStyle = 'rgba(60,64,70,0.55)'; for (let y = 0; y < C; y += 6) q.fillRect(0, y, C, 2); q.fillStyle = '#c01a14'; q.fillRect(0, 0, 4, C); q.fillRect(62, 0, 4, C); q.fillRect(C - 4, 0, 4, C); });
  cell('FOLLOW_SIGN', (q) => { fill('#f2c014')(q); text(q, 'FOLLOW', 44, 38, '#141414'); text(q, 'ME', 92, 40, '#141414'); });
  cell('WINDOW_SIDE', (q) => { fill('#e4b512')(q); const gr = q.createLinearGradient(0, 0, 0, C); gr.addColorStop(0, '#6b7d8e'); gr.addColorStop(1, '#151b21'); q.fillStyle = gr; q.fillRect(8, 6, 52, 90); q.fillRect(68, 6, 52, 90); });
  cell('GLOVE', fill('#3a3a36'));
  cell('ORANGE', (q) => { fill('#f06a14')(q); noise(q, 0.05); });
  cell('GREEN', (q) => { fill('#2f7a3a')(q); noise(q, 0.05); });
  cell('WAND', fill('#ff6a10'));
  cell('HELMET', fill('#f2f2f0'));
  cell('SHIRT', fill('#2c3442'));
  atlasTex = new THREE.CanvasTexture(cv);
  atlasTex.colorSpace = THREE.SRGBColorSpace; atlasTex.anisotropy = 4; atlasTex.generateMipmaps = true; atlasTex.minFilter = THREE.LinearMipmapLinearFilter;
  return atlasTex;
}
// cell-local (u, v) in 0..1 (v = 1 at the top) -> atlas uv (2 px inset)
const cuv = (name, u, v) => { const i = CI[name] ?? 0, cx = (i % 8) * 128, cy = Math.floor(i / 8) * 128; return [(cx + 3 + Math.min(1, Math.max(0, u)) * 122) / 1024, 1 - (cy + 3 + (1 - Math.min(1, Math.max(0, v))) * 122) / 1024]; };

// ------------------------------------------------------------------------------------------------ geometry builder
class GB {
  constructor(lo = false) { this.lo = lo; this.P = []; this.N = []; this.UV = []; this.B = []; this.I = []; this.bone = 0; this.M = new THREE.Matrix4(); this.NM = new THREE.Matrix3(); }
  with(m, fn) { const M0 = this.M.clone(); this.M.multiply(m); this.NM.getNormalMatrix(this.M); fn(); this.M.copy(M0); this.NM.getNormalMatrix(this.M); }
  v(x, y, z, nx, ny, nz, uv) {
    const p = new THREE.Vector3(x, y, z).applyMatrix4(this.M), n = new THREE.Vector3(nx, ny, nz).applyMatrix3(this.NM).normalize();
    this.P.push(p.x, p.y, p.z); this.N.push(n.x, n.y, n.z); this.UV.push(uv[0], uv[1]); this.B.push(this.bone);
    return this.P.length / 3 - 1;
  }
  tri(a, b, c) {
    const P = this.P, N = this.N;
    const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2], vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
    const nx = N[a * 3] + N[b * 3] + N[c * 3], ny = N[a * 3 + 1] + N[b * 3 + 1] + N[c * 3 + 1], nz = N[a * 3 + 2] + N[b * 3 + 2] + N[c * 3 + 2];
    if ((uy * vz - uz * vy) * nx + (uz * vx - ux * vz) * ny + (ux * vy - uy * vx) * nz < 0) this.I.push(a, c, b); else this.I.push(a, b, c);
  }
  quad(a, b, c, d) { this.tri(a, b, c); this.tri(a, c, d); }
  // chamfered box, bottom at y: cells = name | { all, side, front (-z), back (+z), top, bottom, edge }
  box(x, y, z, sx, sy, sz, cells = 'PAINT', bev = null) {
    const C = typeof cells === 'string' ? { all: cells } : cells, all = C.all || 'PAINT';
    const h = [sx / 2, sy / 2, sz / 2], c = [x, y + sy / 2, z];
    let b = this.lo ? 0 : bev ?? Math.min(0.06, Math.min(sx, sy, sz) * 0.18);
    b = Math.min(b, Math.min(...h) * 0.45);
    const eu = cuv(C.edge || C.side || all, 0.5, 0.5);
    const faceCell = (a, s) => (a === 0 ? C.side : a === 1 ? (s > 0 ? C.top : C.bottom) : s < 0 ? C.front : C.back) || all;
    const P3 = (a, va, bAx, vb, cAx, vc) => { const p = [0, 0, 0]; p[a] = va; p[bAx] = vb; p[cAx] = vc; return [c[0] + p[0], c[1] + p[1], c[2] + p[2]]; };
    for (let a = 0; a < 3; a++) for (const s of [-1, 1]) {
      const n = [0, 0, 0]; n[a] = s;
      // in-plane axes + uv frame (text reads left-to-right from outside)
      let ra, rs, ua, us;
      if (a === 0) { ra = 2; rs = s > 0 ? -1 : 1; ua = 1; us = 1; } else if (a === 2) { ra = 0; rs = s > 0 ? 1 : -1; ua = 1; us = 1; } else { ra = 0; rs = 1; ua = 2; us = s > 0 ? -1 : 1; }
      const cell = faceCell(a, s), id = [];
      for (const [p, q] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const pr = p * (h[ra] - b), pu = q * (h[ua] - b), pt = [0, 0, 0]; pt[a] = s * h[a]; pt[ra] = pr * rs; pt[ua] = pu * us;
        id.push(this.v(c[0] + pt[0], c[1] + pt[1], c[2] + pt[2], ...n, cuv(cell, (pr / h[ra] + 1) / 2, (pu / h[ua] + 1) / 2)));
      }
      this.quad(...id);
    }
    if (b <= 0) return;
    for (let a = 0; a < 3; a++) for (let bA = a + 1; bA < 3; bA++) {
      const cA = 3 - a - bA;
      for (const sa of [-1, 1]) for (const sb of [-1, 1]) {
        const n = [0, 0, 0]; n[a] = sa * 0.7071; n[bA] = sb * 0.7071;
        const q = [];
        for (const sc of [-1, 1]) {
          q.push(this.v(...P3(a, sa * h[a], bA, sb * (h[bA] - b), cA, sc * (h[cA] - b)), ...n, eu));
          q.push(this.v(...P3(a, sa * (h[a] - b), bA, sb * h[bA], cA, sc * (h[cA] - b)), ...n, eu));
        }
        this.quad(q[0], q[2], q[3], q[1]);
      }
    }
    for (const sx2 of [-1, 1]) for (const sy2 of [-1, 1]) for (const sz2 of [-1, 1]) {
      const n = [sx2 * 0.577, sy2 * 0.577, sz2 * 0.577];
      this.tri(this.v(c[0] + sx2 * h[0], c[1] + sy2 * (h[1] - b), c[2] + sz2 * (h[2] - b), ...n, eu), this.v(c[0] + sx2 * (h[0] - b), c[1] + sy2 * h[1], c[2] + sz2 * (h[2] - b), ...n, eu), this.v(c[0] + sx2 * (h[0] - b), c[1] + sy2 * (h[1] - b), c[2] + sz2 * h[2], ...n, eu));
    }
  }
  // cylinder along axis ('x' | 'y' | 'z') centred at (x, y, z); r2 = top radius (cones)
  cyl(axis, x, y, z, r, len, side = 'METAL', cap = null, seg = 12, r2 = r, vRange = [0, 1], along = false) {
    seg = this.lo ? Math.max(5, seg >> 1) : seg;
    const m = new THREE.Matrix4().makeTranslation(x, y, z);
    if (axis === 'x') m.multiply(new THREE.Matrix4().makeRotationZ(-Math.PI / 2)); else if (axis === 'z') m.multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
    this.with(m, () => {
      const ring = (yy, rr, v) => { const o = []; for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * 2, s = (rr - r) / len; o.push(this.v(Math.cos(a) * rr, yy, Math.sin(a) * rr, Math.cos(a), -s, Math.sin(a), along ? cuv(side, 0.5 - yy / len * (Math.cos(a) >= 0 ? 1 : -1), 0.5 - 0.5 * Math.sin(a)) : cuv(side, i / seg, v))); } return o; };
      const r0 = ring(-len / 2, r, vRange[0]), r1 = ring(len / 2, r2, vRange[1]);
      for (let i = 0; i < seg; i++) this.quad(r0[i], r0[i + 1], r1[i + 1], r1[i]);
      if (cap) for (const [yy, rr, sg] of [[-len / 2, r, -1], [len / 2, r2, 1]]) {
        if (rr < 0.01) continue;
        const ct = this.v(0, yy, 0, 0, sg, 0, cuv(cap, 0.5, 0.5)), o = [];
        for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * 2; o.push(this.v(Math.cos(a) * rr, yy, Math.sin(a) * rr, 0, sg, 0, cuv(cap, 0.5 + Math.cos(a) * 0.48, 0.5 + Math.sin(a) * 0.48 * sg))); }
        for (let i = 0; i < seg; i++) this.tri(ct, o[i], o[i + 1]);
      }
    });
  }
  // box between two points (struts, rails, booms); w across, t thickness (local y before alignment)
  beam(p0, p1, w, t, cell = 'METAL') {
    const a = new THREE.Vector3(...p0), b2 = new THREE.Vector3(...p1), d = b2.clone().sub(a), l = d.length();
    if (l < 1e-3) return;
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), d.normalize());
    const m = new THREE.Matrix4().compose(a.clone().add(b2).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1));
    this.with(m, () => this.box(0, -t / 2, 0, w, t, l, cell, Math.min(w, t) * 0.2));
  }
  // convex polygon (x, y) extruded along z from z0 to z1: caps get `cap`, sides `side`
  prism(pts, z0, z1, side = 'METAL', cap = side) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, y] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    for (const [zz, s] of [[z0, -1], [z1, 1]]) {
      const id = pts.map(([x, y]) => this.v(x, y, zz, 0, 0, s, cuv(cap, s > 0 ? (x - x0) / (x1 - x0) : (x1 - x) / (x1 - x0), (y - y0) / (y1 - y0))));
      for (let i = 1; i + 1 < id.length; i++) this.tri(id[0], id[i], id[i + 1]);
    }
    let cx = 0, cy = 0; for (const [x, y] of pts) { cx += x / pts.length; cy += y / pts.length; }
    for (let i = 0; i < pts.length; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % pts.length];
      let nx = by - ay, ny = -(bx - ax); const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
      if (nx * ((ax + bx) / 2 - cx) + ny * ((ay + by) / 2 - cy) < 0) { nx = -nx; ny = -ny; }
      this.quad(this.v(ax, ay, z0, nx, ny, 0, cuv(side, 0, 0)), this.v(bx, by, z0, nx, ny, 0, cuv(side, 1, 0)), this.v(bx, by, z1, nx, ny, 0, cuv(side, 1, 1)), this.v(ax, ay, z1, nx, ny, 0, cuv(side, 0, 1)));
    }
  }
  wheel(x, z, r, w = 0.35) { if (this.lo) this.box(x, 0, z, w, r * 2, r * 1.7, 'TYRE', 0); else this.cyl('x', x, r, z, r, w, 'TYRE', 'WHEEL', 14); }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.UV, 2));
    if (this.B.some((v) => v)) g.setAttribute('aBone', new THREE.Float32BufferAttribute(this.B, 1));
    g.setIndex(this.P.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(this.I, 1) : new THREE.Uint16BufferAttribute(this.I, 1));
    g.computeBoundingBox(); g.computeBoundingSphere();
    return g;
  }
}

// ------------------------------------------------------------------------------------------------ vehicle models
// nose = -z, wheels on y = 0, metres; `lo` = low detail (no bevels, no small parts)
function cab(g, x, zf, len, w, y0, h, side = 'PAINT') {
  const zc = zf + len / 2;
  g.box(x, y0, zc, w, h * 0.52, len, { all: side, front: 'GRILLE', edge: side });
  g.box(x, y0 + h * 0.52, zc + 0.04, w * 0.96, h * 0.4, len * 0.94, { side: 'CAB_WIN', front: 'CAB_WIN', back: 'CAB_WIN', top: side, edge: 'DARK' }, 0.03);
  g.box(x, y0 + h * 0.92, zc + 0.04, w, h * 0.08, len * 0.98, side);
  if (!g.lo) { for (const s of [-1, 1]) g.box(x + s * (w / 2 + 0.08), y0 + h * 0.55, zf + 0.25, 0.06, 0.35, 0.12, 'DARK'); }
}
const beacon = (g, x, y, z) => { if (!g.lo) g.box(x, y, z, 0.2, 0.16, 0.2, 'AMBER', 0.03); };
const MODELS = {
  tugTBL(g) { // towbarless tug: cradle at the rear (+z) takes the nose wheel, low cab front-left
    g.box(0, 0.3, 0, 2.8, 0.75, 6.2, { all: 'STRIPE', top: 'PAINT', front: 'HAZARD', back: 'HAZARD' }, 0.1);
    for (const s of [-1, 1]) g.box(s * 1.05, 0.25, 3.9, 0.55, 0.6, 1.8, { all: 'PAINT', back: 'HAZARD' });
    g.box(0, 0.1, 3.7, 1.45, 0.14, 1.5, 'DARK');
    g.box(-0.72, 1.05, -2.0, 1.15, 0.55, 1.5, 'PAINT');
    g.box(-0.72, 1.6, -2.0, 1.1, 0.75, 1.42, { all: 'CAB_WIN', top: 'PAINT' }, 0.03);
    g.box(-0.72, 2.35, -2.0, 1.2, 0.08, 1.55, 'PAINT');
    g.box(0.65, 1.05, -1.2, 1.2, 0.22, 2.4, 'GPU_SIDE');
    for (const s of [-1, 1]) for (const zz of [-1.9, 1.9]) g.wheel(s * 1.2, zz, 0.5, 0.42);
    beacon(g, -0.72, 2.43, -2.0);
  },
  tugTB(g) { // conventional tug + towbar (towbar head at z = -8.9 sits on the nose gear)
    g.box(0, 0.35, 0, 2.6, 1.05, 5.6, { all: 'STRIPE', top: 'PAINT', front: 'HAZARD', back: 'HAZARD' }, 0.12);
    g.box(0, 1.4, 1.4, 1.8, 0.22, 1.8, 'PAINT');
    g.box(0, 1.62, 1.4, 1.7, 1.0, 1.7, { all: 'CAB_WIN', top: 'PAINT' }, 0.03);
    g.box(0, 2.62, 1.4, 1.9, 0.1, 1.95, 'PAINT');
    g.box(0, 0.35, -2.95, 1.0, 0.35, 0.3, 'DARK');
    g.beam([0, 0.55, -3.0], [0, 0.42, -8.7], 0.16, 0.14, 'YELLOW');
    g.box(0, 0.25, -8.7, 0.5, 0.25, 0.4, 'DARK');
    if (!g.lo) { for (const s of [-1, 1]) g.cyl('x', s * 0.3, 0.22, -4.2, 0.22, 0.12, 'TYRE', 'WHEEL', 10); }
    for (const s of [-1, 1]) for (const zz of [-1.8, 1.8]) g.wheel(s * 1.12, zz, 0.6, 0.45);
    beacon(g, 0, 2.72, 1.4);
  },
  belt(g, h = 2.0) { // belt loader: conveyor from the rear (low) up to the cargo sill at the front
    g.box(0, 0.3, 0, 2.0, 0.55, 7.0, { all: 'STRIPE', top: 'PAINT', front: 'HAZARD', back: 'CHEVRON' }, 0.08);
    g.box(-0.55, 0.85, 1.9, 0.85, 0.5, 1.2, 'PAINT');
    if (!g.lo) { g.box(-0.55, 1.35, 2.1, 0.5, 0.45, 0.35, 'SEAT'); for (const [px, pz] of [[-0.95, 1.3], [-0.15, 1.3], [-0.95, 2.45], [-0.15, 2.45]]) g.box(px, 1.35, pz, 0.05, 0.95, 0.05, 'DARK'); }
    g.box(-0.55, 2.28, 1.9, 1.0, 0.06, 1.35, 'PAINT');
    const z0 = 3.3, y0 = 0.8, z1 = -3.9, y1 = h, Lb = Math.hypot(z0 - z1, y1 - y0), th = Math.atan2(y1 - y0, z0 - z1);
    const m = new THREE.Matrix4().makeTranslation(0.45, (y0 + y1) / 2, (z0 + z1) / 2).multiply(new THREE.Matrix4().makeRotationX(th));
    g.with(m, () => {
      g.box(0, -0.32, 0, 0.95, 0.32, Lb, { all: 'ALU', top: 'BELT' });
      if (!g.lo) for (const s of [-1, 1]) g.box(s * 0.5, -0.1, 0, 0.05, 0.3, Lb, 'PAINT');
      g.box(0, -0.38, -Lb / 2 + 0.12, 1.05, 0.3, 0.25, 'RUBBER');
    });
    const yb = (zz) => y0 + (z0 - zz) / (z0 - z1) * (y1 - y0) - 0.35;
    for (const zz of [-0.8, -2.8]) for (const s of [-1, 1]) g.beam([0.45 + s * 0.3, 0.85, zz + 0.4], [0.45 + s * 0.3, yb(zz), zz], 0.12, 0.12, 'METAL');
    for (const s of [-1, 1]) for (const zz of [-2.5, 2.5]) g.wheel(s * 0.85, zz, 0.36, 0.3);
    beacon(g, -0.55, 2.35, 1.9);
  },
  cater(g, lift = 0) { // high-lift catering truck: the box (+z, platform end) rises to the door sill
    cab(g, 0, -4.9, 2.0, 2.45, 0.6, 2.5);
    g.box(0, 0.35, 0.3, 2.2, 0.45, 9.2, 'DARK');
    const fl = Math.max(1.3, lift - 0.15);
    if (fl > 1.5) {
      for (const s of [-1, 1]) { g.beam([s * 1.0, 0.9, -2.0], [s * 1.0, fl - 0.05, 3.0], 0.12, 0.16, 'METAL'); g.beam([s * 1.0, 0.9, 3.0], [s * 1.0, fl - 0.05, -2.0], 0.12, 0.16, 'METAL'); }
      g.box(0, 0.8, 0.5, 2.3, 0.12, 5.4, 'METAL');
      if (!g.lo) for (const s of [-1, 1]) for (const zz of [-2.3, 3.6]) g.box(s * 1.35, 0.05, zz, 0.3, 0.8, 0.3, 'HAZARD');
    }
    g.box(0, fl, 0.55, 2.5, 2.55, 5.9, { side: 'CATER', front: 'PANEL', back: 'PANEL', top: 'PAINT', bottom: 'DARK' }, 0.05);
    g.box(0, fl - 0.05, 4.2, 2.5, 0.12, 1.45, 'METAL');
    g.box(0, fl - 0.15, 4.95, 2.5, 0.25, 0.14, 'RUBBER');
    if (!g.lo) for (const s of [-1, 1]) { g.box(s * 1.22, fl + 0.07, 4.2, 0.05, 1.0, 1.4, 'YELLOW', 0.01); }
    for (const s of [-1, 1]) { g.wheel(s * 1.0, -3.4, 0.5, 0.4); g.wheel(s * 0.95, 2.5, 0.5, 0.5); }
    beacon(g, 0, 3.15, -3.9);
  },
  fuel(g) { // airport fuel tanker (bowser)
    cab(g, 0, -5.3, 2.2, 2.5, 0.6, 2.6);
    g.box(0, 0.35, 0.2, 2.3, 0.45, 10.0, 'DARK');
    g.with(new THREE.Matrix4().makeTranslation(0, 2.05, 0.6).multiply(new THREE.Matrix4().makeScale(1.05, 0.88, 1)), () => g.cyl('z', 0, 0, 0, 1.2, 6.6, 'FUEL_TANK', 'PAINT', 18, 1.2, [0, 1], true));
    g.box(0, 3.05, 0.6, 0.7, 0.06, 6.0, 'ALU');
    if (!g.lo) for (const s of [-1, 1]) g.box(s * 0.38, 3.11, 0.6, 0.04, 0.5, 6.0, 'ALU', 0.01);
    g.box(0, 0.6, 4.4, 2.4, 1.7, 1.0, { all: 'PAINT', back: 'SHUTTER' });
    g.box(0, 0.35, 5.0, 2.5, 0.3, 0.12, 'CHEVRON');
    if (!g.lo) g.cyl('x', 0, 2.75, 4.4, 0.42, 1.6, 'RUBBER', 'DARK', 14);
    for (const s of [-1, 1]) { g.wheel(s * 1.0, -3.9, 0.55, 0.4); g.wheel(s * 0.95, 2.55, 0.55, 0.55); g.wheel(s * 0.95, 3.75, 0.55, 0.55); }
    beacon(g, 0, 3.22, -4.2);
  },
  disp(g) { // hydrant dispenser: low truck with filter vessels and a lift platform under the wing
    cab(g, 0, -3.8, 1.8, 2.4, 0.55, 2.2);
    g.box(0, 0.35, 1.0, 2.4, 0.9, 5.6, { all: 'STRIPE', top: 'METAL', back: 'CHEVRON' }, 0.06);
    for (const s of [-1, 1]) g.cyl('y', s * 0.6, 1.95, -0.6, 0.36, 1.3, 'ALU', 'ALU', 12);
    for (const [px, pz] of [[-1, 0.8], [1, 0.8], [-1, 3.3], [1, 3.3]]) g.box(px, 1.25, pz, 0.1, 1.3, 0.1, 'METAL');
    g.box(0, 2.55, 2.05, 2.3, 0.12, 2.8, 'METAL');
    if (!g.lo) for (const s of [-1, 1]) g.box(s * 1.12, 2.67, 2.05, 0.05, 0.95, 2.8, 'YELLOW', 0.01);
    g.cyl('x', 0, 1.75, 3.0, 0.45, 1.4, 'RUBBER', 'DARK', 14);
    for (const s of [-1, 1]) for (const zz of [-2.8, 2.6]) g.wheel(s * 1.0, zz, 0.45, 0.4);
    beacon(g, 0, 2.8, -2.9);
  },
  bus(g) { // low-floor apron bus
    g.box(0, 0.28, 0, 3.0, 0.55, 14, { all: 'PAINT', front: 'GRILLE', back: 'CHEVRON' }, 0.12);
    g.box(0, 0.83, 0, 3.0, 1.95, 13.9, { side: 'BUS_SIDE', front: 'BUS_FRONT', back: 'BUS_FRONT', top: 'PAINT' }, 0.1);
    g.box(0, 2.78, 0, 2.94, 0.2, 13.7, 'PAINT', 0.1);
    if (!g.lo) { g.box(0, 2.98, -2.5, 1.7, 0.3, 2.6, 'METAL'); g.box(0, 2.98, 3.2, 1.7, 0.3, 2.6, 'METAL'); }
    for (const s of [-1, 1]) for (const zz of [-4.7, 4.7]) g.wheel(s * 1.22, zz, 0.45, 0.4);
  },
  bagTrac(g) { // baggage tractor
    g.box(0, 0.28, 0, 1.4, 0.7, 2.8, { all: 'PAINT', front: 'GRILLE', back: 'HAZARD' }, 0.1);
    g.box(0, 0.98, 0.45, 0.8, 0.45, 0.5, 'SEAT');
    for (const [px, pz] of [[-0.62, -0.05], [0.62, -0.05], [-0.62, 1.3], [0.62, 1.3]]) g.box(px, 0.98, pz, 0.06, 1.1, 0.06, 'DARK');
    g.box(0, 2.08, 0.62, 1.45, 0.07, 1.6, 'PAINT');
    for (const s of [-1, 1]) for (const zz of [-0.85, 0.9]) g.wheel(s * 0.62, zz, 0.32, 0.28);
    beacon(g, 0, 2.15, 0.62);
  },
  bagCart(g) { // covered baggage cart, curtains half open over the bags
    g.box(0, 0.33, 0, 1.55, 0.12, 2.6, 'DARK');
    g.box(0, 0.45, 0, 1.5, 1.3, 2.45, { side: 'BAGCART', front: 'PAINT', back: 'PAINT', top: 'PAINT', bottom: 'DARK' }, 0.04);
    g.beam([0, 0.4, -1.3], [0, 0.3, -2.1], 0.08, 0.08, 'DARK');
    for (const s of [-1, 1]) for (const zz of [-0.85, 0.85]) g.wheel(s * 0.66, zz, 0.2, 0.15);
  },
  uld(g) { // LD3 container (contour on -x), 1.53 m deep along z
    g.prism([[-0.78, 0], [0.78, 0], [0.78, 1.63], [-1.23, 1.63], [-1.23, 1.0], [-0.78, 0.6]], -0.76, 0.76, 'ALU', 'ULD_SIDE');
    if (!g.lo) g.box(0.79, 0.08, 0, 0.02, 1.48, 1.4, 'ULD_DOOR', 0);
  },
  uldDolly(g, withUld = true) {
    g.box(0, 0.3, 0, 2.5, 0.14, 1.9, 'METAL');
    if (!g.lo) for (let k = -2; k <= 2; k++) g.box(k * 0.45, 0.44, 0, 0.08, 0.04, 1.8, 'ALU', 0);
    g.beam([0, 0.33, -0.95], [0, 0.3, -1.7], 0.08, 0.08, 'DARK');
    for (const s of [-1, 1]) for (const zz of [-0.65, 0.65]) g.wheel(s * 1.0, zz, 0.2, 0.15);
    if (withUld) g.with(new THREE.Matrix4().makeTranslation(0.2, 0.45, 0), () => MODELS.uld(g));
  },
  dolly(g) { MODELS.uldDolly(g, false); },
  pallet(g) { // PMC pallet under a net on a dolly
    g.box(0, 0.3, 0, 2.6, 0.14, 3.3, 'METAL');
    g.box(0, 0.44, 0, 2.44, 0.06, 3.18, 'ALU', 0);
    g.box(0, 0.5, 0, 2.3, 1.35, 3.0, 'PALLET', 0.12);
    g.beam([0, 0.33, -1.65], [0, 0.3, -2.3], 0.08, 0.08, 'DARK');
    for (const s of [-1, 1]) for (const zz of [-1.1, 1.1]) g.wheel(s * 1.05, zz, 0.2, 0.15);
  },
  kLoader(g, h = 3.0) { // lower-deck container loader: rear platform + front bridge raised to the cargo sill
    g.box(0, 0.3, 0, 3.3, 0.5, 8.0, 'DARK');
    g.box(0, 0.8, 2.1, 3.4, 0.3, 3.7, { all: 'STRIPE', top: 'METAL', back: 'CHEVRON' }, 0.05);
    const fy = Math.max(1.2, h - 0.3);
    for (const s of [-1, 1]) { g.beam([s * 1.4, 0.8, -3.4], [s * 1.4, fy, -0.5], 0.12, 0.18, 'METAL'); g.beam([s * 1.4, 0.8, -0.5], [s * 1.4, fy, -3.4], 0.12, 0.18, 'METAL'); }
    g.box(0, fy, -1.95, 3.4, 0.3, 4.1, { all: 'STRIPE', top: 'METAL', front: 'HAZARD' }, 0.05);
    g.box(0, fy + 0.15, -4.2, 2.4, 0.14, 0.45, 'RUBBER');
    g.box(-1.35, fy + 0.3, -3.5, 0.7, 1.05, 0.8, { all: 'PAINT', front: 'CAB_WIN', side: 'CAB_WIN' });
    if (!g.lo) for (const s of [-1, 1]) g.box(s * 1.66, fy + 0.3, -1.6, 0.05, 0.9, 3.2, 'YELLOW', 0.01);
    for (const s of [-1, 1]) for (const zz of [-3.0, 3.0]) g.wheel(s * 1.45, zz, 0.42, 0.35);
    beacon(g, -1.35, fy + 1.37, -3.5);
  },
  gpu(g) { // diesel ground power unit on a towable chassis
    g.box(0, 0.22, 0, 1.4, 0.15, 2.6, 'DARK');
    g.box(0, 0.37, 0, 1.5, 1.3, 2.7, { side: 'GPU_SIDE', front: 'PANEL', back: 'PANEL', top: 'PAINT' }, 0.08);
    g.beam([0, 0.42, -1.35], [0, 0.25, -2.35], 0.1, 0.1, 'DARK');
    if (!g.lo) { g.cyl('y', 0.2, 1.73, 0.55, 0.36, 0.14, 'RUBBER', 'RUBBER', 14); g.cyl('y', -0.45, 1.85, -0.9, 0.05, 0.3, 'DARK', null, 6); }
    for (const s of [-1, 1]) for (const zz of [-0.9, 0.9]) g.wheel(s * 0.72, zz, 0.28, 0.2);
  },
  stairs(g, h = 3.4) { // self-propelled passenger stairs: platform at the front (-z) at the door sill
    g.box(0, 0.3, 0, 2.3, 0.6, 7.6, { all: 'STRIPE', back: 'CHEVRON' }, 0.08);
    const ch = Math.min(1.9, h - 1.2);
    cab(g, -0.3, -3.8, 1.7, 1.6, 0.6, ch);
    const run = (h - 0.95) * 1.3, zp = -2.55, zr = zp + run;
    g.box(0, h - 0.12, -3.2, 1.7, 0.12, 1.3, { all: 'METAL', front: 'RUBBER' });
    for (const [px, pz] of [[-0.75, -3.75], [0.75, -3.75], [-0.75, -2.65], [0.75, -2.65]]) g.box(px, 0.9, pz, 0.12, h - 1.0, 0.12, 'METAL');
    const n = Math.max(4, Math.round((h - 0.95) / 0.21));
    if (g.lo) g.beam([0, h - 0.1, zp], [0, 0.95, zr], 1.4, 0.15, 'METAL');
    else for (let k = 1; k < n; k++) { const f = k / n; g.box(0, h - (h - 0.95) * f - 0.05, zp + run * f, 1.35, 0.05, 0.3, 'METAL', 0.01); }
    for (const s of [-1, 1]) {
      g.beam([s * 0.75, h, zp], [s * 0.75, 0.95, zr], 0.1, 0.38, 'STRIPE');
      g.beam([s * 0.78, h + 1.0, zp - 0.4], [s * 0.78, 1.95, zr], 0.05, 0.05, 'ALU');
      if (!g.lo) for (let k = 0; k <= 4; k++) { const f = k / 4; g.box(s * 0.78, h - (h - 0.95) * f, zp + run * f, 0.04, 1.0, 0.04, 'ALU', 0); }
      g.box(s * 0.82, h, -3.2, 0.05, 1.0, 1.3, 'ALU', 0);
    }
    for (const s of [-1, 1]) for (const zz of [-2.6, 2.7]) g.wheel(s * 0.98, zz, 0.4, 0.32);
    beacon(g, -0.3, 0.6 + ch + 0.05, -3.0);
  },
  lav(g, water = false) { // lavatory / potable water service truck
    cab(g, 0, -3.3, 1.8, 2.2, 0.55, 2.3);
    g.box(0, 0.35, 0.3, 2.0, 0.4, 6.4, 'DARK');
    if (water) g.box(0, 0.75, 0.6, 2.1, 1.5, 3.0, { side: 'WATER', front: 'PAINT', back: 'PANEL', top: 'PAINT' }, 0.1);
    else g.with(new THREE.Matrix4().makeTranslation(0, 1.55, 0.6), () => g.cyl('z', 0, 0, 0, 0.82, 3.0, 'LAV', 'PAINT', 16, 0.82, [0, 1], true));
    g.box(0, 0.7, 2.75, 2.1, 1.2, 0.9, { all: 'PAINT', back: 'SHUTTER' });
    g.box(0, 2.25, 2.75, 1.8, 0.1, 1.1, 'METAL');
    if (!g.lo) for (const s of [-1, 1]) g.box(s * 0.88, 2.35, 2.75, 0.04, 0.9, 1.1, 'YELLOW', 0.01);
    for (const s of [-1, 1]) for (const zz of [-2.3, 2.0]) g.wheel(s * 0.9, zz, 0.42, 0.35);
    beacon(g, 0, 2.86, -2.4);
  },
  water(g) { MODELS.lav(g, true); },
  follow(g) { // follow-me SUV
    g.box(0, 0.3, 0, 1.9, 0.78, 4.7, { side: 'FOLLOW', front: 'GRILLE', back: 'CHEVRON', top: 'YELLOW', edge: 'YELLOW' }, 0.14);
    g.box(0, 1.06, 0.3, 1.8, 0.66, 3.0, { side: 'WINDOW_SIDE', front: 'GLASS', back: 'GLASS', top: 'YELLOW', edge: 'YELLOW' }, 0.12);
    g.box(0, 1.72, 0.45, 1.3, 0.34, 0.22, { all: 'YELLOW', front: 'FOLLOW_SIGN', back: 'FOLLOW_SIGN' }, 0.03);
    g.box(0, 1.72, 1.1, 1.2, 0.1, 0.25, 'AMBER', 0.03);
    for (const s of [-1, 1]) for (const zz of [-1.45, 1.45]) g.wheel(s * 0.82, zz, 0.36, 0.26);
  },
  deice(g) { // de-icing truck: tank body, folded boom, operator basket over the cab
    cab(g, 0, -5.0, 2.0, 2.5, 0.6, 2.5);
    g.box(0, 0.35, 0.2, 2.3, 0.45, 9.6, 'DARK');
    g.box(0, 0.8, 1.1, 2.5, 2.1, 5.6, { side: 'DEICE', front: 'PANEL', back: 'SHUTTER', top: 'PAINT' }, 0.1);
    g.beam([0, 3.05, 3.4], [0, 3.35, -3.4], 0.45, 0.4, 'PAINT');
    g.beam([0, 3.0, 3.4], [0, 2.95, 1.8], 0.5, 0.5, 'METAL');
    g.box(0, 3.25, -4.0, 1.3, 1.2, 1.3, { all: 'PAINT', side: 'CAB_WIN', front: 'CAB_WIN' }, 0.06);
    for (const s of [-1, 1]) { g.wheel(s * 1.0, -3.8, 0.55, 0.4); g.wheel(s * 0.95, 2.6, 0.55, 0.55); g.wheel(s * 0.95, 3.8, 0.55, 0.55); }
    beacon(g, 0.5, 3.15, -3.6);
  },
  fire(g) { // ARFF 6x6 crash tender
    g.box(0, 0.55, 1.0, 3.0, 1.9, 9.0, { side: 'FIRE_SIDE', back: 'SHUTTER', top: 'RED', front: 'RED', edge: 'RED' }, 0.12);
    g.box(0, 2.45, 1.0, 2.9, 0.85, 8.8, { all: 'RED', side: 'SHUTTER' }, 0.1);
    g.box(0, 0.55, -4.45, 3.0, 1.25, 2.3, { all: 'RED', front: 'GRILLE' }, 0.12);
    g.box(0, 1.8, -4.4, 2.92, 1.3, 2.2, { all: 'CAB_WIN', top: 'RED', back: 'RED', edge: 'RED' }, 0.06);
    g.box(0, 3.1, -4.35, 3.0, 0.14, 2.35, 'RED');
    g.cyl('y', 0, 3.45, -3.7, 0.3, 0.45, 'METAL', 'METAL', 10);
    g.beam([0, 3.6, -3.7], [0, 3.55, -5.6], 0.14, 0.14, 'METAL');
    g.box(0, 3.24, -5.1, 2.0, 0.14, 0.32, { all: 'BLUE', top: 'RED' }, 0.03);
    g.box(0, 3.3, 3.0, 1.6, 0.3, 3.0, 'ALU');
    for (const s of [-1, 1]) for (const zz of [-3.9, 1.7, 3.5]) g.wheel(s * 1.24, zz, 0.68, 0.55);
  },
  chocks(g) { // a pair of wheel chocks (either side of the tyre, along z)
    for (const zz of [-0.62, 0.62]) { const s = Math.sign(zz); g.with(new THREE.Matrix4().makeTranslation(0, 0, zz), () => g.prism([[-0.25 * s, 0], [0.25 * s, 0], [0.1 * s, 0.2], [-0.1 * s, 0.2]].map(([z, y]) => [z, y]), -0.2, 0.2, 'CHOCK', 'CHOCK')); }
  },
  cone(g) {
    g.box(0, 0, 0, 0.38, 0.04, 0.38, 'RUBBER', 0.01);
    g.cyl('y', 0, 0.39, 0, 0.17, 0.7, 'CONE', null, 10, 0.03);
  },
};
// the chock prism is built in (x, y) — rotate so it spans the tyre along z
const _chock = MODELS.chocks;
MODELS.chocks = (g) => g.with(new THREE.Matrix4().makeRotationY(Math.PI / 2), () => _chock(g));
MODELS.bagTrain = (g, n = 3) => { MODELS.bagTrac(g); for (let k = 0; k < n; k++) g.with(new THREE.Matrix4().makeTranslation(0, 0, 3.75 + k * 3.25), () => MODELS.bagCart(g)); };
MODELS.palletTrain = (g, n = 3) => { MODELS.bagTrac(g); for (let k = 0; k < n; k++) g.with(new THREE.Matrix4().makeTranslation(0, 0, 4.2 + k * 3.7), () => MODELS.pallet(g)); };
MODELS.uldTrain = (g, n = 3) => { MODELS.bagTrac(g); for (let k = 0; k < n; k++) g.with(new THREE.Matrix4().makeTranslation(0, 0, 3.3 + k * 2.75), () => MODELS.uldDolly(g)); };

const geoCache = new Map();
// key 'type' or 'type@param' (belt / cater / stairs / kLoader heights, rounded to 0.1 m)
export function gseGeo(key, lo = false) {
  const k = key + (lo ? ':lo' : '') + (fgReady() ? ':fg' : '');
  if (geoCache.has(k)) return geoCache.get(k);
  const [t, p] = key.split('@'), fg = fgseGeo(t, p != null ? +p : undefined, lo); // (FlightGear model, else the procedural one)
  if (fg) { geoCache.set(k, fg); return fg; }
  const g = new GB(lo);
  MODELS[t](g, p != null ? +p : undefined);
  const geo = g.geo();
  geoCache.set(k, geo);
  return geo;
}
// footprint half extents (x, z), centre offset (z) and height of a model (oriented-box checks)
const fpCache = new Map();
function footprint(key) {
  const ck = key + (fgReady() ? ':fg' : '');
  if (fpCache.has(ck)) return fpCache.get(ck);
  const bb = gseGeo(key, !fgReady()).boundingBox, f = { hx: Math.max(-bb.min.x, bb.max.x), z0: bb.min.z, z1: bb.max.z, h: bb.max.y };
  fpCache.set(ck, f);
  return f;
}

// ------------------------------------------------------------------------------------------------ crew
// bones: 0 body, 1 head, 2 / 3 left / right arm, 4 / 5 left / right leg, 6 / 7 wands (left / right hand)
let crewGeoC = null;
function crewGeo() {
  if (crewGeoC) return crewGeoC;
  const g = new GB(false);
  const B = (bone, fn) => { g.bone = bone; fn(); g.bone = 0; };
  for (const s of [-1, 1]) B(s < 0 ? 4 : 5, () => {
    g.box(s * 0.1, 0.1, 0, 0.15, 0.82, 0.18, { all: 'TROUSERS', top: 'TROUSERS' }, 0.04);
    g.box(s * 0.1, 0, -0.04, 0.13, 0.1, 0.27, 'BOOT', 0.03);
  });
  g.box(0, 0.86, 0, 0.36, 0.2, 0.21, 'TROUSERS', 0.05);
  g.box(0, 1.04, 0, 0.4, 0.42, 0.24, { side: 'VEST', front: 'VEST', back: 'VEST', top: 'VEST', bottom: 'SHIRT', edge: 'VEST' }, 0.07);
  g.box(0, 1.44, 0, 0.36, 0.08, 0.2, 'VEST', 0.03);
  B(1, () => {
    g.box(0, 1.49, 0, 0.1, 0.07, 0.1, 'SKIN', 0.02);
    g.box(0, 1.55, 0, 0.19, 0.24, 0.21, { all: 'SKIN', top: 'HAIR', back: 'HAIR' }, 0.06);
    for (const s of [-1, 1]) g.cyl('x', s * 0.105, 1.66, 0.0, 0.055, 0.05, 'EARDEF', 'EARDEF', 8);
    g.beam([-0.11, 1.68, 0], [0.11, 1.68, 0], 0.03, 0.03, 'DARK');
    g.box(0, 1.77, 0.01, 0.17, 0.03, 0.17, 'HAIR', 0.01);
  });
  for (const s of [-1, 1]) B(s < 0 ? 2 : 3, () => {
    g.box(s * 0.25, 0.86, 0, 0.1, 0.58, 0.11, { all: 'VEST', bottom: 'GLOVE' }, 0.03);
    g.box(s * 0.25, 0.77, -0.01, 0.08, 0.1, 0.09, 'GLOVE', 0.02);
  });
  for (const s of [-1, 1]) B(s < 0 ? 6 : 7, () => g.cyl('y', s * 0.25, 0.56, -0.01, 0.025, 0.42, 'WAND', 'WAND', 6));
  crewGeoC = g.geo();
  return crewGeoC;
}
// crew modes: 0 idle, 1 walk (path length aAnim.z), 2 marshaller, 3 wing walker, 4 loader, 5 headset at the nose
const CREW_VS = /* glsl */ `
attribute float aBone; attribute vec4 aAnim; uniform float uTime;
mat3 rX(float a) { float c = cos(a), s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }
mat3 rZ(float a) { float c = cos(a), s = sin(a); return mat3(c, s, 0.0, -s, c, 0.0, 0.0, 0.0, 1.0); }
mat3 rY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); }
void crewPose(vec3 p, vec3 n, out vec3 po, out vec3 no) {
  float mode = aAnim.x, t = uTime + aAnim.y * 7.0, b = aBone;
  float side = (b == 2.0 || b == 4.0 || b == 6.0) ? -1.0 : 1.0;
  bool arm = b == 2.0 || b == 3.0 || b == 6.0 || b == 7.0, leg = b == 4.0 || b == 5.0, wand = b >= 6.0;
  vec3 piv = arm ? vec3(side * 0.25, 1.42, 0.0) : leg ? vec3(side * 0.1, 0.92, 0.0) : vec3(0.0, 1.5, 0.0);
  mat3 R = mat3(1.0);
  float torso = 0.0;
  if (mode < 0.5) { // idle: weight shift, arms hang
    if (arm) R = rX(0.06 * sin(t * 0.9 + side)) * rZ(side * 0.08);
    if (b == 1.0) R = rY(0.35 * sin(t * 0.21));
  } else if (mode < 1.5) { // walk
    float w = sin(t * 5.2);
    if (leg) R = rX(0.42 * w * side);
    if (arm) R = rX(-0.38 * w * side) * rZ(side * 0.06);
  } else if (mode < 2.5) { // marshaller: wands overhead, "come ahead" beckoning
    if (arm) R = rZ(side * (2.35 + 0.45 * sin(t * 2.6))) * rX(0.25);
  } else if (mode < 3.5) { // wing walker: right arm out with the wand, slow sweep
    if (arm && side > 0.0) R = rZ(1.45 + 0.12 * sin(t * 1.3));
    else if (arm) R = rZ(-0.1);
  } else if (mode < 4.5) { // loader: stooping and lifting bags
    float c = sin(t * 1.9);
    torso = 0.32 + 0.22 * c;
    if (arm) R = rX(0.9 + 0.5 * c);
  } else { // headset / talking to the flight deck: right hand at the ear, head up
    if (arm && side > 0.0) R = rX(0.55 + 0.12 * sin(t * 1.7));
    if (b == 1.0) R = rX(-0.25);
  }
  if (wand && mode < 1.5) { po = vec3(piv.x, 1.0, 0.0); no = n; return; } // wands only for marshallers / wing walkers
  if (wand && mode > 2.5 && side < 0.0) { po = vec3(piv.x, 1.0, 0.0); no = n; return; }
  vec3 q = R * (p - piv) + piv;
  vec3 m = R * n;
  if (!leg && torso != 0.0) { vec3 hp = vec3(0.0, 0.92, 0.0); mat3 T = rX(torso); q = T * (q - hp) + hp; m = T * m; }
  // walking: along the instance -z, there and back over aAnim.z metres (turning at the ends)
  if (mode > 0.5 && mode < 1.5) {
    float L = max(aAnim.z, 1.0), ph = fract(uTime * 1.25 / (2.0 * L) + aAnim.y);
    float back = step(0.5, ph), off = (back > 0.5 ? (1.0 - ph) : ph) * 2.0 * L;
    mat3 F = rY(back * 3.14159265);
    q = F * q; m = F * m;
    q.z -= off;
  }
  po = q; no = m;
}
`;

// ------------------------------------------------------------------------------------------------ materials
let mats = null;
function materials(gen) {
  if (mats) return mats;
  const map = atlas();
  // night: lit by the apron flood-light pools (aptdecor.js)
  const pu = gen ? poolUniforms(gen) : null, pp = pu ? POOL_PARS : '', pe = pu ? POOL_EMIS : '';
  const colorFrag = 'vec4 gTex = texture2D(map, vMapUv); diffuseColor *= gTex; float gTint = step(0.75, vMapUv.y); float gEm = step(0.875, vMapUv.x) * (1.0 - gTint);';
  const tintFrag = (src) => `#if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR ) || defined( USE_COLOR_ALPHA )\n diffuseColor.rgb *= mix(vec3(1.0), ${src}, gTint);\n#endif`;
  const rough = 'float gGlass = step(vMapUv.x, 0.25) * step(0.625, vMapUv.y) * step(vMapUv.y, 0.75); roughnessFactor = mix(roughnessFactor, 0.12, gGlass);';
  const emis = 'totalEmissiveRadiance += gTex.rgb * gEm * uNight * 3.0;';
  // detailed instanced vehicles
  const inst = new THREE.MeshStandardMaterial({ map, roughness: 0.5, metalness: 0.12 });
  extendStandard(inst, { uniforms: { ...pu }, fragPars: pp, color: colorFrag, rough, emissive: emis + pe, key: 'gse-inst', onShader: (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', tintFrag('vColor.rgb')); } });
  // merged far vehicles: per-vertex tint + centre (dropped where the detailed instance is drawn)
  const far = new THREE.MeshStandardMaterial({ map, roughness: 0.55, metalness: 0.1, vertexColors: true });
  const uNear = { value: NEAR }, uFar = { value: FAR };
  extendStandard(far, { uniforms: { uGseNear: uNear, uGseFar: uFar, ...pu }, fragPars: pp, vertexPars: 'attribute vec3 aCtr; uniform float uGseNear; uniform float uGseFar;',
    vertexMain: '{ vec3 cw = (modelMatrix * vec4(aCtr, 1.0)).xyz; float dd = distance(cw, cameraPosition); if (dd < uGseNear || dd > uGseFar) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }',
    color: colorFrag, rough, emissive: emis + pe, key: 'gse-far', onShader: (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', tintFrag('vColor.rgb')); } });
  // crew: vertex animation, cut beyond CREW m
  const crew = new THREE.MeshStandardMaterial({ map, roughness: 0.75, metalness: 0 });
  // (fluorescent vests: a little self-glow by day)
  extendStandard(crew, { uniforms: { ...pu }, fragPars: pp, vertexPars: CREW_VS, color: colorFrag, emissive: emis + pe + ' totalEmissiveRadiance += diffuseColor.rgb * 0.22 * step(vMapUv.x, 0.125) * step(0.75, vMapUv.y) * step(vMapUv.y, 0.875) * (1.0 - 0.7 * uNight);', key: 'gse-crew',
    vertexMain: `{ vec4 io = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0); if (distance(io.xyz, cameraPosition) > ${CREW.toFixed(1)}) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }`,
    onShader: (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal; vec3 crewP;\n{ crewPose(position, normal, crewP, objectNormal); }\n#ifdef USE_TANGENT\nvec3 objectTangent = vec3( tangent.xyz );\n#endif')
        .replace('#include <begin_vertex>', 'vec3 transformed = crewP;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', tintFrag('vColor.rgb'));
    } });
  // FlightGear vehicles: own atlas, own paint (no operator tint)
  const fgMap = typeof document !== 'undefined' && fgseTexture(), noTint = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', ''); };
  const fg = new THREE.MeshStandardMaterial({ map: fgMap || null, roughness: 0.55, metalness: 0.05 });
  extendStandard(fg, { uniforms: { ...pu }, fragPars: pp, emissive: pe, key: 'gse-fg', onShader: noTint });
  const fgFar = new THREE.MeshStandardMaterial({ map: fgMap || null, roughness: 0.6, metalness: 0.05 });
  extendStandard(fgFar, { uniforms: { uGseNear: uNear, uGseFar: uFar, ...pu }, fragPars: pp, emissive: pe, key: 'gse-fg-far', vertexPars: 'attribute vec3 aCtr; uniform float uGseNear; uniform float uGseFar;',
    vertexMain: '{ vec3 cw = (modelMatrix * vec4(aCtr, 1.0)).xyz; float dd = distance(cw, cameraPosition); if (dd < uGseNear || dd > uGseFar) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }' });
  mats = { inst, far, crew, uNear, uFar, fg, fgFar };
  return mats;
}

// ------------------------------------------------------------------------------------------------ placement
// per aircraft type, as fractions of the model length from the nose tip (x) and metres to starboard (+) / port (-):
// hw fuselage half width, dw the same at the forward door, L1 / L2 port doors (measured on the painted doors of airliners.bin), cat catering door (starboard), sill door sill height, fc / ac forward /
// aft cargo door (starboard), cs cargo sill, fuel [x, side] tanker / dispenser spot, ng / mg nose / main gear, track
// main gear half track, eng engines [x, side], wide (container loaders + hydrant dispenser + towbar tug)
const AC = {
  a320: { hw: 2.0, dw: 1.9, L1: 0.1338, L2: 0.7793, cat: 0.7793, sill: 3.75, fc: 0.2168, ac: 0.66, cs: 2.05, fuel: [0.3, 9.6], ng: 0.135, mg: 0.47, track: 3.8, eng: [[0.36, 5.75]], wide: false },
  b737: { hw: 1.9, dw: 1.72, L1: 0.1324, L2: 0.7937, cat: 0.7937, sill: 3.2, fc: 0.2557, ac: 0.69, cs: 1.85, fuel: [0.3, 10.2], ng: 0.125, mg: 0.52, track: 2.9, eng: [[0.36, 4.9]], wide: false },
  b77f: { hw: 3.1, dw: 2.7, L1: 0.1109, L2: 0.27, cat: 0.27, sill: 5.15, fc: 0.1924, ac: 0.72, cs: 2.9, md: 0.76, mds: 5.2, fuel: [0.47, -13.5], ng: 0.097, mg: 0.5, track: 5.5, eng: [[0.38, 9.6]], wide: true, cargo: true },
  b779: { hw: 3.1, dw: 2.7, L1: 0.0916, L2: 0.2268, cat: 0.2268, cat2: 0.81, sill: 5.25, fc: 0.1589, ac: 0.7, cs: 2.95, fuel: [0.44, -14.5], ng: 0.086, mg: 0.51, track: 5.5, eng: [[0.37, 9.6]], wide: true },
  b744: { hw: 3.25, dw: 2.9, L1: 0.1326, L2: 0.2609, cat: 0.2609, cat2: 0.85, sill: 5.4, fc: 0.1876, ac: 0.7, cs: 3.35, fuel: [0.48, -15.8], ng: 0.107, mg: 0.48, track: 5.6, eng: [[0.38, 12], [0.47, 21.2]], wide: true },
  a380: { hw: 3.6, dw: 2.9, L1: 0.088, L2: 0.2256, cat: 0.2256, cat2: 0.83, sill: 5.8, fc: 0.1609, ac: 0.7, cs: 3.5, fuel: [0.51, -20.3], ng: 0.084, mg: 0.55, track: 6.2, eng: [[0.38, 15.6], [0.47, 25.7]], wide: true },
};
// generic operator paint (no real company marks): tug / loader / GPU colour, truck body colour, bus colour
const OPS = [
  { tug: [0.95, 0.72, 0.08], body: [0.95, 0.95, 0.94], bus: [0.82, 0.88, 0.97], vest: [0.72, 1, 0.02] },
  { tug: [0.97, 0.97, 0.95], body: [0.97, 0.97, 0.96], bus: [0.96, 0.96, 0.95], vest: [1, 0.22, 0.01] },
  { tug: [0.92, 0.42, 0.1], body: [0.96, 0.9, 0.82], bus: [0.97, 0.86, 0.7], vest: [0.72, 1, 0.02] },
  { tug: [0.2, 0.42, 0.75], body: [0.9, 0.94, 0.98], bus: [0.7, 0.82, 0.96], vest: [0.72, 1, 0.02] },
];
const WHITE = [1, 1, 1];

// oriented boxes: { x, z, c, s (cos / sin of the yaw), hx, hz (half extents), cz (local centre z) }
function obb(key, x, z, yaw, pad = 0) {
  const f = footprint(key), c = Math.cos(yaw), s = Math.sin(yaw), cz = (f.z0 + f.z1) / 2;
  // local (0, 0, cz) -> world: x' = x + s*cz, z' = z + c*cz (Y rotation: local z axis = (sin, cos))
  return { x: x + s * cz, z: z + c * cz, ax: [c, -s], az: [s, c], hx: f.hx + pad, hz: (f.z1 - f.z0) / 2 + pad, h: f.h };
}
function obbHit(A, B) {
  const dx = B.x - A.x, dz = B.z - A.z;
  if (Math.abs(dx) > A.hx + A.hz + B.hx + B.hz || Math.abs(dz) > A.hx + A.hz + B.hx + B.hz) return false;
  for (const [ux, uz] of [A.ax, A.az, B.ax, B.az]) {
    const pa = A.hx * Math.abs(A.ax[0] * ux + A.ax[1] * uz) + A.hz * Math.abs(A.az[0] * ux + A.az[1] * uz);
    const pb = B.hx * Math.abs(B.ax[0] * ux + B.ax[1] * uz) + B.hz * Math.abs(B.az[0] * ux + B.az[1] * uz);
    if (Math.abs(dx * ux + dz * uz) > pa + pb) return false;
  }
  return true;
}
const rect = (x, z, ax, hx, hz, h = 99) => ({ x, z, ax: [ax[1], -ax[0]], az: [ax[0], ax[1]], hx, hz, h }); // ax = unit along z-extent

// aircraft keep-out boxes: fuselage, engines, wing (only for tall vehicles), tail plane
function acBoxes(p, m, T) {
  const L = m.len, dx = p.dx, dz = p.dz, rx = -dz, rz = dx, at = (f, s) => [p.x - dx * L * f + rx * s, p.z - dz * L * f + rz * s];
  const o = [];
  const [fx, fz] = at(0.5, 0); o.push({ ...rect(fx, fz, [dx, dz], T.hw - 0.15, L / 2), kind: 'fus' });
  for (const [ef, es] of T.eng) for (const sg of [-1, 1]) { const [x, z] = at(ef, es * sg); o.push({ ...rect(x, z, [dx, dz], T.wide ? 1.9 : 1.2, T.wide ? 3.4 : 2.2), kind: 'eng' }); }
  // wing: a box per side from the root to the tip, swept (centre ~ 0.47 L), only blocks vehicles taller than the clearance
  const span = m.span / 2, clr = T.wide ? 4.2 : 2.7;
  for (const sg of [-1, 1]) for (const k of [0, 1, 2]) { const s0 = T.hw + (span - T.hw) * k / 3, s1 = T.hw + (span - T.hw) * (k + 1) / 3, sm = (s0 + s1) / 2, fm = 0.445 + 0.125 * (sm / span); const [x, z] = at(fm, sm * sg); o.push({ ...rect(x, z, [dx, dz], (s1 - s0) / 2, L * (0.105 - 0.07 * sm / span)), kind: 'wing', clr }); }
  const [tx, tz] = at(0.93, 0); o.push({ ...rect(tx, tz, [dx, dz], m.span * 0.2, L * 0.06), kind: 'tail', clr: T.wide ? 6 : 4.5 });
  return o;
}

// gen = AirportGen, b = built airport, ctx: { place, M, starts, reserved, empty, veh0 (authored [type, x, y, z, yaw]), rng, yF, w }
export function placeGSE(gen, b, ctx) {
  const { place, M, empty, rng, w } = ctx, a = b.a, R = b.R;
  const op0 = OPS[(a.id.charCodeAt(2) + a.id.charCodeAt(3)) % OPS.length], op1 = OPS[(a.id.charCodeAt(1) + a.id.charCodeAt(3) + 1) % OPS.length];
  const V = [], crew = [], keep = []; // keep: all accepted boxes (vehicles, aircraft, bridge feet)
  const acB = [];
  for (const p of place) { const T = AC[p.m] || AC.a320; for (const o of acBoxes(p, M[p.m], T)) { o.p = p; acB.push(o); } }
  const feet = (b.bridgeFeet || []).concat((b.mastFeet || []).map(([x, z, r]) => rect(x, z, [1, 0], r + 0.3, r + 0.3))); // (+ light mast poles, aptdecor.js)
  const bR = (b.bldRings || []).map((r) => { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const [x, z] of r) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } return { r, x0, x1, z0, z1 }; });
  const pipF = (pts, x, z) => { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, zi] = pts[i], [xj, zj] = pts[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
  for (const D of b.depots || []) { const c = D.front.clone().addScaledVector(D.out, 5); keep.push(rect(c.x, c.z, [D.out.x, D.out.z], D.w / 2 + 3, 24)); }
  const inBld = (x, z) => bR.some((q) => x > q.x0 && x < q.x1 && z > q.z0 && z < q.z1 && pipF(q.r, x, z));
  const corners = (B) => { const o = []; for (const sx of [-1, 1]) for (const sz of [-1, 1]) o.push([B.x + B.ax[0] * B.hx * sx + B.az[0] * B.hz * sz, B.z + B.ax[1] * B.hx * sx + B.az[1] * B.hz * sz]); o.push([B.x, B.z]); return o; };
  const startsNear = (x, z) => (ctx.reserved && ctx.reserved(x, z)) || ctx.starts.some((q) => Math.hypot(q.x - x, q.z - z) < 14);
  // try to add a vehicle; own = the served aircraft (contact allowed: its fuselage only touched by design)
  const add = (key, x, z, yaw, col, own = null, opt = {}) => {
    const B = obb(key, x, z, yaw, 0.15);
    for (const [cx, cz] of corners(B)) { const v = R.at(cx, cz); if ((!v && !opt.ground) || v === 3 || inBld(cx, cz)) return false; }
    if (startsNear(B.x, B.z)) return false;
    for (const o of acB) {
      if (o.p === own && opt.touch && o.kind === 'fus') continue;
      if ((o.kind === 'wing' || o.kind === 'tail') && B.h < o.clr) continue;
      if (obbHit(B, o)) return false;
    }
    for (const f of feet) if ((!f.clr || B.h > f.clr) && obbHit(B, f)) return false;
    for (const q of keep) if (obbHit(B, q)) return false;
    keep.push(B);
    V.push({ key, x, z, yaw, col, B, beacon: opt.beacon });
    return true;
  };
  const person = (x, z, yaw, mode, vest, walk = 0) => {
    if (!R.at(x, z) || inBld(x, z)) return false;
    const P = rect(x, z, [Math.sin(yaw), Math.cos(yaw)], 0.3, 0.3);
    for (const q of keep) if (obbHit(P, q)) return false;
    for (const o of acB) if (o.kind === 'eng' && obbHit(P, o)) return false;
    if (walk) { // the whole path clear
      for (let d = 0; d <= walk; d += 1.5) { const px = x - Math.sin(yaw) * d, pz = z - Math.cos(yaw) * d; if (!R.at(px, pz) || inBld(px, pz)) return false; const Q = rect(px, pz, [1, 0], 0.35, 0.35); if (keep.some((q) => obbHit(Q, q)) || acB.some((o) => o.kind === 'eng' && obbHit(Q, o))) return false; }
    }
    crew.push([x, z, yaw, mode, rng(), walk, vest]);
    return true;
  };
  // orientation helpers: local -z (nose) / +z (tail) along a world direction; centre so that end touches a point
  const yawNose = (ux, uz) => Math.atan2(-ux, -uz), yawTail = (ux, uz) => Math.atan2(ux, uz);
  const noseTo = (key, px, pz, ux, uz) => { const f = footprint(key); return [px + ux * f.z0, pz + uz * f.z0, yawNose(ux, uz)]; };
  const tailTo = (key, px, pz, ux, uz) => { const f = footprint(key); return [px - ux * f.z1, pz - uz * f.z1, yawTail(ux, uz)]; };
  const rot = (ux, uz, a) => [ux * Math.cos(a) - uz * Math.sin(a), ux * Math.sin(a) + uz * Math.cos(a)];
  const served = place.filter((p) => p.s && AC[p.m]);
  for (const p of served) {
    const T = AC[p.m], m = M[p.m], L = m.len, dx = p.dx, dz = p.dz, rx = -dz, rz = dx;
    const yawAc = yawNose(dx, dz);
    const at = (f, s) => [p.x - dx * L * f + rx * s, p.z - dz * L * f + rz * s];
    const face = (x, z, tx, tz) => yawNose(tx - x, tz - z);
    const op = rng() < 0.7 ? op0 : op1, vest = op.vest;
    const r = rng();
    const state = T.cargo ? (r < 0.7 ? 'cargo' : 'night') : !p.s.gate ? (r < 0.75 ? 'remote' : 'night') : r < 0.55 ? 'turn' : r < 0.85 ? 'push' : 'night';
    p.gseState = state;
    // chocks: nose gear + both main gears, cones: wingtips, engines, tail
    const ngX = (ctx.NOSEGEAR[p.m] || 5) / L;
    for (const [f, s] of [[ngX, 0], [T.mg, T.track], [T.mg, -T.track]]) { const [x, z] = at(f, s); V.push({ key: 'chocks', x, z, yaw: yawAc, col: WHITE, small: true }); }
    if (state !== 'turn' || rng() < 0.6) {
      const cones = [[0.52, m.span / 2 - 0.6], [0.52, -m.span / 2 + 0.6], [1.03, 0]];
      for (const [ef, es] of T.eng) { cones.push([ef - 0.08, es]); cones.push([ef - 0.08, -es]); }
      for (const [f, s] of cones) { const [x, z] = at(f, s), v = R.at(x, z); if (v && v !== 3 && !inBld(x, z)) V.push({ key: 'cone', x, z, yaw: rng() * 6, col: WHITE, small: true }); }
    }
    const gpu = () => { const [gx, gz] = at(ngX + 0.035, T.hw + 2.4); return add('gpu', gx, gz, yawAc + Math.PI, op.tug, p); };
    // a hold: belt loader (narrow) / container loader (wide) nose on the starboard cargo door, train beside it
    const hold = (f, aft) => {
      const key = T.wide ? `kLoader@${T.cs.toFixed(1)}` : `belt@${T.cs.toFixed(1)}`;
      const [ux, uz] = T.wide ? [-rx, -rz] : rot(-rx, -rz, aft ? 0.32 : -0.32); // towards the skin, leaning
      const [sx, sz] = at(f, T.hw + 0.2), [cx, cz, yaw] = noseTo(key, sx, sz, ux, uz);
      if (!add(key, cx, cz, yaw, op.tug, p, { touch: true, beacon: true })) return false;
      const fp = footprint(key), lat = T.hw + (fp.z1 - fp.z0) + (T.wide ? 5.5 : 3.6);
      const [tx, tz] = at(f + (aft ? -0.015 : 0.02), lat);
      const train = T.wide ? 'uldTrain' : aft ? 'bagTrain@2' : 'bagTrain';
      add(train, tx, tz, yawAc, op.tug, p, { beacon: true });
      // loaders: one at the belt foot / loader rear, one at the carts
      const bx = cx - ux * (fp.z1 + 0.7), bz = cz - uz * (fp.z1 + 0.7);
      person(bx + uz * 0.9, bz - ux * 0.9, face(bx, bz, sx, sz), 4, vest);
      const [px, pz] = at(f + 0.03, lat - 1.6);
      person(px, pz, face(px, pz, tx, tz), 4, vest);
      return true;
    };
    if (state === 'turn' || state === 'night' || state === 'cargo') gpu();
    if (state === 'cargo') {
      // freighter: container loaders at both lower holds (starboard), main-deck loader at the port side cargo door with
      // a pallet train, fuel from the hydrant
      hold(T.fc, false);
      hold(T.ac, true);
      const key = `kLoader@${T.mds.toFixed(1)}`, [sx, sz] = at(T.md, -(T.hw + 0.2)), [cx, cz, yaw] = noseTo(key, sx, sz, rx, rz);
      if (add(key, cx, cz, yaw, op.tug, p, { touch: true, beacon: true })) {
        const fp = footprint(key), [tx, tz] = at(T.md + 0.02, -(T.hw + (fp.z1 - fp.z0) + 5.5));
        add('palletTrain', tx, tz, yawAc, op.tug, p, { beacon: true });
        person(cx - rx * (fp.z1 + 0.8), cz - rz * (fp.z1 + 0.8), yaw, 4, vest);
      }
      if (rng() < 0.7) { const [fx, fz] = at(T.fuel[0], T.fuel[1]); add('disp', fx, fz, yawAc, op.body, p, { beacon: true }); }
      const [hx, hz] = at(ngX - 0.04, -1.8); person(hx, hz, face(hx, hz, ...at(0.02, 0)), 5, vest);
    }
    if (state === 'turn') {
      hold(T.fc, false);
      if (rng() < 0.65) hold(T.ac, true);
      // catering: truck reversed up to the starboard service door(s), box lifted to the sill
      for (const cf of [T.cat].concat(T.cat2 && rng() < 0.6 ? [T.cat2] : [])) {
        const key = `cater@${T.sill.toFixed(1)}`, [sx, sz] = at(cf, T.hw + 0.25), [cx, cz, yaw] = (fgReady() ? noseTo : tailTo)(key, sx, sz, -rx, -rz); // (the FlightGear truck docks with the bridge over its cab)
        add(key, cx, cz, yaw, op.body, p, { touch: true, beacon: true });
      }
      // fuel: tanker ahead of the starboard wing (narrow) / hydrant dispenser under the port wing (wide)
      if (rng() < 0.7) {
        const [fx, fz] = at(T.fuel[0], T.fuel[1]), key = T.wide ? 'disp' : 'fuel';
        if (add(key, fx, fz, yawAc, op.body, p, { beacon: true })) { const s = Math.sign(T.fuel[1]), [qx, qz] = at(T.fuel[0] + 0.02, T.fuel[1] - s * 2.2); person(qx, qz, face(qx, qz, fx, fz), 0, vest); }
      }
      // lavatory / potable water at the aft port side
      if (rng() < 0.45) { const key = rng() < 0.5 ? 'lav' : 'water', [sx, sz] = at(Math.min(0.95, T.L2 + 0.07), -(T.hw + 0.6)), [ux, uz] = rot(rx, rz, 0.35), [cx, cz, yaw] = tailTo(key, sx, sz, ux, uz); add(key, cx, cz, yaw, op.body, p, { touch: true, beacon: true }); }
      // ramp agent with headset at the nose, someone walking along the fuselage
      const [hx, hz] = at(ngX - 0.04, -1.8); person(hx, hz, face(hx, hz, ...at(0.02, 0)), 5, vest);
      const [wx, wz] = at(0.16, -(T.hw + 5.5)), [vx, vz] = at(0.12, T.hw + 14);
      person(wx, wz, yawNose(-dx, -dz), 1, vest, L * 0.3) || person(vx, vz, yawNose(-dx, -dz), 1, vest, L * 0.25);
    }
    if (state === 'push') {
      // tug on the nose gear ready to push, headset man, wing walkers
      const [nx, nz] = at(ngX, 0);
      let tug;
      if (T.wide) { const [cx, cz, yaw] = noseTo('tugTB', nx, nz, -dx, -dz); tug = add('tugTB', cx, cz, yaw, op.tug, p, { beacon: true, touch: true }); }
      else tug = add('tugTBL', nx + dx * 3.7, nz + dz * 3.7, yawAc, op.tug, p, { beacon: true, touch: true });
      if (tug) { // (no tug fits: just parked)
        const [hx, hz] = at(ngX - 0.02, -2.6); person(hx, hz, face(hx, hz, ...at(0, 0)), 5, vest);
        for (const sg of [-1, 1]) { const [qx, qz] = at(0.5, sg * (m.span / 2 + 1.2)); person(qx, qz, yawNose(dx, dz), 3, vest); }
      } else p.gseState = 'night';
      gpu();
    }
    if (state === 'remote') {
      // stairs at the forward + aft port doors, apron buses alongside, belt loader + carts at the forward hold
      for (const df of [T.L1, T.L2]) {
        const key = `stairs@${T.sill.toFixed(1)}`, [sx, sz] = at(df, -((df === T.L1 ? T.dw : T.hw) + 0.25)), [cx, cz, yaw] = noseTo(key, sx, sz, rx, rz);
        if (add(key, cx, cz, yaw, op.body, p, { touch: true })) { const fp = footprint(key), qx = cx - rx * (fp.z1 + 1.2), qz = cz - rz * (fp.z1 + 1.2); person(qx + dx * 1.2, qz + dz * 1.2, face(qx, qz, sx, sz), 0, vest); }
      }
      const nb = T.wide ? 2 : 1 + (rng() < 0.5 ? 1 : 0);
      for (let k = 0; k < nb; k++) { const [bx, bz] = at(0.25 + k * 0.36, -(T.hw + 12 + (k % 2) * 4.5)); add('bus', bx, bz, yawAc + (rng() < 0.5 ? 0 : Math.PI), op.bus, p); }
      gpu();
      if (rng() < 0.6) { const [fx, fz] = at(T.fuel[0], T.fuel[1]); add(T.wide ? 'disp' : 'fuel', fx, fz, yawAc, op.body, p, { beacon: true }); }
      if (rng() < 0.7) hold(T.fc, false);
    }
  }
  // arriving gates: a marshaller (lit wands) on the lead-in line in front of the stop position, wing walkers,
  // GPU staged
  const empt = (empty || []).filter((s) => s.gate && !(ctx.reserved && ctx.reserved(s.x, s.z)));
  const nArr = Math.min(empt.length, Math.max(1, Math.round(empt.length * 0.12)));
  for (let k = 0; k < nArr; k++) {
    const s = empt[Math.floor(rng() * empt.length)];
    if (s.arr) continue;
    s.arr = true;
    const op = op0, ng = 5.5, rx = -s.dz, rz = s.dx, faceIn = yawNose(-s.dx, -s.dz);
    person(s.x + s.dx * (ng + 7), s.z + s.dz * (ng + 7), faceIn, 2, op.vest);
    const sp = (s.space || 36) / 2;
    for (const sg of [-1, 1]) person(s.x - s.dx * 12 + rx * sg * (sp - 1), s.z - s.dz * 12 + rz * sg * (sp - 1), faceIn, 3, op.vest);
    add('gpu', s.x + s.dx * (ng - 1) + rx * 7, s.z + s.dz * (ng - 1) + rz * 7, yawNose(s.dx, s.dz), op.tug, null);
  }
  // authored Gateway equipment (equipment parking, cargo aprons, fire station), clear of everything placed above
  const grpDone = new Map(); // fire station: trucks on one side of it only
  for (const v of ctx.veh0) {
    const [key, x, , z, yaw, col, grp] = v;
    if (grp) { const base = grp.slice(0, -1); if (grpDone.has(base) && grpDone.get(base) !== grp) continue; }
    if (!MODELS[key.split('@')[0]]) continue;
    const ok = add(key, x, z, yaw, col || (key === 'fire' ? WHITE : /bus/.test(key) ? op0.bus : /fuel|disp|cater|lav|water|stairs|deice/.test(key) ? op0.body : op0.tug), null, { beacon: !/uld$|pallet|dolly|bagCart|gpu|bus/.test(key), ground: key === 'fire' });
    if (ok && grp) grpDone.set(grp.slice(0, -1), grp);
  }
  // a follow-me car and de-icing trucks on a free remote stand
  const free = (empty || []).filter((s) => !s.gate && !s.arr && !(ctx.reserved && ctx.reserved(s.x, s.z)));
  if (free.length && place.length > 4) {
    const s = free[Math.floor(rng() * free.length)], rx = -s.dz, rz = s.dx, yaw = yawNose(-s.dx, -s.dz);
    add('follow', s.x - s.dx * 6 + rx * 3, s.z - s.dz * 6 + rz * 3, yaw, WHITE, null, { beacon: true });
    if (place.length > 10) for (const k of [-1, 1]) add('deice', s.x - s.dx * 20 + rx * k * 3.6, s.z - s.dz * 20 + rz * k * 3.6, yaw, k < 0 ? [0.95, 0.55, 0.12] : [0.3, 0.6, 0.35], null, { beacon: true });
  }
  b.vehList = V.filter((v) => !v.small).map((v) => [v.key, v.x, 0, v.z, v.yaw, v.col]);
  return { V, crew };
}

// ------------------------------------------------------------------------------------------------ meshes + LOD
export function buildGSE(gen, b, V, crew, ox, oz, hAt) {
  const m = materials(gen);
  const out = { types: {}, far: null, crewMesh: null, lights: null };
  // detailed instanced per type (counts set by gseLod)
  const byKey = new Map();
  for (const v of V) { if (!byKey.has(v.key)) byKey.set(v.key, []); byKey.get(v.key).push(v); }
  const Mx = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), P = new THREE.Vector3(), S1 = new THREE.Vector3(1, 1, 1), Cc = new THREE.Color();
  const farParts = [];
  const ls = new LightSet();
  for (const [key, list] of byKey) {
    const geo = gseGeo(key), small = list[0].small;
    const im = new THREE.InstancedMesh(geo, geo.userData.fg ? m.fg : m.inst, list.length);
    im.userData.shared = true;
    im.castShadow = !small; im.receiveShadow = true;
    im.frustumCulled = false;
    const mats = [], pos = [];
    list.forEach((v, i) => {
      const y = hAt(v.x, v.z);
      Q.setFromAxisAngle(Y, v.yaw); P.set(v.x - ox, y, v.z - oz); Mx.compose(P, Q, S1);
      mats.push(Mx.clone()); pos.push([v.x, y, v.z]);
      im.setColorAt(i, Cc.setRGB(...v.col));
      if (!small) farParts.push([key, Mx.clone(), v.col]);
      // (beacon lenses glow from the atlas at night; a blinking light point only on the pushback tugs — hundreds of
      // points cost ~7 ms at night on the Iris Xe)
      if (v.beacon && /^tug/.test(key)) { const h = footprint(key).h; ls.add([v.x, y + h + 0.12, v.z], [1, 0.55, 0.08], 0.16, 1.4, MODE.BLINK, (v.x * 0.37 + v.z * 0.11) % 1, 0); }
    });
    im.count = 0;
    b.group.add(im);
    out.types[key] = { im, mats, pos, small };
  }
  // merged far meshes, one per 1200 m cell (frustum culled + dropped beyond FAR by gseLod)
  const cells = new Map();
  for (const fp of farParts) { const k = Math.floor(fp[1].elements[12] / 1200) + ',' + Math.floor(fp[1].elements[14] / 1200) + (gseGeo(fp[0], true).userData.fg ? 'f' : ''); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(fp); }
  out.far = [];
  for (const parts of cells.values()) {
    let nv = 0, ni = 0;
    for (const [key] of parts) { const g = gseGeo(key, true); nv += g.attributes.position.count; ni += g.index.count; }
    const Pp = new Float32Array(nv * 3), Nn = new Float32Array(nv * 3), Uu = new Float32Array(nv * 2), Cl = new Float32Array(nv * 3), Ct = new Float32Array(nv * 3), Ii = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    let o = 0, oi = 0;
    const v3 = new THREE.Vector3(), n3 = new THREE.Vector3(), NM = new THREE.Matrix3();
    for (const [key, M4, col] of parts) {
      const g = gseGeo(key, true), p = g.attributes.position.array, n = g.attributes.normal.array, uv = g.attributes.uv.array, idx = g.index.array, c = g.attributes.position.count;
      NM.getNormalMatrix(M4);
      const cx = M4.elements[12], cy = M4.elements[13] + 1, cz = M4.elements[14];
      for (let i = 0; i < c; i++) {
        v3.set(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]).applyMatrix4(M4); n3.set(n[i * 3], n[i * 3 + 1], n[i * 3 + 2]).applyMatrix3(NM).normalize();
        const k = o + i;
        Pp[k * 3] = v3.x; Pp[k * 3 + 1] = v3.y; Pp[k * 3 + 2] = v3.z; Nn[k * 3] = n3.x; Nn[k * 3 + 1] = n3.y; Nn[k * 3 + 2] = n3.z;
        Uu[k * 2] = uv[i * 2]; Uu[k * 2 + 1] = uv[i * 2 + 1];
        Cl[k * 3] = col[0]; Cl[k * 3 + 1] = col[1]; Cl[k * 3 + 2] = col[2];
        Ct[k * 3] = cx; Ct[k * 3 + 1] = cy; Ct[k * 3 + 2] = cz;
      }
      for (let i = 0; i < idx.length; i++) Ii[oi + i] = idx[i] + o;
      o += c; oi += idx.length;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(Pp, 3)); g.setAttribute('normal', new THREE.BufferAttribute(Nn, 3)); g.setAttribute('uv', new THREE.BufferAttribute(Uu, 2));
    g.setAttribute('color', new THREE.BufferAttribute(Cl, 3)); g.setAttribute('aCtr', new THREE.BufferAttribute(Ct, 3)); g.setIndex(new THREE.BufferAttribute(Ii, 1));
    g.computeBoundingSphere();
    const fm = new THREE.Mesh(g, gseGeo(parts[0][0], true).userData.fg ? m.fgFar : m.far);
    fm.receiveShadow = true;
    b.group.add(fm);
    out.far.push(fm);
  }
  // crew
  if (crew.length) {
    const an = new Float32Array(crew.length * 4), geo = crewGeo().clone();
    geo.setAttribute('aAnim', new THREE.InstancedBufferAttribute(an, 4));
    const im = new THREE.InstancedMesh(geo, m.crew, crew.length);
    // full per-person data; gseLod copies the ones within CREW m to the front (count = those)
    const cm = new Float32Array(crew.length * 16), ca = new Float32Array(crew.length * 4), cc = new Float32Array(crew.length * 3), cp = new Float32Array(crew.length * 3);
    crew.forEach(([x, z, yaw, mode, ph, walk, vest], i) => {
      Q.setFromAxisAngle(Y, yaw); P.set(x - ox, hAt(x, z), z - oz); Mx.compose(P, Q, S1);
      Mx.toArray(cm, i * 16); cc.set(vest, i * 3); cp.set([x, P.y, z], i * 3);
      ca[i * 4] = mode; ca[i * 4 + 1] = ph; ca[i * 4 + 2] = walk; ca[i * 4 + 3] = 0;
      im.setColorAt(i, Cc.setRGB(...vest));
    });
    im.userData.crew = { cm, ca, cc, cp, an };
    im.count = 0; im.visible = false;
    im.frustumCulled = false;
    im.receiveShadow = true;
    im.computeBoundingSphere();
    b.group.add(im);
    out.crewMesh = im;
    // marshaller wands: small orange points at night
    crew.forEach(([x, z, , mode]) => { if (mode === 2) ls.add([x, hAt(x, z) + 2.2, z], [1, 0.35, 0.05], 0.12, 1.2, MODE.STEADY, 0, 0); });
  }
  // (b.group already sits at ox / oz: the points' own origin offset goes)
  if (ls.count) { const pl = ls.build([ox, 0, oz]); pl.position.set(0, 0, 0); pl.userData.night = true; b.group.add(pl); out.lights = pl; }
  return out;
}

export function gseLod(G, cp) {
  if (!G) return;
  for (const k in G.types) {
    const T = G.types[k], im = T.im, lim = T.small ? SMALL : NEAR;
    let n = 0;
    for (let i = 0; i < T.mats.length; i++) {
      const p = T.pos[i], d = Math.hypot(p[0] - cp.x, p[1] - cp.y, p[2] - cp.z);
      if (d < lim) im.setMatrixAt(n++, T.mats[i]);
    }
    im.count = n; im.visible = n > 0;
    if (n) im.instanceMatrix.needsUpdate = true;
  }
  for (const f of G.far || []) { // (chunk centre in group space + the group origin)
    const bs = f.geometry.boundingSphere, wp = f.parent ? f.parent.position : { x: 0, y: 0, z: 0 };
    f.visible = Math.hypot(bs.center.x + wp.x - cp.x, bs.center.y + wp.y - cp.y, bs.center.z + wp.z - cp.z) - bs.radius < FAR;
  }
  const C = G.crewMesh;
  if (C) {
    const { cm, ca, cc, cp: P, an } = C.userData.crew, IM = C.instanceMatrix.array, IC = C.instanceColor.array, r2 = (CREW + 30) * (CREW + 30);
    let n = 0;
    for (let i = 0; i < P.length / 3; i++) {
      const dx = P[i * 3] - cp.x, dy = P[i * 3 + 1] - cp.y, dz = P[i * 3 + 2] - cp.z;
      if (dx * dx + dy * dy + dz * dz > r2) continue;
      IM.set(cm.subarray(i * 16, i * 16 + 16), n * 16); an.set(ca.subarray(i * 4, i * 4 + 4), n * 4); IC.set(cc.subarray(i * 3, i * 3 + 3), n * 3);
      n++;
    }
    C.count = n; C.visible = n > 0;
    if (n) { C.instanceMatrix.needsUpdate = true; C.instanceColor.needsUpdate = true; C.geometry.attributes.aAnim.needsUpdate = true; }
  }
}

// verification (_dbg/apts/check.js): vehicles off pavement / overlapping each other / aircraft / bridge feet / buildings
export function gseCheck(b) {
  const V = (b.gse && b.gse.V) || [], R = b.R;
  let off = 0, stack = 0, n = 0;
  const L = V.filter((v) => !v.small && v.key !== 'fire'); // (fire trucks may stand on the fire station's forecourt)
  for (let i = 0; i < L.length; i++) {
    n++;
    const B = L[i].B || obb(L[i].key, L[i].x, L[i].z, L[i].yaw);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const x = B.x + B.ax[0] * (B.hx - 0.2) * sx + B.az[0] * (B.hz - 0.2) * sz, z = B.z + B.ax[1] * (B.hx - 0.2) * sx + B.az[1] * (B.hz - 0.2) * sz; if (!R.at(x, z)) { off++; sx === 1 && sz === 1; } }
    for (let j = i + 1; j < L.length; j++) { const C = L[j].B || obb(L[j].key, L[j].x, L[j].z, L[j].yaw); if (obbHit(shrink(B), shrink(C))) stack++; }
  }
  return { gse: n, gseOff: off, gseStack: stack, crew: b.gse && b.gse.crew ? b.gse.crew.length : 0 };
}
const shrink = (B) => ({ ...B, hx: B.hx - 0.2, hz: B.hz - 0.2 });
export { AC as GSE_AC, MODELS as GSE_MODELS, materials as gseMaterials, crewGeo as crewGeometry, footprint, obb, obbHit, acBoxes }; // (services.js)
