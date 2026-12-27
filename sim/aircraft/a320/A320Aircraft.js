// Airbus A320-200 (Swiss HB-JLS livery, CFM56-5B) for the civil page: exterior assets/models/a320.glb, the FlightGear
// A320-family (GPL-2.0, github.com/legoboyvdlp/A320-family) converted by tools/gltf/pack_a320.mjs (ac2glb.mjs --fgtree).
// Same interface as A320Aircraft / B779Aircraft: load(progress), root, eye, update(dt, readouts), setInterior(inside),
// pointer(), guide(), resetDamage(), dispose(), nextSeat(), effects.
//
// The model is real size in the FG frame (pit = (FG y, FG z, FG x): right, up, aft): body = pit - (0, CGZ, CGX).
// Every moving part keeps the FlightGear animation records (node.userData.fg) and is driven by them (a320Anim.js, incl.
// FG locked-track: side stays / drag struts / lock stays / torque links follow the legs) from our sim, FG property
// names mapped in _props(): nose gear (forward retraction, steering, oleo, doors), main gears (inboard retraction,
// oleo, side stays, fuselage doors in sequence), wheels rolling (fm omega), slats + Fowler flaps by CONFIG
// (0 / 1 / 1+F / 2 / 3 / FULL), 10 spoilers (roll 2-5, speedbrake 2-4, ground 1-5), ailerons, elevators + THS,
// rudder, CFM56 fans (N1) + 4 pivoting-door reversers per engine, retractable landing lights, AoA vanes, APU inlet,
// passenger door L1 + cargo doors (U on the ground).
// Draw calls: all animated objects are batched into one skinned mesh per material (one bone per FG object).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { glowTexture } from '../livery.js';
import { canvasTex } from '../materials.js';
import { applyLivery, resolveLivery } from '../liveries.js';
import { createJetEffects } from '../jet/jetEffects.js';
import { fgMatrix } from './a320Anim.js';

const MODEL_URL = new URL('../../../assets/models/a320.glb', import.meta.url).href;
export const A320CREDITS = '3D model (GPL-2.0): Airbus A320-200 — FlightGear A320-family authors (Josh Davidson / Octal450, Jonathan Redpath et al.), Swiss livery, https://github.com/legoboyvdlp/A320-family';
const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const approach = (x, t, d) => (x < t ? Math.min(t, x + d) : Math.max(t, x - d));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const DOOR_TIME = 8; // s, passenger door L1 + cargo doors
// wheels: FG object -> our wheel (0 nose, 1 left mains, 2 right mains)
const wheelOf = (n) => (n === 'NLGWheels' ? 0 : n === 'MLGWheelsL' ? 1 : n === 'MLGWheelsR' ? 2 : -1);
// CONFIG 0 1 1+F 2 3 FULL (fm.flap = config / 5): slat / flap angles (deg)
const SLAT = [0, 18, 18, 22, 22, 27], FLAP = [0, 0, 10, 15, 20, 35];
const cfgInterp = (tab, f) => { const x = clamp(f, 0, 1) * 5, i = Math.min(4, Math.floor(x)); return tab[i] + (tab[i + 1] - tab[i]) * (x - i); };

export class A320Aircraft {
  constructor({ renderer, scene, world, systems, fm, quality = 'medium', modelUrl = MODEL_URL, livery = 'default' } = {}) {
    Object.assign(this, { renderer, scene, world, fm, quality, modelUrl });
    this.livery = resolveLivery('a320', livery)?.id || 'default'; // real FG repaints (sim/aircraft/liveries.js): default Swiss, thy, pgt
    this.sys = systems;
    this.Q = { level: quality, hi: quality === 'high', low: quality === 'low' };
    this.spec = fm?.spec || globalThis.FS?.A320;
    const sp = this.spec;
    this.CGX = sp.modelFrame.cgx;
    this.CGZ = sp.modelFrame.cgz;
    this.root = new THREE.Group();
    this.root.name = 'aircraft';
    this.eye = new THREE.Vector3(...sp.pilotEye);
    const e = this.eye;
    this.seats = [
      { name: 'Kaptan koltuğu', eye: e.clone() },
      { name: 'Yardımcı pilot koltuğu', eye: new THREE.Vector3(-e.x, e.y, e.z) },
    ];
    this.seatIndex = 0;
    this.viewPitch = -10 * DEG;
    this.inside = false;
    this.time = 0;
    this.ext = { parts: {} };
    this.objs = []; // { name, recs, bone, st, wheel, M }
    this.byName = new Map();
    this.frame = 0;
    this.gearDoor = [0, 0, 0]; // nose, left, right gear doors (open while the gear travels)
    this.paxDoor = 0;
    this.door = 0; this.doorCmd = 0;
    this.sb = new Array(10).fill(0);
    this.rev = [0, 0];
    this.wheelAng = [0, 0, 0];
    this._n1 = [0, 0];
    this.landPos = [0, 0];
    this.apuFlap = 0;
    this._M = new THREE.Matrix4();
    scene?.add(this.root);
  }

