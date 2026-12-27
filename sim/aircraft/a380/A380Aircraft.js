// Airbus A380-800 (Singapore Airlines 9V-SKA livery, Trent 900) for the civil page: exterior assets/models/a380.glb,
// the FlightGear "A380-omega" (GPL-2.0, github.com/LincolnWorks-FlightGear/A380-omega) converted by
// tools/gltf/pack_a380.mjs (ac2glb.mjs --fgtree). Same interface as B744Aircraft / B779Aircraft: load(progress), root,
// eye, update(dt, readouts), setInterior(inside), pointer(), guide(), resetDamage(), dispose(), nextSeat(), effects.
//
// The model is real size in the FG frame (pit = (FG y, FG z, FG x): right, up, aft): body = pit - (0, CGZ, CGX).
// Every moving part keeps the FlightGear animation records (node.userData.fg) and is driven by them (a380Anim.js) from
// our sim, FG property names (incl. the A380-omega multiplayer aliases sim/multiplay/generic/float[n]) mapped in
// _props(): nose gear (forward retraction, steering, oleo), 2 four-wheel wing gears (inboard retraction, bogie tilt
// once airborne) + 2 six-wheel body gears (aft retraction), the gear doors in sequence, 22 wheels rolling (fm omega),
// droop-nose devices (inboard) + slats (outboard) from CONF 1, Fowler flaps + flap-track fairings, 16 spoilers
// (roll / flight speedbrake / ground spoilers), 6 ailerons (with flap droop), 4 elevators + THS trim, 2-piece rudder,
// 4 Trent 900 fans (N1) + the translating-cowl reversers of the two inboard engines (the A380 has none outboard).
// FG A380-omega: the body gears sit 0.53 m higher than the wing gears in the model (FG nasal bogie logic); they are
// drawn BODY_DROP lower when down so all 20 main wheels stand on the runway like the real aircraft.
// Draw calls: all animated objects are batched into one skinned mesh per material (one bone per FG object).
// Flight deck: a380Cockpit.js (FG A380-omega flight deck; a380Deck.js systems / picks, a380Displays.js screens).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { glowTexture } from '../livery.js';
import { applyLivery, resolveLivery } from '../liveries.js';
import { canvasTex } from '../materials.js';
import { createJetEffects } from '../jet/jetEffects.js';
import { fgMatrix } from './a380Anim.js';

const MODEL_URL = new URL('../../../assets/models/a380.glb', import.meta.url).href;
export const A380CREDITS = '3D model (GPL-2.0): Airbus A380-800 — FlightGear A380-omega authors (N. Muraleedharan, Tapaninen, Toryx, Hamilton, Dalvi, Cunningham, Ampere), Singapore Airlines livery, https://github.com/LincolnWorks-FlightGear/A380-omega';
const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const approach = (x, t, d) => (x < t ? Math.min(t, x + d) : Math.max(t, x - d));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const BODY_DROP = 0.53; // m: body gears drawn this much lower when down (model: 0.53 m above the wing gears)
const WING_TILT = -18.8; // deg: wing-gear bogie tilt once unloaded (FG nasal mlg_tilt, relaxed: aft wheels low)
const C_FT = 0.3125; // FG translate factor of the oleo properties (m per unit)
// wheels: FG object -> our wheel (0 nose, 1 left mains, 2 right mains)
const wheelOf = (n) => (/^NoseWheel$/.test(n) ? 0 : /^LeftWheel/.test(n) ? 1 : /^RightWheel/.test(n) ? 2 : -1);
const isBodyGear = (n) => /^(L2|R2|LeftWheel2|RightWheel2)/.test(n);

export class A380Aircraft {
  constructor({ renderer, scene, world, systems, fm, quality = 'medium', modelUrl = MODEL_URL, livery = 'default' } = {}) {
    this.livery = resolveLivery('a380', livery)?.id || 'default';
    Object.assign(this, { renderer, scene, world, fm, quality, modelUrl });
    this.sys = systems;
    this.Q = { level: quality, hi: quality === 'high', low: quality === 'low' };
    this.spec = fm?.spec || globalThis.FS?.A380;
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
    this.viewPitch = -9 * DEG;
    this.inside = false;
    this.time = 0;
    this.ext = { parts: {} };
    this.objs = []; // { name, recs, bone, st, wheel, gearLeg, body, outRev }
    this.sb = new Array(16).fill(0);
    this.rev = [0, 0];
    this.wheelAng = [0, 0, 0];
    this.tilt = 0; // wing-gear bogies: 0 = loaded (level), 1 = airborne (tilted)
    this._n1 = [0, 0, 0, 0];
    this._M = new THREE.Matrix4();
    this._D = new THREE.Matrix4();
    scene?.add(this.root);
  }

