// Cessna 172 cabin imported from FlightGear's c172p (c172p-team, GPL-2.0-or-later — github.com/c172p-team/c172p):
// the steam-gauge C172P panel (Models/Interior/Panel/c172p-panel: six-pack, engine / fuel / vacuum / ammeter gauges,
// KX165 x2, KMA20, KR87 ADF, KT76A, KI266 DME, mag switch, levers, breakers), the cabin (seats, carpet, door
// trim, visors), yokes, pedals and the whole c172-common.ac airframe (wing, struts, cowling, windows, flaps and
// ailerons seen from the seat), converted by tools/gltf/ac2glb.mjs -> assets/models/c172_pit.glb.
// Every FG animation (needles, drums, flags, switches, knobs, levers, yokes, pedals, surfaces) is evaluated from our
// sim through C172Props (FG property names -> Systems / flight model). Clickable zones sit on the FG objects and drive
// Systems / fm.controls; the KAP 140 is ours (kap140.js, wired to sim/systems/autopilot.js) in the FG unit's slot.
// Same interface as ModelCockpit: load(progress), update(dt, r, inside), pointer(type, raycaster, e), guide(prefix),
// hits[] (userData.ctl), kap.
//
// Frames: pit frame (converter) X = FG y (right), Y = FG z (up), Z = FG x (aft), metres, c172-common.ac origin.
// body = pit + PIT_TO_BODY (gear aligned with the FDM's); ac.eye moves to the FG pilot's eye.
// The FG airframe is also our exterior (much more detailed than the procedural one): from outside the whole model is
// shown (cabin visible through the windows, FG surfaces / prop / flaps animated); once the airframe is damaged the
// procedural exterior (damage visuals, sim/aircraft/effects.js) takes over outside.
import * as THREE from 'three';
import { SR71FGPit } from '../../f22/sr71fgpit.js';
import { Kap140 } from '../kap140.js';
import { C172Props } from './c172Props.js';
import { microSurface } from '../pitLook.js';
import { CabinLight } from '../cabinLight.js';

const URL_PIT = new URL('../../../assets/models/c172_pit.glb', import.meta.url).href;
export const C172_PIT_LICENSE = 'Cessna 172 cabin: FlightGear c172p by the c172p team, GPL-2.0-or-later — https://github.com/c172p-team/c172p';
const EYE_PIT = new THREE.Vector3(-0.24, 0.3, 0.32); // left-seat pilot eye (pit frame)
// pit -> body: the FG main-wheel bottoms (Y -1.33, Z 0.53) on the FDM's main gear (y -1.32, z 0.42), the prop
// plane near the FDM's prop hub; no rotation (the FG model's -3° pitch offset is for JSBSim's frame: unrotated, its
// nose and main wheels sit level like our FDM's gear)
const PIT_TO_BODY = new THREE.Vector3(0, 0.01, -0.15);
const KAP_PIT = { x: 0.115, y: -0.1, z: -0.346, zFront: -0.334 }; // FG KAP 140 slot centre in the radio stack
const KAP_SLOT = { w: 0.152, h: 0.038 }; // slot size (the FG unit's box, less a hair)
const MAGS = ['OFF', 'R', 'L', 'BOTH', 'START'];
const SEL = ['LEFT', 'BOTH', 'RIGHT'];
const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const wrap360 = (a) => ((a % 360) + 360) % 360;
const ease = (v, t, dt, k) => v + (t - v) * Math.min(1, dt * k);

// what the areas of interior.png are made of (the rest: moulded cream trim)
const SHEET = { base: 'plastic', rects: [[0.16, 0, 0.475, 0.31, 'leather', { rough: 0.6 }], [0.19, 0.27, 0.46, 0.7, 'leather', { rough: 0.6 }], [0.525, 0, 0.815, 0.375, 'cloth'], [0, 0.69, 0.845, 0.97, 'crinkle', { rough: 0.85, bump: 0.4 }], [0, 0.92, 0.16, 1, 'leather', { rough: 0.6 }]] };

export class C172FGCockpit {
  constructor({ ac, sys, fm, world }) {
    Object.assign(this, { ac, sys, fm, world });
    this.hits = [];
    this.inside = false;
    this.drag = null;
    this.hover = null;
    this.eye = ac.eye.clone();
    this.anim = { parking: fm.controls.parkingBrake ? 1 : 0, primer: 0, carb: 0, pitch: 0, roll: 0, yaw: 0 };
    this.viewPitch = -0.15; // default head pitch (main.js LOOK_PITCH): horizon high, the six-pack in view
  }