  // FG frame (x aft, y right, z up) -> body
  F(x, y, z) { return new THREE.Vector3(y, z - this.CGZ, x - this.CGX); }

  async load(progress = () => {}) {
    progress(0.02, 'Airbus A320 modeli yükleniyor…');
    const gltf = await new GLTFLoader().loadAsync(this.modelUrl, (e) => e.total && progress(0.02 + (0.8 * e.loaded) / e.total, 'Airbus A320 modeli yükleniyor…'));
    progress(0.85, 'Hareketli yüzeyler hazırlanıyor…');
    this._build(gltf);
    if (this.livery !== 'default') await this.setLivery(this.livery);
    this._buildLights();
    progress(0.86, 'Kokpit yükleniyor…');
    try {
      // the FlightGear A320 flight deck (a320Cockpit.js); the placeholder boxes only if it cannot load
      const { A320Cockpit } = await import('./a320Cockpit.js');
      this.cockpit = new A320Cockpit({ ac: this, sys: this.sys, fm: this.fm, world: this.world, renderer: this.renderer });
      await this.cockpit.load((f, t) => progress(0.86 + f * 0.13, t));
    } catch (e) {
      console.warn('A320: flight deck unavailable, placeholder', e);
      this.cockpit = null;
      this._buildCockpit();
    }
    try {
      // exhausts: the two CFM56-5B nozzles (FG nozzle end x -2.54, y +-5.63, z -1.42)
      const ex = [[-5.63, -2.54, -1.42], [5.63, -2.54, -1.42]].map(([y, x, z]) => this.F(x, y, z).toArray());
      this.fx = this.effects = createJetEffects(this, ex);
    } catch (e) {
      console.warn('A320: effects disabled', e);
      this.fx = this.effects = null;
    }
    this.resetDamage();
    this.update(0, null);
    this.setInterior(false);
    progress(1, 'Airbus A320 hazır');
    return this;
  }

