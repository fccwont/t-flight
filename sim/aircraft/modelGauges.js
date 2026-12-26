// 3D steam gauges for the glTF cockpit model (ModelCockpit): every slot gets a recessed face
// (static faces packed in one high-res atlas, drawn once), rotating 3D cards/rings where the real
// instrument has them, thin tapered 3D needles with a soft contact shadow, a lathe-turned bezel with
// depth and screws (all bezels merged into one mesh) and a cover glass that only adds reflections.
// Gauge frame: +Z toward the pilot, z = 0 is the face plane (just in front of the model's static face).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as F from './faces.js';

const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const ease = (cur, target, dt, k) => cur + (target - cur) * (1 - Math.exp(-dt * k));
const wrap180 = (a) => ((((a + 180) % 360) + 360) % 360) - 180;
const D = 0.0085; // face → bezel front

// Model-space slots. z = face plane (in front of the model's own static face / bezel lip).
export const SLOTS = [
  { id: 'asi', x: 0.356, y: 1.754, z: 0.7823, r: 0.042 },
  { id: 'ai', x: 0.256, y: 1.754, z: 0.7808, r: 0.042 },
  { id: 'alt', x: 0.153, y: 1.756, z: 0.7813, r: 0.042 },
  { id: 'tach', x: 0.051, y: 1.757, z: 0.7828, r: 0.042 },
  { id: 'tc', x: 0.356, y: 1.649, z: 0.7758, r: 0.042 },
  { id: 'dg', x: 0.256, y: 1.649, z: 0.7763, r: 0.042 },
  { id: 'vsi', x: 0.154, y: 1.65, z: 0.7748, r: 0.042 },
  { id: 'vor', x: 0.356, y: 1.541, z: 0.7515, r: 0.044, skirt: 0.017 }, // the model has a domed part here
  { id: 'adf', x: 0.153, y: 1.544, z: 0.7697, r: 0.03 },
  { id: 'vor2', x: 0.052, y: 1.543, z: 0.7686, r: 0.033 },
  { id: 'clock', x: 0.443, y: 1.743, z: 0.7795, r: 0.031 },
  { id: 'flapsS', x: 0.474, y: 1.529, z: 0.7680, r: 0.02, face: 'flaps' },
  // copilot side: flap position + engine/fuel cluster
  { id: 'flaps', x: -0.285, y: 1.757, z: 0.7808, r: 0.042 },
  { id: 'fuel', x: -0.39, y: 1.756, z: 0.7803, r: 0.042 },
  { id: 'oil', x: -0.276, y: 1.656, z: 0.7723, r: 0.036 },
  { id: 'egt', x: -0.375, y: 1.656, z: 0.7778, r: 0.036, mount: true },
  { id: 'vacamp', x: -0.47, y: 1.656, z: 0.7777, r: 0.036, mount: true },
  // the model's two rectangular cluster windows left of the six-pack
  { id: 'rect1', x: 0.477, y: 1.653, z: 0.7765, w: 0.086, h: 0.034 },
  { id: 'rect2', x: 0.477, y: 1.597, z: 0.7725, w: 0.086, h: 0.034 },
];

// Dual-needle engine gauges. a/b = left/right half: [label, min, max, tick labels {value: text}, arcs [[v0, v1, colour]], value(r)]
const G = '#18a83a', Y = '#f2c40c', R = '#e1261c';
const DUALS = {
  fuel: { title: 'FUEL QTY', unit: 'U.S. GAL', a: ['L', 0, 26, { 0: '0', 10: '10', 20: '20', 26: 'F' }, [[0, 3, R]], (r) => r.fuelLeft], b: ['R', 0, 26, { 0: '0', 10: '10', 20: '20', 26: 'F' }, [[0, 3, R]], (r) => r.fuelRight] },
  oil: { title: 'OIL', unit: '', a: ['°F', 75, 250, { 100: '100', 245: '245' }, [[100, 245, G], [245, 250, R]], (r) => r.oilTemp], b: ['PSI', 0, 115, { 0: '0', 60: '60', 115: '115' }, [[0, 20, R], [50, 90, G], [112, 115, R]], (r) => r.oilPress] },
  egt: { title: 'EGT · FF', unit: '', a: ['EGT', 1000, 1700, {}, [], (r) => r.egt], b: ['GPH', 0, 19, { 0: '0', 10: '10', 19: '19' }, [[4.5, 11.5, G]], (r) => r.fuelFlow] },
  vacamp: { title: 'VAC · AMP', unit: '', a: ['IN HG', 3, 7, { 3: '3', 5: '5', 7: '7' }, [[4.5, 5.5, G]], (r) => r.suction], b: ['AMP', -60, 60, { '-60': '−', 0: '0', 60: '+' }, [], (r) => r.amps] },
  rect1: { title: '', a: ['CHT', 100, 500, { 100: '100', 500: '500' }, [[200, 460, G], [460, 500, R]], (r) => r.cht], b: ['VOLTS', 16, 32, { 16: '16', 24: '24', 32: '32' }, [[16, 24.2, R], [24.2, 30, G]], (r) => r.volts] },
  rect2: { title: '', a: ['OAT°C', -30, 50, { '-30': '-30', 0: '0', 50: '50' }, [], (r) => r.oat], b: ['FUEL P', 0, 40, { 0: '0', 20: '20', 40: '40' }, [[20, 35, G]], (r) => r.fuelPressure] },
};
// round dual: pivots on the horizontal centre line near the rim; each needle sweeps 100° facing inward
const PIV = 62, NLEN = 56;
const dualAng = (side, f) => (side < 0 ? 140 - f * 100 : -140 + f * 100); // deg clockwise from 12 o'clock
const flapAng = (deg) => -120 + (clamp(deg, 0, 30) / 30) * 240;

