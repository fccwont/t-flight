// Baron 58 cabin: the FlightGear B58-Baron cabin, panel, King radios and instruments (assets/models/b58_pit.glb,
// GPL-2.0, tools/gltf/pack_b58.mjs) + what that model lacks: our KAP 140 in the empty slot of the radio stack, the
// GPS 196 pages, fuel selector handles, parking brake handle and the volt / load meter pointers.
// Built on the C172 FG cockpit (same pointer / guide / highlight contract).
// pit frame: X right, Y up, Z aft (FG y, z, x); body = pit + (0, -CGZ, -CGX). The cabin stays visible from outside.
import * as THREE from 'three';
import { C172FGCockpit } from '../c172/c172FGCockpit.js';
import { SR71FGPit } from '../../f22/sr71fgpit.js';
import { Kap140 } from '../kap140.js';
import { microSurface } from '../pitLook.js';
import { CabinLight } from '../cabinLight.js';
import { B58Props } from './b58Props.js';
import { B58Gps } from './b58Gps.js';

const URL_PIT = new URL('../../../assets/models/b58_pit.glb', import.meta.url).href;
const KAP = { x: 0.1, y: 0.4385, z: 2.8285, w: 0.158, h: 0.0385 };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const wrap360 = (a) => ((a % 360) + 360) % 360;
const ease = (v, t, dt, k) => v + (t - v) * (dt ? Math.min(1, dt * k) : 1);

// what the areas of the texture sheets are made of (cabinLight.js)
const SURFACES = [
  [/^interior/, { base: 'headliner', rects: [[0, 0.594, 0.232, 1, 'leather'], [0.233, 0.778, 0.447, 1, 'leather'], [0.65, 0.742, 1, 1, 'carpet'], [0.448, 0.49, 0.596, 0.67, 'carpet'], [0.17, 0.297, 0.985, 0.425, 'cloth', { rough: 1 }], [0, 0.14, 0.12, 0.33, 'cloth'], [0.234, 0.64, 0.436, 0.772, 'plastic', { rough: 0.28, bump: 0.05 }]] }],
  [/^object4/, { base: 'crinkle', rects: [[0, 0, 0.94, 0.328, 'plastic', { rough: 0.5, bump: 0.1 }]] }],
  [/^object8/, 'crinkle'], [/^yoke/, 'plastic'],
];

export class B58Cockpit extends C172FGCockpit {
  constructor(o) {
    super(o);
    this.viewPitch = -0.17;
    this.off = new THREE.Vector3(0, -this.ac.CGZ, -this.ac.CGX);
    Object.assign(this.anim, { gear: 1, flap: 0, cowl: [1, 1], sel: [0, 0], pb: 0, dmeKts: 1 });
  }

