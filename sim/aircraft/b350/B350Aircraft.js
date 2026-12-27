// Beechcraft King Air 350 for the civil page: exterior assets/models/b350.glb from the FlightGear "Beechcraft King Air"
// (Emmanuel Baranger, GPL-2.0, tools/gltf/pack_b350.mjs), flight deck and cabin assets/models/b350_pit.glb from the FlightGear
// "KingAir-350" (C-FWES and others, GPL, tools/gltf/pack_b350pit.mjs). Same build as
// C402Aircraft / B58Aircraft (FG animation records -> bones, one skinned mesh per material); own here: gear drives,
// feathering blades and a soft propeller disc by rpm, airstair door (U), lights, repaints.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { A320Aircraft } from '../a320/A320Aircraft.js';
import { fgMatrix } from '../a320/a320Anim.js';
import { glowTexture } from '../livery.js';
import { applyLivery, resolveLivery } from '../liveries.js';
import { canvasTex } from '../materials.js';
import { createJetEffects } from '../jet/jetEffects.js';

const MODEL_URL = new URL('../../../assets/models/b350.glb', import.meta.url).href;
export const B350CREDITS = '3D model (GPL-2.0): Beechcraft King Air 350, modified from the FlightGear Beechcraft King Air by Emmanuel Baranger; flight deck and cabin (GPL-3.0): FlightGear KingAir-350 by SM, D-ECHO, Lesbof, Bomber, it0uchpods, C-FWES and others';
const DEG = Math.PI / 180, HUB = [-5.518, 2.7746, -0.6418], RADIUS = 1.3335;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const approach = (x, t, d) => (x < t ? Math.min(t, x + d) : Math.max(t, x - d));
const HIDE = new THREE.Matrix4().makeScale(0, 0, 0);

// blurred propeller: thin grey haze, denser towards the blade roots, faint light ring at the blade tips
function discTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d'), r = g.createRadialGradient(256, 256, 0, 256, 256, 255);
  for (const [t, col] of [[0, 'rgba(40,42,45,.55)'], [0.16, 'rgba(40,42,45,.5)'], [0.4, 'rgba(48,50,54,.3)'], [0.8, 'rgba(56,58,62,.2)'], [0.93, 'rgba(60,62,66,.17)'], [0.95, 'rgba(205,205,200,.22)'], [0.985, 'rgba(205,205,200,.16)'], [1, 'rgba(200,200,200,0)']]) r.addColorStop(t, col);
  g.fillStyle = r; g.fillRect(0, 0, 512, 512);
  return c;
}

export class B350Aircraft extends A320Aircraft {
  constructor(o = {}) {
    super({ ...o, modelUrl: o.modelUrl || MODEL_URL, livery: 'default' });
    this.livery = resolveLivery('b350', o.livery)?.id || 'default';
    const e = this.eye = this.F(-3.99, -0.428, 0.1); // between the pilot's seat and the yoke of this flight deck
    this.viewPitch = -14 * DEG;
    this.seats = [
      { name: 'Kaptan koltuğu', eye: e.clone() },
      { name: 'Yardımcı pilot koltuğu', eye: new THREE.Vector3(-e.x, e.y, e.z) },
      { name: 'Yolcu koltuğu', eye: this.F(-1.13, -0.41, 0.04) },
    ];
    this.propAng = [0, 0]; this.propRpm = [0, 0];
  }

  async load(progress = () => {}) {
    const T = 'King Air 350 modeli yükleniyor…';
    progress(0.02, T);
    const gltf = await new GLTFLoader().loadAsync(this.modelUrl, (e) => e.total && progress(0.02 + (0.4 * e.loaded) / e.total, T));
    // the FlightGear disc shows four hard wedges: replaced; both translucent materials share the name of the metal parts
    const drop = [];
    gltf.scene.traverse((o) => { if (/^propdisc/.test(o.userData?.obj || '')) drop.push(o); else if (o.isMesh && o.material.transparent) o.material.name = 'b350-glass'; });
    for (const o of drop) o.removeFromParent();
    this._build(gltf);
    if (this.livery !== 'default') await this.setLivery(this.livery);
    this.props = this.objs.map((o) => { const m = /^(helice|bol)([GD])\d?$/.exec(o.name); return m ? { o, blade: m[1] === 'helice', i: m[2] === 'G' ? 0 : 1 } : null; }).filter(Boolean);
    this.propOf = new Map(this.props.map((p) => [p.o, p]));
    const dm = new THREE.MeshStandardMaterial({ name: 'prop', map: canvasTex(discTexture(), this.renderer), transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.9, metalness: 0, envMapIntensity: 0.4 });
    dm.forceSinglePass = true; this.world?.setupMaterial?.(dm); this.discMat = dm;
    this.discs = [-1, 1].map((s) => { const d = new THREE.Mesh(new THREE.CircleGeometry(RADIUS, 48), dm); d.position.copy(this.F(HUB[0], s * HUB[1], HUB[2])); d.renderOrder = 3; d.visible = false; this.root.add(d); return d; });
    this._buildLights();
    const { B350Cockpit } = await import('./b350Cockpit.js');
    this.cockpit = new B350Cockpit({ ac: this, sys: this.sys, fm: this.fm, world: this.world });
    await this.cockpit.load((f, t) => progress(0.45 + f * 0.53, t));
    try { // the two exhaust stacks of each nacelle
      this.fx = this.effects = createJetEffects(this, [this.F(-3.9, -2.77, -0.75).toArray(), this.F(-3.9, 2.77, -0.75).toArray()]);
    } catch (e) { console.warn('B350: effects disabled', e); this.fx = this.effects = null; }
    this.resetDamage();
    this.update(0, null);
    this.setInterior(false);
    progress(1, 'King Air 350 hazır');
    return this;
  }