function drawDual(g, d) {
  for (const [side, s] of [[-1, d.a], [1, d.b]]) {
    const [label, lo, hi, ticks, arcs] = s;
    const px = side * PIV;
    g.save();
    g.translate(px, 0);
    const f = (v) => (v - lo) / (hi - lo);
    for (const [v0, v1, col] of arcs) {
      const a0 = dualAng(side, f(v0)), a1 = dualAng(side, f(v1));
      F.band(g, Math.min(a0, a1), Math.max(a0, a1), NLEN - 9, NLEN - 2, col);
    }
    for (let k = 0; k <= 10; k++) F.tick(g, dualAng(side, k / 10), k % 5 ? NLEN - 7 : NLEN - 12, NLEN, k % 5 ? 1.6 : 2.8);
    for (const v in ticks) F.num(g, ticks[v], dualAng(side, f(+v)), NLEN - 21, 10.5);
    g.restore();
    F.text(g, label, side * 52, -50, 9, '#e8e8e8', 'bold');
  }
  if (d.title) F.text(g, d.title, 0, -72, 8.5, '#e8e8e8', 'bold');
  if (d.unit) F.text(g, d.unit, 0, 62, 6.5, '#cfcfcf', 'bold');
}
// rectangular cluster window: needles pivot at the lower corners and sweep from horizontal-inward to vertical
const RP = { x: 0.07, y: 0.86, r: 0.72 }; // pivot (fraction of W, H) and arc radius (fraction of H)
function drawRectDual(cv, d) {
  const g = cv.getContext('2d'), W = cv.width, H = cv.height;
  g.fillStyle = '#0c0c0d';
  g.fillRect(0, 0, W, H);
  for (const [side, s] of [[-1, d.a], [1, d.b]]) {
    const [label, lo, hi, ticks, arcs] = s;
    const px = side < 0 ? W * RP.x : W * (1 - RP.x), py = H * RP.y, Rr = H * RP.r;
    const ang = (f) => (side < 0 ? -f * 90 : 180 + f * 90) * DEG;
    const fr = (v) => (v - lo) / (hi - lo);
    for (const [v0, v1, col] of arcs) {
      g.strokeStyle = col;
      g.lineWidth = H * 0.07;
      g.beginPath();
      const a0 = ang(fr(v0)), a1 = ang(fr(v1));
      g.arc(px, py, Rr - H * 0.04, Math.min(a0, a1), Math.max(a0, a1));
      g.stroke();
    }
    g.strokeStyle = '#eee';
    for (let k = 0; k <= 8; k++) {
      const a = ang(k / 8), big = k % 2 === 0;
      g.lineWidth = big ? H * 0.025 : H * 0.014;
      const r0 = Rr - (big ? H * 0.13 : H * 0.08);
      g.beginPath(); g.moveTo(px + Math.cos(a) * r0, py + Math.sin(a) * r0); g.lineTo(px + Math.cos(a) * Rr, py + Math.sin(a) * Rr); g.stroke();
    }
    g.fillStyle = '#eee';
    g.font = `bold ${Math.round(H * 0.12)}px ${F.FONT}`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const v in ticks) {
      const a = ang(fr(+v));
      g.fillText(ticks[v], px + Math.cos(a) * (Rr - H * 0.24), py + Math.sin(a) * (Rr - H * 0.24));
    }
    g.font = `bold ${Math.round(H * 0.12)}px ${F.NARROW}`;
    g.textAlign = 'center';
    g.fillText(label, side < 0 ? W * 0.43 : W * 0.57, H * 0.5);
  }
  g.strokeStyle = '#2a2a2a'; g.lineWidth = H * 0.02; g.beginPath(); g.moveTo(W / 2, H * 0.1); g.lineTo(W / 2, H * 0.9); g.stroke();
}
function drawFlaps(g) {
  F.band(g, flapAng(0), flapAng(10), 84, 94, '#f4f4f4');
  for (let v = 0; v <= 30; v += 5) F.tick(g, flapAng(v), v % 10 ? 86 : 76, 97, v % 10 ? 2 : 3.4);
  const lab = { 0: 'UP', 10: '10', 20: '20', 30: '30' };
  for (const v in lab) F.num(g, lab[v], flapAng(+v), 60, v === '0' ? 14 : 17);
  F.text(g, 'FLAPS', 0, 36, 13, '#e8e8e8', 'bold');
  F.text(g, 'DEGREES', 0, 52, 7, '#cfcfcf');
}
function drawClock(g) {
  for (let i = 0; i < 60; i++) F.tick(g, i * 6, i % 5 ? 90 : 80, 98, i % 5 ? 1.4 : 3.4);
  for (let h = 1; h <= 12; h++) F.num(g, String(h), h * 30, 66, 17);
  F.text(g, 'CLOCK', 0, -30, 7.5, '#d8d8d8', 'bold');
}