  async load(progress = () => {}) {
    progress(0.1, 'Kokpit yükleniyor…');
    const root = (this.root = new THREE.Group());
    root.name = 'b58-cockpit';
    root.position.copy(this.off);
    const pitG = (this.model = new THREE.Group());
    root.add(pitG);
    this.ac.root.add(root);
    root.updateMatrixWorld(true);
    this.props = new B58Props({ sys: this.sys, fm: this.fm, world: this.world, anim: this.anim });
    this.pit = new SR71FGPit({
      parent: pitG, get: this.props.get, world: this.world, url: URL_PIT, offset: [0, 0, 0], name: 'b58-cabin', knob: true,
      drop: /\|click-/, castShadow: true, envIntensity: 0.6,
      // the light grey yoke shares its texture sheet with the dials: own material, so that the dial glow leaves it out
      prep: (m) => m.traverse((o) => { if (o.isMesh && (o.userData.inst || o.parent.userData.inst) === 'LeftYoke') { o.material = o.material.clone(); o.material.name = 'yoke'; } }),
      dialMat: (m) => /atlas|alt|hsi|tc04|KI227|kx165|kr87|dme|annun|gear-dn|transit|flaps/i.test(m.name || ''), dialGlow: [0.5, 0.43, 0.32],
    });
    await this.pit.load();
    this.aniso = this.world?.renderer?.capabilities?.getMaxAnisotropy?.() || 8;
    this._look();
    const kw = new THREE.Group();
    kw.position.set(KAP.x, KAP.y, KAP.z);
    kw.rotation.y = Math.PI; // Kap140.build turns its group by π; the pit panel faces +Z
    pitG.add(kw);
    this.kap = new Kap140({ sys: this.sys, setup: (m) => this.world?.setupMaterial?.(m), anisotropy: this.aniso });
    this.kap.build(kw, { x: 0, y: 0, z: 0 });
    pitG.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(pitG.matrixWorld).invert();
    const kb = new THREE.Box3().setFromObject(kw).applyMatrix4(inv), ks = kb.getSize(new THREE.Vector3()), kc = kb.getCenter(new THREE.Vector3());
    const fit = Math.min(KAP.w / ks.x, KAP.h / ks.y);
    kw.scale.setScalar(fit);
    kw.position.x -= fit * (kc.x - KAP.x); kw.position.y -= fit * (kc.y - KAP.y);
    kw.updateMatrix();
    this._kapM = kw.matrix.clone(); this._kapS = fit;
    this.gps = new B58Gps({ parent: pitG, world: this.world, sys: this.sys, fm: this.fm, rect: { x: 0.248, y: 0.410, z: 2.8375, w: 0.068, h: 0.056 } });
    const before = new Set(pitG.children); this._ownParts(pitG);
    this.cab?.adopt(this.pit.model, [kw, ...pitG.children.filter((o) => !before.has(o))]);
    // daylight bounce in the cabin + a warm flood on the panel at night
    this.cabinLight = new THREE.PointLight(0xfff4e6, 0, 3.6, 1.2); this.cabinLight.position.set(0, 0.72, 3.5);
    this.cabinLight2 = new THREE.PointLight(0xfff4e6, 0, 3.6, 1.2); this.cabinLight2.position.set(0, 0.68, 4.7);
    this.panelLight = new THREE.SpotLight(0xffcf9c, 0, 1.4, 1.25, 0.8, 1); this.panelLight.position.set(-0.02, 0.56, 3.0); this.panelLight.target.position.set(-0.02, 0.2, 2.76);
    pitG.add(this.cabinLight, this.cabinLight2, this.panelLight, this.panelLight.target);
    this._buildControls();
    const hg = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));
    this.highlight = new THREE.LineSegments(hg, new THREE.LineBasicMaterial({ color: 0x7fd8ff, transparent: true, depthTest: false }));
    this.guideBox = new THREE.LineSegments(hg, new THREE.LineBasicMaterial({ color: 0xffd23f, transparent: true, depthTest: false }));
    this.highlight.renderOrder = this.guideBox.renderOrder = 30;
    this.highlight.visible = this.guideBox.visible = false;
    pitG.add(this.highlight, this.guideBox);
    progress(1, 'Kokpit hazır');
    return this;
  }

  // the FG file darkens most textures by its material colours (0.37 / 0.6): evened out, matt cabin materials
  _look() {
    const seen = new Set(), cab = (this.cab = CabinLight.of(this.root, { gain: 2.1 })), done = cab?.dress(this.root, SURFACES); // baked daylight + real surfaces
    this.root.traverse((o) => {
      if (!(o.isMesh || o.isBatchedMesh)) return;
      if (o.isBatchedMesh && !o.material.transparent) o.castShadow = true;
      for (const m of [].concat(o.material)) {
        if (seen.has(m)) continue;
        seen.add(m);
        if (m.map && m.map.anisotropy !== this.aniso) { m.map.anisotropy = this.aniso; m.map.needsUpdate = true; }
        if (done?.has(m)) continue;
        if (m.blending === THREE.AdditiveBlending) { m.roughness = 0.03; m.envMapIntensity = 0.3; continue; }
        const n = m.name || '';
        if (m.map) m.color.setScalar(/interior/.test(n) ? 0.62 : /object4/.test(n) ? 0.8 : /object8/.test(n) ? 0.85 : 0.9);
        if (/interior/.test(n)) { m.roughness = 0.82; m.envMapIntensity = 0.5; m.side = THREE.DoubleSide; microSurface(m, 0.25, 0.4); }
        else if (/object[48]/.test(n)) { m.roughness = 0.66; m.envMapIntensity = 0.45; microSurface(m, 0.25, 0.6); }
        else { m.roughness = Math.min(m.roughness, 0.55); m.envMapIntensity = 0.5; }
        m.needsUpdate = true;
      }
    });
  }

  _ownParts(g) {
    const mat = (o) => { const m = new THREE.MeshStandardMaterial(o); this.world?.setupMaterial?.(m); return m; };
    const black = mat({ color: 0x17181a, roughness: 0.5 }), red = mat({ color: 0xa3241b, roughness: 0.45 }), steel = mat({ color: 0x9a9da1, roughness: 0.32, metalness: 0.85 }), needle = mat({ color: 0xe9672a, roughness: 0.5, emissive: 0xe9672a, emissiveIntensity: 0 });
    const mesh = (geo, m, p, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; p.add(o); return o; };
    // fuel selectors on the floor plate: ON at 12 o'clock, CROSSFEED inboard, OFF outboard
    this.sel = [-0.0153, 0.0457].map((x) => {
      const h = new THREE.Group();
      h.position.set(x, -0.2875, 3.0555);
      mesh(new THREE.CylinderGeometry(0.0165, 0.018, 0.006, 28), black, h, 0, 0.003, 0);
      mesh(new THREE.BoxGeometry(0.0085, 0.011, 0.034), red, h, 0, 0.0105, -0.002);
      const tip = new THREE.ConeGeometry(0.0042, 0.009, 4); tip.rotateX(-Math.PI / 2);
      mesh(tip, red, h, 0, 0.0105, -0.023);
      g.add(h);
      return h;
    });
    // parking brake: T handle under the left subpanel
    this.pb = new THREE.Group(); this.pb.position.set(-0.3, 0.108, 2.815); g.add(this.pb);
    const rod = new THREE.CylinderGeometry(0.0028, 0.0028, 0.05, 10); rod.rotateX(Math.PI / 2); mesh(rod, steel, this.pb, 0, 0, 0);
    const tee = new THREE.CylinderGeometry(0.0052, 0.0052, 0.036, 14); tee.rotateZ(Math.PI / 2); mesh(tee, black, this.pb, 0, 0, 0.026);
    mesh(new THREE.BoxGeometry(0.06, 0.018, 0.004), black, g, -0.3, 0.110, 2.8155);
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 32;
    const c = cv.getContext('2d'); c.fillStyle = '#121314'; c.fillRect(0, 0, 256, 32); c.fillStyle = '#e6e4da'; c.font = '600 22px "Arial Narrow", Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('PARKING BRAKE', 128, 17);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
    const lab = new THREE.Mesh(new THREE.PlaneGeometry(0.056, 0.007), mat({ map: t, roughness: 0.6 })); lab.position.set(-0.3, 0.1215, 2.8205); g.add(lab);
    // alternator load (0..100 %) and bus volts pointers on the strip meter
    const bar = (w, h, x, y) => mesh(new THREE.BoxGeometry(w, h, 0.0012), needle, g, x, y, 2.8235);
    this.meters = { L: bar(0.011, 0.0011, -0.0645, 0.139), R: bar(0.011, 0.0011, -0.049, 0.139), V: bar(0.0011, 0.009, -0.071, 0.129) };
    this.needleMat = needle;
  }

  _buildControls() {
    const sys = this.sys, fm = this.fm, st = () => sys.state;
    const on = (v) => (v ? 'ON' : 'OFF');
    const get = (p) => p.split('.').reduce((o, k) => o?.[k], st());
    const at = (inst, obj, spec, pad, min) => {
      const b = this._box(new RegExp(`^${inst}$`), new RegExp(`^${obj}$`), pad, min);
      if (!b) { console.warn('B58 cockpit: no object', inst, obj); return null; }
      return this.addControl({ cursor: 'pointer', ...b, ...spec });
    };
    const toggle = (inst, obj, path, guide, name) => at(inst, obj, { guide, label: () => `${name} ${on(get(path))}`, click: () => sys.toggle(path) }, 0.006, 0.018);
    const ice = (inst, k, guide, name) => at(inst, 'gold_switch', { guide, label: () => `${name} ${on(st().ice[k])}`, click: () => (st().ice[k] = !st().ice[k]) }, 0.006, 0.018);
    toggle('battery_sw', 'blue_switch', 'electrical.battery', 'Battery', 'BATTERY MASTER');
    toggle('Left_alt_sw', 'blue_switch', 'electrical.gen1', 'Alternator L', 'Sol ALTERNATÖR');
    toggle('Right_alt_sw', 'blue_switch', 'electrical.gen2', 'Alternator R', 'Sağ ALTERNATÖR');
    toggle('avionics_sw', 'blue_switch', 'electrical.avionics', 'Avionics', 'AVIONICS MASTER');
    toggle('pitot_heat_sw', 'gold_switch', 'pitotHeat', 'Pitot heat', 'PITOT HEAT');
    ice('prop_heat_sw', 'prop', 'Prop heat', 'Pervane buz çözme'); ice('window_heat_sw', 'window', 'Windshield heat', 'Ön cam ısıtma'); ice('wing_heat_sw', 'surface', 'Surface deice', 'Kanat / kuyruk buz çözme');
    toggle('strobe_lights_sw', 'silver_switch', 'lights.strobe', 'STROBE', 'STROBE ışığı');
    toggle('beacon_lights_sw', 'silver_switch', 'lights.beacon', 'BEACON', 'BEACON ışığı');
    toggle('nav_lights_sw', 'silver_switch', 'lights.nav', 'NAV', 'NAV ışığı');
    toggle('taxi_lights_sw', 'silver_switch', 'lights.taxi', 'TAXI', 'TAXI ışığı');
    toggle('left_landing_lights_sw', 'silver_switch', 'lights.landingL', 'LAND', 'Sol LANDING ışığı');
    toggle('right_landing_lights_sw', 'silver_switch', 'lights.landingR', 'LAND R', 'Sağ LANDING ışığı');
    for (const i of [1, 2]) {
      const S = i === 1 ? 'Sol' : 'Sağ', E = i === 1 ? 'L' : 'R', side = i === 1 ? 'left' : 'right';
      toggle(`${side}_fuel_boost_pump_sw`, 'green_switch', `engine${i}.pump`, `Boost pump ${E}`, `${S} yakıt pompası (BOOST)`);
      // magneto rotary: OFF - R - L - BOTH - START (spring return)
      const pos = () => { const e = get('engine' + i); return e.magL && e.magR ? 3 : e.magL ? 2 : e.magR ? 1 : 0; };
      const turn = (d) => {
        const p = pos();
        if (d > 0 && p === 3) return sys.press(`engine${i}.start`);
        const n = clamp(p + d, 0, 3);
        sys.set(`engine${i}.magL`, n >= 2); sys.set(`engine${i}.magR`, n === 1 || n === 3);
      };
      const b = this._box(new RegExp(`^${side}_magneto_sw$`), /^mag_switch$/, 0.004, 0.026);
      const lab = () => { const e = sys.eng[i - 1]; return `${S} manyeto / marş: ${e.starter ? 'START (dönüyor)' : ['OFF', 'R', 'L', 'BOTH'][pos()]} (sağa tıkla: ileri, BOTH'tan sonra START)`; };
      b.size[0] = b.size[1] = 0.026;
      this.addControl({ ...b, guide: `Mag ${E}`, cursor: 'ew-resize', label: lab, click: (l) => turn(l.x > 0 ? 1 : -1), wheel: turn });
      this.addControl({ pos: [b.pos[0] + 0.021, b.pos[1] + 0.008, b.pos[2]], size: [0.014, 0.014, 0.016], guide: `Start ${E}`, cursor: 'pointer',
        label: () => { const e = sys.eng[i - 1]; return `${S} motor START ${e.starter ? '(dönüyor)' : e.running ? '(motor çalışıyor)' : pos() === 3 ? '(tıkla)' : '(önce manyeto BOTH)'}`; }, click: () => pos() === 3 && sys.press(`engine${i}.start`) });
      const h = this.sel[i - 1].position, SEL = () => (!get(`engine${i}.fuel`) ? 'OFF' : st().fuel.crossfeed ? 'CROSSFEED' : 'ON');
      this.addControl({ pos: [h.x, h.y + 0.012, h.z], size: [0.044, 0.03, 0.05], guide: `Fuel selector ${E}`, cursor: 'ew-resize', label: () => `${S} motor yakıt seçici: ${SEL()} (tıkla: ON/OFF · teker: crossfeed)`, click: () => sys.toggle(`engine${i}.fuel`), wheel: () => sys.toggle('fuel.crossfeed') });
      at('interior', i === 1 ? 'Mesh\\.149' : 'Mesh\\.148', { guide: `Cowl flap ${E}`, cursor: 'ns-resize', label: () => `${S} cowl flap ${get(`engine${i}.cowl`) > 0.5 ? 'AÇIK' : 'KAPALI'}`, click: () => sys.set(`engine${i}.cowl`, get(`engine${i}.cowl`) > 0.5 ? 0 : 1), wheel: (s) => sys.set(`engine${i}.cowl`, s > 0 ? 0 : 1) }, 0.002, 0.0125).scale.y = 0.05;
    }
    this.addControl({ pos: [0.274, 0.1445, 2.825], size: [0.045, 0.048, 0.02], guide: 'Panel lights', cursor: 'ew-resize', label: () => `Panel ışıkları %${Math.round((st().lights.panel || 0) * 100)}`,
      click: (l) => sys.set('lights.panel', clamp((st().lights.panel || 0) + (l.x > 0 ? 0.25 : -0.25), 0, 1)), wheel: (s) => sys.set('lights.panel', clamp((st().lights.panel || 0) + s * 0.1, 0, 1)) });
    const gb = this._box(/^gear_lever$/, /^gear_lever$/, 0.006, 0.03); gb.size[1] = 0.075; gb.pos[1] -= 0.01; gb.size[2] = Math.max(gb.size[2], 0.06);
    this.addControl({ ...gb, guide: 'Gear', cursor: 'ns-resize', label: () => `İniş takımı kolu ${st().gear.handle === 'UP' ? 'YUKARI' : 'AŞAĞI'}`, click: () => sys.toggle('gear.handle'), wheel: (s) => sys.set('gear.handle', s > 0 ? 'UP' : 'DOWN') });
    const N = fm.spec.flapNotches, idx = () => N.reduce((b, n, i) => (Math.abs(n - fm.controls.flaps) < Math.abs(N[b] - fm.controls.flaps) ? i : b), 0);
    const fb = this._box(/^flaps_lever$/, /^flaps_lever$/, 0.006, 0.026); fb.size[1] = 0.055;
    this.addControl({ ...fb, guide: 'Flaps', cursor: 'ns-resize', label: () => `Flap ${['UP', 'APR 15°', 'DN 30°'][idx()]} (gerçek ${Math.round((fm.flap || 0) * 30)}°)`, click: (l) => (fm.controls.flaps = N[clamp(idx() + (l.y > 0 ? -1 : 1), 0, 2)]), wheel: (s) => (fm.controls.flaps = N[clamp(idx() - s, 0, 2)]) });
    this.addControl({ pos: [-0.3, 0.108, 2.838], size: [0.044, 0.02, 0.04], guide: 'Parking brake', cursor: 'pointer', label: () => `Park freni ${fm.controls.parkingBrake ? 'ÇEKİLİ' : 'bırakıldı'}`, click: () => (fm.controls.parkingBrake = !fm.controls.parkingBrake) });
    // trims
    const tw = (key, inst, guide, name, pad, min, dir = 1) => {
      const f = (d) => (fm.controls[key] = clamp((fm.controls[key] || 0) + d, -1, 1));
      at('interior', inst, { guide, cursor: 'ns-resize', label: () => `${name} ${Math.round((fm.controls[key] || 0) * 100)}% (teker / sürükle)`, wheel: (s) => f(s * 0.03 * dir), click: (l) => f((l.y > 0 ? 0.05 : -0.05) * dir), drag: (dy) => f((dy / 300) * dir) }, pad, min);
    };
    tw('trim', 'Mesh\\.113', 'Elevator trim', 'Elevator trim', 0.004, 0.03);
    tw('aileronTrim', 'Mesh\\.150', 'Aileron trim', 'Kanatçık trimi', 0.002, 0.02);
    tw('rudderTrim', 'Mesh\\.(104|152)', 'Rudder trim', 'Dümen trimi', 0.004, 0.03);

    // power quadrant: the FG levers (each moves its own engine; Shift = both)
    const lever = (obj, guide, name, i, getV, setV) => {
      const z = this._box(/^interior$/, new RegExp(`^${obj}$`), 0.002, 0.018);
      const p0 = new THREE.Vector3(...z.pos), a0 = getV(i) * Math.PI / 3; // (boxes were taken at the current lever angle)
      const go = (d, e) => { const v = clamp(getV(i) + d, 0, 1); setV(i, v); if (e?.shiftKey) setV(1 - i, v); };
      const hit = this.addControl({ pos: z.pos, size: [Math.min(z.size[0], 0.05), 0.034, 0.034], guide, cursor: 'ns-resize', label: () => `${name} ${Math.round(getV(i) * 100)}% (sürükle / teker · Shift: iki motor)`,
        drag: (dy) => go(-dy / 220, this._shift), wheel: (s, e) => go(s * 0.05, e), click: (l, e) => { this._shift = e; } });
      const dy = p0.y - 0.077, dz = p0.z - 2.87, r = Math.hypot(dy, dz), a = Math.atan2(dy, dz) - a0;
      (this.levers ||= []).push({ hit, r, a, v: () => getV(i) });
    };
    [['L', 0, 'Sol'], ['R', 1, 'Sağ']].forEach(([E, i, S]) => {
      const eng = (n) => `engine${n + 1}`;
      lever(`${E}_throttle2`, `Throttle ${E}`, `${S} gaz`, i, (n) => sys.throttleOf(n), (n, v) => sys.set(eng(n) + '.throttle', v));
      lever(`${E}_prop2`, `Prop ${E}`, `${S} pervane (en geri = FEATHER)`, i, (n) => get(eng(n) + '.prop') ?? 1, (n, v) => sys.set(eng(n) + '.prop', v));
      lever(`${E}_mixture2`, `Mixture ${E}`, `${S} karışım (en geri = CUT-OFF)`, i, (n) => get(eng(n) + '.mixture') ?? 0, (n, v) => sys.set(eng(n) + '.mixture', v));
    });

    // radios and instrument knobs on the FG objects
    const knob = (inst, obj, guide, label, step, pad = 0.006, min = 0.018) => {
      const b = this._box(new RegExp(`^${inst}$`), new RegExp(`^${obj}$`), pad, min);
      if (!b) return console.warn('B58 cockpit: no knob', inst, obj);
      return this.addControl({ ...b, guide, cursor: 'ew-resize', label, click: (l, e) => step(l.x > 0 ? 1 : -1, e?.shiftKey), wheel: (s, e) => step(s, e?.shiftKey) });
    };
    const deg3 = (v) => String(Math.round(wrap360(v))).padStart(3, '0');
    for (const [inst, n] of [['comnav1', 1], ['comnav2', 2]]) for (const [K, kind] of [['Comm', 'com'], ['Nav', 'nav']]) {
      const id = `${kind}${n}`, U = id.toUpperCase(), dec = kind === 'com' ? 3 : 2, ks = kind === 'com' ? 0.025 : 0.05;
      at(inst, `${K}Toggle`, { guide: U, label: () => `${U} ${st()[id].active.toFixed(dec)} ⇄ ${st()[id].standby.toFixed(dec)} (tıkla: değiştir)`, click: () => sys.press(`${id}.swap`) }, 0.004, 0.012);
      knob(inst, `${K}MHz`, `${U} MHz`, () => `${U} standby ${st()[id].standby.toFixed(dec)} (MHz)`, (s) => sys.adjust(`${id}.standby`, s));
      const k = knob(inst, `${K}KHz`, `${U} kHz`, () => `${U} standby ${st()[id].standby.toFixed(dec)} (kHz)`, (s) => sys.adjust(`${id}.standby`, s * ks), 0.002, 0.011);
      if (k) k.position.z += 0.006;
    }
    knob('alt', 'baro', 'Altimeter setting', () => `Altimetre ayarı ${st().altimeter.baro.toFixed(2)} inHg · ${Math.round(st().altimeter.baro * 33.8639)} hPa`, (s, f) => sys.set('altimeter.baro', st().altimeter.baro + s * (f ? 0.1 : 0.01)));
    knob('hsi', 'hdg_sel', 'Heading bug', () => `HDG bug ${deg3(st().ap.hdgBug)}°`, (s, f) => sys.set('ap.hdgBug', wrap360(st().ap.hdgBug + s * (f ? 10 : 1))));
    knob('hsi', 'course_sel', 'NAV1 OBS', () => `HSI kurs (NAV1) ${deg3(st().nav1.obs)}°`, (s, f) => sys.set('nav1.obs', wrap360(st().nav1.obs + s * (f ? 10 : 1))));
    knob('vor2', 'dial', 'NAV2 OBS', () => `NAV2 OBS ${deg3(st().nav2.obs)}°`, (s, f) => sys.set('nav2.obs', wrap360(st().nav2.obs + s * (f ? 10 : 1))));
    at('adf', 'knobs\\.FRQ', { guide: 'ADF FRQ', label: () => `ADF ${st().adf.active} ⇄ ${st().adf.standby} kHz (tıkla: değiştir)`, click: () => sys.press('adf.swap') }, 0.003, 0.01);
    knob('adf', 'FRQOuter', 'ADF tune', () => `ADF standby ${st().adf.standby} kHz (dış: 100 · Shift: 10)`, (s, f) => sys.adjust('adf.standby', s * (f ? 10 : 100)));
    const fi = knob('adf', 'FRQInner', 'ADF tune 1', () => `ADF standby ${st().adf.standby} kHz (iç: 1)`, (s) => sys.adjust('adf.standby', s), 0.002, 0.01); if (fi) fi.position.z += 0.006;
    at('dme', 'ModeSwitch', { guide: 'DME', label: () => `DME: sağ göstergede ${this.anim.dmeKts ? 'hız (KTS)' : 'süre (MIN)'}`, click: () => (this.anim.dmeKts = this.anim.dmeKts ? 0 : 1) }, 0.004, 0.012);
    const MODES = ['OFF', 'SBY', 'ON', 'ALT'];
    knob('transponder', 'KnobMode', 'Transponder mode', () => `Transponder ${st().xpdr.mode} · ${st().xpdr.code}`, (s) => sys.set('xpdr.mode', MODES[clamp(MODES.indexOf(st().xpdr.mode) + s, 0, 3)]));
    for (const d of [1000, 100, 10, 1]) knob('transponder', 'Knob' + d, `Squawk ${d}`, () => `Transponder kodu ${st().xpdr.code}`, (s) => sys.adjust('xpdr.code', s * d));
    at('transponder', 'Ident', { guide: 'IDENT', label: () => 'Transponder IDENT', click: () => sys.press('xpdr.ident') }, 0.004, 0.012);
    const G = this.gps;
    for (const [o, lab, f] of [['in', 'yakınlaştır', () => G.zoom(-1)], ['out', 'uzaklaştır', () => G.zoom(1)], ['page', 'sayfa', () => G.next()], ['power', 'aç / kapat', () => G.power()]]) at('gps', `button\\.${o}`, { guide: `GPS ${o}`, label: () => `GPS 196: ${lab}`, click: f }, 0.002, 0.008);
    const v = new THREE.Vector3();
    for (const spec of this.kap.controls()) {
      v.set(...spec.pos).applyMatrix4(this._kapM);
      this.addControl({ ...spec, pos: v.toArray(), size: spec.size.map((s) => s * this._kapS) });
    }
  }

  update(dt, r, inside) {
    this._r = r;
    this.inside = inside;
    if (!this.root) return;
    // from outside the cabin is only seen through the windows: every 4th frame is enough
    if (!inside) { this._acc = (this._acc || 0) + dt; if ((this._n = (this._n || 0) + 1) % 4 && dt) return; dt = this._acc; this._acc = 0; }
    const st = this.sys.state, c = this.fm.controls, A = this.anim;
    A.pitch = ease(A.pitch, c.pitch || 0, dt, 12); A.roll = ease(A.roll, c.roll || 0, dt, 12); A.yaw = ease(A.yaw, c.yaw || 0, dt, 12);
    A.trimP = ease(A.trimP || 0, c.trim || 0, dt, 8); A.trimR = ease(A.trimR || 0, c.aileronTrim || 0, dt, 8); A.trimY = ease(A.trimY || 0, c.rudderTrim || 0, dt, 8);
    A.gear = ease(A.gear, st.gear.handle === 'UP' ? 0 : 1, dt, 9); A.flap = ease(A.flap, c.flaps || 0, dt, 9);
    A.pb = ease(A.pb, c.parkingBrake ? 1 : 0, dt, 8);
    for (const i of [0, 1]) {
      const e = st['engine' + (i + 1)];
      A.cowl[i] = ease(A.cowl[i], e.cowl ?? 1, dt, 8);
      A.sel[i] = ease(A.sel[i], !e.fuel ? -1 : st.fuel.crossfeed ? 1 : 0, dt, 8); // -1 OFF (outboard), 1 crossfeed (inboard)
      this.sel[i].rotation.y = (i ? 1 : -1) * A.sel[i] * Math.PI / 2;
    }
    this.pb.position.z = 2.815 + 0.022 * A.pb;
    const M = this.meters, amp = r?.genAmps || [0, 0];
    M.L.position.y = 0.140 + 0.022 * clamp(amp[0] / 100, 0, 1); M.R.position.y = 0.140 + 0.022 * clamp(amp[1] / 100, 0, 1);
    M.V.position.x = -0.070 + 0.0255 * clamp((r?.volts || 0) / 32, 0, 1);
    this.props.update(r, dt);
    if (inside) for (const l of this.levers || []) { const a = l.a + l.v() * Math.PI / 3; l.hit.position.y = 0.077 + l.r * Math.sin(a); l.hit.position.z = 2.87 + l.r * Math.cos(a); l.hit.updateMatrixWorld(); }
    const night = !!this.world?.isNight, dusk = clamp(this.world?.sky?.night ?? (night ? 1 : 0), 0, 1);
    const panel = this.sys.powered ? st.lights.panel || 0 : 0;
    this.cab?.update(this.ac.root, this.world);
    const fill = this.cab ? 0 : 0.5 * (1 - dusk) + 0.02;
    this.cabinLight.intensity = fill + panel * 0.05 * dusk;
    this.cabinLight2.intensity = fill;
    this.panelLight.intensity = panel * 0.4 * dusk;
    const light = panel * (0.1 + 0.9 * dusk);
    this.needleMat.emissiveIntensity = light * 0.3;
    this.pit.update(dt, light * (0.3 + 0.7 * dusk));
    this.gps.update(dt, r, light);
    this.kap.update(dt, r, { light, night });
  }

  setVisible() {} // (always there: seen through the windows from outside)
}
