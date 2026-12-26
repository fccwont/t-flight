// Mudry / Apex CAP 10 C cabin: the FlightGear cabin, aluminium panel, instruments, radios, breakers, sticks and pedals
// (assets/models/cap10_pit.glb, GPL-2.0-or-later, tools/gltf/pack_cap10.mjs) under the sliding bubble canopy. Displays and
// lamps: cap10Screens.js, property feed: cap10Props.js. Pointer / guide / highlight contract: C172FGCockpit.
// pit frame: X right, Y up, Z aft (FG y, z, x); body = pit + (0, -CGZ, -CGX). The cabin stays visible from outside.
import * as THREE from 'three';
import { SR22Cockpit } from '../sr22/sr22Cockpit.js';
import { SR71FGPit } from '../../f22/sr71fgpit.js';
import { microSurface } from '../pitLook.js';
import { CabinLight } from '../cabinLight.js';
import { CAP10Props } from './cap10Props.js';
import { CAP10Screens } from './cap10Screens.js';

const URL_PIT = new URL('../../../assets/models/cap10_pit.glb', import.meta.url).href;
const DEG = Math.PI / 180, clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const wrap360 = (a) => ((a % 360) + 360) % 360, wrap180 = (a) => ((((a + 180) % 360) + 360) % 360) - 180;
const ease = (v, t, dt, k) => v + (t - v) * (dt ? Math.min(1, dt * k) : 1);
const deg3 = (v) => String(Math.round(wrap360(v)) || 360).padStart(3, '0');
const MAGS = ['0 (kapalı)', '1', '2', '1+2 (ikisi)'], SELPOS = { OFF: 0, LEFT: 1, RIGHT: 2 }, SELNAME = { LEFT: 'ÖN (AVANT 72 L)', OFF: 'KAPALI (FERMÉ)', RIGHT: 'ARKA (ARRIÈRE 78 L)' };
// fuel selector as engraved: FERMÉ up, AVANT left, ARRIÈRE down (quarter turns to the left)
// circuit breakers left to right, top row first (tools/gltf/pack_cap10.mjs): [name in CAP10Systems cb, label on the panel]
const BREAKERS = [['alternator', 'ALTERNATOR'], ['battery', 'BATTERY'], ['flaps', 'FLAPS'], ['warning', 'WARN LT'], ['gauges', 'ENG INSTR'], ['fuel', 'FUEL QTY'], ['stall', 'STALL'], ['com1', 'COM 1'], ['gps', 'GPS'], ['xpdr', 'XPDR'], ['audio', 'AUDIO'], ['horizon', 'HORIZON'],
  ['starter', 'STARTER'], ['landing', 'LDG LIGHT'], ['trim', 'TRIM'], ['pitot', 'PITOT'], ['strobe', 'STROBE'], ['avionics', 'AVIONIC'], ['pump', 'EL. PUMP'], ['nav', 'NAV LTS'], ['panel', 'PANEL LT'], ['smoke', 'SMOKE'], ['fan', 'RADIO FAN'], ['exciter', 'EXCITER']];
// pointer deflections, degrees from the painted zero position: measured on the source's dial faces (pilot's view, angle
// counter-clockwise from three o'clock): [value, angle] pairs, centre of the gauge
const G1 = [0.305, 0.241], G2 = [0.305, 0.15];
const NEEDLES = {
  'fuel-volts-amp|aiguille-volts': ['cap10/volts', G1, [[6, 119], [16, 61]]], 'fuel-volts-amp|aiguille-amps': ['cap10/amps', G1, [[-60, 242.3], [0, 270.7], [60, 299.1]]],
  'fuel-volts-amp|aiguille-fuelAV': ['consumables/fuel/tank/level-gal_us-pos', G1, [[0, 208.7], [8.65, 180], [17.3, 152]]], 'fuel-volts-amp|aiguille-fuelAR': ['consumables/fuel/tank[1]/level-gal_us-pos', G1, [[0, -28], [8.65, 0], [17.3, 27.5]]],
  'egt-oil-cht|aiguille-oilpsi': ['cap10/oilpsi', G2, [[0, 207.4], [20, 197.3], [40, 186.6], [60, 164.6], [80, 154.7], [100, 145.4]]], 'egt-oil-cht|aiguille-oilt': ['cap10/oilt', G2, [[100, -27], [140, -6.7], [180, 4], [220, 24.1], [260, 34]]],
  'egt-oil-cht|aiguille-egt': ['cap10/egt', G2, [[600, 127.7], [800, 117.4], [1000, 102.9], [1200, 90], [1400, 78.3], [1600, 65.3], [1800, 54.9]]], 'egt-oil-cht|aiguille-cht': ['cap10/cht', G2, [[100, 234.7], [200, 245.6], [300, 257.2], [400, 270], [500, 282.5], [600, 294.5], [700, 304.4]]],
  'forceG|aiguille': ['cap10/g', [-0.008, 0.15], [[-5, 282], [8, 16.8]]], 'forceG2|aiguille2': ['cap10/g', [0.40022, 0.23976], [[-5, 314.4], [10, -21.6]]],
  'forceG2|aiguille1': ['cap10/gmax', [0.40022, 0.23976], [[-5, 314.4], [10, -21.6]]], 'forceG2|aiguille3': ['cap10/gmin', [0.40022, 0.23976], [[-5, 314.4], [10, -21.6]]],
};
const HOURS = ['hours01', 'hours1', 'hours10', 'hours100', 'hours1000', 'hours10000'];
const CHR = { 'on-off': 'chrOn', reset: 'chrRe', start: 'chrSt', stop: 'chrSp' };
const DIALS = /^(badin|tachymetre|fuel-volts-amp|egt-oil-cht|horameter|altimetre|variometre|ai|man|dg|tb|forceG2)$/;
// surfaces that get real grain under the baked cabin light: [kind, changes] of cabinLight.js
const SURF = {
  seats: ['leather', { tile: 0.26, bump: 0.4, rough: 0.5 }], sidewall: ['carpet', { bump: 0.8 }], carpet: ['cloth', { tile: 0.13, bump: 0.45 }], rubbermat: ['plastic', { rough: 0.82, bump: 0.5 }], cabinmetal: ['plastic', { rough: 0.46, bump: 0.03 }],
  own_cloth: ['cloth', { tile: 0.05, bump: 0.7 }], own_frame: ['plastic', { rough: 0.4, bump: 0.03 }], own_rim: ['plastic', { rough: 0.5, bump: 0.04 }],
};
// the source's photos of black cloth and black paint are darker than the real thing (6-8 % of the light comes back)
const FLOOR = { sidewall: 0.1, carpet: 0.075, rubbermat: 0.06, cabinmetal: 0.045 };
const ROUGH = { panel: 0.44, palonnier: 0.42, handle: 0.5, aerator: 0.4, own_steel: 0.3, own_label: 0.5 };

