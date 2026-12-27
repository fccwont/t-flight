// Grob G 120TP for the civil page. Exterior assets/models/g120tp.glb: own model (tools/gltf/make_g120tp.mjs). Cabin:
// g120tpCockpit.js. Same interface as SF50Aircraft plus setLivery(id) and toggleCargoDoor() (U: sliding canopy).
// Model frame: x right, Y up from the parked ground line, s aft of the nose; body = (x, Y - cgy, s - cgs). Moving nodes
// carry extras { axis, aim }; every angle here is right-handed about that axis (surfaces: + = trailing edge down).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { glowTexture } from '../livery.js';
import { applyLivery } from '../liveries.js';
import { canvasTex } from '../materials.js';
import { createJetEffects } from '../jet/jetEffects.js';

const MODEL_URL = new URL('../../../assets/models/g120tp.glb', import.meta.url).href;
const DEG = Math.PI / 180, TAU = Math.PI * 2;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const STATIC = [0.06, 0.09, 0.09]; // oleo compression of the modelled (parked) pose, m
const SLIDE = 0.98; // canopy travel (m)
const arm = (c) => -(Math.asin(clamp((c - 0.14) / 0.238, -0.95, 0.95)) - Math.asin(-0.14 / 0.238)); // main trailing link: 0.238 m, axle 0.14 m below the knee when parked
const _q = new THREE.Quaternion(), _v = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1);

export class G120TPAircraft {
  constructor({ renderer, scene, world, systems, fm, quality = 'medium', livery = 'default' } = {}) {
    Object.assign(this, { renderer, scene, world, fm, quality, livery, sys: systems });
    this.Q = { level: quality, hi: quality === 'high', low: quality === 'low' };
    this.spec = fm?.spec || globalThis.FS?.G120TP;
    this.off = new THREE.Vector3(0, -this.spec.frame.cgy, -this.spec.frame.cgs);
    this.root = new THREE.Group(); this.root.name = 'aircraft';
    this.eye = new THREE.Vector3(...this.spec.pilotEye);
    const e = this.eye;
    this.seats = [{ name: 'Sol koltuk', eye: e.clone() }, { name: 'Sağ koltuk', eye: new THREE.Vector3(-e.x, e.y, e.z) }];
    this.seatIndex = 0; this.viewPitch = -13 * DEG;
    this.inside = false; this.time = 0; this.ext = { parts: {} };
    this.wheelAng = [0, 0, 0]; this.propAng = 0; this.canopy = this.canopyCmd = 0;
    if (systems) systems.canopyOpen = () => this.canopy > 0.01;
    scene?.add(this.root);
  }

  async load(progress = () => {}) {
    progress(0.02, 'Grob G 120TP modeli yükleniyor…');
    const gltf = await new GLTFLoader().loadAsync(MODEL_URL, (e) => e.total && progress(0.02 + (0.5 * e.loaded) / e.total, 'Grob G 120TP modeli yükleniyor…'));
    this._build(gltf.scene);
    if (this.livery !== 'default') await this.setLivery(this.livery);
    this._buildProp();
    this._buildLights();
    const { G120TPCockpit } = await import('./g120tpCockpit.js');
    this.cockpit = new G120TPCockpit({ ac: this, sys: this.sys, fm: this.fm, world: this.world });
    await this.cockpit.load((f, t) => progress(0.55 + f * 0.43, t));
    try { this.fx = this.effects = createJetEffects(this, [new THREE.Vector3(0, 0.75, 1.9).add(this.off).toArray()]); } catch (e) { console.warn('G120TP: effects disabled', e); this.fx = this.effects = null; }
    this.resetDamage();
    this.update(0, null);
    this.setInterior(false);
    progress(1, 'Grob G 120TP hazır');
    return this;
  }

  async setLivery(id) {
    const e = await applyLivery(this.model, 'g120tp', id, this.renderer);
    this.livery = e?.id || 'default';
    return e;
  }