  async setLivery(id) {
    const e = await applyLivery(this.mats.values(), 'b350', id, this.renderer);
    this.livery = e?.id || 'default';
    return e;
  }

  _material(m) {
    if (m.transparent) {
      this.glass ||= new THREE.MeshStandardMaterial({ name: 'b350-glass', color: 0x0b1114, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.FrontSide });
      this.world?.setupMaterial?.(this.glass);
      return this.glass;
    }
    m.side = THREE.DoubleSide; // (single-sheet doors, flaps and wells)
    Object.assign(m, /paint/.test(m.name || '') ? { roughness: 0.3, metalness: 0 } : { roughness: 0.5, metalness: 0.25 });
    if (m.map) { m.map.anisotropy = 8; m.color.setScalar(1); }
    this.world?.setupMaterial?.(m);
    if (/paint/.test(m.name || '')) { // seen from the cabin the back of the skin is the dark lining around windows and coaming, in the wells primer
      const prev = m.onBeforeCompile, key = m.customProgramCacheKey?.bind(m);
      m.onBeforeCompile = (sh, r) => { prev?.call(m, sh, r); sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\nif (!gl_FrontFacing) diffuseColor.rgb = vec3(0.055, 0.053, 0.05);'); };
      m.customProgramCacheKey = () => (key ? key() : '') + '|b350lining';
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
    const F = (...a) => this.F(...a), W = 0xfff1d8;
    this.spr = {
      navL: sprite(F(-1.75, -8.75, 0.13), 0xff2010, 0.45), navR: sprite(F(-1.75, 8.75, 0.13), 0x20ff40, 0.45), tail: sprite(F(7.12, 0, 2.1), 0xffffff, 0.4),
      strobeL: sprite(F(-1.7, -8.8, 0.13), 0xffffff, 1.8), strobeR: sprite(F(-1.7, 8.8, 0.13), 0xffffff, 1.8), beacon: sprite(F(6.0, 0, 2.32), 0xff2010, 0.9), beaconB: sprite(F(-1.6, 0, -1.12), 0xff2010, 0.8),
      landL: sprite(F(-6.66, -0.09, -1.18), W, 0.55), landR: sprite(F(-6.66, 0.09, -1.18), W, 0.55), taxi: sprite(F(-6.7, 0, -1.36), W, 0.45),
      recogL: sprite(F(-1.95, -8.68, 0.13), W, 0.6), recogR: sprite(F(-1.95, 8.68, 0.13), W, 0.6),
    };
    const spot = (pos, angle, down, dist, dir = -1) => {
      const s = new THREE.SpotLight(0xfff0d8, 0, dist, angle, 0.45, 1.5), t = new THREE.Object3D();
      s.position.copy(pos); t.position.set(pos.x, pos.y - Math.tan(down) * 10, pos.z + dir * 10); R.add(s, t); s.target = t;
      return s;
    };
    this.landingLight = spot(F(-6.75, 0, -1.18), 10 * DEG, 3 * DEG, 900);
    this.taxiLight = spot(F(-6.75, 0, -1.36), 24 * DEG, 6 * DEG, 220);
    this.tailFlood = [-1, 1].map((s) => { const l = new THREE.SpotLight(0xfff0dc, 0, 9, 24 * DEG, 0.7, 1.2), t = new THREE.Object3D(); l.position.copy(this.F(6.2, s * 2.2, 2.05)); t.position.copy(this.F(5.9, 0, 1.1)); R.add(l, t); l.target = t; return l; });
  }

  _updateLights(r) {
    const lt = this.sys?.state?.lights || {}, on = (r?.volts ?? 0) > 10, S = this.spr, t = this.time, out = !this.inside, gear = (this.fm?.gearPos ?? 1) > 0.9;
    this._night = this.world?.isNight ? 1 : 0;
    const k = this._night ? 1 : 0.35, sp = t % 1.2, flash = sp < 0.05 || (sp > 0.12 && sp < 0.17) ? 1 : 0, rot = Math.max(0, Math.sin(t * 5.4)) ** 6;
    for (const n of ['navL', 'navR', 'tail']) this._spr(S[n], on && lt.nav ? 1 : 0, k);
    for (const n of ['strobeL', 'strobeR']) this._spr(S[n], on && lt.strobe ? flash : 0, this._night ? 2.5 : 0.45);
    this._spr(S.beacon, on && lt.beacon ? rot : 0, 2.2); this._spr(S.beaconB, on && lt.beacon ? rot : 0, 2);
    // landing and taxi lights sit on the nose leg: dark with the gear up
    this._spr(S.landL, on && lt.landingL && gear && out ? 1 : 0, 1.3); this._spr(S.landR, on && lt.landingR && gear && out ? 1 : 0, 1.3);
    this._spr(S.taxi, on && lt.taxi && gear && out ? 1 : 0, 1.2);
    for (const n of ['recogL', 'recogR']) this._spr(S[n], on && lt.recog && out ? 1 : 0, 1);
    this.landingLight.intensity = on && gear ? 800 * (+!!lt.landingL + +!!lt.landingR) : 0;
    this.taxiLight.intensity = on && lt.taxi && gear ? 140 + 110 * this._night : 0;
    for (const l of this.tailFlood) l.intensity = on && lt.tail && this._night ? 14 : 0;
  }

  update(dt, readouts) {
    const d0 = this.door, was = this.doorCmd;
    super.update(dt, readouts);
    if (dt) this.door = approach(d0, was, dt / 5);
    if (this.sys) this.sys.doorOpen = this.door > 0.01;
    for (let i = 0; i < 2; i++) this.discs[i].visible = this.propRpm[i] > 450;
    this.discMat.opacity = clamp((Math.max(...this.propRpm) - 450) / 500, 0, 1);
  }

  _props(dt, fm, r) {
    const P = this._P || (this._P = {}), gs = fm?.gearState || [], s = fm?.surf || {}, g = clamp(fm?.gearPos ?? 1, 0, 1);
    for (let i = 0; i < 3; i++) {
      P[`gear/gear[${i}]/position-norm`] = g;
      P[`gear/gear[${i}]/compression-norm`] = gs[i]?.contact ? clamp((gs[i].compression || 0) / 0.22, 0, 1) : 0;
    }
    const ail = clamp(s.aileron || 0, -1, 1), el = clamp(s.elevator || 0, -1, 1), E = this.sys?.eng;
    P['b350/steer-deg'] = g > 0.99 ? clamp((fm?._steer || 0) / DEG, -55, 55) : 0;
    P['surface-positions/left-aileron-pos-norm'] = ail;
    P['surface-positions/right-aileron-pos-norm'] = -ail;
    P['surface-positions/elevator-pos-norm'] = -el;
    P['surface-positions/rudder-pos-norm'] = -clamp(s.rudder || 0, -1, 1);
    P['surface-positions/flap-pos-norm'] = clamp(fm?.flap || 0, 0, 1) * (35 / 40); // (the model turns 40 degrees)
    const d = this.door; P['b350/door'] = d * d * (3 - 2 * d) * 0.93; // airstair: rests just above the ground
    for (let i = 0; i < 2; i++) {
      P[`b350/feather${i}`] = E?.[i]?.feather || 0;
      this.propRpm[i] = r?.rpmEach?.[i] ?? fm?.propRpm?.[i] ?? 0;
      if (dt) this.propAng[i] = (this.propAng[i] + Math.min(this.propRpm[i], 700) * 6 * dt) % 360;
    }
    return P;
  }

  _animate(dt, fm, r) {
    const P = (this._P2 = this._props(dt, fm, r)), get = (p) => P[p] ?? 0, gs = fm?.gearState || [];
    if (dt) for (let i = 0; i < 3; i++) this.wheelAng[i] = (this.wheelAng[i] + ((gs[i]?.omega || 0) * dt) / DEG) % 360;
    for (const o of this.objs) {
      const p = this.propOf?.get(o);
      if (p?.blade && this.propRpm[p.i] > 650) o.bone.matrix.copy(HIDE);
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
    if (this.glass) this.glass.opacity = inside ? 0.05 : 0.3;
    for (const k in this.spr) { const s = this.spr[k]; s.scale.setScalar(s.userData.size * (inside ? 0.25 : 1)); }
  }

  toggleCargoDoor() {
    const fm = this.fm, v = Math.hypot(fm?.vel?.[0] || 0, fm?.vel?.[2] || 0);
    if (!this.doorCmd && (!(fm?.onGround ?? true) || v > 0.5)) return 'Merdivenli kapı yalnız yerde, dururken açılır';
    if (!this.doorCmd && (this.propRpm[0] > 60)) return 'Merdivenli kapı: önce sol motoru durdur (pervane dönüyor)';
    this.doorCmd = this.doorCmd ? 0 : 1;
    return this.doorCmd ? 'Merdivenli kapı AÇILIYOR' : 'Merdivenli kapı KAPANIYOR';
  }
}
