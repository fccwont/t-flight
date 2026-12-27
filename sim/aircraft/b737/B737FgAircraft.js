// Boeing 737-800 for the civil page, FlightGear exterior (default; the Sketchfab MAX 8 stays on ?b737model=max,
// B737Aircraft.js): assets/models/b737fg.glb, the FlightGear 737-800YV (GPL-2.0, github.com/YV3399/737-800YV)
// converted by tools/gltf/pack_b737fg.mjs (ac2glb.mjs --fgtree). Its single skin texture "737-800" takes the real
// airline repaints of the same model (THY, AJet, Pegasus, SunExpress, Corendon...: sim/aircraft/liveries.js).
// Same interface as B737Aircraft: load(progress), root, eye, update(dt, readouts), setInterior(inside), pointer(),
// guide(), resetDamage(), dispose(), nextSeat(), toggleCargoDoor(), setLivery(id), effects; same flight deck
// (b737FgCockpit.js, made from the same FG model: its fuselage shell is this exterior's nose).
//
// Frame: FG (x aft, y right, z up; 737-800.ac origin mid-fuselage) -> body = (y, z - CGZ, x - CGX). The deck's own
// fit (PIT, made against the MAX 8) puts FG x = 0 at body z 1.29 / FG z = 0 at body y -0.465; this exterior keeps the
// flight model's gear (FS.B737.gear: mains z 0.975, tyre bottom y -3.09) so exterior + deck move by SHIFT together.
// Every moving part keeps its FG animation records (node.userData.fg), driven from our sim in _props(): flaps (Fowler
// travel + rotation, aft flaps), slats + Krueger flaps, ailerons + tabs, 12 spoilers (roll / flight / ground),
// elevators, rudder, gear (retraction, oleo + torque links, wheels, steering, doors), CFM56 fans, reversers, doors.
// Draw calls: animated objects batched into one skinned mesh per material (one bone per FG object).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { glowTexture } from '../livery.js';
import { canvasTex } from '../materials.js';
import { applyLivery, resolveLivery } from '../liveries.js';
import { createJetEffects } from '../jet/jetEffects.js';
import { fgMatrix } from '../a320/a320Anim.js';

const MODEL_URL = new URL('../../../assets/models/b737fg.glb', import.meta.url).href;
export const B737FG_CREDITS = '3D model (GPL-2.0): Boeing 737-800 — FlightGear 737-800YV authors (YV3399 et al.), https://github.com/YV3399/737-800YV';
const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const approach = (x, t, d) => (x < t ? Math.min(t, x + d) : Math.max(t, x - d));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const DOOR_TIME = 6;
// deck fit (b737FgCockpit PIT): body = FG + (1.29 aft, -0.465 up); + SHIFT (FG mains on the FM's gear points)
const SHIFT = [0, 0.345, -0.603];
const CGX = -(1.29 + SHIFT[2]), CGZ = 0.465 - SHIFT[1];

export class B737FgAircraft {
  constructor({ renderer, scene, world, systems, fm, quality = 'medium', modelUrl = MODEL_URL, livery = 'default' } = {}) {
    Object.assign(this, { renderer, scene, world, fm, quality, modelUrl });
    this.livery = resolveLivery('b737', livery)?.id || 'default';
    this.sys = systems;
    this.Q = { level: quality, hi: quality === 'high', low: quality === 'low' };
    this.spec = fm?.spec || globalThis.FS?.B737;
    this.CGX = CGX; this.CGZ = CGZ;
    this.root = new THREE.Group();
    this.root.name = 'aircraft';
    this.eye = new THREE.Vector3(...(this.spec?.pilotEye || [-0.53, 0.66, -14.75]));
    const e = this.eye;
    this.seats = [
      { name: 'Kaptan koltuğu', eye: e.clone() },
      { name: 'Yardımcı pilot koltuğu', eye: new THREE.Vector3(-e.x, e.y, e.z) },
      { name: 'Gözlemci koltuğu', eye: new THREE.Vector3(0.25, e.y + 0.08, e.z + 1.25) },
    ];
    this.seatIndex = 0;
    this.viewPitch = -12 * DEG;
    this.inside = false;
    this.time = 0;
    this.ext = { parts: {} };
    this.objs = [];
    this.frame = 0;
    this.sb = new Array(12).fill(0);
    this.rev = [0, 0];
    this.wheelAng = [0, 0, 0];
    this._n1 = [0, 0];
    this.slat = 0;
    this.door = 0; this.doorCmd = 0;
    this._logoLit = { value: 0 }; // written by the deck (logo light switch)
    this._M = new THREE.Matrix4();
    scene?.add(this.root);
  }

  // FG frame (x aft, y right, z up) -> body
  F(x, y, z) { return new THREE.Vector3(y, z - this.CGZ, x - this.CGX); }

