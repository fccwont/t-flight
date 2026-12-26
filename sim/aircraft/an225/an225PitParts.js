// An-225 flight deck building blocks (docs/AN225_COCKPIT.md): materials in the Antonov palette (blue-green panels,
// black instrument bezels, grey-green lining), textured panel slabs (sim/f22/cockpitParts.js panelTextures: Cyrillic
// legends, Dzus screws, wear, baked contact shadows), and draw-call-cheap hardware banks:
//   LampBank   - every annunciator / lit push-button legend of the deck in ONE atlas mesh (lit state = emissive canvas,
//                redrawn only when a lamp changes)
//   SwitchBank - every toggle bat as ONE InstancedMesh (+ merged static nuts), tilted per state each frame
//   KnobBank   - every rotary knob as ONE InstancedMesh, turned by its getter
import * as THREE from 'three';
import { panelTextures, panelMaterial, panelMesh, rbox, FONT } from '../../f22/cockpitParts.js';
import { microSurface } from '../pitLook.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
// Antonov flight-deck paint: a desaturated blue-green ("Antonov turquoise") on the panels, darker on consoles
export const COL = { panel: '#6f9ba2', panelDark: '#557f86', console: '#67939b', lining: '#b9b8b0', black: '#151617', glare: '#1a1c1d' };

let M = null;
export function pitMats() {
  if (M) return M;
  const S = (color, rough, metal = 0) => { const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal }); m.envMapIntensity = 0.5; return m; };
  M = {
    panel: S(COL.panel, 0.62), panelDark: S(COL.panelDark, 0.66), console: S(COL.console, 0.64),
    bezel: S(0x121314, 0.5, 0.1), black: S(0x141516, 0.55, 0.1), dark: S(0x222426, 0.65, 0.1),
    metal: S(0xa4a8ac, 0.35, 0.9), chrome: S(0xd2d5d8, 0.2, 1.0), steel: S(0x4b4f53, 0.45, 0.7),
    grip: S(0x18191a, 0.8, 0), ivory: S(0xd8d2c0, 0.45, 0), red: S(0xa3241b, 0.45, 0.05), yellow: S(0xd0a822, 0.5, 0),
    seat: S(0x3d4a44, 0.95, 0), seatDark: S(0x2a2c2b, 0.85, 0), floor: S(0x23356e, 1.0, 0), rubber: S(0x101010, 0.95, 0),
    yoke: S(0x8d9192, 0.5, 0.15), yokeDark: S(0x2a2c2e, 0.55, 0.1), pedal: S(0xb27a3c, 0.7, 0.05), wood: null, curtain: S(0x27325a, 0.97, 0), knobYel: S(0xe0b21e, 0.45, 0),
    lining: S(COL.lining, 0.85, 0), glare: S(0x1b1d1e, 0.92, 0), cloth: S(0x38443f, 0.95, 0), leather: S(0x2a2420, 0.7, 0),
    glass: null, shell: S(0xc9cbc6, 0.5, 0),
  };
  M.wood = woodMat();
  M.curtain.side = THREE.DoubleSide;
  M.seat.map = seatTex(); M.seat.color.setHex(0xffffff);
  microSurface(M.curtain, 0.05, 1.2); microSurface(M.yoke, 0.25, 0); microSurface(M.pedal, 0.2, 0.6);
  microSurface(M.panel, 0.22, 0); microSurface(M.panelDark, 0.22, 0); microSurface(M.console, 0.22, 0);
  microSurface(M.black, 0.25, 0); microSurface(M.grip, 0.3, 0.6); microSurface(M.seat, 0.08, 1.0); microSurface(M.seatDark, 0.08, 1.0);
  microSurface(M.floor, 0.05, 1.2); microSurface(M.glare, 0.08, 0.8); microSurface(M.cloth, 0.06, 1.0); microSurface(M.leather, 0.25, 0.3); microSurface(M.shell, 0.2, 0);
  return M;
}

// crew seat cover: dark green-grey cloth with cream fan motifs in a staggered grid (photos an225_02 / _03)
function seatTex() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#52615a'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '120,140,125'},0.12)`; g.fillRect(Math.random() * 256, Math.random() * 256, 1.5, 1.5); }
  for (let r = 0; r < 4; r++) for (let q = 0; q < 4; q++) {
    const x = q * 64 + (r % 2) * 32 + 16, y = r * 64 + 32;
    g.fillStyle = '#c9c2a2';
    for (let k = -2; k <= 2; k++) { g.beginPath(); g.ellipse(x + k * 4.2, y - Math.abs(k) * 1.6, 2.4, 6, k * 0.32, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = '#8f9a7a'; g.fillRect(x - 1, y + 4, 2, 5);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2.5, 2.5); t.anisotropy = 8;
  return t;
}

// wood-grain laminate (crew desks)
function woodMat() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 1024;
  const g = c.getContext('2d');
  g.fillStyle = '#6b4227'; g.fillRect(0, 0, 256, 1024);
  for (let i = 0; i < 260; i++) {
    const x = Math.random() * 256, w = 0.5 + Math.random() * 2.5, l = Math.random() < 0.5 ? 0.06 : 0.12;
    g.strokeStyle = `rgba(${Math.random() < 0.5 ? '30,15,5' : '140,90,50'},${l})`; g.lineWidth = w;
    g.beginPath(); g.moveTo(x, 0); for (let y = 0; y <= 1024; y += 64) g.lineTo(x + Math.sin(y / 180 + i) * 6, y); g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  const m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.38, metalness: 0 });
  m.envMapIntensity = 0.5;
  return m;
}

