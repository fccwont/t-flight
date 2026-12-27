// Antonov An-225 Mriya (UR-82060, FlightGear "AN-225-Mrija" livery) for the civil page: exterior
// assets/models/an225fg.glb, the FlightGear AN-225-Mrija (GPL-2.0, github.com/HerbyW/AN-225-Mrija: Herbert Wagner,
// firefly, eagle, Lee Elliott) converted by tools/gltf/pack_an225fg.mjs (ac2glb.mjs --fgtree). Default model of
// ?aircraft=an225; the Giallovero Sketchfab model stays selectable with ?an225model=old (An225Aircraft.js).
// Same interface as An225Aircraft / A380Aircraft: load(progress), root, eye, update(dt, readouts), setInterior(inside),
// pointer(), guide(), resetDamage(), dispose(), nextSeat(), toggleCargoDoor(), effects.
//
// The FG model is real size in the pit frame (pit = (FG y, FG z, FG x): right, up, aft); body = pit - (0, CGY, CGZ),
// chosen so the FG wheels stand where the flight model's contacts are (flight/an225.js keeps the Giallovero-derived
// gear geometry: mains 0.4 m further aft / nose 0.4 m further forward than the FG legs - invisible on the runway).
// Every moving part keeps its FlightGear animation records (node.userData.fg, evaluated by b744Anim.js fgMatrix):
// nose gear (2 legs, forward retraction, oleos), 14 main legs (7 per side, 28 wheels + 4 nose = 32, sideways
// retraction into the sponsons, trailing-link oleos), all gear doors, wheels rolling with the FDM wheel omega, full-span
// slats, 4 x 2 Fowler flaps + covers, inner / outer spoilers (speedbrake, ground spoilers, roll), ailerons, elevators,
// 4 rudder sections (twin fins), 6 D-18T fans (N1), 6 translating-cowl reversers, nose cargo visor (U key).
// Draw calls: animated objects are batched per material into skinned meshes (one bone per FG object).
// Flight deck: an225Cockpit.js (FG HerbyW panel + deck, see an225FGDeck.js), shifted by PIT_OFFSET to the FG deck
// position inside this nose.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { glowTexture } from '../livery.js';
import { canvasTex } from '../materials.js';
import { createJetEffects } from '../jet/jetEffects.js';
import { fgMatrix } from '../b744/b744Anim.js';

const MODEL_URL = new URL('../../../assets/models/an225fg.glb', import.meta.url).href;
export const AN225FG_CREDITS = '3D model (GPL-2.0): Antonov An-225 Mriya — FlightGear AN-225-Mrija authors (Herbert Wagner "HerbyW", firefly, eagle, Lee Elliott), https://github.com/HerbyW/AN-225-Mrija';
const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const approach = (x, t, d) => (x < t ? Math.min(t, x + d) : Math.max(t, x - d));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
// pit -> body offsets: main-gear / nose-gear mid points on the FDM ones; FG tyre bottoms (struts extended) on the
// FDM's extended main contacts
export const CGZ = 5.93, CGY = 1.33;
const NOSE_DROP = 0.163; // FDM nose contact (extended) sits this much below the FG nose tyres
// the flight deck (an225Cockpit body layout, built around the Giallovero nose) moves by this into the FG nose: the FG
// main panel lands on its native FG place (panel.xml offsets x -23.05, z 3.99)
export const PIT_OFFSET = [0, 0.92, 0.47];
// wheels: FG object -> our wheel (0 nose, 1 left mains, 2 right mains)
const wheelOf = (n) => (/^[LR]-NG-/.test(n) ? 0 : /^L-MG-/.test(n) ? 1 : /^R-MG-/.test(n) ? 2 : -1);

