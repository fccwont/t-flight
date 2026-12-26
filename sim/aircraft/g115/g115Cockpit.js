// Grob G 115E Tutor cabin: the FlightGear cabin, panel, instruments, radios, circuit breakers, lever quadrant and sticks
// (assets/models/g115_pit.glb, GPL-2.0-or-later, tools/gltf/pack_g115.mjs). The source has no rudder pedals and harness, block
// cushions, no lit lamps and no GPS pages: built here (_own, g115Screens.js). The UHF set is a dummy as in the source. Pointer / guide / highlight contract: C172FGCockpit.
// pit frame: X right, Y up, Z aft (FG y, z, x); body = pit + (0, -CGZ, -CGX). The cabin stays visible from outside.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { SR22Cockpit } from '../sr22/sr22Cockpit.js';
import { SR71FGPit } from '../../f22/sr71fgpit.js';
import { microSurface } from '../pitLook.js';
import { CabinLight } from '../cabinLight.js';
import { G115Props } from './g115Props.js';
import { G115Screens } from './g115Screens.js';

const URL_PIT = new URL('../../../assets/models/g115_pit.glb', import.meta.url).href;
const DEG = Math.PI / 180, P2 = Math.PI / 2;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const wrap360 = (a) => ((a % 360) + 360) % 360;
const wrap180 = (a) => ((((a + 180) % 360) + 360) % 360) - 180;
const ease = (v, t, dt, k) => v + (t - v) * (dt ? Math.min(1, dt * k) : 1);
const deg3 = (v) => String(Math.round(wrap360(v)) || 360).padStart(3, '0');
const MAGS = ['OFF', 'R', 'L', 'BOTH', 'START'], SEL = ['LEFT', 'BOTH', 'RIGHT'], SELNAME = { LEFT: 'SOL', BOTH: 'HER İKİSİ', RIGHT: 'SAĞ' }, SELPOS = { LEFT: -1, BOTH: 0, RIGHT: 1 }, DMES = ['OFF', 'N1', 'HLD', 'N2'];
// circuit breakers: object, name in TutorSystems cb, label
const BREAKERS = [['BGenCtrl', 'genCtrl', 'GEN CTRL'], ['BStartCtrl', 'startCtrl', 'START CTRL'], ['BPanelLights', 'panelLights', 'PANEL LIGHTS'], ['BStrobeRed', 'strobeRed', 'STROBE RED'], ['BStrobeWhite', 'strobeWhite', 'STROBE WHITE'],
  ['BEngInstr2', 'engInstr2', 'ENG INSTR 2'], ['BFuelPump', 'fuelPump', 'FUEL PUMP'], ['BPitotHeat', 'pitotHeat', 'PITOT HEAT'], ['BAvionicBlower', 'avionicBlower', 'AVIONIC BLOWER'], ['BCom2Nav2', 'com2Nav2', 'COM2 / NAV2'], ['BGPS', 'gps', 'GPS'],
  ['BAttIndic2', 'attIndic2', 'ATT INDIC 2'], ['BAudioMarker', 'audioMarker', 'AUDIO / MARKER'], ['BDME', 'dme', 'DME'], ['BAvionicBus2', 'avionicBus2', 'AVIONIC BUS 2'], ['BRPMInd', 'rpmInd', 'RPM IND'], ['BInstrLights', 'instrLights', 'INSTR LIGHTS'],
  ['BEngInstr1', 'engInstr1', 'ENG INSTR 1'], ['BNavLights', 'navLights', 'NAV LIGHTS'], ['BMapLight', 'mapLight', 'MAP LIGHT'], ['BLandLight', 'landLight', 'LAND LIGHT'], ['BStallWarning', 'stallWarning', 'STALL WARNING'], ['BAttIndic1', 'attIndic1', 'ATT INDIC 1'],
  ['BFuelLoLev', 'fuelLoLev', 'FUEL LO LEV'], ['BTandS', 'tands', 'T & S'], ['BLoVoltWarning', 'loVoltWarning', 'LO VOLT WARNING'], ['BEssBus', 'essBus', 'ESS BUS'], ['BMainBus', 'mainBus', 'MAIN BUS'], ['BGen', 'gen', 'GEN'], ['BAvionicRelay', 'avionicRelay', 'AVIONIC RELAY'], ['BFlaps', 'flaps', 'FLAPS'],
  ['BMute', 'mute', 'MUTE'], ['BHSI', 'hsi', 'HSI'], ['BAltEnc', 'altEncoder', 'ALT ENCODER'], ['BXPDR', 'transponder', 'XPDR'], ['BNav1', 'nav1', 'NAV 1'], ['BCom1', 'com1', 'COM 1'], ['BAvionicBus1', 'avionicBus1', 'AVIONIC BUS 1']];

// what the sheets are made of (cabinLight.js): painted composite shell, grey panel, textured coaming
const SURFACES = [
  [/^interior/, 'plastic', { rough: 0.62, bump: 0.35, tile: 0.3 }], [/^SwitchPanel/, 'plastic', { rough: 0.6 }],
  [/^PanelLabels/, { base: 'plastic', rects: [[0.5, 0.5, 0.75, 1, 'crinkle', { rough: 0.85 }], [0.5, 0.25, 0.625, 0.5, 'cloth']] }, { rough: 0.62 }],
];