// textured panel slab: w x h (m), face toward +z, origin at the face centre. legends / marks / ao in panel metres.
export function panel(w, h, { color = COL.panel, legends = [], marks = [], ao = [], depth = 0.02, screws = true, wear = 0.45, px = 1500, r = 0.008, shade, paint = null } = {}) {
  const t = panelTextures({ w, h, color, legends, marks, ao, screws, wear, px, paint, shade: shade ?? { top: 0.06, left: 0.03, right: 0.03, bottom: 0.03, amount: 0.35 } });
  const m = panelMaterial(t, { roughness: 0.62, env: 0.5, normal: 0.7 });
  m.emissive.setHex(0xffe6c4); // warm-white backlit legends
  const me = panelMesh(w, h, depth, m, { r, bevel: 0.003, sideMat: pitMats().panelDark });
  me.userData.panelMat = m;
  return me;
}

// bezel behind a round gauge: square black plate with 4 screws + a raised ring
let greyBezel = null;
export function gaugeBezel(r, grey = false) {
  const P = pitMats(), g = new THREE.Group();
  if (grey && !greyBezel) { greyBezel = new THREE.MeshStandardMaterial({ color: 0x9a9fa0, roughness: 0.55 }); greyBezel.envMapIntensity = 0.4; }
  const sq = rbox(r * 2.36, r * 2.36, 0.012, r * 0.25, grey ? greyBezel : P.bezel); sq.position.z = -0.003; g.add(sq);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 1.035, r * 0.07, 6, 36), P.black); ring.position.z = 0.0035; g.add(ring);
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.0, r * 1.0, 0.007, 36, 1, true), P.dark); wall.rotation.x = Math.PI / 2; wall.position.z = 0.0005; g.add(wall);
  for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const s = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.075, r * 0.075, 0.002, 8), P.metal);
    s.rotation.x = Math.PI / 2; s.position.set(sx * r * 0.98, sy * r * 0.98, 0.003); g.add(s);
  }
  return g;
}

