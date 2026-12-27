// Cirrus Vision SF50 G2 for the civil page. Exterior assets/models/sf50.glb: own model (tools/gltf/make_sf50.mjs). Cabin:
// sf50Cockpit.js. Same interface as A320Aircraft (load, root, eye, update, setInterior, pointer, guide, resetDamage, dispose,
// nextSeat, effects). Model frame: x right, Y up from the parked ground line, s aft of the nose; body = (x, Y - cgy, s - cgs).
// Moving nodes carry extras { axis, aim }; every angle here is right-handed about that axis (surfaces: + = trailing edge down).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { glowTexture } from '../livery.js';
import { canvasTex } from '../materials.js';
import { createJetEffects } from '../jet/jetEffects.js';

const MODEL_URL = new URL('../../../assets/models/sf50.glb', import.meta.url).href;
const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const STATIC = [0.06, 0.09, 0.09]; // oleo compression of the modelled (parked) pose, m
const _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _u = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1);

export class SF50Aircraft {
  constructor({ renderer, scene, world, systems, fm, quality = 'medium' } = {}) {
    Object.assign(this, { renderer, scene, world, fm, quality, sys: systems });
    this.Q = { level: quality, hi: quality === 'high', low: quality === 'low' };
    this.spec = fm?.spec || globalThis.FS?.SF50;
    this.off = new THREE.Vector3(0, -this.spec.frame.cgy, -this.spec.frame.cgs);
    this.root = new THREE.Group(); this.root.name = 'aircraft';
    this.eye = new THREE.Vector3(...this.spec.pilotEye);
    const e = this.eye, S = (x, Y, s) => new THREE.Vector3(x, Y, s).add(this.off);
    this.seats = [
      { name: 'Kaptan koltuğu', eye: e.clone() }, { name: 'Yardımcı pilot koltuğu', eye: new THREE.Vector3(-e.x, e.y, e.z) },
      { name: 'Yolcu koltuğu', eye: S(0.46, 1.87, 3.66) }, { name: 'Arka koltuk', eye: S(-0.27, 1.8, 4.62) }, // seats: REAR in tools/gltf/pack_sf50pit.mjs
    ];
    this.seatIndex = 0; this.viewPitch = -12 * DEG;
    this.inside = false; this.time = 0; this.ext = { parts: {} };
    this.wheelAng = [0, 0, 0]; this.fanAng = 0; this.caps = null;
    scene?.add(this.root);
  }

  async load(progress = () => {}) {
    progress(0.02, 'Cirrus Vision Jet modeli yükleniyor…');
    const gltf = await new GLTFLoader().loadAsync(MODEL_URL, (e) => e.total && progress(0.02 + (0.5 * e.loaded) / e.total, 'Cirrus Vision Jet modeli yükleniyor…'));
    this._build(gltf.scene);
    this._buildLights();
    const { SF50Cockpit } = await import('./sf50Cockpit.js');
    this.cockpit = new SF50Cockpit({ ac: this, sys: this.sys, fm: this.fm, world: this.world });
    await this.cockpit.load((f, t) => progress(0.55 + f * 0.43, t));
    try { this.fx = this.effects = createJetEffects(this, [new THREE.Vector3(0, 2.2, 7.4).add(this.off).toArray()]); } catch (e) { console.warn('SF50: effects disabled', e); this.fx = this.effects = null; }
    this.resetDamage();
    this.update(0, null);
    this.setInterior(false);
    progress(1, 'Cirrus Vision Jet hazır');
    return this;
  }

  _build(src) {
    const M = (this.model = new THREE.Group()); M.position.copy(this.off); M.add(src); this.root.add(M);
    const N = (this.N = {}), seen = new Set(), box = {};
    this.root.updateMatrixWorld(true);
    src.traverse((o) => {
      if (o.name) { N[o.name] ??= o; o.userData.q0 = o.quaternion.clone(); o.userData.p0 = o.position.clone(); if (o.userData.axis) o.userData.ax = new THREE.Vector3(...o.userData.axis); }
      if (!o.isMesh) return;
      const m = o.material, n = m.name;
      o.castShadow = n !== 'glass' && n !== 'lens'; o.receiveShadow = true;
      if (/^(navR|navG|beacon|lens)$/.test(n)) { let nose = false; for (let q = o; q; q = q.parent) nose ||= /^noseLeg/.test(q.name); if (n !== 'lens' || nose) (box[n] ||= []).push(o); }
      if (/^(paint|paintP|paintW|wing|white)$/.test(n)) (this._soft ||= []).push(o);
      if (seen.has(m)) return; seen.add(m);
      if (n === 'glass') { this.glass = m; Object.assign(m, { transparent: true, depthWrite: false, side: THREE.FrontSide }); this.glassOp = m.opacity; }
      if (/^(fan|dark|well|dark2|duct|nozzle)$/.test(n)) m.side = THREE.DoubleSide;
      for (const k of ['map', 'normalMap']) if (m[k]) m[k].anisotropy = 8;
      this.world?.setupMaterial?.(m);
    });
    this.lampAt = {};
    for (const k in box) { const b = new THREE.Box3(); for (const o of box[k]) b.expandByObject(o); this.lampAt[k] = b.getCenter(new THREE.Vector3()).sub(this.root.position); }
  }

