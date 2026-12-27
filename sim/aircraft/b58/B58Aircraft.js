// Beechcraft Baron 58 for the civil page: exterior assets/models/b58.glb + cabin assets/models/b58_pit.glb, both made
// from the FlightGear B58-Baron (Adrian Fernandez Gomez, GPL-2.0) by tools/gltf/pack_b58.mjs. Same build as C402Aircraft
// (FG animation records -> bones, one skinned mesh per material); own here: gear drives, feathering blades / blurred
// disc by rpm, cowl flaps, lights. The FG model has no separate door part: no door on key U.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { A320Aircraft } from '../a320/A320Aircraft.js';
import { fgMatrix } from '../a320/a320Anim.js';
import { glowTexture } from '../livery.js';
import { canvasTex } from '../materials.js';
import { createJetEffects } from '../jet/jetEffects.js';

const MODEL_URL = new URL('../../../assets/models/b58.glb', import.meta.url).href;
export const B58CREDITS = '3D model (GPL-2.0): Beechcraft Baron 58, modified from the FlightGear B58-Baron by Adrian Fernandez Gomez';
const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const approach = (x, t, d) => (x < t ? Math.min(t, x + d) : Math.max(t, x - d));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const HIDE = new THREE.Matrix4().makeScale(0, 0, 0);

export class B58Aircraft extends A320Aircraft {
  constructor(o = {}) {
    super({ ...o, modelUrl: o.modelUrl || MODEL_URL, livery: 'default' });
    const e = this.eye;
    this.viewPitch = -10 * DEG;
    this.seats = [
      { name: 'Kaptan koltuğu', eye: e.clone() },
      { name: 'Yardımcı pilot koltuğu', eye: new THREE.Vector3(-e.x, e.y, e.z) },
      { name: 'Yolcu koltuğu', eye: this.F(4.95, -0.22, 0.52) },
    ];
    this.propAng = [0, 0]; this.propRpm = [0, 0];
  }

  async load(progress = () => {}) {
    progress(0.02, 'Baron 58 modeli yükleniyor…');
    const gltf = await new GLTFLoader().loadAsync(this.modelUrl, (e) => e.total && progress(0.02 + (0.5 * e.loaded) / e.total, 'Baron 58 modeli yükleniyor…'));
    this._build(gltf);
    this.props = this.objs.map((o) => { const m = /^([LR])_(Prop\d|cone|prop)_(slow|fast_O)$/.exec(o.name); return m ? { o, kind: m[3] === 'fast_O' ? 'disc' : m[2] === 'cone' ? 'cone' : 'blade', i: m[1] === 'L' ? 0 : 1 } : null; }).filter(Boolean);
    this.propOf = new Map(this.props.map((p) => [p.o, p]));
    this._buildLights();
    const { B58Cockpit } = await import('./b58Cockpit.js');
    this.cockpit = new B58Cockpit({ ac: this, sys: this.sys, fm: this.fm, world: this.world });
    await this.cockpit.load((f, t) => progress(0.55 + f * 0.43, t));
    try {
      this.fx = this.effects = createJetEffects(this, [this.F(3.0, -1.75, -0.4).toArray(), this.F(3.0, 1.75, -0.4).toArray()]);
    } catch (e) { console.warn('B58: effects disabled', e); this.fx = this.effects = null; }
    this.resetDamage();
    this.update(0, null);
    this.setInterior(false);
    progress(1, 'Baron 58 hazır');
    return this;
  }

