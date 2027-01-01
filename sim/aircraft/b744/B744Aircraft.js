// Boeing 747-400 (KLM "City of Tokyo" PH-BFT livery) for the civil page: exterior assets/models/b744.glb, the
// FlightGear 747-400 (GPL-2.0, github.com/Gijsrooy/747-400) converted by tools/gltf/pack_b744.mjs (ac2glb.mjs).
// Same interface as B779Aircraft / ConcordeAircraft: load(progress), root, eye, update(dt, readouts),
// setInterior(inside), pointer(), guide(), resetDamage(), dispose(), nextSeat(), effects.
//
// The model is real size in the FG frame (pit = (FG y, FG z, FG x): right, up, aft): body = pit - (0, CGZ, CGX).
// Every moving part keeps the FlightGear animation records (node.userData.fg) and is driven by them (b744Anim.js) from
// our sim, FG property names mapped in _props(): nose gear (forward retraction, steering, oleo), 2 wing gears
// (inboard retraction, truck tilt once airborne) + 2 body gears (forward retraction, aft-axle steering in tight
// turns), the gear doors in sequence, wheels rolling (fm omega), inboard Krueger flaps (out from flaps 1), triple-
// slotted trailing-edge flaps (fore / main / aft flap tracks), 12 spoiler panels (roll / flight speedbrake / ground),
// inboard + outboard ailerons (outboard locked out flaps up at speed), elevators + stabilizer trim, rudder, 4 CF6-80C2
// fans (N1) + translating-cowl reversers, forward lower cargo door (U on the ground).
// Draw calls: all animated objects are batched into one skinned mesh per material (one bone per FG object).
// Flight deck: the FG 747-400 deck (b744Cockpit.js + b744Deck.js systems / picks + b744Displays.js live screens).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { glowTexture } from '../livery.js';
import { applyLivery, resolveLivery } from '../liveries.js';
import { canvasTex } from '../materials.js';
import { createJetEffects } from '../jet/jetEffects.js';
import { fgMatrix } from './b744Anim.js';

const MODEL_URL = new URL('../../../assets/models/b744.glb', import.meta.url).href;
export const B744CREDITS = '3D model (GPL-2.0): Boeing 747-400 — FlightGear 747-400 authors (Gijs de Rooy et al.), KLM livery, https://github.com/Gijsrooy/747-400';
const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const approach = (x, t, d) => (x < t ? Math.min(t, x + d) : Math.max(t, x - d));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const NOSE_PRE = 0.43; // m: the FDM nose contact sits this much above the fully extended model wheel (flight/b744.js)
const DOOR_TIME = 12; // s, forward cargo door
// wheels: FG object -> our wheel (0 nose, 1 left mains, 2 right mains)
const wheelOf = (n) => (/^GearNoseWheels/.test(n) ? 0 : /^[wb]lg\.l[fr]$/.test(n) ? 1 : /^[wb]lg\.r[fr]$/.test(n) ? 2 : -1);

// place of the dummy walls of the upper deck (pit frame) and the cut of an unindexed geometry into [inside the box, outside] parts
const DUMMY = new THREE.Box3(new THREE.Vector3(-2.1, 2.3, -23.35), new THREE.Vector3(2.05, 4.35, -20.9));
function splitByBox(g, box) {
  const p = g.attributes.position, v = new THREE.Vector3(), lists = [[], []];
  for (let i = 0; i < p.count; i += 3) {
    let all = true;
    for (let k = 0; k < 3 && all; k++) all = box.containsPoint(v.fromBufferAttribute(p, i + k));
    lists[all ? 0 : 1].push(i, i + 1, i + 2);
  }
  if (!lists[0].length) return [[false, g]];
  return lists.map((list, n) => {
    const part = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(g.attributes)) {
      const q = new Float32Array(list.length * a.itemSize);
      list.forEach((j, to) => { for (let c = 0; c < a.itemSize; c++) q[to * a.itemSize + c] = a.getComponent(j, c); });
      part.setAttribute(name, new THREE.BufferAttribute(q, a.itemSize));
    }
    return [n === 0, part];
  }).filter(([, part]) => part.attributes.position.count);
}