  _build(src) {
    const M = (this.model = new THREE.Group()); M.position.copy(this.off); M.add(src); this.root.add(M);
    const N = (this.N = {}), seen = new Set(), box = {};
    this.root.updateMatrixWorld(true);
    src.traverse((o) => {
      if (o.name) { N[o.name] ??= o; o.userData.q0 = o.quaternion.clone(); o.userData.p0 = o.position.clone(); if (o.userData.axis) o.userData.ax = new THREE.Vector3(...o.userData.axis); }
      if (!o.isMesh) return;
      const m = o.material, n = m.name;
      o.castShadow = !/^(glass|lens|lensW)$/.test(n); o.receiveShadow = true;
      if (/^(navR|navG|beacon)$/.test(n)) (box[n] ||= []).push(o);
      if (/^(paint|wing|tail|white)$/.test(n)) (this._soft ||= []).push(o);
      if (n === 'blade') (this.blades ||= []).push(o);
      if (seen.has(m)) return; seen.add(m);
      if (n === 'glass' || n === 'lensW') { Object.assign(m, { transparent: true, depthWrite: false, side: THREE.FrontSide }); if (n === 'glass') this.glass = m; }
      if (/^(dark|well|duct|exhaust)$/.test(n)) m.side = THREE.DoubleSide;
      for (const k of ['map', 'normalMap']) if (m[k]) m[k].anisotropy = 8;
      this.world?.setupMaterial?.(m);
    });
    this.lampAt = {};
    for (const k in box) { const b = new THREE.Box3(); for (const o of box[k]) b.expandByObject(o); this.lampAt[k] = b.getCenter(new THREE.Vector3()).sub(this.root.position); }
  }

