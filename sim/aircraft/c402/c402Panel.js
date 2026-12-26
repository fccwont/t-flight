// Cessna 402C panel parts that neither FlightGear cabin has (the 310 of 1956 has another gear switch): the landing gear
// unit (wheel-shaped handle, three green lights, red UNLOCKED light) and the wing flap unit (UP / 15 / 30 / 45), side by
// side left of the levers, and the lamp of the stall warning light. Pit frame: X right, Y up, Z aft.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const DEG = Math.PI / 180, FONT = '"Arial Narrow", "Roboto Condensed", Arial, sans-serif', Y0 = -0.322;
export const panelZ = (y) => -2.508 + (0.007 - y) * 0.0705; // face of the instrument panel, top leaning forward
const TILT = -Math.atan(0.0705);

export class C402Panel {
  constructor({ parent, world, sys, fm }) {
    Object.assign(this, { parent, world, sys, fm });
    this.zones = []; // hit zones { id, pos, size }
  }

  _mat(o) { const m = new THREE.MeshStandardMaterial(o); this.world?.setupMaterial?.(m); return m; }

  build() {
    const g = (this.group = new THREE.Group()), W = 0.066, H = 0.106;
    g.name = 'c402-panel'; g.position.set(0, Y0, panelZ(Y0)); g.rotation.x = TILT;
    this.parent.add(g); g.updateMatrix();
    const mats = {
      plate: this._mat({ color: 0x2b2d30, roughness: 0.62, metalness: 0.15 }), black: this._mat({ color: 0x0f1011, roughness: 0.6 }),
      steel: this._mat({ color: 0xa3a6aa, roughness: 0.3, metalness: 0.9 }), white: this._mat({ color: 0xcfcdc4, roughness: 0.42 }),
    }, L = { plate: [], black: [], steel: [] };
    const put = (k, geo, x, y, z) => { const q = geo.index ? geo.toNonIndexed() : geo; q.translate(x, y, z); L[k].push(q); };
    const rounded = (w, h, r) => { const s = new THREE.Shape(), a = w / 2, b = h / 2; s.moveTo(-a + r, -b); s.lineTo(a - r, -b); s.quadraticCurveTo(a, -b, a, -b + r); s.lineTo(a, b - r); s.quadraticCurveTo(a, b, a - r, b); s.lineTo(-a + r, b); s.quadraticCurveTo(-a, b, -a, b - r); s.lineTo(-a, -b + r); s.quadraticCurveTo(-a, -b, -a + r, -b); return s; };
    const plate = (x, slotX, y0, y1) => { // cover plate with a real slot for the lever, screws at the corners
      const s = rounded(W, H, 0.005), hole = new THREE.Path(); hole.absarc(slotX, y1, 0.0036, 0, Math.PI); hole.absarc(slotX, y0, 0.0036, Math.PI, Math.PI * 2); s.holes.push(hole);
      const e = new THREE.ExtrudeGeometry(s, { depth: 0.0024, bevelEnabled: true, bevelSize: 0.0007, bevelThickness: 0.0007, bevelSegments: 2, curveSegments: 10 }); put('plate', e, x, 0, 0.0002);
      put('black', new THREE.PlaneGeometry(0.0085, y1 - y0 + 0.0085), x + slotX, (y0 + y1) / 2, 0.0004);
      for (const i of [-1, 1]) for (const j of [-1, 1]) { const c = new THREE.SphereGeometry(0.0023, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2); c.rotateX(Math.PI / 2); c.scale(1, 1, 0.45); put('steel', c, x + i * (W / 2 - 0.0062), j * (H / 2 - 0.0062), 0.0032); }
    };
    const LB = [], label = (s, x, y, h) => LB.push({ s, x, y, h });
    const GX = -0.122, FX = -0.049, GS = GX + 0.0145, FS = FX - 0.0145;
    plate(GX, 0.0145, -0.031, 0.017); plate(FX, -0.0145, -0.036, 0.024);
    label('LANDING GEAR', GX, 0.0395, 0.0062); label('UP', GS, 0.0285, 0.0052); label('DOWN', GS, -0.0425, 0.0052);
    label('WING FLAPS', FX, 0.0395, 0.0062); this.detent = [0.024, 0.004, -0.016, -0.036];
    ['UP', '15°', '30°', '45°'].forEach((s, i) => { label(s, FX + 0.0125, this.detent[i], 0.0066); label('–', FX - 0.004, this.detent[i], 0.008); });
    // lamps: domed lens in a metal ring
    const lens = new THREE.SphereGeometry(0.0042, 16, 7, 0, Math.PI * 2, 0, Math.PI / 2); lens.rotateX(Math.PI / 2); lens.scale(1, 1, 0.55);
    this.lamps = [];
    const lamp = (id, x, y, col, s = 1, ring = true) => {
      const m = this._mat({ color: new THREE.Color(col).multiplyScalar(0.2), emissive: col, emissiveIntensity: 0, roughness: 0.22 }), o = new THREE.Mesh(lens, m);
      o.position.set(x, y, 0.0036); o.scale.setScalar(s); g.add(o); this.lamps.push({ id, m, k: 0 });
      if (ring) put('steel', new THREE.TorusGeometry(0.0047, 0.0009, 8, 20), x, y, 0.0036);
      return o;
    };
    lamp('nose', GX - 0.012, 0.0195, 0x38ff62); lamp('left', GX - 0.0195, 0.0015, 0x38ff62); lamp('right', GX - 0.0045, 0.0015, 0x38ff62); lamp('unsafe', GX - 0.012, -0.021, 0xff3020);
    label('NOSE', GX - 0.012, 0.0285, 0.0046); label('L', GX - 0.0195, 0.0098, 0.0046); label('R', GX - 0.0045, 0.0098, 0.0046); label('UNLOCKED', GX - 0.0135, -0.0305, 0.0042);
    const st = lamp('stall', 0, 0, 0xff2a18, 1.7, false); st.position.set(-0.612, -0.186 - Y0, 0.0168);
    // levers
    const arm = (len, r) => { const c = new THREE.CylinderGeometry(r, r, len, 12); c.rotateX(Math.PI / 2); c.translate(0, 0, len / 2); return c; };
    const mesh = (geo, m, p) => { const o = new THREE.Mesh(geo, m); o.castShadow = o.receiveShadow = true; p.add(o); return o; };
    this.gearLever = new THREE.Group(); this.gearLever.position.set(GS, -0.007, -0.012);
    const tyre = new THREE.TorusGeometry(0.0078, 0.0044, 12, 28); tyre.rotateY(Math.PI / 2);
    const hub = new THREE.CylinderGeometry(0.0062, 0.0062, 0.006, 20); hub.rotateZ(Math.PI / 2);
    const knob = mergeGeometries([tyre, hub]); knob.translate(0, 0, 0.055);
    mesh(arm(0.046, 0.0021), mats.steel, this.gearLever); mesh(knob, mats.white, this.gearLever);
    this.flapLever = new THREE.Group(); this.flapLever.position.set(FS, 0, 0);
    const paddle = new THREE.CylinderGeometry(0.0078, 0.0078, 0.019, 24); paddle.scale(1, 1, 0.42); paddle.rotateZ(Math.PI / 2); paddle.translate(0, 0, 0.0275);
    mesh(arm(0.0255, 0.0021), mats.steel, this.flapLever); mesh(paddle, mats.white, this.flapLever);
    g.add(this.gearLever, this.flapLever);
    for (const k in L) mesh(mergeGeometries(L[k].map((q) => { for (const a of Object.keys(q.attributes)) if (!/^(position|normal|uv)$/.test(a)) q.deleteAttribute(a); return q; })), mats[k], g);
    this._labels(g, LB, (GX + FX) / 2, 2 * W + 0.02, H);
    const at = (x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(g.matrix).toArray();
    this.zones.push({ id: 'gear', pos: at(GS, -0.007, 0.028), size: [0.03, 0.072, 0.05] }, { id: 'flaps', pos: at(FX, -0.006, 0.018), size: [0.06, 0.082, 0.04] });
    return this;
  }

  _labels(g, LB, x0, w, h) {
    const S = 1024 / w, cv = document.createElement('canvas'); cv.width = 1024; cv.height = Math.round(h * S);
    const c = cv.getContext('2d'); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#e4e2d9';
    for (const l of LB) { c.font = `600 ${(l.h * S * 1.1).toFixed(1)}px ${FONT}`; c.fillText(l.s, (l.x - x0 + w / 2) * S, (h / 2 - l.y) * S); }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    this.labelMat = this._mat({ map: t, emissiveMap: t, emissive: 0x000000, transparent: true, roughness: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    const q = new THREE.PlaneGeometry(w, h); q.translate(x0, 0, 0.0036);
    const m = new THREE.Mesh(q, this.labelMat); m.renderOrder = 2; g.add(m);
  }

  update(dt, r, { light = 0 } = {}) {
    const fm = this.fm, ease = (k, t, sp) => (this[k] = (this[k] ?? t) + (t - (this[k] ?? t)) * (dt ? Math.min(1, dt * sp) : 1));
    this.gearLever.rotation.x = -ease('_g', (fm.controls.gear ?? 1) < 0.5 ? 1 : -1, 9) * 25 * DEG;
    this.flapLever.position.y = 0.024 - ease('_f', fm.controls.flaps || 0, 10) * 0.06;
    const gr = r?.gear?.green || [], P = !!r?.powered, night = !!this.world?.isNight;
    const want = { nose: P && gr[0], left: P && gr[1], right: P && gr[2], unsafe: P && !!r?.gear?.unsafe, stall: P && !!r?.stallWarning };
    for (const l of this.lamps) { l.k += ((want[l.id] ? 1 : 0) - l.k) * (dt ? Math.min(1, dt * 20) : 1); l.m.emissiveIntensity = l.k * (night ? 0.55 : 1.7); }
    this.labelMat.emissive.setRGB(0.4 * light, 0.32 * light, 0.2 * light);
  }
}
