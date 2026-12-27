// Boeing 777-9 (777X, Boeing house colours "BOEING BLEU") for the civil page: exterior assets/models/b779.glb, the
// FlightGear 777-X9 by Franck VMD (GPL-2.0, github.com/franck-vmd/Boeing-777-Flightgear) converted by
// tools/gltf/pack_b779.mjs (ac2glb.mjs). Same interface as ConcordeAircraft / An225Aircraft: load(progress), root, eye,
// update(dt, readouts), setInterior(inside), pointer(), guide(), resetDamage(), dispose(), nextSeat(), effects.
//
// The model is real size in the FG frame (pit = (FG y, FG z, FG x): right, up, aft): body = pit - (0, CGZ, CGX).
// Every moving part keeps the FlightGear animation records (node.userData.fg) and is driven by them (b779Anim.js) from
// our sim, FG property names mapped in _props(): landing gear (nose forward, 6-wheel main bogies inward with the
// truck tilt / oleo stroke / aft-axle steering, door sequencing), nose steering, wheels rolling (fm omega), folding
// wingtips (85 deg up on the ground: U key, auto-lowered for take-off, raised after landing below 50 kt), flaps,
// slats, flaperons + outboard ailerons (locked out at high speed), 14 spoiler panels (roll / speedbrake / ground lift
// dump), elevators + stabilizer trim, rudder, GE9X fans (blade / blur discs by N1, FG thresholds), translating-sleeve
// reversers with blocker doors.
// Draw calls: all animated objects are batched into one skinned mesh per material (one bone per FG object).
// Flight deck: the FG 777X deck (b779Cockpit.js + b779Deck.js systems / picks + b779Displays.js live screens).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { glowTexture } from '../livery.js';
import { canvasTex } from '../materials.js';
import { applyLivery, resolveLivery } from '../liveries.js';
import { createJetEffects } from '../jet/jetEffects.js';
import { fgMatrix } from './b779Anim.js';

const MODEL_URL = new URL('../../../assets/models/b779.glb', import.meta.url).href;
export const B779CREDITS = '3D model (GPL-2.0): Boeing 777-X9 — Franck VMD, FlightGear Boeing 777 family, https://github.com/franck-vmd/Boeing-777-Flightgear';
const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const approach = (x, t, d) => (x < t ? Math.min(t, x + d) : Math.max(t, x - d));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const BOGIE_LEVEL = 1.49 * Math.tan(19 * DEG); // FG truck-pitch expression: aft - fwd compression that levels the truck
const TIP_TIME = 20; // s, wingtip fold / unfold
const FAN = { Lfan: [0, 0, 36], LInlets: [0, 36, 72], 'LInlets.001': [0, 72, 999], Rfan: [1, 0, 36], RInlets: [1, 36, 72], 'RInlets.001': [1, 72, 999] };
const WHEEL = /^(LH|RH)wheel\.\d$|^FrtWheel$/;

export class B779Aircraft {
  constructor({ renderer, scene, world, systems, fm, quality = 'medium', modelUrl = MODEL_URL, livery = 'default' } = {}) {
    Object.assign(this, { renderer, scene, world, fm, quality, modelUrl });
    this.kind ||= 'b779'; // liveries.js model key (subclasses: B77FAircraft 'b77f')
    this.label ||= 'Boeing 777-9';
    this.pitDx ||= 0; // FG x shift of the 777X flight deck (b779_pit.glb) into a shorter fuselage
    this.livery = resolveLivery(this.kind, livery)?.id || 'default'; // real FG repaints (sim/aircraft/liveries.js): default Boeing, thy
    this.sys = systems;
    this.Q = { level: quality, hi: quality === 'high', low: quality === 'low' };
    this.spec = fm?.spec || globalThis.FS?.[this.kind.toUpperCase()];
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
    this.objs = []; // { name, recs, bone, st, fan, wheel, hide }
    this.tip = 0; // wingtips 0 = folded (up), 1 = lowered (flight)
    this.tipCmd = 0;
    this.slat = 0;
    this.sb = [0, 0];
    this.rev = [0, 0];
    this.wheelAng = [0, 0, 0];
    this._landed = false;
    this._M = new THREE.Matrix4();
    scene?.add(this.root);
  }

  // FG frame (x aft, y right, z up) -> body
  F(x, y, z) { return new THREE.Vector3(y, z - this.CGZ, x - this.CGX); }

