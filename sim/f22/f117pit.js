// F-117A cockpit equipment pieces (used by f117cockpit.js), modelled on photographs of the real office (NMUSAF
// 85-0806 / USAF 061006-F-1234S-009, -014): round steam gauges with turned bezels and glass, the digital engine
// counter panel, the lit-caption keypad left of the ADI, the caution light panel, and the canvas helpers.
// Units: metres; every piece is built in its own local frame (x right, y up, face toward +z).
import * as THREE from 'three';
import { FONT, mats, rbox } from './cockpitParts.js';
import { microSurface } from '../aircraft/pitLook.js';

const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export function canvasTex(w, h) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return { cv, ctx: cv.getContext('2d'), tex };
}

// shared hardware materials
let HM = null;
export function hwMats() {
  if (HM) return HM;
  const env = (m, v) => { m.envMapIntensity = v; return m; };
  HM = {
    bezel: env(new THREE.MeshStandardMaterial({ color: 0x141516, roughness: 0.42, metalness: 0.55 }), 0.7),
    screw: env(new THREE.MeshStandardMaterial({ color: 0x6d7175, roughness: 0.35, metalness: 0.9 }), 0.6),
    // instrument / display glass: dark, glossy, catches the sky (env map) without hiding the dial
    // (black + additive: adds only the sky / sun reflection, never greys the dial or screen under it)
    glass: env(new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.06, metalness: 0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), 0.5),
    recess: new THREE.MeshStandardMaterial({ color: 0x050506, roughness: 0.9, metalness: 0.0 }),
    sill: env(new THREE.MeshStandardMaterial({ color: 0x55585c, roughness: 0.72, metalness: 0.1 }), 0.4),
    worn: env(new THREE.MeshStandardMaterial({ color: 0x9a9ea2, roughness: 0.38, metalness: 0.85 }), 0.6),
    grip: env(new THREE.MeshStandardMaterial({ color: 0x18181a, roughness: 0.82, metalness: 0.0 }), 0.35),
    redCap: env(new THREE.MeshStandardMaterial({ color: 0x8e1a14, roughness: 0.5, metalness: 0.05 }), 0.4),
    yellow: env(new THREE.MeshStandardMaterial({ color: 0xd6b21a, roughness: 0.5, metalness: 0.05 }), 0.4),
  };
  // handling wear: roughness breakup on bare metal / paint, fine grain only on the rubberised grips
  microSurface(HM.bezel, 0.25, 0); microSurface(HM.worn, 0.3, 0); microSurface(HM.sill, 0.3, 0); microSurface(HM.grip, 0.3, 0.6);
  return HM;
}

// round turned bezel + 4 screws + glass, in front of a face of radius r (local z = 0 is the panel face)
export function bezelRing(r, { screws = true } = {}) {
  const H = hwMats(), g = new THREE.Group();
  const prof = [[r * 0.98, 0], [r * 1.18, 0], [r * 1.2, 0.004], [r * 1.16, 0.008], [r * 1.02, 0.0095], [r * 0.98, 0.006]].map(([x, y]) => new THREE.Vector2(x, y));
  const ring = new THREE.Mesh(new THREE.LatheGeometry(prof, 48), H.bezel);
  ring.rotation.x = Math.PI / 2;
  g.add(ring);
  // square mounting flange behind the ring (the real gauges sit on square plates)
  const fl = rbox(r * 2.5, r * 2.5, 0.003, r * 0.25, H.bezel);
  fl.position.z = 0.0012;
  g.add(fl);
  if (screws) for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const s = new THREE.Mesh(new THREE.CylinderGeometry(0.0025, 0.0025, 0.0016, 10), H.screw);
    s.rotation.x = Math.PI / 2; s.position.set(sx * r * 1.05, sy * r * 1.05, 0.0035); g.add(s);
  }
  const glass = new THREE.Mesh(new THREE.CircleGeometry(r * 1.0, 40), H.glass);
  glass.position.z = 0.0078; glass.renderOrder = 3;
  g.add(glass);
  return g;
}