// overrides (optional, used by the jet profile; null = the Cessna faces exactly as before):
//   { asi: { draw(g), angle(kt) }, vsi: { draw(g), angle(fpm) }, flaps: { draw(g), angle(deg), maxDeg },
//     tach: <round dual spec, replaces the tachometer needle>, duals: { fuel|oil|egt|vacamp|rect1|rect2: <dual spec> } }
export function buildModelGauges({ parent, setup = () => {}, aniso = 4, sys, fm, world, hiRes = false, overrides = null }) {
  const OV = overrides || {};
  const DU = OV.duals || OV.tach ? { ...DUALS, ...(OV.duals || {}), ...(OV.tach ? { tach: OV.tach } : {}) } : DUALS;
  const updaters = [];
  const tex = (cv) => {
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = aniso;
    return t;
  };
  const std = (o) => { const m = new THREE.MeshStandardMaterial(o); setup(m); return m; };
  const backlit = []; // [material, gain]
  const lit = (m, k = 1) => { backlit.push([m, k]); return m; };
  const LS = hiRes ? 1024 : 512; // layer canvases
  const M = {
    needle: lit(std({ color: 0xf4f4f2, roughness: 0.35, metalness: 0.05, emissive: 0 }), 0.7),
    needleOrange: lit(std({ color: 0xff8a1a, roughness: 0.4, emissive: 0 }), 0.6),
    needleYellow: lit(std({ color: 0xf0d040, roughness: 0.4, emissive: 0 }), 0.6),
    shadow: new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.38, depthWrite: false }),
    hub: std({ color: 0x0d0d0e, roughness: 0.3, metalness: 0.6 }),
    bezel: std({ color: 0x121315, roughness: 0.36, metalness: 0.45, side: THREE.DoubleSide }),
    screw: std({ color: 0x6a6d72, roughness: 0.3, metalness: 0.9 }),
    knob: std({ color: 0x18191b, roughness: 0.45, metalness: 0.1 }),
    knobCap: std({ color: 0x232427, roughness: 0.3, metalness: 0.25 }),
    ball: std({ color: 0x050505, roughness: 0.15, metalness: 0.3 }),
    // cover glass: black + additive → contributes only its reflections (sky, sun glints), never fogs the face
    glass: (() => {
      const m = new THREE.MeshPhysicalMaterial({
        color: 0x000000, roughness: 0.06, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05, specularIntensity: 1,
        envMapIntensity: 0.45, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      });
      setup(m);
      return m;
    })(),
  };

  // ---------- static faces: one atlas ----------
  const CELL = hiRes ? 1024 : 512, NC = 4;
  const atlas = F.canvas(CELL * NC);
  const ag = atlas.getContext('2d');
  ag.fillStyle = '#0b0b0c';
  ag.fillRect(0, 0, atlas.width, atlas.height);
  const cells = {};
  let nextCell = 0;
  const cellOf = (key, draw) => {
    if (cells[key]) return cells[key];
    const i = nextCell++, cx = (i % NC) * CELL, cy = Math.floor(i / NC) * CELL;
    if (draw) {
      ag.save();
      ag.beginPath(); ag.rect(cx, cy, CELL, CELL); ag.clip();
      draw(cx, cy);
      ag.restore();
    }
    return (cells[key] = { u: cx / atlas.width, v: 1 - (cy + CELL) / atlas.height, s: CELL / atlas.width, cx, cy });
  };
  const faceCell = (key, fn) => cellOf(key, (cx, cy) => {
    const c = F.face(CELL, fn);
    ag.clearRect(cx, cy, CELL, CELL);
    ag.drawImage(c, cx, cy);
  });
  const atlasTex = tex(atlas);
  const faceMat = lit(std({ map: atlasTex, emissiveMap: atlasTex, emissive: 0, roughness: 0.78, metalness: 0, alphaTest: 0.5 }), 1);
  const faceGeos = [], bezelGeos = [], glassGeos = [], screwGeos = [];
  const mtx = new THREE.Matrix4(), rotY = new THREE.Matrix4().makeRotationY(Math.PI);
  const slotMatrix = (s) => mtx.makeTranslation(s.x, s.y, s.z).multiply(rotY);
  // circle UVs into an atlas cell (rect: sub-rectangle v0..v1 of the cell)
  const toCell = (geo, cell, sub = [0, 0, 1, 1]) => {
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, cell.u + (sub[0] + uv.getX(i) * (sub[2] - sub[0])) * cell.s, cell.v + (sub[1] + uv.getY(i) * (sub[3] - sub[1])) * cell.s);
    return geo;
  };

  // bezel: lathe-turned ring, inner wall from the face up to a rounded lip, flat front, chamfered outside
  const latheBezel = (r0, skirt = 0.004) => {
    const r1 = r0 + 0.0048;
    const pts = [
      [r0 - 0.0002, -0.0002], [r0, D - 0.0016], [r0 + 0.0006, D - 0.0004], [r0 + 0.0016, D], [r1 - 0.0012, D],
      [r1 - 0.0003, D - 0.0007], [r1, D - 0.0024], [r1 + 0.0004, -skirt],
    ].map(([a, b]) => new THREE.Vector2(a, b));
    return new THREE.LatheGeometry(pts, 64).rotateX(Math.PI / 2);
  };
  const screws = (r0, out) => {
    const rr = r0 + 0.0026, sr = 0.0011;
    for (const a of [45, 135, 225, 315]) {
      const x = Math.sin(a * DEG) * rr, y = Math.cos(a * DEG) * rr;
      out.push(new THREE.CylinderGeometry(sr, sr * 1.1, 0.0005, 10).rotateX(Math.PI / 2).translate(x, y, D + 0.00015));
    }
  };

  // ---------- helpers ----------
  const needleGeo = (len, w, tail) => {
    const sh = new THREE.Shape();
    sh.moveTo(-w * 0.5, -tail);
    sh.lineTo(w * 0.5, -tail);
    sh.lineTo(w * 0.34, len * 0.84);
    sh.lineTo(0, len);
    sh.lineTo(-w * 0.34, len * 0.84);
    sh.closePath();
    return new THREE.ExtrudeGeometry(sh, { depth: 0.00035, bevelEnabled: false });
  };
  // needle with contact shadow; returns setter of the angle (deg clockwise from 12 o'clock)
  function needle(grp, { len, w, tail = len * 0.16, z = 0.0036, x = 0, y = 0, mat = M.needle, hub = w * 1.3 }) {
    const geo = needleGeo(len, w, tail);
    const n = new THREE.Mesh(geo, mat);
    n.position.set(x, y, z);
    const sh = new THREE.Mesh(geo, M.shadow);
    sh.position.set(x + 0.0005, y - 0.0008, 0.0006 + (z - 0.0036) * 0.3);
    sh.scale.z = 0.01;
    grp.add(sh, n);
    if (hub) {
      const h = new THREE.Mesh(new THREE.CylinderGeometry(hub, hub, 0.0012, 14).rotateX(Math.PI / 2), M.hub);
      h.position.set(x, y, z + 0.0008);
      grp.add(h);
    }
    return (deg) => { n.rotation.z = sh.rotation.z = -deg * DEG; };
  }
  const layerMat = (cv, alphaTest = 0.4) => lit(std({ map: tex(cv), emissiveMap: null, emissive: 0, roughness: 0.7, alphaTest, transparent: false }), 1);
  const disc = (r, mat, z) => { const m = new THREE.Mesh(new THREE.CircleGeometry(r, 64), mat); m.position.z = z; return m; };
  const fixLayerEmissive = (m) => { m.emissiveMap = m.map; m.needsUpdate = true; return m; };
  // knurled knob at (lx, ly) in gauge coordinates; returns the rotating group
  const knobGeo = (() => {
    const s = new THREE.Shape(), r = 0.0082, n = 30 * 4;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2, rr = i % 4 < 2 ? r : r - 0.0004;
      if (i === 0) s.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); else s.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    return new THREE.ExtrudeGeometry(s, { depth: 0.011, bevelEnabled: true, bevelThickness: 0.0006, bevelSize: 0.0005, bevelSegments: 2, curveSegments: 1 });
  })();
  function knob(grp, lx, ly, markMat = M.needle) {
    const k = new THREE.Group();
    k.position.set(lx, ly, D - 0.009);
    const m = new THREE.Mesh(knobGeo, [M.knobCap, M.knob]);
    m.castShadow = true;
    const mark = new THREE.Mesh(new THREE.BoxGeometry(0.0007, 0.0035, 0.0003), markMat);
    mark.position.set(0, 0.0052, 0.0118);
    k.add(m, mark);
    grp.add(k);
    return k;
  }

  const groups = {};
  for (const s of SLOTS) {
    const grp = new THREE.Group();
    grp.position.set(s.x, s.y, s.z);
    grp.rotation.y = Math.PI;
    parent.add(grp);
    groups[s.id] = grp;
    const M4 = slotMatrix(s).clone();
    if (s.w) {
      // rectangular window: face, frame, glass
      const sh = new THREE.Shape();
      const ow = s.w / 2 + 0.0035, oh = s.h / 2 + 0.0035;
      sh.moveTo(-ow, -oh); sh.lineTo(ow, -oh); sh.lineTo(ow, oh); sh.lineTo(-ow, oh); sh.closePath();
      const hole = new THREE.Path();
      hole.moveTo(-s.w / 2, -s.h / 2); hole.lineTo(-s.w / 2, s.h / 2); hole.lineTo(s.w / 2, s.h / 2); hole.lineTo(s.w / 2, -s.h / 2); hole.closePath();
      sh.holes.push(hole);
      const fr = new THREE.ExtrudeGeometry(sh, { depth: 0.0055, bevelEnabled: true, bevelThickness: 0.0006, bevelSize: 0.0006, bevelSegments: 2 });
      fr.translate(0, 0, -0.0005);
      fr.deleteAttribute('uv');
      bezelGeos.push(fr.applyMatrix4(M4));
      const g = new THREE.PlaneGeometry(s.w, s.h).translate(0, 0, 0.0052);
      g.deleteAttribute('uv');
      glassGeos.push(g.applyMatrix4(M4));
      continue;
    }
    const r = s.r;
    bezelGeos.push(latheBezel(r, s.skirt).deleteAttribute('uv').applyMatrix4(M4));
    {
      const arr = [];
      screws(r, arr);
      for (const g of arr) screwGeos.push(g.deleteAttribute('uv').applyMatrix4(M4));
    }
    const gl = new THREE.CircleGeometry(r + 0.0008, 48).translate(0, 0, D - 0.0012);
    gl.deleteAttribute('uv');
    glassGeos.push(gl.applyMatrix4(M4));
  }
  const addFace = (s, cell, sub) => {
    const geo = s.w ? new THREE.PlaneGeometry(s.w, s.h) : new THREE.CircleGeometry(s.r + 0.0004, 64);
    toCell(geo, cell, sub);
    faceGeos.push(geo.applyMatrix4(slotMatrix(s).clone()));
  };
  const S = (id) => SLOTS.find((q) => q.id === id);
  const rs = (s) => s.r / 0.0375; // needle scale vs. the 3 1/8" reference

  // ---------- ASI ----------
  {
    const s = S('asi');
    const asiAngle = OV.asi?.angle || F.asiAngle;
    addFace(s, faceCell('asi', OV.asi?.draw || F.drawASI));
    const set = needle(groups.asi, { len: s.r * 0.9, w: 0.0026 * rs(s), tail: 0.008 });
    let v = 0;
    updaters.push((dt, r) => { v = ease(v, r.ias || 0, dt, 6); set(asiAngle(v)); });
  }
  // ---------- Attitude ----------
  {
    const s = S('ai'), g = groups.ai, Rr = s.r;
    const bc = F.canvas(LS / 2, LS * 1.5);
    (OV.ai?.ball || F.drawAIBall)(bc);
    const ballTex = tex(bc);
    ballTex.matrixAutoUpdate = false;
    const ballMat = lit(std({ map: ballTex, emissiveMap: ballTex, emissive: 0, roughness: 0.55 }), 0.8);
    const ball = disc(Rr * 0.8, ballMat, 0.0002);
    const ring = disc(Rr + 0.0004, fixLayerEmissive(layerMat(F.face(LS, OV.ai?.ring || F.drawAIRing, { clear: true }))), 0.0016);
    const over = disc(Rr + 0.0004, fixLayerEmissive(layerMat(F.face(LS, OV.ai?.overlay || F.drawAIOverlay, { clear: true }))), 0.0052);
    // the miniature airplane sits on a stalk: give it a soft shadow on the ball
    const overSh = disc(Rr * 0.6, new THREE.MeshBasicMaterial({ map: over.material.map, color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false }), 0.0009);
    overSh.position.set(0.0006, -0.0012, 0.0009);
    g.add(ball, ring, overSh, over);
    let p = 0, b = 0;
    const k1 = 50 / 60, k2 = 50 / 180;
    updaters.push((dt, r) => {
      p = ease(p, clamp(r.pitch || 0, -40, 40), dt, 8);
      b = ease(b, r.bank || 0, dt, 8);
      ring.rotation.z = b * DEG;
      const th = -b * DEG, c = Math.cos(th), sn = Math.sin(th);
      ballTex.matrix.set(k1 * c, -k1 * sn, 0.5 - 0.5 * k1 * (c - sn), k2 * sn, k2 * c, 0.5 + p / 180 - 0.5 * k2 * (sn + c), 0, 0, 1);
    });
  }
  // ---------- Altimeter ----------
  {
    const s = S('alt'), g = groups.alt, Rr = s.r, k = rs(s);
    addFace(s, faceCell('alt', F.drawALT));
    const kc = F.canvas(256, 128);
    F.drawKollsman(kc, 29.92);
    const kt = tex(kc);
    const kw = new THREE.Mesh(new THREE.PlaneGeometry(Rr * 0.42, Rr * 0.22), lit(std({ map: kt, emissiveMap: kt, emissive: 0, roughness: 0.6 }), 0.7));
    kw.position.set(Rr * 0.32, 0, -0.0005);
    g.add(kw);
    const n10k = needle(g, { len: Rr * 0.97, w: 0.0011 * k, tail: 0, z: 0.0028, hub: 0 });
    const n1000 = needle(g, { len: Rr * 0.58, w: 0.0042 * k, tail: 0.006, z: 0.0034, hub: 0 });
    const n100 = needle(g, { len: Rr * 0.92, w: 0.0024 * k, tail: 0.008, z: 0.004 });
    const kb = knob(g, -Rr * 0.8, -Rr * 0.8);
    let shown = 0, alt = 0;
    updaters.push((dt, r) => {
      alt = ease(alt, r.altitude || 0, dt, 5);
      n100(((alt % 1000) / 1000) * 360);
      n1000(((alt % 10000) / 10000) * 360);
      n10k(((alt % 100000) / 100000) * 360);
      const baro = sys.state.altimeter?.baro ?? 29.92;
      if (baro !== shown) { shown = baro; F.drawKollsman(kc, baro); kt.needsUpdate = true; kb.rotation.z = -baro * 40; }
    });
  }
  // ---------- Tachometer (jet profile: replaced by a round dual, see the duals loop) ----------
  if (!OV.tach) {
    const s = S('tach');
    addFace(s, faceCell('tach', F.drawTach));
    const set = needle(groups.tach, { len: s.r * 0.9, w: 0.0026 * rs(s), tail: 0.008 });
    let v = 0;
    updaters.push((dt, r) => { v = ease(v, r.rpm || 0, dt, 5); set(F.tachAngle(v)); });
  }
  // ---------- Turn coordinator ----------
  {
    const s = S('tc'), g = groups.tc, Rr = s.r;
    addFace(s, faceCell('tc', F.drawTC));
    const plane = disc(Rr * 0.98, fixLayerEmissive(layerMat(F.face(LS / 2, F.drawTCPlane, { clear: true }), 0.5)), 0.0034);
    const planeSh = disc(Rr * 0.98, new THREE.MeshBasicMaterial({ map: plane.material.map, color: 0, transparent: true, opacity: 0.3, depthWrite: false }), 0.0006);
    planeSh.position.set(0.0005, -0.0009, 0.0006);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.0034 * rs(s), 14, 10), M.ball);
    ball.position.z = 0.0012;
    g.add(planeSh, plane, ball);
    let tr = 0, sl = 0;
    updaters.push((dt, r) => {
      tr = ease(tr, clamp((r.turnRate || 0) / 3, -1.6, 1.6), dt, 5);
      sl = ease(sl, clamp(-(r.slip || 0) * 4.5, -1, 1), dt, 4);
      plane.rotation.z = planeSh.rotation.z = -tr * 20 * DEG;
      const phi = sl * 10.5 * DEG;
      ball.position.x = (245 * Math.sin(phi) * Rr) / 100;
      ball.position.y = -((-190 + 245 * Math.cos(phi)) * Rr) / 100;
    });
  }
  // ---------- Heading indicator ----------
  {
    const s = S('dg'), g = groups.dg, Rr = s.r;
    const card = disc(Rr + 0.0004, fixLayerEmissive(layerMat(F.face(LS, F.drawDGCard, { clear: true }), 0)), 0.0002);
    const bugS = new THREE.Shape(), w = 0.0045 * rs(s), h = 0.0045 * rs(s);
    bugS.moveTo(-w, 0); bugS.lineTo(-w, h); bugS.lineTo(-w * 0.35, h); bugS.lineTo(0, h * 0.45); bugS.lineTo(w * 0.35, h); bugS.lineTo(w, h); bugS.lineTo(w, 0); bugS.closePath();
    const bug = new THREE.Mesh(new THREE.ExtrudeGeometry(bugS, { depth: 0.0004, bevelEnabled: false }), M.needleOrange);
    bug.position.set(0, Rr * 0.9, 0);
    const bugPivot = new THREE.Group();
    bugPivot.position.z = 0.0014;
    bugPivot.add(bug);
    const over = disc(Rr + 0.0004, fixLayerEmissive(layerMat(F.face(LS, F.drawDGOverlay, { clear: true }))), 0.0046);
    g.add(card, bugPivot, over);
    const kL = knob(g, -Rr * 0.8, -Rr * 0.8), kR = knob(g, Rr * 0.8, -Rr * 0.8, M.needleOrange);
    let h0 = 0;
    updaters.push((dt, r) => {
      h0 += wrap180((r.heading ?? 0) - h0) * (1 - Math.exp(-dt * 6));
      card.rotation.z = h0 * DEG;
      bugPivot.rotation.z = (h0 - (sys.state.ap?.hdgBug ?? 0)) * DEG;
      kL.rotation.z = -(sys.state.dg?.offset ?? 0) * 0.3;
      kR.rotation.z = -(sys.state.ap?.hdgBug ?? 0) * 0.3;
    });
  }
  // ---------- VSI ----------
  {
    const s = S('vsi');
    const vsiAngle = OV.vsi?.angle || F.vsiAngle;
    addFace(s, faceCell('vsi', OV.vsi?.draw || F.drawVSI));
    const set = needle(groups.vsi, { len: s.r * 0.9, w: 0.0026 * rs(s), tail: 0.008 });
    let v = 0;
    updaters.push((dt, r) => { v = ease(v, r.vsi || 0, dt, 3); set(vsiAngle(v)); });
  }
  // ---------- VOR heads ----------
  for (const [id, nav, gs] of [['vor', 'nav1', true], ['vor2', 'nav2', false]]) {
    const s = S(id), g = groups[id], Rr = s.r, k = rs(s);
    addFace(s, faceCell(id, (gg) => F.drawVORFace(gg, gs)));
    const ring = disc(Rr + 0.0004, fixLayerEmissive(layerMat(F.face(LS, F.drawOBSRing, { clear: true }), 0.5)), 0.0008);
    const lub = new THREE.Mesh(new THREE.ConeGeometry(0.0026 * k, 0.0055 * k, 3).rotateZ(Math.PI).translate(0, Rr * 0.97, 0.003), M.needleOrange);
    const cdiPivot = new THREE.Group();
    cdiPivot.position.set(0, Rr * 1.35, 0.0034);
    const cdi = new THREE.Mesh(new THREE.BoxGeometry(0.0015 * k, Rr * 2.0, 0.0005).translate(0, -Rr * 1.25, 0), M.needle);
    const cdiSh = new THREE.Mesh(cdi.geometry, M.shadow);
    cdiSh.position.set(0.0005, -0.0008, -0.0026);
    cdiSh.scale.z = 0.01;
    cdiPivot.add(cdiSh, cdi);
    g.add(ring, lub, cdiPivot);
    let gsPivot = null, gsFlag = null;
    if (gs) {
      gsPivot = new THREE.Group();
      gsPivot.position.set(-Rr * 1.35, 0, 0.0028);
      gsPivot.add(new THREE.Mesh(new THREE.BoxGeometry(Rr * 2.0, 0.0015 * k, 0.0005).translate(Rr * 1.25, 0, 0), M.needle));
      g.add(gsPivot);
      const c = F.canvas(96, 48); F.drawFlag(c, 'GS');
      gsFlag = new THREE.Mesh(new THREE.PlaneGeometry(Rr * 0.3, Rr * 0.16), std({ map: tex(c), roughness: 0.6 }));
      gsFlag.position.set(Rr * 0.6, Rr * 0.25, 0.0022);
      g.add(gsFlag);
    }
    const fc = F.canvas(128, 48);
    const ft = tex(fc);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(Rr * 0.4, Rr * 0.14), lit(std({ map: ft, emissiveMap: ft, emissive: 0, roughness: 0.7 }), 0.6));
    flag.position.set(0, -Rr * 0.25, 0.0004);
    const nc = F.canvas(128, 48); F.drawFlag(nc, 'NAV');
    const navFlag = new THREE.Mesh(new THREE.PlaneGeometry(Rr * 0.42, Rr * 0.18), std({ map: tex(nc), roughness: 0.6 }));
    navFlag.position.set(-Rr * 0.42, Rr * 0.32, 0.0022);
    navFlag.rotation.z = 0.25;
    g.add(flag, navFlag);
    const kb = knob(g, -s.r * 0.8 * 1.0, -s.r * 0.8);
    let cd = 0, gv = 0, shown = '';
    updaters.push((dt, r) => {
      const n = r[nav] || {};
      const valid = !!n.valid;
      cd = ease(cd, valid ? clamp(n.cdi || 0, -1, 1) : 0, dt, 4);
      cdiPivot.rotation.z = cd * 15 * DEG;
      if (gsPivot) {
        gv = ease(gv, n.gsValid ? clamp(n.gs || 0, -1, 1) : 0, dt, 4);
        gsPivot.rotation.z = gv * 15 * DEG;
        gsFlag.visible = !n.gsValid;
      }
      const obs = sys.state[nav]?.obs ?? 0;
      ring.rotation.z = obs * DEG;
      kb.rotation.z = -obs * DEG * 2;
      navFlag.visible = !valid;
      const tf = valid ? n.toFrom : 'OFF';
      if (tf !== shown) { shown = tf; F.drawFlag(fc, 'tofr', tf); ft.needsUpdate = true; }
    });
  }
  // ---------- ADF ----------
  {
    const s = S('adf'), g = groups.adf, Rr = s.r, k = rs(s);
    addFace(s, faceCell('adfLub', F.drawLubber));
    const card = disc(Rr * 0.97, fixLayerEmissive(layerMat(F.face(LS, F.drawADFCard, { clear: true }), 0)), 0.0004);
    const lub = disc(Rr + 0.0004, fixLayerEmissive(layerMat(F.face(LS, F.drawLubber, { clear: true }))), 0.0046);
    const set = needle(g, { len: Rr * 0.88, w: 0.003 * k, tail: Rr * 0.75, mat: M.needleYellow, z: 0.003 });
    g.add(card, lub);
    const kb = knob(g, -Rr * 0.8, -Rr * 0.8);
    let b = 0;
    updaters.push((dt, r) => {
      const a = r.adf || {};
      b += wrap180((a.valid ? a.bearing || 0 : 90) - b) * (1 - Math.exp(-dt * 2.5));
      set(b);
      const c = sys.state.adf?.card ?? 0;
      card.rotation.z = c * DEG;
      kb.rotation.z = -c * DEG * 2;
    });
  }
  // ---------- Clock (sim time) ----------
  {
    const s = S('clock'), g = groups.clock, Rr = s.r, k = rs(s);
    addFace(s, faceCell('clock', drawClock));
    const hh = needle(g, { len: Rr * 0.55, w: 0.0034 * k, tail: 0.004, z: 0.0028, hub: 0 });
    const mm = needle(g, { len: Rr * 0.86, w: 0.0024 * k, tail: 0.005, z: 0.0034, hub: 0 });
    const ss = needle(g, { len: Rr * 0.9, w: 0.0009 * k, tail: 0.008, z: 0.004, mat: M.needleOrange, hub: 0.0018 * k });
    let acc = 1;
    updaters.push((dt) => {
      if ((acc += dt) < 0.25) return;
      acc = 0;
      const t = (((world?.env?.time ?? 12) % 24) + 24) % 24;
      const sec = (performance.now() / 1000) % 60;
      hh(((t % 12) / 12) * 360);
      mm(((t * 60) % 60) * 6);
      ss(Math.floor(sec) * 6);
    });
  }
  // ---------- Flap position (both the big copilot gauge and the small one by the pilot's knee) ----------
  const flapMax = OV.flaps?.maxDeg ?? 30, flapA = OV.flaps?.angle || flapAng;
  for (const id of ['flaps', 'flapsS']) {
    const s = S(id);
    addFace(s, faceCell('flaps', OV.flaps?.draw || drawFlaps));
    const set = needle(groups[id], { len: s.r * 0.86, w: 0.0028 * rs(s), tail: s.r * 0.18, mat: M.needleOrange });
    let v = 0;
    updaters.push((dt) => { v = ease(v, (fm.flap || 0) * flapMax, dt, 6); set(flapA(v)); });
  }
  // ---------- Engine / fuel cluster (round duals; jet profile: the tachometer slot too) ----------
  for (const id of ['fuel', 'oil', 'egt', 'vacamp', ...(OV.tach ? ['tach'] : [])]) {
    const s = S(id), d = DU[id], g = groups[id], k = s.r / 100;
    addFace(s, faceCell(id, (gg) => drawDual(gg, d)));
    const sides = [[-1, d.a], [1, d.b]].map(([side, spec]) => ({
      side, spec, v: 0,
      set: needle(g, { len: NLEN * k * 0.95, w: 0.0022 * rs(s), tail: 0.003, x: side * PIV * k, y: 0, hub: 0.0024 * rs(s) }),
    }));
    updaters.push((dt, r) => {
      for (const o of sides) {
        const [, lo, hi, , , val] = o.spec;
        o.v = ease(o.v, clamp(((val(r) ?? lo) - lo) / (hi - lo), -0.04, 1.04), dt, 3);
        o.set(dualAng(o.side, o.v));
      }
    });
  }
  // ---------- rectangular cluster windows ----------
  {
    const cell = cellOf('rects', null);
    let half = 0;
    for (const id of ['rect1', 'rect2']) {
      const s = S(id), d = DU[id], g = groups[id];
      const ch = Math.round(CELL * (s.h / s.w));
      const cv = F.canvas(CELL, ch);
      drawRectDual(cv, d);
      const y0 = cell.cy + half * (CELL / 2);
      ag.drawImage(cv, cell.cx, y0);
      // sub-rectangle of the cell in UV (v measured from the cell bottom)
      const top = (y0 - cell.cy) / CELL, bot = top + ch / CELL;
      addFace(s, cell, [0, 1 - bot, 1, 1 - top]);
      half++;
      const sides = [-1, 1].map((side) => {
        const px = (side < 0 ? RP.x - 0.5 : 0.5 - RP.x) * s.w, py = (0.5 - RP.y) * s.h;
        return { side, spec: side < 0 ? d.a : d.b, v: 0, n: needle(g, { len: RP.r * s.h * 0.95, w: 0.0018, tail: 0.002, x: px, y: py, hub: 0.0018 }) };
      });
      updaters.push((dt, r) => {
        for (const o of sides) {
          const [, lo, hi, , , val] = o.spec;
          o.v = ease(o.v, clamp(((val(r) ?? lo) - lo) / (hi - lo), 0, 1), dt, 3);
          o.n(o.side < 0 ? 90 - o.v * 90 : -90 + o.v * 90);
        }
      });
    }
  }
  atlasTex.needsUpdate = true;

  // ---------- merged static meshes ----------
  const merged = (geos, mat, { order = 0, shadow = false } = {}) => {
    const m = new THREE.Mesh(mergeGeometries(geos.map((q) => (q.index ? q.toNonIndexed() : q))), mat);
    m.renderOrder = order;
    m.receiveShadow = true;
    m.castShadow = shadow;
    parent.add(m);
    return m;
  };
  merged(faceGeos, faceMat);
  merged(bezelGeos, M.bezel, { shadow: true });
  merged(screwGeos, M.screw);
  merged(glassGeos, M.glass, { order: 6 });
  parent.traverse((o) => { if (o.isMesh && Object.values(groups).includes(o.parent)) o.receiveShadow = true; });

  let lastLight = -1;
  return {
    groups,
    update(dt, r, light) {
      for (const u of updaters) u(dt, r);
      if (Math.abs(light - lastLight) > 0.004) {
        lastLight = light;
        for (const [m, k] of backlit) m.emissive.setRGB(1.0, 0.82, 0.6).multiplyScalar(light * 0.85 * k);
      }
    },
  };
}