  // ------------------------------------------------------------------------------------------------------------
  _build(gltf) {
    const M = (this.model = new THREE.Group());
    M.position.set(0, -this.CGZ, -this.CGX);
    this.root.add(M);
    const src = gltf.scene;
    src.updateMatrixWorld(true);
    const meshesOf = (o) => (o.isMesh ? [o] : o.children.filter((c) => c.isMesh));
    const mats = new Map();
    const useMat = (m) => { const k = m.name + (m.side === THREE.DoubleSide ? '|ds' : '') + (m.vertexColors ? '|vc' : ''); if (!mats.has(k)) mats.set(k, this._material(m)); return mats.get(k); };
    // static airframe (merged by the converter) + the separately kept named statics
    const statics = [];
    src.traverse((o) => { if (o.userData?.fg && !o.userData.fg.some((a) => a.t !== 'keep')) statics.push(o); });
    const st = src.getObjectByName('static');
    if (st) statics.push(st);
    const sgeo = new Map();
    for (const o of statics) {
      for (const me of meshesOf(o)) {
        const m = useMat(me.material);
        if (!m.visible) continue;
        const g = me.geometry.clone().applyMatrix4(me.matrixWorld);
        for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
        const key = m.uuid + '|' + Object.keys(g.attributes).sort().join();
        if (!sgeo.has(key)) sgeo.set(key, { m, geos: [] });
        sgeo.get(key).geos.push(g.index ? g.toNonIndexed() : g);
      }
    }
    for (const { m, geos } of sgeo.values()) {
      const g = mergeGeometries(geos, false);
      if (!g) continue;
      const mesh = new THREE.Mesh(g, m);
      mesh.name = 'static';
      mesh.castShadow = !m.transparent; mesh.receiveShadow = true;
      M.add(mesh);
    }
    // animated objects -> bones; geometry batched per material into skinned meshes
    const groups = new Map();
    const bones = [];
    src.traverse((o) => {
      const fg = o.userData?.fg;
      if (!fg || !fg.some((a) => a.t !== 'keep')) return;
      const name = o.userData.obj || o.name;
      const bi = bones.length;
      const bone = new THREE.Bone();
      bone.matrixAutoUpdate = false;
      bones.push(bone);
      const o2 = { name, recs: fg, bone, st: { spin: [] }, wheel: wheelOf(name), M: new THREE.Matrix4(), frame: -1, busy: false };
      this.objs.push(o2);
      this.byName.set(name, o2);
      for (const me of meshesOf(o)) {
        const m = useMat(me.material);
        if (!m.visible) continue;
        let g = me.geometry.clone().applyMatrix4(me.matrixWorld);
        if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
        const n = g.attributes.position.count;
        const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
        for (let i = 0; i < n; i++) { si[i * 4] = bi; sw[i * 4] = 1; }
        g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
        g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
        for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color', 'skinIndex', 'skinWeight'].includes(k)) g.deleteAttribute(k);
        const key = m.uuid + '|' + Object.keys(g.attributes).sort().join();
        if (!groups.has(key)) groups.set(key, { m, geos: [] });
        groups.get(key).geos.push(g);
      }
    });
    for (const b of bones) M.add(b);
    M.updateMatrixWorld(true);
    this.skeleton = new THREE.Skeleton(bones);
    this.skinned = [];
    for (const { m, geos } of groups.values()) {
      const geo = mergeGeometries(geos, false);
      if (!geo) continue;
      const sm = new THREE.SkinnedMesh(geo, m);
      sm.frustumCulled = false;
      sm.castShadow = !m.transparent; sm.receiveShadow = true;
      M.add(sm);
      sm.updateMatrixWorld(true);
      sm.bind(this.skeleton, sm.matrixWorld);
      this.skinned.push(sm);
    }
    this.mats = mats;
  }

  // real airline skin (sim/aircraft/liveries.js): replaces the Fuse-Main / engine-CFM56 maps, same UVs
  async setLivery(id) {
    const e = await applyLivery(this.mats.values(), 'a320', id, this.renderer);
    this.livery = e?.id || 'default';
    return e;
  }

  _material(m) {
    const n = m.name || '';
    m.side = m.transparent || m.alphaTest > 0 || m.side === THREE.DoubleSide ? THREE.DoubleSide : THREE.FrontSide;
    const tex = m.map?.name || m.map?.image?.src || '';
    if (/Fuse-Main/i.test(n + tex)) Object.assign(m, { roughness: 0.34, metalness: 0.0 }); // Swiss gloss white paint, grey wing
    else if (/engine/i.test(n + tex)) Object.assign(m, { roughness: 0.35, metalness: 0.25 }); // cowls, fan, spinner, nozzle
    else if (/LandingGear/i.test(n + tex)) Object.assign(m, { roughness: 0.55, metalness: 0.35 }); // legs, wheels, tyres
    else if (/Static/i.test(n + tex)) Object.assign(m, { roughness: 0.6, metalness: 0.2 }); // bays, fairings, actuators
    else if (/^atlas/.test(n)) Object.assign(m, { roughness: 0.6, metalness: 0.15 });
    // AC3D diffuse factors (0.5-0.8) darken the skins under our PBR light: near-white base colour on the textured parts
    if (m.map && !m.transparent) m.color.setScalar(/Fuse-Main/i.test(n) ? 1 : /engine/i.test(n) ? 0.95 : 0.85);
    if (m.map) m.map.anisotropy = 8;
    this.world?.setupMaterial?.(m);
    return m;
  }