// ---------------------------------------------------------------------------------------------- dial faces
// kind: ias | aoa | beta | vsi | alt | clock | hyd | cabin | brake | oil
// draw(ctx, S, v): S = canvas size, v = value object
const face = (g, S) => {
  const c = S / 2;
  const gr = g.createRadialGradient(c, c, S * 0.05, c, c, S * 0.5);
  gr.addColorStop(0, '#141516'); gr.addColorStop(1, '#0b0b0c');
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
};
const ticks = (g, S, a0, a1, n, every, len, lw = 2, r = 0.44) => {
  const c = S / 2;
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n, major = i % every === 0;
    g.strokeStyle = '#e8e8e2'; g.lineWidth = major ? lw * 1.6 : lw;
    const r0 = S * (r - (major ? len * 1.7 : len)), r1 = S * r;
    g.beginPath(); g.moveTo(c + Math.sin(a) * r0, c - Math.cos(a) * r0); g.lineTo(c + Math.sin(a) * r1, c - Math.cos(a) * r1); g.stroke();
  }
};
const label = (g, S, a, txt, size, r = 0.3) => {
  const c = S / 2;
  g.fillStyle = '#ecece6'; g.font = `600 ${S * size}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(txt, c + Math.sin(a) * S * r, c - Math.cos(a) * S * r);
};
const caption = (g, S, txt, y, size = 0.065, col = '#d9d9d2') => {
  g.fillStyle = col; g.font = `600 ${S * size}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  txt.split('\n').forEach((t, i) => g.fillText(t, S / 2, S * y + i * S * size * 1.1));
};
// needle with a counterweight and a soft shadow on the dial
const needle = (g, S, a, len = 0.4, w = 0.028, col = '#f2f2ec') => {
  const c = S / 2;
  g.save();
  g.translate(c, c);
  for (const sh of [1, 0]) {
    g.save();
    if (sh) { g.translate(S * 0.012, S * 0.016); g.fillStyle = 'rgba(0,0,0,0.55)'; } else g.fillStyle = col;
    g.rotate(a);
    g.beginPath();
    g.moveTo(-S * w * 0.5, S * 0.08); g.lineTo(-S * w * 0.42, -S * len * 0.75); g.lineTo(0, -S * len); g.lineTo(S * w * 0.42, -S * len * 0.75); g.lineTo(S * w * 0.5, S * 0.08);
    g.closePath(); g.fill();
    g.restore();
  }
  g.fillStyle = '#2a2b2d'; g.beginPath(); g.arc(0, 0, S * 0.045, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#5b5e62'; g.beginPath(); g.arc(-S * 0.008, -S * 0.008, S * 0.018, 0, Math.PI * 2); g.fill();
  g.restore();
};
// odometer-style counter window
const drum = (g, x, y, w, h, txt, S) => {
  g.fillStyle = '#050505'; g.fillRect(x, y, w, h);
  g.strokeStyle = '#6a6c6e'; g.lineWidth = S * 0.006; g.strokeRect(x, y, w, h);
  g.fillStyle = '#efefe8'; g.font = `600 ${h * 0.8}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  const n = txt.length, cw = w / n;
  for (let i = 0; i < n; i++) g.fillText(txt[i], x + cw * (i + 0.5), y + h * 0.54);
  const gr = g.createLinearGradient(0, y, 0, y + h);
  gr.addColorStop(0, 'rgba(0,0,0,0.6)'); gr.addColorStop(0.3, 'rgba(0,0,0,0)'); gr.addColorStop(0.7, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.6)');
  g.fillStyle = gr; g.fillRect(x, y, w, h);
};

const DIALS = {
  // airspeed 0..650 kt, 300 deg sweep starting at 7 o'clock (non-linear below 100 like the real scale)
  ias(g, S, v) {
    face(g, S);
    const A = (kt) => (-150 + 300 * (kt < 100 ? 0.14 * (kt / 100) : 0.14 + 0.86 * ((kt - 100) / 550))) * DEG;
    for (let k = 0; k <= 650; k += 10) {
      const major = k % 50 === 0;
      if (k < 100 && k % 50) continue;
      const a = A(k); g.strokeStyle = '#e8e8e2'; g.lineWidth = major ? 3.2 : 1.8;
      const r0 = S * (major ? 0.37 : 0.4), r1 = S * 0.44, c = S / 2;
      g.beginPath(); g.moveTo(c + Math.sin(a) * r0, c - Math.cos(a) * r0); g.lineTo(c + Math.sin(a) * r1, c - Math.cos(a) * r1); g.stroke();
    }
    for (const k of [100, 200, 300, 400, 500, 600]) label(g, S, A(k), String(k), 0.085, 0.29);
    caption(g, S, 'AIRSPEED\nKNOTS', 0.6, 0.055);
    drum(g, S * 0.38, S * 0.73, S * 0.24, S * 0.09, String(Math.round(clamp(v.mach || 0, 0, 1.99) * 100)).padStart(3, '0').replace(/^(\d)/, '$1.'), S);
    needle(g, S, A(clamp(v.ias || 0, 0, 650)), 0.42);
  },
  aoa(g, S, v) {
    face(g, S);
    const A = (u) => (-130 + 260 * (u / 30)) * DEG;
    ticks(g, S, A(0), A(30), 30, 5, 0.04);
    for (const u of [0, 10, 20, 30]) label(g, S, A(u), String(u), 0.11, 0.27);
    // red arc above 22
    g.strokeStyle = '#c8281c'; g.lineWidth = S * 0.03; g.beginPath(); g.arc(S / 2, S / 2, S * 0.41, A(22) - Math.PI / 2, A(30) - Math.PI / 2); g.stroke();
    caption(g, S, 'ANGLE OF\nATTACK', 0.66, 0.07);
    needle(g, S, A(clamp(v.aoa || 0, 0, 30)), 0.4);
  },
  beta(g, S, v) {
    face(g, S);
    const A = (b) => (b / 20) * 120 * DEG;
    ticks(g, S, A(-20), A(20), 8, 2, 0.04);
    for (const b of [-20, -10, 0, 10, 20]) label(g, S, A(b), String(Math.abs(b)), 0.1, 0.27);
    caption(g, S, 'BETA', 0.68, 0.09);
    needle(g, S, A(clamp(v.beta || 0, -20, 20)), 0.4);
  },
  // vertical velocity, 1000 ft/min, 0 at 9 o'clock, climb up to 6 / dive down to 6
  vsi(g, S, v) {
    face(g, S);
    const A = (k) => (-90 + Math.sign(k) * 170 * Math.min(1, Math.sqrt(Math.abs(k) / 6) * 0.95 + (Math.abs(k) > 0 ? 0 : 0))) * DEG;
    for (const k of [-6, -4, -2, -1, -0.5, 0, 0.5, 1, 2, 4, 6]) {
      const a = A(k), c = S / 2, major = Number.isInteger(k);
      g.strokeStyle = '#e8e8e2'; g.lineWidth = major ? 3.2 : 1.8;
      const r0 = S * (major ? 0.36 : 0.39);
      g.beginPath(); g.moveTo(c + Math.sin(a) * r0, c - Math.cos(a) * r0); g.lineTo(c + Math.sin(a) * S * 0.44, c - Math.cos(a) * S * 0.44); g.stroke();
      if (major && k) label(g, S, a, String(Math.abs(k)), 0.1, 0.28);
    }
    label(g, S, A(0), '0', 0.1, 0.28);
    caption(g, S, 'UP', 0.33, 0.06); caption(g, S, 'CLIMB', 0.44, 0.07); caption(g, S, 'DOWN', 0.66, 0.06);
    caption(g, S, '1000 FT PER MIN', 0.53, 0.04, '#bdbdb6');
    needle(g, S, A(clamp((v.vsi || 0) / 1000, -6, 6)), 0.41);
  },
  // altimeter: 100 ft needle + counter (10 000 / 1 000 / 100) + Kollsman window
  alt(g, S, v) {
    face(g, S);
    const A = (h) => (((h % 1000) + 1000) % 1000) / 1000 * 2 * Math.PI;
    ticks(g, S, 0, 2 * Math.PI * 0.98, 49, 5, 0.035);
    for (let i = 0; i < 10; i++) label(g, S, (i / 10) * 2 * Math.PI, String(i), 0.105, 0.3);
    const ft = Math.max(0, v.alt || 0);
    const k10 = Math.floor(ft / 10000), k1 = Math.floor(ft / 1000) % 10, h1 = Math.floor(ft / 100) % 10;
    drum(g, S * 0.27, S * 0.39, S * 0.3, S * 0.11, `${k10}${k1}${h1}`, S);
    g.fillStyle = '#e8e8e2'; g.font = `600 ${S * 0.07}px ${FONT}`; g.textAlign = 'left'; g.fillText('00', S * 0.6, S * 0.45);
    drum(g, S * 0.56, S * 0.66, S * 0.2, S * 0.07, '2992', S);
    caption(g, S, 'ALT', 0.3, 0.07);
    needle(g, S, A(ft), 0.41, 0.024);
  },
  clock(g, S, v) {
    face(g, S);
    ticks(g, S, 0, 2 * Math.PI * (59 / 60), 59, 5, 0.03);
    for (let i = 1; i <= 12; i++) label(g, S, (i / 12) * 2 * Math.PI, String(i), 0.1, 0.32);
    const t = ((v.time ?? 10.5) % 12 + 12) % 12;
    needle(g, S, (t / 12) * 2 * Math.PI, 0.26, 0.04);
    needle(g, S, ((t % 1)) * 2 * Math.PI, 0.38, 0.028);
  },
  hyd(g, S, v) {
    face(g, S);
    const A = (p) => (-135 + 270 * (p / 4)) * DEG;
    ticks(g, S, A(0), A(4), 8, 2, 0.045);
    for (const p of [0, 1, 2, 3, 4]) label(g, S, A(p), String(p), 0.12, 0.27);
    caption(g, S, `HYD\n${v.sys || ''}`, 0.64, 0.08);
    needle(g, S, A(clamp((v.psi || 0) / 1000, 0, 4)), 0.4);
  },
  cabin(g, S, v) {
    face(g, S);
    const A = (k) => (-150 + 300 * (k / 50)) * DEG;
    ticks(g, S, A(0), A(50), 10, 2, 0.045);
    for (const k of [0, 10, 20, 30, 40, 50]) label(g, S, A(k), String(k), 0.1, 0.28);
    caption(g, S, 'CABIN\nALT', 0.64, 0.075);
    needle(g, S, A(clamp((v.cabin || 0) / 1000, 0, 50)), 0.4);
  },
  brake(g, S, v) {
    face(g, S);
    const A = (p) => (-135 + 270 * (p / 4)) * DEG;
    ticks(g, S, A(0), A(4), 8, 2, 0.045);
    for (const p of [0, 2, 4]) label(g, S, A(p), String(p), 0.12, 0.27);
    caption(g, S, 'BRAKE\nPRESS', 0.64, 0.075);
    needle(g, S, A(clamp((v.psi || 0) / 1000, 0, 4)), 0.4);
  },
};

// a live round gauge: { group, draw(v) } ; px = canvas size
export function gauge(kind, r, px = 384) {
  const { cv, ctx, tex } = canvasTex(px, px);
  const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: new THREE.Color(0xffffff), emissiveIntensity: 0, roughness: 0.75, metalness: 0 });
  mat.envMapIntensity = 0.2;
  const g = new THREE.Group();
  const f = new THREE.Mesh(new THREE.CircleGeometry(r, 48), mat);
  f.position.z = 0.0035;
  g.add(f, bezelRing(r));
  const out = { group: g, mat, face: f, kind, last: '' };
  out.draw = (v) => {
    const key = JSON.stringify(v);
    if (key === out.last) return;
    out.last = key;
    ctx.save();
    ctx.beginPath(); ctx.arc(px / 2, px / 2, px / 2, 0, Math.PI * 2); ctx.clip();
    DIALS[kind](ctx, px, v);
    ctx.restore();
    tex.needsUpdate = true;
  };
  out.draw({});
  return out;
}

// ---------------------------------------------------------------------------------------------- engine counters
// "L ENGINE R": CORE RPM, EGT, FF, FAN RPM as mechanical / LED counters (lower right of the real panel)
export function enginePanel(w, h) {
  const px = 640, ph = Math.round((px * h) / w);
  const { cv, ctx, tex } = canvasTex(px, ph);
  const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: new THREE.Color(0xffffff), emissiveIntensity: 0, roughness: 0.7 });
  mat.envMapIntensity = 0.25;
  const g = new THREE.Group();
  const plate = rbox(w, h, 0.006, 0.004, mats().panel); plate.position.z = 0.003; g.add(plate);
  const f = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.96, h * 0.96), mat); f.position.z = 0.0062; g.add(f);
  const out = { group: g, mat, last: '' };
  out.draw = (v) => {
    const key = JSON.stringify(v);
    if (key === out.last) return;
    out.last = key;
    const G = ctx, W = px, H = ph;
    G.fillStyle = '#121314'; G.fillRect(0, 0, W, H);
    G.strokeStyle = '#3c3e40'; G.lineWidth = 3; G.strokeRect(4, 4, W - 8, H - 8);
    G.fillStyle = '#e6e6df'; G.font = `600 ${H * 0.045}px ${FONT}`; G.textAlign = 'center'; G.textBaseline = 'middle';
    G.fillText('L      ENGINE      R', W / 2, H * 0.05);
    const rows = [['CORE RPM', 'core', 1], ['EGT', 'egt', 0], ['FF  PPH', 'ff', 0], ['FAN RPM', 'fan', 1]];
    rows.forEach(([name, k, dec], i) => {
      const y = H * (0.12 + i * 0.22);
      G.fillStyle = '#d7d7d0'; G.font = `600 ${H * 0.04}px ${FONT}`; G.fillText(name, W / 2, y + H * 0.165);
      for (let s = 0; s < 2; s++) {
        const x = s ? W * 0.53 : W * 0.07, bw = W * 0.4, bh = H * 0.12;
        G.fillStyle = '#030303'; G.fillRect(x, y, bw, bh);
        G.strokeStyle = '#55585b'; G.lineWidth = 2; G.strokeRect(x, y, bw, bh);
        const val = v[k]?.[s];
        const txt = v.on && val != null ? (dec ? val.toFixed(1) : String(Math.round(val))).padStart(dec ? 5 : 4, ' ') : '';
        G.fillStyle = '#f0e9d4'; G.font = `700 ${bh * 0.78}px Consolas, monospace`; G.textAlign = 'right';
        G.fillText(txt, x + bw * 0.93, y + bh * 0.56);
        G.textAlign = 'center';
      }
    });
    tex.needsUpdate = true;
  };
  out.draw({ on: false });
  return out;
}

// ---------------------------------------------------------------------------------------------- keypad (lit captions)
// grid of square keys with two-line captions; the captions glow with the panel lights. rows: [[top, bottom], ...]
export function captionKeypad(w, h, rows, { cols = 4, colors = null } = {}) {
  const m = mats(), H = hwMats(), g = new THREE.Group();
  const nr = rows.length / cols;
  const back = rbox(w, h, 0.006, 0.003, H.bezel); back.position.z = 0.003; g.add(back);
  const px = 768, ph = Math.round((px * h) / w);
  const { ctx, tex } = canvasTex(px, ph);
  ctx.clearRect(0, 0, px, ph);
  const cw = w / cols, chh = h / nr;
  const keyGeo = new THREE.BoxGeometry(cw * 0.84, chh * 0.82, 0.006);
  rows.forEach((cap, i) => {
    const cx = i % cols, cy = Math.floor(i / cols);
    const x = -w / 2 + cw * (cx + 0.5), y = h / 2 - chh * (cy + 0.5);
    const k = new THREE.Mesh(keyGeo, m.black); k.position.set(x, y, 0.009); g.add(k);
    // caption cell in the texture
    const X = (cx + 0.5) * (px / cols), Y = (cy + 0.5) * (ph / nr), CW = (px / cols) * 0.82, CH = (ph / nr) * 0.8;
    const col = colors?.[i] || '#d8dccf';
    ctx.fillStyle = '#16181a'; ctx.fillRect(X - CW / 2, Y - CH / 2, CW, CH);
    ctx.fillStyle = 'rgba(255,255,255,0.05)'; ctx.fillRect(X - CW / 2, Y - CH / 2, CW, CH * 0.45);
    ctx.fillStyle = col; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const fs = Math.min(CH * 0.3, (CW * 0.95) / Math.max(5, ...cap.map((s) => s.length)) * 1.75);
    ctx.font = `600 ${fs}px ${FONT}`;
    ctx.fillText(cap[0] || '', X, Y - CH * 0.19);
    ctx.fillStyle = '#9aa092'; ctx.fillText(cap[1] || '', X, Y + CH * 0.22);
    ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(X - CW / 2, Y); ctx.lineTo(X + CW / 2, Y); ctx.stroke();
  });
  tex.needsUpdate = true;
  const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: new THREE.Color(0xffffff), emissiveIntensity: 0, transparent: true, roughness: 0.55 });
  mat.envMapIntensity = 0.35;
  const top = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  top.position.z = 0.0122;
  g.add(top);
  return { group: g, mat };
}

// ---------------------------------------------------------------------------------------------- caution lights
export const CAUTIONS = [
  'L GEN', 'R GEN', 'L HYD', 'R HYD',
  'L FUEL PRESS', 'R FUEL PRESS', 'L FUEL LOW', 'R FUEL LOW',
  'CANOPY', 'BAY DOOR', 'SPD BRK', 'NWS',
  'FCS', 'AP DISENG', 'INS', 'ADC',
  'OXY LOW', 'CABIN PRESS', 'ANTI SKID', 'PARK BRK',
  'JFS RUN', 'BATT ONLY', 'IFF', 'ANTI-ICE',
];
// 4 x 6 caution panel; returns { group, set(activeSet) } (amber captions light up, JFS RUN green)
export function cautionPanel(w, h) {
  const H = hwMats(), g = new THREE.Group();
  const back = rbox(w, h, 0.008, 0.004, H.bezel); back.position.z = 0.004; g.add(back);
  const px = 512, ph = Math.round((px * h) / w);
  const { ctx, tex } = canvasTex(px, ph);
  const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: new THREE.Color(0xffffff), emissiveIntensity: 1, roughness: 0.35 });
  mat.envMapIntensity = 0.5;
  const f = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.92, h * 0.94), mat); f.position.z = 0.0085; g.add(f);
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.92, h * 0.94), H.glass); glass.position.z = 0.0095; g.add(glass);
  const out = { group: g, mat, last: '' };
  out.set = (act, power = true, test = false) => {
    const key = [...act].join('|') + power + test;
    if (key === out.last) return;
    out.last = key;
    const cols = 4, rows = CAUTIONS.length / cols, cw = px / cols, ch = ph / rows;
    ctx.fillStyle = '#060606'; ctx.fillRect(0, 0, px, ph);
    CAUTIONS.forEach((c, i) => {
      const x = (i % cols) * cw, y = Math.floor(i / cols) * ch;
      const on = power && (test || act.has(c)), green = c === 'JFS RUN';
      ctx.fillStyle = on ? (green ? '#2fd162' : '#f0a018') : '#1a1915';
      ctx.fillRect(x + 3, y + 3, cw - 6, ch - 6);
      ctx.fillStyle = on ? '#141008' : '#4a463c';
      ctx.font = `700 ${ch * 0.3}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(c, x + cw / 2, y + ch / 2 + 1);
    });
    tex.needsUpdate = true;
  };
  out.set(new Set(), false);
  return out;
}