export class B744Aircraft {
  constructor({ renderer, scene, world, systems, fm, quality = 'medium', modelUrl = MODEL_URL, livery = 'default' } = {}) {
    this.livery = resolveLivery('b744', livery)?.id || 'default';
    Object.assign(this, { renderer, scene, world, fm, quality, modelUrl });
    this.sys = systems;
    this.Q = { level: quality, hi: quality === 'high', low: quality === 'low' };
    this.spec = fm?.spec || globalThis.FS?.B744;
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
    this.objs = []; // { name, recs, bone, st, wheel }
    this.door = 0; this.doorCmd = 0;
    this.sb = new Array(12).fill(0);
    this.rev = [0, 0];
    this.wheelAng = [0, 0, 0];
    this.tilt = 0; // main trucks: 0 = loaded (level), 1 = airborne (tilted)
    this._n1 = [0, 0, 0, 0];
    this._M = new THREE.Matrix4();
    scene?.add(this.root);
  }

  // FG frame (x aft, y right, z up) -> body
  F(x, y, z) { return new THREE.Vector3(y, z - this.CGZ, x - this.CGX); }

  async load(progress = () => {}) {
    progress(0.02, 'Boeing 747-400 modeli yükleniyor…');
    const gltf = await new GLTFLoader().loadAsync(this.modelUrl, (e) => e.total && progress(0.02 + (0.8 * e.loaded) / e.total, 'Boeing 747-400 modeli yükleniyor…'));
    progress(0.85, 'Hareketli yüzeyler hazırlanıyor…');
    this._build(gltf);
    if (this.livery !== 'default') await this.setLivery(this.livery);
    this._buildLights();
    progress(0.86, 'Kokpit yükleniyor…');
    try {
      // the FlightGear 747-400 flight deck (b744Cockpit.js); the placeholder boxes only if it cannot load
      const { B744Cockpit } = await import('./b744Cockpit.js');
      this.cockpit = new B744Cockpit({ ac: this, sys: this.sys, fm: this.fm, world: this.world, renderer: this.renderer });
      await this.cockpit.load((f, t) => progress(0.86 + f * 0.13, t));
    } catch (e) {
      console.warn('747-400: flight deck unavailable, placeholder', e);
      this.cockpit = null;
      this._buildCockpit();
    }
    try {
      // exhausts: the four CF6 nozzles (FG nozzle ends: inboard x 3.3, outboard x 10.8)
      const ex = [[-21.23, 10.4, -1.97], [-13.46, 3.0, -2.58], [13.46, 3.0, -2.58], [21.23, 10.4, -1.97]].map(([y, x, z]) => this.F(x, y, z).toArray());
      this.fx = this.effects = createJetEffects(this, ex);
    } catch (e) {
      console.warn('747-400: effects disabled', e);
      this.fx = this.effects = null;
    }
    this.resetDamage();
    this.update(0, null);
    this.setInterior(false);
    progress(1, 'Boeing 747-400 hazır');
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
        // the simple walls behind the cockpit windows are for the view from outside only: inside they stand in the real flight deck
        for (const [dummy, part] of splitByBox(g.index ? g.toNonIndexed() : g, DUMMY)) {
          const key = m.uuid + '|' + Object.keys(g.attributes).sort().join() + (dummy ? '|dummy' : '');
          if (!sgeo.has(key)) sgeo.set(key, { m, geos: [], dummy });
          sgeo.get(key).geos.push(part);
        }
      }
    }
    this.dummies = [];
    for (const { m, geos, dummy } of sgeo.values()) {
      const g = mergeGeometries(geos, false);
      if (!g) continue;
      const mesh = new THREE.Mesh(g, m);
      mesh.name = dummy ? 'deck-dummy' : 'static';
      if (dummy) this.dummies.push(mesh);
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
      // gear legs / wheels (not the doors): hidden once fully retracted (FG select: the body-gear bays have no doors)
      const gearLeg = !/door/i.test(name) && fg.some((a) => a.t === 'rotate' && /^gear\/gear\[\d\]\/position-norm$/.test(a.p || ''));
      this.objs.push({ name, recs: fg, bone, st: { spin: [] }, wheel: wheelOf(name), gearLeg });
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

  // real airline skin (sim/aircraft/liveries.js), same UVs
  async setLivery(id) {
    const e = await applyLivery(this.mats.values(), 'b744', id, this.renderer);
    this.livery = e?.id || 'default';
    return e;
  }

  _material(m) {
    const n = m.name || '';
    m.side = m.transparent || m.alphaTest > 0 || m.side === THREE.DoubleSide ? THREE.DoubleSide : THREE.FrontSide;
    if (n === 'BOE') Object.assign(m, { roughness: 0.32, metalness: 0.0 }); // KLM gloss paint (fuselage, fin, doors, cowls)
    else if (/wingtop|wingbottom/.test(n)) Object.assign(m, { roughness: 0.45, metalness: 0.08 }); // grey wing paint, bare LE
    else if (/misc/.test(n)) Object.assign(m, { roughness: 0.45, metalness: 0.1 }); // tail planes, flap fairings, nacelle parts
    else if (/engine/.test(n)) Object.assign(m, { roughness: 0.35, metalness: 0.3 }); // fan, spinner, cowl lips, nozzles
    else if (/^atlas/.test(n)) Object.assign(m, { roughness: 0.7, metalness: 0.15 }); // gear, tyres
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
    // positions = the FG light sub-models (Models/Lights) of 747-400.xml
    this.spr = {
      navL: sprite(F(16.75, -32.1, 1.35), 0xff2010, 1.1), navR: sprite(F(16.75, 32.1, 1.35), 0x20ff40, 1.1),
      tail: sprite(F(38.75, 0, 2.55), 0xffffff, 0.8),
      strobeL: sprite(F(18.6, -32.3, 1.35), 0xffffff, 3.5), strobeR: sprite(F(18.6, 32.3, 1.35), 0xffffff, 3.5),
      strobeT: sprite(F(38.8, 0, 2.45), 0xffffff, 2.5),
      beaconT: sprite(F(-15.75, 0, 5.2), 0xff2010, 1.8), beaconB: sprite(F(-5.6, 0, -3.15), 0xff2010, 1.8),
      landL: sprite(F(-7.5, -4.9, -1.0), 0xfff1d8, 1.5), landR: sprite(F(-7.5, 4.9, -1.0), 0xfff1d8, 1.5),
      landLo: sprite(F(-6.5, -6.0, -1.0), 0xfff1d8, 1.5), landRo: sprite(F(-6.5, 6.0, -1.0), 0xfff1d8, 1.5),
      taxi: sprite(F(-22.0, 0, -2.65), 0xfff1d8, 0.7),
      logoL: sprite(F(36.94, -8.72, 3.61), 0xfff6e8, 0.6), logoR: sprite(F(36.94, 8.72, 3.61), 0xfff6e8, 0.6),
    };
    const spot = (pos, angle, pitchDown, dist) => {
      const s = new THREE.SpotLight(0xfff0d8, 0, dist, angle, 0.45, 1.5);
      s.position.copy(pos);
      const t = new THREE.Object3D();
      t.position.set(pos.x, pos.y - Math.tan(pitchDown) * 10, pos.z - 10);
      R.add(s, t); s.target = t;
      return s;
    };
    this.landingLight = spot(F(-7.5, 0, -1.0), 11 * DEG, 3 * DEG, 1800);
    this.taxiLight = spot(F(-22.1, 0, -2.7), 28 * DEG, 7 * DEG, 500);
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
    for (const k of ['logoL', 'logoR']) this._spr(this.spr[k], (this.cockpit ? this.logoOn : nav) && this._night && out ? 1 : 0, 0.6); // LOGO switch (deck)
    const sp = t % 1.2;
    const strobe = strobeOn && (sp < 0.05 || (sp > 0.11 && sp < 0.16)) ? 1 : 0;
    for (const k of ['strobeL', 'strobeR', 'strobeT']) this._spr(this.spr[k], strobe, this._night ? 2.5 : 0.9);
    const bp = t % 1;
    this._spr(this.spr.beaconT, beaconOn ? Math.max(0, Math.sin(bp * Math.PI * 2)) ** 6 : 0, 2.2);
    this._spr(this.spr.beaconB, beaconOn ? Math.max(0, Math.sin((bp + 0.5) * Math.PI * 2)) ** 6 : 0, 2.2);
    for (const k of ['landL', 'landR']) this._spr(this.spr[k], land && out ? 1 : 0, 1.3);
    for (const k of ['landLo', 'landRo']) this._spr(this.spr[k], land && gearDown && out ? 1 : 0, 1.3); // outboard: on the gear-down nose
    this._spr(this.spr.taxi, taxi && gearDown && out ? 1 : 0, 1.2);
    this.landingLight.intensity = land ? 9000 : 0;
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
    for (let i = 0; i < 5; i++) P[`gear/gear[${i}]/position-norm`] = g;
    // oleos (FG: nose / left wing in ft x 0.3, body + right wing norm x 0.6 -> metres)
    const comp = (i) => clamp(gs[i]?.compression || 0, 0, 0.6);
    const cn = gs[0]?.contact ? comp(0) + NOSE_PRE : 0, cl = comp(1), cr = comp(2);
    P['gear/gear[0]/compression-ft'] = cn / 0.3;
    P['gear/gear[0]/compression-norm'] = cn / 0.6;
    P['gear/gear[1]/compression-ft'] = cl / 0.3;
    P['gear/gear[2]/compression-norm'] = cl / 0.6;
    P['gear/gear[3]/compression-norm'] = cr / 0.6;
    P['gear/gear[4]/compression-norm'] = cr / 0.6;
    // main trucks tilt (FG: by AGL 18..23 ft) once the mains are unloaded
    const loaded = gs[1]?.contact || gs[2]?.contact;
    this.tilt = dt ? approach(this.tilt, loaded ? 0 : 1, dt / 2) : loaded || fm?.onGround ? 0 : 1;
    P['position/altitude-agl-ft'] = 18 + 5 * this.tilt;
    // nose steering (FG -70 deg), body-gear steering (FG -13 deg) in tight, slow turns
    const steer = g > 0.99 ? clamp((fm?._steer || 0) / (70 * DEG), -1, 1) : 0;
    const v = Math.hypot(fm?.vel?.[0] || 0, fm?.vel?.[2] || 0);
    P['gear/gear[0]/steering-norm'] = steer;
    const bs = v < 10 ? -clamp((Math.abs(steer) - 0.25) / 0.4, 0, 1) * Math.sign(steer) : 0;
    P['gear/gear[2]/steering-norm'] = bs; P['gear/gear[3]/steering-norm'] = bs;
    // flight controls (rad / deg as in the FG JSBSim properties)
    const s = fm?.surf || {};
    const ail = clamp(s.aileron || 0, -1, 1), el = clamp(s.elevator || 0, -1, 1), rud = clamp(s.rudder || 0, -1, 1);
    const flap = clamp(fm?.flap || 0, 0, 1);
    const ias = +r.ias || v * 1.943844;
    const outer = 1 - smooth(220, 250, ias) * (flap < 0.02 ? 1 : 0); // outboard ailerons locked out (flaps up, high speed)
    P['fdm/jsbsim/fcs/aileron[0]/pos-rad'] = -ail * 20 * outer * DEG; // left outboard
    P['fdm/jsbsim/fcs/aileron[1]/pos-rad'] = -ail * 20 * DEG; // left inboard
    P['fdm/jsbsim/fcs/aileron[2]/pos-rad'] = ail * 20 * DEG; // right inboard
    P['fdm/jsbsim/fcs/aileron[3]/pos-rad'] = ail * 20 * outer * DEG; // right outboard
    P['fdm/jsbsim/fcs/elevator[0]/pos-rad'] = el * 22 * DEG;
    P['fdm/jsbsim/fcs/stabilizer/pos-rad'] = -clamp(fm?.controls?.trim || 0, -1, 1) * 4 * DEG;
    P['fdm/jsbsim/fcs/rudder-pos-rad'] = rud * 30 * DEG;
    P['fdm/jsbsim/fcs/flap-pos-norm'] = flap; // FG norm = deg / 30, detents 1 5 10 20 25 30 = ours
    // spoilers (FG index: left 0 = outboard .. 5 = inboard, right 6 = inboard .. 11 = outboard):
    // flight speedbrake = the 4 outboard panels per side (20 deg), ground = all 12 (60 deg); roll = outboard 4, 45 deg
    const sbx = clamp(fm?.speedbrakePos ?? fm?.controls?.speedbrake ?? 0, 0, 1);
    const ground = fm?.onGround !== false && gs.some((q) => q?.contact);
    const k = dt ? Math.min(1, dt * 5) : 1;
    for (let i = 0; i < 12; i++) {
      const left = i < 6, out = left ? i < 4 : i > 7;
      const roll = out ? smooth(0.1, 1, left ? -ail : ail) * 45 : 0;
      const want = Math.max(sbx * (ground ? 60 : out ? 20 : 0), roll);
      this.sb[i] += (want - this.sb[i]) * k;
      P[`fdm/jsbsim/fcs/spoiler[${i}]/pos-deg`] = this.sb[i];
    }
    // reversers (translating cowl, FG 0.6 m) per side; N1 per engine
    const rp = r.reverserPos || [r.reverse || 0, r.reverse || 0];
    for (let i = 0; i < 2; i++) this.rev[i] += ((+rp[i] || 0) - this.rev[i]) * (dt ? Math.min(1, dt * 4) : 1);
    const n1 = r.n1;
    if (n1 != null) for (let i = 0; i < 4; i++) this._n1[i] = +(Array.isArray(n1) ? n1[n1.length === 4 ? i : i < 2 ? 0 : 1] : n1) || 0;
    for (let i = 0; i < 4; i++) {
      P[`engines/engine[${i}]/reverser-pos-norm`] = this.rev[i < 2 ? 0 : 1];
      P[`engines/engine[${i}]/n1`] = this._n1[i];
    }
    P['controls/doors/cargo1/position-norm'] = smooth(0, 1, this.door);
    return P;
  }

  _animate(dt, fm, r) {
    const P = this._props(dt, fm, r);
    const get = (p) => P[p] ?? 0;
    const gs = fm?.gearState || [];
    if (dt) for (let i = 0; i < 3; i++) this.wheelAng[i] = (this.wheelAng[i] + (gs[i]?.omega || 0) * dt / DEG) % 360;
    const stowed = (fm?.gearPos ?? 1) <= 0.002;
    for (const o of this.objs) {
      if (o.gearLeg && stowed) { o.bone.matrix.makeScale(0, 0, 0); o.bone.matrixWorldNeedsUpdate = true; continue; }
      const spinFn = o.wheel >= 0 ? (a) => (/rollspeed/.test(a.p || '') ? this.wheelAng[o.wheel] : null) : null;
      fgMatrix(o.recs, get, o.st, dt, o.bone.matrix, spinFn);
      o.bone.matrixWorldNeedsUpdate = true;
    }
  }

  // ------------------------------------------------------------------------------------------------------------
  setInterior(inside) {
    this.inside = !!inside;
    if (this.pit) this.pit.visible = this.inside;
    for (const d of this.dummies || []) d.visible = !this.inside;
    this.cockpit?.setVisible?.(this.inside);
    if (this.spr) for (const k in this.spr) { const s = this.spr[k]; s.scale.setScalar(s.userData.size * (inside ? 0.25 : 1)); }
  }

  // U key (main.js toggleCargoDoor): forward lower cargo door (ground, stopped)
  toggleCargoDoor() {
    const fm = this.fm, v = Math.hypot(fm?.vel?.[0] || 0, fm?.vel?.[2] || 0);
    if (!this.doorCmd && (!(fm?.onGround ?? true) || v > 0.5)) return 'Kargo kapağı yalnız yerde, dururken açılır';
    this.doorCmd = this.doorCmd ? 0 : 1;
    return this.doorCmd ? 'Ön kargo kapağı AÇILIYOR' : 'Ön kargo kapağı KAPANIYOR';
  }

  resetDamage() {
    this.fx?.reset();
    this.doorCmd = this.door = 0;
    this.sb.fill(0); this.rev = [0, 0];
    this.tilt = this.fm?.onGround ? 0 : 1;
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