// ---------------------------------------------------------------------------------------------- lamps / lit buttons
const LAMP = {
  amber: ['#2a1d08', '#ffb23a'], green: ['#0d2410', '#7dff8a'], red: ['#2a0a08', '#ff4a32'], white: ['#1e1f1e', '#fff2dc'], blue: ['#0a1426', '#7fb4ff'],
};
export class LampBank {
  constructor() { this.items = []; this.cell = [128, 64]; }
  // anchor-local rect (x, y centre, w, h m); text: legend ('\n' for 2 lines); kind: LAMP key; get(): lit; button: draw as cap
  add(anchor, x, y, w, h, text, kind = 'amber', get = () => false, { button = false, z = 0.0042 } = {}) {
    const it = { anchor, x, y, w, h, text, kind, get, button, z, on: null };
    this.items.push(it);
    return it;
  }
  finalize(root) {
    const n = this.items.length, cols = 16, [cw, ch] = this.cell;
    const rows = Math.ceil(n / cols);
    const W = cols * cw, H = THREE.MathUtils.ceilPowerOfTwo(Math.max(64, rows * ch));
    const mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
    this.base = mk(); this.emi = mk();
    const g = this.base.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    this.items.forEach((it, i) => {
      it.px = [(i % cols) * cw, Math.floor(i / cols) * ch, cw, ch];
      const [x, y] = it.px, [bg] = LAMP[it.kind];
      // unlit lens: dark tinted glass, legend faintly readable (engraved)
      g.fillStyle = it.button ? '#1c1d1e' : bg; g.fillRect(x, y, cw, ch);
      if (!it.button) { const gr = g.createLinearGradient(0, y, 0, y + ch); gr.addColorStop(0, 'rgba(255,255,255,0.10)'); gr.addColorStop(0.5, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(x, y, cw, ch); }
      g.strokeStyle = '#000'; g.lineWidth = 6; g.strokeRect(x + 3, y + 3, cw - 6, ch - 6);
      this._text(g, it, it.button ? '#d9dcd6' : 'rgba(210,210,200,0.35)');
    });
    const tex = (c) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
    this.mapTex = tex(this.base); this.emiTex = tex(this.emi);
    this._redraw(true);
    root.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const geos = this.items.map((it) => {
      const geo = new THREE.PlaneGeometry(it.w, it.h);
      const [x, y] = it.px, u0 = x / W, u1 = (x + cw) / W, v1 = 1 - y / H, v0 = 1 - (y + ch) / H;
      const uv = geo.attributes.uv;
      uv.setXY(0, u0, v1); uv.setXY(1, u1, v1); uv.setXY(2, u0, v0); uv.setXY(3, u1, v0);
      geo.translate(it.x, it.y, it.z);
      geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, it.anchor.matrixWorld));
      return geo;
    });
    const merged = mergeSimple(geos);
    this.mat = new THREE.MeshStandardMaterial({ map: this.mapTex, emissiveMap: this.emiTex, emissive: 0xffffff, emissiveIntensity: 1.6, roughness: 0.25, metalness: 0 });
    this.mat.envMapIntensity = 0.5;
    this.mesh = new THREE.Mesh(merged, this.mat); this.mesh.name = 'an225-lamps';
    root.add(this.mesh);
    // button bodies: dark caps behind the lit faces
    const caps = this.items.filter((it) => it.button);
    if (caps.length) {
      const geo = new THREE.BoxGeometry(1, 1, 1);
      const im = new THREE.InstancedMesh(geo, pitMats().black, caps.length);
      const m = new THREE.Matrix4(), s = new THREE.Matrix4();
      caps.forEach((it, i) => {
        s.makeScale(it.w * 1.12, it.h * 1.12, 0.008).setPosition(it.x, it.y, it.z - 0.0045);
        m.multiplyMatrices(inv, it.anchor.matrixWorld).multiply(s);
        im.setMatrixAt(i, m);
      });
      im.name = 'an225-caps';
      root.add(im);
      this.capMesh = im;
    }
  }
  _text(g, it, col) {
    const [x, y, cw, ch] = it.px;
    const lines = String(it.text).split('\n');
    let fs = Math.min(ch * (lines.length > 1 ? 0.36 : 0.5), 30);
    g.font = `700 ${fs}px ${FONT}`;
    const mw = Math.max(...lines.map((l) => g.measureText(l).width));
    if (mw > cw * 0.88) { fs *= (cw * 0.88) / mw; g.font = `700 ${fs}px ${FONT}`; }
    g.fillStyle = col; g.textAlign = 'center'; g.textBaseline = 'middle';
    lines.forEach((l, i) => g.fillText(l, x + cw / 2, y + ch / 2 + (i - (lines.length - 1) / 2) * fs * 1.08 + 1));
  }
  _redraw(force) {
    const e = this.emi.getContext('2d');
    if (force) { e.fillStyle = '#000'; e.fillRect(0, 0, this.emi.width, this.emi.height); }
    for (const it of this.items) {
      const [x, y, cw, ch] = it.px, [, lit] = LAMP[it.kind];
      e.fillStyle = '#000'; e.fillRect(x, y, cw, ch);
      if (it.on) {
        if (it.button) { this._text(e, it, lit); }
        else {
          const gr = e.createRadialGradient(x + cw / 2, y + ch / 2, 2, x + cw / 2, y + ch / 2, cw * 0.6);
          gr.addColorStop(0, lit); gr.addColorStop(1, shade(lit, 0.55));
          e.fillStyle = gr; e.fillRect(x + 6, y + 6, cw - 12, ch - 12);
          this._text(e, it, '#1a1206');
        }
      } else if (this.backlit && it.button) this._text(e, it, '#5a5040');
    }
    this.emiTex.needsUpdate = true;
  }
  // test: all lamps lit (lamp test button); powered: bus voltage present
  update(powered, test = false, backlit = false) {
    let dirty = backlit !== this.backlit;
    this.backlit = backlit;
    for (const it of this.items) {
      let v = false;
      try { v = powered && (test || !!it.get()); } catch { v = false; }
      if (v !== it.on) { it.on = v; dirty = true; }
    }
    if (dirty) this._redraw(false);
  }
}
function shade(hex, k) { const c = new THREE.Color(hex).multiplyScalar(k); return '#' + c.getHexString(); }

