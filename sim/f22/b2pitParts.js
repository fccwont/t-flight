// B-2 crew-station hardware (b2cockpit.js): draw-call-cheap building blocks.
//   keyGrid   a block of push keys as ONE mesh (raised keys merged, legends on a shared canvas, backlit legend map);
//             keyAt(uv) maps a raycast hit to the key index
//   lampGrid  annunciator / caution panel: one mesh, cells relit by redrawing the emissive canvas
//   lever     throttle lever (dark arm + ridged black head) on a pivot
//   stick     fighter-type centre stick: boot, shaft, grip with trim hat / trigger / buttons
//   roundBezel standby-instrument case (black ring + screws)
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FONT, rbox, mats } from './cockpitParts.js';

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function tex(c, srgb = true) { const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }
function fitText(x, s, maxW, size) { x.font = `600 ${size}px ${FONT}`; const w = Math.max(...String(s).split('\n').map((l) => x.measureText(l).width)); return w > maxW ? size * maxW / w : size; }
function text(x, s, cx, cy, size) {
  const lines = String(s).split('\n');
  x.font = `600 ${size}px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle';
  lines.forEach((l, i) => x.fillText(l, cx, cy + (i - (lines.length - 1) / 2) * size * 1.02));
}

// geometry of a w x h key block: boxes per key, UVs = planar projection of the block (so the canvas maps 1:1)
function keyGeometry(cols, rows, W, H, kw, kh, depth) {
  const geos = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const g = new THREE.BoxGeometry(kw, kh, depth);
    g.translate(-W / 2 + (i + 0.5) * W / cols, H / 2 - (j + 0.5) * H / rows, depth / 2);
    const p = g.attributes.position, uv = g.attributes.uv;
    for (let k = 0; k < p.count; k++) uv.setXY(k, (p.getX(k) + W / 2) / W, (p.getY(k) + H / 2) / H);
    geos.push(g);
  }
  // backing plate (key wells)
  const b = new THREE.BoxGeometry(W, H, 0.002); b.translate(0, 0, 0.001);
  const p = b.attributes.position, uv = b.attributes.uv;
  for (let k = 0; k < p.count; k++) uv.setXY(k, (p.getX(k) + W / 2) / W, (p.getY(k) + H / 2) / H);
  geos.push(b);
  return mergeGeometries(geos.map((g) => g.toNonIndexed()));
}

// labels: row-major list ('' = blank key); light caps (photo: light-grey CNI / DEP keys) or dark caps with lit legends
export function keyGrid({ cols, rows, labels, w, h, light = true, legend, lit = '#ffe2b8', depth = 0.006, px = 3200, font = 0.42 }) {
  const PW = Math.round(w * px), PH = Math.round(h * px);
  const col = canvas(PW, PH), emi = canvas(PW, PH), x = col.getContext('2d'), e = emi.getContext('2d');
  x.fillStyle = '#0c0d0e'; x.fillRect(0, 0, PW, PH); e.fillStyle = '#000'; e.fillRect(0, 0, PW, PH);
  const cw = PW / cols, ch = PH / rows;
  labels.forEach((lab, k) => {
    const i = k % cols, j = Math.floor(k / cols), x0 = i * cw, y0 = j * ch;
    if (lab === null) return;
    const g = x.createLinearGradient(0, y0, 0, y0 + ch);
    if (light) { g.addColorStop(0, '#d6d8d2'); g.addColorStop(1, '#a9aca6'); } else { g.addColorStop(0, '#2a2c2e'); g.addColorStop(1, '#17181a'); }
    x.fillStyle = g; x.fillRect(x0 + cw * 0.06, y0 + ch * 0.07, cw * 0.88, ch * 0.86);
    x.strokeStyle = 'rgba(0,0,0,0.5)'; x.lineWidth = Math.max(1, cw * 0.03); x.strokeRect(x0 + cw * 0.06, y0 + ch * 0.07, cw * 0.88, ch * 0.86);
    if (!lab) return;
    const fs = fitText(x, lab, cw * 0.78, ch * font);
    x.fillStyle = legend || (light ? '#151515' : '#e8e4d8'); text(x, lab, x0 + cw / 2, y0 + ch / 2, fs);
    e.fillStyle = '#fff'; text(e, lab, x0 + cw / 2, y0 + ch / 2, fs);
  });
  const kw = w / cols * 0.86, kh = h / rows * 0.84;
  const geo = keyGeometry(cols, rows, w, h, kw, kh, depth);
  const mat = new THREE.MeshStandardMaterial({ map: tex(col), emissiveMap: tex(emi), emissive: new THREE.Color(lit), emissiveIntensity: 0, roughness: light ? 0.55 : 0.6 });
  mat.envMapIntensity = 0.4;
  const mesh = new THREE.Mesh(geo, mat);
  const keyAt = (uv) => { const i = Math.min(cols - 1, Math.floor(uv.x * cols)), j = Math.min(rows - 1, Math.floor((1 - uv.y) * rows)); return j * cols + i; };
  return { mesh, mat, keyAt, labels, w, h, cols, rows, depth };
}

// annunciator matrix: cells with engraved captions; set(litMap) relights { index: colour }
export function lampGrid({ cols, rows, labels, w, h, px = 3000 }) {
  const PW = Math.round(w * px), PH = Math.round(h * px);
  const col = canvas(PW, PH), emi = canvas(PW, PH), x = col.getContext('2d'), e = emi.getContext('2d');
  const cw = PW / cols, ch = PH / rows;
  x.fillStyle = '#060606'; x.fillRect(0, 0, PW, PH);
  labels.forEach((lab, k) => {
    const i = k % cols, j = Math.floor(k / cols), x0 = i * cw, y0 = j * ch;
    x.fillStyle = '#1b1c1c'; x.fillRect(x0 + cw * 0.05, y0 + ch * 0.08, cw * 0.9, ch * 0.84);
    if (!lab) return;
    x.fillStyle = '#a8a59c'; text(x, lab, x0 + cw / 2, y0 + ch / 2, fitText(x, lab, cw * 0.82, ch * 0.34));
  });
  const etex = tex(emi);
  const mat = new THREE.MeshStandardMaterial({ map: tex(col), emissiveMap: etex, emissive: 0xffffff, emissiveIntensity: 1, roughness: 0.3 });
  mat.envMapIntensity = 0.5;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  let key = '';
  const set = (lit, k = 1) => {
    const nk = JSON.stringify(lit) + k;
    if (nk === key) return; key = nk;
    e.fillStyle = '#000'; e.fillRect(0, 0, PW, PH);
    for (const [idx, c] of Object.entries(lit)) {
      const i = idx % cols, j = Math.floor(idx / cols), x0 = i * cw, y0 = j * ch;
      e.globalAlpha = 0.22 * k; e.fillStyle = c; e.fillRect(x0 + cw * 0.05, y0 + ch * 0.08, cw * 0.9, ch * 0.84);
      e.globalAlpha = k; e.fillStyle = c; text(e, labels[idx], x0 + cw / 2, y0 + ch / 2, fitText(e, labels[idx], cw * 0.82, ch * 0.34));
      e.globalAlpha = 1;
    }
    etex.needsUpdate = true;
  };
  set({});
  return { mesh, mat, set, labels };
}

// throttle lever: pivot group at the deck surface; set(t 0..1) swings the head forward
export function lever(M) {
  const g = new THREE.Group(), arm = new THREE.Group(); g.add(arm);
  const shaft = rbox(0.008, 0.085, 0.012, 0.003, M.metalDark); shaft.position.y = 0.042; arm.add(shaft);
  const head = rbox(0.024, 0.03, 0.052, 0.008, M.grip); head.position.set(0, 0.092, -0.008); arm.add(head);
  for (let i = 0; i < 3; i++) { const r = rbox(0.026, 0.004, 0.006, 0.0015, M.black); r.position.set(0, 0.108, -0.026 + i * 0.012); arm.add(r); }
  return { group: g, arm, head, set: (t) => { arm.rotation.x = 0.42 - t * 0.84; } };
}

// fighter-type centre stick: returns { mount, stick } (stick pivots at the boot)
export function stick(M) {
  const mount = new THREE.Group();
  const base = rbox(0.13, 0.03, 0.13, 0.01, M.black); base.position.y = 0.015; mount.add(base);
  const boot = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.055, 0.06, 18, 4), M.rubber); boot.position.y = 0.06; mount.add(boot);
  const s = new THREE.Group(); s.position.y = 0.05; mount.add(s);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.013, 0.3, 12), M.metalDark); shaft.position.y = 0.15; s.add(shaft);
  const prof = [[0, 0], [0.017, 0], [0.021, 0.03], [0.023, 0.07], [0.021, 0.1], [0.014, 0.118], [0, 0.121]].map(([x, y]) => new THREE.Vector2(x, y));
  const grip = new THREE.Mesh(new THREE.LatheGeometry(prof, 20), M.grip); grip.position.y = 0.29; grip.scale.set(1, 1, 1.25); grip.rotation.x = 0.15; s.add(grip);
  const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.005, 0.008, 10), M.metal); hat.position.set(0, 0.412, -0.006); s.add(hat);
  const trig = rbox(0.008, 0.026, 0.01, 0.003, M.black); trig.position.set(0, 0.35, -0.03); trig.rotation.x = 0.3; s.add(trig);
  const pick = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.006, 10), M.red); pick.rotation.z = Math.PI / 2; pick.position.set(-0.022, 0.39, 0); s.add(pick);
  const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0035, 0.006, 10), M.black); btn.rotation.z = Math.PI / 2; btn.position.set(0.022, 0.375, -0.006); s.add(btn);
  return { mount, stick: s };
}

export function roundBezel(r, M) {
  const g = new THREE.Group();
  const sq = rbox(r * 2.5, r * 2.5, 0.012, 0.004, M.black); sq.position.z = -0.004; g.add(sq);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 1.03, r * 0.09, 8, 32), M.dark); ring.position.z = 0.003; g.add(ring);
  for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const sc = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.1, r * 0.1, 0.002, 8), M.metal); sc.rotation.x = Math.PI / 2; sc.position.set(sx * r * 1.05, sy * r * 1.05, 0.003); g.add(sc); }
  return g;
}

// shared extra materials
let XM = null;
export function b2Mats() {
  if (XM) return XM;
  const B = mats();
  XM = {
    metalDark: new THREE.MeshStandardMaterial({ color: 0x3a3d40, roughness: 0.45, metalness: 0.7 }),
    greyPanel: null,
    flood: new THREE.MeshStandardMaterial({ color: 0x202020, emissive: 0xfff1dc, emissiveIntensity: 0, roughness: 0.4 }),
    amber: new THREE.MeshStandardMaterial({ color: 0x3a2405, emissive: 0xffa21e, emissiveIntensity: 0, roughness: 0.3 }),
    redLamp: new THREE.MeshStandardMaterial({ color: 0x300606, emissive: 0xff2a1a, emissiveIntensity: 0, roughness: 0.3 }),
    binder: new THREE.MeshStandardMaterial({ color: 0xd9b52a, roughness: 0.75 }),
  };
  for (const m of Object.values(XM)) if (m) m.envMapIntensity = 0.4;
  return XM;
}