export class G115Cockpit extends SR22Cockpit {
  async load(progress = () => {}) {
    progress(0.1, 'Kokpit yükleniyor…');
    const root = (this.root = new THREE.Group()), pitG = (this.model = new THREE.Group());
    root.name = 'g115-cockpit'; root.position.copy(this.off); root.add(pitG); this.ac.root.add(root); root.updateMatrixWorld(true);
    Object.assign(this.anim, { thr: 0, prop: 0, mix: 0, gate: 0, flap: 0, sel: 0, cock: 0, park: 1, alt: 0, blower: 0, temp: 0, g1: 0, g2: 0, tc: 0, hsi: 0, hsiOn: 0, slaved: 1, slew: 0, gps: 0, dme: 0, prim: 0, sens: 0, crew: 0, starter: 0, genReset: 0, dimPanel: 0.6, dimMap: 0, instLt: 1, dimWarn: 0, test: 0, vol: { comm0: 0.6, nav0: 0.5, nav1: 0.5 }, kma: { com1: true, nav1: false } });
    this.props = new G115Props({ sys: this.sys, fm: this.fm, world: this.world, anim: this.anim });
    this.props.canopy = () => this.ac.canopyPos();
    this.pit = new SR71FGPit({ parent: pitG, get: this.props.get, world: this.world, url: URL_PIT, offset: [0, 0, 0], name: 'g115-cabin', knob: false, castShadow: true, envIntensity: 0.5, dialMat: (m) => /atlas|Altimeter|KI204|clock|scroll|KX155/i.test(m.name || ''), dialGlow: [0.62, 0.56, 0.46], prep: (m) => this._prep(m) });
    await this.pit.load();
    this.aniso = this.world?.renderer?.capabilities?.getMaxAnisotropy?.() || 8;
    this._look();
    this.scr = new G115Screens({ sys: this.sys, fm: this.fm, world: this.world, anim: this.anim, props: this.props, aniso: this.aniso });
    const before = new Set(pitG.children); this._own(pitG);
    this.scr.build(pitG, this.pit); this.cab?.adopt(this.pit.model, pitG.children.filter((o) => !before.has(o)));
    this.mats = []; const seen = new Set(); root.traverse((o) => { for (const m of [].concat(o.material || [])) if (m.isMeshStandardMaterial && !seen.has(m) && !this.cab?.mats.has(m)) { seen.add(m); this.mats.push(m); } });
    this.cabinLight = new THREE.PointLight(0xfff4e6, 0, 2.6, 1.2); this.cabinLight.position.set(0, 0.4, -1.0);
    this.panelLight = new THREE.SpotLight(0xffdcb0, 0, 1.3, 1.15, 0.8, 1); this.panelLight.position.set(0, 0.34, -1.2); this.panelLight.target.position.set(0, -0.12, -1.8);
    this.mapLight = new THREE.SpotLight(0xffe6c4, 0, 1.4, 0.42, 0.6, 1); this.mapLight.position.set(0.02, 0.4, -0.95); this.mapLight.target.position.set(0.26, -0.5, -1.4);
    pitG.add(this.cabinLight, this.panelLight, this.panelLight.target, this.mapLight, this.mapLight.target);
    pitG.updateMatrixWorld(true);
    this._buildControls();
    const hg = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), hl = (c) => { const l = new THREE.LineSegments(hg, new THREE.LineBasicMaterial({ color: c, transparent: true, depthTest: false })); l.renderOrder = 30; l.visible = false; pitG.add(l); return l; };
    this.highlight = hl(0x7fd8ff); this.guideBox = hl(0xffd23f);
    progress(1, 'Kokpit hazır');
    return this;
  }

  // records before the batching: each radio on its own supply, KN 53 and KI 204 on NAV 2, second gyro, VOR flags
  _prep(m) {
    const anim = m.getObjectByName('animated') || m, PW = { KX155A: 'com1', KN53: 'nav2', DME: 'dme' }, leds = new Map();
    // the digits are eights of seven segments: the unlit ones, dark red in the source texture, go black
    const dark = (t) => {
      const c = document.createElement('canvas'), w = (c.width = t.image.width), h = (c.height = t.image.height), g = c.getContext('2d'); g.drawImage(t.image, 0, 0);
      const d = g.getImageData(0, 0, w, h); for (let i = 0; i < d.data.length; i += 4) if (d.data[i] < 130) d.data[i] = d.data[i + 1] = d.data[i + 2] = 8;
      g.putImageData(d, 0, 0); const q = t.clone(); q.source = new THREE.TextureSource(c); q.needsUpdate = true; return q;
    };
    const led = (m) => { if (!leds.has(m)) { const q = new THREE.MeshBasicMaterial({ name: 'led', map: m.map?.image?.width <= 512 ? dark(m.map) : m.map, transparent: m.transparent, alphaTest: m.alphaTest, side: m.side, color: new THREE.Color(2.6, 1.5, 1.5) }); q.userData.noWorld = true; leds.set(m, q); } return leds.get(m); };
    for (const n of anim.children) {
      const u = n.userData || {}, fg = u.fg; if (!fg) continue;
      u.fg = JSON.parse(JSON.stringify(fg), (k, v) => {
        if (typeof v !== 'string') return v;
        if (PW[u.inst] && /battery-switch/.test(v)) return 'g115/on/' + PW[u.inst];
        if (u.inst === 'KN53' || u.inst === 'KI204') return v.replace('nav[0]', 'nav[1]');
        if (u.inst === 'AI1') return v.replace('/attitude-indicator/', '/attitude-indicator-2/');
        return v;
      });
      // the red LED digits light themselves, day and night
      if (PW[u.inst] && /^(Comm|Nav)(Stby|Use|ADec|SDec)|^DME\.(kt|mn|nm)/.test(u.obj)) n.traverse((o) => { if (o.isMesh) o.material = led(o.material); });
      if (u.inst === 'KI204' && /^Pointer/.test(u.obj)) u.fg.push({ t: 'select', cond: { t: 'condition', k: [{ t: 'property', v: u.obj === 'PointerTo' ? 'g115/nav2/to' : 'g115/nav2/from' }] } });
    }
  }

  _look() {
    const seen = new Set(), cab = (this.cab = CabinLight.of(this.root, { gain: 2.1 })), done = cab?.dress(this.root, SURFACES); // baked daylight + real surfaces
    this.root.traverse((o) => {
      if (!(o.isMesh || o.isBatchedMesh)) return;
      if (o.isBatchedMesh && !o.material.transparent) o.castShadow = true;
      for (const m of [].concat(o.material)) {
        if (seen.has(m)) continue; seen.add(m);
        if (m.map && m.map.anisotropy !== this.aniso) { m.map.anisotropy = this.aniso; m.map.needsUpdate = true; }
        if (m.isMeshBasicMaterial) { this.led = m; continue; }
        if (m.blending === THREE.AdditiveBlending) { m.roughness = 0.03; m.envMapIntensity = 0.3; m.userData.glass = true; continue; }
        if (cab) { if (!done.has(m) && !cab.mats.has(m)) { m.roughness = Math.min(m.roughness, 0.5); cab.light(m); } m.needsUpdate = true; continue; }
        const n = m.name || '';
        if (/interior/.test(n)) { m.roughness = 0.82; m.envMapIntensity = 0.5; microSurface(m, 0.25, 0.4); }
        else if (/PanelLabels|SwitchPanel/.test(n)) { m.roughness = 0.62; m.envMapIntensity = 0.45; }
        else { m.roughness = 0.5; m.envMapIntensity = 0.42; }
        m.needsUpdate = true;
      }
    });
  }

  // seats, harnesses and rudder pedals: the source has plain block cushions (left out by the pack script) and no pedals
  _own(G) {
    const mat = (o, micro) => { const m = new THREE.MeshStandardMaterial({ roughness: 0.5, envMapIntensity: 0.5, ...o }); this.world?.setupMaterial?.(m); if (micro) microSurface(m, ...micro); return m; };
    const cloth = mat({ color: 0x2b3245, roughness: 1, envMapIntensity: 0.22 }, [0.15, 1.1]), side = mat({ color: 0x23262b, roughness: 0.7, envMapIntensity: 0.4 }, [0.3, 0.5]), web = mat({ color: 0x3f423a, roughness: 0.95, envMapIntensity: 0.3, side: THREE.DoubleSide }, [0.2, 0.5]);
    const steel = mat({ color: 0xa9adb0, roughness: 0.32, metalness: 0.85, envMapIntensity: 0.9 }), black = mat({ color: 0x1a1b1d, roughness: 0.6 }), alu = mat({ color: 0x8b9094, roughness: 0.45, metalness: 0.7, envMapIntensity: 0.7 });
    const mesh = (p, g, m, pos = [0, 0, 0], rot = [0, 0, 0]) => { const o = new THREE.Mesh(g, m); o.position.set(...pos); o.rotation.set(...rot); o.castShadow = o.receiveShadow = true; p.add(o); return o; };
    const cyl = (r, h, r2 = r, n = 18) => new THREE.CylinderGeometry(r, r2, h, n);
    // cushion: rounded block with a crowned face; axis 1 = crown up, 2 = crown towards +Z
    const smooth = (g) => { g.deleteAttribute('uv'); g.deleteAttribute('normal'); const q = mergeVertices(g, 1e-5); q.computeVertexNormals(); return q; };
    const pad = (w, h, d, r, crown, axis) => { const g = new RoundedBoxGeometry(w, h, d, 8, r), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const u = p.getX(i) / (w / 2), v = axis === 1 ? p.getZ(i) / (d / 2) : p.getY(i) / (h / 2), q = axis === 1 ? p.getY(i) : p.getZ(i), k = Math.max(0, 1 - u ** 4) * Math.max(0, 1 - v ** 4) * crown; if (q > 0) axis === 1 ? p.setY(i, q + k) : p.setZ(i, q + k); } return smooth(g); };
    // webbing along a curve; outward normal turning from n0 to n1 on the way
    const strap = (pts, w, n0, n1 = n0, t = 0.0022) => {
      const c = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'centripetal'), N = 48, V = [], a0 = new THREE.Vector3(...n0).normalize(), a1 = new THREE.Vector3(...n1).normalize(), n = new THREE.Vector3(), T = new THREE.Vector3(), B = new THREE.Vector3(), O = new THREE.Vector3();
      for (let i = 0; i <= N; i++) { const p = c.getPoint(i / N); c.getTangent(i / N, T); n.lerpVectors(a0, a1, i / N); B.crossVectors(T, n).normalize(); O.crossVectors(B, T).normalize(); for (const [a, b] of [[-1, 0], [-1, 1], [1, 1], [1, 0]]) V.push(p.x + B.x * a * w / 2 + O.x * b * t, p.y + B.y * a * w / 2 + O.y * b * t, p.z + B.z * a * w / 2 + O.z * b * t); }
      // flat across, smooth along: own vertices for each of the four sides
      const P = [], J = []; for (let k = 0; k < 4; k++) { const o = P.length / 3; for (let i = 0; i <= N; i++) for (const q of [k, (k + 1) % 4]) { const j = (i * 4 + q) * 3; P.push(V[j], V[j + 1], V[j + 2]); } for (let i = 0; i < N; i++) { const a = o + i * 2; J.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); } }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(J); g.computeVertexNormals(); return g;
    };
    this.pedals = [];
    for (const X of [0.277, -0.277]) {
      const S = new THREE.Group(); S.position.set(X, 0, 0); G.add(S);
      mesh(S, pad(0.42, 0.115, 0.27, 0.035, 0.012, 1), cloth, [0, -0.432, -1.09], [-0.06, 0, 0]);
      for (const k of [-1, 1]) { mesh(S, pad(0.166, 0.115, 0.2, 0.034, 0.01, 1), cloth, [k * 0.127, -0.424, -1.312], [-0.1, 0, 0]); mesh(S, new RoundedBoxGeometry(0.026, 0.1, 0.42, 4, 0.012), side, [k * 0.211, -0.44, -1.19]); }
      const back = new THREE.Group(); back.position.set(0, -0.16, -0.86); back.rotation.x = 0.2; S.add(back);
      mesh(back, new RoundedBoxGeometry(0.43, 0.6, 0.05, 4, 0.024), side, [0, 0.02, 0.035]).name = 'shell';
      const face = Math.PI; for (const [y, h] of [[-0.16, 0.2], [0.05, 0.2], [0.23, 0.14]]) mesh(back, pad(0.27, h, 0.07, 0.026, 0.01, 2), cloth, [0, y, -0.012], [0, face, 0]); for (const k of [-1, 1]) mesh(back, pad(0.07, 0.56, 0.09, 0.03, 0.006, 2), cloth, [k * 0.172, 0.02, -0.018], [0, face, 0]);
      // five-point harness, laid out on the seat: lap straps, shoulder straps, crotch strap, rotary buckle
      const by = -0.35, bz = -1.13;
      for (const k of [-1, 1]) {
        mesh(S, strap([[k * 0.225, -0.44, -1.0], [k * 0.205, -0.368, -1.03], [k * 0.13, -0.356, -1.09], [k * 0.03, by - 0.004, bz]], 0.045, [0, 1, 0]), web);
        mesh(S, strap([[k * 0.075, 0.16, -0.795], [k * 0.07, 0.12, -0.868], [k * 0.066, -0.05, -0.93], [k * 0.06, -0.27, -0.985], [k * 0.045, -0.352, -1.04], [k * 0.014, by - 0.002, bz + 0.012]], 0.042, [0, 0.35, -1], [0, 1, -0.15]), web);
        mesh(S, new RoundedBoxGeometry(0.03, 0.005, 0.05, 2, 0.002), steel, [k * 0.13, -0.3535, -1.09], [-0.02, k * 0.55, k * 0.1]);
      }
      mesh(S, strap([[0, by - 0.004, bz - 0.02], [0, -0.362, -1.19], [0, -0.4, -1.235], [0, -0.47, -1.245]], 0.04, [0, 1, -0.2]), web);
      mesh(S, cyl(0.031, 0.014, 0.034, 28), alu, [0, by + 0.005, bz]); mesh(S, cyl(0.022, 0.006, 0.024, 28), black, [0, by + 0.014, bz]); mesh(S, new RoundedBoxGeometry(0.036, 0.004, 0.007, 2, 0.002), steel, [0, by + 0.018, bz], [0, 0.6, 0]);
      // hanging rudder pedals with ribbed pads (toe brakes)
      for (const k of [-1, 1]) {
        const P = new THREE.Group(); P.position.set(k * 0.078, -0.27, -2.03); S.add(P);
        mesh(P, new RoundedBoxGeometry(0.014, 0.16, 0.02, 2, 0.004), alu, [0, -0.075, 0]);
        const T = new THREE.Group(); T.position.set(0, -0.155, 0.014); T.rotation.x = -0.35; P.add(T); mesh(T, new RoundedBoxGeometry(0.086, 0.112, 0.01, 3, 0.004), alu); for (let i = 0; i < 6; i++) mesh(T, new RoundedBoxGeometry(0.078, 0.007, 0.005, 1, 0.002), black, [0, -0.042 + i * 0.0168, 0.0065]);
        this.pedals.push({ P, T, k });
      }
      mesh(S, cyl(0.009, 0.3), steel, [0, -0.27, -2.03], [0, 0, P2]);
    }
  }

  _pedals(yaw, brake) { for (const { P, T, k } of this.pedals) { P.rotation.x = k * clamp(yaw || 0, -1, 1) * 0.32; T.rotation.x = -0.35 - brake * 0.3; } }

  // hit box of an object; side: only its copy right (> 0) or left (< 0) of the centre line
  _obj(inst, obj, side, pad, min) {
    const i = new RegExp(`^${inst}$`), o = new RegExp(`^${obj}$`), b = new THREE.Box3();
    for (const x of this.pit.boxes) if (i.test(x.inst) && o.test(x.obj) && (!side || (x.b.min.x + x.b.max.x) * side > 0)) b.union(x.b);
    if (b.isEmpty()) { console.warn('G115 cockpit: no object', inst, obj); return null; }
    const c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3());
    return { pos: c.toArray(), size: [Math.max(min, s.x + pad), Math.max(min, s.y + pad), Math.max(min, s.z + pad)] };
  }

  _buildControls() {
    const sys = this.sys, fm = this.fm, A = this.anim, st = () => sys.state, on = (v) => (v ? 'ON' : 'OFF');
    const at = (inst, obj, spec, pad = 0.003, min = 0.01, side = 0) => { const b = this._obj(inst, obj, side, pad, min); return b && this.addControl({ cursor: 'pointer', ...b, ...spec }); };
    const knob = (inst, obj, guide, label, step, pad = 0.004, min = 0.014, side = 0) => at(inst, obj, { guide, cursor: 'ew-resize', label, click: (l, e) => step(l.x > 0 ? 1 : -1, e?.shiftKey), wheel: (s, e) => step(s, e?.shiftKey) }, pad, min, side);
    const get = (p) => p.split('.').reduce((a, k) => a?.[k], st());
    const sw = (obj, guide, name, path) => at('SwitchPanel', obj, { guide, label: () => `${name} ${on(get(path))}`, click: () => sys.toggle(path) }, 0.006, 0.0155);
    // ---- switch row below the panel
    at('SwitchPanel', 'Switch-Battery', { guide: 'Battery', label: () => `BATTERY ${on(st().electrical.battery)}`, click: () => { sys.toggle('electrical.battery'); sys.set('electrical.bat2', st().electrical.battery); } }, 0.006, 0.0155);
    at('SwitchPanel', 'Switch-Generator', { guide: 'Generator', cursor: 'ns-resize', label: () => `GENERATOR ${on(st().electrical.gen1)} (alt yarı RESET)`, click: (l) => { if (l.y < -0.25) { A.genReset = 0.6; sys.set('electrical.gen1', false); } else sys.toggle('electrical.gen1'); } }, 0.006, 0.0155);
    sw('Switch-Fuel', 'Fuel pump', 'FUEL PUMP', 'engine.pump'); sw('Switch-Avionics', 'Avionics', 'AVIONIC MASTER', 'electrical.avionics'); sw('Switch-PitotHeat', 'Pitot heat', 'PITOT HEAT', 'pitotHeat');
    sw('Switch-LdgLight', 'Landing light', 'LANDING LIGHT', 'lights.landing'); sw('Switch-NavLight', 'Nav lights', 'NAV LIGHTS', 'lights.nav');
    at('SwitchPanel', 'Switch-Starter', { guide: 'Starter', label: () => 'STARTER: basınca motor tutana dek (en çok 3 sn) çevirir', click: () => { A.starter = 0.35; sys.press('engine1.start'); } }, 0.006, 0.016);
    const mag = (d) => sys.set('engine.magnetos', clamp(Math.min(3, st().engine.magnetos) + d, 0, 3));
    at('SwitchPanel', 'Switch-Magneto', { guide: 'Magnetos', cursor: 'ew-resize', label: () => `MANYETO ${MAGS[Math.min(3, st().engine.magnetos)]} (sağ yarı = ileri; marş ayrı düğmede)`, click: (l) => mag(l.x > 0 ? 1 : -1), wheel: mag }, 0.004, 0.03);
    const strobe = (v) => sys.set('strobeSel', v);
    at('SwitchPanel', 'Switch-Strobe', { guide: 'Strobes', cursor: 'ns-resize', label: () => `STROBE ${['KIRMIZI', 'OFF', 'BEYAZ'][(st().strobeSel || 0) + 1]} (üst yarı beyaz, alt yarı kırmızı)`, click: (l) => strobe(clamp((st().strobeSel || 0) + (l.y > 0 ? 1 : -1), -1, 1)), wheel: (s) => strobe((st().strobeSel || 0) + s) }, 0.006, 0.0155);
    at('SwitchPanel', 'Switch-InstLight', { guide: 'Instrument lights', label: () => `INSTRUMENT LIGHTS ${on(A.instLt)}`, click: () => { A.instLt = A.instLt ? 0 : 1; } }, 0.006, 0.0155);
    const dim = (obj, guide, name, g, set) => knob('SwitchPanel', obj, guide, () => `${name} %${Math.round(g() * 100)}`, (s) => set(clamp(g() + s * 0.1, 0, 1)), 0.003, 0.016);
    dim('DimmerPanelKnob', 'Panel lights', 'PANEL ışığı', () => A.dimPanel, (v) => (A.dimPanel = v)); dim('DimmerInstrKnob', 'Instrument dimmer', 'INSTR ışığı', () => st().lights.panel || 0, (v) => sys.set('lights.panel', v)); dim('DimmerMapKnob', 'Map light', 'Harita lambası', () => A.dimMap, (v) => (A.dimMap = v));
    at('SwitchPanel', 'Mute', { guide: 'Mute', label: () => `MUTE ${st().mute ? 'ON: perdövites kornası susturuldu' : 'OFF'}`, click: () => { st().mute = !st().mute; } }, 0.002, 0.014);
    for (const [o, n, t] of BREAKERS) at(o === 'BMute' || o === 'BHSI' || /^(BAltEnc|BXPDR|BNav1|BCom1|BAvionicBus1)$/.test(o) ? 'SwitchPanel' : 'panel', o, { guide: 'CB ' + t, label: () => `Sigorta ${t}: ${sys.cb(n) ? 'takılı' : 'ÇEKİK'}`, click: () => sys.toggle('cb.' + n) }, 0.003, 0.0125);
    // ---- quadrant and tunnel
    const lever = (obj, guide, name, g, set) => { const b = this._obj('panel', obj, 0, 0.004, 0.02); if (!b) return null; return this.addControl({ pos: b.pos, size: [0.026, 0.045, 0.045], guide, cursor: 'ns-resize', label: () => `${name()} (sürükle / teker)`, click: (l) => set(clamp(g() + (l.y > 0 ? 0.1 : -0.1), 0, 1)), wheel: (s) => set(clamp(g() + s * 0.05, 0, 1)), drag: (dy) => set(clamp(g() - dy / 220, 0, 1)) }); };
    this.levers = [
      [lever('ThrottleLever', 'Throttle', () => `THROTTLE %${Math.round((fm.controls.throttle || 0) * 100)}`, () => fm.controls.throttle || 0, (v) => { fm.controls.throttle = v; sys.set('engine.throttle', v); }), 'ThrottleLever'],
      [lever('PropLever', 'Propeller', () => `PROPELLER ${Math.round(sys.main.govRpm())} dev/dk`, () => st().engine.prop ?? 1, (v) => sys.set('engine.prop', v)), 'PropLever'],
      [lever('MixLever', 'Mixture', () => `MIXTURE %${Math.round((st().engine.mixture ?? 0) * 100)}${A.gateCmd ? ' · kilit açık' : ''}: tam geri = CUT OFF, önce yandaki kilidi aç`, () => st().engine.mixture ?? 0, (v) => { const m = st().engine.mixture ?? 0; sys.set('engine.mixture', v < 0.3 && !A.gateCmd && m >= 0.3 ? 0.3 : v); }), 'MixLever'],
    ];
    at('panel', 'MixtureGate', { guide: 'Mixture gate', label: () => `Karışım kolu kilidi ${A.gateCmd ? 'AÇIK (CUT OFF serbest)' : 'KAPALI'}`, click: () => { A.gateCmd = !A.gateCmd; } }, 0.003, 0.014);
    const trim = (d) => (fm.controls.trim = clamp((fm.controls.trim || 0) + d, -1, 1));
    { const b = this._obj('panel', 'TrimWheel', 0, 0.006, 0.026); if (b) for (const k of [-1, 1]) this.addControl({ pos: [b.pos[0], b.pos[1], b.pos[2] + k * b.size[2] / 4], size: [b.size[0], b.size[1], b.size[2] / 2], guide: k < 0 ? 'Elevator trim' : 'Elevator trim up', cursor: 'ns-resize', label: () => `Trim %${Math.round((fm.controls.trim || 0) * 100)} (tekerin ${k < 0 ? 'ön yarısı = burun aşağı' : 'arka yarısı = burun yukarı'}; fare tekeri de olur)`, click: () => trim(k * 0.04), wheel: (s) => trim(s * 0.02), drag: (dy) => trim(dy / 300) }); }
    { const b = this._obj('panel', '(TankSelect|TankBoth)', 0, 0.004, 0.02), set = (d) => sys.set('fuel.selector', SEL[clamp(SEL.indexOf(st().fuel.selector) + d, 0, 2)]); if (b) this.addControl({ ...b, guide: 'Fuel selector', cursor: 'ew-resize', label: () => `Yakıt seçici ${SELNAME[st().fuel.selector] || st().fuel.selector}`, click: (l) => set(l.x > 0 ? 1 : -1), wheel: set }); }
    at('panel', 'FuelCock', { guide: 'Fuel cock', label: () => `Ana yakıt musluğu ${st().fuel.cock ? 'AÇIK' : 'KAPALI'}`, click: () => sys.toggle('fuel.cock') }, 0.012, 0.03);
    const F = fm.spec.flapNotches, fi = () => F.reduce((b, n, i) => (Math.abs(n - fm.controls.flaps) < Math.abs(F[b] - fm.controls.flaps) ? i : b), 0), flap = (d) => { fm.controls.flaps = F[clamp(fi() + d, 0, F.length - 1)]; };
    at('panel', 'FlapSwitch', { guide: 'Flaps', cursor: 'ns-resize', label: () => `FLAP ${fm.spec.flapNames[fi()]} (üst yarı = yukarı, alt yarı = aşağı)`, click: (l) => flap(l.y > 0 ? -1 : 1), wheel: (s) => flap(-s) }, 0.004, 0.022);
    at('panel', 'AlternAir', { guide: 'Alternate air', label: () => `ALTERNATE AIR ${st().engine.carbHeat ? 'AÇIK' : 'KAPALI'}`, click: () => sys.toggle('engine.carbHeat') }, 0.003, 0.018);
    at('panel', 'BrakeLever', { guide: 'Parking brake', label: () => `PARK FRENİ ${fm.controls.parkingBrake ? 'ÇEKİLİ' : 'bırakıldı'}`, click: () => { fm.controls.parkingBrake = !fm.controls.parkingBrake; } }, 0.004, 0.016);
    for (const [o, k, t] of [['BlowerLever', 'blower', 'BLOWER'], ['TempLever', 'temp', 'CABIN HEAT']]) at('panel', o, { guide: t, cursor: 'ns-resize', label: () => `${t} %${Math.round((A[k + 'C'] || 0) * 100)}`, click: () => { A[k + 'C'] = (A[k + 'C'] || 0) >= 1 ? 0 : (A[k + 'C'] || 0) + 0.5; }, wheel: (s) => { A[k + 'C'] = clamp((A[k + 'C'] || 0) + s * 0.25, 0, 1); } }, 0.002, 0.012);
    // ---- instruments
    const baro = (s, f) => sys.set('altimeter.baro', st().altimeter.baro + s * (f ? 0.1 : 0.01)), bl = () => `Altimetre ayarı ${Math.round(st().altimeter.baro * 33.8639)} hPa · ${st().altimeter.baro.toFixed(2)} inHg`;
    knob('Altimeter', 'PressureSet', 'Altimeter setting', bl, baro, 0.004, 0.016, 1); knob('Altimeter', 'PressureSet', 'Altimeter setting (left)', bl, baro, 0.004, 0.016, -1);
    for (const [i, k, t] of [['AI', 'g1', 'Sağ ufuk'], ['AI1', 'g2', 'Sol ufuk']]) at(i, 'CageKnob', { guide: k === 'g1' ? 'Attitude cage' : 'Attitude cage (left)', label: () => `${t} kilidi (CAGE) ${A['cage' + k] ? 'KİLİTLİ' : 'serbest'}`, click: () => { A['cage' + k] = !A['cage' + k]; } }, 0.004, 0.016);
    const obs = (n) => (s, f) => sys.set(`nav${n}.obs`, wrap360(st()[`nav${n}`].obs + s * (f ? 10 : 1)));
    knob('ki525a', 'OBSSelector', 'HSI course', () => `HSI rota (CRS) ${deg3(st().nav1.obs)}°`, obs(1)); knob('ki525a', 'HDGSelector', 'Heading bug', () => `HSI baş işareti (HDG) ${deg3(st().ap.hdgBug)}°`, (s, f) => sys.set('ap.hdgBug', wrap360(st().ap.hdgBug + s * (f ? 10 : 1))));
    knob('KI204', 'OBS', 'NAV2 OBS', () => `NAV2 OBS ${deg3(st().nav2.obs)}°`, obs(2));
    at('GMeter', 'Reset', { guide: 'G meter reset', label: () => `İvmeölçer: en çok ${(st().gMax ?? 1).toFixed(1)} g, en az ${(st().gMin ?? 1).toFixed(1)} g (tıkla: sıfırla)`, click: () => sys.press('gmeter.reset') }, 0.004, 0.014);
    at('ka51b', 'auto', { guide: 'Compass slaving', label: () => `KA 51B: ${A.slaved ? 'SLAVE (pusulaya bağlı)' : 'FREE (serbest gyro)'}`, click: () => { A.slaved = A.slaved ? 0 : 1; if (A.slaved) A.free = 0; } }, 0.003, 0.0105);
    at('ka51b', 'direction\\.[lr]', { guide: 'Compass slew', cursor: 'ew-resize', label: () => `HSI başını çevir (yalnız FREE): ${deg3(A.hsi)}°`, click: (l) => { A.slew = l.x > 0 ? 1 : -1; A.slewT = 0.25; if (!A.slaved) A.free = wrap180((A.free || 0) + (l.x > 0 ? 3 : -3)); }, wheel: (s) => { if (!A.slaved) A.free = wrap180((A.free || 0) + s); } }, 0.003, 0.0105);
    // ---- radios
    // outer knob whole MHz, inner knob channel steps; both wrap inside the band
    const band = (r) => (r[0] === 'c' ? [118, 136, 0.025] : [108, 117, 0.05]), mhz = (r, d) => { const [a, b] = band(r), v = st()[r].standby, i = Math.floor(v + 1e-6); sys.set(r + '.standby', a + ((i - a + d + (b - a + 1)) % (b - a + 1)) + (v - i)); }, khz = (r, d) => { const q = band(r)[2], v = st()[r].standby, i = Math.floor(v + 1e-6), n = Math.round(1 / q); sys.set(r + '.standby', i + ((Math.round((v - i) / q) + d + n) % n) * q); };
    const tune = (inst, radio, outer, inner, swap, guide, name) => {
      knob(inst, outer, guide + ' MHz', () => `${name} bekleyen ${st()[radio].standby.toFixed(radio[0] === 'c' ? 3 : 2)} (dış düğme: MHz)`, (s) => mhz(radio, s), 0.003, 0.012);
      const b = this._obj(inst, inner, 0, 0.002, 0.01); if (b) { b.pos[2] += 0.004; this.addControl({ ...b, guide: guide + ' kHz', cursor: 'ew-resize', label: () => `${name} bekleyen ${st()[radio].standby.toFixed(radio[0] === 'c' ? 3 : 2)} (iç düğme: kHz)`, click: (l) => khz(radio, l.x > 0 ? 1 : -1), wheel: (s) => khz(radio, s) }); }
      at(inst, swap, { guide: guide + ' swap', label: () => `${name} etkin ${st()[radio].active.toFixed(radio[0] === 'c' ? 3 : 2)} ⇄ bekleyen`, click: () => sys.press(radio + '.swap') }, 0.003, 0.012);
    };
    tune('KX155A', 'com1', 'CommOuter', 'CommInner', 'CommSwap', 'COM1', 'COM1'); tune('KX155A', 'nav1', 'NavOuter', 'NavInner', 'NavSwap', 'NAV1', 'NAV1'); tune('KN53', 'nav2', 'OuterKnob1', 'InnerKnob1', 'NavSwap', 'NAV2', 'NAV2');
    for (const [i, o, k, t] of [['KX155A', 'CommVol', 'comm0', 'COM1'], ['KX155A', 'NavVol', 'nav0', 'NAV1'], ['KN53', 'NavVol', 'nav1', 'NAV2']]) knob(i, o, t + ' volume', () => `${t} ses %${Math.round(A.vol[k] * 100)}`, (s) => (A.vol[k] = clamp(A.vol[k] + s * 0.1, 0, 1)), 0.003, 0.012);
    const digit = (i, s) => { const d = String(st().xpdr.code).padStart(4, '0').split('').map(Number); d[i] = (d[i] + s + 8) % 8; sys.set('xpdr.code', d.join('')); };
    ['Knob1000', 'Knob100', 'Knob10', 'Knob1'].forEach((o, i) => knob('KT76A', o, 'XPDR ' + (i + 1), () => `Transponder ${st().xpdr.code} (${i + 1}. hane)`, (s) => digit(i, s), 0.006, 0.016));
    knob('KT76A', 'KnobMode', 'XPDR mode', () => `Transponder ${st().xpdr.mode}`, (s) => sys.adjust('xpdr.mode', s), 0.006, 0.016); at('KT76A', 'Ident', { guide: 'IDENT', label: () => 'Transponder IDENT', click: () => sys.press('xpdr.ident') }, 0.004, 0.01);
    knob('DME', 'button', 'DME', () => `DME ${DMES[A.dme]}`, (s) => { A.dme = clamp(A.dme + s, 0, 3); }, 0.004, 0.016);
    for (const [o, k, t] of [['Com1B', 'com1', 'COM1'], ['Com2B', 'com2', 'COM2'], ['Com3B', 'com3', 'COM3'], ['Nav1B', 'nav1', 'NAV1'], ['Nav2B', 'nav2', 'NAV2'], ['MkrB', 'mkr', 'MKR'], ['AdfB', 'adf', 'ADF'], ['DmeB', 'dme', 'DME'], ['AuxB', 'aux', 'AUX'], ['MoniB', 'moni', 'MONI']]) at('KMA26', o, { guide: 'Audio ' + t, label: () => `KMA 26 ${t} ${on(A.kma[k])}`, click: () => { A.kma[k] = !A.kma[k]; } }, 0.001, 0.01);
    knob('KMA26', 'OuterKnob2', 'Audio MIC', () => `KMA 26 MIC: ${['COM 1', 'COM 2', 'COM 3'][A.prim + 1] || 'COM 1'}`, (s) => { A.prim = clamp(A.prim + s, -1, 1); }, 0.003, 0.014);
    knob('KMA26', 'Switch1', 'Marker sensitivity', () => `Marker hassasiyeti ${['LO', 'TEST', 'HI'][A.sens + 1]}`, (s) => { A.sens = clamp(A.sens + s, -1, 1); }, 0.002, 0.009); knob('KMA26', 'Switch2', 'Intercom', () => `İnterkom ${['ALL', 'CREW', 'PILOT'][A.crew + 1]}`, (s) => { A.crew = clamp(A.crew + s, -1, 1); }, 0.002, 0.009);
    at('KMA26', 'MkrMute', { guide: 'Marker mute', label: () => 'Marker sesini sustur', click: () => { A.mkrMute = 5; } }, 0.002, 0.008);
    // GPS: power, page, buttons
    knob('ZKV500', 'knob\\.POWER', 'GPS power', () => `GPS ${A.gps ? 'AÇIK' : 'KAPALI'}`, () => { A.gps = A.gps ? 0 : 1; }, 0.002, 0.013); const page = (s) => { this.scr.page = (this.scr.page + s + 3) % 3; };
    knob('ZKV500', 'knob\\.MODE', 'GPS page', () => `GPS sayfası: ${['NAV', 'POZİSYON', 'EN YAKIN'][this.scr.page]}`, page, 0.002, 0.013);
    const list = (s) => { this.scr.row = clamp(this.scr.row + s, 0, 4); }; knob('ZKV500', 'knob\\.LEFT', 'GPS list', () => 'GPS: EN YAKIN listesinde satır', list, 0.002, 0.013); knob('ZKV500', 'knob\\.RIGHT', 'GPS range', () => 'GPS: listede satır', list, 0.002, 0.013);
    at('ZKV500', 'button\\.ENTER', { guide: 'GPS enter', label: () => 'GPS ENTER: seçili meydanı hedef yap', click: () => this.scr.enter() }, 0.002, 0.009); at('ZKV500', 'button\\.ESCAPE', { guide: 'GPS escape', label: () => 'GPS ESC: hedefi bırak, en yakın meydana dön', click: () => this.scr.escape() }, 0.002, 0.009); at('ZKV500', 'button\\.START', { guide: 'GPS start', label: () => 'GPS START: NAV sayfası', click: () => { this.scr.page = 0; } }, 0.002, 0.009);
    // warning panel, ELT
    at('WarningPanel', 'Test', { guide: 'Warning test', label: () => 'Uyarı lambaları TEST', click: () => { A.test = 1.6; } }, 0.004, 0.012); at('WarningPanel', 'DayNightSwitch', { guide: 'Warning dimmer', label: () => `Uyarı lambaları ${A.dimWarnC ? 'GECE (kısık)' : 'GÜNDÜZ'}`, click: () => { A.dimWarnC = A.dimWarnC ? 0 : 1; } }, 0.003, 0.014);
    at('ELT', 'Enable', { guide: 'ELT', label: () => `ELT ${A.elt ? 'YAYINDA (eğitim: yalnız lamba)' : 'ARMED'}`, click: () => { A.elt = 1; } }, 0.003, 0.0095); at('ELT', 'Reset', { guide: 'ELT reset', label: () => 'ELT RESET', click: () => { A.elt = 0; } }, 0.003, 0.0095);
    // canopy handle zone
    this.addControl({ pos: [0, 0.44, -1.52], size: [0.16, 0.05, 0.07], guide: 'Canopy', label: () => `Kanopi ${this.ac.doorCmd ? 'AÇIK' : 'KAPALI'} (U; yalnız yerde)`, click: () => { this.msg = this.ac.toggleCargoDoor(); } });
  }

  update(dt, r, inside) {
    if (!this._begun && r) { this._age = (this._age || 0) + (dt || 0); if (r.engineRunning) this.anim.gps = this.anim.dme = 1; this._begun = r.engineRunning || this._age > 2; } // a running start has the avionics set up
    this._r = r; this.inside = inside; if (!this.root) return;
    this._bindEnv();
    const cam = this.world?.camera; this.root.visible = inside || !cam || cam.position.distanceToSquared(this.ac.root.position) < 3600;
    if (!this.root.visible) return;
    if (!inside) { this._acc = (this._acc || 0) + (dt || 0); if ((this._n = (this._n || 0) + 1) % 4 && dt) return; dt = this._acc; this._acc = 0; }
    const st = this.sys.state, c = this.fm.controls, A = this.anim, D = dt || 0, E = (k, v, q = 12) => (A[k] = ease(A[k] ?? v, v, D, q)), cb = (n) => this.sys.cb(n), pow = !!(r?.powered ?? st.electrical.battery);
    E('pitch', c.pitch || 0); E('roll', c.roll || 0); E('yaw', c.yaw || 0);
    E('thr', c.throttle || 0, 14); E('prop', st.engine.prop ?? 1, 14); E('mix', st.engine.mixture ?? 0, 14); E('gate', A.gateCmd ? 1 : 0); E('flap', c.flaps || 0, 10);
    E('sel', SELPOS[st.fuel.selector] ?? 0, 9); E('cock', st.fuel.cock ? 0 : 1, 8); E('park', c.parkingBrake ? 1 : 0, 9); E('alt', st.engine.carbHeat ? 1 : 0, 9); E('blower', A.blowerC || 0, 9); E('temp', A.tempC || 0, 9); E('dimWarn', A.dimWarnC || 0);
    // gyros run up in ~20 s and coast down slowly
    const gy = (k, n) => { const t = pow && cb(n) ? 1 : 0; A[k] = !D ? t : clamp(A[k] + clamp(t - A[k], -D / 45, D / 9), 0, 1); }; if (r?.gyroSpeed != null) { gy('g1', 'attIndic1'); gy('g2', 'attIndic2'); gy('tc', 'tands'); }
    const hs = pow && cb('hsi') && st.electrical.avionics; E('hsiOn', hs ? 1 : 0, 3); if (hs) { const t = wrap360((A.slaved ? r?.heading ?? 0 : (r?.trueHeading ?? 0) + (A.free || 0))); A.hsi = D ? wrap360(A.hsi + wrap180(t - A.hsi) * Math.min(1, D * 6)) : t; }
    for (const k of ['starter', 'genReset', 'test', 'mkrMute']) if (A[k] > 0) A[k] = Math.max(0, A[k] - D); if (A.slewT > 0) { A.slewT -= D; if (A.slewT <= 0) A.slew = 0; }
    this.props.update(r, D);
    this._levers();
    this._pedals?.(A.yaw, Math.max(c.brake || 0, 0));
    const night = clamp(this.world?.sky?.night ?? (this.world?.isNight ? 1 : 0), 0, 1), pl = pow && cb('panelLights') ? A.dimPanel : 0, il = pow && cb('instrLights') && A.instLt ? Math.max(st.lights.panel || 0, 0.0) : 0;
    this.cab?.update(this.ac.root, this.world);
    this.cabinLight.intensity = (this.cab ? 0 : 0.07) * (1 - night) + 0.006 + pl * 0.02 * night; this.panelLight.intensity = pl * night * 0.5; this.mapLight.intensity = pow && cb('mapLight') ? A.dimMap * (0.15 + 0.35 * night) : 0;
    this.pit.update(D, il * (0.03 + 0.45 * night));
    this.scr.update(D, r, night, inside);
  }

  // hit zones follow the lever knobs
  _levers() {
    for (const L of this.levers || []) {
      const [m, obj] = L; if (!m) continue; const lv = (L[2] ||= this.pit.find(/^panel$/, new RegExp(`^${obj}$`))); if (!lv) continue;
      const p = (L[3] ||= m.position.clone()).clone(); for (const { g } of lv.chain) p.applyMatrix4(g.matrix);
      m.position.copy(p); m.updateMatrixWorld();
    }
  }
}
