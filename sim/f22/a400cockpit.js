// Airbus A400M flight deck, built in the body frame under the model's windscreen (the fuselage back faces are the
// lining; a400aircraft.js clears the skin behind the windows). Layout after the real aircraft (Airbus glass cockpit):
//   - main instrument panel: 8 portrait colour displays (per pilot PFD, ND, MFD; centre EWD over SD) + ISIS standby,
//     landing gear lever with three gear lights, autobrake, clock
//   - glareshield: AFS control panel (FCU: SPD / HDG / ALT / V/S windows with live digits, AP / A/THR keys), EFIS
//     control panels, MASTER WARNING / CAUTION + sidestick priority lights per side
//   - dual head-up display combiners
//   - side consoles: sidesticks, nose-wheel tillers, armrests, oxygen mask boxes
//   - centre pedestal: 2 keyboard / cursor control units, 4 throttle levers (power levers), ENG MASTER 1-4, flap and
//     speed-brake levers, parking brake, ramp control, radio panels
//   - overhead panel: ELEC (BAT, GEN, APU GEN), APU MASTER / START, ENG FIRE pushbuttons, fuel pumps, exterior lights
//   - two pilot seats, jump seat, rudder pedals, floor, aft bulkhead with the flight deck door
// Clickable: displays (page / ND range / SD page), BAT, APU, ENG MASTER 1-4, NAV + LAND lights, gear lever, flap
// lever info, parking brake, ramp, throttles (drag), MASTER WARN / CAUT (silence).
import * as THREE from 'three';
import { pitPx } from '../world/gfx.js';
import { Cockpit } from './cockpit.js';
import { panelTextures, panelMaterial, panelMesh, mats, toggleSwitch, knob, pushButton, rbox, guard, crinkleNormal } from './cockpitParts.js';
import { A400Mfd, A400PAGES } from './a400mfd.js';
import { microSurface } from '../aircraft/pitLook.js';

// colours after photos of the real flight deck (ILA 2014 / RAF Atlas): charcoal instrument modules + black bezels,
// blue-grey side walls and console bodies, dark overhead, black crinkle glareshield
const COL = { panel: '#5b656d', bezel: '#1d2023', ctl: '#4a5259', wall: '#7d8993', over: '#474e54' };

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
// screens: [name, panel x, panel y, w, h, px w, px h] (panel-wide x; y relative to the panel centre)
const SW = 0.158, SH = 0.211;
const SCREENS = [
  ['pfdL', -0.93, 0.085, SW, SH, 768, 1024], ['ndL', -0.73, 0.085, SW, SH, 768, 1024], ['mfdL', -0.5, 0.085, SW, SH, 768, 1024],
  ['ewd', 0, 0.124, SW, SH, 768, 1024], ['sd', 0, -0.124, SW, SH, 768, 1024],
  ['mfdR', 0.5, 0.085, SW, SH, 768, 1024], ['ndR', 0.73, 0.085, SW, SH, 768, 1024], ['pfdR', 0.93, 0.085, SW, SH, 768, 1024],
  ['isis', -0.2, 0.15, 0.085, 0.085, 512, 512],
];
const PANEL = { y: 0.545, z: -14.86, H: 0.5, tilt: -0.24 };

export class A400Cockpit extends Cockpit {
  constructor(opts) {
    super(opts);
    this.reach = 2.2; // the overhead is ~0.9 m from the eye, the far displays ~1.3 m
    this.skyLevel = 4.5; // soft skylight fill only: 2.2 in front of the panel washed the dark modules out to grey
    this.floodLevel = 0.18;
    this.levers = {};
  }

  build() {
    const g = this.group;
    this.body.add(g);
    // the base class drives these by name; the A400M's own controls are animated in update()
    const dummy = () => new THREE.Object3D();
    this.stick = dummy(); this.throttles = [dummy()]; this.gearLever = dummy(); this.hookHandle = dummy();
    this.masters = [];
    this._floor();
    this._mainPanel();
    this._glareshield();
    this._huds();
    this._pedestal();
    this._sides();
    this._overhead();
    this._seats();
    const bb = new THREE.Box3(), sz = new THREE.Vector3();
    g.updateMatrixWorld(true);
    // glass / transparent parts (HUD combiners, visors, display covers) never cast: they put the office in shade
    g.traverse((o) => { if (o.isMesh) { o.receiveShadow = true; o.castShadow = !o.material.transparent && bb.setFromObject(o).getSize(sz).length() > 0.12; } });
    const seen = new Set();
    g.traverse((o) => { if (o.isMesh) for (const mt of [].concat(o.material)) if (mt && !seen.has(mt) && mt.envMapIntensity !== undefined && !mt.transparent) { seen.add(mt); mt.envMapIntensity *= 1.1; } });
    // the scene env ignores envMapIntensity unless bound per material (Cockpit._bindSceneEnv): without it the dark
    // modules read mid grey. Deep flight deck under a roof: sky mostly occluded -> envScale < 1
    this.envScale = 0.8;
    const anchor = this.screens.pfdL.mesh; anchor.frustumCulled = false;
    Cockpit.prototype._bindSceneEnv.call(this, anchor);
    // night: dim warm floods under the glareshield lip (panel) and above the pedestal, like the real deck's integral
    // + flood lighting (ceiling-high lamps left hot spots on the lining right above the pilot's head)
    this.floods = [[-0.62, 0.84, -14.6], [0.62, 0.84, -14.6], [0, 0.95, -13.95]].map((p) => { const l = new THREE.PointLight(0xffe6c8, 0, 1.4, 2); l.position.set(...p); g.add(l); return l; });
    this.sky = new THREE.PointLight(0xe8f0ff, 0, 3.4, 1.5);
    this.sky.position.set(0, 1.35, -14.7);
    g.add(this.sky);
    this.mfd = new A400Mfd(this.world);
    this.PAGES = A400PAGES;
    for (const s of SCREENS) this.state.pages[s[0]] = A400PAGES[s[0]][0];
    this.redrawAll = true;
  }