export class An225FgAircraft {
  constructor({ renderer, scene, world, systems, fm, quality = 'medium', modelUrl = MODEL_URL } = {}) {
    Object.assign(this, { renderer, scene, world, fm, quality, modelUrl });
    this.sys = systems;
    this.Q = { level: quality, hi: quality === 'high', low: quality === 'low' };
    this.spec = fm?.spec || globalThis.FS?.AN225;
    this.pitOffset = PIT_OFFSET;
    this.fgModel = true;
    this.fgCG = [CGZ, CGY];
    this.root = new THREE.Group();
    this.root.name = 'aircraft';
    const [ox, oy, oz] = PIT_OFFSET;
    this.eye = new THREE.Vector3(...this.spec.pilotEye).add(new THREE.Vector3(ox, oy, oz));
    const e = this.eye;
    this.seats = [
      { name: 'Kaptan koltuğu', eye: e.clone() },
      { name: 'Yardımcı pilot koltuğu', eye: new THREE.Vector3(-e.x, e.y, e.z) },
      { name: 'Kıdemli uçuş mühendisi (СБИ) — motor marşı, yakıt, hidrolik', eye: new THREE.Vector3(0.88 + ox, 2.28 + oy, -26.45 + oz), yaw: -Math.PI / 2 },
      { name: 'Elektrik mühendisi — akü, jeneratörler, ПНК', eye: new THREE.Vector3(0.88 + ox, 2.28 + oy, -24.95 + oz), yaw: -Math.PI / 2 },
      { name: 'Seyrüseferci (штурман)', eye: new THREE.Vector3(-0.88 + ox, 2.28 + oy, -26.45 + oz), yaw: Math.PI / 2 },
    ];
    this.seatIndex = 0;
    this.viewPitch = -10 * DEG;
    this.inside = false;
    this.time = 0;
    this.ext = { parts: {} };
    this.objs = [];
    this.cargoDoor = false;
    this.doorPos = 0;
    this.sb = [0, 0];
    this.rev = 0;
    this.slat = 0;
    this.wheelAng = [0, 0, 0];
    this._n1 = [0, 0, 0, 0, 0, 0];
    scene?.add(this.root);
  }

  // pit (FG y, z, x) -> body
  P(x, y, z) { return new THREE.Vector3(x, y - CGY, z - CGZ); }
  // FG frame (x aft, y right, z up) -> body
  F(x, y, z) { return this.P(y, z, x); }

  async load(progress = () => {}) {
    progress(0.02, 'An-225 Mriya modeli yükleniyor…');
    const gltf = await new GLTFLoader().loadAsync(this.modelUrl, (e) => e.total && progress(0.02 + (0.6 * e.loaded) / e.total, 'An-225 Mriya modeli yükleniyor…'));
    progress(0.65, 'Hareketli yüzeyler hazırlanıyor…');
    this._build(gltf);
    this._buildLights();
    try {
      progress(0.7, 'An-225 kokpiti…');
      const { An225Cockpit } = await import('./an225Cockpit.js');
      this.cockpit = new An225Cockpit({ ac: this, sys: this.sys, fm: this.fm, world: this.world, renderer: this.renderer });
      await this.cockpit.load((f, t) => progress(0.7 + f * 0.25, t));
    } catch (e) {
      console.warn('An-225: cockpit unavailable', e);
      this.cockpit = null;
    }
    try {
      // the six D-18T nozzles (FG engblast sub-models / jet-pipe ends), left inboard .. outboard, right inboard .. outboard
      const ex = [];
      for (const s of [-1, 1]) for (const [y, z, x] of [[9.461, 1.074, -0.12], [17.284, 0.706, 4.64], [24.882, 0.427, 9.09]]) ex.push(this.P(s * y, z, x).toArray());
      this.fx = this.effects = createJetEffects(this, ex);
    } catch (e) {
      console.warn('An-225: effects disabled', e);
      this.fx = this.effects = null;
    }
    this.resetDamage();
    this.update(0, null);
    this.setInterior(false);
    progress(1, 'An-225 hazır');
    return this;
  }