  async load(progress = () => {}) {
    progress(0.1, 'Kokpit (FlightGear c172p) yükleniyor…');
    const root = (this.root = new THREE.Group());
    root.name = 'c172-fg-cockpit';
    root.position.copy(PIT_TO_BODY);
    const pitG = (this.model = new THREE.Group());
    root.add(pitG);
    root.visible = false;
    this.ac.root.add(root);
    root.updateMatrixWorld(true);
    this.props = new C172Props({ sys: this.sys, fm: this.fm, world: this.world, anim: this.anim });
    this.pit = new SR71FGPit({
      parent: pitG, get: this.props.get, world: this.world, url: URL_PIT, offset: [0, 0, 0], name: 'c172-fg-cabin',
      knob: true, drop: /^Kap140\|/, castShadow: true, envIntensity: 0.6,
      dialMat: (m) => !!m.userData?.atlas, dialGlow: [0.42, 0.36, 0.27],
    });
    await this.pit.load();
    this.aniso = this.world?.renderer?.capabilities?.getMaxAnisotropy?.() || 8;
    this._look();
    // our KAP 140 in the FG unit's slot (kap140.js frame: z out of the panel, built for the 0.873-scale model)
    const kw = new THREE.Group();
    kw.position.set(KAP_PIT.x, KAP_PIT.y, KAP_PIT.z);
    kw.rotation.y = Math.PI; // Kap140.build turns its group by π (model faces −Z); the pit panel faces +Z
    kw.scale.setScalar(0.873);
    pitG.add(kw);
    this.kap = new Kap140({ sys: this.sys, setup: (m) => this.world?.setupMaterial?.(m), anisotropy: this.aniso });
    this.kap.build(kw, { x: 0, y: 0, z: 0 });
    // fit the unit (bezel + knob) into the FG KAP 140 slot of the stack, face flush with the neighbours
    pitG.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(pitG.matrixWorld).invert();
    const kb = new THREE.Box3().setFromObject(kw).applyMatrix4(inv);
    const ks = kb.getSize(new THREE.Vector3()), kc = kb.getCenter(new THREE.Vector3());
    const fit = Math.min(KAP_SLOT.w / ks.x, KAP_SLOT.h / ks.y);
    kw.scale.multiplyScalar(fit); // scaling about kw.position: p -> P + fit (p - P)
    const P = kw.position;
    P.x += KAP_PIT.x - (P.x + fit * (kc.x - P.x));
    P.y += KAP_PIT.y - (P.y + fit * (kc.y - P.y));
    P.z += KAP_PIT.zFront - (P.z + fit * (kb.max.z - P.z));
    kw.updateMatrix();
    this._kapM = kw.matrix.clone();
    this._kapS = kw.scale.x;
    // lights: daylight bounce fill + a warm flood under the glareshield for the panel at night
    this.cabinLight = new THREE.PointLight(0xfff4e6, 0, 2.2, 1.5);
    this.cabinLight.position.set(0, 0.35, 0.2);
    this.panelLight = new THREE.SpotLight(0xffc98f, 0, 1.0, 1.3, 0.5, 1);
    this.panelLight.position.set(-0.05, 0.2, -0.2);
    this.panelLight.target.position.set(-0.05, -0.05, -0.37);
    pitG.add(this.cabinLight, this.panelLight, this.panelLight.target);
    this._buildControls();
    const hg = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));
    this.highlight = new THREE.LineSegments(hg, new THREE.LineBasicMaterial({ color: 0x7fd8ff, transparent: true, depthTest: false }));
    this.guideBox = new THREE.LineSegments(hg, new THREE.LineBasicMaterial({ color: 0xffd23f, transparent: true, depthTest: false }));
    this.highlight.renderOrder = this.guideBox.renderOrder = 30;
    this.highlight.visible = this.guideBox.visible = false;
    pitG.add(this.highlight, this.guideBox);
    this._moveLights();
    // the camera sits at the FG pilot's eye (set last: a failed load leaves ac.eye to the fallback cockpit)
    this.ac.eye.copy(PIT_TO_BODY).add(EYE_PIT);
    this.eye = this.ac.eye.clone();
    progress(1, 'Kokpit hazır');
    return this;
  }

  // the Aircraft's light sprites / beams (placed on the procedural airframe) -> the FG lamps (body = pit + PIT_TO_BODY)
  _moveLights() {
    const spr = this.ac.spr;
    if (!spr) return;
    const at = (obj) => { const b = this.pit.box(/^interior$/, new RegExp(`^${obj}$`)); return b.isEmpty() ? null : b.getCenter(new THREE.Vector3()).add(PIT_TO_BODY); };
    const set = (o, p) => { if (o && p) o.position.copy(p); };
    const nl = at('LeftNavLight'), nr = at('RightNavLight');
    set(spr.navL, nl); set(spr.strobeL, nl); set(spr.navR, nr); set(spr.strobeR, nr);
    set(spr.tail, at('RearNavLight')); set(spr.beacon, at('Beacon'));
    const ll = at('lightlanding'), tl = at('lighttaxi');
    set(spr.landing, ll); set(spr.taxi, tl); set(this.ac.beamL, ll); set(this.ac.beamT, tl);
  }

  // material pass: FG textures are flat diffuse; crisp at grazing angles, sensible gloss per surface
  _look() {
    const seen = new Set();
    // daylight baked into the cabin (tools/gltf/cabinlight.mjs); without it the old open-sky settings below apply
    const cab = (this.cab = CabinLight.of(this.root, { gain: 2.1 }));
    // the c172p windows / instrument glass are plain translucent materials here (their FG glass effects live in
    // other XML scopes): seen from the seat they become clear glass that only adds a faint sky / sun reflection
    const glass = new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.04, metalness: 0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, envMapIntensity: 0.5, name: 'c172-glass' });
    this.world?.setupMaterial?.(glass);
    this.root.traverse((o) => {
      if (!o.isMesh || Array.isArray(o.material)) return;
      const m = o.material;
      if (m.transparent && m.blending === THREE.NormalBlending && !/prop/i.test(m.map?.name || m.name)) {
        o.material = glass;
        o.renderOrder = 4;
        o.castShadow = false;
      }
    });
    this.root.traverse((o) => {
      if (!(o.isMesh || o.isBatchedMesh)) return;
      // moving parts (doors, window frames, yokes, levers, surfaces) are BatchedMeshes: they shade the cabin too
      if (o.isBatchedMesh && !o.material.transparent && o.material.blending === THREE.NormalBlending) o.castShadow = true;
      for (const m of [].concat(o.material)) {
        if (seen.has(m)) continue;
        seen.add(m);
        for (const k of ['map', 'emissiveMap']) { const t = m[k]; if (t && t.anisotropy !== this.aniso) { t.anisotropy = this.aniso; t.needsUpdate = true; } }
        if (m.blending === THREE.AdditiveBlending) continue;
        // FG "emissive" display digits (KX165 / KR87 / DME / KAP segments, LEDs): glow through their own texture
        // (orange digits on black), not as flat white quads
        if (m.map && m.emissive && (m.emissive.r + m.emissive.g + m.emissive.b) > 0.5 && !m.emissiveMap) {
          m.emissiveMap = m.map;
          m.emissive.multiplyScalar(0.95);
          m.userData.display = true;
        }
        const n = (m.name || '') + ' ' + (m.map?.name || '');
        // cabin: object-space micro-surface (pitLook.js) — roughness breakup everywhere, fine grain on the fabric /
        // vinyl / carpet and on the black crinkle panel face, none on the knobs (smooth plastic)
        if (cab && !/^(fuselage|wing|tail|prop)/i.test(n) && !m.transparent) {
          if (/interior/i.test(n)) cab.surface(m, SHEET); // seats, side panels, moulded trim, floor mat
          else if (/panel_parts|yoke/i.test(n)) cab.surface(m, 'plastic');
          else if (/^panel/i.test(n)) cab.surface(m, 'crinkle');
          else { m.roughness = 0.5; cab.light(m); }
        } else if (/interior/i.test(n)) { m.roughness = 0.86; m.envMapIntensity = 0.35; microSurface(m, 0.3, 0.5); } // seats, carpet, trim
        else if (/panel_parts/i.test(n)) { m.roughness = 0.42; m.envMapIntensity = 0.7; microSurface(m, 0.35, 0); } // knobs, switches, levers
        else if (/panel/i.test(n)) { m.roughness = 0.78; m.envMapIntensity = 0.45; microSurface(m, 0.3, 0.9); } // panel face, crinkle paint
        else if (/prop/i.test(n) && m.transparent) { m.opacity = 1; m.depthWrite = false; } // spinning-prop disc (the texture alpha is the blur)
        else if (m.userData?.atlas) { m.roughness = 0.5; m.envMapIntensity = 0.55; } // instrument faces / bezels
        else if (/fuselage|wing|tail|prop/i.test(n)) { m.roughness = 0.4; m.envMapIntensity = 0.9; } // airframe paint
        m.needsUpdate = true;
      }
    });
  }

  // ---------- clickable zones on the FG objects ----------
  _box(inst, obj, pad = 0.004, min = 0.014) {
    const b = this.pit.box(inst, obj);
    if (b.isEmpty()) return null;
    const c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3());
    return { pos: c.toArray(), size: [Math.max(min, s.x + pad), Math.max(min, s.y + pad), Math.max(min, s.z + pad)] };
  }

  addControl(spec) {
    this._hitGeo ||= new THREE.BoxGeometry(1, 1, 1);
    this._hitMat ||= new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    const m = new THREE.Mesh(this._hitGeo, this._hitMat);
    m.position.set(...spec.pos);
    m.scale.set(...spec.size);
    m.userData.ctl = spec;
    m.visible = false; // raycasting ignores visibility
    this.model.add(m);
    this.hits.push(m);
    return m;
  }

  _buildControls() {
    const sys = this.sys, fm = this.fm, st = () => sys.state;
    const on = (v) => (v ? 'ON' : 'OFF');
    const get = (p) => p.split('.').reduce((o, k) => o?.[k], st());
    const at = (inst, obj, spec, pad, min) => {
      const b = this._box(new RegExp(`^${inst}$`), new RegExp(`^${obj}$`), pad, min);
      if (!b) { console.warn('C172 FG cockpit: no object', inst, obj); return null; }
      return this.addControl({ cursor: 'pointer', ...b, ...spec });
    };
    const toggle = (obj, path, guide, label) => at('c172p', obj, { guide, label: () => `${label} ${on(get(path))}`, click: () => sys.toggle(path) });
    // master: split rocker, ALT (left half) / BAT (right half)
    toggle('GenSwitch', 'electrical.alternator', 'Master ALT', 'Master ALT');
    toggle('MasterSwitch', 'electrical.battery', 'Master BAT', 'Master BAT');
    toggle('AvionicsSwitch', 'electrical.avionics', 'Avionics BUS 1', 'Avionics master');
    toggle('BeaconSwitch', 'lights.beacon', 'BEACON', 'BEACON');
    toggle('LandingLightSwitch', 'lights.landing', 'LAND O', 'LAND');
    toggle('TaxiLightSwitch', 'lights.taxi', 'TAXI O', 'TAXI');
    toggle('NavLightSwitch', 'lights.nav', 'NAV O', 'NAV');
    toggle('StrobeSwitch', 'lights.strobe', 'STROBE', 'STROBE');
    toggle('PitotHeatSwitch', 'pitotHeat', 'PITOT', 'PITOT HEAT');
    // primer (the C172P's fuel prime): pulled = our electric fuel pump ON (prime 3-5 s, then push in)
    at('c172p', 'PrimerLever', {
      guide: 'FUEL PUMP', label: () => `FUEL PUMP / primer ${st().engine.fuelPump ? 'ON (çekili)' : 'OFF'} (tıkla)`,
      click: () => sys.toggle('engine.fuelPump'),
    });
    at('c172p', 'CarbHeat', {
      guide: 'Carb heat', label: () => `Karbüratör ısıtma (CARB HEAT) ${st().engine.carbHeat ? 'ON (çekili)' : 'OFF'}`,
      click: () => { st().engine.carbHeat = !st().engine.carbHeat; },
    });
    // ignition key (pointer(): right half = clockwise, hold at BOTH = START)
    at('mag_sw', '(key|magsw|start)', { guide: 'Ignition', cursor: 'ew-resize', key: true, label: () => `Ignition ${MAGS[st().engine.magnetos] ?? '?'} (sağ yarı = ileri, BOTH'ta basılı tut = START)` }, 0.01, 0.03);
    // push-pull levers: drag / wheel / click upper half = in
    const lever = (obj, guide, name, getV, setV) => {
      const b = this._box(/^c172p$/, new RegExp(`^${obj}$`));
      if (!b) return;
      b.pos[2] -= 0.04; // cover the knob's whole travel (8 cm forward when pushed in)
      b.size[2] = Math.max(b.size[2], 0.12);
      b.size[0] = Math.max(b.size[0], 0.03); b.size[1] = Math.max(b.size[1], 0.03);
      this.addControl({
        ...b, guide, cursor: 'ns-resize', drag: (dy) => setV(clamp(getV() - dy / 200, 0, 1)),
        wheel: (s) => setV(clamp(getV() + s * 0.05, 0, 1)), click: (loc) => setV(clamp(getV() + (loc.y > 0 ? 0.1 : -0.1), 0, 1)),
        label: () => `${name} ${Math.round(getV() * 100)}%`,
      });
    };
    lever('Throttle', 'Throttle', 'Throttle', () => fm.controls.throttle, (v) => { fm.controls.throttle = v; sys.set('engine.throttle', v); });
    lever('Mixture', 'Mixture', 'Mixture', () => st().engine.mixture, (v) => sys.set('engine.mixture', v));
    const NOTCH = [0, 1 / 3, 2 / 3, 1];
    const flapIdx = () => NOTCH.reduce((b, n, i) => (Math.abs(n - fm.controls.flaps) < Math.abs(NOTCH[b] - fm.controls.flaps) ? i : b), 0);
    const fb = this._box(/^FlapSwitch$/, /^FlapSwitch$/);
    if (fb) {
      fb.size[1] = Math.max(fb.size[1], 0.09); fb.pos[1] -= 0.02; fb.size[0] = Math.max(fb.size[0], 0.035);
      this.addControl({
        ...fb, guide: 'Flaps', cursor: 'ns-resize',
        label: () => `Flaps ${['UP', '10°', '20°', 'FULL'][flapIdx()]} (gerçek ${Math.round((fm.flap || 0) * 30)}°)`,
        click: (loc) => (fm.controls.flaps = NOTCH[clamp(flapIdx() + (loc.y > 0 ? -1 : 1), 0, 3)]),
        wheel: (s) => (fm.controls.flaps = NOTCH[clamp(flapIdx() - s, 0, 3)]),
        drag: (dy, acc) => { if (Math.abs(acc.y) > 25) { fm.controls.flaps = NOTCH[clamp(flapIdx() + Math.sign(acc.y), 0, 3)]; acc.y = 0; } },
      });
    }
    at('c172p', 'ParkingBrake', { guide: 'Parking brake', label: () => `Parking brake ${fm.controls.parkingBrake ? 'SET' : 'released'}`, click: () => (fm.controls.parkingBrake = !fm.controls.parkingBrake) }, 0.006, 0.03);
    at('c172p', 'TrimWheel', {
      guide: 'Elevator trim', cursor: 'ns-resize',
      label: () => `Elevator trim ${Math.round((fm.controls.trim || 0) * 100)}% (teker / sürükle: burun yukarı ↑)`,
      wheel: (s) => (fm.controls.trim = clamp((fm.controls.trim || 0) + s * 0.03, -1, 1)),
      click: (loc) => (fm.controls.trim = clamp((fm.controls.trim || 0) + (loc.y > 0 ? 0.05 : -0.05), -1, 1)),
      drag: (dy) => (fm.controls.trim = clamp((fm.controls.trim || 0) + dy / 300, -1, 1)),
    }, 0.006, 0.03);
    // fuel selector (floor, between the seats) + shutoff (selector OFF position)
    // the selector face (fore part: LEFT / BOTH / RIGHT) and its aft lip (OFF = fuel shutoff valve closed)
    const fs = this._box(/^c172p$/, /^FuelSelector(Face|Both|Left|Right)$/);
    const zAft = fs ? fs.pos[2] + fs.size[2] / 2 : 0;
    if (fs) { fs.size[2] -= 0.04; fs.pos[2] -= 0.02; }
    if (fs) this.addControl({
      ...fs, guide: 'Fuel selector', cursor: 'ew-resize', label: () => `Fuel selector ${st().fuel.selector}${st().fuel.shutoff ? '' : ' (shutoff KAPALI)'}`,
      click: (loc) => sys.set('fuel.selector', SEL[clamp(SEL.indexOf(st().fuel.selector) + (loc.x > 0 ? 1 : -1), 0, 2)]),
      wheel: (s) => sys.set('fuel.selector', SEL[clamp(SEL.indexOf(st().fuel.selector) + s, 0, 2)]),
    });
    if (fs) this.addControl({
      pos: [fs.pos[0], fs.pos[1], zAft - 0.02], size: [0.05, fs.size[1], 0.04],
      guide: 'Fuel shutoff', cursor: 'pointer', label: () => `Fuel shutoff valve ${st().fuel.shutoff ? 'ON (açık)' : 'OFF (kapalı)'} (tıkla)`,
      click: () => sys.set('fuel.shutoff', !st().fuel.shutoff),
    });
    // dimmers
    const dim = { cursor: 'ew-resize', label: () => `Panel lights ${Math.round((st().lights.panel || 0) * 100)}% (tıkla/teker)`,
      click: (loc) => sys.set('lights.panel', clamp(Math.round(((st().lights.panel || 0) + (loc.x > 0 ? 0.25 : -0.25)) * 4) / 4, 0, 1)),
      wheel: (s) => sys.set('lights.panel', clamp((st().lights.panel || 0) + s * 0.1, 0, 1)) };
    at('c172p', 'panel-light-knob', { guide: 'Panel lights', ...dim }, 0.006, 0.02);
    at('c172p', 'radio-light-knob', { guide: 'Radio lights', ...dim }, 0.006, 0.02);
    // instrument knobs: click left/right half or wheel (Shift = x10)
    const knob = (inst, obj, guide, label, step) => at(inst, obj, {
      guide, cursor: 'ew-resize', label, click: (loc, e) => step(loc.x > 0 ? 1 : -1, e?.shiftKey), wheel: (s, e) => step(s, e?.shiftKey),
    }, 0.006, 0.02);
    const deg3 = (v) => String(Math.round(wrap360(v))).padStart(3, '0');
    knob('Altimeter', 'disk', 'Altimeter setting', () => `Altimeter setting ${st().altimeter.baro.toFixed(2)} inHg`,
      (s, fast) => sys.set('altimeter.baro', Math.round(clamp(st().altimeter.baro + s * (fast ? 0.1 : 0.01), 28.1, 31) * 100) / 100));
    knob('hi', 'OBS-Knob', 'Heading indicator set', () => `Heading indicator set (DG) ${deg3(this._r?.heading ?? 0)}°`,
      (s, fast) => sys.set('dg.offset', st().dg.offset + s * (fast ? 10 : 1)));
    knob('hi', 'Hdg-Knob', 'Heading bug', () => `Heading bug ${deg3(st().ap.hdgBug)}°`,
      (s, fast) => sys.set('ap.hdgBug', wrap360(st().ap.hdgBug + s * (fast ? 10 : 1))));
    knob('vor1', 'disk', 'NAV1 OBS', () => `NAV1 OBS ${deg3(st().nav1.obs)}°`, (s, fast) => sys.set('nav1.obs', wrap360(st().nav1.obs + s * (fast ? 10 : 1))));
    knob('vor2', 'disk', 'NAV2 OBS', () => `NAV2 OBS ${deg3(st().nav2.obs)}°`, (s, fast) => sys.set('nav2.obs', wrap360(st().nav2.obs + s * (fast ? 10 : 1))));
    knob('adf', 'HDGSelector', 'ADF card', () => `ADF card ${deg3(st().adf.card)}°`, (s, fast) => sys.set('adf.card', wrap360(st().adf.card + s * (fast ? 10 : 1))));
    // KX165 COM/NAV x2: transfer buttons swap, the dual knobs tune the standby (outer MHz, inner kHz)
    for (const [inst, n] of [['kx165-1', 1], ['kx165-2', 2]]) {
      for (const kind of ['com', 'nav']) {
        const id = `${kind}${n}`, K = kind === 'com' ? 'COM' : 'NAV', dec = kind === 'com' ? 3 : 2, kstep = kind === 'com' ? 0.025 : 0.05;
        const fq = () => `${st()[id].active.toFixed(dec)} ⇄ ${st()[id].standby.toFixed(dec)}`;
        at(inst, `${K}xfer`, { guide: id.toUpperCase(), label: () => `${id.toUpperCase()} ${fq()} (tıkla: değiştir)`, click: () => sys.press(`${id}.swap`) }, 0.004, 0.016);
        knob(inst, `${K}knobMHZ`, `${id.toUpperCase()} MHz`, () => `${id.toUpperCase()} standby ${st()[id].standby.toFixed(dec)} (MHz düğmesi)`, (s) => sys.adjust(`${id}.standby`, s));
        knob(inst, `${K}knobKHZ`, `${id.toUpperCase()} kHz`, () => `${id.toUpperCase()} standby ${st()[id].standby.toFixed(dec)} (kHz düğmesi)`, (s) => sys.adjust(`${id}.standby`, s * kstep));
      }
    }
    // KR87 ADF: FRQ swaps active / standby, the knobs tune the standby
    at('kr87', 'knobs\\.FRQ', { guide: 'ADF FRQ', label: () => `ADF ${st().adf.active} ⇄ ${st().adf.standby} kHz (tıkla: değiştir)`, click: () => sys.press('adf.swap') }, 0.004, 0.012);
    knob('kr87', 'FRQOuter', 'ADF tune', () => `ADF standby ${st().adf.standby} kHz (dış: 100 · Shift: 10)`, (s, fast) => sys.adjust('adf.standby', s * (fast ? 10 : 100)));
    knob('kr87', 'FRQInner', 'ADF tune 1', () => `ADF standby ${st().adf.standby} kHz (iç: 1)`, (s) => sys.adjust('adf.standby', s));
    // KT76A transponder: mode knob, four code knobs, IDENT
    const MODES = ['OFF', 'SBY', 'ON', 'ALT'];
    knob('transponder', 'KnobMode', 'Transponder mode', () => `Transponder mode ${st().xpdr.mode} · kod ${st().xpdr.code} (tıkla/teker: mod)`,
      (s) => sys.set('xpdr.mode', MODES[clamp(MODES.indexOf(st().xpdr.mode) + s, 0, 3)]));
    for (const [obj, d] of [['Knob1000', 1000], ['Knob100', 100], ['Knob10', 10], ['Knob1', 1]]) {
      knob('transponder', obj, `Squawk ${d}`, () => `Transponder kodu ${st().xpdr.code} (${d}'ler hanesi)`, (s) => sys.adjust('xpdr.code', s * d));
    }
    at('transponder', 'Ident', { guide: 'IDENT', label: () => 'Transponder IDENT', click: () => sys.press('xpdr.ident') }, 0.004, 0.012);
    // KAP 140 (ours): its hit zones, from the kap wrapper frame into the pit frame
    const v = new THREE.Vector3();
    for (const spec of this.kap.controls()) {
      v.set(...spec.pos).applyMatrix4(this._kapM);
      this.addControl({ ...spec, pos: v.toArray(), size: spec.size.map((s) => s * this._kapS) });
    }
  }

  // ---------- per frame ----------
  update(dt, r, inside) {
    this._r = r;
    this.inside = inside;
    if (!this.root) return;
    const ac = this.ac, D = this.fm.damage;
    const damaged = !!(this.fm.crashed || D?.destroyed || (D && (D.fuselage < 1 || Object.values(D).some((v) => typeof v === 'string' && v !== 'ok'))));
    const fgOut = !inside && !damaged;
    this.root.visible = inside || fgOut;
    // from the seat: the FG airframe replaces both exteriors (and the procedural cabin)
    // (Aircraft.setInterior runs every frame before this: it shows the glb exterior or the procedural one)
    if (inside) {
      if (ac.glb?.root) ac.glb.root.visible = false;
      if (ac.ext?.root) ac.ext.root.visible = false;
      if (ac.interior) ac.interior.visible = false;
    } else {
      if (ac.glb?.root) ac.glb.root.visible = !fgOut;
      if (ac.ext?.root) ac.ext.root.visible = !fgOut && !ac.glb;
      if (ac.interior && !ac.glb) ac.interior.visible = !fgOut; // procedural cabin: only inside the procedural shell
    }
    if (!inside && !fgOut) return;
    const st = this.sys.state, c = this.fm.controls, A = this.anim;
    A.parking = ease(A.parking, c.parkingBrake ? 1 : 0, dt, 6);
    A.primer = ease(A.primer, st.engine.fuelPump ? 1 : 0, dt, 10);
    A.carb = ease(A.carb, st.engine.carbHeat ? 1 : 0, dt, 10);
    A.pitch = ease(A.pitch, c.pitch || 0, dt, 12);
    A.roll = ease(A.roll, c.roll || 0, dt, 12);
    A.yaw = ease(A.yaw, c.yaw || 0, dt, 12);
    this.props.update(r, dt);
    const night = !!this.world?.isNight;
    const dusk = clamp(this.world?.sky?.night ?? (night ? 1 : 0), 0, 1);
    const powered = this.sys.powered ?? st.electrical.battery;
    const panel = powered ? st.lights.panel || 0 : 0;
    this.cab?.update(ac.root, this.world);
    this.cabinLight.intensity = (this.cab ? 0 : 0.35 * (1 - dusk) + 0.03) + panel * 0.16 * dusk;
    this.panelLight.intensity = panel * (0.2 + 1.5 * dusk);
    const light = panel * (0.15 + 0.85 * dusk);
    this.pit.update(dt, light * (0.3 + 0.7 * dusk));
    this.kap.update(dt, r, { light, night });
  }

  // ---------- pointer (same contract as ModelCockpit / Aircraft.pointer) ----------
  _pick(ray) {
    const h = ray.intersectObjects(this.hits, false)[0];
    if (!h) return null;
    return { mesh: h.object, ctl: h.object.userData.ctl, local: h.object.worldToLocal(h.point.clone()) };
  }

  pointer(type, raycaster, e = {}) {
    const none = { consumed: false, cursor: '', label: '' };
    if (!this.inside || !this.root) return none;
    const lbl = (ctl) => (typeof ctl.label === 'function' ? ctl.label() : ctl.label || '');
    const res = (ctl) => ({ consumed: true, cursor: ctl.cursor || 'pointer', label: lbl(ctl) });
    const loc = (h) => ({ x: h.local.x, y: h.local.y }); // pit +X = the pilot's right
    if (type === 'move') {
      if (this.drag) {
        const dy = (e.clientY ?? 0) - this.drag.y;
        this.drag.y = e.clientY ?? 0;
        this.drag.acc.y += dy;
        if (this.drag.ctl.drag) this.drag.ctl.drag(dy, this.drag.acc);
        return res(this.drag.ctl);
      }
      const h = this._pick(raycaster);
      this._setBox(this.highlight, h?.mesh);
      this._hover(h?.ctl);
      return h ? res(h.ctl) : none;
    }
    if (type === 'down') {
      const h = this._pick(raycaster);
      if (!h) return none;
      const ctl = h.ctl, l = loc(h);
      if (ctl.key) {
        const m = this.sys.state.engine.magnetos;
        if (l.x > 0) {
          if (m === 3) { this.sys.set('engine.magnetos', 4); this.starting = true; }
          else if (m < 3) this.sys.set('engine.magnetos', m + 1);
        } else if (m > 0) this.sys.set('engine.magnetos', Math.min(m, 3) - 1);
      } else if (ctl.click) ctl.click(l, e);
      this.drag = { ctl, y: e.clientY ?? 0, acc: { y: 0 } };
      return res(ctl);
    }
    if (type === 'up') {
      if (this.starting) {
        this.starting = false;
        if (this.sys.release) this.sys.release('engine.magnetos');
        else this.sys.set('engine.magnetos', 3);
      }
      const ctl = this.drag?.ctl;
      this.drag = null;
      ctl?.up?.(e);
      return ctl ? res(ctl) : none;
    }
    if (type === 'wheel') {
      const h = this._pick(raycaster);
      if (!h) return none;
      const d = e.deltaY || e.deltaX || 0;
      if (d && h.ctl.key) this.sys.set('engine.magnetos', clamp(this.sys.state.engine.magnetos + (d < 0 ? 1 : -1), 0, 3));
      else if (d && h.ctl.wheel) h.ctl.wheel(d < 0 ? 1 : -1, e);
      return res(h.ctl);
    }
    return none;
  }

  _hover(ctl) {
    if (ctl === this.hover) return;
    this.hover?.hover?.(false);
    this.hover = ctl || null;
    this.hover?.hover?.(true);
  }

  _setBox(box, mesh, k = 1.15) {
    if (!mesh) { box.visible = false; return; }
    box.visible = true;
    box.position.copy(mesh.position);
    box.quaternion.copy(mesh.quaternion);
    box.scale.copy(mesh.scale).multiplyScalar(k);
  }

  // Checklist guide: pulse a frame around the control whose guide id / label starts with `prefix`.
  guide(prefix) {
    if (!this.guideBox) return null;
    if (!prefix || !this.inside) { this.guideBox.visible = false; return null; }
    const m = this.hits.find((h) => {
      const c = h.userData.ctl;
      return c.guide === prefix || (typeof c.label === 'function' ? c.label() : '').startsWith(prefix);
    });
    if (!m) { this.guideBox.visible = false; return null; }
    const t = performance.now() / 160;
    this._setBox(this.guideBox, m, 1.3 + 0.2 * Math.sin(t));
    this.guideBox.material.opacity = 0.65 + 0.35 * Math.sin(t);
    return m.getWorldPosition(new THREE.Vector3());
  }
}