  // ---------------- floor, aft bulkhead, door ----------------
  _floor() {
    const m = mats(), g = this.group;
    const floorMat = new THREE.MeshStandardMaterial({ color: 0x3a3f44, roughness: 0.95 });
    microSurface(floorMat, 0.15, 0.6); // rubber floor mat
    const floor = rbox(3.6, 0.04, 3.4, 0.01, floorMat); floor.position.set(0, 0.0, -13.65); g.add(floor);
    // aft bulkhead with the flight deck door and circuit breaker panels
    const bt = panelTextures({ w: 3.4, h: 2.3, color: '#4b555e', screws: true, px: 900, legends: [{ t: 'CIRCUIT BREAKERS', x: -1.05, y: 0.62, s: 0.03 }, { t: 'CIRCUIT BREAKERS', x: 1.05, y: 0.62, s: 0.03 }, { t: 'FLIGHT DECK DOOR', x: 0, y: 0.75, s: 0.026 }] });
    const bulk = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 2.3), panelMaterial(bt)); bulk.position.set(0, 1.15, -12.25); bulk.rotation.y = Math.PI; g.add(bulk);
    const door = rbox(0.72, 1.85, 0.05, 0.01, new THREE.MeshStandardMaterial({ color: 0x3f474e, roughness: 0.7, metalness: 0.1 })); door.position.set(0, 0.95, -12.28); g.add(door);
    const handle = rbox(0.03, 0.14, 0.04, 0.008, m.chrome); handle.position.set(0.27, 1.0, -12.32); g.add(handle);
    for (const sx of [-1, 1]) {
      const cb = new THREE.Group(); cb.position.set(sx * 1.05, 1.3, -12.27); cb.rotation.y = Math.PI; g.add(cb);
      for (let r = 0; r < 7; r++) for (let c = 0; c < 12; c++) { const k = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.014, 8), m.black); k.rotation.x = Math.PI / 2; k.position.set(-0.3 + c * 0.055, 0.25 - r * 0.07, 0.007); cb.add(k); }
    }
  }

  // ---------------- main instrument panel ----------------
  _mainPanel() {
    const m = mats(), g = this.group;
    const segs = [
      { name: 'L', w: 0.76, cx: -0.67, rotY: 0.16, screens: ['pfdL', 'ndL', 'mfdL'] },
      { name: 'C', w: 0.58, cx: 0, rotY: 0, screens: ['ewd', 'sd', 'isis'] },
      { name: 'R', w: 0.76, cx: 0.67, rotY: -0.16, screens: ['mfdR', 'ndR', 'pfdR'] },
    ];
    // display cover glass: black + additive, adds only the sky / sun reflection (a grey semi-opaque pane fogged the
    // displays); Cockpit.update spreads its specular at night so the floods never show as hot spots
    const glass = new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.06, metalness: 0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    glass.envMapIntensity = 0.9;
    this._dispGlass = glass;
    const H = PANEL.H;
    this.segs = {};
    for (const sg of segs) {
      const P = new THREE.Group();
      const side = Math.sign(sg.cx), edge = side * 0.29;
      P.position.set(edge, PANEL.y, PANEL.z);
      P.rotation.order = 'YXZ';
      P.rotation.set(PANEL.tilt, sg.rotY, 0);
      this.group.add(P);
      const off = side * sg.w / 2, lx = (x) => x - sg.cx + off;
      const list = SCREENS.filter((s) => sg.screens.includes(s[0]));
      const holes = list.map(([, x, y, w, h]) => ({ x: lx(x) - off, y, w: w + 0.03, h: h + 0.03, r: 0.006 }));
      const ao = list.map(([, x, y, w, h]) => ({ x: lx(x) - off, y: y - 0.004, w: w + 0.036, h: h + 0.036, r: 0.01, k: 0.9 }));
      const legends = [];
      if (side) {
        legends.push({ t: 'LOUDSPEAKER', x: side * -0.25, y: -0.2, s: 0.0048 }, { t: 'CONSOLE/FLOOR', x: side * -0.05, y: -0.2, s: 0.0048 }, { t: 'CHRONO', x: side * 0.17, y: -0.2, s: 0.0048 });
        legends.push({ t: side < 0 ? 'CAPT' : 'F/O', x: 0, y: 0.225, s: 0.0065 });
      } else {
        legends.push({ t: 'L/G', x: 0.2, y: 0.03, s: 0.006 }, { t: 'UP', x: 0.245, y: -0.005, s: 0.0042 }, { t: 'DN', x: 0.245, y: -0.13, s: 0.0042 });
        legends.push({ t: 'AUTO/BRK', x: 0.2, y: 0.2, s: 0.0045 }, { t: 'LO', x: 0.165, y: 0.16, s: 0.004 }, { t: 'MED', x: 0.2, y: 0.16, s: 0.004 }, { t: 'MAX', x: 0.235, y: 0.16, s: 0.004 });
        legends.push({ t: 'CLOCK', x: -0.2, y: -0.06, s: 0.0045 });
      }
      const tex = panelTextures({ w: sg.w, h: H, legends, ao, color: COL.panel, screws: true, px: 1500, shade: { top: 0.25, amount: 0.6 } });
      const face = panelMesh(sg.w, H, 0.04, panelMaterial(tex), { r: 0.015, bevel: 0.003, holes, sideMat: m.dark });
      face.position.set(off, 0, 0);
      P.add(face);
      this.segs[sg.name] = P;
      for (let [name, x, y, w, h, pw, ph] of list) {
        const bz = new THREE.Group(); bz.position.set(lx(x), y, 0.004); P.add(bz);
        const bw = w + 0.032, bh = h + 0.032;
        bz.add(panelMesh(bw, bh, 0.014, panelMaterial(panelTextures({ w: bw, h: bh, color: COL.bezel, screws: false, border: true, px: 900, wear: 0.15 }), { roughness: 0.6 }), { r: 0.006, bevel: 0.002, holes: [{ x: 0, y: 0, w: w + 0.002, h: h + 0.002, r: 0.002 }], sideMat: m.black }));
        const back = new THREE.Mesh(new THREE.PlaneGeometry(w + 0.006, h + 0.006), m.black); back.position.z = -0.014; bz.add(back);
        pw = pitPx(pw); ph = pitPx(ph);
        const cv = document.createElement('canvas'); cv.width = pw; cv.height = ph;
        const ctx = cv.getContext('2d'); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, pw, ph);
        const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 8;
        const scr = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tx, toneMapped: false, color: new THREE.Color(0.92, 0.92, 0.92) }));
        scr.position.z = -0.008; bz.add(scr);
        const cover = new THREE.Mesh(new THREE.PlaneGeometry(w + 0.004, h + 0.004), glass); cover.position.z = -0.005; cover.renderOrder = 3; bz.add(cover);
        this.screens[name] = { cv, ctx, tex: tx, w: pw, h: ph, mesh: scr };
        this.clickables.push({ obj: scr, label: name === 'sd' ? 'SD — tıkla: sistem sayfası (ELEC / FUEL / WHEEL / DOOR)' : name.startsWith('nd') ? 'ND — üst yarı: menzil, alt yarı: sayfa' : name === 'isis' ? 'ISIS yedek gösterge' : 'Ekran — tıkla: sayfa değiştir', screen: name });
        // brightness knob at the lower corner of each display
        const k = knob(0.006, 0.006); k.group.position.set(w / 2 + 0.006, -h / 2 - 0.004, 0); bz.add(k.group);
      }
    }
    // centre segment hardware: landing gear lever + gear lights, autobrake, clock
    const C = this.segs.C;
    const gearG = new THREE.Group(); gearG.position.set(0.2, -0.065, 0); C.add(gearG);
    const slot = rbox(0.014, 0.13, 0.006, 0.003, m.black); slot.position.z = -0.001; gearG.add(slot);
    const gl = new THREE.Group(); gearG.add(gl);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0035, 0.055, 10), m.chrome); rod.rotation.x = Math.PI / 2; rod.position.z = 0.027; gl.add(rod);
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.017, 0.007, 12, 28), m.white); wheel.position.z = 0.056; gl.add(wheel);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.01, 20), new THREE.MeshStandardMaterial({ color: 0x5a0a08, emissive: 0xff2010, emissiveIntensity: 0, roughness: 0.3 }));
    hub.rotation.x = Math.PI / 2; hub.position.z = 0.056; gl.add(hub);
    this.myGear = gl; this.gearLight = hub.material;
    this.clickables.push({ obj: wheel, label: 'İniş takımı kolu (G)', act: () => this.ctl.gear?.() }, { obj: hub, label: 'İniş takımı kolu (G)', act: () => this.ctl.gear?.() });
    this.gearLamps = [[0.15, 0.06], [0.135, 0.035], [0.165, 0.035]].map(([x, y]) => {
      const lm = new THREE.MeshStandardMaterial({ color: 0x0a1a0c, emissive: 0x30ff50, emissiveIntensity: 0, roughness: 0.25 });
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.006, 3), lm); lamp.rotation.x = Math.PI / 2; lamp.rotation.y = Math.PI; lamp.position.set(x, y, 0.003); C.add(lamp);
      return lm;
    });
    ['LO', 'MED', 'MAX'].forEach((t, i) => { const b = pushButton(t, 0.022, 0.016, { lit: '#5fe3ff', font: 0.5 }); b.group.position.set(0.165 + i * 0.035, 0.14, 0); C.add(b.group); this.buttons.push(b); this.clickables.push({ obj: b.mesh, label: `AUTO BRK ${t}`, btn: b }); });
    const clock = new THREE.Mesh(new THREE.CircleGeometry(0.03, 32), new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.4 })); clock.position.set(-0.2, -0.13, 0.004); C.add(clock);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.004, 8, 32), m.black); ring.position.set(-0.2, -0.13, 0.006); C.add(ring);
  }

  // ---------------- glareshield: FCU, EFIS, master lights ----------------
  _glareshield() {
    const m = mats(), g = this.group;
    const s = new THREE.Shape();
    s.moveTo(-1.08, 0); s.lineTo(1.08, 0); s.bezierCurveTo(1.08, -0.16, 0.98, -0.36, 0.8, -0.42); s.lineTo(-0.8, -0.42); s.bezierCurveTo(-0.98, -0.36, -1.08, -0.16, -1.08, 0);
    const geo = new THREE.ExtrudeGeometry(s, { depth: 0.02, bevelEnabled: true, bevelSize: 0.01, bevelThickness: 0.01, bevelSegments: 4, curveSegments: 16 });
    geo.rotateX(Math.PI / 2);
    const hm = new THREE.MeshStandardMaterial({ color: 0x141517, roughness: 0.92, metalness: 0, normalMap: crinkleNormal(40) });
    hm.normalScale.setScalar(0.6); hm.envMapIntensity = 0.3; microSurface(hm, 0.2, 0);
    const hood = new THREE.Mesh(geo, hm); hood.position.set(0, 0.905, -14.8); g.add(hood);
    // FCU / AFS control panel strip on the glareshield's front face
    const F = new THREE.Group(); F.position.set(0, 0.872, -14.772); F.rotation.x = -0.55; g.add(F);
    const fl = [
      { t: 'SPD', x: -0.33, y: 0.026, s: 0.0045 }, { t: 'HDG', x: -0.13, y: 0.026, s: 0.0045 }, { t: 'ALT', x: 0.1, y: 0.026, s: 0.0045 }, { t: 'V/S', x: 0.31, y: 0.026, s: 0.0045 },
      { t: 'AP1', x: -0.02, y: -0.027, s: 0.0035 }, { t: 'AP2', x: 0.02, y: -0.027, s: 0.0035 },
    ];
    F.add(panelMesh(0.86, 0.08, 0.04, panelMaterial(panelTextures({ w: 0.86, h: 0.08, legends: fl, color: COL.ctl, screws: true, px: 1800 })), { r: 0.006, bevel: 0.002, sideMat: m.dark }));
    // 7-segment style windows (canvas, updated in update())
    const fc = document.createElement('canvas'); fc.width = 1024; fc.height = 64;
    this.fcu = { cv: fc, ctx: fc.getContext('2d'), tex: new THREE.CanvasTexture(fc), t: 0 };
    this.fcu.tex.colorSpace = THREE.SRGBColorSpace;
    const fw = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.05), new THREE.MeshBasicMaterial({ map: this.fcu.tex, toneMapped: false, transparent: true }));
    fw.position.set(0, 0.006, 0.007); F.add(fw);
    for (const x of [-0.33, -0.13, 0.1, 0.31]) { const k = knob(0.012, 0.012); k.group.position.set(x + 0.06, -0.02, 0); F.add(k.group); this.clickables.push({ obj: k.group, label: 'FCU düğmesi (otopilot yok: oyun içi gösterge)', act: () => {} }); }
    for (const [t, x] of [['AP1', -0.02], ['AP2', 0.02], ['A/THR', -0.07], ['LOC', 0.2], ['APPR', 0.24], ['EXPED', 0.42]]) {
      const b = pushButton(t, 0.03, 0.016, { lit: '#7dff9a', font: 0.45 }); b.group.position.set(x, -0.012, 0); F.add(b.group); this.buttons.push(b); this.litMats.push(b.mat);
      this.clickables.push({ obj: b.mesh, label: t, btn: b });
    }
    // EFIS control panels + master warning / caution per side
    for (const sx of [-1, 1]) {
      const E = new THREE.Group(); E.position.set(sx * 0.6, 0.872, -14.772); E.rotation.x = -0.55; g.add(E);
      E.add(panelMesh(0.26, 0.08, 0.04, panelMaterial(panelTextures({ w: 0.26, h: 0.08, color: COL.ctl, screws: true, px: 1000, legends: [{ t: 'QNH', x: -0.09, y: 0.028, s: 0.004 }, { t: 'ND MODE', x: 0.02, y: 0.028, s: 0.004 }, { t: 'RANGE', x: 0.1, y: 0.028, s: 0.004 }] })), { r: 0.006, bevel: 0.002, sideMat: m.dark }));
      for (const x of [-0.09, 0.02, 0.1]) { const k = knob(0.011, 0.011); k.group.position.set(x, -0.005, 0); E.add(k.group); }
      ['CSTR', 'WPT', 'VORD', 'NDB', 'ARPT'].forEach((t, i) => { const b = pushButton(t, 0.02, 0.012, { font: 0.4 }); b.group.position.set(-0.11 + i * 0.026 + 0.1, -0.03, 0); E.add(b.group); });
      [['MASTER\nWARN', '#ff3a2e', 'warn', 0.165], ['MASTER\nCAUT', '#ffb21e', 'caut', 0.215]].forEach(([t, col, kind, dx]) => {
        const b = pushButton(t, 0.042, 0.03, { color: '#3a3a3a', lit: col, font: 0.32 });
        b.group.position.set(sx * (0.6 + dx), 0.872, -14.768); b.group.rotation.x = -0.55; g.add(b.group);
        this.clickables.push({ obj: b.mesh, label: kind === 'warn' ? 'MASTER WARNING (tıkla: sustur)' : 'MASTER CAUTION (tıkla: sustur)', act: () => { this.ack = new Set(this.lastWarn || []); } });
        this.masters.push({ b, kind });
      });
    }
  }

  // ---------------- HUD combiners (fold down from the ceiling in front of each pilot) ----------------
  _huds() {
    const m = mats(), g = this.group;
    const gm = new THREE.MeshPhysicalMaterial({ color: 0x9fe8b0, transparent: true, opacity: 0.09, roughness: 0.05, metalness: 0, depthWrite: false, side: THREE.DoubleSide });
    for (const sx of [-1, 1]) {
      const x = sx * 0.62;
      const H = new THREE.Group(); H.position.set(x, 1.23, -14.4); H.rotation.x = -0.1; g.add(H);
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.13), gm); pane.renderOrder = 7; H.add(pane);
      // thin frame along the top and sides only (the combiner glass is frameless at the bottom)
      for (const [w, h, px, py] of [[0.18, 0.008, 0, 0.069], [0.006, 0.13, -0.088, 0], [0.006, 0.13, 0.088, 0]]) { const b = rbox(w, h, 0.008, 0.002, m.black); b.position.set(px, py, 0); H.add(b); }
      const arm = rbox(0.025, 0.62, 0.025, 0.008, m.dark); arm.position.set(0, 0.38, 0.1); arm.rotation.x = 0.28; H.add(arm);
      const proj = rbox(0.24, 0.1, 0.2, 0.02, m.dark); proj.position.set(x, 2.0, -14.05); g.add(proj); // overhead projector unit
    }
  }

  // ---------------- centre pedestal ----------------
  _pedestal() {
    const m = mats(), g = this.group;
    const P = new THREE.Group(); P.position.set(0, 0.34, -13.95); g.add(P);
    const sideTex = panelTextures({ w: 0.5, h: 0.5, color: COL.wall, screws: false, border: false, wear: 0.05, px: 600 });
    const body = rbox(0.5, 0.5, 1.6, 0.015, panelMaterial(sideTex, { roughness: 0.8 })); body.position.set(0, -0.25, 0); P.add(body);
    const lay = (z, len, legends, build, tilt = 0) => {
      const pg = new THREE.Group(); pg.rotation.x = -Math.PI / 2 + tilt; pg.position.set(0, 0.002, z);
      build?.(pg);
      const ao = pg.children.map((c) => ({ x: c.position.x, y: c.position.y, d: 0.014, r: 0.007, k: 0.85 }));
      pg.add(panelMesh(0.48, len, 0.006, panelMaterial(panelTextures({ w: 0.48, h: len, legends, ao, color: COL.ctl, screws: true, px: 1800 })), { r: 0.004, bevel: 0.0015, sideMat: m.dark }));
      P.add(pg); return pg;
    };
    // keyboard / cursor control units (front)
    lay(-0.66, 0.26, [{ t: 'KCCU 1', x: -0.12, y: 0.115, s: 0.005 }, { t: 'KCCU 2', x: 0.12, y: 0.115, s: 0.005 }], (pg) => {
      for (const sx of [-1, 1]) {
        for (let r = 0; r < 5; r++) for (let c = 0; c < 7; c++) { const k = rbox(0.022, 0.017, 0.006, 0.002, m.black); k.position.set(sx * 0.12 - 0.075 + c * 0.025, 0.07 - r * 0.022, 0.003); pg.add(k); }
        const ball = new THREE.Mesh(new THREE.SphereGeometry(0.014, 16, 10), new THREE.MeshStandardMaterial({ color: 0x222428, roughness: 0.3 })); ball.position.set(sx * 0.12, -0.08, 0.002); pg.add(ball);
      }
    });
    // throttle quadrant: 4 power levers in slots, IDLE / MCT / MAX marks, reverse latches
    const tq = lay(-0.34, 0.34, [{ t: 'MAX', x: 0.2, y: 0.12, s: 0.0045 }, { t: 'MCT', x: 0.2, y: 0.06, s: 0.0045 }, { t: 'FI', x: 0.2, y: -0.06, s: 0.0045 }, { t: 'GI', x: 0.2, y: -0.12, s: 0.0045 },
      { t: '1', x: -0.105, y: 0.155, s: 0.005 }, { t: '2', x: -0.035, y: 0.155, s: 0.005 }, { t: '3', x: 0.035, y: 0.155, s: 0.005 }, { t: '4', x: 0.105, y: 0.155, s: 0.005 }], (pg) => {
      for (const x of [-0.105, -0.035, 0.035, 0.105]) { const sl = rbox(0.012, 0.26, 0.004, 0.003, m.black); sl.position.set(x, 0, 0); pg.add(sl); }
    });
    const lever = new THREE.MeshStandardMaterial({ color: 0x2b2d30, roughness: 0.5, metalness: 0.4 });
    microSurface(lever, 0.35, 0); // worn handling marks
    this.levers.thr = [-0.105, -0.035, 0.035, 0.105].map((x) => {
      const piv = new THREE.Group(); piv.position.set(x, -0.02, 0); tq.add(piv); // pivot under the slot (lever leans fwd / aft)
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.012, 0.16), lever); arm.position.z = 0.08; piv.add(arm);
      const knobM = rbox(0.05, 0.03, 0.035, 0.01, m.grip); knobM.position.z = 0.165; piv.add(knobM);
      const trig = rbox(0.03, 0.008, 0.012, 0.003, m.chrome); trig.position.set(0, -0.02, 0.15); piv.add(trig);
      this.clickables.push({ obj: knobM, label: 'Güç kolu (sürükle · R / F)', drag: 'throttle' });
      return piv;
    });
    // ENG MASTER 1-4 + start selector
    lay(-0.06, 0.2, [{ t: 'ENG MASTER', x: 0, y: 0.08, s: 0.0055 }, { t: '1', x: -0.12, y: 0.05, s: 0.0045 }, { t: '2', x: -0.04, y: 0.05, s: 0.0045 }, { t: '3', x: 0.04, y: 0.05, s: 0.0045 }, { t: '4', x: 0.12, y: 0.05, s: 0.0045 },
      { t: 'ON', x: 0.19, y: 0.03, s: 0.0035 }, { t: 'OFF', x: 0.19, y: -0.03, s: 0.0035 }, { t: 'START', x: 0, y: -0.07, s: 0.004 }], (pg) => {
      this.engSw = [-0.12, -0.04, 0.04, 0.12].map((x, i) => {
        const sw = toggleSwitch([-0.5, 0.5], 0); sw.group.position.set(x, 0, 0); sw.group.scale.setScalar(1.6); pg.add(sw.group); this.switches.push(sw);
        this.clickables.push({ obj: sw.group, label: `ENG MASTER ${i + 1}: marş / kapat (APU havası gerekir · otomatik: Ctrl+E)`, act: () => this.ctl.engineSw?.(i) });
        return sw;
      });
      const k = knob(0.012, 0.012); k.group.position.set(0, -0.045, 0); pg.add(k.group);
    });
    // flap lever (right), speed brake lever (left)
    const mkLever = (x, z, col, label) => {
      const piv = new THREE.Group(); piv.position.set(x, 0.0, z); P.add(piv);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.11, 0.01), lever); arm.position.y = 0.055; piv.add(arm);
      const h = rbox(0.04, 0.02, 0.05, 0.006, col); h.position.y = 0.115; piv.add(h);
      this.clickables.push({ obj: h, label, act: () => {} });
      return piv;
    };
    this.levers.flap = mkLever(0.2, -0.3, m.white, 'Flap kolu (FBW: takımla otomatik)');
    this.levers.sb = mkLever(-0.2, -0.3, m.dark, 'Speed brake kolu (N)');
    // parking brake, ramp control, radio panels (rear)
    lay(0.22, 0.34, [{ t: 'PARK BRK', x: -0.14, y: 0.13, s: 0.005 }, { t: 'RAMP / DOOR', x: 0.1, y: 0.13, s: 0.005 }, { t: 'OPEN', x: 0.15, y: 0.09, s: 0.0035 }, { t: 'CLOSE', x: 0.15, y: 0.03, s: 0.0035 },
      { t: 'RMP 1', x: -0.12, y: -0.05, s: 0.0045 }, { t: 'RMP 2', x: 0.12, y: -0.05, s: 0.0045 }], (pg) => {
      const pb = new THREE.Group(); pb.position.set(-0.14, 0.07, 0); pg.add(pb);
      const pbh = rbox(0.06, 0.02, 0.03, 0.006, m.black); pbh.position.z = 0.02; pb.add(pbh);
      this.parkHandle = pb;
      this.clickables.push({ obj: pbh, label: 'Park freni (V)', act: () => this.ctl.parking?.() });
      const ramp = toggleSwitch([-0.5, 0.5], 0); ramp.group.position.set(0.1, 0.06, 0); ramp.group.scale.setScalar(1.6); pg.add(ramp.group); this.switches.push(ramp); this.baySwitch = ramp;
      this.clickables.push({ obj: ramp.group, label: 'Kargo rampası / kapı (M)', act: () => this.ctl.bay?.() });
      const gd = guard(); gd.position.set(0.1, 0.06, 0); gd.scale.setScalar(1.6); pg.add(gd);
      for (const sx of [-1, 1]) {
        const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.022), new THREE.MeshStandardMaterial({ color: 0x0a0a0a, emissive: 0x7fff9a, emissiveIntensity: 0.25, roughness: 0.3 })); scr.position.set(sx * 0.12, -0.08, 0.002); pg.add(scr);
        for (let i = 0; i < 4; i++) { const k = knob(0.007, 0.008); k.group.position.set(sx * 0.12 - 0.045 + i * 0.03, -0.125, 0); pg.add(k.group); }
      }
    });
    void clamp;
  }

  // ---------------- side consoles: sidestick, tiller, armrest ----------------
  _sides() {
    const m = mats(), g = this.group;
    const sideTex = panelTextures({ w: 0.3, h: 1.2, color: COL.wall, screws: false, border: false, wear: 0.05, px: 600 });
    this.sticks = [];
    for (const sx of [-1, 1]) {
      const D = new THREE.Group(); D.position.set(sx * 1.08, 0.5, -13.95); g.add(D);
      const body = rbox(0.32, 0.5, 1.4, 0.015, panelMaterial(sideTex, { roughness: 0.8 })); body.position.y = -0.25; D.add(body);
      const top = new THREE.Group(); top.rotation.x = -Math.PI / 2; top.position.y = 0.002; D.add(top);
      top.add(panelMesh(0.3, 1.38, 0.006, panelMaterial(panelTextures({ w: 0.3, h: 1.38, color: COL.ctl, screws: true, px: 1400, legends: [{ t: 'TILLER', x: 0, y: 0.55, s: 0.006 }, { t: 'OXY MASK', x: 0, y: -0.48, s: 0.0055 }] })), { r: 0.004, bevel: 0.0015, sideMat: m.dark }));
      // tiller (nose wheel steering hand wheel), forward
      const til = new THREE.Group(); til.position.set(-sx * 0.02, 0.03, -0.52); D.add(til);
      const tw = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.015, 24), m.black); til.add(tw);
      const th = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.04, 10), m.grip); th.position.set(0.035, 0.025, 0); til.add(th);
      this.tillers = (this.tillers || []).concat(til);
      // sidestick on a boot + armrest behind it
      const st = new THREE.Group(); st.position.set(-sx * 0.02, 0.01, -0.2); D.add(st);
      const boot = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.045, 0.03, 20), m.rubber); st.add(boot);
      const stick = new THREE.Group(); stick.position.y = 0.015; st.add(stick);
      const prof = [[0, 0], [0.016, 0], [0.019, 0.03], [0.021, 0.07], [0.019, 0.1], [0.012, 0.118], [0, 0.12]].map(([x, y]) => new THREE.Vector2(x, y));
      const grip = new THREE.Mesh(new THREE.LatheGeometry(prof, 24), m.grip); grip.scale.set(1, 1.05, 1.3); grip.rotation.x = -0.25; stick.add(grip);
      const pb = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.006, 12), m.red); pb.position.set(sx * 0.006, 0.122, -0.03); stick.add(pb);
      this.sticks.push(stick);
      const arm = rbox(0.1, 0.06, 0.32, 0.03, (() => { const a = new THREE.MeshStandardMaterial({ color: 0x2c2f33, roughness: 0.95 }); microSurface(a, 0.1, 0.7); return a; })()); arm.position.set(-sx * 0.02, 0.1, 0.16); D.add(arm);
      const oxy = rbox(0.14, 0.06, 0.14, 0.01, m.dark); oxy.position.set(0, 0.03, 0.5); D.add(oxy);
    }
  }

  // ---------------- overhead panel ----------------
  _overhead() {
    const m = mats(), g = this.group;
    const O = new THREE.Group(); O.position.set(0, 2.08, -14.2); O.rotation.x = Math.PI / 2 - 0.22; g.add(O);
    const W = 0.84, L = 1.1;
    const legends = [
      { t: 'ENG 1 FIRE', x: -0.3, y: 0.5, s: 0.0045 }, { t: 'ENG 2 FIRE', x: -0.1, y: 0.5, s: 0.0045 }, { t: 'ENG 3 FIRE', x: 0.1, y: 0.5, s: 0.0045 }, { t: 'ENG 4 FIRE', x: 0.3, y: 0.5, s: 0.0045 },
      { t: 'ELEC', x: -0.22, y: 0.3, s: 0.006, box: true }, { t: 'APU', x: 0.25, y: 0.3, s: 0.006, box: true },
      { t: 'FUEL', x: 0, y: 0.02, s: 0.006, box: true }, { t: 'EXT LT', x: 0, y: -0.25, s: 0.006, box: true }, { t: 'ANTI ICE', x: -0.25, y: -0.43, s: 0.0045 }, { t: 'CAB PRESS', x: 0.25, y: -0.43, s: 0.0045 },
    ];
    O.add(panelMesh(W, L, 0.05, panelMaterial(panelTextures({ w: W, h: L, legends, color: COL.over, screws: true, px: 1800, shade: { top: 0.5, amount: 0.4 } })), { r: 0.01, bevel: 0.003, sideMat: m.dark }));
    const pbs = [];
    const pbtn = (t, x, y, lit, label, act, w = 0.034, h = 0.028) => {
      const b = pushButton(t, w, h, { lit, font: 0.34 });
      b.group.position.set(x, y, 0); O.add(b.group);
      this.clickables.push({ obj: b.mesh, label, act: act || (() => { b.press = 0.12; }) });
      if (!act) this.buttons.push(b);
      pbs.push(b);
      return b;
    };
    // fire pushbuttons (guarded, red when an engine burns)
    this.fire = [-0.3, -0.1, 0.1, 0.3].map((x, i) => pbtn(`ENG ${i + 1}\nFIRE`, x, 0.45, '#ff3a2e', `ENG ${i + 1} FIRE`, null, 0.07, 0.04));
    // ELEC: batteries, generators, APU gen
    this.ob = {};
    this.ob.bat1 = pbtn('BAT 1\nOFF', -0.36, 0.24, '#ffffff', 'BAT 1 (akü)', () => this.ctl.battery?.());
    this.ob.bat2 = pbtn('BAT 2\nOFF', -0.31, 0.24, '#ffffff', 'BAT 2 (akü)', () => this.ctl.battery?.());
    this.ob.gen = [0, 1, 2, 3].map((i) => pbtn(`GEN ${i + 1}\nFAULT`, -0.36 + i * 0.05, 0.17, '#ffa21e', `GEN ${i + 1} (motor çalışınca devrede)`));
    this.ob.apuGen = pbtn('APU\nGEN', -0.1, 0.24, '#ffffff', 'APU GEN');
    // APU master + start
    this.ob.apuM = pbtn('MASTER\nSW', 0.22, 0.22, '#5fe3ff', 'APU MASTER / START (APU çalıştır / kapat)', () => this.ctl.apu?.());
    this.ob.apuS = pbtn('START\nAVAIL', 0.28, 0.22, '#7dff9a', 'APU START', () => this.ctl.apu?.());
    // fuel pumps (8)
    this.ob.pumps = [];
    for (let i = 0; i < 8; i++) this.ob.pumps.push(pbtn('PUMP\nOFF', -0.3 + (i % 4) * 0.2 + (i > 3 ? 0.05 : 0), -0.06 - (i > 3 ? 0.06 : 0), '#ffffff', `Yakıt pompası ${i + 1}`));
    // exterior lights
    this.ob.nav = pbtn('NAV\nLOGO', -0.25, -0.31, '#5fe3ff', 'NAV / LOGO ışıkları (L)', () => this.ctl.lights?.());
    this.ob.beacon = pbtn('BEACON', -0.15, -0.31, '#5fe3ff', 'BEACON (L ile birlikte)', () => this.ctl.lights?.());
    this.ob.strobe = pbtn('STROBE', -0.05, -0.31, '#5fe3ff', 'STROBE (L ile birlikte)', () => this.ctl.lights?.());
    this.ob.land = pbtn('LAND', 0.05, -0.31, '#5fe3ff', 'İniş farı (Shift+L)', () => this.ctl.landLight?.());
    this.ob.taxi = pbtn('TAXI', 0.15, -0.31, '#5fe3ff', 'Taksi farı (Shift+L)', () => this.ctl.landLight?.());
    for (let i = 0; i < 6; i++) pbtn(i < 3 ? 'ENG\nANTI ICE' : 'PACK', -0.36 + i * 0.05 + (i > 2 ? 0.37 : 0), -0.48, '#5fe3ff', i < 3 ? 'Anti-ice' : 'Kabin basınçlandırma');
    // the rest of the systems (hydraulics, pressurisation, oxygen, wipers, probes, cargo, air): dense rows of
    // Airbus pushbuttons + a few rotary selectors, decorative
    const fill = [
      [0.37, ['HYD 1', 'HYD 2', 'PTU', 'ELEC PMP', 'BLUE', 'GREEN', 'YELLOW', 'EDP 1', 'EDP 2', 'EDP 3', 'EDP 4', 'RAT']],
      [0.31, ['BLEED 1', 'BLEED 2', 'BLEED 3', 'BLEED 4', 'XBLEED', 'APU BLEED', 'PACK 1', 'PACK 2', 'HOT AIR', 'RAM AIR', 'CAB FAN', 'AVNCS']],
      [0.1, ['XFEED 1', 'XFEED 2', 'XFEED 3', 'XFEED 4', 'TRANSFER', 'JETTISON']],
      [-0.2, ['WIPER', 'RAIN RPLNT', 'PROBE HEAT', 'WING ANTI ICE', 'WINDOW HEAT', 'CARGO SMOKE']],
      [-0.39, ['OXY CREW', 'OXY PAX', 'SEAT BELTS', 'NO SMOKING', 'EMER EXIT', 'DOME', 'STBY COMPASS', 'ICE IND', 'CALLS', 'EVAC', 'RCDR', 'GND CTL']],
    ];
    for (const [y, list] of fill) {
      const n = list.length, w = Math.min(0.06, 0.74 / n);
      list.forEach((t, i) => {
        const x = -0.37 + (i + 0.5) * (0.74 / n);
        if (pbs.some((b) => Math.abs(b.group.position.x - x) < w * 0.7 && Math.abs(b.group.position.y - y) < 0.03)) return;
        pbtn(t.split(' ').join('\n'), x, y, '#5fe3ff', t, null, w * 0.82, 0.026);
      });
    }
    for (const [x, y] of [[-0.36, 0.02], [-0.3, 0.02], [0.3, 0.02], [0.36, 0.02], [0.3, -0.12], [0.36, -0.12]]) { const k = knob(0.012, 0.012); k.group.position.set(x, y, 0); O.add(k.group); }
    this.overButtons = pbs;
    // battery / APU adapters for the base class (switch.set(v))
    this.battSw = { set: () => {} };
    this.jfsSw = { set: () => {} };
  }

  // ---------------- seats, pedals ----------------
  _seats() {
    const m = mats(), g = this.group;
    const qc = document.createElement('canvas'); qc.width = 256; qc.height = 384;
    const qx = qc.getContext('2d'); qx.fillStyle = '#3d4044'; qx.fillRect(0, 0, 256, 384);
    for (let i = 0; i < 4000; i++) { qx.fillStyle = `rgba(${200 + Math.random() * 40},${190 + Math.random() * 40},${170 + Math.random() * 30},0.08)`; qx.fillRect(Math.random() * 256, Math.random() * 384, 3, 2); }
    const qt = new THREE.CanvasTexture(qc); qt.colorSpace = THREE.SRGBColorSpace;
    const cush = new THREE.MeshStandardMaterial({ map: qt, roughness: 1 });
    microSurface(cush, 0.1, 0.8); // fabric grain
    const frame = new THREE.MeshStandardMaterial({ color: 0x3c3f42, roughness: 0.6, metalness: 0.3 });
    microSurface(frame, 0.3, 0);
    const seat = (x, z, s = 1) => {
      const S = new THREE.Group(); S.position.set(x, 0.02, z); S.scale.setScalar(s); g.add(S);
      const post = rbox(0.12, 0.38, 0.3, 0.02, frame); post.position.set(0, 0.19, 0.05); S.add(post);
      const pan = rbox(0.5, 0.1, 0.5, 0.04, cush); pan.position.set(0, 0.43, -0.05); S.add(pan);
      const back = rbox(0.5, 0.75, 0.12, 0.05, cush); back.position.set(0, 0.85, 0.22); back.rotation.x = -0.18; S.add(back);
      const head = rbox(0.3, 0.2, 0.12, 0.05, cush); head.position.set(0, 1.32, 0.3); head.rotation.x = -0.18; S.add(head);
      for (const sx of [-1, 1]) { const ar = rbox(0.06, 0.05, 0.36, 0.02, frame); ar.position.set(sx * 0.29, 0.62, 0.02); S.add(ar); }
      return S;
    };
    seat(-0.62, -13.55); seat(0.62, -13.55); seat(0, -12.75, 0.9);
    // rudder pedals
    this.pedals = [];
    for (const sx of [-0.62, 0.62]) for (const px of [-0.11, 0.11]) {
      const p = new THREE.Group(); p.position.set(sx + px, 0.12, -14.62); g.add(p);
      const pad = rbox(0.09, 0.17, 0.025, 0.01, m.rubber); pad.rotation.x = -0.5; p.add(pad);
      this.pedals.push({ p, g: p, sgn: px < 0 ? -1 : 1, sx: px < 0 ? -1 : 1, z0: -14.62 }); // g / sx: read by Cockpit.update
    }
    // sun visors on the window frame tops
    for (const sx of [-1, 1]) { const v = rbox(0.4, 0.006, 0.2, 0.004, new THREE.MeshStandardMaterial({ color: 0x1a2a20, transparent: true, opacity: 0.6, roughness: 0.3 })); v.position.set(sx * 0.62, 1.62, -14.75); v.rotation.x = 0.5; g.add(v); }
  }

  // ---------------- per frame ----------------
  update(dt, s) {
    this._s = s;
    super.update(dt, s);
    if (this.fg) { const nk = s.night ? this.state.panelLights : 0; this.fg.update(dt, 0); this.fgLook.night(nk, s.power !== false); }
    const fm = this.fm, cs = s.ctlState || {}, d = s.cockpit || {};
    // sidesticks (Airbus: one per pilot, outboard), pedals, levers
    for (const st of this.sticks) st.rotation.set(-fm.controls.pitch * 0.28, 0, -fm.controls.roll * 0.28);
    for (const pd of this.pedals) pd.p.position.z = pd.z0 + pd.sgn * (fm.controls.yaw || 0) * 0.05;
    const thr = s.throttle ?? fm.controls.throttle;
    for (const l of this.levers.thr) l.rotation.x = -0.55 + thr * 1.1;
    this.levers.flap.rotation.x = -(s.flap || 0) * 0.7;
    this.levers.sb.rotation.x = -(s.sb || 0) * 0.7;
    this.myGear.position.y = (cs.gearHandle ?? 1) ? -0.045 : 0.045;
    for (const t of this.tillers || []) t.rotation.y = -(fm._steer || 0) * 1.5;
    // overhead lights (Airbus: blue ON / white OFF legends lit)
    const on = (b, v, k = 1.4) => { b.mat.emissiveIntensity = v ? k : 0; };
    const power = s.power !== false;
    on(this.ob.bat1, cs.battery); on(this.ob.bat2, cs.battery);
    const es = cs.engStates || [];
    this.ob.gen.forEach((b, i) => on(b, power && es[i] && es[i] !== 'run', 1.2));
    on(this.ob.apuM, cs.apu && cs.apu !== 'off'); on(this.ob.apuS, cs.apu === 'on'); on(this.ob.apuGen, power && cs.apu === 'on');
    on(this.ob.nav, power && cs.lights); on(this.ob.beacon, power && cs.lights); on(this.ob.strobe, power && cs.lights); on(this.ob.land, power && cs.landLight); on(this.ob.taxi, power && cs.landLight);
    for (const b of this.ob.pumps) on(b, power && !es.some((x) => x === 'run'), 0.6);
    this.fire.forEach((b, i) => on(b, (d.warn || []).includes('FIRE') && i === 0, 2.5));
    // FCU windows (~4 Hz)
    if (this.fcu && (this.fcu.t -= dt) <= 0 && power) {
      this.fcu.t = 0.25;
      const r = d.r || {}, x = this.fcu.ctx, W = 1024;
      x.clearRect(0, 0, W, 64);
      x.font = '600 36px "Consolas", monospace'; x.textBaseline = 'middle'; x.textAlign = 'center';
      x.fillStyle = '#ffb64a'; x.shadowColor = '#ff8a1a'; x.shadowBlur = 8;
      const spd = Math.round(d.cas ?? r.ias ?? 0), hdg = String(Math.round(((r.heading ?? 0) % 360 + 360) % 360)).padStart(3, '0');
      const alt = String(Math.round((r.altitude ?? 0) / 100) * 100).padStart(5, '0'), vs = Math.round((r.vsi ?? 0) / 100);
      x.fillText(String(spd).padStart(3, '0'), W * (0.5 + -0.33 / 0.8), 34);
      x.fillText(hdg, W * (0.5 + -0.13 / 0.8), 34);
      x.fillText(alt, W * (0.5 + 0.1 / 0.8), 34);
      x.fillText(`${vs >= 0 ? '+' : '-'}${String(Math.abs(vs)).padStart(2, '0')}oo`, W * (0.5 + 0.31 / 0.8), 34);
      this.fcu.tex.needsUpdate = true;
    } else if (this.fcu && !power && !this.fcu.dark) { this.fcu.ctx.clearRect(0, 0, 1024, 64); this.fcu.tex.needsUpdate = true; }
    if (this.fcu) this.fcu.dark = !power;
  }
}