  // FG frame (x aft, y right, z up) -> body
  F(x, y, z) { return new THREE.Vector3(y, z - this.CGZ, x - this.CGX); }

  async load(progress = () => {}) {
    progress(0.02, 'Airbus A380 modeli yükleniyor…');
    const gltf = await new GLTFLoader().loadAsync(this.modelUrl, (e) => e.total && progress(0.02 + (0.8 * e.loaded) / e.total, 'Airbus A380 modeli yükleniyor…'));
    progress(0.85, 'Hareketli yüzeyler hazırlanıyor…');
    this._build(gltf);
    if (this.livery !== 'default') await this.setLivery(this.livery);
    this._buildLights();
    progress(0.86, 'Kokpit yükleniyor…');
    try {
      const opts = { ac: this, sys: this.sys, fm: this.fm, world: this.world, renderer: this.renderer }, prog = (f, t) => progress(0.86 + f * 0.13, t);
      // medium / high: the FlyByWire A380X flight deck (a380xCockpit.js); low, no BC textures or a load error: the
      // FlightGear A380-omega one (a380Cockpit.js); the placeholder boxes only if neither can load
      this.cockpit = null;
      if (!this.Q.low) {
        try {
          const { A380XCockpit, a380xSupported } = await import('./a380xCockpit.js');
          if (a380xSupported(this.renderer)) { this.cockpit = new A380XCockpit(opts); await this.cockpit.load(prog); }
        } catch (e) {
          console.warn('A380: FlyByWire flight deck unavailable, FlightGear deck', e);
          if (this.cockpit) { this.root.remove(this.cockpit.group); this.cockpit.dispose?.(); }
          this.cockpit = null;
        }
      }
      if (!this.cockpit) {
        const { A380Cockpit } = await import('./a380Cockpit.js');
        this.cockpit = new A380Cockpit(opts);
        await this.cockpit.load(prog);
      }
    } catch (e) {
      console.warn('A380: flight deck unavailable, placeholder', e);
      this.cockpit = null;
      this._buildCockpit();
    }
    try {
      // exhausts: the four Trent 900 nozzles (FG nozzle ends: inboard x 7.8, outboard x 16.1)
      const ex = [[-25.43, 16.1, -4.58], [-14.87, 7.8, -5.57], [14.87, 7.8, -5.57], [25.43, 16.1, -4.58]].map(([y, x, z]) => this.F(x, y, z).toArray());
      this.fx = this.effects = createJetEffects(this, ex);
    } catch (e) {
      console.warn('A380: effects disabled', e);
      this.fx = this.effects = null;
    }
    this.resetDamage();
    this.update(0, null);
    this.setInterior(false);
    progress(1, 'Airbus A380 hazır');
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
      // gear legs / wheels (not the doors / covers): hidden once fully retracted
      const gearLeg = !/door|cover/i.test(name) && fg.some((a) => (a.t === 'rotate' || a.t === 'translate') && /^gear\/gear\[\d\]\/position-norm$/.test(a.p || ''));
      const rec = { name, recs: fg, bone, st: { spin: [] }, wheel: wheelOf(name), gearLeg, body: gearLeg && isBodyGear(name), outRev: false };
      this.objs.push(rec);
      let sx = 0, sn = 0;
      for (const me of meshesOf(o)) {
        const m = useMat(me.material);
        if (!m.visible) continue;
        let g = me.geometry.clone().applyMatrix4(me.matrixWorld);
        if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
        const n = g.attributes.position.count;
        for (let i = 0; i < n; i++) sx += g.attributes.position.getX(i);
        sn += n;
        const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
        for (let i = 0; i < n; i++) { si[i * 4] = bi; sw[i * 4] = 1; }
        g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
        g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
        for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color', 'skinIndex', 'skinWeight'].includes(k)) g.deleteAttribute(k);
        const key = m.uuid + '|' + Object.keys(g.attributes).sort().join();
        if (!groups.has(key)) groups.set(key, { m, geos: [] });
        groups.get(key).geos.push(g);
      }
      // FG trent900.xml moves every engine's cowl with engine[1]'s reverser: only the inboard pair has reversers
      if (name === 'reverse' && sn && Math.abs(sx / sn) > 20) rec.outRev = true;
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
    const e = await applyLivery(this.mats.values(), 'a380', id, this.renderer);
    this.livery = e?.id || 'default';
    return e;
  }

