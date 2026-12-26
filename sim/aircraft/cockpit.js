// 3D virtual cockpit of the C172SP: panel, glareshield, pedestal, yokes, pedals, seats, levers & switches,
// plus the X-Plane style mouse interaction (hover highlight + tooltip, click / drag / wheel manipulators).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { DEG, clamp, lerp, merge, xf, rod, tube } from './geom.js';
import { fusPoint } from './exterior.js';
import * as F from './faces.js';
import { buildInstruments, LAYOUT, PZ, GAUGE_R, CLOCK_R } from './instruments.js';
import { buildAvionics } from './avionics.js';
import { fabricTexture } from './livery.js';

const PANEL = { x0: -0.54, x1: 0.54, y0: -0.1, y1: 0.425 };
const FLAP_NOTCHES = [0, 1 / 3, 2 / 3, 1];
const SWITCH_Y = 0.024;
const SWITCHES = [
  // [x, path, label]
  [-0.318, 'engine.fuelPump', 'FUEL PUMP'],
  [-0.284, 'lights.beacon', 'BEACON'],
  [-0.256, 'lights.landing', 'LAND'],
  [-0.228, 'lights.taxi', 'TAXI'],
  [-0.2, 'lights.nav', 'NAV'],
  [-0.172, 'lights.strobe', 'STROBE'],
  [-0.134, 'pitotHeat', 'PITOT HEAT'],
];
const POS = {
  key: [-0.47, 0.03], master: [-0.415, SWITCH_Y], avionics: [-0.366, SWITCH_Y],
  throttle: [0.022, 0.05], mixture: [0.11, 0.05], flap: [0.205, 0.035], dimmer: [-0.08, 0.03],
  parking: [-0.33, -0.088], trim: [0, -0.165, -0.925], selector: [0, -0.372, -0.81], shutoff: [0.038, -0.29],
};
const MAGS = ['OFF', 'R', 'L', 'BOTH', 'START'];
const PATHS = new Map(); // cached 'a.b.c' → ['a','b','c']

export class Cockpit {
  constructor({ Q, setup, renderer, sys, fm, ac }) {
    this.Q = Q;
    this.setup = setup;
    this.renderer = renderer;
    this.sys = sys;
    this.fm = fm;
    this.ac = ac;
    this.group = new THREE.Group();
    this.group.name = 'cockpit';
    this.hits = [];
    this.hover = null;
    this.drag = null;
    this.inside = false;
    this.readouts = {};
    this.powered = false;
    this.avPowered = false;
    this.panelLight = 0;
    this._lastBacklight = -1;
    this.anim = {};
    this.yokesVisible = true;
  }

  // ---------- state helpers ----------
  get(path, dflt) {
    let o = this.sys?.state;
    if (!o) return dflt;
    let ks = PATHS.get(path);
    if (!ks) PATHS.set(path, (ks = path.split('.')));
    for (let i = 0; i < ks.length; i++) { if (o == null) return dflt; o = o[ks[i]]; }
    return o ?? dflt;
  }
  set(path, v) { this.sys?.set?.(path, v); }
  toggle(path) {
    if (this.sys?.toggle) this.sys.toggle(path);
    else this.set(path, !this.get(path, false));
  }
  press(b) { this.sys?.press?.(b); }

  // ---------- build ----------
  async build(progress = () => {}) {
    const hi = this.Q.level !== 'low';
    const g = this.group;
    const std = (o) => { const m = new THREE.MeshStandardMaterial(o); this.setup(m); return m; };
    const fab = (base, stripe) => {
      const t = new THREE.CanvasTexture(fabricTexture(hi ? 256 : 128, base, stripe));
      t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 3);
      return t;
    };
    const M = (this.mats = {
      bezel: std({ color: 0x0e0e0f, roughness: 0.45, metalness: 0.3 }),
      gaugeWall: std({ color: 0x080808, roughness: 0.8, side: THREE.BackSide }),
      gaugeGlass: (() => { const m = new THREE.MeshPhysicalMaterial({ color: 0x000000, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.12, depthWrite: false, envMapIntensity: 1.2 }); this.setup(m); return m; })(),
      needle: std({ color: 0xf4f4f4, roughness: 0.5, emissive: 0x000000 }),
      needleYellow: std({ color: 0xf0d040, roughness: 0.5, emissive: 0x000000 }),
      needleHub: std({ color: 0x111111, roughness: 0.4, metalness: 0.4 }),
      bug: std({ color: 0xff8a1a, roughness: 0.5, emissive: 0x000000 }),
      lubber: std({ color: 0xff8a1a, roughness: 0.5, emissive: 0x000000 }),
      ball: std({ color: 0x050505, roughness: 0.2, metalness: 0.2 }),
      knob: std({ map: knobTexture(), roughness: 0.55, metalness: 0.1 }),
      knobOrange: std({ map: knobTexture('#ff9a3a'), roughness: 0.55 }),
      button: std({ color: 0x3a3b3e, roughness: 0.6 }),
      toggle: std({ color: 0xc8c8c8, roughness: 0.25, metalness: 0.9 }),
      rocker: std({ color: 0x141415, roughness: 0.45 }),
      rockerRed: std({ color: 0xa8141a, roughness: 0.45 }),
      chrome: std({ color: 0xd8dade, roughness: 0.15, metalness: 1 }),
      blackPlastic: std({ color: 0x131314, roughness: 0.6 }),
      greyPlastic: std({ color: 0x4a4a4c, roughness: 0.7 }),
      redKnob: std({ color: 0xb01818, roughness: 0.45 }),
      whiteKnob: std({ color: 0xe8e8e4, roughness: 0.4 }),
      glare: std({ color: 0x1b1b1c, roughness: 0.95, envMapIntensity: 0.3 }),
      seat: std({ map: fab('#5a5650', 'rgba(30,28,26,0.35)'), roughness: 0.95, envMapIntensity: 0.35 }),
      seatBack: std({ map: fab('#4c4944', null), roughness: 0.95, envMapIntensity: 0.35 }),
      carpet: std({ map: fab('#3a3734', null), roughness: 1, envMapIntensity: 0.25 }),
      trimPanel: std({ color: 0x6a6660, roughness: 0.85, envMapIntensity: 0.35, side: THREE.DoubleSide }),
      frame: std({ color: 0x3c3a37, roughness: 0.8, envMapIntensity: 0.35 }),
      yoke: std({ color: 0x1c1c1d, roughness: 0.5, metalness: 0.1 }),
      yokeShaft: std({ color: 0xbfc3c8, roughness: 0.2, metalness: 1 }),
      visor: (() => { const m = new THREE.MeshStandardMaterial({ color: 0x2a3a20, transparent: true, opacity: 0.55, roughness: 0.1, side: THREE.DoubleSide, depthWrite: false }); this.setup(m); return m; })(),
      hit: new THREE.MeshBasicMaterial({ visible: false }),
    });
    this.backlit = [];
    const K = this._K();

    // ---- panel ----
    this.panel = new THREE.Group();
    g.add(this.panel);
    const PXM = this.Q.level === 'high' ? 2000 : this.Q.level === 'medium' ? 1500 : 1000;
    const pc = F.canvas(Math.round((PANEL.x1 - PANEL.x0) * PXM), Math.round((PANEL.y1 - PANEL.y0) * PXM));
    this._drawPanel(pc);
    const pt = new THREE.CanvasTexture(pc);
    pt.colorSpace = THREE.SRGBColorSpace; pt.anisotropy = 8;
    const pm = std({ map: pt, emissiveMap: pt, emissive: 0, alphaTest: 0.5, roughness: 0.82, metalness: 0.05, envMapIntensity: 0.45 });
    pm.userData.backlit = 0.25;
    this.backlit.push(pm);
    const panelMesh = new THREE.Mesh(new THREE.PlaneGeometry(PANEL.x1 - PANEL.x0, PANEL.y1 - PANEL.y0), pm);
    panelMesh.position.set((PANEL.x0 + PANEL.x1) / 2, (PANEL.y0 + PANEL.y1) / 2, PZ);
    panelMesh.receiveShadow = true;
    this.panel.add(panelMesh);
    // panel back (dark plane behind the face so holes never show the outside)
    const back = new THREE.Mesh(new THREE.PlaneGeometry(PANEL.x1 - PANEL.x0, PANEL.y1 - PANEL.y0), M.blackPlastic);
    back.position.set(panelMesh.position.x, panelMesh.position.y, PZ - 0.02);
    this.panel.add(back);
    progress(0.1, 'Instruments');
    await tick();
    this.instruments = buildInstruments(K);
    progress(0.4, 'Avionics');
    await tick();
    this.avionics = buildAvionics(K);
    progress(0.6, 'Cabin');
    await tick();
    for (const m of this.backlit) if (m.userData.backlit == null) m.userData.backlit = 1;