// ---------------------------------------------------------------------------------------------- toggle switches
export class SwitchBank {
  constructor() { this.items = []; }
  // get(): state (bool or index into positions); positions: bat angles (rad, + = toward panel +y)
  add(anchor, x, y, get, { positions = [-0.42, 0.42], color = 'chrome', axis = 'x' } = {}) {
    const it = { anchor, x, y, get, positions, color, axis, a: null };
    this.items.push(it);
    return it;
  }
  finalize(root) {
    const P = pitMats();
    root.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
    // bat: tapered lever + ball, pointing along +z (out of the panel) before tilting
    const bat = new THREE.CylinderGeometry(0.0018, 0.0013, 0.02, 8); bat.translate(0, 0.01, 0);
    const tip = new THREE.SphereGeometry(0.0024, 10, 6); tip.translate(0, 0.02, 0);
    const geo = mergeSimple([bat, tip]); geo.rotateX(Math.PI / 2);
    const nutG = [];
    for (const it of this.items) {
      it.M = new THREE.Matrix4().multiplyMatrices(inv, it.anchor.matrixWorld).multiply(new THREE.Matrix4().makeTranslation(it.x, it.y, 0.0065));
      const n = new THREE.CylinderGeometry(0.0055, 0.0055, 0.004, 6); n.rotateX(Math.PI / 2); n.translate(it.x, it.y, 0.0045);
      n.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, it.anchor.matrixWorld)); nutG.push(n);
    }
    this.im = new THREE.InstancedMesh(geo, P.chrome, Math.max(1, this.items.length));
    this.im.count = this.items.length; this.im.frustumCulled = false; this.im.castShadow = true; this.im.name = 'an225-switches';
    root.add(this.im);
    this.nuts = new THREE.Mesh(mergeSimple(nutG), P.metal); this.nuts.name = 'an225-nuts'; root.add(this.nuts);
    this._r = new THREE.Matrix4(); this._m = new THREE.Matrix4();
    this.update(1);
  }
  update(dt) {
    if (!this.im) return;
    const k = Math.min(1, dt * 25);
    this.items.forEach((it, i) => {
      let s = 0;
      try { s = it.get(); } catch { s = 0; }
      const idx = typeof s === 'number' ? clamp(Math.round(s), 0, it.positions.length - 1) : s ? 1 : 0;
      const t = it.positions[idx];
      it.a = it.a == null ? t : it.a + (t - it.a) * k;
      if (it.axis === 'x') this._r.makeRotationX(-it.a); else this._r.makeRotationY(it.a);
      this._m.copy(it.M).multiply(this._r);
      this.im.setMatrixAt(i, this._m);
    });
    this.im.instanceMatrix.needsUpdate = true;
  }
}

// ---------------------------------------------------------------------------------------------- rotary knobs
export class KnobBank {
  constructor() { this.items = []; }
  add(anchor, x, y, r = 0.01, get = () => 0, { big = false } = {}) {
    const it = { anchor, x, y, r, get, big };
    this.items.push(it);
    return it;
  }
  finalize(root) {
    const P = pitMats();
    root.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const prof = [[0, 0], [1, 0], [1, 0.12], [0.94, 0.2], [0.94, 0.85], [0.8, 1], [0, 1]].map(([x, y]) => new THREE.Vector2(x, y));
    const body = new THREE.LatheGeometry(prof, 20); body.rotateX(Math.PI / 2);
    const ptr = new THREE.BoxGeometry(0.12, 0.85, 0.05); ptr.translate(0, 0.45, 1.01);
    // pointer line as part of the knob (white) -> separate instanced set
    this.im = new THREE.InstancedMesh(body, P.black, Math.max(1, this.items.length));
    this.ip = new THREE.InstancedMesh(ptr, P.ivory, Math.max(1, this.items.length));
    for (const im of [this.im, this.ip]) { im.count = this.items.length; im.frustumCulled = false; im.name = 'an225-knobs'; root.add(im); }
    for (const it of this.items) {
      const h = it.big ? it.r * 0.9 : it.r * 1.1;
      it.M = new THREE.Matrix4().multiplyMatrices(inv, it.anchor.matrixWorld).multiply(new THREE.Matrix4().makeTranslation(it.x, it.y, 0.001));
      it.S = new THREE.Matrix4().makeScale(it.r, it.r, h);
    }
    this._m = new THREE.Matrix4(); this._r = new THREE.Matrix4();
    this.update();
  }
  update() {
    if (!this.im) return;
    this.items.forEach((it, i) => {
      let a = 0;
      try { a = it.get() || 0; } catch { a = 0; }
      this._r.makeRotationZ(-a);
      this._m.copy(it.M).multiply(this._r).multiply(it.S);
      this.im.setMatrixAt(i, this._m); this.ip.setMatrixAt(i, this._m);
    });
    this.im.instanceMatrix.needsUpdate = true; this.ip.instanceMatrix.needsUpdate = true;
  }
}

export function mergeSimple(list) {
  const geos = list.map((g) => (g.index ? g.toNonIndexed() : g));
  let n = 0;
  for (const g of geos) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  let o = 0;
  for (const g of geos) {
    pos.set(g.attributes.position.array, o * 3);
    if (g.attributes.normal) nor.set(g.attributes.normal.array, o * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.computeBoundingSphere();
  return out;
}
