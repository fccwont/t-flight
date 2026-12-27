// Cessna 402C for the civil page: exterior assets/models/c402.glb, made from the FlightGear Cessna 421 Golden Eagle (Emmanuel
// Baranger "helijah", GPL-2.0-or-later) by tools/gltf/pack_c402.mjs, cabin assets/models/c402_pit.glb, made from the FlightGear
// Cessna 310 (magnetic-eagle, GPL-3.0) and the 421's radios by tools/gltf/pack_c402pit.mjs.
// Same build as A320Aircraft (FG animation records -> bones, one skinned mesh per material); what is own here: the
// property feed (gear, oleos, surfaces, flaps, propellers), blades / blurred disc by rpm, lights, cabin door (U).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { A320Aircraft } from '../a320/A320Aircraft.js';
import { fgMatrix } from '../a320/a320Anim.js';
import { glowTexture } from '../livery.js';
import { canvasTex } from '../materials.js';
import { createJetEffects } from '../jet/jetEffects.js';

const MODEL_URL = new URL('../../../assets/models/c402.glb', import.meta.url).href;
export const C402CREDITS = '3D model (GPL-2.0-or-later): Cessna 402C, modified from the FlightGear Cessna 421 Golden Eagle by Emmanuel Baranger (helijah) · cockpit and cabin (GPL-3.0): modified from the FlightGear Cessna 310 by magnetic-eagle (TheFGFSEagle), ysopflying, chad3006 and contributors, radios and gyros from the Cessna 421';
const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const approach = (x, t, d) => (x < t ? Math.min(t, x + d) : Math.max(t, x - d));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const HIDE = new THREE.Matrix4().makeScale(0, 0, 0);

export class C402Aircraft extends A320Aircraft {
  constructor(o = {}) {
    super({ ...o, modelUrl: o.modelUrl || MODEL_URL, livery: 'default' });
    const e = this.eye.copy(this.F(-1.8, -0.36, 0.18)); // F(aft, right, up), eyes over the front seats of the new cabin
    this.viewPitch = -12 * DEG;
    const cab = this.F(-1.06, 0.36, 0.12), aft = this.F(0.72, -0.34, 0.1);
    this.seats = [
      { name: 'Kaptan koltuğu', eye: e.clone() },
      { name: 'Yardımcı pilot koltuğu', eye: new THREE.Vector3(-e.x, e.y, e.z) },
      { name: 'Ön yolcu koltuğu', eye: cab },
      { name: 'Arka yolcu koltuğu (kapı yanı)', eye: aft },
    ];
    this.propAng = [0, 0]; this.propRpm = [0, 0];
  }

  async load(progress = () => {}) {
    progress(0.02, 'Cessna 402 modeli yükleniyor…');
    const gltf = await new GLTFLoader().loadAsync(this.modelUrl, (e) => e.total && progress(0.02 + (0.5 * e.loaded) / e.total, 'Cessna 402 modeli yükleniyor…'));
    // (three materials share the FG name "parts": tyres and struts, window glass, propeller blur; _build merges by name)
    gltf.scene.traverse((o) => { const m = o.material; if (m?.transparent && !/_blend/.test(m.name)) m.name += m.opacity < 0.2 ? '_blendglass' : '_blendprop'; });
    this._build(gltf);
    this.props = this.objs.map((o) => { const m = /^(helice|bol|propblur|propdisc)([GD])$/.exec(o.name); return m ? { o, kind: m[1], i: m[2] === 'G' ? 0 : 1 } : null; }).filter(Boolean);
    this.propOf = new Map(this.props.map((p) => [p.o, p]));
    this._buildLights();
    const { C402Cockpit } = await import('./c402Cockpit.js');
    this.cockpit = new C402Cockpit({ ac: this, sys: this.sys, fm: this.fm, world: this.world });
    await this.cockpit.load((f, t) => progress(0.55 + f * 0.43, t));
    try {
      this.fx = this.effects = createJetEffects(this, [this.F(-1.6, -2.6, -1.05).toArray(), this.F(-1.6, 2.6, -1.05).toArray()]);
    } catch (e) { console.warn('C402: effects disabled', e); this.fx = this.effects = null; }
    this.resetDamage();
    this.update(0, null);
    this.setInterior(false);
    progress(1, 'Cessna 402 hazır');
    return this;
  }