  // turning propeller: five smeared blade sectors at low speed, an even disc above it (blades hidden)
  _buildProp() {
    const P = this.N.prop; if (!P) return;
    const tex = (even) => {
      const n = 512, cv = document.createElement('canvas'); cv.width = cv.height = n; const g = cv.getContext('2d'), im = g.createImageData(n, n);
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const x = (i + 0.5) / n * 2 - 1, y = (j + 0.5) / n * 2 - 1, r = Math.hypot(x, y); let a = 0;
        if (r < 0.998 && r > 0.15) {
          const f = ((Math.atan2(y, x) / TAU) * 5 + 10) % 1, d = Math.min(f, 1 - f) * (TAU / 5) * r, w = 0.03 + 0.055 * smooth(0.15, 0.55, r) - 0.035 * smooth(0.7, 1, r); // distance from the blade line, blade width / R
          a = even ? clamp((w * 2.4) / (r * TAU / 5), 0.12, 0.5) : 0.62 * Math.exp(-((d / (w * 1.5)) ** 2)) + 0.05;
          a *= smooth(0.15, 0.2, r) * (1 - smooth(even ? 0.94 : 0.985, 0.998, r)); // (the even disc fades out: a hard edge looks like a glass ball)
        }
        const tip = r > 0.955 ? (even ? 70 : 150) : 26; im.data.set([tip, tip, tip + 1, a * 255], (j * n + i) * 4);
      }
      g.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
    };
    const mk = (even) => {
      const m = new THREE.MeshStandardMaterial({ name: even ? 'propDisc' : 'propBlur', map: tex(even), transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.8, envMapIntensity: 0.6 });
      this.world?.setupMaterial?.(m);
      const o = new THREE.Mesh(new THREE.CircleGeometry(1.05, 72), m); o.renderOrder = 5; o.castShadow = o.receiveShadow = false; o.visible = false; return o;
    };
    this.blur = mk(false); this.disc = mk(true); P.add(this.blur); P.add(this.disc);
  }

  _buildLights() {
    const glow = canvasTex(glowTexture(128), this.renderer), R = this.root, S = (x, Y, s) => new THREE.Vector3(x, Y, s).add(this.off);
    const sprite = (pos, color, size) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      s.position.copy(pos); s.scale.setScalar(size); Object.assign(s.userData, { size, color: new THREE.Color(color) }); s.renderOrder = 10; s.visible = false; R.add(s); return s;
    };
    const L = this.lampAt, nl = L.navR || S(-4.76, 0.97, 2.75), nr = L.navG || S(4.76, 0.97, 2.75), ll = S(-4.63, 0.95, 2.72), lr = S(4.63, 0.95, 2.72);
    this.spr = {
      navL: sprite(nl, 0xff2010, 0.36), navR: sprite(nr, 0x20ff40, 0.36), tailL: sprite(S(-1.81, 1.35, 7.36), 0xffffff, 0.26), tailR: sprite(S(1.81, 1.35, 7.36), 0xffffff, 0.26),
      strobeL: sprite(nl.clone(), 0xffffff, 1.4), strobeR: sprite(nr.clone(), 0xffffff, 1.4), beacon: sprite(L.beacon || S(0, 0.63, 4.2), 0xff2010, 0.7), landL: sprite(ll, 0xfff1d8, 0.6), landR: sprite(lr, 0xfff1d8, 0.6),
    };
    const spot = (pos, angle, down, dist) => { const s = new THREE.SpotLight(0xfff0d8, 0, dist, angle, 0.45, 1.5), t = new THREE.Object3D(); s.position.copy(pos); s.position.z -= 0.15; t.position.set(pos.x * 0.6, pos.y - Math.tan(down) * 10, pos.z - 10); R.add(s, t); s.target = t; return s; };
    this.landingLight = spot(ll, 9 * DEG, 2.5 * DEG, 600); this.taxiLight = spot(lr, 22 * DEG, 5 * DEG, 180);
  }

  _spr(s, on, k) {
    s.visible = on > 0.001; if (!s.visible) return;
    s.material.color.copy(s.userData.color).multiplyScalar(on * k * (this._night ? 3 : 1.6));
    s.scale.setScalar(s.userData.size * (this.inside ? 0.25 : 1) * (this._night ? 1 : 0.5));
  }

  _updateLights(r) {
    const lt = this.sys?.state?.lights || {}, on = (r?.volts ?? 0) > 10, S = this.spr, t = this.time, out = !this.inside;
    this._night = this.world?.isNight ? 1 : 0;
    const k = this._night ? 1 : 0.35, sp = t % 1.2, flash = sp < 0.05 || (sp > 0.12 && sp < 0.17) ? 1 : 0;
    for (const n of ['navL', 'navR', 'tailL', 'tailR']) this._spr(S[n], on && lt.nav ? 1 : 0, k);
    for (const n of ['strobeL', 'strobeR']) this._spr(S[n], on && lt.strobe ? flash : 0, this._night ? 2.5 : 0.45);
    this._spr(S.beacon, on && lt.beacon ? Math.max(0, Math.sin(t * 5.6)) ** 6 : 0, 2.2);
    this._spr(S.landL, on && lt.landing && out ? 1 : 0, 1.4); this._spr(S.landR, on && lt.taxi && out ? 1 : 0, 0.9);
    this.landingLight.intensity = on && lt.landing ? 1100 : 0; this.taxiLight.intensity = on && lt.taxi ? 110 : 0;
  }

  _rot(name, a) { const o = this.N[name]; if (o?.userData.ax) o.quaternion.copy(o.userData.q0).multiply(_q.setFromAxisAngle(o.userData.ax, a)); }

  update(dt, readouts) {
    if (!this.model) return;
    const fm = this.fm, r = readouts || {}; this.time += dt;
    if (this._soft?.[0].geometry.attributes.aoOcc) { // the AO is baked with the gear out and the door open: keep it light on the skin
      for (const o of this._soft) { const a = o.geometry.attributes.aoOcc; if (!a) continue; for (let i = 0; i < a.count; i++) a.setX(i, Math.min(a.getX(i), 0.22)); a.needsUpdate = true; }
      this._soft = null;
    }
    if (fm?.pos) { this.root.position.set(...fm.pos); this.root.quaternion.set(...fm.q); }
    this._animate(dt, fm, r);
    this._updateLights(r);
    this.fx?.update(dt);
    this.cockpit?.update?.(dt, r, this.inside);
  }

  _animate(dt, fm, r) {
    const s = fm?.surf || {}, gs = fm?.gearState || [], g = clamp(fm?.gearPos ?? 1, 0, 1), N = this.N;
    const ail = clamp(s.aileron || 0, -1, 1), el = clamp(s.elevator || 0, -1, 1), rud = clamp(s.rudder || 0, -1, 1), trim = clamp(fm?.controls?.trim || 0, -1, 1), flap = clamp(fm?.flap || 0, 0, 1);
    this._rot('aileronR', -ail * (ail > 0 ? 0.4 : 0.3)); this._rot('aileronL', ail * (ail > 0 ? 0.3 : 0.4)); // up more than down
    this._rot('flapR', flap * 40 * DEG); this._rot('flapL', flap * 40 * DEG);
    const e = -el * (el > 0 ? 0.42 : 0.3); this._rot('elevatorR', e); this._rot('elevatorL', e); this._rot('trimTab', trim * 0.3);
    this._rot('rudder', rud * 0.44);
    // propeller
    const rpm = +r.np || (fm?.crashed ? 0 : fm?.rpm) || 0;
    if (dt) this.propAng = (this.propAng - (rpm / 60) * TAU * dt) % TAU; // clockwise seen from the cockpit
    this._rot('prop', this.propAng);
    const b = smooth(260, 420, rpm), d = smooth(800, 1150, rpm);
    for (const o of this.blades || []) o.visible = rpm < 340;
    if (this.blur) {
      this.blur.visible = b > 0.01 && d < 0.99; this.blur.material.opacity = b * (1 - d) * (this.inside ? 0.6 : 1);
      this.disc.visible = d > 0.01; this.disc.material.opacity = d * (this.inside ? 0.5 : 1);
    }
    // gear: nose leg swings aft and up behind its door, mains fold inboard with their own doors
    const up = 1 - smooth(0.12, 1, g), c = [0, 1, 2].map((i) => (gs[i]?.contact ? clamp(gs[i].compression || 0, 0, 0.24) : 0) - STATIC[i]);
    this._rot('noseLeg', -up * 81 * DEG); this._rot('mainLegR', -up * 90 * DEG); this._rot('mainLegL', up * 90 * DEG);
    this._rot('noseDoor', -(10 * smooth(0, 0.2, g) + 62 * smooth(0, 0.22, g) * (1 - smooth(0.72, 1, g))) * DEG);
    if (N.noseFork) { N.noseFork.position.copy(N.noseFork.userData.p0).addScaledVector(N.noseFork.userData.ax, c[0] * (1 - up)); this._rot('noseFork', g > 0.98 ? -(fm?._steer || 0) : 0); }
    this._rot('mainArmL', arm(c[1] * (1 - up))); this._rot('mainArmR', arm(c[2] * (1 - up)));
    if (dt) for (let i = 0; i < 3; i++) this.wheelAng[i] = (this.wheelAng[i] + (gs[i]?.omega || 0) * dt) % TAU;
    this._rot('noseWheel', -this.wheelAng[0]); this._rot('mainWheelL', -this.wheelAng[1]); this._rot('mainWheelR', -this.wheelAng[2]);
    // sliding canopy
    if (dt) this.canopy += clamp(this.canopyCmd - this.canopy, -dt / 2.6, dt / 2.6);
    if (N.canopy) { N.canopy.position.copy(N.canopy.userData.p0); N.canopy.position.z += smooth(0, 1, this.canopy) * SLIDE; }
    // shock absorbers: cylinder and rod point at each other
    this.model.updateMatrixWorld(true);
    for (const k of ['L', 'R']) for (const [a, q] of [['shock' + k, 'rod' + k], ['rod' + k, 'shock' + k]]) {
      const A = N[a], B = N[q]; if (!A || !B) continue;
      A.parent.worldToLocal(_v.setFromMatrixPosition(B.matrixWorld)).sub(A.position).normalize(); A.quaternion.setFromUnitVectors(Z, _v);
    }
  }

  // U key: sliding canopy
  toggleCargoDoor() {
    const fm = this.fm, v = Math.hypot(fm?.vel?.[0] || 0, fm?.vel?.[2] || 0);
    if (!this.canopyCmd && (!(fm?.onGround ?? true) || v > 5)) return 'Kanopi yalnız yerde açılır';
    this.canopyCmd = this.canopyCmd ? 0 : 1;
    return this.canopyCmd ? 'Kanopi AÇILIYOR' : 'Kanopi KAPANIYOR';
  }

  setInterior(inside) {
    this.inside = !!inside;
    if (this.glass) this.glass.visible = !inside; // single outer sheets: nothing to see from the seat
    for (const k in this.spr || {}) { const s = this.spr[k]; s.scale.setScalar(s.userData.size * (inside ? 0.25 : 1)); }
  }

  resetDamage() { this.fx?.reset(); if (!(this.fm?.onGround ?? true)) this.canopy = this.canopyCmd = 0; }

  dispose() {
    this.scene?.remove(this.root);
    if (this.fx) for (const m of [this.fx.particles?.mesh, this.fx.marks?.mesh]) if (m) this.scene?.remove(m);
    this.cockpit?.disp?.dispose();
    const seen = new Set();
    this.root.traverse((o) => {
      if (o.geometry && !seen.has(o.geometry)) { seen.add(o.geometry); o.geometry.dispose(); }
      for (const m of [].concat(o.material || [])) { if (seen.has(m)) continue; seen.add(m); for (const k in m) if (m[k]?.isTexture && !seen.has(m[k])) { seen.add(m[k]); m[k].dispose(); } m.dispose(); }
    });
  }

  nextSeat() { this.seatIndex = (this.seatIndex + 1) % this.seats.length; const st = this.seats[this.seatIndex]; this.eye.copy(st.eye); return st; }
  pointer(type, raycaster, event) { return this.cockpit?.pointer(type, raycaster, event) || { consumed: false, cursor: '', label: '' }; }
  guide(prefix) { return this.cockpit?.guide(prefix) ?? null; }
}