  _buildCockpit() {
    // placeholder flight deck (fallback when the FG 747-400 deck, b744Cockpit.js, cannot load): glareshield, panels, pedestal, floor
    const g = (this.pit = new THREE.Group());
    g.visible = false;
    const e = this.eye;
    const dark = new THREE.MeshStandardMaterial({ color: 0x3a3d40, roughness: 0.8 });
    const scr = new THREE.MeshStandardMaterial({ color: 0x05070a, roughness: 0.15, emissive: 0x0b1a2a, emissiveIntensity: 0.6 });
    this.world?.setupMaterial?.(dark); this.world?.setupMaterial?.(scr);
    const box = (w, h, d, x, y, z, rx = 0) => { const b = new THREE.BoxGeometry(w, h, d); if (rx) b.rotateX(rx); b.translate(x, y, z); return b; };
    const z0 = e.z - 0.95;
    g.add(new THREE.Mesh(mergeGeometries([
      box(2.9, 0.07, 0.45, 0, e.y - 0.42, z0 - 0.05),
      box(2.9, 0.6, 0.08, 0, e.y - 0.76, z0 + 0.12, -0.22),
      box(0.6, 0.5, 1.1, 0, e.y - 0.98, z0 + 0.75),
      box(3.2, 0.05, 3.0, 0, e.y - 1.2, e.z + 0.3),
    ]), dark));
    const s = [];
    for (const x of [-1.1, -0.62, -0.2, 0.2, 0.62, 1.1]) s.push(box(0.36, 0.3, 0.01, x, e.y - 0.74, z0 + 0.07, -0.22));
    g.add(new THREE.Mesh(mergeGeometries(s), scr));
    this.root.add(g);
  }