  // ------------------------------------------------------------------------------------------------------------
  _build(gltf) {
    const M = (this.model = new THREE.Group());
    M.position.set(0, -CGY, -CGZ);
    this.root.add(M);
    const src = gltf.scene;
    src.updateMatrixWorld(true);
    const meshesOf = (o) => (o.isMesh ? [o] : o.children.filter((c) => c.isMesh));
    const mats = new Map();
    const useMat = (m) => { const k = m.name + (m.side === THREE.DoubleSide ? '|ds' : '') + (m.vertexColors ? '|vc' : ''); if (!mats.has(k)) mats.set(k, this._material(m)); return mats.get(k); };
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
    const groups = new Map();
    const bones = [];
    src.traverse((o) => {
      const fg = o.userData?.fg;
      if (!fg || !fg.some((a) => a.t !== 'keep')) return;
      const name = o.userData.obj || o.name;
      const bone = new THREE.Bone();
      bone.matrixAutoUpdate = false;
      const bi = bones.length;
      bones.push(bone);
      const gearLeg = !/door/i.test(name) && fg.some((a) => (a.t === 'rotate' || a.t === 'translate') && /^gear\/gear\[\d\]\/position-norm$/.test(a.p || ''));
      const rec = { name, recs: fg, bone, st: { spin: [] }, wheel: wheelOf(name), gearLeg, spoiler: /Spoilers/.test(name) ? (/^LW/.test(name) ? 0 : 1) : -1, nose: /^[LR]-NG-/.test(name) };
      this.objs.push(rec);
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

  _material(m) {
    const n = m.name || '';
    if (m.transparent || m.alphaTest > 0) m.side = THREE.DoubleSide;
    if (/AN225-tx/.test(n)) {
      // satin white paint (the whole skin + gear). From inside the skin is the flight-deck wall: back faces drawn as
      // the deck's blue-grey lining (the FG model has no inner skin around the flight deck)
      Object.assign(m, { roughness: 0.4, metalness: 0.0 });
      const U = (this._skinU = { uInside: { value: 0 } });
      m.onBeforeCompile = (sh) => {
        sh.uniforms.uInside = U.uInside;
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uInside;')
          .replace('#include <color_fragment>', `#include <color_fragment>
          if (!gl_FrontFacing) diffuseColor.rgb = vec3(0.30, 0.40, 0.42);`);
      };
      m.customProgramCacheKey = () => 'an225fg-skin';
      this._skin = m;
    }
    else if (/loadroom/.test(n)) Object.assign(m, { roughness: 0.8, metalness: 0.0, side: THREE.DoubleSide });
    else if (m.transparent) Object.assign(m, { roughness: 0.05, metalness: 0.0 }); // flight-deck glazing
    if (m.map) m.map.anisotropy = 8;
    this.world?.setupMaterial?.(m);
    return m;
  }

  // ------------------------------------------------------------------------------------------------------------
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
    // positions = the FG light sub-models of AN-225-Mrija.xml (FG frame)
    this.spr = {
      navL: sprite(F(19.25, -43.75, 1.65), 0xff2010, 1.4), navR: sprite(F(19.25, 43.75, 1.65), 0x20ff40, 1.4),
      tail: sprite(F(52.9, 0, 1.2), 0xffffff, 1.0),
      strobeL: sprite(F(21.5, -42.95, 1.7), 0xffffff, 4.0), strobeR: sprite(F(21.5, 42.95, 1.7), 0xffffff, 4.0),
      strobeFL: sprite(F(51.2, -14.32, 13.5), 0xffffff, 3.0), strobeFR: sprite(F(51.2, 14.32, 13.5), 0xffffff, 3.0),
      beaconT: sprite(F(-5.29, 0, 5.9), 0xff2010, 2.2), beaconB: sprite(F(15.0, 0, -3.08), 0xff2010, 2.2),
      landL: sprite(F(-3.45, -8.34, 4.58), 0xfff1d8, 2.0), landR: sprite(F(-3.45, 8.34, 4.58), 0xfff1d8, 2.0),
      logoL: sprite(F(52.5, -15.2, 6.39), 0xfff6e8, 0.6), logoR: sprite(F(52.5, 15.2, 6.39), 0xfff6e8, 0.6),
    };
    const spot = (pos, angle, pitchDown, dist) => {
      const s = new THREE.SpotLight(0xfff0d8, 0, dist, angle, 0.45, 1.5);
      s.position.copy(pos);
      const t = new THREE.Object3D();
      t.position.set(pos.x, pos.y - Math.tan(pitchDown) * 10, pos.z - 10);
      R.add(s, t); s.target = t;
      return s;
    };
    this.landingLight = spot(F(-3.45, 0, 4.0), 10 * DEG, 3 * DEG, 1800);
    this.taxiLight = spot(F(-20.0, 0, -2.6), 28 * DEG, 7 * DEG, 500);
    this._logoLit = { value: 0 };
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
    for (const k of ['logoL', 'logoR']) this._spr(this.spr[k], this._logoLit.value > 0 && out ? 1 : 0, 0.6);
    const sp = t % 1.2;
    const strobe = strobeOn && (sp < 0.05 || (sp > 0.11 && sp < 0.16)) ? 1 : 0;
    for (const k of ['strobeL', 'strobeR']) this._spr(this.spr[k], strobe, this._night ? 2.5 : 0.9);
    for (const k of ['strobeFL', 'strobeFR']) this._spr(this.spr[k], strobeOn && sp > 0.6 && sp < 0.65 ? 1 : 0, this._night ? 2.5 : 0.9);
    const bp = t % 1;
    this._spr(this.spr.beaconT, beaconOn ? Math.max(0, Math.sin(bp * Math.PI * 2)) ** 6 : 0, 2.2);
    this._spr(this.spr.beaconB, beaconOn ? Math.max(0, Math.sin((bp + 0.5) * Math.PI * 2)) ** 6 : 0, 2.2);
    for (const k of ['landL', 'landR']) this._spr(this.spr[k], land && out ? 1 : 0, 1.3);
    this.landingLight.intensity = land ? 9000 : 0;
    this.taxiLight.intensity = taxi && gearDown ? 3000 : 0;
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
    this._animate(dt, fm, r);
    this._updateLights(r);
    if (this.fx) this.fx.update(dt);
    if (readouts) this.cockpit?.update(dt, readouts, this.inside);
  }

  _props(dt, fm, r) {
    const P = this._P || (this._P = {});
    const gs = fm?.gearState || [];
    const g = clamp(fm?.gearPos ?? 1, 0, 1);
    for (let i = 0; i < 3; i++) P[`gear/gear[${i}]/position-norm`] = g;
    // oleos: FG translate 1 m per unit, straight up (compression-norm x YASim 1.0 m); the FDM's one left / right
    // contact drives all seven legs of its side, the nose pair the nose contact (minus the FDM / FG extended offset)
    const comp = (i) => (gs[i]?.contact ? clamp(gs[i]?.compression || 0, 0, 0.6) : 0);
    const cn = Math.max(0, comp(0) - NOSE_DROP), cl = comp(1), cr = comp(2);
    P['gear/gear[0]/compression-norm'] = cn; P['gear/gear[1]/compression-norm'] = cn;
    for (const k of ['gear/gear[2]/compression-norm', 'gear/gear[3]/compression-norm', 'gear/gear[4]/compression-norm', 'sim/multiplay/generic/float[9]', 'sim/multiplay/generic/float[11]']) P[k] = cl;
    for (const k of [13, 15, 16, 18]) P[`sim/multiplay/generic/float[${k}]`] = cr;
    // flight controls
    const s = fm?.surf || {};
    const ail = clamp(s.aileron || 0, -1, 1), el = clamp(s.elevator || 0, -1, 1), rud = clamp(s.rudder || 0, -1, 1);
    P['surface-positions/left-aileron-pos-norm'] = ail * this._dir.ailL;
    P['surface-positions/right-aileron-pos-norm'] = ail * this._dir.ailR;
    P['surface-positions/elevator-pos-norm'] = el * this._dir.elev;
    P['surface-positions/rudder-pos-norm'] = rud * this._dir.rud;
    const flap = clamp(fm?.flap || 0, 0, 1);
    P['surface-positions/flap-pos-norm'] = flap;
    // slats out with any flap selection (run ~ 10 s)
    const leOut = clamp(fm?.controls?.flaps ?? flap, 0, 1) > 0.01 || flap > 0.005 ? 1 : 0;
    this.slat = dt ? approach(this.slat, leOut, dt / 10) : leOut;
    P['sim/multiplay/generic/float[0]'] = smooth(0, 1, this.slat);
    // spoilers: speedbrake (flight ~25 deg of the FG 60, ground 60) + roll spoilers on the up-aileron wing
    const sbx = clamp(fm?.speedbrakePos ?? fm?.controls?.speedbrake ?? 0, 0, 1);
    const ground = fm?.onGround !== false && gs.some((q) => q?.contact);
    const k = dt ? Math.min(1, dt * 5) : 1;
    const want = [Math.max(sbx * (ground ? 1 : 0.42), smooth(0.15, 1, -ail) * 0.55), Math.max(sbx * (ground ? 1 : 0.42), smooth(0.15, 1, ail) * 0.55)];
    for (let i = 0; i < 2; i++) this.sb[i] += (want[i] - this.sb[i]) * k;
    // reversers: FG reverserminus 1 = stowed .. -0.15 = deployed (cowl 0.65 m aft)
    const rp = r.reverserPos || [r.reverse || 0, r.reverse || 0];
    const rv = Math.max(+rp[0] || 0, +rp[1] || 0);
    this.rev += (rv - this.rev) * (dt ? Math.min(1, dt * 4) : 1);
    P['sim/multiplay/generic/float[14]'] = 1 - 1.15 * this.rev;
    // fans: FG spin factor x 6 deg/s per unit -> N1 % (100 % ~ 50 rev/s)
    const n1 = r.n1;
    if (n1 != null) for (let i = 0; i < 6; i++) this._n1[i] = +(Array.isArray(n1) ? n1[n1.length === 6 ? i : i < 3 ? 0 : 1] : n1) || 0;
    const fanProp = [6, 8, 10, 12, 17, 19]; // LO, LM, LI, RI, RM, RO
    const eng = [0, 1, 2, 3, 4, 5]; // our engines 1..6 left outboard -> right outboard
    for (let i = 0; i < 6; i++) P[`sim/multiplay/generic/float[${fanProp[i]}]`] = this._n1[eng[i]] * 0.3;
    // nose visor (FG cargo door 0..1)
    P['sim/multiplay/generic/float[7]'] = smooth(0, 1, this.doorPos);
    return P;
  }

  _animate(dt, fm, r) {
    if (!this._dir) this._probeDirs();
    const gs = fm?.gearState || [];
    // nose visor: only on the ground, stopped, gear down (FG door takes ~ 30 s here)
    const gear = clamp(fm?.gearPos ?? 1, 0, 1);
    const doorOk = this.cargoDoor && fm?.onGround !== false && gear > 0.99;
    this.doorPos = dt ? approach(this.doorPos, doorOk ? 1 : 0, dt / 30) : doorOk ? 1 : 0;
    const P = this._props(dt, fm, r);
    const get = (p) => P[p] ?? 0;
    if (dt) for (let i = 0; i < 3; i++) this.wheelAng[i] = (this.wheelAng[i] + (gs[i]?.omega || 0) * dt / DEG) % 360;
    const stowed = gear <= 0.002;
    for (const o of this.objs) {
      if (o.gearLeg && stowed) { o.bone.matrix.makeScale(0, 0, 0); o.bone.matrixWorldNeedsUpdate = true; continue; }
      const spinFn = o.wheel >= 0 ? (a) => (/float\[2\]$/.test(a.p || '') ? this.wheelAng[o.wheel] * this._dir.wheel : null) : null;
      let g = get;
      if (o.spoiler >= 0) { const v = this.sb[o.spoiler]; g = (p) => (p === 'sim/multiplay/generic/float[1]' ? v : get(p)); }
      fgMatrix(o.recs, g, o.st, dt, o.bone.matrix, spinFn);
      o.bone.matrixWorldNeedsUpdate = true;
    }
  }

  // signs of the FG surface records in our convention (+ aileron = right roll: left TE down; + elevator = nose up: TE
  // up; + rudder = nose right: TE right; wheels roll forward), measured on the records themselves
  _probeDirs() {
    const M = new THREE.Matrix4(), v = new THREE.Vector3();
    const move = (name, prop, val, pt) => {
      const o = this.objs.find((q) => q.name === name);
      if (!o) return null;
      fgMatrix(o.recs, (p) => (p === prop ? val : 0), { spin: [] }, 0, M);
      return v.set(...pt).applyMatrix4(M).sub(new THREE.Vector3(...pt)).clone();
    };
    const sgn = (d, k) => (d ? (d[k] >= 0 ? 1 : -1) : 1);
    this._dir = {
      ailL: -sgn(move('L-Aileron-T', 'surface-positions/left-aileron-pos-norm', 1, [-38, 2.2, 21.1]), 'y'), // TE down for +
      ailR: sgn(move('R-Aileron-T', 'surface-positions/right-aileron-pos-norm', 1, [38, 2.2, 21.1]), 'y'), // TE up for +
      elev: sgn(move('L-Elevator-T', 'surface-positions/elevator-pos-norm', 1, [-8, 6.0, 50.5]), 'y'),
      rud: sgn(move('LU-Rudder-C', 'surface-positions/rudder-pos-norm', 1, [-14.7, 10, 51.0]), 'x'),
      wheel: 1,
    };
  }

  // ------------------------------------------------------------------------------------------------------------
  setInterior(inside) {
    this.inside = !!inside;
    this.cockpit?.setVisible?.(this.inside);
    if (this._skin) { this._skin.side = this.inside || this.doorPos > 0 ? THREE.DoubleSide : THREE.FrontSide; this._skin.needsUpdate = true; this._skinU.uInside.value = this.inside ? 1 : 0; }
    if (this.spr) for (const k in this.spr) { const s = this.spr[k]; s.scale.setScalar(s.userData.size * (inside ? 0.25 : 1)); }
  }

  toggleCargoDoor() {
    const fm = this.fm, v = Math.hypot(fm?.vel?.[0] || 0, fm?.vel?.[2] || 0);
    if (!this.cargoDoor && (!fm?.onGround || v > 0.5)) return 'Burun kargo kapağı yalnız yerde, dururken açılır';
    this.cargoDoor = !this.cargoDoor;
    return `Burun kargo kapağı ${this.cargoDoor ? 'AÇILIYOR' : 'KAPANIYOR'}`;
  }

  resetDamage() { this.fx?.reset(); this.cargoDoor = false; this.doorPos = 0; this.sb = [0, 0]; this.rev = 0; }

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