  _material(m) {
    const n = m.name || '';
    if (m.transparent && m.opacity < 0.2) { // cabin glazing
      this.glass ||= new THREE.MeshStandardMaterial({ name: 'c402-glass', color: 0x0c1418, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.FrontSide });
      this.world?.setupMaterial?.(this.glass);
      return this.glass;
    }
    if (m.transparent) { // turning propeller
      Object.assign(m, { side: THREE.DoubleSide, depthWrite: false, roughness: 0.8, metalness: 0 });
      this.discMat = m; m.opacity = 0.2;
    } else {
      m.side = THREE.DoubleSide; // (single-sheet doors, flaps and wells)
      if (/paint/.test(n)) Object.assign(m, { roughness: 0.32, metalness: 0 });
      else Object.assign(m, { roughness: 0.55, metalness: 0.2 });
    }
    if (m.map) { m.map.anisotropy = 8; if (!m.transparent) m.color.setScalar(1); }
    this.world?.setupMaterial?.(m);
    if (/paint/.test(n) && !m.transparent) { // inner side of the skin (wheel wells, hairline joints of the cabin lining): dark primer, not white paint
      const prev = m.onBeforeCompile, key = m.customProgramCacheKey.bind(m);
      m.onBeforeCompile = (sh, r) => { prev.call(m, sh, r); sh.fragmentShader = sh.fragmentShader.replace('#include <alphatest_fragment>', '#include <alphatest_fragment>\nif (!gl_FrontFacing) diffuseColor.rgb = vec3(0.05, 0.05, 0.045);'); };
      m.customProgramCacheKey = () => key() + '|c402skin';
    }
    return m;
  }