  async load(progress = () => {}) {
    progress(0.02, `${this.label} modeli yükleniyor…`);
    const gltf = await new GLTFLoader().loadAsync(this.modelUrl, (e) => e.total && progress(0.02 + (0.7 * e.loaded) / e.total, `${this.label} modeli yükleniyor…`));
    progress(0.75, 'Hareketli yüzeyler hazırlanıyor…');
    this._build(gltf);
    if (this.livery !== 'default') await this.setLivery(this.livery);
    this._buildLights();
    progress(0.8, 'Kokpit yükleniyor…');
    try {
      // the FlightGear 777X flight deck (b779Cockpit.js); the placeholder boxes only if it cannot load
      const { B779Cockpit } = await import('./b779Cockpit.js');
      this.cockpit = new B779Cockpit({ ac: this, sys: this.sys, fm: this.fm, world: this.world, renderer: this.renderer });
      await this.cockpit.load((f, t) => progress(0.8 + f * 0.18, t));
    } catch (e) {
      console.warn('777-9: flight deck unavailable, placeholder', e);
      this.cockpit = null;
      this._buildCockpit();
    }
    try {
      const nz = this.nozzle || [3.2, 10.66, -2.69];
      this.fx = this.effects = createJetEffects(this, [-1, 1].map((s) => this.F(nz[0], s * nz[1], nz[2]).toArray()));
    } catch (e) {
      console.warn('777-9: effects disabled', e);
      this.fx = this.effects = null;
    }
    this.resetDamage();
    this.update(0, null);
    this.setInterior(false);
    progress(1, `${this.label} hazır`);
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
    const useMat = (m) => { if (!mats.has(m.name)) mats.set(m.name, this._material(m)); return mats.get(m.name); };
    // static airframe (merged by the converter) + the separately kept named statics
    const statics = [];
    src.traverse((o) => {
      if (o.userData?.fg && !o.userData.fg.some((a) => a.t !== 'keep')) statics.push(o);
    });
    const st = src.getObjectByName('static');
    if (st) statics.push(st);
    for (const o of statics) {
      for (const me of meshesOf(o)) {
        const g = me.geometry.clone().applyMatrix4(me.matrixWorld);
        const m = useMat(me.material);
        if (!m.visible) continue;
        const mesh = new THREE.Mesh(g, m);
        mesh.name = o.userData?.obj || 'static';
        mesh.castShadow = !m.transparent; mesh.receiveShadow = true;
        M.add(mesh);
      }
    }
    // animated objects -> bones; geometry batched per material into skinned meshes
    const groups = new Map();
    const bones = [];
    src.traverse((o) => {
      const fg = o.userData?.fg;
      if (!fg || !fg.some((a) => a.t !== 'keep')) return;
      const name = o.userData.obj;
      const bi = bones.length;
      const bone = new THREE.Bone();
      bone.matrixAutoUpdate = false;
      bones.push(bone);
      this.objs.push({ name, recs: fg, bone, st: { spin: [] }, fan: FAN[name] || null, wheel: WHEEL.test(name) ? (name[0] === 'F' ? 0 : name[0] === 'L' ? 1 : 2) : -1 });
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
        const key = m.uuid;
        if (!groups.has(key)) groups.set(key, { m, geos: [] });
        groups.get(key).geos.push(g);
      }
    });
    for (const b of bones) M.add(b);
    M.updateMatrixWorld(true);
    this.skeleton = new THREE.Skeleton(bones);
    this.skinned = [];
    for (const { m, geos } of groups.values()) {
      // same attribute set per material (atlas materials carry vertex colours)
      const keys = (g) => Object.keys(g.attributes).sort().join();
      const byKeys = new Map();
      for (const g of geos) { const k = keys(g); if (!byKeys.has(k)) byKeys.set(k, []); byKeys.get(k).push(g); }
      for (const list of byKeys.values()) {
        const geo = mergeGeometries(list, false);
        if (!geo) continue;
        const sm = new THREE.SkinnedMesh(geo, m);
        sm.frustumCulled = false;
        sm.castShadow = !m.transparent; sm.receiveShadow = true;
        M.add(sm);
        sm.updateMatrixWorld(true);
        sm.bind(this.skeleton, sm.matrixWorld);
        this.skinned.push(sm);
      }
    }
    this.mats = mats;
  }

  // real airline skin (sim/aircraft/liveries.js): the FG 777-300ER repaint on the X9's AFR* textures (same layout)
  async setLivery(id) {
    const e = await applyLivery(this.mats.values(), this.kind, id, this.renderer);
    this.livery = e?.id || 'default';
    return e;
  }

  _material(m0) {
    const m = m0;
    const n = m.name || '';
    m.side = m.transparent || m.alphaTest > 0 ? THREE.DoubleSide : THREE.FrontSide;
    if (/^AFR(1|1rac|3|4|5|2)$/.test(n)) Object.assign(m, { roughness: 0.3, metalness: 0.0 }); // gloss paint
    else if (n === 'AFR6') Object.assign(m, { roughness: 0.42, metalness: 0.05 }); // wing (grey paint, metal LE)
    else if (n === 'AFR7' || n === 'AFR8') Object.assign(m, { roughness: 0.38, metalness: 0.15 }); // nacelles, fans
    else if (n === 'AFR9') Object.assign(m, { roughness: 0.48, metalness: 0.35 }); // gear legs
    else if (/^atlas/.test(n)) Object.assign(m, { roughness: 0.75, metalness: 0.0 }); // tyres / plain parts
    else if (n === 'lightfuselage') m.visible = false; // FG wing-illumination light cones
    else if (n === 'col' && m.transparent && m.color.b > m.color.r * 2) {
      // passenger windows: dark, glossy (the cabin is not modelled)
      Object.assign(m, { transparent: false, opacity: 1, roughness: 0.08, metalness: 0.0, depthWrite: true });
      m.color.setRGB(0.012, 0.016, 0.022);
    }
    if (m.map) m.map.anisotropy = 8;
    this.world?.setupMaterial?.(m);
    return m;
  }

  _buildCockpit() {
    // placeholder flight deck (fallback when the FG 777X deck, b779Cockpit.js, cannot load): glareshield, panels, pedestal, floor
    const g = (this.pit = new THREE.Group());
    g.visible = false;
    const e = this.eye;
    const dark = new THREE.MeshStandardMaterial({ color: 0x34383d, roughness: 0.8 });
    const scr = new THREE.MeshStandardMaterial({ color: 0x05070a, roughness: 0.15, emissive: 0x0b1a2a, emissiveIntensity: 0.6 });
    this.world?.setupMaterial?.(dark); this.world?.setupMaterial?.(scr);
    const box = (w, h, d, x, y, z, rx = 0) => { const b = new THREE.BoxGeometry(w, h, d); if (rx) b.rotateX(rx); b.translate(x, y, z); return b; };
    const z0 = e.z - 0.95;
    g.add(new THREE.Mesh(mergeGeometries([
      box(3.0, 0.07, 0.45, 0, e.y - 0.42, z0 - 0.05),
      box(3.0, 0.6, 0.08, 0, e.y - 0.76, z0 + 0.12, -0.22),
      box(0.6, 0.5, 1.1, 0, e.y - 0.98, z0 + 0.75),
      box(3.4, 0.05, 3.0, 0, e.y - 1.2, e.z + 0.3),
    ]), dark));
    const s = [];
    for (const x of [-1.15, -0.65, -0.2, 0.2, 0.65, 1.15]) s.push(box(0.4, 0.32, 0.01, x, e.y - 0.74, z0 + 0.07, -0.22));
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
    const L = this.lightPos || {};
    const at = (k, ...d) => F(...(L[k] || d));
    // nav / strobes on the fixed wing tips (the folding tips carry no lights), tail light on the APU cone
    const mir = (v) => v && [v[0], -v[1], v[2]];
    this.spr = {
      navL: sprite(at('nav', 13.6, -32.3, 2.15), 0xff2010, 1.1), navR: sprite(F(...(mir(L.nav) || [13.6, 32.3, 2.15])), 0x20ff40, 1.1),
      tail: sprite(at('tail', 43.8, 0, 1.3), 0xffffff, 0.8),
      strobeL: sprite(at('strobe', 14.2, -32.4, 2.15), 0xffffff, 3.5), strobeR: sprite(F(...(mir(L.strobe) || [14.2, 32.4, 2.15])), 0xffffff, 3.5),
      strobeT: sprite(at('strobeT', 43.9, 0, 1.0), 0xffffff, 2.5),
      beaconT: sprite(at('beaconT', 2.0, 0, 3.5), 0xff2010, 1.8), beaconB: sprite(at('beaconB', 6.0, 0, -3.55), 0xff2010, 1.8),
      landL: sprite(at('land', -4.75, -3.75, -1.45), 0xfff1d8, 1.6), landR: sprite(F(...(mir(L.land) || [-4.75, 3.75, -1.45])), 0xfff1d8, 1.6),
      taxi: sprite(at('taxi', -26.6, 0, -3.2), 0xfff1d8, 0.7),
    };
    const spot = (pos, angle, pitchDown, dist) => {
      const s = new THREE.SpotLight(0xfff0d8, 0, dist, angle, 0.45, 1.5);
      s.position.copy(pos);
      const t = new THREE.Object3D();
      t.position.set(pos.x, pos.y - Math.tan(pitchDown) * 10, pos.z - 10);
      R.add(s, t); s.target = t;
      return s;
    };
    this.landingLight = spot(at('landSpot', -5, 0, -1.5), 11 * DEG, 3 * DEG, 1800);
    this.taxiLight = spot(at('taxiSpot', -26.7, 0, -3.2), 28 * DEG, 7 * DEG, 500);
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
    this._wingtips(dt, fm);
    this._animate(dt, fm, r);
    this._updateLights(r);
    if (this.fx) this.fx.update(dt);
    this.cockpit?.update(dt, r, this.inside);
  }

  // folding wingtips: commanded with U (ground only); lowered automatically when the throttles go up for take-off,
  // raised after landing below 50 kt (777X: tips fold once off the runway, the take-off warning makes sure they are
  // down before the roll)
  _wingtips(dt, fm) {
    if (!fm) return;
    const gs = Math.hypot(fm.vel?.[0] || 0, fm.vel?.[2] || 0) * 1.943844;
    const ground = !!fm.onGround;
    const thr = this.sys?.state?.engine?.throttle ?? fm.controls?.throttle ?? 0;
    if (!ground) this.tipCmd = 1;
    if (ground && this.tipCmd < 1 && thr > 0.55) this.tipCmd = 1;
    // landing roll-out: tips up once slow
    if (!ground) this._airborne = true;
    if (ground && this._airborne && gs < 50 && thr < 0.2) { this._airborne = false; this.tipCmd = 0; }
    this.tip = dt ? approach(this.tip, this.tipCmd, dt / TIP_TIME) : this.tipCmd;
  }

  _props(dt, fm, r) {
    const P = this._P || (this._P = {});
    const gs = fm?.gearState || [];
    const g = clamp(fm?.gearPos ?? 1, 0, 1);
    P['gear/gear[0]/position-norm'] = g; P['gear/gear[1]/position-norm'] = g; P['gear/gear[2]/position-norm'] = g;
    const comp = (i) => clamp(gs[i]?.compression || 0, 0, 0.6);
    const c0 = comp(0), c1 = comp(1), c2 = comp(2);
    P['sim/multiplay/generic/float[0]'] = c0;
    P['sim/multiplay/generic/float[1]'] = c1;
    P['sim/multiplay/generic/float[2]'] = c2;
    // truck tilt: level once the wheels carry load, toe-up 19 deg (FG) when unloaded
    this._lvl = this._lvl || [0, 0];
    for (let i = 0; i < 2; i++) {
      const want = smooth(0.0, 0.05, i ? c2 : c1);
      this._lvl[i] = dt ? approach(this._lvl[i], want, dt * 2.5) : want;
    }
    P['sim/multiplay/generic/float[3]'] = c1 + BOGIE_LEVEL * this._lvl[0];
    P['sim/multiplay/generic/float[4]'] = c2 + BOGIE_LEVEL * this._lvl[1];
    const steer = g > 0.99 ? clamp((fm?._steer || 0) / (70 * DEG), -1, 1) : 0;
    const v = Math.hypot(fm?.vel?.[0] || 0, fm?.vel?.[2] || 0);
    P['controls/gear/nosegear-steering-cmd-norm'] = steer;
    P['controls/gear/maingear-steering-cmd-norm'] = v < 10 ? -steer * 0.6 : 0; // aft-axle steering in tight turns
    // flight controls (FG: + = trailing edge down on both sides; elevator + = TE down; rudder + = TE right)
    const s = fm?.surf || {};
    const ail = clamp(s.aileron || 0, -1, 1), el = clamp(s.elevator || 0, -1, 1), rud = clamp(s.rudder || 0, -1, 1);
    const flap = clamp(fm?.flap || 0, 0, 1);
    const ias = +r.ias || v * 1.943844;
    const outer = 1 - smooth(230, 260, ias) * (flap < 0.02 ? 1 : 0); // outboard ailerons locked out at high speed, flaps up
    P['fcs/left-out-aileron/final-deg'] = ail * 25 * outer + flap * 4;
    P['fcs/right-out-aileron/final-deg'] = -ail * 25 * outer + flap * 4;
    P['fcs/left-in-aileron/final-deg'] = ail * 20 + flap * 15; // flaperons droop with the flaps
    P['fcs/right-in-aileron/final-deg'] = -ail * 20 + flap * 15;
    P['fcs/left-elevator/final-deg'] = -el * 25;
    P['fcs/right-elevator/final-deg'] = -el * 25;
    P['fcs/stabilizer/final-deg'] = clamp(fm?.controls?.trim || 0, -1, 1) * 4;
    P['fcs/rudder/final-deg'] = -rud * 27;
    P['surface-positions/flap-pos-norm'] = flap * 0.75; // FG factor 40 deg -> our 30 deg detent
    // slats: sealed (part travel) for flaps 1-20, gapped (full) at 25 / 30
    const slatWant = flap < 0.01 ? 0 : flap < 0.8 ? 0.7 : 1;
    this.slat = dt ? approach(this.slat, slatWant, dt / 8) : slatWant;
    P['surface-positions/slats'] = this.slat;
    // spoilers: speedbrake (flight 30 deg, ground 60) + roll spoilers on the up-aileron wing
    const sbx = clamp(fm?.speedbrakePos ?? fm?.controls?.speedbrake ?? 0, 0, 1);
    const ground = fm?.onGround !== false && gs.some((q) => q?.contact);
    const want = [Math.max(sbx * (ground ? 60 : 30), smooth(0.15, 1, -ail) * 40), Math.max(sbx * (ground ? 60 : 30), smooth(0.15, 1, ail) * 40)];
    const k = dt ? Math.min(1, dt * 5) : 1;
    this.sb[0] += (want[0] - this.sb[0]) * k;
    this.sb[1] += (want[1] - this.sb[1]) * k;
    P['sim/multiplay/generic/float[50]'] = this.sb[0];
    P['sim/multiplay/generic/float[51]'] = this.sb[0];
    P['sim/multiplay/generic/float[60]'] = this.sb[1];
    P['sim/multiplay/generic/float[61]'] = this.sb[1];
    // reversers (translating sleeve + blocker doors)
    const rp = r.reverserPos || [r.reverse || 0, r.reverse || 0];
    for (let i = 0; i < 2; i++) this.rev[i] += ((+rp[i] || 0) - this.rev[i]) * (dt ? Math.min(1, dt * 4) : 1);
    P['sim/multiplay/generic/float[6]'] = this.rev[0];
    P['sim/multiplay/generic/float[76]'] = this.rev[1];
    P['sim/multiplay/generic/float[70]'] = smooth(0, 1, this.tip);
    const n1 = r.n1;
    const N = (i) => +(Array.isArray(n1) ? n1[i] : n1) || 0;
    this._n1 = this._n1 || [0, 0];
    if (n1 != null) { this._n1[0] = N(0); this._n1[1] = N(1); }
    P['engines/engine[0]/rpm'] = this._n1[0];
    P['engines/engine[1]/rpm'] = this._n1[1];
    return P;
  }

  _animate(dt, fm, r) {
    const P = this._props(dt, fm, r);
    const get = (p) => P[p] ?? 0;
    const gs = fm?.gearState || [];
    if (dt) for (let i = 0; i < 3; i++) this.wheelAng[i] = (this.wheelAng[i] + (gs[i]?.omega || 0) * dt / DEG) % 360;
    for (const o of this.objs) {
      const M = o.bone.matrix;
      if (o.fan) {
        const n = this._n1[o.fan[0]];
        if (n < o.fan[1] || n >= o.fan[2]) { M.makeScale(0, 0, 0); o.bone.matrixWorldNeedsUpdate = true; continue; }
      }
      const spinFn = o.wheel >= 0 ? () => this.wheelAng[o.wheel] : null;
      fgMatrix(o.recs, get, o.st, dt, M, spinFn);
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

  // U key (main.js toggleCargoDoor): fold / unfold the wingtips (ground only)
  toggleCargoDoor() {
    const fm = this.fm;
    if (!(fm?.onGround ?? true)) return 'Kanat uçları yalnızca yerde katlanır';
    const gs = Math.hypot(fm?.vel?.[0] || 0, fm?.vel?.[2] || 0) * 1.943844;
    if (this.tipCmd >= 1 && gs > 50) return 'Kanat uçları 50 kt altında katlanır';
    this.tipCmd = this.tipCmd >= 1 ? 0 : 1;
    return this.tipCmd ? 'Katlanır kanat uçları İNİYOR (açıklık 71,8 m)' : 'Katlanır kanat uçları KALKIYOR (açıklık 64,8 m)';
  }

  // start position: parked (flaps up, stopped on the ground) = tips folded; runway / air starts = tips down
  resetDamage() {
    this.fx?.reset();
    const fm = this.fm, ground = !!fm?.onGround || (fm?.pos && fm.pos[1] < 50 && !(Math.hypot(...(fm.vel || [0, 0, 0])) > 1));
    const parked = ground && (fm?.controls?.flaps || 0) < 0.01;
    this.tipCmd = this.tip = parked ? 0 : 1;
    this._airborne = !ground;
    this.slat = 0; this.sb = [0, 0]; this.rev = [0, 0];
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
