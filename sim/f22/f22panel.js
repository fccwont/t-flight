// F-22A main instrument panel, modelled after the NMUSAF cockpit photo (_dbg/f22ref/nmusaf_panel.jpg): two up-front
// displays, the overhanging integrated control panel (white keys, five green read-outs, rocker wheels), 8" PMFD between
// two 6.25" SMFDs, the lower SMFD on the pedestal, paired red warning lights on brackets, white square keys, brightness
// knobs, rounded display windows with a light edge, blue-grey foam edge on the glareshield, blue-grey structure.
// Frame: the FlightGear cockpit glb (eye at 0, 0.3, -5.1). buildPanel(root, addScreen) returns the lamps / keys.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FONT, roundRectShape, roundRectPath } from './cockpitParts.js';

const std = (color, roughness = 0.6, metalness = 0, o = {}) => { const m = new THREE.MeshStandardMaterial({ color, roughness, metalness, ...o }); m.envMapIntensity = 0.5; return m; };
let MT = null;
const mat = () => (MT ||= {
  face: std(0x1c1d1f, 0.55), body: std(0x17181a, 0.7), key: std(0xc9cbc6, 0.45), knob: std(0x595c5e, 0.5, 0.2), white: std(0xe2e3de, 0.5), edge: std(0x6f7375, 0.45, 0.3),
  foam: std(0x3a4c66, 0.95), grey: std(0x66727c, 0.7), screw: std(0x7c8084, 0.4, 0.8), cream: std(0xb9b39c, 0.7), rubber: std(0x121314, 0.9), steel: std(0x9a9ea2, 0.35, 0.9), orange: std(0xa8431f, 0.7),
});
const at = (geo, x, y, z = 0, rx = 0, ry = 0, rz = 0) => { const g = geo.index ? geo.toNonIndexed() : geo; g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1))); return g; };
class Bag { // geometry per material, one mesh each
  constructor() { this.m = new Map(); }
  add(m, g) { for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); (this.m.get(m) || this.m.set(m, []).get(m)).push(g.index ? g.toNonIndexed() : g); return this; }
  into(p) { for (const [m, l] of this.m) { const me = new THREE.Mesh(mergeGeometries(l), m); p.add(me); } return p; }
}
const plate = (w, h, d, r, holes = [], bev = 0.0018) => { const s = roundRectShape(w - 2 * bev, h - 2 * bev, r); for (const q of holes) s.holes.push(roundRectPath(q.w, q.h, q.r, q.x || 0, q.y || 0));
  const g = new THREE.ExtrudeGeometry(s, { depth: d - 2 * bev, bevelEnabled: true, bevelSize: bev, bevelThickness: bev, bevelSegments: 3, curveSegments: 6 }); g.translate(0, 0, -d + bev); return g; };
const keyG = (w, h = w, d = 0.0046) => new RoundedBoxGeometry(w, h, d, 3, 0.0011);
const discG = (r, h, seg = 24) => new THREE.CylinderGeometry(r * 0.95, r, h, seg).rotateX(Math.PI / 2);

function knobAt(B, x, y, z, r = 0.0072) { // grey cap with a white pointer
  const M = mat(); B.add(M.knob, at(discG(r, 0.013), x, y, z + 0.0065)).add(M.body, at(discG(r * 1.25, 0.0025), x, y, z + 0.001));
  B.add(M.white, at(new THREE.BoxGeometry(0.0016, r * 1.1, 0.0012), x + r * 0.28, y + r * 0.3, z + 0.0133, 0, 0, -0.8));
}
function screwAt(B, x, y, z) { B.add(mat().screw, at(discG(0.0024, 0.0012, 12), x, y, z + 0.0004)); }

