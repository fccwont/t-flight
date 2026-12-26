// SR-71A front cockpit, laid out after photographs of the real office (Wikimedia Commons: Bill Abbott's Pilots-cockpit
// series, Jonathan Cutrer's canopy shot, Triddle's instrument photo, the USAF Brian Shul self-portrait — see
// _dbg/sr71/ref/): a matte-black main panel crammed with round instruments in turned bezels, a big ADI ball in the
// middle with the HSI under it and the astro-inertial scope below, the engine pairs on the right, the annunciator
// block top-left, gull-grey tub and consoles with black sub-panels, a tall centre stick, the two throttles on the left
// console, red flood lighting at night and no HUD at all.
// The helijah model supplies the tub, the seat and the flat painted panel; everything else is built here: every dial
// face of the model gets a live canvas gauge (KEAS with Vref / limit bugs, Mach, altimeter, VSI, turn & slip, AoA,
// HSI, L / R RPM, EGT, fuel flow, oil, fuel quantity, trim, clock, nav scope), the ADI is a real rotating drum, plus
// CIP and inlet-spike pairs, an annunciator panel with captions lit from the sim state, gear / drag-chute handles,
// engine-start / electrics, lighting knobs, canopy switch, MASTER CAUTION.
import * as THREE from 'three';
import { Cockpit } from './cockpit.js';
import { hasF16, f16Part, f16Throttle, f16Zones, retire } from './f16parts.js';
import { microSurface } from '../aircraft/pitLook.js';
import { SR71FGPit } from './sr71fgpit.js';
import { panelTextures, panelMaterial, panelMesh, mats, toggleSwitch, pushButton, guard, knob, rbox, FONT } from './cockpitParts.js';

const DEG = Math.PI / 180, KT = 1.943844;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const INK = '#ecece6', FACE = '#0a0b0c';
// instrument (model material) -> gauge kind; dual = two dials side by side (left / right engine)
const GAUGES = {
  'DefaultWhite_asi.png': 'keas', 'DefaultWhite_mach.png': 'mach', 'DefaultWhite_altimeter.png': 'alt', 'DefaultWhite_vsi.png': 'vsi',
  'DefaultWhite_ai.png': 'adi', 'DefaultWhite_ai2.png': 'turn', 'DefaultWhite_aoa.png': 'aoa', 'DefaultWhite_hsi.png': 'hsi',
  'DefaultWhite_rpm.png': 'rpm', 'DefaultWhite_egt.png': 'egt', 'DefaultWhite_fuelflow.png': 'ff', 'DefaultWhite_oilpressure.png': 'oilp',
  'DefaultWhite_oiltemp.png': 'oilt', 'DefaultWhite_fuel.png': 'fuel', 'DefaultWhite_trim.png': 'trim', 'DefaultWhite_clock.png': 'clock',
  'DefaultWhite_radar.png': 'nav',
};
// annunciator captions (3 columns x 5 rows) and the state that lights them
const ANN = [
  ['CANOPY\nUNSAFE', 'GEAR\nUNSAFE', 'FUEL QTY\nLOW'],
  ['L INLET\nUNSTART', 'R INLET\nUNSTART', 'CIT\nHIGH'],
  ['L GEN\nOUT', 'R GEN\nOUT', 'SAS\nOFF'],
  ['L OIL\nPRESS', 'R OIL\nPRESS', 'HYD A/B\nPRESS'],
  ['CHUTE\nDEPLOY', 'KEAS\nLIMIT', 'ANS\nFAIL'],
];

export class SR71Cockpit extends Cockpit {
  constructor(opts) {
    super(opts);
    this.ac = opts.ac;
    this.reach = 1.35;
    this.skyLevel = 0.6; // soft skylight fill only: 2.5 at 1 m washed the black panel out to grey
    this.gauges = [];
    this.gT = 0;
    this.gk = 0;
    this.annT = 0;
    this.state.panelLights = 0.7;
  }

  // ---------------------------------------------------------------------------------------------- materials
  _mats() {
    if (this.mt) return this.mt;
    const m = mats();
    const bezel = new THREE.MeshStandardMaterial({ color: 0x9a9ea2, roughness: 0.28, metalness: 0.95 }); bezel.envMapIntensity = 0.9;
    const bezelDark = new THREE.MeshStandardMaterial({ color: 0x2a2c2e, roughness: 0.5, metalness: 0.6 }); bezelDark.envMapIntensity = 0.6;
    // cover glass: black + additive, adds only the sky / sun reflection over the dial (a grey semi-opaque glass fogged it)
    const glass = new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.06, metalness: 0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    glass.envMapIntensity = 0.9;
    const grey = new THREE.MeshStandardMaterial({ name: 'sr71-grey', color: 0x6d7883, roughness: 0.82, metalness: 0.08 }); grey.envMapIntensity = 0.4; // gull-grey structure
    const greyDk = new THREE.MeshStandardMaterial({ name: 'sr71-greydk', color: 0x2c3034, roughness: 0.85, metalness: 0.08 }); greyDk.envMapIntensity = 0.4;
    const matte = new THREE.MeshStandardMaterial({ color: 0x151617, roughness: 0.9, metalness: 0.05 }); matte.envMapIntensity = 0.3; // black panel face
    const redKnob = new THREE.MeshStandardMaterial({ color: 0xb8231c, roughness: 0.45, metalness: 0.05 }); redKnob.envMapIntensity = 0.5;
    const hoseY = new THREE.MeshStandardMaterial({ color: 0xd6b21e, roughness: 0.75 }); hoseY.envMapIntensity = 0.4;
    // smudges / handling marks (object-space roughness breakup); fine grain only on the black crinkle and the rubber
    microSurface(bezel, 0.18, 0); microSurface(grey, 0.3, 0); microSurface(greyDk, 0.3, 0); microSurface(matte, 0.25, 0.5);
    microSurface(redKnob, 0.25, 0); microSurface(hoseY, 0.3, 0.4);
    this.mt = { ...m, bezel, bezelDark, glass, grey, greyDk, matte, redKnob, hoseY };
    return this.mt;
  }