  _buildLights() {
    const glow = canvasTex(glowTexture(128), this.renderer), R = this.root, S = (x, Y, s) => new THREE.Vector3(x, Y, s).add(this.off);
    const sprite = (pos, color, size) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      s.position.copy(pos); s.scale.setScalar(size); Object.assign(s.userData, { size, color: new THREE.Color(color) }); s.renderOrder = 10; s.visible = false; R.add(s); return s;
    };
    const L = this.lampAt, nl = L.navR || S(-5.88, 1.2, 4.1), nr = L.navG || S(5.88, 1.2, 4.1), ll = L.lens || S(0, 0.8, 1.3), bc = L.beacon || S(0, 0.6, 3.6);
    this.spr = {
      navL: sprite(nl, 0xff2010, 0.4), navR: sprite(nr, 0x20ff40, 0.4), tailL: sprite(S(-1.97, 3.27, 9.35), 0xffffff, 0.3), tailR: sprite(S(1.97, 3.27, 9.35), 0xffffff, 0.3),
      strobeL: sprite(nl.clone(), 0xffffff, 1.5), strobeR: sprite(nr.clone(), 0xffffff, 1.5), beacon: sprite(bc, 0xff2010, 0.8), land: sprite(ll, 0xfff1d8, 0.7),
    };
    const spot = (pos, angle, down, dist) => { const s = new THREE.SpotLight(0xfff0d8, 0, dist, angle, 0.45, 1.5), t = new THREE.Object3D(); s.position.copy(pos); s.position.z -= 0.1; t.position.set(pos.x, pos.y - Math.tan(down) * 10, pos.z - 10); R.add(s, t); s.target = t; return s; };
    this.landingLight = spot(ll, 13 * DEG, 4 * DEG, 700); this.taxiLight = spot(ll, 28 * DEG, 8 * DEG, 200);
  }

  _spr(s, on, k) {
    s.visible = on > 0.001; if (!s.visible) return;
    s.material.color.copy(s.userData.color).multiplyScalar(on * k * (this._night ? 3 : 1.6));
    s.scale.setScalar(s.userData.size * (this.inside ? 0.25 : 1) * (this._night ? 1 : 0.5));
  }

  _updateLights(r) {
    const lt = this.sys?.state?.lights || {}, on = (r?.volts ?? 0) > 10, S = this.spr, t = this.time, gear = (this.fm?.gearPos ?? 1) > 0.9, out = !this.inside;
    this._night = this.world?.isNight ? 1 : 0;
    const k = this._night ? 1 : 0.35, sp = t % 1.2, flash = sp < 0.05 || (sp > 0.12 && sp < 0.17) ? 1 : 0;
    for (const n of ['navL', 'navR', 'tailL', 'tailR']) this._spr(S[n], on && lt.nav ? 1 : 0, k);
    for (const n of ['strobeL', 'strobeR']) this._spr(S[n], on && lt.strobe ? flash : 0, this._night ? 2.5 : 0.45);
    this._spr(S.beacon, on && lt.beacon ? Math.max(0, Math.sin(t * 5.6)) ** 6 : 0, 2.2);
    this._spr(S.land, on && (lt.landing || lt.taxi) && gear && out ? 1 : 0, lt.landing ? 1.4 : 0.9); // both lamps sit on the nose leg
    this.landingLight.intensity = on && lt.landing && gear ? 3800 : 0; this.taxiLight.intensity = on && lt.taxi && gear ? 1300 : 0;
  }

  _rot(name, a) { const o = this.N[name]; if (o?.userData.ax) o.quaternion.copy(o.userData.q0).multiply(_q.setFromAxisAngle(o.userData.ax, a)); }

  update(dt, readouts) {
    if (!this.model) return;
    const fm = this.fm, r = readouts || {}; this.time += dt;
    if (this._soft?.[0].geometry.attributes.aoOcc) { // the AO is baked with the gear doors open: keep it light on the skin, or the closed doors and the wing root stay smudged
      for (const o of this._soft) { const a = o.geometry.attributes.aoOcc; if (!a) continue; for (let i = 0; i < a.count; i++) a.setX(i, Math.min(a.getX(i), 0.22)); a.needsUpdate = true; }
      this._soft = null;
    }
    if (fm?.pos) { this.root.position.set(...fm.pos); this.root.quaternion.set(...fm.q); }
    this._animate(dt, fm, r);
    this._updateLights(r);
    this._updateCaps(dt);
    this.fx?.update(dt);
    this.cockpit?.update?.(dt, r, this.inside);
  }

  _animate(dt, fm, r) {
    const s = fm?.surf || {}, gs = fm?.gearState || [], g = clamp(fm?.gearPos ?? 1, 0, 1), N = this.N;
    const ail = clamp(s.aileron || 0, -1, 1), el = clamp(s.elevator || 0, -1, 1), rud = clamp(s.rudder || 0, -1, 1), trim = clamp(fm?.controls?.trim || 0, -1, 1), flap = clamp(fm?.flap || 0, 0, 1);
    this._rot('aileronR', -ail * 0.34); this._rot('aileronL', ail * 0.34);
    this._rot('flapR', flap * 38 * DEG); this._rot('flapL', flap * 38 * DEG);
    const e = -(el * (el > 0 ? 0.4 : 0.28) + trim * 0.07);
    this._rot('ruddervatorR', clamp(e + rud * 0.27, -0.5, 0.42)); this._rot('ruddervatorL', clamp(e - rud * 0.27, -0.5, 0.42));
    this._rot('ventralR', -rud * 0.12); this._rot('ventralL', rud * 0.12);
    if (dt) this.fanAng = (this.fanAng + (+r.n1?.[0] || 0) * 0.5 * dt * 6.28) % 6.2832;
    this._rot('fan', this.fanAng);
    // gear: doors open first, then the legs swing (nose forward, mains inboard)
    const door = smooth(0, 0.28, g), up = 1 - smooth(0.2, 1, g), c = [0, 1, 2].map((i) => (gs[i]?.contact ? clamp(gs[i].compression || 0, 0, 0.26) : 0) - STATIC[i]);
    this._rot('noseLeg', up * 1.68); this._rot('mainLegR', -up * 1.57); this._rot('mainLegL', up * 1.57);
    this._rot('noseDoorR', door * 1.5); this._rot('noseDoorL', -door * 1.5); this._rot('mainDoorR', -door * 1.35); this._rot('mainDoorL', door * 1.35);
    if (N.noseFork) { N.noseFork.position.copy(N.noseFork.userData.p0).addScaledVector(N.noseFork.userData.ax, c[0] * (1 - up)); this._rot('noseFork', g > 0.98 ? -(fm?._steer || 0) : 0); }
    this._rot('mainArmL', -Math.asin(clamp((c[1] * (1 - up)) / 0.3, -0.9, 0.9))); this._rot('mainArmR', -Math.asin(clamp((c[2] * (1 - up)) / 0.3, -0.9, 0.9)));
    if (dt) for (let i = 0; i < 3; i++) this.wheelAng[i] = (this.wheelAng[i] + (gs[i]?.omega || 0) * dt) % 6.2832;
    this._rot('noseWheel', -this.wheelAng[0]); this._rot('mainWheelL', -this.wheelAng[1]); this._rot('mainWheelR', -this.wheelAng[2]);
    // shock absorbers: cylinder and rod point at each other
    this.model.updateMatrixWorld(true);
    for (const k of ['L', 'R']) for (const [a, b] of [['shock' + k, 'rod' + k], ['rod' + k, 'shock' + k]]) {
      const A = N[a], B = N[b]; if (!A || !B) continue;
      A.visible = g > 0.12; if (!A.visible) continue; // folded away inside the wing
      A.parent.worldToLocal(_v.setFromMatrixPosition(B.matrixWorld)).sub(A.position).normalize(); A.quaternion.setFromUnitVectors(Z, _v);
    }
  }

  // ---------- CAPS canopy ----------
  _updateCaps(dt) {
    const open = this.sys?.state?.caps ? this.sys.capsOpen || 0 : 0;
    if (!this.sys?.state?.caps) { if (this.caps) this.caps.visible = false; return; }
    if (!this.caps) {
      const G = (this.caps = new THREE.Group()), gores = 24, rows = 14, seg = gores * 4, P = [], C = [], I = [], c1 = new THREE.Color(0.82, 0.81, 0.78), c2 = new THREE.Color(0.75, 0.2, 0.05);
      for (let j = 0; j <= rows; j++) for (let i = 0; i <= seg; i++) { const a = (i / seg) * 6.2832, t = 0.06 + (j / rows) * 0.98, b = t * 1.62, bulge = 1 - 0.05 * Math.abs(Math.cos((a * gores) / 2)) * Math.sin(b), R = 7.4 * Math.sin(b) * bulge; P.push(R * Math.cos(a), 5.4 * Math.cos(b) - (j === rows ? 0.15 : 0), R * Math.sin(a)); const c = Math.floor(i / 4) % 6 === 0 ? c2 : c1; C.push(c.r, c.g, c.b); }
      for (let j = 0; j < rows; j++) for (let i = 0; i < seg; i++) { const a = j * (seg + 1) + i, b = a + seg + 1; I.push(a, a + 1, b, b, a + 1, b + 1); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I); g.computeVertexNormals();
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.85 }); this.world?.setupMaterial?.(mat);
      const dome = (G.dome = new THREE.Mesh(g, mat)); dome.castShadow = true; dome.position.y = 17;
      const L = []; for (let i = 0; i < gores; i++) { const a = (i / gores) * 6.2832; L.push(0, 0, 0, 7.4 * Math.cos(a), 16.6, 7.4 * Math.sin(a)); }
      const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(L, 3)); G.lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0xb9b5aa }));
      G.add(dome, G.lines); this.scene?.add(G);
    }
    const G = this.caps, fm = this.fm; G.visible = (this.sys.capsT || 0) > 0.4;
    G.position.set(0, 2.2, 3.6).add(this.off).applyQuaternion(this.root.quaternion).add(this.root.position);
    const w = this.sys.wind || [0, 0, 0]; _u.set(-(fm.vel[0] - w[0]), Math.max(0.5, -fm.vel[1] + (this.sys.capsDown ? 6 : 0)), -(fm.vel[2] - w[2])).normalize(); if (this.sys.capsDown) _u.lerp(_v.set(0.9, 0.12, 0.3).normalize(), this.sys.capsDown).normalize();
    _q.setFromUnitVectors(_v.set(0, 1, 0), _u); if (dt) G.quaternion.slerp(_q, Math.min(1, dt * 2.5)); else G.quaternion.copy(_q);
    const k = 0.1 + 0.9 * Math.sqrt(open); G.scale.set(k, 0.6 + 0.4 * k, k);
  }

  setInterior(inside) {
    this.inside = !!inside;
    if (this.glass) this.glass.visible = !inside; // the panes are single outer sheets: nothing to see from the seat
    for (const k in this.spr || {}) { const s = this.spr[k]; s.scale.setScalar(s.userData.size * (inside ? 0.25 : 1)); }
  }

  resetDamage() { this.fx?.reset(); this.fanAng = 0; if (this.caps) this.caps.visible = false; }

  dispose() {
    this.scene?.remove(this.root); if (this.caps) this.scene?.remove(this.caps);
    if (this.fx) for (const m of [this.fx.particles?.mesh, this.fx.marks?.mesh]) if (m) this.scene?.remove(m);
    this.cockpit?.disp?.dispose();
    const seen = new Set();
    for (const R of [this.root, this.caps]) R?.traverse((o) => {
      if (o.geometry && !seen.has(o.geometry)) { seen.add(o.geometry); o.geometry.dispose(); }
      for (const m of [].concat(o.material || [])) { if (seen.has(m)) continue; seen.add(m); for (const k in m) if (m[k]?.isTexture && !seen.has(m[k])) { seen.add(m[k]); m[k].dispose(); } m.dispose(); }
    });
  }

  nextSeat() { this.seatIndex = (this.seatIndex + 1) % this.seats.length; const st = this.seats[this.seatIndex]; this.eye.copy(st.eye); return st; }
  pointer(type, raycaster, event) { return this.cockpit?.pointer(type, raycaster, event) || { consumed: false, cursor: '', label: '' }; }
  guide(prefix) { return this.cockpit?.guide(prefix) ?? null; }
}