// display unit: bezel plate with a rounded window, light window edge, keys on the given sides, knobs in corners
function display(B, { x = 0, y = 0, s, w, h, top = 5, bottom = 5, side = 5, knobs = [], kw = 0.0135 }) {
  const M = mat(), r = 0.007, sw = Array.isArray(s) ? s[0] : s, sh = Array.isArray(s) ? s[1] : s, bx = (w - sw) / 2, by = (h - sh) / 2;
  B.add(M.face, at(plate(w, h, 0.02, 0.008, [{ w: sw, h: sh, r }]), x, y, 0));
  const ring = roundRectShape(sw + 0.0022, sh + 0.0022, r + 0.0011); ring.holes.push(roundRectPath(sw - 0.0004, sh - 0.0004, r));
  B.add(M.edge, at(new THREE.ExtrudeGeometry(ring, { depth: 0.0012, bevelEnabled: false, curveSegments: 6 }), x, y, -0.0004));
  const row = (n, span, f) => { for (let i = 0; i < n; i++) f((i - (n - 1) / 2) * (span / n)); };
  const pitch = sw * 0.86, K = (px, py) => B.add(M.key, at(keyG(kw), px, py, 0.0012)).add(M.rubber, at(new THREE.BoxGeometry(kw + 0.0022, kw + 0.0022, 0.0006), px, py, 0.0001));
  row(top, pitch, (d) => K(x + d, y + sh / 2 + by / 2)); row(bottom, pitch, (d) => K(x + d, y - sh / 2 - by / 2));
  if (side) for (const q of [-1, 1]) row(side, sh * 0.86, (d) => K(x + q * (sw / 2 + bx / 2), y + d));
  for (const [kx, ky] of knobs) knobAt(B, x + kx * (w / 2 - bx * 0.46), y + ky * (h / 2 - by * 0.46), 0);
}