  _buildLights() {
    const glow = canvasTex(glowTexture(128), this.renderer), R = this.root;
    const sprite = (pos, color, size) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      s.position.copy(pos); s.scale.setScalar(size);
      Object.assign(s.userData, { size, color: new THREE.Color(color) });
      s.renderOrder = 10; s.visible = false; R.add(s);
      return s;
    };
    const F = (...a) => this.F(...a);
    this.spr = {
      navL: sprite(F(-1.42, -6.7, -0.6), 0xff2010, 0.45), navR: sprite(F(-1.42, 6.7, -0.6), 0x20ff40, 0.45), tail: sprite(F(5.5, 0, -0.08), 0xffffff, 0.4),
      strobeL: sprite(F(-1.3, -6.74, -0.6), 0xffffff, 1.6), strobeR: sprite(F(-1.3, 6.74, -0.6), 0xffffff, 1.6), beacon: sprite(F(5.25, 0, 1.9), 0xff2010, 0.9),
      landL: sprite(F(-1.72, -4.2, -0.9), 0xfff1d8, 0.7), landR: sprite(F(-1.72, 4.2, -0.9), 0xfff1d8, 0.7), taxi: sprite(F(-4.52, 0, -1.12), 0xfff1d8, 0.5),
    };
    const spot = (pos, angle, down, dist) => {
      const s = new THREE.SpotLight(0xfff0d8, 0, dist, angle, 0.45, 1.5), t = new THREE.Object3D();
      s.position.copy(pos); t.position.set(pos.x, pos.y - Math.tan(down) * 10, pos.z - 10); R.add(s, t); s.target = t;
      return s;
    };
    this.landingLight = spot(F(-1.8, 0, -0.95), 13 * DEG, 4 * DEG, 700);
    this.taxiLight = spot(F(-4.6, 0, -1.15), 28 * DEG, 8 * DEG, 200);
  }

  _updateLights(r) {
    const lt = this.sys?.state?.lights || {}, on = (r?.volts ?? 0) > 10, S = this.spr, t = this.time, out = !this.inside, gear = (this.fm?.gearPos ?? 1) > 0.9;
    this._night = this.world?.isNight ? 1 : 0;
    const k = this._night ? 1 : 0.35, sp = t % 1.25, flash = sp < 0.05 || (sp > 0.12 && sp < 0.17) ? 1 : 0;
    for (const n of ['navL', 'navR', 'tail']) this._spr(S[n], on && lt.nav ? 1 : 0, k);
    for (const n of ['strobeL', 'strobeR']) this._spr(S[n], on && lt.strobe ? flash : 0, this._night ? 2.5 : 0.45);
    this._spr(S.beacon, on && lt.beacon ? Math.max(0, Math.sin(t * 5.6)) ** 6 : 0, 2.2);
    for (const n of ['landL', 'landR']) this._spr(S[n], on && lt.landing && out ? 1 : 0, 1.3);
    this._spr(S.taxi, on && lt.taxi && gear && out ? 1 : 0, 1.2);
    this.landingLight.intensity = on && lt.landing ? 3800 : 0;
    this.taxiLight.intensity = on && lt.taxi && gear ? 90 + 810 * this._night : 0;
  }

  _props(dt, fm, r) {
    const P = this._P || (this._P = {}), gs = fm?.gearState || [], s = fm?.surf || {}, g = clamp(fm?.gearPos ?? 1, 0, 1);
    for (let i = 0; i < 3; i++) {
      P[`gear/gear[${i}]/position-norm`] = g;
      P[`gear/gear[${i}]/compression-norm`] = gs[i]?.contact ? clamp((gs[i].compression || 0) / 0.11, 0, 1.6) : 0;
    }
    const ail = clamp(s.aileron || 0, -1, 1), el = clamp(s.elevator || 0, -1, 1);
    P['c402/steer-deg-norm'] = g > 0.99 ? clamp((fm?._steer || 0) / DEG, -40, 40) : 0;
    P['surface-positions/left-aileron-pos-norm'] = ail * 0.75;
    P['surface-positions/right-aileron-pos-norm'] = -ail * 0.75;
    P['surface-positions/elevator-pos-norm'] = -el * (el > 0 ? 1.6 : 1);
    P['surface-positions/rudder-pos-norm'] = clamp(s.rudder || 0, -1, 1) * 1.7;
    P['surface-positions/flap-pos-norm'] = (clamp(fm?.flap || 0, 0, 1) * 45) / 60;
    P['c402/door-norm'] = smooth(0, 1, this.door);
    for (let i = 0; i < 2; i++) {
      this.propRpm[i] = r?.rpmEach?.[i] ?? fm?.propRpm?.[i] ?? 0;
      if (dt) this.propAng[i] = (this.propAng[i] + this.propRpm[i] * 6 * dt) % 360;
    }
    return P;
  }

  _animate(dt, fm, r) {
    const P = (this._P2 = this._props(dt, fm, r)), get = (p) => P[p] ?? 0, gs = fm?.gearState || [];
    if (dt) for (let i = 0; i < 3; i++) this.wheelAng[i] = (this.wheelAng[i] + ((gs[i]?.omega || 0) * dt) / DEG) % 360;
    for (const o of this.objs) {
      const p = this.propOf?.get(o);
      let hide = false;
      if (p) {
        const n = this.propRpm[p.i];
        hide = p.kind === 'helice' ? n > 900 : p.kind === 'propblur' ? n < 420 || n > 1500 : p.kind === 'propdisc' ? n < 1100 : false;
      }
      if (hide) o.bone.matrix.copy(HIDE);
      else {
        const w = o.name === 'roueA' ? 0 : o.name === 'roueG' ? 1 : o.name === 'roueD' ? 2 : -1;
        fgMatrix(o.recs, get, o.st, dt, this._M, p ? () => this.propAng[p.i] : w >= 0 ? () => this.wheelAng[w] : null, null);
        o.bone.matrix.copy(this._M);
      }
      o.bone.matrixWorldNeedsUpdate = true;
    }
  }

  setInterior(inside) {
    this.inside = !!inside;
    if (this.glass) this.glass.opacity = inside ? 0.05 : 0.22;
    for (const k in this.spr) { const s = this.spr[k]; s.scale.setScalar(s.userData.size * (inside ? 0.25 : 1)); }
  }

  update(dt, readouts) {
    const d0 = this.door, was = this.doorCmd;
    super.update(dt, readouts);
    if (dt) this.door = approach(d0, was, dt / 3.5);
  }

  toggleCargoDoor() {
    const fm = this.fm, v = Math.hypot(fm?.vel?.[0] || 0, fm?.vel?.[2] || 0);
    if (!this.doorCmd && (!(fm?.onGround ?? true) || v > 0.5)) return 'Kabin kapısı yalnız yerde, dururken açılır';
    this.doorCmd = this.doorCmd ? 0 : 1;
    return this.doorCmd ? 'Kabin kapısı AÇILIYOR' : 'Kabin kapısı KAPANIYOR';
  }
}