  _material(m) {
    const n = m.name || '';
    if (m.transparent) { // cabin glazing
      this.glass ||= new THREE.MeshStandardMaterial({ name: 'b58-glass', color: 0x0c1418, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.FrontSide });
      this.world?.setupMaterial?.(this.glass);
      return this.glass;
    }
    if (n === 'prop') { // turning propeller: the soft alpha of prop.png (max 0.35)
      m.alphaTest = 0; m.transparent = true; m.forceSinglePass = true;
      Object.assign(m, { side: THREE.DoubleSide, depthWrite: false, roughness: 0.9, metalness: 0, opacity: 2, envMapIntensity: 0.4 });
      m.color.setScalar(0.3);
      this.discMat = m;
    } else {
      m.side = THREE.DoubleSide; // (single-sheet doors, flaps and wells)
      if (/paint|tail/.test(n)) Object.assign(m, { roughness: 0.32, metalness: 0 });
      else Object.assign(m, { roughness: 0.55, metalness: 0.2 });
    }
    if (m.map) { m.map.anisotropy = 8; if (!m.transparent) m.color.setScalar(1); }
    this.world?.setupMaterial?.(m);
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
      navL: sprite(F(2.86, -5.79, 0.315), 0xff2010, 0.4), navR: sprite(F(2.86, 5.79, 0.315), 0x20ff40, 0.4), tail: sprite(F(9.2, 0, 0.55), 0xffffff, 0.35),
      strobeL: sprite(F(2.95, -5.8, 0.315), 0xffffff, 1.5), strobeR: sprite(F(2.95, 5.8, 0.315), 0xffffff, 1.5), beacon: sprite(F(8.27, 0, 1.96), 0xff2010, 0.8), beaconB: sprite(F(3.41, 0, -0.47), 0xff2010, 0.7),
      landL: sprite(F(1.35, -1.85, -0.1), 0xfff1d8, 0.55), landR: sprite(F(1.35, 1.85, -0.1), 0xfff1d8, 0.55), taxi: sprite(F(0.72, 0, -0.5), 0xfff1d8, 0.45),
    };
    const spot = (pos, angle, down, dist) => {
      const s = new THREE.SpotLight(0xfff0d8, 0, dist, angle, 0.45, 1.5), t = new THREE.Object3D();
      s.position.copy(pos); t.position.set(pos.x, pos.y - Math.tan(down) * 10, pos.z - 10); R.add(s, t); s.target = t;
      return s;
    };
    this.landingLight = spot(F(1.2, 0, -0.15), 10 * DEG, 3 * DEG, 700);
    this.taxiLight = spot(F(0.6, 0, -0.5), 24 * DEG, 6 * DEG, 200);
  }

  _updateLights(r) {
    const lt = this.sys?.state?.lights || {}, on = (r?.volts ?? 0) > 10, S = this.spr, t = this.time, out = !this.inside, gear = (this.fm?.gearPos ?? 1) > 0.9;
    this._night = this.world?.isNight ? 1 : 0;
    const k = this._night ? 1 : 0.35, sp = t % 1.25, flash = sp < 0.05 || (sp > 0.12 && sp < 0.17) ? 1 : 0;
    for (const n of ['navL', 'navR', 'tail']) this._spr(S[n], on && lt.nav ? 1 : 0, k);
    for (const n of ['strobeL', 'strobeR']) this._spr(S[n], on && lt.strobe ? flash : 0, this._night ? 2.5 : 0.45);
    this._spr(S.beacon, on && lt.beacon ? Math.max(0, Math.sin(t * 5.6)) ** 6 : 0, 2.2);
    this._spr(S.beaconB, on && lt.beacon ? Math.max(0, Math.sin(t * 5.6)) ** 6 : 0, 2);
    this._spr(S.landL, on && lt.landingL && out ? 1 : 0, 1.3); this._spr(S.landR, on && lt.landingR && out ? 1 : 0, 1.3);
    this._spr(S.taxi, on && lt.taxi && gear && out ? 1 : 0, 1.2);
    this.landingLight.intensity = on ? 600 * (+!!lt.landingL + +!!lt.landingR) : 0;
    this.taxiLight.intensity = on && lt.taxi && gear ? 110 + 90 * this._night : 0;
  }

  _props(dt, fm, r) {
    const P = this._P || (this._P = {}), gs = fm?.gearState || [], s = fm?.surf || {}, g = clamp(fm?.gearPos ?? 1, 0, 1);
    for (let i = 0; i < 3; i++) {
      P[`gear/gear[${i}]/position-norm`] = g;
      P[`gear/gear[${i}]/compression-norm`] = gs[i]?.contact ? clamp((gs[i].compression || 0) / 0.15, 0, 1) : 0;
    }
    const ail = clamp(s.aileron || 0, -1, 1), el = clamp(s.elevator || 0, -1, 1), cw = this.sys?.cowlPos || [1, 1], E = this.sys?.eng;
    P['b58/steer-norm'] = g > 0.99 ? clamp((fm?._steer || 0) / DEG / -15, -1.6, 1.6) : 0;
    P['surface-positions/left-aileron-pos-norm'] = ail;
    P['surface-positions/right-aileron-pos-norm'] = -ail;
    P['surface-positions/elevator-pos-norm'] = -el;
    P['surface-positions/rudder-pos-norm'] = clamp(s.rudder || 0, -1, 1);
    P['surface-positions/flap-pos-norm'] = clamp(fm?.flap || 0, 0, 1);
    for (let i = 0; i < 2; i++) { P[`b58/cowl${i}`] = cw[i]; P[`b58/feather${i}`] = E?.[i]?.feather || 0; }
    for (let i = 0; i < 2; i++) {
      this.propRpm[i] = r?.rpmEach?.[i] ?? fm?.propRpm?.[i] ?? 0;
      if (dt) this.propAng[i] = (this.propAng[i] + Math.min(this.propRpm[i], this.propRpm[i] > 700 ? 190 : 700) * 6 * dt) % 360; // (blurred disc: slow apparent drift)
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
        hide = p.kind === 'blade' ? n > 700 : p.kind === 'disc' ? n < 500 : false;
      }
      if (hide) o.bone.matrix.copy(HIDE);
      else {
        const w = /^nose_wheel\d$/.test(o.name) ? 0 : /^left_wheel\d$/.test(o.name) ? 1 : /^right_wheel\d$/.test(o.name) ? 2 : -1;
        fgMatrix(o.recs, get, o.st, dt, this._M, p ? () => -this.propAng[p.i] : w >= 0 ? () => this.wheelAng[w] : null, null);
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

  toggleCargoDoor() { return 'Baron 58 modelinde açılan kapı yok'; }
}