// square lit push-button (fire / master caution) with a guard-ring bezel; returns { group, mesh, mat }
export function litButton(text, s, litCol, offCol = '#2a1a14') {
  const { ctx, tex } = canvasTex(256, 256);
  ctx.fillStyle = offCol; ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(0, 0, 256, 110);
  ctx.fillStyle = '#e6e2d6'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const lines = text.split('\n');
  ctx.font = `700 ${lines.length > 1 ? 58 : 66}px ${FONT}`;
  lines.forEach((l, i) => ctx.fillText(l, 128, 128 + (i - (lines.length - 1) / 2) * 64));
  tex.needsUpdate = true;
  const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: new THREE.Color(litCol), emissiveIntensity: 0, roughness: 0.3 });
  mat.envMapIntensity = 0.6;
  const g = new THREE.Group();
  const H = hwMats();
  const frame = rbox(s * 1.3, s * 1.3, 0.007, 0.003, H.bezel); frame.position.z = 0.0035; g.add(frame);
  const side = mats().black;
  const b = new THREE.Mesh(new THREE.BoxGeometry(s, s, 0.008), [side, side, side, side, mat, side]);
  b.position.z = 0.008; g.add(b);
  return { group: g, mesh: b, mat };
}

// recessed display opening: dark well + bezel frame with OSB keys (n per side, 0 = plain frame)
export function displayBezel(w, h, n = 5, { frame = 0.02 } = {}) {
  const H = hwMats(), m = mats(), g = new THREE.Group();
  const W = w + frame * 2, Hh = h + frame * 2;
  const shape = new THREE.Shape();
  shape.moveTo(-W / 2, -Hh / 2); shape.lineTo(W / 2, -Hh / 2); shape.lineTo(W / 2, Hh / 2); shape.lineTo(-W / 2, Hh / 2); shape.closePath();
  const hole = new THREE.Path();
  hole.moveTo(-w / 2, -h / 2); hole.lineTo(-w / 2, h / 2); hole.lineTo(w / 2, h / 2); hole.lineTo(w / 2, -h / 2); hole.closePath();
  shape.holes.push(hole);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.008, bevelEnabled: true, bevelSize: 0.0018, bevelThickness: 0.0018, bevelSegments: 2 });
  const fr = new THREE.Mesh(geo, H.bezel);
  fr.position.z = 0.0;
  g.add(fr);
  // well behind the glass (no see-through into the panel)
  const well = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.03), H.recess);
  well.position.z = -0.022;
  g.add(well);
  if (n) {
    const kg = new THREE.BoxGeometry(0.011, 0.008, 0.005);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n - 0.5;
      for (const [x, y] of [[-W / 2 + frame * 0.45, t * h * 0.9], [W / 2 - frame * 0.45, t * h * 0.9]]) {
        const k = new THREE.Mesh(kg, m.key); k.rotation.z = Math.PI / 2; k.position.set(x, y, 0.0105); g.add(k);
      }
      for (const [x, y] of [[t * w * 0.9, Hh / 2 - frame * 0.45], [t * w * 0.9, -Hh / 2 + frame * 0.45]]) {
        const k = new THREE.Mesh(kg, m.key); k.position.set(x, y, 0.0105); g.add(k);
      }
    }
  }
  return g;
}