export function buildPanel(root, addScreen, model) {
  const M = mat(), out = { masters: [] };
  // ---- main panel: leans back 13 deg, 0.62 m in front of the eye
  const P = new THREE.Group(); P.position.set(0, -0.088, -5.665); P.rotation.x = -0.23; root.add(P);
  const B = new Bag();
  B.add(M.body, at(plate(0.70, 0.30, 0.03, 0.01), 0, 0.03, -0.012));
  display(B, { x: 0, y: -0.004, s: 0.198, w: 0.250, h: 0.250, side: 5, knobs: [[-1, 1], [1, 1]] });
  for (const q of [-1, 1]) {
    display(B, { x: q * 0.2275, y: -0.024, s: 0.156, w: 0.200, h: 0.203, side: 5, knobs: [[1, 1], [-1, 1]] });
    display(B, { x: q * 0.2275, y: 0.120, s: [0.104, 0.054], w: 0.146, h: 0.078, top: 0, side: 0, bottom: 3, knobs: [[1, -1]], kw: 0.0118 });
    for (const [sx, sy] of [[0.336, 0.155], [0.336, 0.075], [0.31, 0.165]]) screwAt(B, q * sx, sy, -0.01);
  }
  B.into(P);
  addScreen('pmfd', P, 0, -0.004, 0.198, 0.198); addScreen('smfdL', P, -0.2275, -0.024, 0.156, 0.156); addScreen('smfdR', P, 0.2275, -0.024, 0.156, 0.156);
  addScreen('ufdL', P, -0.2275, 0.120, 0.104, 0.054); addScreen('ufdR', P, 0.2275, 0.120, 0.104, 0.054);

  // ---- integrated control panel: a deep box hung under the HUD
  const I = new THREE.Group(); I.position.set(0, 0.098, -5.607); I.rotation.x = -0.2; root.add(I);
  const C = new Bag(), W = 0.236, H = 0.112;
  C.add(M.body, at(plate(W, H, 0.075, 0.006), 0, 0, -0.0005)).add(M.face, at(plate(W - 0.006, H - 0.006, 0.004, 0.005), 0, 0, 0.0025));
  const Z = 0.0036, k = (x, y, w, h) => C.add(M.key, at(keyG(w, h), x, y, Z));
  const labels = [];
  const L = (t, x, y, s = 0.0052) => labels.push([t, x, y, s]);
  ['COM1', 'COM2', 'NAV', 'STPT', 'ALT', 'HDG', 'SPD', 'OTHR', 'AP'].forEach((t, i) => { const x = -0.0865 + i * 0.0216; k(x, 0.0435, 0.0155, 0.0125); L(t, x, 0.0435, 0.0042); });
  [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9'], ['CLR', '0', 'ENT']].forEach((r, j) => r.forEach((t, i) => { const x = -0.0885 + i * 0.0183, y = 0.0115 - j * 0.0168; k(x, y, 0.0142, 0.0132); L(t, x, y, t.length > 1 ? 0.0044 : 0.0078); }));
  for (let j = 0; j < 5; j++) C.add(M.key, at(discG(0.0052, 0.005), -0.0235, 0.0275 - j * 0.0165, Z)); // round line-select keys
  [[0.107, 0.026], [0.107, 0.0065], [0.107, -0.0335]].forEach(([x, y]) => k(x, y, 0.0088, 0.0142));
  for (const q of [-1, 1]) for (const y of [0.022, -0.026]) C.add(M.cream, at(new THREE.CylinderGeometry(0.0125, 0.0125, 0.011, 22).rotateZ(Math.PI / 2), q * (W / 2 + 0.004), y, -0.012)); // rocker wheels
  for (const q of [-1, 1]) C.add(M.body, at(new THREE.CylinderGeometry(0.0145, 0.0165, 0.02, 20).rotateX(Math.PI / 2), q * 0.068, -H / 2 - 0.004, -0.035)); // boresight / pivot bosses
  C.into(I);
  // read-outs: one wide canvas per strip column (green LED text), legends on the white keys
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 512; const g = cv.getContext('2d');
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const strip = new THREE.Mesh(new THREE.PlaneGeometry(0.108, 0.0835), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })); strip.position.set(0.0405, -0.0055, Z - 0.0005); I.add(strip);
  C.m.clear();
  let last = '';
  out.icp = (lines) => { // five lines [label, value]
    const key = lines.join('|'); if (key === last) return; last = key;
    g.fillStyle = '#1b1c1e'; g.fillRect(0, 0, 1024, 512);
    lines.forEach(([a, b], i) => { const y = i * 101 + 8; g.fillStyle = '#04120a'; g.fillRect(6, y, 1012, 80); g.strokeStyle = '#2d3032'; g.lineWidth = 4; g.strokeRect(6, y, 1012, 80);
      g.fillStyle = '#46e07a'; g.font = '600 62px Consolas, monospace'; g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillText(a, 34, y + 43); g.textAlign = 'right'; g.fillText(b, 990, y + 43); });
    tex.needsUpdate = true; };
  out.icpMat = strip.material;
  out.icp([['COM1', ''], ['COM2', ''], ['HDG', ''], ['ALT', ''], ['SPD', '']]);
  // dark legends printed on the keys
  const lc = document.createElement('canvas'); lc.width = 1416; lc.height = 672; const l = lc.getContext('2d'); l.fillStyle = '#1c1e20'; l.textAlign = 'center'; l.textBaseline = 'middle';
  for (const [t, x, y, s] of labels) { l.font = `700 ${s * 6000}px ${FONT}`; l.fillText(t, (x / W + 0.5) * 1416, (0.5 - y / H) * 672, 82); }
  const lt = new THREE.CanvasTexture(lc); lt.colorSpace = THREE.SRGBColorSpace; lt.anisotropy = 8;
  const lm = new THREE.MeshStandardMaterial({ map: lt, transparent: true, depthWrite: false, roughness: 0.6 }); const lp = new THREE.Mesh(new THREE.PlaneGeometry(W, H), lm); lp.position.z = Z + 0.0026; lp.renderOrder = 2; I.add(lp);

  // ---- paired warning lights on grey brackets, left and right of the ICP
  for (const [q, kind, a, b] of [[-1, 'warn', 'MASTER\nWARN', 'FIRE'], [1, 'caut', 'MASTER\nCAUT', 'ENG']]) {
    const G = new THREE.Group(); G.position.set(q * 0.176, 0.141, -5.6); G.rotation.set(-0.15, -q * 0.12, 0); root.add(G);
    new Bag().add(M.grey, at(plate(0.062, 0.031, 0.022, 0.004), 0, 0, 0)).add(M.steel, at(new THREE.BoxGeometry(0.012, 0.02, 0.03), -q * 0.035, 0, -0.02)).into(G);
    [a, b].forEach((t, i) => {
      const c = document.createElement('canvas'); c.width = c.height = 128; const e = c.getContext('2d'); e.fillStyle = kind === 'warn' ? '#b5221a' : '#a8620f'; e.fillRect(0, 0, 128, 128);
      e.fillStyle = '#1a0c0a'; e.font = `700 27px ${FONT}`; e.textAlign = 'center'; e.textBaseline = 'middle'; t.split('\n').forEach((s, n, A) => e.fillText(s, 64, 64 + (n - (A.length - 1) / 2) * 30));
      const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace;
      const m = new THREE.MeshStandardMaterial({ map: tx, emissiveMap: tx, emissive: new THREE.Color(0xffffff), emissiveIntensity: 0, roughness: 0.3 });
      const cap = new THREE.Mesh(new RoundedBoxGeometry(0.0235, 0.0225, 0.009, 2, 0.0015), m); cap.position.set((i - 0.5) * 0.0268, -0.0005, 0.004); G.add(cap);
      if (i === 0) out.masters.push({ b: { mat: m, mesh: cap }, kind });
    });
  }

  // ---- lower SMFD on the pedestal
  const S = new THREE.Group(); S.position.set(0, -0.325, -5.575); S.rotation.x = -0.62; root.add(S);
  const D = new Bag(); D.add(M.body, at(plate(0.196, 0.205, 0.09, 0.008), 0, 0, -0.012)); display(D, { s: 0.150, w: 0.196, h: 0.205, side: 5, knobs: [[1, 1], [-1, 1]] }); D.into(S);
  addScreen('smfdC', S, 0, 0, 0.150, 0.150);

  // ---- glareshield: blue-grey foam edge, footwell structure, vent box with an eyeball outlet, cable looms
  const F = new Bag();
  const rim = (pts, r) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'catmullrom', 0.12), 70, r, 8);
  for (const q of [-1, 1]) {
    F.add(M.grey, at(new THREE.BoxGeometry(0.004, 0.30, 0.34), q * 0.132, -0.40, -5.70, 0.1));
    for (let i = 0; i < 4; i++) F.add(M.grey, at(new THREE.CapsuleGeometry(0.010, 0.17, 4, 10).rotateX(Math.PI / 2), q * 0.131, -0.33 - i * 0.045, -5.66, 0.25)); // beaded web
    for (let i = 0; i < 7; i++) F.add(M.screw, at(new THREE.SphereGeometry(0.003, 8, 6), q * 0.129, -0.27, -5.83 + i * 0.045));
  }
  for (const q of [-1, 1]) F.add(M.foam, rim([[q * 0.342, -0.15, -5.652], [q * 0.341, -0.044, -5.602], [q * 0.318, 0.06, -5.618], [q * 0.298, 0.137, -5.634], [q * 0.268, 0.159, -5.638], [q * 0.2, 0.16, -5.638], [q * 0.128, 0.16, -5.638]], 0.0058));
  F.into(root);
  // canopy switch placard on the right sill
  const pc = document.createElement('canvas'); pc.width = 320; pc.height = 176; const e = pc.getContext('2d'); e.fillStyle = '#141517'; e.fillRect(0, 0, 320, 176); e.strokeStyle = '#d8dad6'; e.lineWidth = 7; e.strokeRect(9, 9, 302, 158);
  e.fillStyle = '#d8dad6'; e.font = `600 36px ${FONT}`; e.textBaseline = 'middle'; e.fillText('CANOPY', 26, 72); e.fillText('SWITCH', 26, 110); ['UP', 'HOLD', 'DOWN'].forEach((s, i) => e.fillText(s, 216, 46 + i * 43)); e.lineWidth = 4; e.beginPath(); for (let i = 0; i < 3; i++) { e.moveTo(168, 46 + i * 43); e.lineTo(206, 46 + i * 43); } e.moveTo(168, 46); e.lineTo(168, 132); e.stroke();
  const pt = new THREE.CanvasTexture(pc); pt.colorSpace = THREE.SRGBColorSpace; pt.anisotropy = 8; const pm = new THREE.MeshStandardMaterial({ map: pt, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2 });
  root.updateWorldMatrix(true, true); // (put where the pilot's look down the right sill meets the tub)
  const eye = new THREE.Vector3(0, 0.3, -5.1), dir = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(-0.62, -0.98, 0, 'YXZ')), rw = new THREE.Matrix3().getNormalMatrix(root.matrixWorld);
  const hit = new THREE.Raycaster(eye.clone().applyMatrix4(root.matrixWorld), dir.clone().transformDirection(root.matrixWorld)).intersectObject(model, true)[0];
  if (hit) {
    const pl = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.029, 0.001), pm), n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld).applyMatrix3(rw.clone().invert()).normalize(); if (n.dot(dir) > 0) n.negate();
    const right = new THREE.Vector3(0, 0, 1).addScaledVector(n, -n.z).normalize(), up = new THREE.Vector3().crossVectors(n, right);
    pl.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, n)); pl.position.copy(root.worldToLocal(hit.point.clone())).addScaledVector(n, 0.0008); root.add(pl);
  }
  return out;
}

// removes the triangles of the FlightGear panel that this one replaces (tests triangle centres, glb frame)
export function cutPanel(model, inside) {
  const v = new THREE.Vector3(), c = new THREE.Vector3(); let n = 0;
  model.updateMatrixWorld(true);
  model.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry, I = g.index, P = g.attributes.position; if (!I) return;
    const keep = [];
    for (let i = 0; i < I.count; i += 3) { c.set(0, 0, 0); for (let k = 0; k < 3; k++) c.add(v.fromBufferAttribute(P, I.getX(i + k)).applyMatrix4(o.matrixWorld)); c.multiplyScalar(1 / 3);
      if (inside(c, o)) n++; else keep.push(I.getX(i), I.getX(i + 1), I.getX(i + 2)); }
    if (keep.length < I.count) { o.geometry = g.clone(); o.geometry.setIndex(keep); }
  });
  return n;
}