  async load(progress = () => {}) {
    progress(0.02, 'Boeing 737 modeli yükleniyor…');
    const gltf = await new GLTFLoader().loadAsync(this.modelUrl, (e) => e.total && progress(0.02 + (0.4 * e.loaded) / e.total, 'Boeing 737 modeli yükleniyor…'));
    progress(0.45, 'Uçuş yüzeyleri hazırlanıyor…');
    this._build(gltf);
    if (this.livery !== 'default') await this.setLivery(this.livery);
    this._buildLights();
    progress(0.55, 'Kokpit yükleniyor…');
    try {
      const { B737FgCockpit } = await import('./b737FgCockpit.js');
      this.cockpit = new B737FgCockpit({ ac: this, sys: this.sys, fm: this.fm, world: this.world, renderer: this.renderer });
      this.cockpit.group.position.set(...SHIFT);
      await this.cockpit.load((f, t) => progress(0.55 + f * 0.42, t));
      const sh = new THREE.Vector3(...SHIFT);
      this.eye.add(sh);
      for (const s of this.seats) s.eye.add(sh);
    } catch (e) {
      console.warn('B737: cockpit unavailable', e);
      this.cockpit = null;
    }
    try {
      this.fx = this.effects = createJetEffects(this, [-1, 1].map((s) => this.F(-0.6, s * 4.84, -1.25).toArray()));
    } catch (e) {
      console.warn('B737: effects disabled', e);
      this.fx = this.effects = null;
    }
    this.resetDamage();
    this.update(0, null);
    this.setInterior(false);
    progress(1, 'Boeing 737 hazır');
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
    const KEEP = ['position', 'normal', 'uv', 'color'];
    // static airframe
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
        for (const k of Object.keys(g.attributes)) if (!KEEP.includes(k)) g.deleteAttribute(k);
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
    // animated objects -> bones
    const groups = new Map();
    const bones = [];
    src.traverse((o) => {
      const fg = o.userData?.fg;
      if (!fg || !fg.some((a) => a.t !== 'keep')) return;
      const name = o.userData.obj || o.name;
      // FG typo: the right aileron tab follows float[9] (the elevator) -> the right aileron's float[8]
      const recs = name === 'ailerontabrh' ? fg.map((a) => (a.p === 'sim/multiplay/generic/float[9]' ? { ...a, p: 'sim/multiplay/generic/float[8]', f: 20 } : a)) : fg;
      const bi = bones.length;
      const bone = new THREE.Bone();
      bone.matrixAutoUpdate = false;
      bones.push(bone);
      this.objs.push({ name, recs, bone, st: { spin: [] }, M: new THREE.Matrix4(), frame: -1, busy: false });
      for (const me of meshesOf(o)) {
        const m = useMat(me.material);
        if (!m.visible) continue;
        const g = me.geometry.clone().applyMatrix4(me.matrixWorld);
        if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
        const n = g.attributes.position.count;
        const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
        for (let i = 0; i < n; i++) { si[i * 4] = bi; sw[i * 4] = 1; }
        g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
        g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
        for (const k of Object.keys(g.attributes)) if (![...KEEP, 'skinIndex', 'skinWeight'].includes(k)) g.deleteAttribute(k);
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

  // real airline skin (sim/aircraft/liveries.js): replaces the "737-800" map (fuselage, fin, engines, winglets)
  async setLivery(id) {
    const e = await applyLivery(this.mats.values(), 'b737', id, this.renderer);
    this.livery = e?.id || 'default';
    return e;
  }

  _material(m) {
    const n = m.name || '';
    m.side = m.transparent || m.alphaTest > 0 || m.side === THREE.DoubleSide ? THREE.DoubleSide : THREE.FrontSide;
    if (n === '737-800') Object.assign(m, { roughness: 0.33, metalness: 0.0 }); // gloss paint
    else if (/newwings|HorzStab|Fairing/.test(n)) Object.assign(m, { roughness: 0.5, metalness: 0.15 }); // grey wing / stab
    else if (/fans/.test(n)) Object.assign(m, { roughness: 0.35, metalness: 0.6 });
    else if (/^atlas|^col/.test(n)) Object.assign(m, { roughness: 0.55, metalness: 0.2 });
    // AC3D diffuse factors darken the skins under our PBR light: near-white base colour on the textured parts
    if (m.map && !m.transparent) m.color.setScalar(n === '737-800' ? 1 : 0.9);
    if (m.map) m.map.anisotropy = 8;
    this.world?.setupMaterial?.(m);
    return m;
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
    // positions = the FG light sub-models of 737-800.xml
    this.spr = {
      navL: sprite(F(3.6, -17.03, 1.06), 0xff2010, 0.9), navR: sprite(F(3.6, 17.03, 1.06), 0x20ff40, 0.9),
      tail: sprite(F(18.7, 0, 2.0), 0xffffff, 0.7),
      strobeL: sprite(F(3.7, -17.05, 1.06), 0xffffff, 3.0), strobeR: sprite(F(3.7, 17.05, 1.06), 0xffffff, 3.0),
      strobeT: sprite(F(18.7, 0, 2.06), 0xffffff, 2.4),
      beaconT: sprite(F(0, 0, 2.57), 0xff2010, 1.5), beaconB: sprite(F(0, 0, -2.3), 0xff2010, 1.5),
      landL: sprite(F(-4.9, -2.14, -0.51), 0xfff1d8, 1.4), landR: sprite(F(-4.98, 2.14, -0.51), 0xfff1d8, 1.4),
      turnL: sprite(F(-7.1, -1.0, -1.35), 0xfff1d8, 0.9), turnR: sprite(F(-7.1, 1.0, -1.35), 0xfff1d8, 0.9),
      taxi: sprite(F(-15.78, 0, -1.6), 0xfff1d8, 1.0),
    };
    const spot = (pos, angle, pitchDown, dist = 1400) => {
      const s = new THREE.SpotLight(0xfff0d8, 0, dist, angle, 0.45, 1.5);
      s.position.copy(pos);
      const t = new THREE.Object3D();
      t.position.set(pos.x, pos.y - Math.tan(pitchDown) * 10, pos.z - 10);
      R.add(s, t);
      s.target = t; s.castShadow = false;
      return s;
    };
    this.landingLight = spot(F(-4.9, 0, -0.6), 9 * DEG, 2.5 * DEG);
    this.taxiLight = spot(F(-15.9, 0, -1.7), 26 * DEG, 6 * DEG, 400);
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
    const gearDown = (this.fm?.gearPos ?? 1) > 0.9;
    const land = powered && !!lt.landing, taxi = powered && !!lt.taxi;
    this._night = this.world?.isNight ? 1 : 0;
    const t = this.time, day = this._night ? 1 : 0.35, out = !this.inside;
    for (const k of ['navL', 'navR', 'tail']) this._spr(this.spr[k], nav ? 1 : 0, day);
    const sp = t % 1.0;
    const strobe = strobeOn && (sp < 0.05 || (sp > 0.11 && sp < 0.16)) ? 1 : 0;
    this._spr(this.spr.strobeL, strobe, this._night ? 2.5 : 0.9);
    this._spr(this.spr.strobeR, strobe, this._night ? 2.5 : 0.9);
    this._spr(this.spr.strobeT, strobeOn && sp > 0.5 && sp < 0.55 ? 1 : 0, this._night ? 2.5 : 0.9);
    const bp = t % 1;
    this._spr(this.spr.beaconT, beaconOn ? Math.max(0, Math.sin(bp * Math.PI * 2)) ** 6 : 0, 2.2);
    this._spr(this.spr.beaconB, beaconOn ? Math.max(0, Math.sin((bp + 0.5) * Math.PI * 2)) ** 6 : 0, 2.2);
    for (const k of ['landL', 'landR']) this._spr(this.spr[k], land && out ? 1 : 0, 1.3);
    for (const k of ['turnL', 'turnR']) this._spr(this.spr[k], taxi && gearDown && out ? 1 : 0, 1.0);
    this._spr(this.spr.taxi, taxi && gearDown && out ? 1 : 0, 1.1);
    this.landingLight.intensity = land ? 6000 : 0;
    this.taxiLight.intensity = taxi && gearDown ? 2200 : 0;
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
    const gs = fm?.gearState || [], dmg = fm?.damage || {};
    const g = clamp(fm?.gearPos ?? (fm?.controls?.gear === 0 ? 0 : 1), 0, 1);
    P['gear/gear[0]/position-norm'] = dmg.noseGear === 'collapsed' ? 0.3 : g;
    P['gear/gear[1]/position-norm'] = dmg.leftGear === 'collapsed' ? 0.45 : g;
    P['gear/gear[2]/position-norm'] = dmg.rightGear === 'collapsed' ? 0.45 : g;
    // oleos (FG compression-norm x 0.3048 m)
    for (let i = 0; i < 3; i++) P[`gear/gear[${i}]/compression-norm`] = (gs[i]?.contact ? clamp(gs[i]?.compression || 0, 0, 0.36) : 0) / 0.3048;
    P['fdm/jsbsim/fcs/steer-pos-deg'] = g > 0.99 ? (fm?._steer || 0) / DEG : 0;
    // flight controls: ailerons +-20 deg (FG table -1 -> 41 / +1 -> 31), elevators 22 up / 15 down, rudder +-26
    const s = fm?.surf || {};
    const ail = clamp(s.aileron || 0, -1, 1), el = clamp(s.elevator || 0, -1, 1), rud = clamp(s.rudder || 0, -1, 1);
    const ailN = ail < 0 ? ail * 20 / 41 : ail * 20 / 31;
    P['sim/multiplay/generic/float[7]'] = ailN;
    P['sim/multiplay/generic/float[8]'] = ail < 0 ? ail * 20 / 31 : ail * 20 / 41;
    const elD = -el * (el > 0 ? 22 : 15);
    P['sim/multiplay/generic/float[9]'] = P['sim/multiplay/generic/float[10]'] = elD / 30;
    P['sim/multiplay/generic/float[11]'] = -rud * 26 / 29;
    // flaps: FG flap-pos-norm = deg / 40 (slats: half out flaps 1-5, full from 25 - FG tables), Kruegers with any flap
    const flap = clamp(fm?.flap || 0, 0, 1);
    this.slat = dt ? approach(this.slat, flap, dt / 4) : flap;
    P['surface-positions/flap-pos-norm'] = this.slat;
    // spoilers: 1 / 6 (7 / 12) ground, 2-5 (8-11) flight + roll; norm (FG factors give the angles)
    const sbx = clamp(fm?.speedbrakePos ?? fm?.controls?.speedbrake ?? 0, 0, 1);
    const ground = fm?.onGround !== false && gs.some((q) => q?.contact);
    const k = dt ? Math.min(1, dt * 5) : 1;
    for (let i = 0; i < 12; i++) {
      const left = i < 6, n = i % 6, gnd = n === 0 || n === 5;
      const roll = gnd ? 0 : smooth(0.1, 1, left ? -ail : ail);
      const want = Math.max(gnd ? (ground ? sbx : 0) : sbx * (ground ? 1 : 0.55), roll);
      this.sb[i] += (want - this.sb[i]) * k;
      P[`controls/flight/spoiler-${i + 1}`] = this.sb[i];
    }
    // reversers, N1
    const rp = r.reverserPos || [r.reverse || 0, r.reverse || 0];
    for (let i = 0; i < 2; i++) this.rev[i] += ((+rp[i] || 0) - this.rev[i]) * (dt ? Math.min(1, dt * 4) : 1);
    P['engines/engine/reverser-pos-norm'] = P['engines/engine[0]/reverser-pos-norm'] = this.rev[0];
    P['engines/engine[1]/reverser-pos-norm'] = this.rev[1];
    const n1 = r.n1;
    if (n1 != null) for (let i = 0; i < 2; i++) this._n1[i] = +(Array.isArray(n1) ? n1[i] : n1) || 0;
    P['engines/engine[0]/n1'] = P['engines/engine/n1'] = this._n1[0];
    P['engines/engine[1]/n1'] = this._n1[1];
    // doors (U): forward entry L1 + cargo doors - FG Pos1 = out 5 cm, Pos2 = slide
    const d1 = smooth(0, 0.25, this.door), d2 = smooth(0.25, 1, this.door);
    for (const dn of ['LFDoor/LFDoorPos', 'CFDoor/CFDoorPos', 'CRDoor/CRDoorPos']) { P[`controls/doors/${dn}1/position-norm`] = d1; P[`controls/doors/${dn}2/position-norm`] = d2; }
    return P;
  }

  _animate(dt, fm, r) {
    const P = this._props(dt, fm, r);
    const get = (p) => P[p] ?? 0;
    const gs = fm?.gearState || [];
    if (dt) for (let i = 0; i < 3; i++) this.wheelAng[i] = (this.wheelAng[i] + Math.abs(gs[i]?.omega || 0) * dt / DEG) % 360;
    this.frame++;
    for (const o of this.objs) {
      const spinFn = (a) => { const m = /gear\[(\d)\]\/rollspeed/.exec(a.p || ''); return m ? this.wheelAng[+m[1]] * Math.sign(a.f || 1) : null; };
      fgMatrix(o.recs, get, o.st, dt, this._M, spinFn, null);
      o.bone.matrix.copy(this._M);
      o.bone.matrixWorldNeedsUpdate = true;
    }
  }

  // ------------------------------------------------------------------------------------------------------------
  setInterior(inside) {
    this.inside = !!inside;
    // the deck carries its own FG fuselage shell (the same nose): the exterior is not drawn from the seats
    if (this.model) this.model.visible = !this.inside;
    this.cockpit?.setVisible?.(this.inside);
    if (this.spr) for (const k in this.spr) { const s = this.spr[k]; s.scale.setScalar(s.userData.size * (inside ? 0.25 : 1)); }
  }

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
        for (const k in m) if (m[k]?.isTexture && !seen.has(m[k]) && !/liveries\//.test(m[k].name || '')) { seen.add(m[k]); m[k].dispose(); }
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