  _material(m) {
    const n = m.name || '';
    m.side = m.transparent || m.alphaTest > 0 || m.side === THREE.DoubleSide ? THREE.DoubleSide : THREE.FrontSide;
    if (/F-WWDD/.test(n)) Object.assign(m, { roughness: 0.32, metalness: 0.0 }); // Singapore gloss paint (fuselage, fin, cowls)
    else if (/^wing/.test(n)) Object.assign(m, { roughness: 0.45, metalness: 0.08 }); // grey wing paint
    else if (/^tail/.test(n)) Object.assign(m, { roughness: 0.4, metalness: 0.05 });
    else if (/extra|rr_fan/.test(n)) Object.assign(m, { roughness: 0.38, metalness: 0.3 }); // nacelle parts, fan, nozzles
    else if (/landing-gears|^atlas/.test(n)) Object.assign(m, { roughness: 0.7, metalness: 0.15 }); // gear, tyres
    if (m.map) m.map.anisotropy = 8;
    this.world?.setupMaterial?.(m);
    return m;
  }

  _buildCockpit() {
    // placeholder flight deck (fallback when the FG A380 deck, a380Cockpit.js, cannot load): glareshield, panels, pedestal, floor
    const g = (this.pit = new THREE.Group());
    g.visible = false;
    const e = this.eye;
    const dark = new THREE.MeshStandardMaterial({ color: 0x5a5f66, roughness: 0.8 });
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
    // positions = the FG light sub-models of A380.xml (raw frame - offsets x 30, z 8.7) + the real A380 layout
    this.spr = {
      navL: sprite(F(25.87, -39.75, -1.22), 0xff2010, 1.2), navR: sprite(F(25.87, 39.75, -1.22), 0x20ff40, 1.2),
      tail: sprite(F(50.0, 0, -1.0), 0xffffff, 0.8),
      strobeL: sprite(F(26.4, -39.8, -1.22), 0xffffff, 3.8), strobeR: sprite(F(26.4, 39.8, -1.22), 0xffffff, 3.8),
      strobeT: sprite(F(50.05, 0, -1.1), 0xffffff, 2.5),
      beaconT: sprite(F(13.29, 0, 2.2), 0xff2010, 2.0), beaconB: sprite(F(1.06, 0, -7.25), 0xff2010, 2.0),
      landL: sprite(F(-0.6, -5.4, -5.3), 0xfff1d8, 1.6), landR: sprite(F(-0.6, 5.4, -5.3), 0xfff1d8, 1.6),
      taxi: sprite(F(-17.5, 0, -7.3), 0xfff1d8, 0.8),
      logoL: sprite(F(43.5, -7.0, 0.5), 0xfff6e8, 0.6), logoR: sprite(F(43.5, 7.0, 0.5), 0xfff6e8, 0.6),
    };
    const spot = (pos, angle, pitchDown, dist) => {
      const s = new THREE.SpotLight(0xfff0d8, 0, dist, angle, 0.45, 1.5);
      s.position.copy(pos);
      const t = new THREE.Object3D();
      t.position.set(pos.x, pos.y - Math.tan(pitchDown) * 10, pos.z - 10);
      R.add(s, t); s.target = t;
      return s;
    };
    this.landingLight = spot(F(-0.6, 0, -5.3), 11 * DEG, 3 * DEG, 1800);
    this.taxiLight = spot(F(-17.6, 0, -7.4), 28 * DEG, 7 * DEG, 500);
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
    for (const k of ['logoL', 'logoR']) this._spr(this.spr[k], (this.cockpit && this.logoOn != null ? this.logoOn : nav) && this._night && out ? 1 : 0, 0.6);
    const sp = t % 1.2;
    const strobe = strobeOn && (sp < 0.05 || (sp > 0.11 && sp < 0.16)) ? 1 : 0;
    for (const k of ['strobeL', 'strobeR', 'strobeT']) this._spr(this.spr[k], strobe, this._night ? 2.5 : 0.9);
    const bp = t % 1;
    this._spr(this.spr.beaconT, beaconOn ? Math.max(0, Math.sin(bp * Math.PI * 2)) ** 6 : 0, 2.2);
    this._spr(this.spr.beaconB, beaconOn ? Math.max(0, Math.sin((bp + 0.5) * Math.PI * 2)) ** 6 : 0, 2.2);
    for (const k of ['landL', 'landR']) this._spr(this.spr[k], land && out ? 1 : 0, 1.3);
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
    this._animate(dt, fm, r);
    this._updateLights(r);
    if (this.fx) this.fx.update(dt);
    this.cockpit?.update?.(dt, r, this.inside);
  }