  _buildLights() {
    const glow = canvasTex(glowTexture(128), this.renderer);
    const R = this.root;
    const sprite = (pos, color, size) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      s.position.copy(pos); s.scale.setScalar(size);
      Object.assign(s.userData, { size, color: new THREE.Color(color) });
      s.renderOrder = 10; s.visible = false;
      R.add(s);
      return s;
    };
    const F = (...a) => this.F(...a);
    // positions = the FG light sub-models of A320-common.xml (+0.83 m: the common model's z offset)
    this.spr = {
      navL: sprite(F(1.894, -16.65, 1.148), 0xff2010, 0.8), navR: sprite(F(1.894, 16.65, 1.148), 0x20ff40, 0.8),
      tail: sprite(F(18.80, 0, 1.50), 0xffffff, 0.6),
      strobeL: sprite(F(2.04, -16.75, 1.15), 0xffffff, 2.6), strobeR: sprite(F(2.04, 16.75, 1.15), 0xffffff, 2.6),
      strobeT: sprite(F(18.85, 0, 1.45), 0xffffff, 1.8),
      beaconT: sprite(F(-3.586, 0, 2.78), 0xff2010, 1.3), beaconB: sprite(F(-3.97, 0, -1.70), 0xff2010, 1.3),
      landL: sprite(F(-2.05, -2.24, -0.72), 0xfff1d8, 1.1), landR: sprite(F(-2.05, 2.24, -0.72), 0xfff1d8, 1.1),
      turnL: sprite(F(-13.55, -0.2, -2.05), 0xfff1d8, 0.6), turnR: sprite(F(-13.55, 0.2, -2.05), 0xfff1d8, 0.6),
      taxi: sprite(F(-13.62, 0, -2.15), 0xfff1d8, 0.7),
      wingL: sprite(F(-9.99, -1.98, 0.63), 0xfff6e8, 0.5), wingR: sprite(F(-9.99, 1.98, 0.63), 0xfff6e8, 0.5),
      logoL: sprite(F(14.6, -3.2, 1.95), 0xfff6e8, 0.5), logoR: sprite(F(14.6, 3.2, 1.95), 0xfff6e8, 0.5),
    };
    const spot = (pos, angle, pitchDown, dist) => {
      const s = new THREE.SpotLight(0xfff0d8, 0, dist, angle, 0.45, 1.5);
      s.position.copy(pos);
      const t = new THREE.Object3D();
      t.position.set(pos.x, pos.y - Math.tan(pitchDown) * 10, pos.z - 10);
      R.add(s, t); s.target = t;
      return s;
    };
    this.landingLight = spot(F(-2.1, 0, -0.75), 11 * DEG, 3 * DEG, 1500);
    this.taxiLight = spot(F(-13.7, 0, -2.2), 28 * DEG, 7 * DEG, 400);
  }

  _spr(s, on, k) {
    s.visible = on > 0.001;
    if (s.visible) s.material.color.copy(s.userData.color).multiplyScalar(on * k * (this._night ? 3 : 1.6));
    if (s.visible && s.userData.size) s.scale.setScalar(s.userData.size * (this.inside ? 0.25 : 1) * (this._night ? 1 : 0.5));
  }

  _updateLights(r) {
    const st = this.sys?.state, lt = st?.lights || {};
    const powered = (r?.volts ?? (st?.electrical?.battery ? 24 : 0)) > 10;
    const nav = powered && !!lt.nav, strobeOn = powered && !!lt.strobe, beaconOn = powered && !!lt.beacon;
    const land = powered && !!lt.landing, taxi = powered && !!lt.taxi;
    const gearDown = (this.fm?.gearPos ?? 1) > 0.9;
    this._night = this.world?.isNight ? 1 : 0;
    const t = this.time, day = this._night ? 1 : 0.35, out = !this.inside;
    for (const k of ['navL', 'navR', 'tail']) this._spr(this.spr[k], nav ? 1 : 0, day);
    const c = this.cockpit, lx = c?.extLights?.() || null; // deck switches: { logo, wing, turnoff, nose: 0 off / 1 taxi / 2 T.O, land }
    for (const k of ['logoL', 'logoR']) this._spr(this.spr[k], (lx ? lx.logo : nav) && this._night && out ? 1 : 0, 0.6);
    for (const k of ['wingL', 'wingR']) this._spr(this.spr[k], lx?.wing && powered && out ? 1 : 0, 0.8);
    const sp = t % 1.2;
    const strobe = strobeOn && (sp < 0.05 || (sp > 0.11 && sp < 0.16)) ? 1 : 0;
    for (const k of ['strobeL', 'strobeR', 'strobeT']) this._spr(this.spr[k], strobe, this._night ? 2.5 : 0.9);
    const bp = t % 1;
    this._spr(this.spr.beaconT, beaconOn ? Math.max(0, Math.sin(bp * Math.PI * 2)) ** 6 : 0, 2.2);
    this._spr(this.spr.beaconB, beaconOn ? Math.max(0, Math.sin((bp + 0.5) * Math.PI * 2)) ** 6 : 0, 2.2);
    // retractable landing lights: out (FG landing-light-pos) before they shine
    const lOut = Math.min(this.landPos[0], this.landPos[1]) > 0.95;
    for (const k of ['landL', 'landR']) this._spr(this.spr[k], land && lOut && out ? 1 : 0, 1.3);
    const turn = powered && (lx ? lx.turnoff : taxi) && gearDown;
    for (const k of ['turnL', 'turnR']) this._spr(this.spr[k], turn && out ? 1 : 0, 1.0);
    this._spr(this.spr.taxi, taxi && gearDown && out ? 1 : 0, 1.2);
    this.landingLight.intensity = land && lOut ? 7000 : 0;
    this.taxiLight.intensity = taxi && gearDown ? 2500 : 0;
  }

  // ------------------------------------------------------------------------------------------------------------
  update(dt, readouts) {
    if (!this.model) return;
    const fm = this.fm, r = readouts || {};
    this.time += dt;
    if (fm?.pos) {
      this.root.position.set(fm.pos[0], fm.pos[1], fm.pos[2]);
      this.root.quaternion.set(fm.q[0], fm.q[1], fm.q[2], fm.q[3]);
    }
    this.door = dt ? approach(this.door, this.doorCmd, dt / DOOR_TIME) : this.doorCmd;
    this._animate(dt, fm, r);
    this._updateLights(r);
    if (this.fx) this.fx.update(dt);
    this.cockpit?.update?.(dt, r, this.inside);
  }

  _props(dt, fm, r) {
    const P = this._P || (this._P = {});
    const gs = fm?.gearState || [];
    const g = clamp(fm?.gearPos ?? 1, 0, 1);
    for (let i = 0; i < 3; i++) P[`gear/gear[${i}]/position-norm`] = g;
    // gear doors (nose forward doors, main-gear fuselage doors): open while the gear travels, closed when locked
    const moving = g > 0.003 && g < 0.997;
    for (let i = 0; i < 3; i++) this.gearDoor[i] = dt ? approach(this.gearDoor[i], moving ? 1 : 0, dt / 1.6) : moving ? 1 : 0;
    P['systems/hydraulic/gear/door-nose'] = smooth(0, 1, this.gearDoor[0]);
    P['systems/hydraulic/gear/door-left'] = smooth(0, 1, this.gearDoor[1]);
    P['systems/hydraulic/gear/door-right'] = smooth(0, 1, this.gearDoor[2]);
    // oleos (FG compression-norm x 0.3048 m)
    for (let i = 0; i < 3; i++) P[`gear/gear[${i}]/compression-norm`] = (gs[i]?.contact ? clamp(gs[i]?.compression || 0, 0, 0.4) : 0) / 0.3048;
    // nose steering (FG float[1] = steering-norm x 75 deg)
    P['sim/multiplay/generic/float[1]'] = g > 0.99 ? clamp((fm?._steer || 0) / (75 * DEG), -1, 1) : 0;
    // flight controls (deg, FG multiplay floats of A320-main.xml)
    const s = fm?.surf || {};
    const ail = clamp(s.aileron || 0, -1, 1), el = clamp(s.elevator || 0, -1, 1), rud = clamp(s.rudder || 0, -1, 1);
    const v = Math.hypot(fm?.vel?.[0] || 0, fm?.vel?.[2] || 0);
    P['sim/multiplay/generic/float[4]'] = P['sim/multiplay/generic/float[5]'] = el * (el > 0 ? 30 : 17);
    P['sim/multiplay/generic/float[6]'] = ail * 25; // left (FG factor -1)
    P['sim/multiplay/generic/float[7]'] = ail * 25; // right (FG factor +1)
    P['sim/multiplay/generic/float[8]'] = rud * 30 * (1 - 0.7 * smooth(80, 300, (+r.ias || v * 1.943844))); // rudder travel limiter
    P['sim/multiplay/generic/float[9]'] = -clamp(fm?.controls?.trim || 0, -1, 1) * 4; // THS
    const flap = clamp(fm?.flap || 0, 0, 1);
    P['sim/multiplay/generic/float[11]'] = cfgInterp(SLAT, flap) / 27;
    P['sim/multiplay/generic/float[12]'] = cfgInterp(FLAP, flap) / 40;
    P['sim/multiplay/generic/float[10]'] = 0;
    // spoilers 1 (inboard) .. 5 (outboard): roll 2-5 (35 deg), flight speedbrake 2-4 (40 deg), ground 1-5 (50 deg)
    const sbx = clamp(fm?.speedbrakePos ?? fm?.controls?.speedbrake ?? 0, 0, 1);
    const ground = fm?.onGround !== false && gs.some((q) => q?.contact);
    const k = dt ? Math.min(1, dt * 5) : 1;
    for (let i = 0; i < 10; i++) {
      const left = i < 5, n = (i % 5) + 1;
      const roll = n >= 2 ? smooth(0.08, 1, left ? -ail : ail) * 35 : 0;
      const want = Math.max(sbx * (ground ? 50 : n >= 2 && n <= 4 ? 40 : 0), roll);
      this.sb[i] += (want - this.sb[i]) * k;
      P[`systems/fcs/spoiler-${left ? 'l' : 'r'}${n}/final-deg`] = this.sb[i];
    }
    // reversers per engine; N1 (FG multiplay engines[3] / [4])
    const rp = r.reverserPos || [r.reverse || 0, r.reverse || 0];
    for (let i = 0; i < 2; i++) this.rev[i] += ((+rp[i] || 0) - this.rev[i]) * (dt ? Math.min(1, dt * 4) : 1);
    const n1 = r.n1;
    if (n1 != null) for (let i = 0; i < 2; i++) this._n1[i] = +(Array.isArray(n1) ? n1[i] : n1) || 0;
    for (let i = 0; i < 2; i++) {
      P[`engines/engine[${i}]/reverser-pos-norm`] = this.rev[i];
      P[`engines/engine[${i + 3}]/n1`] = this._n1[i];
    }
    // retractable landing lights (out with the LAND switch on), AoA vanes, APU inlet flap, doors
    const lt = this.sys?.state?.lights || {}, lx = this.cockpit?.extLights?.() || null;
    const landOut = lx ? lx.land : !!lt.landing;
    for (let i = 0; i < 2; i++) this.landPos[i] = dt ? approach(this.landPos[i], landOut ? 1 : 0, dt / 3) : landOut ? 1 : 0;
    P['controls/lighting/landing-light-pos-l'] = this.landPos[0];
    P['controls/lighting/landing-light-pos-r'] = this.landPos[1];
    P['fdm/jsbsim/aero/alpha-deg-fixed'] = v > 15 ? clamp(+r.alpha || fm?.alpha / DEG || 0, -10, 25) : 0;
    this.apuFlap = dt ? approach(this.apuFlap, this.cockpit?.apuRunning?.() ? 1 : 0, dt / 4) : 0;
    P['controls/apu/inlet-flap/position-norm'] = this.apuFlap;
    const d = smooth(0, 1, this.door);
    P['sim/model/door-positions/doorl1/position-norm'] = d;
    P['sim/model/door-positions/cargofwd/position-norm'] = d;
    P['sim/model/door-positions/cargoaft/position-norm'] = d;
    return P;
  }

  _animate(dt, fm, r) {
    const P = this._P2 = this._props(dt, fm, r);
    const get = (p) => P[p] ?? 0;
    const gs = fm?.gearState || [];
    if (dt) for (let i = 0; i < 3; i++) this.wheelAng[i] = (this.wheelAng[i] + (gs[i]?.omega || 0) * dt / DEG) % 360;
    this.frame++;
    const frame = this.frame;
    // locked-track targets: the target object's matrix of this frame (cycles, e.g. the two side-stay halves that
    // track each other, read the previous frame's - their pivots only move with the legs)
    const matOf = (o) => {
      if (o.frame === frame || o.busy) return o.M;
      o.busy = true;
      const spinFn = o.wheel >= 0 ? (a) => (/rollspeed/.test(a.p || '') ? this.wheelAng[o.wheel] : null) : null;
      fgMatrix(o.recs, get, o.st, dt, this._M, spinFn, this._ctx);
      o.M.copy(this._M);
      o.busy = false; o.frame = frame;
      return o.M;
    };
    this._ctx ||= { target: (name) => { const o = this.byName.get(name); return o ? matOf(o) : null; } };
    for (const o of this.objs) {
      o.bone.matrix.copy(matOf(o));
      o.bone.matrixWorldNeedsUpdate = true;
    }
  }

  // ------------------------------------------------------------------------------------------------------------
  setInterior(inside) {
    this.inside = !!inside;
    if (this.pit) this.pit.visible = this.inside;
    this.cockpit?.setVisible?.(this.inside);
    if (this.spr) for (const k in this.spr) { const s = this.spr[k]; s.scale.setScalar(s.userData.size * (inside ? 0.25 : 1)); }
  }

  // U key (main.js toggleCargoDoor): passenger door L1 + forward / aft cargo doors (ground, stopped)
  toggleCargoDoor() {
    const fm = this.fm, v = Math.hypot(fm?.vel?.[0] || 0, fm?.vel?.[2] || 0);
    if (!this.doorCmd && (!(fm?.onGround ?? true) || v > 0.5)) return 'Kapılar yalnız yerde, dururken açılır';
    this.doorCmd = this.doorCmd ? 0 : 1;
    return this.doorCmd ? 'Yolcu kapısı L1 + kargo kapıları AÇILIYOR' : 'Kapılar KAPANIYOR';
  }

  resetDamage() {
    this.fx?.reset();
    this.doorCmd = this.door = 0;
    this.sb.fill(0); this.rev = [0, 0];
    const g = this.fm?.gearPos ?? 1;
    this.gearDoor.fill(g > 0.003 && g < 0.997 ? 1 : 0);
  }

  dispose() {
    this.scene?.remove(this.root);
    if (this.fx) for (const m of [this.fx.particles?.mesh, this.fx.marks?.mesh]) if (m) this.scene?.remove(m);
    this.skeleton?.dispose();
    const seen = new Set();
    this.root.traverse((o) => {
      if (o.geometry && !seen.has(o.geometry)) { seen.add(o.geometry); o.geometry.dispose(); }
      for (const m of [].concat(o.material || [])) {
        if (seen.has(m)) continue;
        seen.add(m);
        for (const k in m) if (m[k]?.isTexture && !seen.has(m[k])) { seen.add(m[k]); m[k].dispose(); }
        m.dispose();
      }
    });
  }

  nextSeat() {
    this.seatIndex = (this.seatIndex + 1) % this.seats.length;
    const st = this.seats[this.seatIndex];
    this.eye.copy(st.eye);
    return st;
  }

  pointer(type, raycaster, event) { return this.cockpit?.pointer(type, raycaster, event) || { consumed: false, cursor: '', label: '' }; }
  guide(prefix) { return this.cockpit?.guide(prefix) ?? null; }
}