  // turned bezel ring + cover glass around a dial of radius R, centred on (x, y) of the panel plane at z
  _bezel(parent, x, y, z, R, thick = 0.012) {
    const mt = this._mats();
    const prof = [[R * 0.98, -0.004], [R * 1.17, -0.004], [R * 1.17, thick * 0.55], [R * 1.12, thick], [R * 1.04, thick], [R * 1.0, thick * 0.5], [R * 0.98, 0]].map(([r, h]) => new THREE.Vector2(r, h));
    const ring = new THREE.Mesh(new THREE.LatheGeometry(prof, 40), mt.bezel);
    ring.rotation.x = Math.PI / 2; ring.position.set(x, y, z);
    // the four bezel screws
    for (let i = 0; i < 4; i++) {
      const a = (i + 0.5) * Math.PI / 2;
      const sc = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.055, R * 0.055, 0.0016, 10), mt.bezelDark);
      sc.rotation.x = Math.PI / 2; sc.position.set(x + Math.cos(a) * R * 1.1, y + Math.sin(a) * R * 1.1, z + thick * 0.56); parent.add(sc);
    }
    const gl = new THREE.Mesh(new THREE.CircleGeometry(R * 1.0, 40), mt.glass);
    gl.position.set(x, y, z + thick * 0.45); gl.renderOrder = 4;
    parent.add(ring, gl);
    return ring;
  }

  // ---------------------------------------------------------------------------------------------- build
  build() {
    const g = this.group, mt = this._mats();
    this.body.add(g);
    const dummy = () => new THREE.Object3D();
    this.throttles = [dummy()]; this.gearLever = dummy(); this.hookHandle = dummy(); this.parkHandle = dummy();
    this.baySwitch = { set() {}, update() {} };
    this.masters = [];
    this.gearLamps = [];
    this.gearLight = new THREE.MeshStandardMaterial();
    this.litMats = this.litMats || [];
    this._gauges();
    this._polishModel();
    this._adiBall();
    this._annunciator();
    this._extraDials();
    this._tub();
    this._consoles();
    this._stick();
    this._handles();
    this._seat();
    this._extraPanels();
    this._wallKit();
    this.dressOpts = { skin: /_interior\.png$|^sr71-grey/, also: this.ac.pitMeshes, plate: 0.27, wear: 1.3 };
    // shadows only from the big shapes
    const bb = new THREE.Box3(), sz = new THREE.Vector3();
    g.updateMatrixWorld(true);
    g.traverse((o) => { if (o.isMesh) { o.receiveShadow = true; o.castShadow = bb.setFromObject(o).getSize(sz).length() > 0.1; } });
    // gauge / annunciator cover glass never casts (it put whole dials in shade)
    g.traverse((o) => { if (o.isMesh && o.material === mt.glass) o.castShadow = false; });
    // the scene env ignores envMapIntensity unless bound per material (Cockpit._bindSceneEnv): without it the black
    // panel and the tub read mid grey. Materials left at the default env strength get 0.4 (deep tub, sky mostly
    // occluded by sills + frames); the model's own office materials (seat, panel, walls) are bound too.
    const seen = new Set();
    g.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) if (m && !seen.has(m) && m.envMapIntensity === 1 && !m.transparent) { seen.add(m); m.envMapIntensity = 0.4; } });
    for (const me of this.ac.pitMeshes) { const m = me.material; if (m && !m.transparent && m.envMapIntensity === 1) m.envMapIntensity = 0.4; }
    this.envScale = 0.7;
    if (this.adiBall) {
      this.adiBall.frustumCulled = false;
      Cockpit.prototype._bindSceneEnv.call(this, this.adiBall);
      const have = new Set(this._envMats.map(([m]) => m));
      for (const me of this.ac.pitMeshes) { const m = me.material; if (m && !m.transparent && !have.has(m) && m.envMapIntensity !== undefined && !m.envMap) { have.add(m); this._envMats.push([m, m.envMapIntensity]); } }
    }
    // night: red flood lamps on the canopy rails (the real jet's cockpit lighting is red), one white map light aft
    this.floods = [[-0.5, 0.95, -15.9], [0.5, 0.95, -15.9], [0, 1.0, -15.3]].map((p, i) => { const l = new THREE.PointLight(i === 2 ? 0xffd9b0 : 0xff3a22, 0, 1.6, 2); l.position.set(...p); g.add(l); return l; });
    this.sky = new THREE.PointLight(0xe8f0ff, 0, 2.2, 1.5); this.sky.position.set(0, 1.15, -15.7); g.add(this.sky);
  }

  // live gauges over the model's dial faces, each with a bezel
  _gauges() {
    const g = this.group, faces = new Map();
    for (const me of this.ac.pitMeshes) {
      const kind = GAUGES[me.material.name];
      if (!kind) continue;
      me.geometry.computeBoundingBox();
      const bb = me.geometry.boundingBox, area = (bb.max.x - bb.min.x) * (bb.max.y - bb.min.y);
      if (!faces.has(kind) || faces.get(kind).area < area) faces.set(kind, { box: bb.clone(), area });
    }
    for (const [kind, { box }] of faces) {
      const n0 = g.children.length;
      const w = box.max.x - box.min.x, h = box.max.y - box.min.y;
      if (w < 0.03 || h < 0.03) continue;
      const dual = w / h > 1.6;
      const px = dual ? 768 : 512, cv = document.createElement('canvas');
      cv.width = Math.round(px * Math.max(1, w / h)); cv.height = Math.round(px * Math.max(1, h / w));
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false, color: new THREE.Color(0.85, 0.85, 0.82) });
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
      const cx = (box.min.x + box.max.x) / 2, cy = (box.min.y + box.max.y) / 2, z = box.max.z + 0.0025;
      plane.position.set(cx, cy, z);
      plane.renderOrder = 3;
      g.add(plane);
      const gg = { kind, cv, ctx: cv.getContext('2d'), tex, mat, dual, w, h, plane };
      this.gauges.push(gg);
      if (kind === 'adi') { gg.cx = cx; gg.cy = cy; gg.z = z; gg.parts = [plane]; continue; } // ball + bezel made in _adiBall
      if (dual) { const R = Math.min(w / 4, h / 2) * 0.96; this._bezel(g, cx - w / 4, cy, z, R, 0.009); this._bezel(g, cx + w / 4, cy, z, R, 0.009); }
      else this._bezel(g, cx, cy, z, Math.min(w, h) / 2 * 0.97, kind === 'hsi' || kind === 'nav' ? 0.014 : 0.011);
      gg.parts = g.children.slice(n0); // canvas face + bezel (dropped where the FlightGear instrument takes over)
    }
  }

  // attitude indicator: a textured drum (sky grey / earth black, pitch ladder) turning in pitch and bank behind a
  // fixed mask with the bank scale and the orange aircraft symbol
  _adiBall() {
    const gg = this.gauges.find((x) => x.kind === 'adi');
    if (!gg) return;
    const g = this.group, R = Math.min(gg.w, gg.h) / 2;
    const n0 = g.children.length;
    // ball texture: equirectangular, horizon at v = 0.5
    const cv = document.createElement('canvas'); cv.width = 2048; cv.height = 1024;
    const c = cv.getContext('2d');
    c.fillStyle = '#9ea3a8'; c.fillRect(0, 0, 2048, 512);
    c.fillStyle = '#1a1b1d'; c.fillRect(0, 512, 2048, 512);
    const grad = c.createLinearGradient(0, 380, 0, 512); grad.addColorStop(0, 'rgba(0,0,0,0)'); grad.addColorStop(1, 'rgba(0,0,0,0.25)'); c.fillStyle = grad; c.fillRect(0, 380, 2048, 132);
    c.strokeStyle = '#f0f0ea'; c.fillStyle = '#f0f0ea'; c.lineWidth = 6; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `600 34px ${FONT}`;
    c.beginPath(); c.moveTo(0, 512); c.lineTo(2048, 512); c.stroke();
    const ppd = 1024 / 180; // px per degree of latitude
    for (let p = -80; p <= 80; p += 5) {
      if (!p) continue;
      const y = 512 - p * ppd, big = p % 10 === 0, half = big ? 70 : 30;
      c.lineWidth = big ? 6 : 4;
      for (let u = 512; u < 2048; u += 1024) { // front (u = 512) and back halves
        c.beginPath(); c.moveTo(u - half, y); c.lineTo(u + half, y); c.stroke();
        if (big) { c.fillText(Math.abs(p), u - half - 40, y); c.fillText(Math.abs(p), u + half + 40, y); }
      }
    }
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const ball = new THREE.Mesh(new THREE.SphereGeometry(R * 0.9, 48, 32), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, metalness: 0 }));
    ball.material.envMapIntensity = 0.3;
    ball.position.set(gg.cx, gg.cy, gg.z - R * 0.9 + 0.004);
    g.add(ball);
    this.adiBall = ball;
    this._bezel(g, gg.cx, gg.cy, gg.z, R * 0.97, 0.016);
    // black housing behind the ball so the panel does not show through the mask hole
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(R * 1.0, R * 1.0, R * 1.9, 32, 1, true), new THREE.MeshStandardMaterial({ color: 0x08090a, roughness: 1, side: THREE.BackSide }));
    cup.rotation.x = Math.PI / 2; cup.position.set(gg.cx, gg.cy, gg.z - R * 0.95); g.add(cup);
    gg.plane.position.z = gg.z + 0.0015; gg.plane.renderOrder = 5; // the mask in front of the ball
    gg.parts.push(...g.children.slice(n0));
  }

  // annunciator block top-left of the panel (3 x 5 captions)
  _annunciator() {
    const g = this.group, mt = this._mats();
    const W = 0.16, H = 0.105;
    const cv = document.createElement('canvas'); cv.width = 768; cv.height = Math.round(768 * H / W);
    this.ann = { cv, ctx: cv.getContext('2d'), lit: new Set(), W, H };
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    this.ann.tex = tex;
    this._drawAnn(false);
    const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
    this.ann.mat = mat;
    const A = new THREE.Group(); A.position.set(-0.37, 0.59, -16.14); A.rotation.set(0.12, 0.2, 0); g.add(A);
    A.add(panelMesh(W + 0.02, H + 0.02, 0.012, panelMaterial(panelTextures({ w: W + 0.02, h: H + 0.02, color: '#1c1d1f', screws: true, px: 800 })), { r: 0.004, bevel: 0.002, holes: [{ x: 0, y: 0, w: W, h: H, r: 0.002 }], sideMat: mt.dark }));
    const face = new THREE.Mesh(new THREE.PlaneGeometry(W, H), mat); face.position.z = -0.004; A.add(face);
    const gl = new THREE.Mesh(new THREE.PlaneGeometry(W, H), mt.glass); gl.position.z = -0.001; gl.renderOrder = 4; A.add(gl);
    this.clickables.push({ obj: face, label: 'Uyarı paneli — lambaları test et', act: () => { this.annTest = 2; } });
  }

  _drawAnn(power) {
    const { cv, ctx: c, lit, tex } = this.ann, W = cv.width, H = cv.height, cols = 3, rows = ANN.length;
    const cw = W / cols, ch = H / rows;
    c.fillStyle = '#0b0b0c'; c.fillRect(0, 0, W, H);
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `600 ${ch * 0.3}px ${FONT}`;
    ANN.forEach((row, r) => row.forEach((t, k) => {
      const x = k * cw, y = r * ch, on = power && (lit.has(t) || this.annTest > 0);
      const amber = !/UNSTART|FIRE|CIT|KEAS/.test(t);
      c.fillStyle = on ? (amber ? '#ffb53a' : '#ff5a3c') : '#1a1a1a';
      c.fillRect(x + 4, y + 4, cw - 8, ch - 8);
      c.strokeStyle = '#2a2b2d'; c.lineWidth = 2; c.strokeRect(x + 4, y + 4, cw - 8, ch - 8);
      c.fillStyle = on ? '#1a0e04' : '#4a4b4d';
      t.split('\n').forEach((l, i, a) => c.fillText(l, x + cw / 2, y + ch / 2 + (i - (a.length - 1) / 2) * ch * 0.33));
    }));
    tex.needsUpdate = true;
  }

  // added pairs in the model's misc area left of the HSI: compressor inlet pressure and inlet spike position
  _extraDials() {
    const g = this.group, mk = (kind, x, y, w, h) => {
      const n0 = g.children.length;
      const cv = document.createElement('canvas'); cv.width = 768; cv.height = Math.round(768 * h / w);
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false, color: new THREE.Color(0.85, 0.85, 0.82) });
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); plane.position.set(x, y, -16.146); plane.renderOrder = 3; g.add(plane);
      const back = new THREE.Mesh(new THREE.PlaneGeometry(w + 0.01, h + 0.01), this._mats().matte); back.position.set(x, y, -16.149); g.add(back);
      const R = Math.min(w / 4, h / 2) * 0.96;
      this._bezel(g, x - w / 4, y, -16.146, R, 0.009); this._bezel(g, x + w / 4, y, -16.146, R, 0.009);
      this.gauges.push({ kind, cv, ctx: cv.getContext('2d'), tex, mat, dual: true, w, h, plane, parts: g.children.slice(n0) });
    };
    mk('cip', -0.36, 0.43, 0.12, 0.058);
    mk('spike', -0.36, 0.355, 0.12, 0.058);
  }

  // floor, footwell walls, rudder pedals, canopy-rail trim, aft bulkhead
  _tub() {
    const g = this.group, mt = this._mats();
    const floor = rbox(1.06, 0.03, 2.4, 0.01, mt.greyDk); floor.position.set(0, -0.3, -15.6); g.add(floor);
    const tunnel = rbox(0.16, 0.14, 0.7, 0.03, mt.greyDk); tunnel.position.set(0, -0.23, -16.25); g.add(tunnel);
    for (const sx of [-1, 1]) {
      const wall = rbox(0.03, 0.42, 1.1, 0.01, mt.grey); wall.position.set(sx * 0.56, -0.1, -16.15); g.add(wall);
      // rudder pedals: arm + pad, in the footwell under the panel
      const arm = rbox(0.018, 0.22, 0.018, 0.005, mt.metal); arm.position.set(sx * 0.14, -0.14, -16.42); arm.rotation.x = -0.35; g.add(arm);
      const pad = rbox(0.085, 0.14, 0.02, 0.008, mt.rubber); pad.position.set(sx * 0.14, -0.1, -16.38); pad.rotation.x = -0.5; g.add(pad);
      // canopy sill trim strip
      const sill = rbox(0.05, 0.02, 1.6, 0.006, mt.grey); sill.position.set(sx * 0.6, 0.93, -15.7); g.add(sill);
    }
    // aft bulkhead behind the seat so nothing looks through the tub
    const bulk = rbox(1.1, 1.35, 0.04, 0.02, mt.greyDk); bulk.position.set(0, 0.35, -14.55); g.add(bulk);
    // glareshield lip over the panel (black, anti-glare)
    const lip = rbox(1.0, 0.025, 0.2, 0.008, mt.matte); lip.position.set(0, 0.885, -16.22); lip.rotation.x = -0.12; g.add(lip);
  }

  // side consoles: gull-grey decks with black sub-panels, left = throttles / fuel / inlet / ANS, right = comm / AP / lights / oxygen
  _consoles() {
    const g = this.group, mt = this._mats();
    const deckY = 0.1;
    const legendPanel = (parent, w, h, x, y, legends, extra = {}) => {
      const p = panelMesh(w, h, 0.006, panelMaterial(panelTextures({ w, h, legends, color: '#1b1c1e', screws: true, px: Math.round(w * 5000), ...extra })), { r: 0.003, bevel: 0.001, sideMat: mt.dark });
      p.position.set(x, y, 0.001); parent.add(p); return p;
    };
    const sw = (parent, x, y, init = 0, positions = [-0.5, 0.5]) => { const s = toggleSwitch(positions, init); s.group.position.set(x, y, 0.006); s.group.scale.setScalar(1.2); parent.add(s.group); this.switches.push(s); return s; };
    const kn = (parent, x, y, r = 0.009) => { const k = knob(r, 0.011); k.group.position.set(x, y, 0.006); parent.add(k.group); return k; };
    for (const sx of [-1, 1]) {
      const deck = rbox(0.3, 0.05, 1.25, 0.01, mt.grey); deck.position.set(sx * 0.42, deckY - 0.025, -15.65); g.add(deck);
      const inner = rbox(0.03, 0.2, 1.25, 0.006, mt.grey); inner.position.set(sx * 0.27, deckY - 0.1, -15.65); g.add(inner);
      const D = new THREE.Group(); D.position.set(sx * 0.42, deckY + 0.001, -15.65); D.rotation.x = -Math.PI / 2; g.add(D);
      (sx < 0 ? this._leftConsole : this._rightConsole).call(this, D, legendPanel, sw, kn);
      if (hasF16()) { // everything aft of the throttle quadrant / autopilot panel -> FlightGear F-16 consoles
        const O = new THREE.Group(); D.add(O);
        for (const o of [...D.children]) if (o !== O && o.position.y < (sx < 0 ? 0.12 : 0.14)) O.add(o);
        retire(this, [O]);
      }
    }
    if (!hasF16()) return;
    const L = [0.0, 0.015, -11.24], R = [0.0, 0.02, -11.24], LIT = 0xff5a3c;
    f16Part(this, 'conL', L, { lit: LIT }); f16Part(this, 'conR', R, { lit: LIT });
    f16Zones(this, L, {
      SW_MAIN_POWER: ['MAIN PWR (akü): aç / kapa', () => this.ctl.battery?.()], SW_JET_FUEL: ['START CART (AG330 marş arabası): çalıştır / kapat', () => this.ctl.apu?.()],
      SW_STARTING_FUEL: ['L ENG: marş / kapat (otomatik: Ctrl+E)', () => this.ctl.engineSw?.(0)], 'eec-switch': ['R ENG: marş / kapat (otomatik: Ctrl+E)', () => this.ctl.engineSw?.(1)],
      SW_POS_LIGHTS_50: ['Seyir ışıkları (L)', () => this.ctl.lights?.()], SW_ANTI_COLLISION_50: ['Çarpışma önleyici ışık (L)', () => this.ctl.lights?.()],
    });
    f16Zones(this, R, Object.fromEntries(['console-flood-knob', 'console-primary-knob', 'inst-pnl-flood-knob', 'inst-pnl-primary-knob'].map((k) => [k, ['Kokpit aydınlatması (kırmızı flood): kapalı / düşük / orta / yüksek', () => this._cyclePanelLights()]])));
  }

  _leftConsole(D, legendPanel, sw, kn) {
    const mt = this._mats();
    // throttle quadrant plate (front), levers built in _stick
    legendPanel(D, 0.26, 0.3, 0, 0.28, [{ t: 'THROTTLES', x: 0, y: 0.13, s: 0.0055 }, { t: 'OFF', x: 0.1, y: -0.12, s: 0.004 }, { t: 'IDLE', x: 0.1, y: -0.07, s: 0.004 }, { t: 'MIL', x: 0.1, y: 0.03, s: 0.004 }, { t: 'MAX A/B', x: 0.1, y: 0.1, s: 0.004 }, { t: 'TEB', x: -0.09, y: -0.12, s: 0.004 }]);
    this.quadPlate = D;
    // slot for the levers
    const slot = rbox(0.055, 0.25, 0.004, 0.002, mt.black); slot.position.set(0.02, 0.28, 0.003); D.add(slot);
    // engine start / electrics
    const P = legendPanel(D, 0.26, 0.17, 0, 0.0, [{ t: 'ENGINE START', x: 0, y: 0.068, s: 0.0052 }, { t: 'BATT', x: -0.095, y: 0.045, s: 0.0038 }, { t: 'START CART', x: -0.032, y: 0.045, s: 0.0034 }, { t: 'L ENG', x: 0.032, y: 0.045, s: 0.0038 }, { t: 'R ENG', x: 0.095, y: 0.045, s: 0.0038 },
      { t: 'L GEN', x: -0.095, y: -0.03, s: 0.0036 }, { t: 'R GEN', x: -0.032, y: -0.03, s: 0.0036 }, { t: 'IGN', x: 0.032, y: -0.03, s: 0.0036 }, { t: 'TEB SHOTS 16', x: 0.095, y: -0.03, s: 0.0032 }]);
    void P;
    this.battSw = sw(D, -0.095, 0.018, 1);
    this.clickables.push({ obj: this.battSw.group, label: 'BATT (akü): aç / kapa', act: () => this.ctl.battery?.() });
    this.jfsSw = sw(D, -0.032, 0.018);
    this.clickables.push({ obj: this.jfsSw.group, label: 'START CART (AG330 marş arabası): çalıştır / kapat', act: () => this.ctl.apu?.() });
    const gd = guard(); gd.position.set(-0.032, 0.018, 0.006); gd.scale.setScalar(1.2); D.add(gd);
    this.engSw = [sw(D, 0.032, 0.018, 1), sw(D, 0.095, 0.018, 1)];
    this.engSw.forEach((s, i) => this.clickables.push({ obj: s.group, label: `${i ? 'R' : 'L'} ENG: marş / kapat (otomatik: Ctrl+E)`, act: () => this.ctl.engineSw?.(i) }));
    this.genSw = [sw(D, -0.095, -0.055, 1), sw(D, -0.032, -0.055, 1)];
    this.ignSw = sw(D, 0.032, -0.055, 1);
    this.tebSw = sw(D, 0.095, -0.055, 1);
    this.clickables.push({ obj: this.tebSw.group, label: 'TEB ateşleme (afterburner kimyasal ateşleme — bilgi)', act: () => {} });
    // fuel / inlet panel
    legendPanel(D, 0.26, 0.2, 0, -0.2, [{ t: 'FUEL', x: -0.07, y: 0.08, s: 0.0052 }, { t: 'INLET', x: 0.07, y: 0.08, s: 0.0052 }, { t: 'TANK 1', x: -0.105, y: 0.05, s: 0.003 }, { t: 'TANK 2', x: -0.07, y: 0.05, s: 0.003 }, { t: 'TANK 3', x: -0.035, y: 0.05, s: 0.003 },
      { t: 'XFER', x: -0.105, y: -0.02, s: 0.003 }, { t: 'DUMP', x: -0.07, y: -0.02, s: 0.003 }, { t: 'CG', x: -0.035, y: -0.02, s: 0.003 }, { t: 'L SPIKE', x: 0.035, y: 0.05, s: 0.003 }, { t: 'R SPIKE', x: 0.1, y: 0.05, s: 0.003 }, { t: 'FWD BYPASS', x: 0.035, y: -0.02, s: 0.003 }, { t: 'AFT BYPASS', x: 0.1, y: -0.02, s: 0.003 }, { t: 'AUTO · MAN', x: 0.07, y: -0.085, s: 0.003 }]);
    for (const x of [-0.105, -0.07, -0.035]) { sw(D, x, 0.03 - 0.2, 1); sw(D, x, -0.04 - 0.2, 0); }
    for (const x of [0.035, 0.1]) { kn(D, x, 0.025 - 0.2, 0.008); kn(D, x, -0.045 - 0.2, 0.008); }
    // ANS / canopy / eject aft
    legendPanel(D, 0.26, 0.2, 0, -0.42, [{ t: 'ANS', x: -0.07, y: 0.08, s: 0.0052 }, { t: 'CANOPY', x: 0.07, y: 0.08, s: 0.0052 }, { t: 'ALIGN', x: -0.105, y: 0.05, s: 0.003 }, { t: 'NAV', x: -0.07, y: 0.05, s: 0.003 }, { t: 'ATT', x: -0.035, y: 0.05, s: 0.003 }, { t: 'OPEN', x: 0.07, y: 0.05, s: 0.003 }, { t: 'CLOSE', x: 0.07, y: -0.035, s: 0.003 }, { t: 'SEAT', x: -0.07, y: -0.04, s: 0.0038 }]);
    kn(D, -0.07, 0.015 - 0.42, 0.012);
    this.canopySw = sw(D, 0.07, 0.005 - 0.42);
    this.clickables.push({ obj: this.canopySw.group, label: 'Kanopi (O)', act: () => this.ctl.canopy?.() });
    const g2 = guard(); g2.position.set(0.07, 0.005 - 0.42, 0.006); g2.scale.setScalar(1.2); D.add(g2);
    // seat adjust switch
    sw(D, -0.07, -0.07 - 0.42, 1, [-0.3, 0, 0.3]);
  }

  _rightConsole(D, legendPanel, sw, kn) {
    // autopilot / SAS front, comm / IFF middle, lighting + oxygen aft
    legendPanel(D, 0.26, 0.28, 0, 0.3, [{ t: 'AUTOPILOT', x: -0.06, y: 0.12, s: 0.0052 }, { t: 'SAS', x: 0.08, y: 0.12, s: 0.0052 }, { t: 'ALT HOLD', x: -0.1, y: 0.085, s: 0.003 }, { t: 'MACH HOLD', x: -0.04, y: 0.085, s: 0.003 }, { t: 'HDG HOLD', x: -0.1, y: 0.01, s: 0.003 }, { t: 'KEAS HOLD', x: -0.04, y: 0.01, s: 0.003 },
      { t: 'PITCH', x: 0.05, y: 0.085, s: 0.003 }, { t: 'ROLL', x: 0.1, y: 0.085, s: 0.003 }, { t: 'YAW', x: 0.05, y: 0.01, s: 0.003 }, { t: 'A · B', x: 0.1, y: 0.01, s: 0.003 }, { t: 'PITCH TRIM', x: -0.06, y: -0.08, s: 0.0034 }, { t: 'BANK LIMIT', x: 0.07, y: -0.08, s: 0.0034 }]);
    for (const [x, y] of [[-0.1, 0.07], [-0.04, 0.07], [-0.1, -0.005], [-0.04, -0.005], [0.05, 0.07], [0.1, 0.07], [0.05, -0.005], [0.1, -0.005]]) sw(D, x, y + 0.3, 1);
    kn(D, -0.06, -0.105 + 0.3, 0.011); kn(D, 0.07, -0.105 + 0.3, 0.011);
    legendPanel(D, 0.26, 0.2, 0, 0.0, [{ t: 'UHF COMM', x: -0.06, y: 0.08, s: 0.0052 }, { t: 'IFF', x: 0.08, y: 0.08, s: 0.0052 }, { t: 'FREQ', x: -0.06, y: -0.07, s: 0.003 }, { t: 'MODE', x: 0.05, y: 0.02, s: 0.003 }, { t: 'CODE', x: 0.1, y: 0.02, s: 0.003 }]);
    kn(D, -0.1, 0.03, 0.011); kn(D, -0.04, 0.03, 0.011); kn(D, -0.06, -0.04, 0.008);
    kn(D, 0.05, -0.01, 0.008); kn(D, 0.1, -0.01, 0.008);
    // digital frequency window
    const fw = new THREE.Mesh(new THREE.PlaneGeometry(0.06, 0.016), new THREE.MeshBasicMaterial({ color: 0x050505 })); fw.position.set(-0.07, 0.065, 0.0065); D.add(fw);
    legendPanel(D, 0.26, 0.24, 0, -0.24, [{ t: 'LIGHTING', x: -0.06, y: 0.1, s: 0.0052 }, { t: 'OXYGEN', x: 0.08, y: 0.1, s: 0.0052 }, { t: 'FLOOD', x: -0.1, y: 0.065, s: 0.003 }, { t: 'INST', x: -0.04, y: 0.065, s: 0.003 }, { t: 'CONSOLE', x: -0.1, y: -0.01, s: 0.003 }, { t: 'STORM', x: -0.04, y: -0.01, s: 0.003 },
      { t: 'SUPPLY', x: 0.05, y: 0.065, s: 0.003 }, { t: 'PRESS', x: 0.1, y: 0.065, s: 0.003 }, { t: 'EXT LTS', x: 0.08, y: -0.045, s: 0.0034 }, { t: 'NAV · A/C', x: 0.08, y: -0.1, s: 0.003 }]);
    this.floodKnob = kn(D, -0.1, 0.045 - 0.24, 0.011);
    this.instKnob = kn(D, -0.04, 0.045 - 0.24, 0.011);
    for (const k of [this.floodKnob, this.instKnob]) this.clickables.push({ obj: k.group, label: 'Kokpit aydınlatması (kırmızı flood): kapalı / düşük / orta / yüksek', act: () => this._cyclePanelLights() });
    kn(D, -0.1, -0.03 - 0.24, 0.011); kn(D, -0.04, -0.03 - 0.24, 0.011);
    sw(D, 0.05, 0.045 - 0.24, 1); sw(D, 0.1, 0.045 - 0.24, 1);
    this.navSw = sw(D, 0.05, -0.06 - 0.24, 1); this.acSw = sw(D, 0.1, -0.06 - 0.24, 1);
    this.clickables.push({ obj: this.navSw.group, label: 'Seyir ışıkları (L)', act: () => this.ctl.lights?.() }, { obj: this.acSw.group, label: 'Çarpışma önleyici ışık (L)', act: () => this.ctl.lights?.() });
    // oxygen hose stowed on the aft deck (yellow / black like the real jet)
    const mt = this._mats();
    const curve = new THREE.CatmullRomCurve3([[0.06, -0.5, 0.01], [0.02, -0.56, 0.05], [-0.04, -0.5, 0.09], [-0.06, -0.42, 0.06], [-0.1, -0.38, 0.02]].map((p) => new THREE.Vector3(...p)));
    const hose = new THREE.Mesh(new THREE.TubeGeometry(curve, 40, 0.012, 10), mt.hoseY);
    D.add(hose);
    for (let i = 1; i < 8; i += 2) { const p = curve.getPoint(i / 8), t = curve.getTangent(i / 8); const band = new THREE.Mesh(new THREE.CylinderGeometry(0.0125, 0.0125, 0.02, 10), mt.black); band.position.copy(p); band.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), t); D.add(band); }
  }

  // centre stick (tall, black grip, boot) between the knees, and the two throttle levers on the left console
  _stick() {
    const g = this.group, mt = this._mats();
    const base = new THREE.Group(); base.position.set(0, -0.27, -15.88); g.add(base);
    const boot = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.075, 0.07, 20), mt.rubber); boot.position.y = 0.035; base.add(boot);
    const st = new THREE.Group(); st.position.y = 0.06; base.add(st);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.42, 16), mt.black); shaft.position.y = 0.21; st.add(shaft);
    const prof = [[0, 0], [0.018, 0], [0.021, 0.03], [0.024, 0.07], [0.025, 0.1], [0.022, 0.125], [0.014, 0.14], [0, 0.142]].map(([x, y]) => new THREE.Vector2(x, y));
    const grip = new THREE.Mesh(new THREE.LatheGeometry(prof, 24), mt.grip); grip.position.y = 0.42; grip.rotation.x = -0.2; st.add(grip);
    const head = rbox(0.04, 0.032, 0.05, 0.012, mt.grip); head.position.set(0, 0.565, 0.0); head.rotation.x = -0.2; st.add(head);
    const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.005, 0.008, 10), mt.metal); hat.position.set(-0.01, 0.585, -0.01); st.add(hat);
    const trig = rbox(0.012, 0.024, 0.008, 0.003, mt.black); trig.position.set(0, 0.52, -0.03); trig.rotation.x = 0.3; st.add(trig);
    const trimHat = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.006, 10), mt.redKnob); trimHat.position.set(0.012, 0.585, -0.008); st.add(trimHat);
    this.stick = st;
    // throttles: two levers in the left quadrant, pivoting under the deck; rotation set from the throttle in update()
    this.thrLevers = [-0.012, 0.012].map((dx, i) => {
      const piv = new THREE.Group(); piv.position.set(-0.42 + 0.02 + dx, 0.1 - 0.08, -15.65 - 0.28); g.add(piv);
      const arm = rbox(0.008, 0.2, 0.012, 0.002, mt.metal); arm.position.y = 0.1; piv.add(arm);
      const kn = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.013, 0.02, 16), i ? mt.black : mt.grip); kn.rotation.z = Math.PI / 2; kn.position.set(i ? 0.012 : -0.012, 0.2, 0); piv.add(kn);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.011, 14, 10), mt.redKnob); cap.position.set(i ? 0.024 : -0.024, 0.2, 0); piv.add(cap);
      this.clickables.push({ obj: piv, label: 'Gaz kolları — sürükle (R / F · A/B detentini geçmek için it)', drag: 'throttle' });
      return piv;
    });
  }

  // gear handle (left, below the panel: round red knob on a short lever) and the drag-chute T-handle (right)
  _handles() {
    const g = this.group, mt = this._mats();
    const T = -0.1;
    const GH = new THREE.Group(); GH.position.set(-0.47, 0.26, -16.08); GH.rotation.set(T, 0.45, 0); g.add(GH);
    GH.add(panelMesh(0.08, 0.14, 0.01, panelMaterial(panelTextures({ w: 0.08, h: 0.14, color: '#1b1c1e', legends: [{ t: 'LANDING GEAR', x: 0, y: 0.06, s: 0.0036 }, { t: 'UP', x: 0.026, y: 0.035, s: 0.0036 }, { t: 'DOWN', x: 0.026, y: -0.04, s: 0.0036 }, { t: 'EMER', x: -0.025, y: -0.06, s: 0.003 }], px: 600 })), { r: 0.004, sideMat: mt.dark }));
    const gl = new THREE.Group(); GH.add(gl);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.06, 10), mt.chrome); rod.rotation.x = Math.PI / 2; rod.position.z = 0.03; gl.add(rod);
    const wheel = new THREE.Mesh(new THREE.SphereGeometry(0.016, 18, 12), mt.redKnob); wheel.scale.set(1, 1, 0.6); wheel.position.z = 0.062; gl.add(wheel);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.004, 16), new THREE.MeshStandardMaterial({ color: 0x5a0a08, emissive: 0xff2010, emissiveIntensity: 0, roughness: 0.3 }));
    hub.rotation.x = Math.PI / 2; hub.position.set(-0.025, -0.06, 0.004); GH.add(hub);
    this.myGear = gl; this.gearLight = hub.material;
    this.clickables.push({ obj: wheel, label: 'İniş takımı kolu (G)', act: () => this.ctl.gear?.() });
    // gear position lamps (3 green) beside the handle
    for (let i = 0; i < 3; i++) {
      const lm = new THREE.MeshStandardMaterial({ color: 0x0a1a0c, emissive: 0x30ff50, emissiveIntensity: 0, roughness: 0.4 });
      const l = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.004, 12), lm); l.rotation.x = Math.PI / 2; l.position.set(-0.025 + (i - 1) * 0.014, 0.045, 0.004); GH.add(l);
      this.gearLamps.push(lm);
    }
    const CH = new THREE.Group(); CH.position.set(0.47, 0.26, -16.08); CH.rotation.set(T, -0.45, 0); g.add(CH);
    CH.add(panelMesh(0.08, 0.09, 0.01, panelMaterial(panelTextures({ w: 0.08, h: 0.09, color: '#1b1c1e', legends: [{ t: 'DRAG CHUTE', x: 0, y: 0.032, s: 0.004 }, { t: 'PULL · DEPLOY', x: 0, y: -0.032, s: 0.003 }], px: 600 })), { r: 0.004, sideMat: mt.dark }));
    const th = new THREE.Group(); CH.add(th);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.04, 10), mt.chrome); stem.rotation.x = Math.PI / 2; stem.position.z = 0.02; th.add(stem);
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.05, 12), mt.yellow); bar.rotation.z = Math.PI / 2; bar.position.z = 0.042; th.add(bar);
    for (const sx of [-1, 1]) { const band = new THREE.Mesh(new THREE.CylinderGeometry(0.0072, 0.0072, 0.008, 12), mt.black); band.rotation.z = Math.PI / 2; band.position.set(sx * 0.012, 0, 0.042); th.add(band); }
    this.chuteHandle = th;
    this.clickables.push({ obj: bar, label: 'Paraşüt kolu: çek (yerde / 200 kt altı) — tekrar: at', act: () => this.ctl.chute?.() });
    // MASTER CAUTION on the glareshield, left
    const mc = pushButton('MASTER\nCAUTION', 0.04, 0.026, { color: '#3a3a3a', lit: '#ffb21e', font: 0.3 });
    mc.group.position.set(-0.3, 0.845, -16.17); mc.group.rotation.x = -0.1; g.add(mc.group);
    this.clickables.push({ obj: mc.mesh, label: 'MASTER CAUTION (tıkla: sustur)', act: () => { this.ack = new Set(this.lastWarn || []); } });
    this.masters.push({ b: mc, kind: 'caut' });
  }

  // the model's own materials: orange handle shapes painted out, seat sage, upper walls gull grey with panel lines
  _polishModel() {
    const recolor = (mat, fn) => {
      const img = mat.map?.image;
      if (!img || !img.width) return;
      const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
      const c = cv.getContext('2d'); c.drawImage(img, 0, 0);
      const d = c.getImageData(0, 0, cv.width, cv.height), px = d.data;
      for (let i = 0; i < px.length; i += 4) fn(px, i);
      c.putImageData(d, 0, 0);
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.flipY = mat.map.flipY; t.anisotropy = 8;
      mat.map = t; mat.needsUpdate = true;
    };
    for (const me of this.ac.pitMeshes) {
      const n = me.material?.name || '';
      if (me.material.userData.polished) continue;
      if (/_divers\.png$/.test(n)) {
        me.material = me.material.clone(); me.material.userData.polished = true;
        // orange / tan paint (dummy handles of the source model) -> panel black
        recolor(me.material, (p, i) => { const r = p[i], g = p[i + 1], b = p[i + 2]; if (r > 140 && r > g * 1.18 && g > b * 1.15) { p[i] = 22; p[i + 1] = 23; p[i + 2] = 24; } });
      } else if (/_seat\.png$/.test(n)) {
        me.material = me.material.clone(); me.material.userData.polished = true;
        me.material.color.setRGB(0.4, 0.33, 0.36); // sage / olive-drab parachute pack + cushions
        me.material.roughness = 0.95;
      } else if (/_interior\.png$/.test(n)) {
        // walls below the canopy sill gull grey; canopy frame / posts above it stay near-black
        me.material = me.material.clone(); me.material.userData.polished = true;
        me.material.roughness = 0.8; me.material.metalness = 0.06;
        // (the windscreen frames / X-posts run forward of the panel and above the sill: black from inside, like the jet)
        this._skinShader(me.material, 'float k = (1.0 - smoothstep(0.84, 0.88, vPB.y)) * smoothstep(-16.14, -16.08, vPB.z);');
      } else if (/_panel\.png$/.test(n)) {
        // the tall blocks outboard of the consoles (part of the panel mesh): grey side panels with seams + placards
        me.material = me.material.clone(); me.material.userData.polished = true;
        this._skinShader(me.material, 'float k = step(0.47, abs(vPB.x)) * step(-16.06, vPB.z) * step(vPB.y, 0.3);' + (hasF16() ? ' if (k > 0.5) discard;' : ''), true);
      }
    }
  }

  // fragments selected by `sel` (sets float k, body-frame position vPB) get neutral gull grey with panel seams, rivet
  // rows (and placards); the rest is darkened to near-black (interior skin) or left as is (panel)
  _skinShader(mat, sel, keepRest = false) {
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPB;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPB = position;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vPB;').replace('#include <color_fragment>', `#include <color_fragment>
        ${sel}
        vec3 grey = vec3(0.2, 0.232, 0.27); // blue-grey zinc-chromate topcoat of the photos
        #ifdef PIT_SKIN
        vec3 skin = grey; // joints / fasteners come from pitDress.js
        #else
        float u = vPB.z * 3.0, v = vPB.y * 4.0;
        float seam = max(1.0 - smoothstep(0.0, 0.012, abs(fract(u) - 0.5) - 0.488), 1.0 - smoothstep(0.0, 0.014, abs(fract(v) - 0.5) - 0.486));
        vec2 rv = vec2(fract(u * 14.0), fract(v)) - vec2(0.5, 0.5 - 0.035);
        float rivet = 1.0 - smoothstep(0.08, 0.13, length(vec2(rv.x, rv.y * 10.0)));
        float mottle = 0.94 + 0.06 * fract(sin(floor(u) * 12.9898 + floor(v) * 78.233) * 43758.5453);
        vec3 skin = grey * mottle * (1.0 - 0.45 * seam) * (1.0 - 0.25 * rivet);
        #endif
        ${keepRest ? '' : `float plc = step(abs(vPB.z + 15.55), 0.045) * step(abs(vPB.y - 0.55), 0.022);
        float plcIn = step(abs(vPB.z + 15.55), 0.041) * step(abs(vPB.y - 0.55), 0.018);
        skin = mix(skin, vec3(0.05, 0.05, 0.048), plc - plcIn * 0.6);`}
        diffuseColor.rgb = mix(${keepRest ? 'diffuseColor.rgb' : 'vec3(0.022, 0.023, 0.025)'}, skin, k);`);
    };
    mat.customProgramCacheKey = () => 'sr71skin' + sel + keepRest;
    mat.needsUpdate = true;
  }

  // what hangs on the side walls (after the photos): canopy latch bar with chrome links, utility lamp with its coiled
  // cord, stiffener rails, suit vent / oxygen hoses; every item is put on the wall by a ray from the seat line
  _wallKit() {
    const g = this.group, mt = this._mats(), rc = new THREE.Raycaster(), o = new THREE.Vector3(), d = new THREE.Vector3();
    const walls = this.ac.pitMeshes.filter((m) => /_interior\.png$/.test(m.material?.name || ''));
    if (!walls.length) return;
    this.body.updateMatrixWorld(true);
    for (const w of walls) w.updateWorldMatrix(true, false);
    const sideOf = new Map(walls.map((w) => [w.material, w.material.side])); for (const m of sideOf.keys()) m.side = THREE.DoubleSide;
    const wall = (sx, y, z) => { g.localToWorld(o.set(0, y, z)); d.set(sx, 0, 0).transformDirection(g.matrixWorld); rc.set(o, d); rc.far = 1.4; const h = rc.intersectObjects(walls, false)[0]; return h ? g.worldToLocal(h.point.clone()) : null; };
    const tube = (pts, r, m, n = 40) => { const t = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), n, r, 8), m); g.add(t); return t; };
    const chrome = mt.bezel, blk = mt.matte;
    for (const sx of [-1, 1]) {
      const P = (y, z, off) => { const p = wall(sx, y, z); if (!p) return null; p.x -= sx * off; return p; };
      // two stiffener rails along the wall
      for (const y of [0.42, 0.66]) { const pts = []; for (let z = -16.0; z <= -14.9; z += 0.1) { const p = P(y, z, 0.006); if (p) pts.push(p); } if (pts.length > 3) { const r = tube(pts, 0.008, mt.grey, 60); r.scale.y = 1; } }
      // canopy latch: torque tube on two brackets, crank with a red grip
      const a = P(0.75, -15.95, 0.035), b = P(0.75, -15.35, 0.035);
      if (a && b) {
        tube([a, a.clone().lerp(b, 0.5), b], 0.009, chrome, 6);
        for (const t of [0.06, 0.5, 0.94]) { const c = a.clone().lerp(b, t), k = rbox(0.05, 0.035, 0.03, 0.005, blk); k.position.copy(c); k.position.x += sx * 0.015; g.add(k); }
        const c = a.clone().lerp(b, 0.3), e = c.clone().add(new THREE.Vector3(-sx * 0.05, -0.07, 0.03)); tube([c, c.clone().lerp(e, 0.5), e], 0.007, chrome, 6);
        const grip = new THREE.Mesh(new THREE.CapsuleGeometry(0.013, 0.05, 4, 12), sx > 0 ? mt.redKnob : blk); grip.position.copy(e); grip.rotation.x = 1.2; g.add(grip);
      }
    }
    // utility lamp (right wall) with the coiled cord, spare lamp left
    const lampAt = (sx, y, z) => { const p = wall(sx, y, z); if (!p) return; const L = new THREE.Group(); L.position.copy(p); L.position.x -= sx * 0.05; L.rotation.set(0.5, sx * 0.5, 0);
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.07, 18), blk); b.rotation.x = Math.PI / 2; const h = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.018, 0.022, 18), mt.bezelDark); h.rotation.x = Math.PI / 2; h.position.z = 0.045; const k = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.02, 12), mt.redKnob); k.position.set(0, 0.022, -0.015); const f = rbox(0.02, 0.05, 0.02, 0.004, blk); f.position.set(sx * 0.03, 0, 0); L.add(b, h, k, f); g.add(L);
      const s = L.position.clone().add(new THREE.Vector3(0, -0.012, -0.03)), e = wall(sx, y - 0.2, z + 0.14); if (!e) return; e.x -= sx * 0.02; const pts = [], ax = e.clone().sub(s), n = 15 * 10;
      for (let i = 0; i <= n; i++) { const t = i / n, w = t * 15 * 2 * Math.PI, sag = Math.sin(t * Math.PI) * 0.05; pts.push(s.clone().addScaledVector(ax, t).add(new THREE.Vector3(Math.cos(w) * 0.009 - sx * 0.012, Math.sin(w) * 0.009 - sag, 0))); }
      tube(pts, 0.0022, blk, 420); };
    lampAt(1, 0.6, -15.62); lampAt(-1, 0.6, -15.3);
    // corrugated suit-vent hose, left wall down to the seat
    const p0 = wall(-1, 0.52, -15.75), p1 = wall(-1, 0.3, -15.35);
    if (p0 && p1) { const c = new THREE.CatmullRomCurve3([p0.clone().add(new THREE.Vector3(0.02, 0, 0)), p0.clone().add(new THREE.Vector3(0.06, -0.05, 0.12)), p1.clone().add(new THREE.Vector3(0.06, 0.02, 0)), p1.clone().add(new THREE.Vector3(0.05, -0.12, 0.2))]);
      const tg = new THREE.TubeGeometry(c, 160, 0.016, 12), q = tg.attributes.position, N = tg.attributes.normal; for (let i = 0; i < q.count; i++) { const s = Math.floor(i / 13) % 4 < 2 ? 0.003 : -0.001; q.setXYZ(i, q.getX(i) + N.getX(i) * s, q.getY(i) + N.getY(i) * s, q.getZ(i) + N.getZ(i) * s); } tg.computeVertexNormals(); g.add(new THREE.Mesh(tg, blk)); }
    for (const [m, s] of sideOf) m.side = s;
  }

  // gull-grey skin: panel seams + rivet rows (tiled in the interior mesh's own UVs)
  _greyWallTex() {
    const cv = document.createElement('canvas'); cv.width = cv.height = 1024;
    const c = cv.getContext('2d');
    c.fillStyle = '#7d858a'; c.fillRect(0, 0, 1024, 1024);
    let seed = 3; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 160; i++) { c.fillStyle = `rgba(${rnd() < 0.5 ? '0,0,0' : '255,255,255'},${0.02 + rnd() * 0.03})`; c.fillRect(rnd() * 1024, rnd() * 1024, 40 + rnd() * 200, 20 + rnd() * 120); }
    c.strokeStyle = 'rgba(30,32,34,0.55)'; c.lineWidth = 2;
    for (let x = 0; x <= 1024; x += 256) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, 1024); c.stroke(); }
    for (let y = 0; y <= 1024; y += 341) { c.beginPath(); c.moveTo(0, y); c.lineTo(1024, y); c.stroke(); }
    c.fillStyle = 'rgba(40,42,44,0.6)';
    for (let x = 0; x <= 1024; x += 256) for (let y = 8; y < 1024; y += 22) { c.beginPath(); c.arc(x + 7, y, 1.8, 0, 7); c.fill(); c.beginPath(); c.arc(x - 7, y, 1.8, 0, 7); c.fill(); }
    for (let y = 0; y <= 1024; y += 341) for (let x = 8; x < 1024; x += 22) { c.beginPath(); c.arc(x, y + 7, 1.8, 0, 7); c.fill(); }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 3); t.anisotropy = 8;
    return t;
  }

  // SR-1 seat dressing: black frame rails + headrest box, harness straps, the yellow-black D-ring
  _seat() {
    const g = this.group, mt = this._mats();
    const S = new THREE.Group(); g.add(S);
    const web = new THREE.MeshStandardMaterial({ color: 0x4f5340, roughness: 0.95 }); web.envMapIntensity = 0.3;
    for (const sx of [-1, 1]) {
      const rail = rbox(0.035, 1.05, 0.06, 0.008, mt.black); rail.position.set(sx * 0.232, 0.38, -15.02); rail.rotation.x = -0.12; S.add(rail);
      const strap = rbox(0.045, 0.62, 0.008, 0.003, web); strap.position.set(sx * 0.075, 0.4, -15.1); strap.rotation.set(-0.12, 0, sx * 0.06); S.add(strap);
      const lap = rbox(0.045, 0.008, 0.26, 0.003, web); lap.position.set(sx * 0.13, -0.08, -15.45); lap.rotation.y = sx * 0.3; S.add(lap);
      const fit = rbox(0.03, 0.022, 0.012, 0.003, mt.metal); fit.position.set(sx * 0.075, 0.18, -15.11); S.add(fit);
    }
    const head = rbox(0.4, 0.2, 0.14, 0.03, mt.black); head.position.set(0, 0.98, -14.98); head.rotation.x = -0.12; S.add(head);
    const pad = rbox(0.24, 0.12, 0.04, 0.02, new THREE.MeshStandardMaterial({ color: 0x2a2b2c, roughness: 0.9 })); pad.position.set(0, 0.97, -15.06); pad.rotation.x = -0.12; S.add(pad);
    const buckle = rbox(0.07, 0.07, 0.015, 0.006, mt.metal); buckle.position.set(0, -0.06, -15.6); buckle.rotation.x = -1.1; S.add(buckle);
    // D-ring: yellow loop with black bands, between the knees on the seat front
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.009, 10, 28, Math.PI), mt.yellow);
    ring.position.set(0, -0.14, -15.92); ring.rotation.x = -0.3; S.add(ring);
    for (let i = 0; i < 6; i++) { const b = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.0095, 10, 4, Math.PI / 14), mt.black); b.position.copy(ring.position); b.rotation.set(-0.3, 0, (i + 0.5) * Math.PI / 6.5); S.add(b); }
  }

  // more console sub-panels (from the photos): circuit breakers, a misc switch row, the vertical console faces
  _extraPanels() {
    const g = this.group, mt = this._mats();
    const cb = (parent, w, h, rows, cols, legend) => {
      parent.add(panelMesh(w, h, 0.006, panelMaterial(panelTextures({ w, h, color: '#1b1c1e', screws: true, legends: [{ t: legend, x: 0, y: h / 2 - 0.012, s: 0.0042 }], px: Math.round(w * 5000) })), { r: 0.003, bevel: 0.001, sideMat: mt.dark }));
      for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
        const b = new THREE.Mesh(new THREE.CylinderGeometry(0.0042, 0.0046, 0.008, 10), mt.black); b.rotation.x = Math.PI / 2;
        b.position.set(-w / 2 + 0.018 + k * (w - 0.036) / Math.max(1, cols - 1), h / 2 - 0.03 - r * (h - 0.045) / Math.max(1, rows - 1), 0.004); parent.add(b);
        const rw = new THREE.Mesh(new THREE.RingGeometry(0.0046, 0.0056, 12), mt.white); rw.position.set(b.position.x, b.position.y, 0.0005); parent.add(rw);
      }
    };
    const at = (x, y, z, rx, ry = 0) => { const p = new THREE.Group(); p.position.set(x, y, z); p.rotation.set(rx, ry, 0, 'YXZ'); g.add(p); return p; };
    // right console aft: circuit-breaker field
    if (!hasF16()) cb(at(0.42, 0.102, -15.15, -Math.PI / 2), 0.26, 0.16, 5, 9, 'CIRCUIT BREAKERS');
    // left console front: misc switch row
    const L = at(-0.42, 0.102, -16.2, -Math.PI / 2);
    L.add(panelMesh(0.26, 0.1, 0.006, panelMaterial(panelTextures({ w: 0.26, h: 0.1, color: '#1b1c1e', screws: true, legends: [{ t: hasF16() ? 'CANOPY' : 'PITOT HT', x: -0.09, y: 0.028, s: 0.0032 }, { t: 'DEFOG', x: -0.03, y: 0.028, s: 0.0032 }, { t: 'ANTI-ICE', x: 0.03, y: 0.028, s: 0.0032 }, { t: 'IFF EMER', x: 0.09, y: 0.028, s: 0.0032 }], px: 1300 })), { r: 0.003, bevel: 0.001, sideMat: mt.dark }));
    for (const x of [-0.09, -0.03, 0.03, 0.09]) { const s = toggleSwitch([-0.5, 0.5], 1); s.group.position.set(x, -0.01, 0.006); s.group.scale.setScalar(1.2); L.add(s.group); this.switches.push(s); if (x < -0.08 && hasF16()) { this.canopySw = s; this.clickables.push({ obj: s.group, label: 'Kanopi (O)', act: () => this.ctl.canopy?.() }); } }
    // inner vertical console faces (toward the seat): rows of breakers like the real tub
    for (const sx of [-1, 1]) cb(at(sx * 0.254, 0.0, -15.65, 0, -sx * Math.PI / 2), 0.9, 0.11, 2, 18, sx < 0 ? 'LEFT CB PANEL' : 'RIGHT CB PANEL');
  }

  // ---------------------------------------------------------------------------------------------- FlightGear panel
  // The FG instruments (sr71fgpit.js) replace the canvas dials + the model's painted dial faces gauge for gauge;
  // the nav scope, CIP / spike pairs, annunciators, consoles, stick, throttles, handles and lighting stay ours.
  async loadFG() {
    // FG duplicates of our own pieces left out: dummy handles / scroll wheels (painted out on the model) and the radar
    // scope (ours draws the ANS nav display there)
    const fgp = new SR71FGPit({ parent: this.group, get: (p) => this._fgGet(p), world: this.world, drop: /^(handle\d|scrollwheel|radar)/,
      // the FG spike gauge needle is a static prop: turn it with the inlet spike travel (0..26 in aft, ~10.4 deg / in)
      inject: { 'spyke|needle': (box) => [{ t: 'rotate', p: 'sim/sr71/spike-in', f: -10.4, c: box('spyke', 'face').getCenter(new THREE.Vector3()).toArray(), a: [0, 0, 1] }] } });
    await fgp.load();
    this.fg = fgp;
    this.fgS = {};
    // our canvas kind -> replaced by the FG instrument of the same function
    const REPL = new Set(['keas', 'mach', 'alt', 'vsi', 'adi', 'turn', 'aoa', 'hsi', 'rpm', 'egt', 'ff', 'oilp', 'oilt', 'fuel', 'trim', 'clock', 'spike']);
    for (const gg of [...this.gauges]) {
      if (!REPL.has(gg.kind)) continue;
      for (const o of gg.parts || [gg.plane]) { o.visible = false; o.parent?.remove(o); }
      this.gauges.splice(this.gauges.indexOf(gg), 1);
    }
    this.adiBall = null;
    const tex = /_(ai|ai2|altimeter|aoa|asi|clock|egt|fuel|fuelflow|hsi|mach|mag-compass|oilpressure|oiltemp|rpm|trim|vsi)\.png$/;
    for (const me of [...this.ac.pitMeshes]) if (tex.test(me.material?.name || '')) { me.visible = false; me.parent?.remove(me); this.ac.pitMeshes.splice(this.ac.pitMeshes.indexOf(me), 1); }
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    const zone = (box, label, act) => {
      if (box.isEmpty()) return;
      // knobs stand proud of the dial; instrument (info) zones are a thin skin on the dial glass behind them
      if (act) box.max.z += 0.012;
      else box.min.z = box.max.z - 0.002;
      const me = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), hitMat);
      box.getCenter(me.position);
      const sz = box.getSize(new THREE.Vector3());
      me.scale.set(Math.max(sz.x, 0.02), Math.max(sz.y, 0.02), Math.max(sz.z, 0.02));
      this.group.add(me);
      this.clickables.push({ obj: me, label, act });
    };
    // the FG gear unit (lever + 3 lamps + transit light) sits where our handle block was: it takes over
    if (this.myGear?.parent) this.myGear.parent.visible = false;
    this.clickables = this.clickables.filter((c) => !/İniş takımı kolu/.test(c.label));
    zone(fgp.box(/^gear$/, /^lever$/), 'İniş takımı kolu (G)', () => this.ctl.gear?.());
    zone(fgp.box(/^altimeter$/, /^knob$/), 'Altimetre baro ayarı: tıkla +0.01 inHg (Shift+tık: −0.01)', () => this._baro());
    zone(fgp.box(/^hsi$/, /^buttonCRS$/), 'HSI kurs seçici (CRS): +5°', () => { this.fgS.crs = (Math.round(this._fgGet('instrumentation/nav/radials/selected-deg')) + 5) % 360; });
    zone(fgp.box(/^hsi$/, /^buttonHDG$/), 'HSI heading bug (HDG): +5°', () => { this.fgS.hdgBug = ((this.fgS.hdgBug ?? 0) + 5) % 360; });
    // instrument names on hover (after the knobs, so the knobs win)
    const LB = { ai: 'ADI — ana durum göstergesi', ai2: 'Yedek ADI / dönüş-kayış göstergesi', asi: 'KEAS hız göstergesi', mach: 'Mach göstergesi', altimeter: 'Altimetre', vsi: 'Dikey hız (VSI)', hsi: 'HSI — yatay durum göstergesi', aoa: 'Hücum açısı / yunuslama', clock: 'Saat', fuel: 'Toplam yakıt (lb)', 'mag-compass': 'Manyetik pusula', spyke: 'Giriş konisi (spike) konumu', rpm1: 'L RPM', rpm2: 'R RPM', egt1: 'L EGT', egt2: 'R EGT', fuelflow1: 'L yakıt akışı', fuelflow2: 'R yakıt akışı', oilpressure1: 'L yağ basıncı', oilpressure2: 'R yağ basıncı', oiltemp1: 'L yağ sıcaklığı', oiltemp2: 'R yağ sıcaklığı', elevator: 'Yunuslama trimi', aileron: 'Yatış trimi', rudder: 'İstikamet trimi' };
    for (const [nm, lb] of Object.entries(LB)) {
      const b = fgp.box(new RegExp('^' + nm + '$'), /./);
      if (b.isEmpty()) continue;
      const sz = b.getSize(new THREE.Vector3());
      if (Math.max(sz.x, sz.y) > 0.3) continue;
      zone(b, lb, null);
    }
    this.fgStats = fgp.stats;
    return fgp;
  }

  // bearing (deg) / distance (nm) to the recon target, once per frame
  _tgt() {
    const s = this._s;
    if (this._tgtS === s) return this._tgtV;
    this._tgtS = s;
    const own = s?.cockpit?.own, t = this.target;
    this._tgtV = own && t ? { brg: ((Math.atan2(t.x - own.x, -(t.z - own.z)) / DEG) + 360) % 360, nm: Math.hypot(t.x - own.x, t.z - own.z) / 1852 } : null;
    return this._tgtV;
  }

  _baro() {
    const e = window.event, S = this.fgS;
    S.inhg = clamp(Math.round(((S.inhg ?? 29.92) + (e?.shiftKey ? -0.01 : 0.01)) * 100) / 100, 26, 31);
  }

  // FG property -> our sim (this._s = the frame's aircraft state)
  _fgGet(p) {
    const s = this._s || {}, fm = this.fm, d = s.cockpit || {}, r = d.r || {}, eng = d.eng, e = eng?.e || [], S = this.fgS || {};
    const k = String(p).replace(/^\/+/, '').replace(/\[0\]/g, '');
    const ei = /engine\[1\]/.test(k) ? 1 : 0;
    const run = e[ei] ? e[ei].state === 'run' || e[ei].state === 'light' : !!eng?.running;
    const n2 = e[ei]?.n2 ?? (run ? eng?.n2 ?? 0 : 0);
    switch (k.replace(/engine\[1\]/, 'engine')) {
      case 'orientation/roll-deg': return r.bank ?? 0;
      case 'orientation/pitch-deg': case 'orientation/model/pitch-deg': return r.pitch ?? 0;
      case 'orientation/heading-magnetic-deg': case 'orientation/heading-deg': case 'instrumentation/magnetic-compass/indicated-heading-deg': return r.heading ?? 0;
      case 'orientation/alpha-deg': return d.fcs?.alpha ?? 0;
      case 'sim/sr71/spike-in': return (this.ac.spikePos || 0) * 26;
      case 'instrumentation/slip-skid-ball/indicated-slip-skid': return clamp(-(d.fcs?.beta ?? 0) * 0.25, -1, 1);
      case 'instrumentation/turn-indicator/indicated-turn-rate': return clamp((fm.w?.[1] || 0) / (3 * DEG), -2, 2);
      case 'instrumentation/airspeed-indicator/indicated-speed-kt': return Math.hypot(...fm.vel) * Math.sqrt(window.FS.airDensity(fm.pos[1]) / 1.225) * KT;
      case 'velocities/mach': return fm.mach || 0;
      case 'instrumentation/altimeter/indicated-altitude-ft': return fm.pos[1] * 3.28084 + ((S.inhg ?? 29.92) - 29.92) * 1000;
      case 'instrumentation/altimeter/setting-inhg': return S.inhg ?? 29.92;
      case 'instrumentation/vertical-speed-indicator/indicated-speed-fpm': return r.vsi ?? 0;
      case 'sim/time/utc/day-seconds': return ((this.world?.time ?? 10) * 3600 + (s.simTime || 0)) % 86400;
      case 'engines/engine/n1': case 'engines/engine/n2': return n2;
      case 'engines/engine/egt-degC': return (eng?.ftit ?? 0) * (run ? 1 : 0.05);
      case 'engines/engine/fuel-flow-gph': return run ? ((eng?.fuelFlow ?? 0) / Math.max(1, eng?.n || 2)) * 7937 : 0;
      case 'engines/engine/oilp-norm': return run ? (eng?.oil ?? 0) / 100 : 0;
      case 'engines/engine/oilt-norm': return (40 + n2 * 1.3 + (fm.mach || 0) * 30) / 300;
      case 'consumables/fuel/total-fuel-lbs': return (eng?.fuel ?? 0) * 2.2046;
      case 'consumables/fuel/total-fuel-norm': return clamp(((eng?.fuel ?? 0) * 2.2046) / 80000, 0, 1);
      case 'controls/flight/elevator-trim': return clamp(-(fm.surf?.elevator || 0), -1, 1);
      case 'controls/flight/aileron-trim': return clamp(fm.surf?.aileron || 0, -1, 1);
      case 'controls/flight/rudder-trim': return clamp(fm.surf?.rudder || 0, -1, 1);
      case 'gear/gear/position-norm': case 'gear/gear[1]/position-norm': case 'gear/gear[2]/position-norm': return fm.gearPos ?? 1;
      case 'controls/gear/gear-down': return (s.ctlState?.gearHandle ?? 1) ? 1 : 0;
      case 'gear/gear/wow': case 'gear/gear[1]/wow': case 'gear/gear[2]/wow': return fm.onGround ? 1 : 0;
      case 'instrumentation/nav/radials/selected-deg': return S.crs ?? Math.round(this._tgt()?.brg ?? 0);
      case 'autopilot/settings/heading-bug-deg': return S.hdgBug ?? 0;
      case 'controls/electric/battery-switch': return s.power !== false ? 1 : 0;
      case 'systems/electrical/outputs/hsi': return s.power !== false ? 28 : 0;
      // the recon target on the HSI: bearing pointer + DME window (the canvas HSI showed the same)
      case 'instrumentation/heading-indicator/bearing-deg': { const t = this._tgt(); return t ? t.brg : r.heading ?? 0; }
      case 'instrumentation/dme/in-range': return this._tgt() ? 1 : 0;
      case 'instrumentation/dme/indicated-distance-nm': return this._tgt()?.nm ?? 0;
      case 'controls/engines/engine/cutoff': return run ? 0 : 1;
      default: return 0;
    }
  }

  // ---------------------------------------------------------------------------------------------- per frame
  update(dt, s) {
    super.update(dt, s);
    this._s = s;
    if (this.fg) this.fg.update(dt, s.night && s.power !== false ? 0.35 + 0.65 * this.state.panelLights : 0);
    const cs = s.ctlState || {}, fm = this.fm, d = s.cockpit || {}, r = d.r || {};
    this.myGear.position.y = (cs.gearHandle ?? 1) ? -0.035 : 0.035;
    this.chuteHandle.position.z = (fm.speedbrakePos || 0) > 0.05 ? 0.04 : 0;
    this.tebSw.set(1); this.ignSw.set(1);
    const es = cs.engStates || [];
    this.genSw?.forEach((sw, i) => sw.set(es[i] === 'run' ? 1 : 0));
    // throttles: idle at the aft stop, MIL two thirds forward, afterburner past the detent
    const thr = s.throttle ?? fm.controls.throttle ?? 0;
    for (const p of this.thrLevers) p.rotation.x = 0.55 - thr * 1.05;
    // ADI ball: pitch about the drum axis, bank about the line of sight
    if (this.adiBall) {
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), (r.bank || 0) * DEG);
      q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), (r.pitch || 0) * DEG));
      this.adiBall.quaternion.copy(q);
    }
    // annunciators (~5 Hz)
    const power = s.power !== false;
    if (this.annTest > 0) this.annTest -= dt;
    if ((this.annT += dt) > 0.2) {
      this.annT = 0;
      const lit = new Set(), eng = d.eng, e = eng?.e || [], mach = fm.mach || 0, alpha = d.fcs?.alpha ?? 0, beta = Math.abs(d.fcs?.beta ?? 0);
      if (cs.canopyOpen || s.canopy > 0.01) lit.add('CANOPY\nUNSAFE');
      if (fm.gearPos > 0.01 && fm.gearPos < 0.99) lit.add('GEAR\nUNSAFE');
      if ((eng?.fuel ?? 1e9) < 4500) lit.add('FUEL QTY\nLOW');
      if (mach > 2.3 && (alpha > 9 || beta > 4)) { lit.add('L INLET\nUNSTART'); if (beta > 4) lit.add('R INLET\nUNSTART'); }
      if (mach > 3.3) lit.add('CIT\nHIGH');
      if (es.length) { if (es[0] !== 'run') { lit.add('L GEN\nOUT'); lit.add('L OIL\nPRESS'); } if (es[1] !== 'run') { lit.add('R GEN\nOUT'); lit.add('R OIL\nPRESS'); } }
      else if (!eng?.running) { lit.add('L GEN\nOUT'); lit.add('R GEN\nOUT'); }
      if (es.length && es[0] !== 'run' && es[1] !== 'run') lit.add('HYD A/B\nPRESS');
      if (!power) lit.add('SAS\nOFF');
      if ((fm.speedbrakePos || 0) > 0.05) lit.add('CHUTE\nDEPLOY');
      const keas = Math.hypot(...fm.vel) * Math.sqrt(window.FS.airDensity(fm.pos[1]) / 1.225) * KT;
      if (keas > 450 || mach > 3.3) lit.add('KEAS\nLIMIT');
      const changed = lit.size !== this.ann.lit.size || [...lit].some((k) => !this.ann.lit.has(k)) || this._annPow !== power || this.annTest > 0 || this._annTestWas;
      this._annTestWas = this.annTest > 0;
      if (changed) { this.ann.lit = lit; this._annPow = power; this._drawAnn(power); }
    }
    // gauges: ~30 redraws / s spread over all dials; red flood tints them at night
    const night = !!s.night, pl = this.state.panelLights;
    const lit = !power ? 0.08 : night ? 0.35 + 0.65 * pl : 0.85;
    this.gT += dt;
    const n = this.gauges.length;
    if (!n) return;
    const per = Math.max(1, Math.round(n * dt * 12));
    for (let i = 0; i < per; i++) {
      const gg = this.gauges[this.gk++ % n];
      this._gauge(gg, s);
      if (night && power) gg.mat.color.setRGB(lit, lit * (0.55 + 0.45 * (1 - pl)), lit * (0.5 + 0.5 * (1 - pl)));
      else gg.mat.color.setScalar(lit);
    }
    // red rail floods make pools on the consoles / panel, the white map light is only a faint fill (3.2 each lit the
    // whole tub evenly salmon, like daylight)
    this.floods.forEach((l, i) => { l.intensity = night ? pl * (i === 2 ? 0.05 : 0.45) : 0; });
    // the floods never show as hot spots in the (additive) dial glass: spread the specular at night
    this.mt.glass.roughness = night ? 0.35 : 0.06;
    this.ann.mat.color.setScalar(night ? 0.3 + 0.3 * pl : 1); // unlit caption faces must not glow grey at night
  }

  // ---------------------------------------------------------------------------------------------- dial drawing
  _gauge(gg, s) {
    const c = gg.ctx, W = gg.cv.width, H = gg.cv.height, fm = this.fm, d = s.cockpit || {}, r = d.r || {};
    const eng = d.eng, power = s.power !== false;
    c.clearRect(0, 0, W, H);
    // a round dial: ticks, labels, red arc, bugs, shadowed needle, hub
    const dial = (cx, cy, R, val, min, max, a0, a1, ticks, labels, title, redFrom, opts = {}) => {
      const face = c.createRadialGradient(cx - R * 0.2, cy - R * 0.25, R * 0.1, cx, cy, R);
      face.addColorStop(0, '#141516'); face.addColorStop(0.8, FACE); face.addColorStop(1, '#030303');
      c.fillStyle = face; c.beginPath(); c.arc(cx, cy, R, 0, 7); c.fill();
      c.strokeStyle = INK; c.fillStyle = INK; c.lineCap = 'butt';
      const ang = (v) => (a0 + (a1 - a0) * (clamp(v, min, max) - min) / (max - min)) * DEG - Math.PI / 2;
      const nSub = opts.sub || 1;
      for (let i = 0; i <= ticks; i++) {
        const v = min + (max - min) * i / ticks, a = ang(v), big = labels && i % (ticks / (labels.length - 1)) === 0, mid = i % nSub === 0;
        c.lineWidth = big ? R * 0.045 : mid ? R * 0.028 : R * 0.016;
        const r1 = big ? 0.72 : mid ? 0.8 : 0.85;
        c.beginPath(); c.moveTo(cx + Math.cos(a) * R * 0.92, cy + Math.sin(a) * R * 0.92); c.lineTo(cx + Math.cos(a) * R * r1, cy + Math.sin(a) * R * r1); c.stroke();
      }
      if (redFrom != null) { c.strokeStyle = '#d8321c'; c.lineWidth = R * 0.06; c.beginPath(); c.arc(cx, cy, R * 0.89, ang(redFrom), ang(max)); c.stroke(); }
      if (opts.green) { c.strokeStyle = '#3fbf5a'; c.lineWidth = R * 0.05; c.beginPath(); c.arc(cx, cy, R * 0.89, ang(opts.green[0]), ang(opts.green[1])); c.stroke(); }
      if (labels) {
        c.font = `600 ${R * 0.2}px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = INK;
        labels.forEach((l, i) => { const a = ang(min + (max - min) * i / (labels.length - 1)); c.fillText(l, cx + Math.cos(a) * R * 0.55, cy + Math.sin(a) * R * 0.55); });
      }
      if (title) { c.font = `600 ${R * 0.14}px ${FONT}`; c.fillStyle = '#c4c5bf'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(title, cx, cy + R * 0.4); }
      for (const b of opts.bugs || []) { // speed bugs on the rim
        const a = ang(b.v); c.fillStyle = b.c; c.beginPath();
        c.moveTo(cx + Math.cos(a) * R * 0.98, cy + Math.sin(a) * R * 0.98); c.lineTo(cx + Math.cos(a + 0.06) * R * 0.84, cy + Math.sin(a + 0.06) * R * 0.84); c.lineTo(cx + Math.cos(a - 0.06) * R * 0.84, cy + Math.sin(a - 0.06) * R * 0.84); c.closePath(); c.fill();
      }
      if (power || opts.unpowered) {
        const a = ang(val);
        c.save(); c.translate(R * 0.025, R * 0.035); c.strokeStyle = 'rgba(0,0,0,0.55)'; c.lineWidth = R * 0.065; c.lineCap = 'round';
        c.beginPath(); c.moveTo(cx - Math.cos(a) * R * 0.15, cy - Math.sin(a) * R * 0.15); c.lineTo(cx + Math.cos(a) * R * 0.8, cy + Math.sin(a) * R * 0.8); c.stroke(); c.restore();
        c.strokeStyle = '#f6f6f0'; c.lineWidth = R * 0.055; c.lineCap = 'round';
        c.beginPath(); c.moveTo(cx - Math.cos(a) * R * 0.15, cy - Math.sin(a) * R * 0.15); c.lineTo(cx + Math.cos(a) * R * 0.8, cy + Math.sin(a) * R * 0.8); c.stroke();
      } else { c.fillStyle = '#d8321c'; c.fillRect(cx - R * 0.16, cy + R * 0.12, R * 0.32, R * 0.14); c.fillStyle = '#111'; c.font = `700 ${R * 0.11}px ${FONT}`; c.textAlign = 'center'; c.fillText('OFF', cx, cy + R * 0.19); }
      const hub = c.createRadialGradient(cx - R * 0.02, cy - R * 0.02, 0, cx, cy, R * 0.09);
      hub.addColorStop(0, '#5a5c5e'); hub.addColorStop(1, '#1c1d1e');
      c.fillStyle = hub; c.beginPath(); c.arc(cx, cy, R * 0.09, 0, 7); c.fill();
      // glass edge shadow
      const vig = c.createRadialGradient(cx, cy, R * 0.82, cx, cy, R); vig.addColorStop(0, 'rgba(0,0,0,0)'); vig.addColorStop(1, 'rgba(0,0,0,0.45)');
      c.fillStyle = vig; c.beginPath(); c.arc(cx, cy, R, 0, 7); c.fill();
    };
    const R = Math.min(W, H) / 2 - 3;
    const twin = (fn) => { if (gg.dual) { fn(W * 0.25, H / 2, Math.min(W / 4, H / 2) - 3, 0); fn(W * 0.75, H / 2, Math.min(W / 4, H / 2) - 3, 1); } else fn(W / 2, H / 2, R, 0); };
    const keas = Math.hypot(...fm.vel) * Math.sqrt(window.FS.airDensity(fm.pos[1]) / 1.225) * KT;
    const e = eng?.e || [];
    const mach = fm.mach || 0;
    const run = (i) => (e[i] ? e[i].state === 'run' || e[i].state === 'light' : !!eng?.running);
    switch (gg.kind) {
      case 'keas': dial(W / 2, H / 2, R, keas, 0, 600, -150, 150, 30, ['0', '100', '200', '300', '400', '500', '600'], 'KEAS', 450, { unpowered: true, sub: 5, bugs: [{ v: 165, c: '#f3f3ee' }, { v: 210, c: '#3fbf5a' }, { v: 400, c: '#ffb53a' }] }); break;
      case 'mach': dial(W / 2, H / 2, R, mach, 0, 4, -150, 150, 40, ['0', '1', '2', '3', '4'], 'MACH', 3.3, { unpowered: true, sub: 5, bugs: [{ v: 3.2, c: '#3fbf5a' }] }); break;
      case 'vsi': dial(W / 2, H / 2, R, clamp(r.vsi || 0, -10000, 10000), -10000, 10000, -170, 170, 20, ['10', '5', '0', '5', '10'], 'VSI', null, { unpowered: true, sub: 5 }); break;
      case 'alt': {
        const alt = fm.pos[1] * 3.28084;
        dial(W / 2, H / 2, R, alt % 1000, 0, 1000, 0, 360, 50, null, '', null, { unpowered: true, sub: 5 });
        c.font = `600 ${R * 0.17}px ${FONT}`; c.fillStyle = INK; c.textAlign = 'center';
        for (let i = 0; i < 10; i++) { const a = i / 10 * 2 * Math.PI - Math.PI / 2; c.fillText(String(i), W / 2 + Math.cos(a) * R * 0.6, H / 2 + Math.sin(a) * R * 0.6); }
        c.fillStyle = '#000'; c.fillRect(W / 2 - R * 0.5, H / 2 - R * 0.42, R, R * 0.3);
        c.strokeStyle = '#444'; c.lineWidth = 2; c.strokeRect(W / 2 - R * 0.5, H / 2 - R * 0.42, R, R * 0.3);
        c.font = `700 ${R * 0.24}px Consolas, monospace`; c.fillStyle = INK; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText(String(Math.max(0, Math.round(alt / 10) * 10)).padStart(5, '0'), W / 2, H / 2 - R * 0.27);
        c.font = `600 ${R * 0.11}px ${FONT}`; c.fillStyle = '#c4c5bf'; c.fillText('ALT · FT', W / 2, H / 2 + R * 0.4);
        break;
      }
      case 'aoa': dial(W / 2, H / 2, R, d.fcs?.alpha ?? 0, -5, 20, -130, 130, 25, ['-5', '0', '5', '10', '15', '20'], 'AOA', 14, { green: [8, 11], sub: 5 }); break;
      case 'rpm': twin((x, y, rr, i) => dial(x, y, rr, e[i]?.n2 ?? (run(i) ? eng?.n2 ?? 0 : 0), 0, 110, -150, 150, 22, ['0', '110'], i ? 'R RPM' : 'L RPM', 104, { sub: 2 })); break;
      case 'egt': twin((x, y, rr, i) => dial(x, y, rr, (eng?.ftit ?? 0) * (run(i) ? 1 : 0.05), 0, 1000, -150, 150, 20, ['0', '500', '1000'], i ? 'R EGT' : 'L EGT', 860, { sub: 2 })); break;
      case 'ff': twin((x, y, rr, i) => dial(x, y, rr, (eng?.fuelFlow ?? 0) / Math.max(1, eng?.n || 2) * 7.94, 0, 40, -150, 150, 20, ['0', '20', '40'], i ? 'R FF' : 'L FF', null, { sub: 2 })); break;
      case 'oilp': twin((x, y, rr, i) => dial(x, y, rr, run(i) ? (eng?.oil ?? 0) : 0, 0, 100, -150, 150, 20, ['0', '50', '100'], 'OIL P', null, { green: [35, 70], sub: 2 })); break;
      case 'oilt': twin((x, y, rr, i) => dial(x, y, rr, 40 + (e[i]?.n2 ?? 0) * 1.3 + mach * 30, 0, 300, -150, 150, 15, ['0', '150', '300'], 'OIL T', 260, { sub: 3 })); break;
      case 'fuel': dial(W / 2, H / 2, R, (eng?.fuel ?? 0) * 2.2046 / 1000, 0, 80, -150, 150, 16, ['0', '20', '40', '60', '80'], 'FUEL × 1000 LB', null, { sub: 2 }); break;
      case 'trim': twin((x, y, rr, i) => dial(x, y, rr, i ? (fm.surf.aileron || 0) * 10 : -(fm.surf.elevator || 0) * 10, -12, 12, -120, 120, 12, ['12', '0', '12'], i ? 'ROLL' : 'PITCH', null, { sub: 1 })); break;
      // compressor inlet pressure (psi): rises with Mach and density; and inlet spike position (inches aft)
      case 'cip': twin((x, y, rr, i) => dial(x, y, rr, run(i) ? 2 + 12 * window.FS.airDensity(fm.pos[1]) * (1 + 0.5 * mach * mach) : 0, 0, 20, -150, 150, 20, ['0', '10', '20'], i ? 'R CIP' : 'L CIP', null, { sub: 2 })); break;
      case 'spike': twin((x, y, rr, i) => dial(x, y, rr, (this.ac.spikePos || 0) * 26, 0, 26, -150, 150, 26, ['0', '13', '26'], i ? 'R SPIKE' : 'L SPIKE', null, { sub: 2 })); break;
      case 'clock': {
        const tod = ((this.world?.time ?? 10) * 3600 + (s.simTime || 0)) % 43200;
        dial(W / 2, H / 2, R, (tod / 3600) % 12, 0, 12, 0, 360, 60, ['12', '3', '6', '9', '12'], '', null, { unpowered: true, sub: 5 });
        const a = ((tod / 60) % 60) / 60 * 2 * Math.PI - Math.PI / 2;
        c.strokeStyle = INK; c.lineWidth = R * 0.035; c.lineCap = 'round'; c.beginPath(); c.moveTo(W / 2, H / 2); c.lineTo(W / 2 + Math.cos(a) * R * 0.84, H / 2 + Math.sin(a) * R * 0.84); c.stroke();
        const sa = (tod % 60) / 60 * 2 * Math.PI - Math.PI / 2;
        c.strokeStyle = '#ffb53a'; c.lineWidth = R * 0.015; c.beginPath(); c.moveTo(W / 2, H / 2); c.lineTo(W / 2 + Math.cos(sa) * R * 0.88, H / 2 + Math.sin(sa) * R * 0.88); c.stroke();
        break;
      }
      case 'adi': this._adiMask(c, W / 2, H / 2, R, r.bank ?? 0, power); break;
      case 'turn': {
        const face = c.createRadialGradient(W / 2, H / 2, R * 0.2, W / 2, H / 2, R); face.addColorStop(0, '#121314'); face.addColorStop(1, '#030303');
        c.fillStyle = face; c.beginPath(); c.arc(W / 2, H / 2, R, 0, 7); c.fill();
        const rate = clamp((fm.w?.[1] || 0) / (3 * DEG), -2, 2);
        c.strokeStyle = INK; c.lineWidth = R * 0.03;
        for (const a of [-0.45, 0, 0.45]) { c.beginPath(); c.moveTo(W / 2 + Math.sin(a) * R * 0.65, H / 2 - Math.cos(a) * R * 0.65); c.lineTo(W / 2 + Math.sin(a) * R * 0.8, H / 2 - Math.cos(a) * R * 0.8); c.stroke(); }
        c.save(); c.translate(W / 2, H / 2); c.rotate(-rate * 20 * DEG);
        c.fillStyle = '#f6f6f0'; c.fillRect(-R * 0.6, -R * 0.035, R * 1.2, R * 0.07); c.fillRect(-R * 0.035, -R * 0.35, R * 0.07, R * 0.35);
        c.fillStyle = '#ff9a1e'; c.fillRect(-R * 0.08, -R * 0.4, R * 0.16, R * 0.12); c.restore();
        // inclinometer
        c.fillStyle = '#0c1e2a'; c.strokeStyle = '#777'; c.lineWidth = R * 0.025;
        c.beginPath(); c.roundRect(W / 2 - R * 0.5, H / 2 + R * 0.45, R, R * 0.22, R * 0.11); c.fill(); c.stroke();
        c.strokeStyle = INK; c.beginPath(); c.moveTo(W / 2 - R * 0.1, H / 2 + R * 0.45); c.lineTo(W / 2 - R * 0.1, H / 2 + R * 0.67); c.moveTo(W / 2 + R * 0.1, H / 2 + R * 0.45); c.lineTo(W / 2 + R * 0.1, H / 2 + R * 0.67); c.stroke();
        c.fillStyle = '#111'; c.strokeStyle = INK; c.beginPath(); c.arc(W / 2 + clamp(-(d.fcs?.beta ?? 0) * 0.1, -0.38, 0.38) * R, H / 2 + R * 0.56, R * 0.085, 0, 7); c.fill(); c.stroke();
        const vig = c.createRadialGradient(W / 2, H / 2, R * 0.82, W / 2, H / 2, R); vig.addColorStop(0, 'rgba(0,0,0,0)'); vig.addColorStop(1, 'rgba(0,0,0,0.45)');
        c.fillStyle = vig; c.beginPath(); c.arc(W / 2, H / 2, R, 0, 7); c.fill();
        break;
      }
      case 'hsi': this._hsi(c, W / 2, H / 2, R, r.heading ?? 0, d, power); break;
      case 'nav': this._nav(c, W / 2, H / 2, R, r.heading ?? 0, d, power); break;
      default: break;
    }
    gg.tex.needsUpdate = true;
  }

  // ADI mask over the drum: open centre, bank scale with pointer, fixed orange aircraft symbol, OFF flag
  _adiMask(c, cx, cy, R, bank, power) {
    c.save();
    c.fillStyle = '#060607'; c.beginPath(); c.arc(cx, cy, R, 0, 7); c.arc(cx, cy, R * 0.86, 0, 7, true); c.fill();
    c.restore();
    c.strokeStyle = INK; c.fillStyle = INK; c.lineWidth = R * 0.03;
    for (const a of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) {
      const t = (a - 90) * DEG, len = a % 30 === 0 ? 0.12 : 0.07;
      c.beginPath(); c.moveTo(cx + Math.cos(t) * R * 0.86, cy + Math.sin(t) * R * 0.86); c.lineTo(cx + Math.cos(t) * R * (0.86 + len), cy + Math.sin(t) * R * (0.86 + len)); c.stroke();
    }
    c.save(); c.translate(cx, cy); c.rotate(-bank * DEG);
    c.fillStyle = '#f6f6f0'; c.beginPath(); c.moveTo(0, -R * 0.86); c.lineTo(-R * 0.06, -R * 0.74); c.lineTo(R * 0.06, -R * 0.74); c.closePath(); c.fill();
    c.restore();
    c.strokeStyle = '#ff9a1e'; c.lineWidth = R * 0.05; c.lineCap = 'round';
    c.beginPath(); c.moveTo(cx - R * 0.5, cy); c.lineTo(cx - R * 0.16, cy); c.lineTo(cx - R * 0.09, cy + R * 0.09); c.moveTo(cx + R * 0.5, cy); c.lineTo(cx + R * 0.16, cy); c.lineTo(cx + R * 0.09, cy + R * 0.09); c.stroke();
    c.fillStyle = '#ff9a1e'; c.beginPath(); c.arc(cx, cy, R * 0.035, 0, 7); c.fill();
    if (!power) { c.fillStyle = '#d8321c'; c.fillRect(cx + R * 0.32, cy - R * 0.62, R * 0.36, R * 0.18); c.fillStyle = '#111'; c.font = `700 ${R * 0.12}px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('OFF', cx + R * 0.5, cy - R * 0.53); }
  }

  _hsi(c, cx, cy, R, hdg, d, power) {
    const face = c.createRadialGradient(cx, cy, R * 0.3, cx, cy, R); face.addColorStop(0, '#121314'); face.addColorStop(1, '#030303');
    c.fillStyle = face; c.beginPath(); c.arc(cx, cy, R, 0, 7); c.fill();
    c.save(); c.translate(cx, cy); c.rotate(-hdg * DEG);
    c.strokeStyle = INK; c.fillStyle = INK; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `600 ${R * 0.15}px ${FONT}`;
    for (let a = 0; a < 360; a += 5) {
      c.save(); c.rotate(a * DEG);
      c.lineWidth = a % 10 ? R * 0.015 : R * 0.03;
      c.beginPath(); c.moveTo(0, -R * 0.92); c.lineTo(0, -R * (a % 10 ? 0.85 : 0.79)); c.stroke();
      if (a % 30 === 0) c.fillText(a === 0 ? 'N' : a === 90 ? 'E' : a === 180 ? 'S' : a === 270 ? 'W' : String(a / 10), 0, -R * 0.66);
      c.restore();
    }
    const tgt = d.own && this.target;
    if (power && tgt) {
      const brg = Math.atan2(tgt.x - d.own.x, -(tgt.z - d.own.z));
      c.rotate(brg);
      c.strokeStyle = '#3fd36a'; c.lineWidth = R * 0.05; c.lineCap = 'round';
      c.beginPath(); c.moveTo(0, R * 0.6); c.lineTo(0, -R * 0.6); c.moveTo(-R * 0.1, -R * 0.45); c.lineTo(0, -R * 0.62); c.lineTo(R * 0.1, -R * 0.45); c.stroke();
    }
    c.restore();
    c.fillStyle = '#ff9a1e'; c.beginPath(); c.moveTo(cx, cy - R * 0.93); c.lineTo(cx - R * 0.06, cy - R * 1.0); c.lineTo(cx + R * 0.06, cy - R * 1.0); c.closePath(); c.fill();
    c.strokeStyle = '#ff9a1e'; c.lineWidth = R * 0.04; c.beginPath(); c.moveTo(cx, cy - R * 0.2); c.lineTo(cx, cy + R * 0.25); c.moveTo(cx - R * 0.18, cy); c.lineTo(cx + R * 0.18, cy); c.stroke();
    if (!power) { c.fillStyle = '#d8321c'; c.fillRect(cx - R * 0.6, cy + R * 0.35, R * 0.3, R * 0.14); }
    const vig = c.createRadialGradient(cx, cy, R * 0.82, cx, cy, R); vig.addColorStop(0, 'rgba(0,0,0,0)'); vig.addColorStop(1, 'rgba(0,0,0,0.45)');
    c.fillStyle = vig; c.beginPath(); c.arc(cx, cy, R, 0, 7); c.fill();
  }

  // astro-inertial navigation scope: green CRT with faint scan lines, ground track up, steering target, range ring
  _nav(c, cx, cy, R, hdg, d, power) {
    const face = c.createRadialGradient(cx, cy, R * 0.1, cx, cy, R); face.addColorStop(0, '#07160c'); face.addColorStop(1, '#020604');
    c.fillStyle = face; c.beginPath(); c.arc(cx, cy, R, 0, 7); c.fill();
    c.save(); c.beginPath(); c.arc(cx, cy, R, 0, 7); c.clip();
    c.fillStyle = 'rgba(0,0,0,0.25)'; for (let y = 0; y < cy + R; y += 4) c.fillRect(cx - R, y, 2 * R, 1);
    if (power) {
      c.strokeStyle = 'rgba(90,255,150,0.3)'; c.lineWidth = 1.5;
      for (const k of [0.33, 0.66, 0.95]) { c.beginPath(); c.arc(cx, cy, R * k, 0, 7); c.stroke(); }
      c.beginPath(); c.moveTo(cx - R, cy); c.lineTo(cx + R, cy); c.moveTo(cx, cy - R); c.lineTo(cx, cy + R); c.stroke();
      const tgt = d.own && this.target;
      c.fillStyle = '#5dff8e'; c.strokeStyle = '#5dff8e'; c.font = `600 ${R * 0.13}px Consolas, monospace`; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.shadowColor = '#5dff8e'; c.shadowBlur = 6;
      if (tgt) {
        const dx = tgt.x - d.own.x, dz = tgt.z - d.own.z, dist = Math.hypot(dx, dz);
        const range = Math.max(20, Math.ceil(dist / 1852 / 50) * 50);
        const b = Math.atan2(dx, -dz) - hdg * DEG, k = Math.min(1, dist / 1852 / range) * R * 0.95;
        const x = cx + Math.sin(b) * k, y = cy - Math.cos(b) * k;
        c.lineWidth = 2; c.beginPath(); c.moveTo(cx, cy); c.lineTo(x, y); c.stroke();
        c.beginPath(); c.arc(x, y, R * 0.06, 0, 7); c.fill();
        c.fillText(`${(dist / 1852).toFixed(0)} NM`, cx, cy + R * 0.55);
        c.fillText(`RNG ${range}`, cx, cy - R * 0.75);
      } else c.fillText('ANS ALIGN', cx, cy + R * 0.55);
      c.beginPath(); c.moveTo(cx, cy - R * 0.08); c.lineTo(cx - R * 0.06, cy + R * 0.06); c.lineTo(cx + R * 0.06, cy + R * 0.06); c.closePath(); c.fill();
    }
    c.restore();
  }
}