  _props(dt, fm, r) {
    const P = this._P || (this._P = {});
    const gs = fm?.gearState || [];
    const g = clamp(fm?.gearPos ?? 1, 0, 1);
    for (let i = 0; i < 9; i++) P[`gear/gear[${i}]/position-norm`] = g;
    // oleos: FG translate 0.3125 m per unit (nose compression-ft, mains c_bar); the FDM's one left / right contact
    // drives both main gears of its side
    const comp = (i) => clamp(gs[i]?.compression || 0, 0, 0.55);
    const cn = gs[0]?.contact ? comp(0) : 0, cl = gs[1]?.contact ? comp(1) : 0, cr = gs[2]?.contact ? comp(2) : 0;
    P['sim/multiplay/generic/float[0]'] = cn / C_FT;
    P['sim/multiplay/generic/float[1]'] = cl / C_FT; P['sim/multiplay/generic/float[3]'] = cl / C_FT;
    P['sim/multiplay/generic/float[2]'] = cr / C_FT; P['sim/multiplay/generic/float[4]'] = cr / C_FT;
    // wing-gear bogies tilt once the mains are unloaded (FG mlg_fl / mlg_fr tilt_deg); body-gear bogies stay level
    // (the FG file tilts L2GearBaseRod with both rear signals and R2 with none)
    const loaded = gs[1]?.contact || gs[2]?.contact;
    this.tilt = dt ? approach(this.tilt, loaded ? 0 : 1, dt / 2) : loaded || fm?.onGround ? 0 : 1;
    const tl = WING_TILT * smooth(0, 1, this.tilt);
    P['sim/multiplay/generic/float[5]'] = tl; P['gear/mlg_fr/tilt_deg'] = tl;
    P['sim/multiplay/generic/float[7]'] = 0; P['sim/multiplay/generic/float[8]'] = 0;
    // nose steering (FG -70 deg x norm)
    P['controls/flight/rudder'] = g > 0.99 ? clamp((fm?._steer || 0) / (70 * DEG), -1, 1) : 0;
    // flight controls (FG A380-omega FBW outputs: norm x 20 deg; droops / spoilers / rudder in rad)
    const s = fm?.surf || {};
    const ail = clamp(s.aileron || 0, -1, 1), el = clamp(s.elevator || 0, -1, 1), rud = clamp(s.rudder || 0, -1, 1);
    const flap = clamp(fm?.flap || 0, 0, 1);
    // FG A380-omega: left surfaces positive = trailing edge down, right surfaces positive = up (both = right roll)
    P['sim/multiplay/generic/float[9]'] = ail; // left outboard
    P['sim/multiplay/generic/float[34]'] = ail; // left mid
    P['sim/multiplay/generic/float[10]'] = ail; // left inboard
    P['sim/multiplay/generic/float[13]'] = ail; // right inboard
    P['sim/multiplay/generic/float[12]'] = ail; // right mid
    P['sim/multiplay/generic/float[11]'] = ail; // right outboard
    const droop = smooth(0.05, 1, flap) * 8 * DEG; // aileron droop with the flaps (A380: up to ~ 10 deg)
    for (const k of [35, 36, 37]) P[`sim/multiplay/generic/float[${k}]`] = droop;
    for (const k of [14, 15, 16, 17]) P[`sim/multiplay/generic/float[${k}]`] = -el; // FG positive = trailing edge down
    P['controls/flight/elevator-trim'] = -clamp(fm?.controls?.trim || 0, -1, 1) * 0.6;
    P['fdm/jsbsim/fcs/rudder-pos-rad'] = -rud * 30 * DEG; // FG positive = trailing edge left
    // high lift: slats + droop nose out from CONF 1 (lever), flaps (FG 0..30 = 0..33 deg drawn)
    const leOut = clamp(fm?.controls?.flaps ?? flap, 0, 1) > 0.01 || flap > 0.005 ? 1 : 0;
    this._le = dt ? approach(this._le ?? leOut, leOut, dt / 8) : leOut; // slats run ~ 8 s
    const le = smooth(0, 1, this._le);
    P['fdm/jsbsim/fcs/leading-edge-slat-pos-deg'] = 20 * le;
    P['fdm/jsbsim/fcs/leading-edge-flap-pos-deg'] = 30 * le;
    P['fdm/jsbsim/fcs/flap-pos-deg'] = flap * 30;
    // spoilers: FG lsp1..8 = left inboard..outboard (float 18..25), rsp1..8 (26..33); flight speedbrake = panels 3-7
    // (35 deg max in flight), ground spoilers = all 16 (50 deg); roll = the outer 6 per side
    const sbx = clamp(fm?.speedbrakePos ?? fm?.controls?.speedbrake ?? 0, 0, 1);
    const ground = fm?.onGround !== false && gs.some((q) => q?.contact);
    const k = dt ? Math.min(1, dt * 5) : 1;
    for (let i = 0; i < 16; i++) {
      const left = i < 8, n = i % 8; // n: 0 = inboard .. 7 = outboard
      const roll = n >= 2 ? smooth(0.1, 1, left ? -ail : ail) * 35 : 0;
      const want = Math.max(sbx * (ground ? 50 : n >= 2 && n <= 6 ? 30 : 0), roll);
      this.sb[i] += (want - this.sb[i]) * k;
      P[`sim/multiplay/generic/float[${18 + i}]`] = this.sb[i] * DEG;
    }
    // reversers (inboard engines, translating cowl FG 0.85 m); N1 per engine
    const rp = r.reverserPos || [r.reverse || 0, r.reverse || 0];
    for (let i = 0; i < 2; i++) this.rev[i] += ((+rp[i] || 0) - this.rev[i]) * (dt ? Math.min(1, dt * 4) : 1);
    P['engines/engine[1]/reverser-pos-norm'] = (this.rev[0] + this.rev[1]) / 2;
    const n1 = r.n1;
    if (n1 != null) for (let i = 0; i < 4; i++) this._n1[i] = +(Array.isArray(n1) ? n1[n1.length === 4 ? i : i < 2 ? 0 : 1] : n1) || 0;
    for (let i = 0; i < 4; i++) P[`engines/engine[${i}]/n1`] = this._n1[i];
    return P;
  }

  _animate(dt, fm, r) {
    const P = this._props(dt, fm, r);
    const get = (p) => P[p] ?? 0;
    const gs = fm?.gearState || [];
    if (dt) for (let i = 0; i < 3; i++) this.wheelAng[i] = (this.wheelAng[i] + (gs[i]?.omega || 0) * dt / DEG) % 360;
    const gp = clamp(fm?.gearPos ?? 1, 0, 1), stowed = gp <= 0.002;
    const drop = BODY_DROP * smooth(0.9, 1, gp);
    for (const o of this.objs) {
      if (o.gearLeg && stowed) { o.bone.matrix.makeScale(0, 0, 0); o.bone.matrixWorldNeedsUpdate = true; continue; }
      if (o.outRev) { o.bone.matrix.identity(); o.bone.matrixWorldNeedsUpdate = true; continue; }
      const spinFn = o.wheel >= 0 ? (a) => (/rollspeed/.test(a.p || '') ? this.wheelAng[o.wheel] : null) : null;
      fgMatrix(o.recs, get, o.st, dt, o.bone.matrix, spinFn);
      if (o.body && drop) o.bone.matrix.premultiply(this._D.makeTranslation(0, -drop, 0));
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

  resetDamage() {
    this.fx?.reset();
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
