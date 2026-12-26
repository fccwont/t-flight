// Cessna 402C cabin (assets/models/c402_pit.glb, tools/gltf/pack_c402pit.mjs): the FlightGear Cessna 310 cockpit (magnetic-eagle,
// GPL-3.0) bent onto our fuselage and continued over the commuter cabin, with the radios and gyros of the FlightGear 421 (helijah,
// GPL-2.0-or-later) + our landing gear / flap units (c402Panel.js) and KAP 140 autopilot. Baked daylight, see cabinLight.js.
// Built on the C172 FG cockpit (same pointer / guide / highlight contract).
// pit frame: X right, Y up, Z aft (FG y, z, x); body = pit + (0, -CGZ, -CGX). The cabin stays visible from outside.
import * as THREE from 'three';
import { C172FGCockpit } from '../c172/c172FGCockpit.js';
import { SR71FGPit } from '../../f22/sr71fgpit.js';
import { Kap140 } from '../kap140.js';
import { CabinLight } from '../cabinLight.js';
import { C402Props } from './c402Props.js';
import { C402Panel, panelZ } from './c402Panel.js';

const URL_PIT = new URL('../../../assets/models/c402_pit.glb', import.meta.url).href;
const KAP = { x: 0.104, y: -0.2135, w: 0.152, h: 0.0385 };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const wrap360 = (a) => ((a % 360) + 360) % 360;
const ease = (v, t, dt, k) => v + (t - v) * (dt ? Math.min(1, dt * k) : 1);

// what the areas of the texture sheets are made of (cabinLight.js)
const SURFACES = [
  [/^interior/, { base: 'plastic', rects: [
    [0, 0, 0.508, 0.24, 'headliner'], [0.508, 0.062, 1, 0.158, 'cloth'], [0.508, 0.161, 1, 0.213, 'leather'], [0.295, 0.22, 0.54, 0.373, 'leather'],
    [0.508, 0.402, 1, 0.448, 'leather'], [0.508, 0.452, 1, 0.573, 'cloth'], [0.678, 0.707, 1, 1, 'cloth'], [0.5, 0.55, 0.985, 0.692, 'crinkle'], [0, 0.693, 0.483, 0.895, 'carpet'], [0.435, 0.762, 0.675, 0.967, 'carpet'],
  ] }],
  [/^front-seats/, { base: 'cloth', rects: [[0, 0, 0.565, 0.872, 'leather'], [0, 0.875, 0.565, 1, 'metal']] }],
  [/^panel402/, 'crinkle'], [/^glareshield/, 'leather', { rough: 0.78 }], [/^yoke-pedal/, 'plastic', { rough: 0.42, bump: 0.1 }],
];

export class C402Cockpit extends C172FGCockpit {
  constructor(o) {
    super(o);
    this.viewPitch = -0.2;
    this.off = new THREE.Vector3(0, -this.ac.CGZ, -this.ac.CGX);
    Object.assign(this.anim, { sel: [1, 1], pb: 0, trim: 0, yokes: 1, dome: 0, visor: [0, 0], visorCmd: [0, 0] });
  }