    this._buildStructure();
    this._buildSwitches();
    this._buildLevers();
    this._buildYokesPedals();
    this._buildSeatsEtc();
    this._buildFrames();
    this._bakeStatic();
    // cabin flood light (constant light count; intensity driven by lights.panel)
    this.flood = new THREE.PointLight(0xffd8b0, 0, 1.8, 2);
    this.flood.position.set(0, 0.74, -0.55);
    g.add(this.flood);
    // hover highlight
    const hg = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));
    this.highlight = new THREE.LineSegments(hg, new THREE.LineBasicMaterial({ color: 0x7fd8ff, transparent: true, opacity: 0.9, depthTest: false }));
    this.highlight.renderOrder = 20;
    this.highlight.visible = false;
    g.add(this.highlight);
    progress(1, 'Cockpit ready');
  }

  // Merge meshes flagged userData.static (or listed static materials) per material to save draw calls.
  _bakeStatic() {
    const g = this.group;
    g.updateWorldMatrix(true, true);
    const inv = new THREE.Matrix4().copy(g.matrixWorld).invert();
    const byMat = new Map();
    const victims = [];
    g.traverse((o) => {
      if (!o.isMesh || !o.userData.static || Array.isArray(o.material)) return;
      const m = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
      const geo = o.geometry.clone().applyMatrix4(m);
      if (!byMat.has(o.material)) byMat.set(o.material, []);
      byMat.get(o.material).push(geo);
      victims.push(o);
    });
    for (const o of victims) o.parent.remove(o);
    for (const [mat, list] of byMat) {
      const mesh = new THREE.Mesh(merge(list), mat);
      mesh.receiveShadow = true;
      if (mat === this.mats.gaugeGlass) mesh.renderOrder = 4;
      g.add(mesh);
    }
    this.bakedCount = victims.length;
  }

  // Interface handed to the instrument / avionics builders
  _K() {
    const self = this;
    return {
      Q: this.Q, setup: this.setup, mats: this.mats, backlit: this.backlit,
      get panel() { return self.panel; },
      get: (p, d) => this.get(p, d), set: (p, v) => this.set(p, v), press: (b) => this.press(b),
      get readouts() { return self.readouts; },
      get powered() { return self.powered; }, get avPowered() { return self.avPowered; }, get panelLight() { return self.panelLight; },
      addControl: (spec) => this.addControl(spec),
      stepper: (fn, px) => this.stepper(fn, px),
      knobControl: (parent, lx, ly, r, { label, step }) => this.addControl({
        pos: [parent.position.x + lx, parent.position.y + ly, PZ + 0.007], size: [r * 2.2, r * 2.2, 0.016], cursor: 'ew-resize', label,
        ...this.stepper((s, fast) => step(s, fast)),
      }),
      dualKnob: (pos, rO, innerFrac, { label, step }) => {
        const inner = (loc) => !!loc && Math.hypot(loc.x, loc.y) < innerFrac / 2.2;
        return this.addControl({
          pos, size: [rO * 2.2, rO * 2.2, 0.016], cursor: 'ew-resize',
          label: (loc) => label(inner(loc)),
          ...this.stepper((s, fast, loc) => step(inner(loc), s), 9),
        });
      },
    };
  }

  // click left/right half (−/+), wheel, drag → discrete steps
  stepper(fn, pxPerStep = 10) {
    let acc = 0;
    return {
      click: (loc, e) => fn(loc && loc.x < 0 ? -1 : 1, !!e?.shiftKey, loc),
      wheel: (s, loc, e) => fn(s, !!e?.shiftKey, loc),
      drag: (dx, dy, loc, e) => {
        acc += dx - dy;
        while (acc >= pxPerStep) { acc -= pxPerStep; fn(1, !!e?.shiftKey, loc); }
        while (acc <= -pxPerStep) { acc += pxPerStep; fn(-1, !!e?.shiftKey, loc); }
      },
      down: () => (acc = 0),
    };
  }

  addControl(spec) {
    const m = new THREE.Mesh(this._hitGeo || (this._hitGeo = new THREE.BoxGeometry(1, 1, 1)), this.mats.hit);
    m.position.set(...spec.pos);
    m.scale.set(...spec.size);
    if (spec.rot) m.rotation.set(...spec.rot);
    m.userData.ctl = spec;
    this.group.add(m);
    this.hits.push(m);
    return m;
  }

  // ---------- panel canvas ----------
  _drawPanel(cv) {
    const g = cv.getContext('2d'), W = cv.width, H = cv.height;
    const sx = W / (PANEL.x1 - PANEL.x0), sy = H / (PANEL.y1 - PANEL.y0);
    const X = (x) => (x - PANEL.x0) * sx, Y = (y) => (PANEL.y1 - y) * sy, S = (m) => m * sx;
    void sy;
    // outline following the cabin section at the panel station
    const p = new THREE.Vector3();
    const half = [];
    for (let i = 0; i <= 64; i++) { fusPoint(PZ + 0.005, (i / 64) * Math.PI, p, 0.034); half.push([p.x, p.y]); }
    const hwAt = (y) => {
      let best = 0;
      for (let i = 0; i < half.length - 1; i++) {
        const [x0, y0] = half[i], [x1, y1] = half[i + 1];
        if ((y0 - y) * (y1 - y) <= 0 && y0 !== y1) best = Math.max(best, lerp(x0, x1, (y - y0) / (y1 - y0)));
      }
      return best;
    };
    this._hwAt = hwAt;
    g.beginPath();
    const yb = -0.075;
    const pts = [];
    for (let y = yb; y <= PANEL.y1 + 1e-6; y += 0.01) pts.push([Math.min(0.535, hwAt(y) - 0.004), y]);
    pts.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y))));
    for (let i = pts.length - 1; i >= 0; i--) g.lineTo(X(-pts[i][0]), Y(pts[i][1]));
    g.closePath();
    g.fillStyle = '#2a2b2e';
    g.fill();
    g.save();
    g.clip();
    // fine texture + ambient occlusion under the glareshield
    const img = g.getImageData(0, 0, W, H), d = img.data;
    for (let i = 0; i < d.length; i += 4) { if (!d[i + 3]) continue; const n = (Math.random() - 0.5) * 7; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
    g.putImageData(img, 0, 0);
    const ao = g.createLinearGradient(0, 0, 0, Y(0.25));
    ao.addColorStop(0, 'rgba(0,0,0,0.55)'); ao.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = ao; g.fillRect(0, 0, W, Y(0.25));
    const ao2 = g.createLinearGradient(0, Y(-0.02), 0, H);
    ao2.addColorStop(0, 'rgba(0,0,0,0)'); ao2.addColorStop(1, 'rgba(0,0,0,0.35)');
    g.fillStyle = ao2; g.fillRect(0, Y(-0.02), W, H - Y(-0.02));
    // lower sub-panel split line
    g.fillStyle = 'rgba(255,255,255,0.03)'; g.fillRect(0, Y(0.075), W, Y(-0.08) - Y(0.075));
    g.strokeStyle = 'rgba(0,0,0,0.6)'; g.lineWidth = S(0.0015);
    g.beginPath(); g.moveTo(0, Y(0.075)); g.lineTo(W, Y(0.075)); g.stroke();
    // instrument mounting flanges + screws
    const flange = (x, y, r) => {
      const h = r + 0.006;
      g.fillStyle = '#1d1e20';
      g.beginPath();
      if (g.roundRect) g.roundRect(X(x - h), Y(y + h), S(2 * h), S(2 * h), S(0.006)); else g.rect(X(x - h), Y(y + h), S(2 * h), S(2 * h));
      g.fill();
      g.fillStyle = '#8a8c90';
      for (const [a, b] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) { g.beginPath(); g.arc(X(x + a * (h - 0.004)), Y(y + b * (h - 0.004)), S(0.0016), 0, Math.PI * 2); g.fill(); }
    };
    for (const k of ['asi', 'ai', 'alt', 'tc', 'dg', 'vsi', 'vor1', 'vor2', 'adf', 'tach', 'blank']) flange(...LAYOUT[k], GAUGE_R);
    flange(...LAYOUT.clock, CLOCK_R);
    // labels
    const L = (t, x, y, size = 0.0055, col = '#e4e4e0', align = 'center', weight = 'bold') => F.text(g, t, X(x), Y(y), S(size), col, weight, F.NARROW, align);
    L('VOR 1', -0.085, 0.352, 0.005); L('VOR 2', -0.085, 0.252, 0.005); L('ADF', -0.085, 0.152, 0.005);
    // switch panel
    const sw1 = SWITCHES[SWITCHES.length - 2][0];
    L('LIGHTS', (SWITCHES[1][0] + sw1) / 2, 0.052, 0.005);
    g.strokeStyle = '#d8d8d4'; g.lineWidth = S(0.0007);
    g.beginPath(); g.moveTo(X(SWITCHES[1][0] - 0.01), Y(0.046)); g.lineTo(X(SWITCHES[1][0] - 0.01), Y(0.049)); g.lineTo(X(sw1 + 0.01), Y(0.049)); g.lineTo(X(sw1 + 0.01), Y(0.046)); g.stroke();
    for (const [x, , label] of SWITCHES) label.split(' ').forEach((w, i) => L(w, x, -0.002 - i * 0.0065, 0.0045));
    L('MASTER', POS.master[0], 0.052, 0.005); L('ALT', POS.master[0] - 0.0085, 0.043, 0.004); L('BAT', POS.master[0] + 0.0085, 0.043, 0.004);
    L('AVIONICS', POS.avionics[0], 0.052, 0.005); L('BUS 1', POS.avionics[0] - 0.009, 0.043, 0.0035); L('BUS 2', POS.avionics[0] + 0.009, 0.043, 0.0035);
    // key switch ring
    const [kx, ky] = POS.key;
    g.fillStyle = '#18191b'; g.beginPath(); g.arc(X(kx), Y(ky), S(0.017), 0, Math.PI * 2); g.fill();
    MAGS.forEach((m, i) => { const a = (-90 + i * 45) * DEG; L(m, kx + Math.sin(a) * 0.026, ky + Math.cos(a) * 0.026, 0.0042); });
    // circuit breakers
    const cbs = ['FLAP', 'INST', 'AV FAN', 'TURN CO', 'COM 1', 'NAV 1', 'COM 2', 'NAV 2', 'XPDR', 'A/P', 'ADF', 'ALT FLD', 'LAND', 'TAXI', 'NAV LT', 'STROBE', 'BCN', 'PITOT'];
    const amps = [5, 5, 2, 5, 5, 2, 5, 2, 2, 5, 3, 5, 15, 10, 5, 5, 5, 10];
    cbs.forEach((n, i) => {
      const x = -0.5 + i * 0.0215, y = -0.045;
      g.fillStyle = '#0d0d0e'; g.beginPath(); g.arc(X(x), Y(y), S(0.0052), 0, Math.PI * 2); g.fill();
      g.fillStyle = '#dcdcdc'; g.beginPath(); g.arc(X(x), Y(y), S(0.0034), 0, Math.PI * 2); g.fill();
      L(n, x, y + 0.0095, 0.0032, '#cfcfcb');
      L(String(amps[i]), x, y - 0.0088, 0.0032, '#bbb');
    });
    // throttle / mixture / flaps / dimmer
    L('THROTTLE', POS.throttle[0], POS.throttle[1] - 0.023, 0.0048);
    L('PUSH OPEN', POS.throttle[0], POS.throttle[1] - 0.03, 0.0034, '#bbb');
    L('MIXTURE', POS.mixture[0], POS.mixture[1] - 0.023, 0.0048, '#e05050');
    L('RICH', POS.mixture[0], POS.mixture[1] - 0.03, 0.0034, '#bbb');
    L('FRICTION LOCK', (POS.throttle[0] + POS.mixture[0]) / 2, POS.throttle[1] - 0.04, 0.003, '#999');
    L('PANEL LT', POS.dimmer[0], POS.dimmer[1] - 0.019, 0.0042);
    L('BRT', POS.dimmer[0] + 0.016, POS.dimmer[1] + 0.006, 0.003, '#bbb');
    const [fx, fy] = POS.flap;
    g.fillStyle = '#0b0b0c'; g.fillRect(X(fx - 0.004), Y(fy + 0.085), S(0.008), S(0.09));
    L('FLAP', fx, fy + 0.098, 0.005);
    ['0°', '10°', '20°', 'FULL'].forEach((t, i) => {
      const y = fy + 0.075 - i * 0.025;
      L(t, fx + 0.017, y, 0.0042, '#e4e4e0', 'left');
      g.fillStyle = '#d8d8d4'; g.fillRect(X(fx + 0.006), Y(y) - S(0.0004), S(0.009), S(0.0008));
    });
    // flap position indicator scale (left of lever)
    g.fillStyle = '#0b0b0c'; g.fillRect(X(fx - 0.03), Y(fy + 0.085), S(0.012), S(0.09));
    ['0', '10', '20', '30'].forEach((t, i) => L(t, fx - 0.024, fy + 0.075 - i * 0.025, 0.0036, '#ddd'));
    L('PARK BRAKE', POS.parking[0], -0.066, 0.0042);
    // placards
    L('MANEUVERING SPEED  105 KIAS', 0.35, 0.385, 0.0042, '#e4e4e0');
    L('THIS AIRPLANE MUST BE OPERATED AS A NORMAL OR UTILITY', 0.35, 0.37, 0.0032, '#bdbdb8');
    L('CATEGORY AIRPLANE IN COMPLIANCE WITH THE OPERATING LIMITATIONS', 0.35, 0.362, 0.0032, '#bdbdb8');
    L('NO INTENTIONAL SPINS', 0.35, 0.352, 0.0034, '#bdbdb8');
    L('SMOKING PROHIBITED', 0.43, 0.06, 0.004, '#bdbdb8');
    // right panel: glove box, hour meter, ELT, cabin air/heat, fuel placard
    g.strokeStyle = 'rgba(0,0,0,0.75)'; g.lineWidth = S(0.0016);
    g.strokeRect(X(0.24), Y(0.04), S(0.24), S(0.11));
    g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(X(0.24), Y(0.04), S(0.24), S(0.11));
    g.fillStyle = '#9a9a9a'; g.fillRect(X(0.35), Y(0.035), S(0.02), S(0.006));
    g.fillStyle = '#0a0a0a'; g.fillRect(X(0.3), Y(0.25), S(0.04), S(0.016));
    F.seg7(g, '01234', X(0.302), Y(0.247), S(0.011), '#e8e8e8');
    L('HOURS', 0.32, 0.225, 0.0038);
    L('ELT', 0.42, 0.25, 0.0045);
    g.fillStyle = '#c8241c'; g.fillRect(X(0.414), Y(0.24), S(0.012), S(0.008));
    L('ARM', 0.42, 0.226, 0.0032, '#bbb');
    L('CABIN HT', 0.31, -0.035, 0.0042); L('CABIN AIR', 0.39, -0.035, 0.0042);
    L('FUEL CAPACITY 56 GAL  USABLE 53 GAL', 0.36, 0.165, 0.0036, '#cfcfcb');
    L('USE 100LL / 100 MIN GRADE AVIATION GASOLINE', 0.36, 0.156, 0.0032, '#bdbdb8');
    g.restore();
    // holes for gauges (alpha cut)
    g.save();
    g.globalCompositeOperation = 'destination-out';
    for (const k of ['asi', 'ai', 'alt', 'tc', 'dg', 'vsi', 'vor1', 'vor2', 'adf', 'tach', 'blank']) { const [x, y] = LAYOUT[k]; g.beginPath(); g.arc(X(x), Y(y), S(GAUGE_R + 0.0022), 0, Math.PI * 2); g.fill(); }
    { const [x, y] = LAYOUT.clock; g.beginPath(); g.arc(X(x), Y(y), S(CLOCK_R + 0.0022), 0, Math.PI * 2); g.fill(); }
    { const [x0, y0, x1, y1] = LAYOUT.cluster; g.fillRect(X(x0), Y(y1), S(x1 - x0), S(y1 - y0)); }
    g.restore();
  }

  // ---------- glareshield, pedestal, floor, compass ----------
  _buildStructure() {
    const M = this.mats, g = this.group;
    // glareshield: extruded profile (z, y) along x
    const sh = new THREE.Shape();
    sh.moveTo(-0.958, 0.393);
    sh.quadraticCurveTo(-0.944, 0.404, -0.954, 0.422);
    sh.lineTo(-1.13, 0.412);
    sh.lineTo(-1.13, 0.39);
    sh.closePath();
    const width = 2 * Math.min(0.47, (this._hwAt?.(0.41) ?? 0.47) - 0.01);
    const eg = new THREE.ExtrudeGeometry(sh, { depth: width, bevelEnabled: false, curveSegments: 8 });
    const glareGeo = eg.index ? eg.toNonIndexed() : eg;
    {
      // shape x → body z, shape y → body y, extrude z → body x; the swap mirrors, so flip winding
      const p = glareGeo.attributes.position;
      for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getZ(i) - width / 2, p.getY(i), p.getX(i));
      for (let i = 0; i < p.count; i += 3) {
        const ax = p.getX(i + 1), ay = p.getY(i + 1), az = p.getZ(i + 1);
        p.setXYZ(i + 1, p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2));
        p.setXYZ(i + 2, ax, ay, az);
      }
      glareGeo.computeVertexNormals();
    }
    const glare = new THREE.Mesh(glareGeo, M.glare);
    glare.castShadow = glare.receiveShadow = true;
    const S = (m) => { m.userData.static = true; return m; };
    g.add(glare);
    // pedestal
    const ped = S(new THREE.Mesh(new RoundedBoxGeometry(0.13, 0.36, 0.1, 2, 0.01), M.greyPlastic));
    ped.position.set(0, -0.255, -0.93);
    ped.receiveShadow = true;
    g.add(ped);
    // pedestal face canvas (trim indicator labels, fuel shutoff placard)
    {
      const c = F.canvas(256, 512), x = c.getContext('2d');
      x.fillStyle = '#3c3c3e'; x.fillRect(0, 0, 256, 512);
      const T = (t, px, py, s, col = '#e8e8e4') => F.text(x, t, px, py, s, col, 'bold', F.NARROW);
      T('NOSE', 40, 150, 18); T('DN', 40, 170, 18);
      T('NOSE', 40, 350, 18); T('UP', 40, 370, 18);
      x.fillStyle = '#111'; x.fillRect(70, 160, 16, 200);
      x.fillStyle = '#e8e8e4'; x.fillRect(66, 262, 24, 4); T('T.O.', 110, 264, 15);
      T('FUEL', 196, 420, 18, '#e05050'); T('SHUTOFF', 196, 440, 15, '#e05050'); T('PUSH ON', 196, 475, 14, '#ccc');
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
      const m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 }); this.setup(m);
      const face = new THREE.Mesh(new THREE.PlaneGeometry(0.13, 0.26), m);
      face.position.set(0, -0.245, -0.8795);
      g.add(face);
      this.anim.trimPtr = new THREE.Mesh(new THREE.BoxGeometry(0.009, 0.0025, 0.002), M.whiteKnob);
      this.anim.trimPtr.position.set(-0.0465, -0.245, -0.878);
      g.add(this.anim.trimPtr);
    }
    // floor / carpet
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 3.2).rotateX(-Math.PI / 2), M.carpet);
    floor.position.set(0, -0.42, 0.45);
    floor.receiveShadow = true;
    g.add(floor);
    const ramp = S(new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.25).rotateX(-Math.PI / 2 + 0.6), M.carpet));
    ramp.position.set(0, -0.37, -1.08);
    g.add(ramp);
    const fw = S(new THREE.Mesh(new THREE.PlaneGeometry(1.02, 0.32), M.blackPlastic));
    fw.position.set(0, -0.2, -1.13);
    g.add(fw);
    // overhead console with dome light, air vents, armrests, handles, visors
    const oh = S(new THREE.Mesh(new RoundedBoxGeometry(0.16, 0.03, 0.5, 2, 0.01), M.trimPanel));
    oh.position.set(0, 0.835, -0.15);
    g.add(oh);
    const dome = S(new THREE.Mesh(new THREE.CircleGeometry(0.02, 16).rotateX(Math.PI / 2), M.whiteKnob));
    dome.position.set(0, 0.818, -0.05);
    g.add(dome);
    for (const sx of [-1, 1]) {
      const v = S(new THREE.Mesh(new THREE.SphereGeometry(0.016, 12, 8), M.blackPlastic));
      v.position.set(sx * 0.4, 0.78, -0.5);
      g.add(v);
      const arm = S(new THREE.Mesh(new RoundedBoxGeometry(0.05, 0.04, 0.42, 2, 0.012), M.trimPanel));
      arm.position.set(sx * 0.5, 0.06, -0.2);
      g.add(arm);
      g.add(S(new THREE.Mesh(rod([sx * 0.505, 0.18, 0.05], [sx * 0.505, 0.18, 0.17], 0.008, 8), M.chrome)));
      const latch = S(new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.02, 0.05), M.blackPlastic));
      latch.position.set(sx * 0.5, 0.43, 0.0);
      g.add(latch);
      const vis = S(new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.15).rotateX(Math.PI / 2 - 0.12), M.visor));
      vis.position.set(sx * 0.27, 0.82, -0.46);
      g.add(vis);
    }
    // whiskey compass on top of the glareshield
    {
      const cg = new THREE.Group();
      cg.position.set(0.0, 0.441, -0.99);
      cg.scale.setScalar(0.75);
      const housing = new THREE.Mesh(new RoundedBoxGeometry(0.07, 0.05, 0.06, 2, 0.01), M.blackPlastic);
      cg.add(housing);
      const win = new THREE.Mesh(new THREE.PlaneGeometry(0.046, 0.026), M.gaugeGlass);
      win.position.set(0, 0.002, 0.0305);
      cg.add(win);
      const c = F.canvas(512, 64), x = c.getContext('2d');
      x.fillStyle = '#efece2'; x.fillRect(0, 0, 512, 64);
      for (let h = 0; h < 360; h += 5) {
        const px = (1 - h / 360) * 512;
        x.fillStyle = '#111'; x.fillRect(px - 1, 0, 2, h % 10 ? 10 : 18);
        if (h % 30 === 0) F.text(x, ({ 0: 'N', 90: 'E', 180: 'S', 270: 'W' })[h] || String(h / 10), px, 42, 22, '#111', 'bold');
      }
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
      const cm = new THREE.MeshStandardMaterial({ map: t, roughness: 0.6, emissiveMap: t, emissive: 0 });
      this.setup(cm); this.backlit.push(cm); cm.userData.backlit = 0.6;
      // card window: cut a slot in the housing front by placing the card proud of it
      const card = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.018, 40, 1, true), cm);
      card.position.set(0, 0.002, 0.012);
      cg.add(card);
      const lub = new THREE.Mesh(new THREE.BoxGeometry(0.0012, 0.024, 0.001), M.redKnob);
      lub.position.set(0, 0.002, 0.0345);
      cg.add(lub);
      const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, 0.03), M.blackPlastic);
      bracket.position.set(0, -0.03, -0.01);
      cg.add(bracket);
      g.add(cg);
      this.anim.compass = card;
    }
  }

  // ---------- switches, key, dimmer ----------
  _buildSwitches() {
    const M = this.mats, g = this.group;
    this.rockers = [];
    const rocker = (x, y, path, label, mat = M.rocker, w = 0.0105) => {
      const piv = new THREE.Group();
      piv.position.set(x, y, PZ);
      const bezel = new THREE.Mesh(new THREE.BoxGeometry(w + 0.004, 0.024, 0.003).translate(0, 0, 0.0015), M.blackPlastic);
      bezel.userData.static = true;
      const rk = new THREE.Mesh(new RoundedBoxGeometry(w, 0.02, 0.008, 1, 0.002), mat);
      rk.position.z = 0.004;
      const inner = new THREE.Group();
      inner.add(rk);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(w * 0.7, 0.0018, 0.0005), M.whiteKnob);
      bar.position.set(0, 0.0065, 0.0081);
      inner.add(bar);
      piv.add(bezel, inner);
      g.add(piv);
      this.rockers.push({ inner, path });
      this.addControl({
        pos: [x, y, PZ + 0.006], size: [w + 0.003, 0.026, 0.014], cursor: 'pointer',
        label: () => `${label} ${this.get(path, false) ? 'ON' : 'OFF'}`,
        click: () => this._toggleSwitch(path),
      });
    };
    for (const [x, path, label] of SWITCHES) rocker(x, SWITCH_Y, path, label);
    const [mx, my] = POS.master;
    rocker(mx - 0.0062, my, 'electrical.alternator', 'Master ALT', M.rockerRed, 0.0115);
    rocker(mx + 0.0062, my, 'electrical.battery', 'Master BAT', M.rockerRed, 0.0115);
    const [vx, vy] = POS.avionics;
    rocker(vx - 0.0062, vy, 'electrical.avionics', 'Avionics BUS 1', M.rocker, 0.0115);
    rocker(vx + 0.0062, vy, 'electrical.avionics', 'Avionics BUS 2', M.rocker, 0.0115);
    // ignition key
    {
      const [kx, ky] = POS.key;
      const kg = new THREE.Group();
      kg.position.set(kx, ky, PZ);
      const barrel = (m => (m.userData.static = true, m))(new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.01, 0.008, 20).rotateX(Math.PI / 2).translate(0, 0, 0.004), M.chrome));
      const key = new THREE.Group();
      const head = new THREE.Mesh(new RoundedBoxGeometry(0.012, 0.022, 0.003, 1, 0.0012), M.blackPlastic);
      head.position.set(0, 0.0, 0.02);
      const shank = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.0012, 0.012), M.chrome);
      shank.position.set(0, 0, 0.011);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.008, 0.0012, 6, 16), M.chrome);
      ring.position.set(0, -0.017, 0.022);
      ring.rotation.y = 0.5;
      key.add(head, shank, ring);
      kg.add(barrel, key);
      g.add(kg);
      this.anim.key = key;
      this.addControl({
        pos: [kx, ky, PZ + 0.012], size: [0.03, 0.03, 0.026], cursor: 'ew-resize',
        label: () => `Ignition ${MAGS[this.get('engine.magnetos', 0)] ?? '?'} (click L/R, drag or wheel; START is spring-loaded)`,
        ...this._magStepper(),
      });
    }
    // panel light dimmer
    {
      const [dx, dy] = POS.dimmer;
      const k = new THREE.Mesh(new THREE.CylinderGeometry(0.0075, 0.008, 0.012, 20).rotateX(Math.PI / 2).translate(0, 0, 0.006), M.knob);
      k.position.set(dx, dy, PZ);
      g.add(k);
      this.anim.dimmer = k;
      this.addControl({
        pos: [dx, dy, PZ + 0.007], size: [0.019, 0.019, 0.016], cursor: 'ew-resize',
        label: () => `Panel lights ${Math.round(this.get('lights.panel', 0) * 100)}%`,
        ...this.stepper((s) => this.set('lights.panel', Math.round(clamp(this.get('lights.panel', 0) + s * 0.1, 0, 1) * 10) / 10), 8),
      });
    }
    // cabin heat / air knobs (cosmetic but clickable)
    this._cabin = { heat: 0, air: 0 };
    for (const [x, key, name] of [[0.31, 'heat', 'Cabin heat'], [0.39, 'air', 'Cabin air']]) {
      const k = new THREE.Group();
      k.position.set(x, -0.022, PZ);
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.04).rotateX(Math.PI / 2).translate(0, 0, -0.01), M.chrome);
      const knob = new THREE.Mesh(new RoundedBoxGeometry(0.022, 0.012, 0.01, 1, 0.003).translate(0, 0, 0.012), M.blackPlastic);
      k.add(shaft, knob);
      g.add(k);
      this.addControl({
        pos: [x, -0.022, PZ + 0.014], size: [0.026, 0.016, 0.022], cursor: 'pointer',
        label: () => `${name} ${this._cabin[key] ? 'PULLED' : 'IN'}`,
        click: () => { this._cabin[key] = 1 - this._cabin[key]; k.position.z = PZ + this._cabin[key] * 0.03; },
      });
    }
  }

  _toggleSwitch(path) {
    const v = !this.get(path, false);
    // split master interlock: ALT on also turns BAT on; BAT off also turns ALT off
    if (path === 'electrical.alternator' && v && !this.get('electrical.battery', false)) this.set('electrical.battery', true);
    if (path === 'electrical.battery' && !v && this.get('electrical.alternator', false)) this.set('electrical.alternator', false);
    this.set(path, v);
  }

  _magStepper() {
    let acc = 0;
    const go = (s) => {
      const cur = this.get('engine.magnetos', 0);
      const n = clamp(cur + s, 0, 4);
      if (n !== cur) this.set('engine.magnetos', n);
    };
    let starting = false;
    return {
      // pressing the right half while on BOTH engages START for as long as the button is held
      down: (loc) => {
        acc = 0;
        starting = false;
        if (loc && loc.x > 0 && this.get('engine.magnetos', 0) === 3) { this.set('engine.magnetos', 4); starting = true; }
      },
      click: (loc) => { if (!starting) go(loc && loc.x < 0 ? -1 : 1); },
      wheel: (s) => { if (this.get('engine.magnetos', 0) + s <= 3) go(s); },
      drag: (dx, dy) => { acc += dx - dy; while (acc > 14) { acc -= 14; go(1); } while (acc < -14) { acc += 14; go(-1); } },
      up: () => { starting = false; if (this.get('engine.magnetos', 0) === 4) this.set('engine.magnetos', 3); },
    };
  }

  // ---------- throttle, mixture, flaps, trim, parking brake, fuel ----------
  _buildLevers() {
    const M = this.mats, g = this.group, fm = this.fm;
    const pushPull = (x, y, knobGeo, mat, name, getV, setV) => {
      const grp = new THREE.Group();
      grp.position.set(x, y, PZ);
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0035, 0.12).rotateX(Math.PI / 2).translate(0, 0, -0.04), M.chrome);
      const knob = new THREE.Mesh(knobGeo, mat);
      grp.add(shaft, knob);
      g.add(grp);
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.009, 0.004, 16).rotateX(Math.PI / 2).translate(0, 0, 0.002), M.blackPlastic);
      collar.userData.static = true;
      collar.position.set(x, y, PZ);
      g.add(collar);
      this.addControl({
        pos: [x, y, PZ + 0.045], size: [0.034, 0.034, 0.09], cursor: 'ns-resize',
        label: () => `${name} ${Math.round(getV() * 100)}%`,
        drag: (dx, dy) => setV(clamp(getV() - dy / 220, 0, 1)),
        wheel: (s) => setV(clamp(getV() + s * 0.05, 0, 1)),
        click: (loc) => setV(clamp(getV() + (loc && loc.y > 0 ? 0.1 : -0.1), 0, 1)),
      });
      return grp;
    };
    const tk = new THREE.CylinderGeometry(0.0135, 0.0125, 0.02, 24).rotateX(Math.PI / 2).translate(0, 0, 0.012);
    this.anim.throttle = pushPull(...POS.throttle, tk, M.blackPlastic, 'Throttle',
      () => fm?.controls?.throttle ?? this.get('engine.throttle', 0),
      (v) => { if (fm?.controls) fm.controls.throttle = v; this.set('engine.throttle', v); });
    const mk = merge([
      new THREE.CylinderGeometry(0.011, 0.011, 0.014, 24).rotateX(Math.PI / 2).translate(0, 0, 0.012),
      ...Array.from({ length: 12 }, (_, i) => xf(new THREE.BoxGeometry(0.0022, 0.0022, 0.014), [Math.cos((i / 12) * Math.PI * 2) * 0.011, Math.sin((i / 12) * Math.PI * 2) * 0.011, 0.012])),
    ]);
    this.anim.mixture = pushPull(...POS.mixture, mk, M.redKnob, 'Mixture', () => this.get('engine.mixture', 0), (v) => this.set('engine.mixture', v));
    const fl = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.012, 16).rotateX(Math.PI / 2).translate(0, 0, 0.006), M.knob);
    fl.userData.static = true;
    fl.position.set((POS.throttle[0] + POS.mixture[0]) / 2, POS.throttle[1] - 0.012, PZ);
    g.add(fl);

    // flap lever
    {
      const [fx, fy] = POS.flap;
      const lever = new THREE.Group();
      const handle = new THREE.Mesh(new RoundedBoxGeometry(0.03, 0.012, 0.016, 2, 0.004), M.whiteKnob);
      handle.position.set(0, 0, 0.028);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.004, 0.026).translate(0, 0, 0.012), M.chrome);
      lever.add(handle, arm);
      lever.position.set(fx, fy, PZ);
      g.add(lever);
      this.anim.flapLever = lever;
      this.anim.flapLeverY = (f) => fy + 0.075 - f * 0.075;
      const ptr = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.0018, 0.002), M.needle);
      ptr.position.set(fx - 0.024 - 0.006, fy, PZ + 0.001);
      g.add(ptr);
      this.anim.flapPtr = ptr;
      let acc = 0;
      const idx = () => { const c = fm?.controls?.flaps ?? 0; let b = 0; FLAP_NOTCHES.forEach((n, i) => { if (Math.abs(n - c) < Math.abs(FLAP_NOTCHES[b] - c)) b = i; }); return b; };
      const setIdx = (i) => { if (fm?.controls) fm.controls.flaps = FLAP_NOTCHES[clamp(i, 0, 3)]; };
      this.addControl({
        pos: [fx, fy + 0.0375, PZ + 0.022], size: [0.036, 0.1, 0.04], cursor: 'ns-resize',
        label: () => `Flaps ${['UP', '10°', '20°', 'FULL'][idx()]}${fm ? ` (actual ${Math.round((fm.flap || 0) * 30)}°)` : ''}`,
        down: () => (acc = 0),
        drag: (dx, dy) => { acc += dy; while (acc > 18) { acc -= 18; setIdx(idx() + 1); } while (acc < -18) { acc += 18; setIdx(idx() - 1); } },
        wheel: (s) => setIdx(idx() - s),
        click: (loc) => setIdx(idx() + (loc && loc.y > 0 ? -1 : 1)),
      });
    }
    // elevator trim wheel (pedestal)
    {
      const [tx, ty, tz] = POS.trim;
      const wheel = new THREE.Group();
      wheel.position.set(tx, ty, tz);
      const c = F.canvas(256, 32), x = c.getContext('2d');
      x.fillStyle = '#1a1a1b'; x.fillRect(0, 0, 256, 32);
      for (let i = 0; i < 256; i += 8) { x.fillStyle = '#2c2c2e'; x.fillRect(i, 0, 3, 32); }
      x.fillStyle = '#e8e8e4'; x.fillRect(0, 0, 6, 32);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
      const wm = new THREE.MeshStandardMaterial({ map: t, roughness: 0.7 }); this.setup(wm);
      const wg = new THREE.CylinderGeometry(0.07, 0.07, 0.022, 48, 1, false);
      wg.rotateZ(Math.PI / 2);
      wheel.add(new THREE.Mesh(wg, [wm, M.blackPlastic, M.blackPlastic]));
      g.add(wheel);
      this.anim.trimWheel = wheel;
      const getT = () => fm?.controls?.trim ?? 0;
      const setT = (v) => { if (fm?.controls) fm.controls.trim = clamp(v, -1, 1); };
      this.addControl({
        pos: [tx, ty, tz + 0.06], size: [0.03, 0.14, 0.04], cursor: 'ns-resize',
        label: () => { const v = getT(); return `Elevator trim ${Math.abs(v) < 0.02 ? 'neutral' : `${Math.round(Math.abs(v) * 100)}% nose ${v > 0 ? 'up' : 'down'}`}`; },
        drag: (dx, dy) => setT(getT() + dy / 600),
        wheel: (s) => setT(getT() - s * 0.02),
        click: (loc) => setT(getT() + (loc && loc.y > 0 ? -0.02 : 0.02)),
      });
    }
    // parking brake T-handle
    {
      const [px, py] = POS.parking;
      const h = new THREE.Group();
      h.position.set(px, py, PZ + 0.01);
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.08).rotateX(Math.PI / 2).translate(0, 0, -0.03), M.chrome);
      const tbar = new THREE.Mesh(new RoundedBoxGeometry(0.05, 0.012, 0.01, 1, 0.004).translate(0, 0, 0.012), M.blackPlastic);
      h.add(shaft, tbar);
      g.add(h);
      this.anim.parking = h;
      this.addControl({
        pos: [px, py, PZ + 0.03], size: [0.06, 0.022, 0.05], cursor: 'pointer',
        label: () => `Parking brake ${fm?.controls?.parkingBrake ? 'SET' : 'released'}`,
        click: () => { if (fm?.controls) fm.controls.parkingBrake = !fm.controls.parkingBrake; },
      });
    }
    // fuel selector (floor, angled plate)
    {
      const [sx, sy, sz] = POS.selector;
      const plate = new THREE.Group();
      plate.position.set(sx, sy, sz);
      plate.rotation.x = -1.0;
      const c = F.canvas(256, 256), x = c.getContext('2d');
      x.fillStyle = '#2f3032'; x.fillRect(0, 0, 256, 256);
      x.strokeStyle = '#ccc'; x.lineWidth = 3; x.beginPath(); x.arc(128, 140, 92, Math.PI, 0); x.stroke();
      F.text(x, 'FUEL SELECTOR', 128, 236, 20, '#e8e8e4', 'bold', F.NARROW);
      F.text(x, 'LEFT', 34, 120, 22, '#e8e8e4', 'bold', F.NARROW); F.text(x, '24 GAL', 34, 145, 15, '#bbb', 'normal', F.NARROW);
      F.text(x, 'BOTH', 128, 30, 24, '#e8e8e4', 'bold', F.NARROW); F.text(x, '48 GAL', 128, 54, 15, '#bbb', 'normal', F.NARROW);
      F.text(x, 'RIGHT', 222, 120, 22, '#e8e8e4', 'bold', F.NARROW); F.text(x, '24 GAL', 222, 145, 15, '#bbb', 'normal', F.NARROW);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
      const pm = new THREE.MeshStandardMaterial({ map: t, roughness: 0.75 }); this.setup(pm);
      plate.add(new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.11), pm));
      const handle = new THREE.Group();
      handle.position.set(0, -0.006, 0.0);
      const bar = new THREE.Mesh(new RoundedBoxGeometry(0.014, 0.06, 0.016, 2, 0.004).translate(0, 0.012, 0.008), M.blackPlastic);
      const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.006, 0.012, 3).translate(0, 0.045, 0.017), M.whiteKnob);
      handle.add(bar, arrow);
      plate.add(handle);
      g.add(plate);
      this.anim.selector = handle;
      const opts = ['LEFT', 'BOTH', 'RIGHT'];
      this.addControl({
        pos: [sx, sy + 0.01, sz], size: [0.1, 0.05, 0.1], cursor: 'ew-resize',
        label: () => `Fuel selector ${this.get('fuel.selector', 'BOTH')}`,
        ...this.stepper((s) => this.set('fuel.selector', opts[clamp(opts.indexOf(this.get('fuel.selector', 'BOTH')) + s, 0, 2)]), 16),
      });
    }
    // fuel shutoff (red push-pull on the pedestal)
    {
      const [x, y] = POS.shutoff;
      const k = new THREE.Group();
      k.position.set(x, y, -0.88);
      k.add(new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.03).rotateX(Math.PI / 2).translate(0, 0, -0.005), M.chrome));
      k.add(new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.012, 16).rotateX(Math.PI / 2).translate(0, 0, 0.012), M.redKnob));
      g.add(k);
      this.anim.shutoff = k;
      this.addControl({
        pos: [x, y, -0.865], size: [0.024, 0.024, 0.03], cursor: 'pointer',
        label: () => `Fuel shutoff valve ${this.get('fuel.shutoff', true) ? 'ON (pushed in)' : 'OFF (pulled)'}`,
        click: () => this.toggle('fuel.shutoff'),
      });
    }
  }

  // ---------- yokes & rudder pedals ----------
  _buildYokesPedals() {
    const M = this.mats, g = this.group;
    this.anim.yokes = [];
    for (const sx of [-1, 1]) {
      const x = sx * 0.27;
      const col = new THREE.Group(); // translates fore/aft with pitch
      col.position.set(x, 0.075, -0.7);
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0115, 0.0115, 0.4).rotateX(Math.PI / 2).translate(0, 0, -0.2), M.yokeShaft);
      col.add(shaft);
      const wheel = new THREE.Group(); // rotates with roll
      col.add(wheel);
      const half = [[0.0, 0.0, 0.0], [0.05, -0.012, 0.006], [0.1, -0.006, 0.012], [0.128, 0.028, 0.014], [0.132, 0.068, 0.01], [0.118, 0.095, 0.004]];
      const parts = [];
      for (const s of [-1, 1]) parts.push(tube(half.map(([a, b, c]) => [s * a, b, c]), 0.0125, 24, 10));
      parts.push(new RoundedBoxGeometry(0.075, 0.05, 0.035, 2, 0.01).translate(0, 0.004, 0.006));
      const ym = new THREE.Mesh(merge(parts), M.yoke);
      ym.castShadow = true;
      wheel.add(ym);
      const emb = new THREE.Mesh(new THREE.CircleGeometry(0.014, 20), M.chrome);
      emb.position.set(0, 0.006, 0.0242);
      wheel.add(emb);
      const ptt = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.006, 0.006), M.redKnob);
      ptt.position.set(-0.122, 0.088, 0.016);
      wheel.add(ptt);
      g.add(col);
      this.anim.yokes.push({ col, wheel, z0: -0.7 });
      // click the yoke hub to hide/show the yokes (X-Plane style). Kept small and on the hub: a box along the
      // shaft would sit in front of the light switch row from the pilot's eye and steal its clicks.
      this.addControl({
        pos: [x, 0.079, -0.69], size: [0.08, 0.055, 0.04], cursor: 'pointer',
        label: () => `${this.yokesVisible ? 'Hide' : 'Show'} yokes`,
        click: () => { this.yokesVisible = !this.yokesVisible; for (const y of this.anim.yokes) y.col.visible = this.yokesVisible; },
      });
    }
    // rudder pedals hanging from a pivot under the panel
    this.anim.pedals = [];
    for (const [x, side] of [[-0.36, -1], [-0.18, 1], [0.18, -1], [0.36, 1]]) {
      const p = new THREE.Group();
      p.position.set(x, -0.16, -1.07);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.16, 0.012).translate(0, -0.08, 0), M.chrome);
      const pad = new THREE.Mesh(new RoundedBoxGeometry(0.07, 0.1, 0.012, 1, 0.004), M.blackPlastic);
      pad.position.set(0, -0.17, 0.02);
      pad.rotation.x = -0.35;
      p.add(arm, pad);
      g.add(p);
      this.anim.pedals.push({ p, side });
    }
  }

  // ---------- window frames: A/B posts, windshield frame + centre strip, door sills ----------
  _buildFrames() {
    const g = this.group, M = this.mats;
    const P = new THREE.Vector3();
    const on = (z, t, inset) => { fusPoint(z, t, P, inset); return [P.x, P.y, P.z]; };
    const frame = (pts, r) => {
      const m = new THREE.Mesh(tube(pts, r, 24, 8), M.frame);
      m.userData.static = true;
      m.castShadow = true;
      g.add(m);
    };
    const zs = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
    for (const s of [-1, 1]) {
      // A-post: between windshield (|t| < 0.93) and door window (|t| > 1.0)
      frame(zs(-1.08, -0.47, 8).map((z) => on(z, s * 0.965, 0.045)), 0.017);
      // B-post between door and rear side window
      const tb = [];
      for (let i = 0; i <= 8; i++) { const t = 0.75 + (i / 8) * 0.95; const p = on(0.42, s * t, 0.045); if (p[1] > 0.37 && p[1] < 0.86) tb.push(p); }
      if (tb.length > 1) frame(tb, 0.03);
      // door upper frame (along the wing root) and window sill trim
      frame(zs(-0.55, 1.15, 10).map((z) => on(z, s * 1.02, 0.042)), 0.016);
      frame([[s * 0.51, 0.39, -0.76], [s * 0.51, 0.39, 0.38], [s * 0.5, 0.39, 1.1]], 0.014);
    }
    // windshield top frame (wing leading edge) and the centre strip
    frame(Array.from({ length: 13 }, (_, i) => on(-0.47, -0.95 + (i / 12) * 1.9, 0.045)), 0.022);
    frame(zs(-1.1, -0.47, 6).map((z) => on(z, 0, 0.03)), 0.008);
    // full-width lower panel kick boards on both sides (closes the gap between panel and doors)
    for (const s of [-1, 1]) {
      const k = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.5), M.trimPanel);
      k.position.set(s * 0.51, 0.0, -0.95);
      k.rotation.y = -s * Math.PI / 2;
      k.userData.static = true;
      g.add(k);
    }
  }

  // ---------- seats ----------
  _buildSeatsEtc() {
    const M = this.mats, g = this.group;
    const seat = (x, z, w = 0.44, back = 0.62) => {
      const s = new THREE.Group();
      const cush = new THREE.Mesh(new RoundedBoxGeometry(w, 0.1, 0.46, 3, 0.04), M.seat);
      cush.position.set(0, -0.2, 0);
      const bk = new THREE.Mesh(new RoundedBoxGeometry(w, back, 0.1, 3, 0.04), M.seatBack);
      bk.position.set(0, -0.2 + back / 2 + 0.02, 0.24);
      bk.rotation.x = -0.2;
      const head = new THREE.Mesh(new RoundedBoxGeometry(w * 0.5, 0.13, 0.08, 2, 0.03), M.seatBack);
      head.position.set(0, -0.2 + back + 0.1, 0.32);
      head.rotation.x = -0.2;
      const rail = new THREE.Mesh(new THREE.BoxGeometry(w * 0.8, 0.1, 0.4), M.blackPlastic);
      rail.userData.static = true;
      rail.position.set(0, -0.32, 0);
      s.add(cush, bk, head, rail);
      s.position.set(x, 0, z);
      for (const m of [cush, bk, head]) { m.castShadow = true; m.receiveShadow = true; }
      g.add(s);
      return s;
    };
    seat(-0.27, -0.17);
    seat(0.27, -0.17);
    seat(0, 0.72, 0.96, 0.62);
  }

  // ---------- per frame ----------
  update(dt, r) {
    this.readouts = r;
    const volts = r.volts ?? (this.get('electrical.battery', false) ? 24 : 0);
    this.powered = volts > 10;
    this.avPowered = this.powered && !!this.get('electrical.avionics', false);
    this.panelLight = this.powered ? clamp(this.get('lights.panel', 0), 0, 1) : 0;
    if (Math.abs(this.panelLight - this._lastBacklight) > 0.004) {
      this._lastBacklight = this.panelLight;
      const k = this.panelLight;
      for (const m of this.backlit) m.emissive.setRGB(1.0, 0.86, 0.66).multiplyScalar(k * 0.75 * (m.userData.backlit ?? 1));
      for (const m of [this.mats.needle, this.mats.needleYellow, this.mats.bug, this.mats.lubber]) m.emissive.setRGB(1.0, 0.86, 0.66).multiplyScalar(k * 0.6);
      this.flood.intensity = k * 0.35;
    }
    if (!this.inside && this.Q.level === 'low') return; // outside on low quality: skip gauge work
    this.instruments.update(dt, r);
    this.avionics.update(dt, r);
    const fm = this.fm, c = fm?.controls || {};
    for (const rk of this.rockers) rk.inner.rotation.x = this.get(rk.path, false) ? -0.22 : 0.22;
    const mag = this.get('engine.magnetos', 0);
    this.anim.key.rotation.z = -(-90 + mag * 45) * DEG;
    this.anim.dimmer.rotation.z = -this.get('lights.panel', 0) * 4.5;
    this.anim.throttle.position.z = PZ + (1 - (c.throttle ?? this.get('engine.throttle', 0))) * 0.065;
    this.anim.mixture.position.z = PZ + (1 - this.get('engine.mixture', 0)) * 0.065;
    this.anim.flapLever.position.y = this.anim.flapLeverY(c.flaps ?? 0);
    this.anim.flapPtr.position.y = this.anim.flapLeverY(fm?.flap ?? 0);
    const trim = c.trim ?? 0;
    this.anim.trimWheel.rotation.x = -trim * 9;
    this.anim.trimPtr.position.y = -0.245 - trim * 0.09;
    this.anim.parking.position.z = PZ + 0.01 + (c.parkingBrake ? 0.045 : 0);
    const sel = this.get('fuel.selector', 'BOTH');
    this.anim.selector.rotation.z = sel === 'LEFT' ? Math.PI / 2 : sel === 'RIGHT' ? -Math.PI / 2 : 0;
    this.anim.shutoff.position.z = -0.88 + (this.get('fuel.shutoff', true) ? 0 : 0.025);
    const pitch = clamp(c.pitch ?? 0, -1, 1), roll = clamp(c.roll ?? 0, -1, 1), yaw = clamp(c.yaw ?? 0, -1, 1);
    for (const y of this.anim.yokes) {
      y.col.position.z = y.z0 + pitch * 0.075;
      y.wheel.rotation.z = -roll * 50 * DEG;
    }
    const brake = clamp(c.brake ?? 0, 0, 1);
    for (const p of this.anim.pedals) p.p.rotation.x = p.side * yaw * 0.22 - brake * 0.08;
    // magnetic compass card follows the true heading (variation = 0) with some lag
    if (fm?.q) {
      const [qx, qy, qz, qw] = fm.q;
      const fx = -(2 * (qx * qz + qw * qy)), fz = -(1 - 2 * (qx * qx + qy * qy));
      const hdg = Math.atan2(fx, -fz);
      if (this._cmp == null) this._cmp = hdg;
      this._cmp += Math.atan2(Math.sin(hdg - this._cmp), Math.cos(hdg - this._cmp)) * Math.min(1, dt * 2);
      this.anim.compass.rotation.y = this._cmp;
    }
  }

  setInside(inside) { this.inside = inside; if (!inside) { this._setHover(null); this.drag = null; } }

  // ---------- checklist guide ----------
  // Pulse a yellow frame around the control whose tooltip label starts with `prefix` (e.g. 'BEACON', 'Master BAT').
  // Returns the control's world position (to turn the head toward it) or null.
  guide(prefix) {
    if (!this.guideBox) {
      this.guideBox = new THREE.LineSegments(this.highlight.geometry, new THREE.LineBasicMaterial({ color: 0xffd23f, transparent: true, depthTest: false }));
      this.guideBox.renderOrder = 21;
      this.group.add(this.guideBox);
      this._guideCache = new Map();
    }
    if (!prefix) { this.guideBox.visible = false; return null; }
    let m = this._guideCache.get(prefix);
    if (m === undefined) {
      m = this.hits.find((h) => {
        const c = h.userData.ctl, l = typeof c.label === 'function' ? c.label() : c.label || '';
        return l.startsWith(prefix);
      }) || null;
      this._guideCache.set(prefix, m);
    }
    if (!m) { this.guideBox.visible = false; return null; }
    this.guideBox.visible = true;
    this.guideBox.position.copy(m.position);
    this.guideBox.quaternion.copy(m.quaternion);
    const k = 1.25 + 0.25 * Math.sin(performance.now() / 160);
    this.guideBox.scale.copy(m.scale).multiplyScalar(k);
    this.guideBox.material.opacity = 0.65 + 0.35 * Math.sin(performance.now() / 160);
    return m.getWorldPosition(new THREE.Vector3());
  }

  // ---------- pointer ----------
  _pick(ray) {
    const hits = ray.intersectObjects(this.hits, false);
    if (!hits.length) return null;
    const h = hits[0];
    return { mesh: h.object, ctl: h.object.userData.ctl, local: h.object.worldToLocal(h.point.clone()) };
  }
  _setHover(h) {
    this.hover = h;
    if (!this.highlight) return;
    if (!h) { this.highlight.visible = false; return; }
    this.highlight.visible = true;
    this.highlight.position.copy(h.mesh.position);
    this.highlight.quaternion.copy(h.mesh.quaternion);
    this.highlight.scale.copy(h.mesh.scale);
  }
  pointer(type, raycaster, e = {}) {
    const none = { consumed: false, cursor: '', label: '' };
    if (!this.inside) return none;
    const lbl = (ctl, loc) => (typeof ctl.label === 'function' ? ctl.label(loc) : ctl.label || '');
    const res = (ctl, loc) => ({ consumed: true, cursor: ctl.cursor || 'pointer', label: lbl(ctl, loc) });
    if (type === 'move') {
      if (this.drag) {
        const d = this.drag;
        const dx = (e.clientX ?? d.x) - d.x, dy = (e.clientY ?? d.y) - d.y;
        d.x = e.clientX ?? d.x; d.y = e.clientY ?? d.y;
        d.moved += Math.abs(dx) + Math.abs(dy);
        if (d.moved > 3) d.ctl.drag?.(dx, dy, d.local, e);
        return res(d.ctl, d.local);
      }
      const h = this._pick(raycaster);
      if ((h?.mesh || null) !== (this.hover?.mesh || null)) this._setHover(h);
      if (!h) return none;
      return res(h.ctl, h.local);
    }
    if (type === 'down') {
      const h = this._pick(raycaster);
      if (!h) return none;
      this._setHover(h);
      this.drag = { ctl: h.ctl, local: h.local, x: e.clientX ?? 0, y: e.clientY ?? 0, moved: 0 };
      h.ctl.down?.(h.local, e);
      return res(h.ctl, h.local);
    }
    if (type === 'up') {
      const d = this.drag;
      if (!d) return none;
      this.drag = null;
      if (d.moved <= 3) d.ctl.click?.(d.local, e);
      d.ctl.up?.(d.local, e);
      return res(d.ctl, d.local);
    }
    if (type === 'wheel') {
      const h = this._pick(raycaster);
      if (!h) return none;
      // Shift+wheel arrives as a horizontal scroll (deltaY 0, deltaX set) in Chrome/Edge on Windows
      const d = e.deltaY || e.deltaX || 0;
      if (h.ctl.wheel && d) h.ctl.wheel(d < 0 ? 1 : -1, h.local, e);
      return res(h.ctl, h.local);
    }
    return none;
  }
}

const tick = () => new Promise((r) => setTimeout(r, 0));

// Knob texture: knurled dark sides, white index line (shows as a stripe on the side and a pointer line on the top cap)
function knobTexture(line = '#f2f2f2') {
  const c = F.canvas(128, 64), x = c.getContext('2d');
  x.fillStyle = '#1c1c1e'; x.fillRect(0, 0, 128, 64);
  for (let i = 0; i < 128; i += 4) { x.fillStyle = '#2a2a2d'; x.fillRect(i, 0, 2, 64); }
  x.fillStyle = line; x.fillRect(61, 0, 6, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