export class CAP10Cockpit extends SR22Cockpit {
  async load(progress = () => {}) {
    progress(0.1, 'Kokpit yükleniyor…');
    const root = (this.root = new THREE.Group()), pitG = (this.model = new THREE.Group());
    root.name = 'cap10-cockpit'; root.position.copy(this.off); root.add(pitG); this.ac.root.add(root); root.updateMatrixWorld(true);
    Object.assign(this.anim, { cb: {}, sw: {}, knob: {}, vol: { com1: 0.6, pilot: 0.6, copilot: 0.5 }, gma: { com1: true, com1mic: true, hi: true, crew: true }, cage: 0, ball: 0, ballInv: 0, g: 1, hours: 412.6, gps: 1, swap: 0, gmaTest: 0, tx: 0, thr: 0, mix: 0, park: 1, mag: 0, start: 0, sel: 0, flapSw: -1, brake: 0, dgRun: 0, dgErr: 0, dg: 0, tbRun: 0, turn: 0, side: 1 });
    this.props = new CAP10Props({ sys: this.sys, fm: this.fm, world: this.world, anim: this.anim });
    this.props.canopy = () => this.ac.canopyPos();
    this.props.gma = (k) => this._gmaLed(k); this.props.marker = (k) => this._r?.markers?.[{ O: 'outer', M: 'middle', I: 'inner' }[k]];
    this.pit = new SR71FGPit({ parent: pitG, get: this.props.get, world: this.world, url: URL_PIT, offset: [0, 0, 0], name: 'cap10-cabin', knob: true, castShadow: true, envIntensity: 0.5, dialMat: (m) => /^dial/.test(m.name || ''), dialGlow: [0.6, 0.55, 0.46], prep: (m) => this._prep(m, pitG) });
    await this.pit.load();
    this.aniso = this.world?.renderer?.capabilities?.getMaxAnisotropy?.() || 8;
    this._look();
    this.scr = new CAP10Screens({ sys: this.sys, fm: this.fm, world: this.world, anim: this.anim, props: this.props, aniso: this.aniso, faces: this.faces });
    this.scr.build(pitG, this.pit);
    this.mats = []; const seen = new Set(); root.traverse((o) => { for (const m of [].concat(o.material || [])) if (m.isMeshStandardMaterial && !seen.has(m) && !this.cab?.mats.has(m)) { seen.add(m); this.mats.push(m); } });
    // fill lamp by day only without the baked light; at night the panel lamp under the canopy hoop
    this.cabinLight = new THREE.PointLight(0xfff4e6, 0, 2.4, 1.2); this.cabinLight.position.set(0, 0.42, 0.1);
    this.panelLight = new THREE.SpotLight(0xffd9a8, 0, 1.6, 1.0, 0.85, 1); this.panelLight.position.set(-0.05, 0.5, -0.02); this.panelLight.target.position.set(-0.05, 0.13, -0.32);
    pitG.add(this.cabinLight, this.panelLight, this.panelLight.target); pitG.updateMatrixWorld(true);
    this._buildControls();
    const hg = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), hl = (c) => { const l = new THREE.LineSegments(hg, new THREE.LineBasicMaterial({ color: c, transparent: true, depthTest: false })); l.renderOrder = 30; l.visible = false; pitG.add(l); return l; };
    this.highlight = hl(0x7fd8ff); this.guideBox = hl(0xffd23f);
    progress(1, 'Kokpit hazır');
    return this;
  }

  // records before the batching: calibrated needles, own switches, the lamp faces for cap10Screens.js
  _prep(m, G) {
    const anim = m.getObjectByName('animated') || m, dials = new Map(), v = new THREE.Vector3(); m.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(G.matrixWorld).invert(); this.faces = {};
    const tip = (n, c) => { let best = 0, a = 0; n.traverse((o) => { const P = o.geometry?.attributes?.position; if (P) for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld).applyMatrix4(inv); const x = v.x - c[0], y = v.y - c[1], r = x * x + y * y; if (r > best) { best = r; a = Math.atan2(y, x) / DEG; } } }); return a; };
    const swap = (n, name) => n.traverse((o) => { if (!o.isMesh || o.material.transparent) return; const k = o.material.uuid; if (!dials.has(k)) { const q = o.material.clone(); q.name = name + '_' + q.name; dials.set(k, q); } o.material = dials.get(k); });
    for (const n of anim.children) {
      const u = n.userData || {}, id = `${u.inst}|${u.obj}`, N = NEEDLES[id]; if (u.inst == null) continue; let fg = (u.fg || []).map((a) => ({ ...a }));
      if (N) { const [p, c, table] = N, rest = tip(n, c), L = table.map(([q, a]) => [q, wrapNear(rest - a)]); for (let i = 1; i < L.length; i++) while (L[i][1] < L[i - 1][1] - 1e-6) L[i][1] += 360; const mid = L[L.length >> 1][1]; if (mid > 270) for (const q of L) q[1] -= 360; else if (mid < -270) for (const q of L) q[1] += 360; fg = [{ t: 'rotate', p, interp: L, c: [c[0], c[1], 0], a: [0, 0, -1] }]; }
      if (id === 'bille_dos|bille') fg = fg.map((a) => (a.t === 'rotate' ? { ...a, p: 'cap10/ballInv', f: 1, min: undefined, max: undefined } : a));
      if (id === 'tb|tb.Ball') fg = fg.map((a) => (a.t === 'rotate' ? { ...a, f: -1 } : a));
      if (id === 'ai|Pitch') fg = fg.map((a) => (a.t === 'rotate' ? { ...a, f: -1 } : a)); // the source rolls the horizon card at half rate
      if (u.inst === 'horameter') { const k = HOURS.indexOf(u.obj); if (k >= 0) fg = fg.map((a) => (a.t === 'rotate' ? { ...a, p: 'cap10/hour/' + k, f: 36 } : a)); } // drums that click over
      if (id === 'battery-switchG|Switch-masterg') fg = fg.map((a) => (a.t === 'rotate' ? { ...a, p: 'cap10/sw/battery' } : a));
      if (id === 'battery-switch|Switch-masterp') fg = fg.map((a) => (a.t === 'rotate' ? { ...a, p: 'cap10/sw/alternator' } : a));
      if (/^(turn-bank|directional)$/.test(u.inst) && u.obj === 'Switch') fg.push({ t: 'rotate', p: 'cap10/sw/' + (u.inst === 'directional' ? 'dirGyro' : 'turnBank'), f: -28, c: [u.inst === 'directional' ? -0.267 : -0.301, 0.037, -0.296], a: [1, 0, 0] });
      if (id === '_panel|warning-light-knob') fg.push({ t: 'rotate', p: 'cap10/knob/warn', f: 270, c: [-0.0276, 0.0481, -0.291], a: [0, 0, -1] });
      if (id === '_panel|chauffage') fg.push({ t: 'translate', p: 'cap10/knob/heat', f: 0.03, a: [0, 0, 1] });
      for (const [i, k, x, y] of [['gma340|gma340.Knob.Left.Outer', 'volP', 0.0809, 0.2754], ['gma340|gma340.Knob.Left.Inner', 'volP', 0.0809, 0.2754], ['gma340|gma340.Knob.Right.Outer', 'volC', 0.2191, 0.2754], ['gma340|gma340.Knob.Right.Inner', 'volC', 0.2191, 0.2754], ['gps155|molette-grosse', 'gpsBig', 0.2183, 0.2243], ['gps155|molette-petite', 'gpsSmall', 0.2183, 0.2243], ['gps155|molette-onoff', 'gpsOn', 0.0778, 0.219], ['altimetre|InhgKnob', 'baro', null]]) if (id === i) { const b = new THREE.Box3().setFromObject(n).applyMatrix4(inv).getCenter(v); fg.push({ t: 'rotate', p: 'cap10/knob/' + k, f: 1, c: [x ?? b.x, y ?? b.y, 0], a: [0, 0, -1] }); }
      if (id === 'forceG2|poussoir') fg.push({ t: 'translate', p: 'cap10/knob/gReset', f: 0.002, a: [0, 0, -1] });
      if (/^accelerometer$/.test(u.inst) && /_[01]$/.test(u.obj)) fg.push({ t: 'translate', p: 'cap10/knob/acc' + u.obj.split('_')[0], f: 0.0012, a: [0, 0, -1] });
      if (u.inst === 'chrono' && /button$/.test(u.obj)) fg.push({ t: 'translate', p: 'cap10/knob/' + CHR[u.obj.split('.')[0]], f: 0.0015, a: [0, 0, -1] });
      if (id === '_panel|test-lamp') fg.push({ t: 'translate', p: 'cap10/knob/test', f: 0.002, a: [0, 0, -1] });
      // display contents drawn by cap10Screens.js, LEDs lit there: the source's own go
      if (id === 'gps155|face-on') fg = [];
      u.fg = fg;
      if (/lamp|^warning\.|alarmedecrochage|led-jaune/.test(u.obj) || /^gma340\.Marker/.test(u.obj)) n.traverse((o) => { if (o.isMesh) (this.faces[id] ||= []).push({ geometry: o.geometry.clone(), material: o.material, matrix: new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld) }); });
      if (DIALS.test(u.inst) || id === '_panel|Ball') swap(n, 'dial');
    }
    // unlit: dark lenses
    const off = new Map(); for (const n of anim.children) { const u = n.userData || {}; if (!(u.inst === 'gma340' && /^gma340\.led/.test(u.obj)) && !(/lamp|^warning\.|led-jaune/.test(u.obj || '') && /^(_panel|flaps-switch)$/.test(u.inst))) continue; n.traverse((o) => { if (!o.isMesh) return; const k = o.material.uuid + (u.inst === 'gma340'); if (!off.has(k)) { const q = o.material.clone(); q.name = 'lens_' + q.name; q.color.multiplyScalar(u.inst === 'gma340' ? 0.25 : 0.5); off.set(k, q); } o.material = off.get(k); }); }
  }

  _look() {
    const seen = new Set(); let baked = false; this.root.traverse((o) => { if (o.isMesh && o.geometry?.attributes?._lit) baked = true; });
    const cab = (this.cab = baked ? new CabinLight({ gain: 1.85, soft: 0.5, sun: 0.6 }) : null);
    this.root.traverse((o) => {
      if (!(o.isMesh || o.isBatchedMesh)) return;
      if (o.isBatchedMesh && !o.material.transparent) o.castShadow = true;
      for (const m of [].concat(o.material)) {
        if (seen.has(m)) continue; seen.add(m);
        for (const k of ['map', 'emissiveMap']) { const t = m[k]; if (t && t.anisotropy !== this.aniso) { t.anisotropy = this.aniso; t.needsUpdate = true; } }
        if (m.blending === THREE.AdditiveBlending) { m.roughness = 0.03; m.envMapIntensity = 0.34; m.userData.glass = true; continue; }
        const n = m.name || '', s = SURF[n];
        if (m.transparent && !m.map) { m.opacity = Math.min(m.opacity, 0.12); m.envMapIntensity = 0.3; continue; }
        if (n === 'aerator') Object.assign(m, { transparent: true, alphaTest: 0, depthWrite: false }); // the turning air vents in the canopy: clear acrylic, painted with soft edges
        m.roughness = ROUGH[n] ?? 0.5;
        if (FLOOR[n]) m.userData.floor = FLOOR[n];
        if (cab) s ? cab.surface(m, s[0], s[1]) : cab.light(m);
        else { m.envMapIntensity = 0.5; if (s) { m.roughness = s[1].rough ?? 0.9; microSurface(m, 0.25, s[1].bump ?? 0.6); } }
        m.needsUpdate = true;
      }
    });
  }

  // audio panel logic: one microphone selector at a time, its receiver always on
  _gmaLed(k) { const g = this.anim.gma; return k === 'lo' ? !g.hi : !!g[k]; }
  _gmaKey(k) {
    const g = this.anim.gma, mic = /^(com[123])mic$/.exec(k);
    if (mic) { for (const q of ['com1mic', 'com2mic', 'com3mic', 'com1_2']) g[q] = false; g[k] = true; g[mic[1]] = true; } else if (k === 'com1_2') { g.com1_2 = !g.com1_2; } else g[k] = !g[k];
  }

  // hit box of an object; min = smallest side, pad = rim around it
  _obj(inst, obj, pad = 0.003, min = 0.01) {
    const i = new RegExp(`^${inst}$`), o = new RegExp(`^${obj}$`), b = new THREE.Box3(); for (const x of this.pit.boxes) if (i.test(x.inst) && o.test(x.obj)) b.union(x.b);
    if (b.isEmpty()) { console.warn('CAP 10 cockpit: no object', inst, obj); return null; }
    const c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3()); return { pos: c.toArray(), size: [Math.max(min, s.x + pad), Math.max(min, s.y + pad), Math.max(min, s.z + pad)] };
  }

  _buildControls() {
    const sys = this.sys, fm = this.fm, A = this.anim, K = A.knob, st = () => sys.state, on = (v) => (v ? 'ON' : 'OFF'), get = (p) => p.split('.').reduce((a, k) => a?.[k], st());
    const at = (inst, obj, spec, pad = 0.003, min = 0.01) => { const b = this._obj(inst, obj, pad, min); return b && this.addControl({ cursor: 'pointer', ...b, ...spec }); };
    const zone = (x, y, z, w, h, d, spec) => this.addControl({ pos: [x, y, z], size: [w, h, d], cursor: 'pointer', ...spec });
    // knobs seen from the side hide what stands behind them: a flat zone, w wide, at the front of the knob. The outer one of a
    // pair reaches further to the right (dx), where the inner knob does not cover it from the left seat
    const face = (inst, obj, w, spec, dx = 0) => { const b = this._obj(inst, obj, 0, 0.001); return b && this.addControl({ cursor: 'pointer', pos: [b.pos[0] + dx, b.pos[1], b.pos[2] + b.size[2] / 2 - 0.001], size: [w + 2 * dx, w, 0.002], ...spec }); };
    const turn = (step) => ({ cursor: 'ew-resize', click: (l, e) => step(l.x > 0 ? 1 : -1, e?.shiftKey), wheel: (s, e) => step(s, e?.shiftKey) });
    const press = (k, t = 0.18) => { K[k] = 1; (this.keys ||= {})[k] = t; };
    // ---- left edge: master switches, exciter breaker, parking brake, heat
    const pair = () => { sys.toggle('electrical.battery'); sys.set('electrical.bat2', st().electrical.battery); };
    at('battery-switchG', 'Switch-masterg', { guide: 'Battery', label: () => `MASTER · BATTERY ${on(st().electrical.battery)}`, click: pair }, 0.002, 0.012);
    at('battery-switch', 'Switch-masterp', { guide: 'Alternator', label: () => `MASTER · ALTERNATOR ${on(st().electrical.gen1)}`, click: () => sys.toggle('electrical.gen1') }, 0.002, 0.011);
    BREAKERS.forEach(([n, t], i) => at('_panel', 'cb' + (i + 1), { guide: 'CB ' + t, label: () => `Sigorta ${t}: ${sys.cb(n) ? 'takılı' : 'ÇEKİK'}`, click: () => sys.toggle('cb.' + n) }, 0.003, 0.0145));
    at('_panel', 'manettepark', { guide: 'Parking brake', label: () => `PARK FRENİ ${fm.controls.parkingBrake ? 'ÇEKİLİ' : 'bırakıldı'}`, click: () => { fm.controls.parkingBrake = !fm.controls.parkingBrake; } }, 0.002, 0.02);
    at('_panel', 'chauffage', { guide: 'Cabin heat', cursor: 'ns-resize', label: () => `CABIN HEAT ${A.heat ? 'AÇIK (çekili)' : 'KAPALI'}`, click: () => { A.heat = A.heat ? 0 : 1; }, wheel: (s) => { A.heat = s > 0 ? 1 : 0; } }, 0.003, 0.02);
    // ---- rocker row
    const rocker = (inst, guide, name, path, set) => at(inst, 'Switch', { guide, label: () => `${name} ${on(get(path))}`, click: set || (() => sys.toggle(path)) }, 0.004, 0.0148);
    rocker('turn-bank', 'Turn and bank', 'TURN & BANK (dönüş göstergesi)', 'turnBank'); rocker('ai-switch', 'Horizon', 'HORIZON (suni ufuk)', 'horizon'); rocker('directional', 'Directional', 'DIRECTIONAL (yön cayrosu)', 'dirGyro');
    rocker('nav-lights-switch', 'Nav lights', 'POSITION LIGHTS', 'lights.nav'); rocker('landing-lights-switch', 'Landing light', 'LANDING LIGHT', 'lights.landing'); rocker('strobe-switch', 'Strobes', 'STROBE LIGHTS', 'lights.strobe');
    rocker('pitot-heat-switch', 'Pitot heat', 'PITOT HEAT', 'pitotHeat'); rocker('fuel-pump-switch', 'Fuel pump', 'ELECTRIC PUMP (yakıt pompası)', 'engine.pump');
    rocker('avionic-switch', 'Avionics', 'AVIONIC (telsizler)', 'electrical.avionics');
    at('aerobatic-switch', 'Switch', { guide: 'Aerobatics', label: () => `TRIM / FLAPS motorları ${st().acro ? 'KESİK (AEROBATICS)' : 'ON'}`, click: () => sys.toggle('acro') }, 0.004, 0.0148);
    rocker('smoke-switch', 'Smoke', 'SMOKE (duman)', 'smoke');
    const F = fm.spec.flapNotches, fi = () => F.reduce((b, n, i) => (Math.abs(n - fm.controls.flaps) < Math.abs(F[b] - fm.controls.flaps) ? i : b), 0), flap = (d) => { fm.controls.flaps = F[clamp(fi() + d, 0, 2)]; };
    at('flaps-switch', 'Switch', { guide: 'Flaps', cursor: 'ns-resize', label: () => `FLAPS ${fm.spec.flapNames[fi()]}${st().acro ? ' · motor AEROBATICS anahtarıyla kesik' : ''} (üst yarı = yukarı, alt yarı = aşağı)`, click: (l) => flap(l.y > 0 ? -1 : 1), wheel: (s) => flap(-s) }, 0.004, 0.024);
    const dim = (obj, guide, name, g, set) => at('_panel', obj, { guide, label: () => `${name} %${Math.round(g() * 100)}`, ...turn((s) => set(clamp(g() + s * 0.1, 0, 1))) }, 0.004, 0.015);
    dim('panel-light-knob', 'Panel lights', 'PANEL LIGHT', () => st().lights.panel || 0, (v) => sys.set('lights.panel', v)); dim('warning-light-knob', 'Warning dimmer', 'WARNING LIGHT parlaklığı', () => st().warnDim ?? 1, (v) => sys.set('warnDim', v));
    // ---- engine controls: left lever and centre plunger move together, mixture on the left
    const thr = (v) => { fm.controls.throttle = v; sys.set('engine.throttle', v); }, T = () => fm.controls.throttle || 0, M = () => st().engine.mixture ?? 0, mix = (v) => sys.set('engine.mixture', v);
    const lever = (g, set, k) => ({ cursor: 'ns-resize', click: (l) => set(clamp(g() + (l.y > 0 ? 0.1 : -0.1), 0, 1)), wheel: (s) => set(clamp(g() + s * 0.05, 0, 1)), drag: (dy) => set(clamp(g() - (dy * k) / 220, 0, 1)) });
    const L = [[at('_panel', 'manettegaz', { guide: 'Throttle', label: () => `GAZ %${Math.round(T() * 100)} (it = güç, sürükle / teker)`, ...lever(T, thr, 1) }, 0.002, 0.03), /^_panel$/, /^manettegaz$/],
      [zone(-0.487, 0.076, -0.151, 0.115, 0.03, 0.004, { guide: 'Throttle lever', label: () => `GAZ kolu %${Math.round(T() * 100)} (sürükle / teker)`, ...lever(T, thr, 1) }), /^interior$/, /^throttle$/],
      [at('_panel', 'manettemixture', { guide: 'Mixture', label: () => `KARIŞIM %${Math.round(M() * 100)} (tıkla: ${M() < 0.5 ? 'zengin' : 'kes, motor durur'}; sürükle / teker: ayarla)`, ...lever(M, mix, 1), click: () => mix(M() < 0.5 ? 1 : 0) }, 0.002, 0.026), /^_panel$/, /^manettemixture$/]];
    // flat zones at the knobs (upper half = forward), not along the whole rod
    for (const [m, , o] of L) if (m && !/^\^throttle/.test(o.source)) { m.position.z += m.scale.z / 2 - 0.012; m.scale.z = 0.006; } this.levers = L.filter((q) => q[0]);
    at('_panel', 'starter', { guide: 'Starter', label: () => 'DÉMARREUR: basınca motor tutana dek (en çok 4 sn) çevirir', click: () => { press('start', 0.35); A.startT = 0.35; sys.press('engine1.start'); } }, 0.006, 0.02);
    const mag = (d) => sys.set('engine.magnetos', clamp(Math.min(3, st().engine.magnetos) + d, 0, 3));
    at('magnetos', 'key', { guide: 'Magnetos', label: () => `MANYETO ${MAGS[Math.min(3, st().engine.magnetos)]} (sağ yarı = ileri)`, ...turn(mag) }, 0.004, 0.03);
    const SEL = ['OFF', 'LEFT', 'RIGHT'], sel = (d) => sys.set('fuel.selector', SEL[clamp(SEL.indexOf(st().fuel.selector) + d, 0, 2)]);
    at('_panel', 'selecteurcarburant', { guide: 'Fuel selector', label: () => `YAKIT SEÇİCİ ${SELNAME[st().fuel.selector] || st().fuel.selector} (sol yarı: kapalı → ön → arka, sağ yarı: geri)`, ...turn((s) => sel(-s)) }, 0.006, 0.044);
    // ---- instruments
    at('altimetre', 'InhgKnob', { guide: 'Altimeter setting', label: () => `Altimetre ayarı ${Math.round(st().altimeter.baro * 33.8639)} hPa · ${st().altimeter.baro.toFixed(2)} inHg`, ...turn((s, f) => { K.baro = (K.baro || 0) + s * 12; sys.set('altimeter.baro', st().altimeter.baro + s * (f ? 0.1 : 0.01)); }) }, 0.004, 0.016);
    at('ai', 'CageKnob', { guide: 'Attitude cage', label: () => `Suni ufuk kilidi (CAGE) ${A.caged ? 'KİLİTLİ' : 'serbest'}`, click: () => { A.caged = !A.caged; } }, 0.004, 0.016);
    at('dg', 'dg\\.knob\\.hdg', { guide: 'Heading bug', label: () => `Baş işareti ${deg3(st().ap.hdgBug)}° (Shift: 10°)`, ...turn((s, f) => sys.set('ap.hdgBug', wrap360(st().ap.hdgBug + s * (f ? 10 : 1)))) }, 0.002, 0.013);
    at('dg', 'dg\\.knob\\.offset', { guide: 'Directional gyro', label: () => `Yön cayrosu ${deg3(A.dg)}° · pusula ${deg3(this._r?.compass ?? this._r?.heading ?? 0)}° (çevir: ayarla)`, ...turn((s, f) => { A.dgErr = wrap180(A.dgErr + s * (f ? 10 : 1)); K.dgSet = (K.dgSet || 0) + s * 12; }) }, 0.002, 0.013);
    const gx = () => `en çok ${(st().gMax ?? 1).toFixed(1)} g, en az ${(st().gMin ?? 1).toFixed(1)} g`;
    at('forceG2', 'poussoir', { guide: 'G meter reset', label: () => `İvmeölçer: ${gx()} (bas: sıfırla)`, click: () => { press('gReset'); sys.press('gmeter.reset'); } }, 0.004, 0.014);
    for (const [k, t, fn] of [['clear', 'CLEAR: en çok / en az g değerini sıfırla', () => sys.press('gmeter.reset')], ['plus', '+', () => { st().acc.page = 1; }], ['moins', '−', () => { st().acc.page = 0; }], ['enter', 'ENTER', () => { st().acc.page = 0; }], ['flgt', 'FLGT: uçuş sayfası', () => { st().acc.page = 0; }], ['club', 'CLUB: uçuş saati ve sınırlar', () => { st().acc.page = 1; }]]) at('accelerometer', k + '_[01]', { guide: 'Accelerometer ' + k, label: () => `İvmeölçer ${t} · ${gx()}`, click: () => { press('acc' + k); fn(); } }, 0.001, 0.008);
    for (const [o, t, fn] of [['on-off', 'ON / OFF', () => sys.toggle('chrono.on')], ['reset', 'RESET', () => sys.press('chrono.reset')], ['start', 'START', () => sys.press('chrono.start')], ['stop', 'STOP', () => sys.press('chrono.stop')]]) at('chrono', o + '\\.button', { guide: 'Chrono ' + o, label: () => `Kronometre ${t}`, click: () => { press(CHR[o]); fn(); } }, 0.003, 0.014);
    // annunciator test: lit while pressed
    at('_panel', 'test-lamp', { guide: 'Warning test', label: () => 'Uyarı lambaları TEST (basılı tut)', click: () => { K.test = 1; st().lampTest = true; }, up: () => { K.test = 0; st().lampTest = false; } }, 0.002, 0.016);
    // ---- COM KY 97A
    const mhz = (d) => { const v = st().com1.standby, i = Math.floor(v + 1e-6); sys.set('com1.standby', 118 + ((i - 118 + d + 19) % 19) + (v - i)); }, khz = (d) => { const v = st().com1.standby, i = Math.floor(v + 1e-6); sys.set('com1.standby', i + ((Math.round((v - i) / 0.025) + d + 40) % 40) * 0.025); }, sb = () => st().com1.standby.toFixed(3);
    face('ky97a', 'Freq-Sel-10', 0.028, { guide: 'COM1 MHz', label: () => `COM1 bekleyen ${sb()} (dış düğme: MHz)`, ...turn(mhz) }, 0.004);
    face('ky97a', 'Freq-Sel', 0.0095, { guide: 'COM1 kHz', label: () => `COM1 bekleyen ${sb()} (iç düğme: kHz)`, ...turn(khz) });
    at('ky97a', 'Stby-Use-Switch', { guide: 'COM1 swap', label: () => `COM1 etkin ${st().com1.active.toFixed(3)} ⇄ bekleyen ${sb()}`, click: () => { A.swap = 0.18; sys.press('com1.swap'); } }, 0.004, 0.013);
    at('ky97a', 'On-Off-Vol', { guide: 'COM1 volume', label: () => `COM1 ses %${Math.round(A.vol.com1 * 100)}${A.vol.com1 > 0.02 ? '' : ' (KAPALI)'}`, ...turn((s) => (A.vol.com1 = clamp(A.vol.com1 + s * 0.1, 0, 1))) }, 0.004, 0.013);
    at('ky97a', 'Chanel-Button', { guide: 'COM1 CHAN', label: () => 'CHAN: bekleyene 121,500 (acil durum) yaz', click: () => sys.set('com1.standby', 121.5) }, 0.003, 0.009);
    // ---- transponder GTX 320A
    const digit = (i, s) => { const d = String(st().xpdr.code).padStart(4, '0').split('').map(Number); d[i] = (d[i] + s + 8) % 8; sys.set('xpdr.code', d.join('')); };
    ['Knob1000', 'Knob100', 'Knob10', 'Knob1'].forEach((o, i) => at('gtx320a', o, { guide: 'XPDR ' + (i + 1), label: () => `Transponder ${st().xpdr.code} (${i + 1}. hane)`, ...turn((s) => digit(i, s)) }, 0.006, 0.016));
    at('gtx320a', 'KnobMode', { guide: 'XPDR mode', label: () => `Transponder ${st().xpdr.mode}`, ...turn((s) => sys.adjust('xpdr.mode', s)) }, 0.002, 0.02);
    at('gtx320a', 'Ident', { guide: 'IDENT', label: () => 'Transponder IDENT', click: () => sys.press('xpdr.ident') }, 0.004, 0.011);
    // ---- GPS 155XL: knobs are objects, the keys sit at fixed places around the display
    const S = this.scr, page = (s) => { S.page = (S.page + s + 4) % 4; S.t = 1; }, PG = () => ['NAV', 'HARİTA', 'KONUM', 'EN YAKIN'][S.page], gb = this._obj('gps155', 'face-on', 0, 0.001);
    at('gps155', 'molette-onoff', { guide: 'GPS power', label: () => `GPS ${A.gps ? 'AÇIK' : 'KAPALI'}`, click: () => { A.gps = A.gps ? 0 : 1; } }, 0.003, 0.012);
    face('gps155', 'molette-grosse', 0.034, { guide: 'GPS page', label: () => `GPS sayfası: ${PG()} (dış düğme)`, ...turn((s) => { K.gpsBig = (K.gpsBig || 0) + s * 24; page(s); }) }, 0.0035);
    face('gps155', 'molette-petite', 0.0135, { guide: 'GPS list', label: () => (S.page === 3 ? 'GPS: listede satır (iç düğme)' : 'GPS: harita ölçeği (iç düğme)'), ...turn((s) => { K.gpsSmall = (K.gpsSmall || 0) + s * 24; S.key(s > 0 ? 'DOWN' : 'UP'); }) });
    if (gb) { const [x, y, z] = gb.pos, [w, h] = gb.size, key = (u, v, k, t) => zone(x - w / 2 + u * w, y + h / 2 - v * h, z, 0.0125, 0.0085, 0.008, { guide: 'GPS ' + k, label: () => `GPS ${t}`, click: () => S.key(k) });
      for (const [u, k, t] of [[0.036, 'DOWN', '▽: listede aşağı / ölçek büyüt'], [0.179, 'UP', '△: listede yukarı / ölçek küçült'], [0.327, 'NRST', 'NRST: en yakın meydanlar'], [0.474, 'RTE', 'RTE: konum sayfası'], [0.622, 'WPT', 'WPT: konum sayfası'], [0.77, 'NAV', 'NAV: rota / harita'], [0.918, 'MSG', 'MSG']]) key(u, 1.13, k, t);
      for (const [u, v, k, t] of [[1.097, -0.06, 'DIR', 'D→: seçili / en yakın meydana doğrudan'], [1.214, -0.06, 'CLR', 'CLR: hedefi sil'], [1.321, -0.06, 'ENT', 'ENT: seçili meydanı hedef yap'], [1.107, 0.44, 'CRSR', 'CRSR']]) key(u, v, k, t); }
    // ---- audio panel GMA 340: the keys are painted on the case, their lamps are objects
    const G = { mkr: 'MKR (marker sesi)', com1: 'COM1 dinle', com2: 'COM2 dinle', com3: 'COM3 dinle', nav1: 'NAV1 dinle', nav2: 'NAV2 dinle', dme: 'DME dinle', adf: 'ADF dinle', com1mic: 'COM1 MIC (gönderme)', com2mic: 'COM2 MIC', com3mic: 'COM3 MIC', com1_2: 'COM 1/2 bölünmüş', spkr: 'SPKR (hoparlör)', pa: 'PA', pilot: 'PILOT ayrılmış', crew: 'CREW ortak' };
    for (const [k, t] of Object.entries(G)) { const b = this._obj('gma340', `gma340\\.led\\.${k}`, 0, 0.001); if (!b) continue; const row = b.pos[1] > 0.284 || /mic$|com1_2/.test(k); zone(b.pos[0], b.pos[1] - (row ? 0.0036 : 0.0012), b.pos[2], row ? 0.0118 : 0.0165, row ? 0.0088 : 0.0078, 0.008, { guide: 'Audio ' + k, label: () => `GMA 340 ${t} ${on(this._gmaLed(k))}`, click: () => this._gmaKey(k) }); }
    { const b = this._obj('gma340', 'gma340\\.led\\.(hi|lo)', 0, 0.001); if (b) zone(b.pos[0], b.pos[1] - 0.0035, b.pos[2], 0.012, 0.0095, 0.008, { guide: 'Marker sensitivity', label: () => `Marker hassasiyeti ${A.gma.hi ? 'HI' : 'LO'}`, click: () => { A.gma.hi = !A.gma.hi; } }); }
    zone(0.2125, 0.2868, -0.285, 0.0118, 0.0088, 0.008, { guide: 'Audio test', label: () => 'GMA 340 TEST: bütün lambalar', click: () => { A.gmaTest = 1.6; } });
    for (const [o, k, n] of [['Left', 'pilot', 'Pilot'], ['Right', 'copilot', 'Yolcu']]) face('gma340', `gma340\\.Knob\\.${o}\\.Outer`, 0.0165, { guide: `Intercom ${k}`, label: () => `İnterkom ${n} sesi %${Math.round(A.vol[k] * 100)}${k === 'pilot' && A.vol[k] <= 0.02 ? ' (GMA 340 KAPALI)' : ''}`, ...turn((s) => (A.vol[k] = clamp(A.vol[k] + s * 0.1, 0, 1))) });
    // ---- sticks: electric trim on the grip, transmit button on top; canopy handle
    const trim = (d) => { if (!st().acro) fm.controls.trim = clamp((fm.controls.trim || 0) + d, -1, 1); };
    for (const [o, n] of [['mancheg', ''], ['manched', ' (right)']]) { const b = this._obj('handle', o, 0, 0.01); if (!b) continue; const top = b.pos[1] + b.size[1] / 2;
      this.levers.push([zone(b.pos[0], top - 0.047, b.pos[2] + b.size[2] / 2, 0.042, 0.052, 0.006, { guide: 'Elevator trim' + n, cursor: 'ns-resize', label: () => `Elektrikli trim %${Math.round((fm.controls.trim || 0) * 100)}${st().acro ? ' · motor AEROBATICS anahtarıyla kesik' : ''} (üst yarı / teker yukarı = burun aşağı)`, click: (l) => trim(l.y > 0 ? -0.04 : 0.04), wheel: (s) => trim(-s * 0.02), drag: (dy) => trim(dy / 300) }), /^handle$/, new RegExp(`^${o}$`)],
        [zone(b.pos[0], top - 0.009, b.pos[2], 0.022, 0.02, 0.024, { guide: 'PTT' + n, label: () => 'Telsiz konuşma düğmesi (PTT)', click: () => { A.tx = 1; }, up: () => { A.tx = 0; } }), /^handle$/, new RegExp(`^${o}$`)]); }
    { const b = this._obj('interior', 'poignee-int', 0.01, 0.05); if (b) this.levers.push([this.addControl({ ...b, cursor: 'pointer', guide: 'Canopy', label: () => `Kanopi ${this.ac.doorCmd ? 'AÇIK' : 'KAPALI ve kilitli'} (U; yalnız yerde)`, click: () => { this.msg = this.ac.toggleCargoDoor(); } }), /^interior$/, /^poignee-int$/]); }
  }

  update(dt, r, inside) {
    if (!this._begun && r) { this._begun = true; const A = this.anim; A.dgRun = A.tbRun = this.sys.state.dirGyro ? 1 : 0; } // a running start has the gyros up
    this._r = r; this.inside = inside; if (!this.root) return;
    this._bindEnv();
    const cam = this.world?.camera; this.root.visible = inside || !cam || cam.position.distanceToSquared(this.ac.root.position) < 3600;
    if (!this.root.visible) return;
    this.cab?.update(this.ac.root, this.world);
    if (!inside) { this._acc = (this._acc || 0) + (dt || 0); if ((this._n = (this._n || 0) + 1) % 4 && dt) return; dt = this._acc; this._acc = 0; }
    const st = this.sys.state, c = this.fm.controls, A = this.anim, K = A.knob, D = dt || 0, E = (k, v, q = 12) => (A[k] = ease(A[k] ?? v, v, D, q)), pow = !!this.sys.powered;
    E('pitch', c.pitch || 0); E('roll', c.roll || 0); E('yaw', c.yaw || 0); E('brake', c.brake || 0, 10);
    E('thr', c.throttle || 0, 14); E('mix', st.engine.mixture ?? 0, 10); E('park', c.parkingBrake ? 1 : 0, 9); E('mag', Math.min(3, st.engine.magnetos), 14); E('sel', SELPOS[st.fuel.selector] ?? 0, 8); E('cage', A.caged ? 1 : 0);
    const F = this.fm.spec.flapNotches; E('flapSw', c.flaps > (F[1] + F[2]) / 2 ? 1 : c.flaps > F[1] / 2 ? 0 : -1, 14);
    const sw = { battery: st.electrical.battery, alternator: st.electrical.gen1, turnBank: st.turnBank, horizon: st.horizon, dirGyro: st.dirGyro, nav: st.lights.nav, landing: st.lights.landing, strobe: st.lights.strobe, pitot: st.pitotHeat, pump: st.engine.pump, avionics: st.electrical.avionics, motors: !st.acro, smoke: st.smoke };
    for (const k in sw) A.sw[k] = ease(A.sw[k] ?? +!!sw[k], sw[k] ? 1 : 0, D, 20);
    BREAKERS.forEach(([n], i) => { const v = this.sys.cb(n) ? 0 : 1; A.cb[i + 1] = ease(A.cb[i + 1] ?? v, v, D, 18); });
    // springs, knobs
    for (const k in this.keys || {}) if (this.keys[k] > 0 && (this.keys[k] -= D) <= 0) K[k] = 0;
    for (const k of ['swap', 'gmaTest', 'startT']) if (A[k] > 0) A[k] = Math.max(0, A[k] - D); A.start = ease(A.start, A.startT > 0 || this.sys.main?.starter ? 1 : 0, D, 25);
    K.warn = st.warnDim ?? 1; K.volP = A.vol.pilot * 270; K.volC = A.vol.copilot * 270; K.gpsOn = A.gps ? 60 : 0; K.heat = ease(K.heat || 0, A.heat || 0, D, 8);
    // slip balls hang in the direction of the apparent weight (positive = right); each lies at an end of its tube when the load has the other sign
    const g = r?.gload ?? 1, lat = -(r?.slip || 0), side = (A.side = Math.abs(lat) > 0.02 ? Math.sign(lat) : A.side), dir = Math.atan2(lat, Math.max(0.15, Math.abs(g))) / DEG;
    E('ball', g > -0.05 ? clamp(dir, -4.5, 4.5) : 4.5 * side, 7); E('ballInv', g < 0.05 ? clamp(dir, -4.78, 4.78) : 4.78 * side, 7); E('g', g, 14);
    // electric gyros: directional (card held while stopped, set by its knob) and turn-and-bank
    const run = (k, s, up, dn) => { const t = pow && s ? 1 : 0; A[k] = D ? clamp(A[k] + clamp(t - A[k], -D / dn, D / up), 0, 1) : A[k]; }; run('dgRun', st.dirGyro, 9, 50); run('tbRun', st.turnBank, 5, 25);
    const hd = r?.heading ?? 0; if (A.dgRun > 0.35) { const t = wrap360(hd + A.dgErr); A.dg = D ? wrap360(A.dg + wrap180(t - A.dg) * Math.min(1, D * 10)) : t; } else if (r) { if (A.dgRun > 0) A._dgRan = 1; else if (!A._dgRan) A.dg = wrap360(hd + 14); A.dgErr = wrap180(A.dg - hd); } // parked: the card has drifted a little and wants setting
    this.sys.dgErr = A.dgErr;
    E('turn', clamp((r?.turnRate || 0) / 3, -1.6, 1.6) * A.tbRun, 5);
    if (r?.engineRunning) A.hours += (D / 3600) * ((r.rpm || 0) / 2400);
    this.props.update(r, D);
    this._levers();
    const night = clamp(this.world?.sky?.night ?? (this.world?.isNight ? 1 : 0), 0, 1), pl = pow && this.sys.cb('panel') ? st.lights.panel || 0 : 0;
    this.cabinLight.intensity = (this.cab ? 0 : 0.08 * (1 - night)) + 0.004 * night; this.panelLight.intensity = pl * (0.05 + 0.75 * night);
    this.pit.update(D, pl * (0.03 + 0.42 * night));
    this.scr.update(D, r, night, inside);
  }

  // hit zones follow the parts they belong to
  _levers() {
    for (const L of this.levers || []) {
      const [m, i, o] = L, lv = (L[3] ||= this.pit.find(i, o)); if (!lv) continue; const p = (L[4] ||= m.position.clone()).clone(); for (const { g } of lv.chain) p.applyMatrix4(g.matrix);
      if (p.distanceToSquared(m.position) > 1e-8) { m.position.copy(p); m.updateMatrixWorld(); }
    }
  }
}

function wrapNear(a) { return ((((a + 180) % 360) + 360) % 360) - 180; }