  async load(progress = () => {}) {
    progress(0.1, 'Kokpit yükleniyor…');
    const root = (this.root = new THREE.Group());
    root.name = 'c402-cockpit';
    root.position.copy(this.off);
    const pitG = (this.model = new THREE.Group());
    root.add(pitG);
    this.ac.root.add(root);
    root.updateMatrixWorld(true);
    this.props = new C402Props({ sys: this.sys, fm: this.fm, world: this.world, anim: this.anim });
    this.pit = new SR71FGPit({
      parent: pitG, get: this.props.get, world: this.world, url: URL_PIT, offset: [0, 0, 0], name: 'c402-cabin', knob: true,
      castShadow: true, envIntensity: 0.6, dialMat: (m) => /atlas|comp|KNS80|kx165/i.test(m.name || ''), dialGlow: [0.42, 0.36, 0.27],
    });
    await this.pit.load();
    this.aniso = this.world?.renderer?.capabilities?.getMaxAnisotropy?.() || 8;
    this._look();
    const before = new Set(pitG.children);
    this.panel = new C402Panel({ parent: pitG, world: this.world, sys: this.sys, fm: this.fm }).build();
    this._buildKap(pitG);
    this.cab?.adopt(this.pit.model, pitG.children.filter((o) => !before.has(o)));
    // night: warm flood on the panel, dome light over the seats
    this.cabinLight = new THREE.PointLight(0xfff0dc, 0, 4.5, 1.2); this.cabinLight.position.set(0, 0.3, -1.62);
    this.cabinLight2 = new THREE.PointLight(0xfff4e6, 0, 4.5, 1.2); this.cabinLight2.position.set(0, 0.2, 0);
    this.panelLight = new THREE.SpotLight(0xffcf9c, 0, 1.6, 1.2, 0.7, 1); this.panelLight.position.set(-0.03, 0.31, -2.0); this.panelLight.target.position.set(-0.03, -0.2, -2.5);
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

  _look() {
    const seen = new Set(), cab = (this.cab = CabinLight.of(this.root, { gain: 2, soft: 0.5 }));
    // dial glow only on the instrument panel, and in the part's own colour (black levers and knobs share the dials' sheet)
    if (cab) for (const m of this.pit.dialMats) {
      const prev = m.onBeforeCompile, key = m.customProgramCacheKey.bind(m);
      // (added before the loader's own patch runs: that one replaces the include, lines put in after it would find nothing)
      m.onBeforeCompile = (sh, r) => { sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n#if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)\ntotalEmissiveRadiance *= vColor.rgb;\n#endif\ntotalEmissiveRadiance *= step(vCabP.z, -2.45) * step(-0.46, vCabP.y);'); prev.call(m, sh, r); };
      m.customProgramCacheKey = () => key() + '|c402dial';
    }
    const done = cab?.dress(this.root, SURFACES); // baked daylight + real surfaces
    this.root.traverse((o) => {
      if (!(o.isMesh || o.isBatchedMesh)) return;
      o.castShadow = /seat|yoke|glare|panel402|^col$/.test([].concat(o.material)[0].name || ''); // the lining lies on the fuselage, which casts the same shadow
      for (const m of [].concat(o.material)) {
        if (seen.has(m)) continue;
        seen.add(m);
        if (m.map && m.map.anisotropy !== this.aniso) { m.map.anisotropy = this.aniso; m.map.needsUpdate = true; }
        if (done?.has(m)) continue;
        if (m.blending === THREE.AdditiveBlending) { m.roughness = 0.03; m.envMapIntensity = 0.3; } else { m.roughness = 0.6; m.envMapIntensity = 0.5; }
        m.needsUpdate = true;
      }
    });
  }

  _buildKap(pitG) { // autopilot in the radio stack, under the KNS 80; the panel leans forward by 4 degrees
    const kt = new THREE.Group(), kw = new THREE.Group();
    kt.position.set(KAP.x, KAP.y, panelZ(KAP.y)); kt.rotation.x = -Math.atan(0.0705);
    kw.rotation.y = Math.PI; // Kap140.build turns its group by π; the pit panel faces +Z
    kt.add(kw); pitG.add(kt);
    this.kap = new Kap140({ sys: this.sys, setup: (m) => this.world?.setupMaterial?.(m), anisotropy: this.aniso });
    this.kap.build(kw, { x: 0, y: 0, z: 0 });
    pitG.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(kt.matrixWorld).invert(), kb = new THREE.Box3();
    kw.traverse((o) => { if (o.isMesh) { o.geometry.computeBoundingBox(); kb.union(o.geometry.boundingBox.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld))); } });
    const ks = kb.getSize(new THREE.Vector3()), kc = kb.getCenter(new THREE.Vector3()), fit = Math.min(KAP.w / ks.x, KAP.h / ks.y);
    kw.scale.setScalar(fit);
    kw.position.set(-fit * kc.x, -fit * kc.y, 0);
    kt.updateMatrix(); kw.updateMatrix();
    this._kapM = new THREE.Matrix4().multiplyMatrices(kt.matrix, kw.matrix); this._kapS = fit;
  }

  _buildControls() {
    const sys = this.sys, fm = this.fm, A = this.anim, st = () => sys.state;
    const on = (v) => (v ? 'ON' : 'OFF');
    const get = (p) => p.split('.').reduce((o, k) => o?.[k], st());
    const at = (inst, obj, spec, pad, min) => {
      const b = this._box(new RegExp(`^${inst}$`), new RegExp(`^${obj}$`), pad, min);
      if (!b) { console.warn('C402 cockpit: no object', inst, obj); return null; }
      return this.addControl({ cursor: 'pointer', ...b, ...spec });
    };
    const toggle = (inst, id, guide, name) => at(inst, 'Switch', { guide, label: () => `${name} ${on(get(id))}`, click: () => sys.toggle(id) }, 0.005, 0.0185);
    toggle('BatterySwitch', 'electrical.battery', 'Battery', 'BATTERY');
    toggle('LeftAlternatorSwitch', 'electrical.gen1', 'Alternator L', 'ALTERNATÖR SOL');
    toggle('RightAlternatorSwitch', 'electrical.gen2', 'Alternator R', 'ALTERNATÖR SAĞ');
    toggle('AvionicsSwitch', 'electrical.avionics', 'Avionics', 'AVIONICS');
    for (const [k, n, i] of [['beacon', 'BEACON', 'Beacon'], ['nav', 'NAV', 'Nav'], ['strobe', 'STROBE', 'Strobe'], ['landing', 'LAND', 'Landing'], ['taxi', 'TAXI', 'Taxi']]) toggle(i + 'LightSwitch', 'lights.' + k, n, n + ' ışığı');
    toggle('PitotHeatSwitch', 'pitotHeat', 'Pitot heat', 'PITOT HEAT');
    for (const i of [1, 2]) {
      const S = i === 1 ? 'SOL' : 'SAĞ', E = i === 1 ? 'L' : 'R', side = i === 1 ? 'Left' : 'Right';
      toggle(side + 'LeftMagnetoSwitch', `engine${i}.magL`, `Mag ${E} L`, `${S} motor manyeto L`);
      toggle(side + 'RightMagnetoSwitch', `engine${i}.magR`, `Mag ${E} R`, `${S} motor manyeto R`);
      toggle(side + 'FuelBoostPumpSwitch', `engine${i}.pump`, `Boost pump ${E}`, `${S} motor yakıt pompası (BOOST)`);
      at(side + 'StarterButton', 'Button', {
        guide: `Start ${E}`, click: () => sys.press(`engine${i}.start`),
        label: () => { const e = sys.eng[i - 1]; return `${S} motor marş ${e.starter ? '(dönüyor)' : e.running ? '(motor çalışıyor)' : '(tıkla)'}`; },
      }, 0.006, 0.022);
      at(side + 'FuelSelector', 'Face', {
        guide: `Fuel selector ${E}`, cursor: 'ew-resize',
        label: () => `${S} motor yakıt seçici: ${!get(`engine${i}.fuel`) ? 'OFF' : st().fuel.crossfeed ? 'CROSSFEED' : i === 1 ? 'L MAIN' : 'R MAIN'} (tıkla: ON/OFF · teker: crossfeed)`,
        click: () => sys.toggle(`engine${i}.fuel`), wheel: () => sys.toggle('fuel.crossfeed'),
      }, 0.002, 0.05);
    }
    at('PanelLightRheostat', 'Knob', { guide: 'Panel lights', cursor: 'ew-resize', label: () => `Panel ışıkları %${Math.round((st().lights.panel || 0) * 100)}`,
      click: (l) => sys.set('lights.panel', clamp((st().lights.panel || 0) + (l.x > 0 ? 0.25 : -0.25), 0, 1)), wheel: (s) => sys.set('lights.panel', clamp((st().lights.panel || 0) + s * 0.1, 0, 1)) }, 0.005, 0.024);
    const Z = Object.fromEntries(this.panel.zones.map(({ id, pos, size }) => [id, { pos, size }]));
    this.addControl({ ...Z.gear, guide: 'Gear', cursor: 'ns-resize', label: () => `İniş takımı kolu ${st().gear.handle === 'UP' ? 'YUKARI' : 'AŞAĞI'}`, click: () => sys.toggle('gear.handle'), wheel: (s) => sys.set('gear.handle', s > 0 ? 'UP' : 'DOWN') });
    const N = fm.spec.flapNotches, idx = () => N.reduce((b, n, i) => (Math.abs(n - fm.controls.flaps) < Math.abs(N[b] - fm.controls.flaps) ? i : b), 0);
    this.addControl({ ...Z.flaps, guide: 'Flaps', cursor: 'ns-resize', label: () => `Flap ${['UP', '15°', '30°', '45°'][idx()]} (gerçek ${Math.round((fm.flap || 0) * 45)}°)`,
      click: (l) => (fm.controls.flaps = N[clamp(idx() + (l.y > 0 ? -1 : 1), 0, 3)]), wheel: (s) => (fm.controls.flaps = N[clamp(idx() - s, 0, 3)]) });
    at('ParkingBrakeHandle', 'Handle', { guide: 'Parking brake', label: () => `Park freni ${fm.controls.parkingBrake ? 'ÇEKİLİ' : 'bırakıldı'}`, click: () => (fm.controls.parkingBrake = !fm.controls.parkingBrake) }, 0.004, 0.03);
    const trim = (d) => (fm.controls.trim = clamp((fm.controls.trim || 0) + d, -1, 1));
    at('interior', 'ElevatorTrimWheel', { guide: 'Elevator trim', cursor: 'ns-resize', label: () => `Elevator trim ${Math.round((fm.controls.trim || 0) * 100)}% (teker / sürükle)`, wheel: (s) => trim(s * 0.03), click: (l) => trim(l.y > 0 ? 0.05 : -0.05), drag: (dy) => trim(dy / 300) }, 0.004, 0.03);
    // extras of this cabin: yokes out of the way, sun visors, dome light
    for (const y of ['Left', 'Right']) at(y + 'Yoke', 'Mount', { guide: 'Yoke', label: () => `Lövyeler ${A.yokes ? 'takılı (tıkla: gizle)' : 'gizli (tıkla: göster)'}`, click: () => (A.yokes = A.yokes ? 0 : 1) }, 0.004, 0.03);
    ['Left', 'Right'].forEach((y, i) => at('interior', y + 'SunVisor', { guide: `Sun visor ${y[0]}`, label: () => `${i ? 'Sağ' : 'Sol'} güneşlik ${A.visorCmd[i] ? 'inik' : 'yukarıda'}`, click: () => (A.visorCmd[i] = A.visorCmd[i] ? 0 : 1) }, 0.002, 0.03));
    at('interior', 'FrontDomeLightSwitch', { guide: 'Dome light', label: () => `Tavan lambası ${on(A.dome)}`, click: () => (A.dome = A.dome ? 0 : 1) }, 0.012, 0.04);

    // power quadrant: the FG levers (each moves its own engine; Shift = both); the hit volume follows the knob (update)
    const lever = (inst, guide, name, i, getV, setV) => {
      const z = this._box(new RegExp(`^${inst}$`), /Handle$/, 0.003, 0.02);
      if (!z) { console.warn('C402: no lever', inst); return; }
      const go = (d, e) => { const v = clamp(getV(i) + d, 0, 1); setV(i, v); if (e?.shiftKey) setV(1 - i, v); };
      const hit = this.addControl({ pos: z.pos, size: [Math.min(z.size[0], 0.026), 0.04, 0.04], guide, cursor: 'ns-resize', label: () => `${name} ${Math.round(getV(i) * 100)}% (sürükle / teker · Shift: iki motor)`,
        drag: (dy) => go(-dy / 220, this._shift), wheel: (s, e) => go(s * 0.05, e), click: (l, e) => { this._shift = e; } });
      const dy = z.pos[1] + 0.447, dz = z.pos[2] + 2.402;
      (this.levers ||= []).push({ hit, r: Math.hypot(dy, dz), a: Math.atan2(dy, dz) - getV(i) * Math.PI / 3, v: () => getV(i) });
    };
    [['Left', 0, 'SOL', 'L'], ['Right', 1, 'SAĞ', 'R']].forEach(([k, i, S, E]) => {
      const eng = (n) => `engine${n + 1}`;
      lever(k + 'ThrottleLever', `Throttle ${E}`, `${S} gaz`, i, (n) => sys.throttleOf(n), (n, v) => sys.set(eng(n) + '.throttle', v));
      lever(k + 'PropRPMLever', `Prop ${E}`, `${S} pervane (en geri = FEATHER)`, i, (n) => get(eng(n) + '.prop') ?? 1, (n, v) => sys.set(eng(n) + '.prop', v));
      lever(k + 'MixtureLever', `Mixture ${E}`, `${S} karışım (en geri = CUT-OFF)`, i, (n) => get(eng(n) + '.mixture') ?? 0, (n, v) => sys.set(eng(n) + '.mixture', v));
    });

    // radios and instrument knobs on the FG objects
    const knobAt = (b, guide, label, step) => this.addControl({ ...b, guide, cursor: 'ew-resize', label, click: (l, e) => step(l.x > 0 ? 1 : -1, e?.shiftKey), wheel: (s, e) => step(s, e?.shiftKey) });
    const knob = (inst, obj, guide, label, step) => { const b = this._box(new RegExp(`^${inst}$`), new RegExp(`^${obj}$`), 0.006, 0.02); if (b) knobAt(b, guide, label, step); else console.warn('C402 cockpit: no knob', inst, obj); };
    const deg3 = (v) => String(Math.round(wrap360(v))).padStart(3, '0');
    for (const [inst, n] of [['kx165-1', 1], ['kx165-2', 2]]) for (const [K, kind] of [['Comm', 'com'], ['Nav', 'nav']]) {
      const id = `${kind}${n}`, U = id.toUpperCase(), dec = kind === 'com' ? 3 : 2, ks = kind === 'com' ? 0.025 : 0.05;
      at(inst, `${K}Toggle`, { guide: U, label: () => `${U} ${st()[id].active.toFixed(dec)} ⇄ ${st()[id].standby.toFixed(dec)} (tıkla: değiştir)`, click: () => sys.press(`${id}.swap`) }, 0.004, 0.012);
      knob(inst, `${K}MHz`, `${U} MHz`, () => `${U} standby ${st()[id].standby.toFixed(dec)} (MHz)`, (s) => sys.adjust(`${id}.standby`, s));
      const b = this._box(new RegExp(`^${inst}$`), new RegExp(`^${K}KHz$`), 0.002, 0.011);
      if (b) { b.pos[2] += 0.006; knobAt(b, `${U} kHz`, () => `${U} standby ${st()[id].standby.toFixed(dec)} (kHz)`, (s) => sys.adjust(`${id}.standby`, s * ks)); }
    }
    // both pilots' instruments: the two copies share inst names, so the knobs are placed by position
    const pairs = (inst, obj) => this.pit.boxes.filter((q) => q.inst === inst && obj.test(q.obj)).map(({ b }) => { const c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3()); return { pos: c.toArray(), size: [Math.max(0.02, s.x), Math.max(0.02, s.y), Math.max(0.02, s.z)] }; });
    const each = (inst, obj, guide, label, step) => { const L = pairs(inst, obj); if (!L.length) console.warn('C402 cockpit: no knob', inst, obj); L.forEach((b) => knobAt(b, guide, label, step)); };
    each('altimeter', /^InHgKnob$/, 'Altimeter setting', () => `Altimetre ayarı ${st().altimeter.baro.toFixed(2)} inHg · ${Math.round(st().altimeter.baro * 33.8639)} hPa`, (s, f) => sys.set('altimeter.baro', st().altimeter.baro + s * (f ? 0.1 : 0.01)));
    each('ki252a', /^HDGknob$/, 'Heading bug', () => `HDG bug ${deg3(st().ap.hdgBug)}°`, (s, f) => sys.set('ap.hdgBug', wrap360(st().ap.hdgBug + s * (f ? 10 : 1))));
    each('ki252a', /^CRSknob$/, 'NAV1 OBS', () => `HSI kurs (NAV1) ${deg3(st().nav1.obs)}°`, (s, f) => sys.set('nav1.obs', wrap360(st().nav1.obs + s * (f ? 10 : 1))));
    each('nav2', /^RadialKnob$/, 'NAV2 OBS', () => `NAV2 OBS ${deg3(st().nav2.obs)}°`, (s, f) => sys.set('nav2.obs', wrap360(st().nav2.obs + s * (f ? 10 : 1))));
    knob('kns80', 'KNS80\\.freq', 'KNS80', () => `KNS 80: NAV2 ${st().nav2.active.toFixed(2)} MHz (Shift: MHz)`, (s, f) => sys.adjust('nav2.active', s * (f ? 1 : 0.05)));
    const MODES = ['OFF', 'SBY', 'ON', 'ALT'];
    knob('KT76A', 'KnobMode', 'Transponder mode', () => `Transponder ${st().xpdr.mode} · ${st().xpdr.code}`, (s) => sys.set('xpdr.mode', MODES[clamp(MODES.indexOf(st().xpdr.mode) + s, 0, 3)]));
    for (const d of [1000, 100, 10, 1]) knob('KT76A', 'Knob' + d, `Squawk ${d}`, () => `Transponder kodu ${st().xpdr.code}`, (s) => sys.adjust('xpdr.code', s * d));
    at('KT76A', 'Ident', { guide: 'IDENT', label: () => 'Transponder IDENT', click: () => sys.press('xpdr.ident') }, 0.004, 0.012);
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
    const st = this.sys.state, c = this.fm.controls, A = this.anim, d = clamp(this.ac.door || 0, 0, 1);
    A.pitch = ease(A.pitch, c.pitch || 0, dt, 12); A.roll = ease(A.roll, c.roll || 0, dt, 12); A.yaw = ease(A.yaw, c.yaw || 0, dt, 12);
    A.door = d * d * (3 - 2 * d); A.trim = ease(A.trim, c.trim || 0, dt, 8); A.pb = ease(A.pb, c.parkingBrake ? 1 : 0, dt, 8);
    for (const i of [0, 1]) {
      A.sel[i] = ease(A.sel[i], !st['engine' + (i + 1)].fuel ? 0 : st.fuel.crossfeed ? 3 : 1, dt, 8);
      A.visor[i] = ease(A.visor[i], A.visorCmd[i] * 0.55, dt, 5);
    }
    this.props.update(r, dt);
    if (inside) for (const l of this.levers || []) { const a = l.a + l.v() * Math.PI / 3; l.hit.position.y = -0.447 + l.r * Math.sin(a); l.hit.position.z = -2.402 + l.r * Math.cos(a); l.hit.updateMatrixWorld(); }
    const night = !!this.world?.isNight, dusk = clamp(this.world?.sky?.night ?? (night ? 1 : 0), 0, 1);
    const panel = this.sys.powered ? st.lights.panel || 0 : 0, dome = this.sys.powered ? A.dome : 0;
    this.cab?.update(this.ac.root, this.world);
    const fill = this.cab ? 0 : 0.8 * (1 - dusk) + 0.02;
    this.cabinLight.intensity = fill + panel * 0.05 * dusk + dome * 0.6;
    this.cabinLight2.intensity = fill + dome * 0.35;
    this.panelLight.intensity = panel * 0.5 * dusk;
    const light = panel * (0.1 + 0.9 * dusk);
    this.pit.update(dt, light * (0.3 + 0.7 * dusk));
    this.panel.update(dt, r, { light });
    this.kap.update(dt, r, { light, night });
  }

  setVisible() {} // (always there: seen through the windows from outside)
}
