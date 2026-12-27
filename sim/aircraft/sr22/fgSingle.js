// Shared body of the FlightGear light singles (Cirrus SR22, Piper PA-18): A320Aircraft's build (FG animation records -> bones,
// one skinned mesh per material) with a piston propeller (blades / blur / disc by rpm), glass, lamps and door handling.
// A subclass gives: cfg { url, name, glass, paint, lamps, spots, exhaust, spin, wheels } and _props(dt, fm, r).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { A320Aircraft } from '../a320/A320Aircraft.js';
import { fgMatrix } from '../a320/a320Anim.js';
import { glowTexture } from '../livery.js';
import { canvasTex } from '../materials.js';
import { createJetEffects } from '../jet/jetEffects.js';

export const DEG = Math.PI / 180;
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const approach = (x, t, d) => (x < t ? Math.min(t, x + d) : Math.max(t, x - d));
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const HIDE = new THREE.Matrix4().makeScale(0, 0, 0);

export class FGSingleAircraft extends A320Aircraft {
  constructor(o, cfg) {
    super({ ...o, modelUrl: cfg.url, livery: 'default' });
    this.cfg = cfg; this.propAng = 0; this.propRpm = 0;
  }

  async load(progress = () => {}) {
    const c = this.cfg, t0 = `${c.name} modeli yükleniyor…`;
    progress(0.02, t0);
    const gltf = await new GLTFLoader().loadAsync(this.modelUrl, (e) => e.total && progress(0.02 + (0.5 * e.loaded) / e.total, t0));
    this._prepare(gltf.scene);
    this._build(gltf);
    for (const m of this.skinned.concat(this.model.children.filter((o) => o.isMesh && !o.isSkinnedMesh))) if (/glass|propblend/.test(m.material.name)) { m.castShadow = false; m.renderOrder = 5; }
    if (c.darkSkin) this._innerSkin();
    this.wheelOfObj = new Map(this.objs.map((o) => [o, c.wheels[o.name]]).filter((q) => q[1] !== undefined));
    this.propObj = new Map(this.objs.map((o) => [o, c.prop[o.name]]).filter((q) => q[1]));
    this._buildLights();
    this.cockpit = await this._makeCockpit();
    await this.cockpit.load((f, t) => progress(0.55 + f * 0.43, t));
    try { this.fx = this.effects = createJetEffects(this, [this.F(...c.exhaust).toArray()]); } catch (e) { console.warn(c.name + ': effects disabled', e); this.fx = this.effects = null; }
    this.resetDamage();
    this.update(0, null);
    this.setInterior(false);
    progress(1, `${c.name} hazır`);
    return this;
  }

  // the source uses one alpha texture for windows, blade blur and paint: split the see-through parts by object
  _prepare(src) {
    const own = new Map(), c = this.cfg;
    const pick = (m, k) => { const key = m.uuid + k; if (!own.has(key)) { const q = m.clone(); q.name = k; own.set(key, q); } return own.get(key); };
    src.traverse((o) => {
      if (!o.isMesh) return;
      const n = [o.userData.obj, o.name, o.parent?.userData?.obj, o.parent?.name].filter(Boolean).join('|');
      if (c.glassRe.test(n)) o.material = pick(o.material, 'glass');
      else if (/propblur|propdisc/i.test(n)) o.material = pick(o.material, 'propblend');
      else if (o.material.transparent) o.material = pick(o.material, (o.material.name || 'm') + '-alpha');
    });
  }

  // a cabin with its own lining: seen from the seats the bare inside of the outer skin would shine white through every
  // seam of doors and windows. From within it is drawn black instead (like the rubber seals), from outside nothing changes
  _innerSkin() {
    const dark = new THREE.MeshBasicMaterial({ color: 0x0c0c0d, side: THREE.BackSide }), all = this.skinned.concat(this.model.children.filter((o) => o.isMesh && !o.isSkinnedMesh)).filter((o) => !o.material.transparent && o.material.side === THREE.DoubleSide);
    this.innerSkin = all.map((o) => {
      const q = o.isSkinnedMesh ? new THREE.SkinnedMesh(o.geometry, dark) : new THREE.Mesh(o.geometry, dark); if (o.isSkinnedMesh) { q.bind(o.skeleton, o.bindMatrix); q.frustumCulled = false; }
      q.name = 'inner-skin'; q.matrixAutoUpdate = false; q.matrix.copy(o.matrix); q.visible = false; o.parent.add(q); o.material.shadowSide ??= THREE.DoubleSide; return q;
    });
    this.outerSkin = [...new Set(all.map((o) => o.material))];
  }

  _material(m) {
    const n = m.name || '', own = this.cfg.look?.(m, n);
    if (n === 'glass') {
      this.glass ||= new THREE.MeshStandardMaterial({ name: 'glass', color: this.cfg.glassColor ?? 0x0c1418, roughness: 0.04, metalness: 0, transparent: true, opacity: this.cfg.glassOut, depthWrite: false, side: THREE.FrontSide });
      this.world?.setupMaterial?.(this.glass);
      return this.glass;
    }
    if (n === 'propblend') Object.assign(m, { side: THREE.DoubleSide, transparent: true, depthWrite: false, roughness: 0.8, metalness: 0 });
    else if (!own) { m.side = THREE.DoubleSide; Object.assign(m, { roughness: 0.34, metalness: 0 }); if (/-alpha$/.test(n)) Object.assign(m, { transparent: false, alphaTest: 0.5 }); }
    if (m.map) { m.map.anisotropy = 8; m.color.setScalar(1); }
    this.world?.setupMaterial?.(m);
    return m;
  }

  _buildLights() {
    const glow = canvasTex(glowTexture(128), this.renderer), R = this.root, c = this.cfg;
    this.spr = {};
    for (const [k, [p, color, size]] of Object.entries(c.lamps)) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      s.position.copy(this.F(...p)); s.scale.setScalar(size); Object.assign(s.userData, { size, color: new THREE.Color(color) }); s.renderOrder = 10; s.visible = false; R.add(s); this.spr[k] = s;
    }
    const spot = (p, angle, down, dist) => { const s = new THREE.SpotLight(0xfff0d8, 0, dist, angle * DEG, 0.45, 1.5), t = new THREE.Object3D(), q = this.F(...p); s.position.copy(q); t.position.set(q.x, q.y - Math.tan(down * DEG) * 10, q.z - 10); R.add(s, t); s.target = t; return s; };
    this.landingLight = spot(...c.spots.land); this.taxiLight = spot(...c.spots.taxi);
  }

  _updateLights(r) {
    const lt = this.sys?.state?.lights || {}, on = (r?.volts ?? 0) > 9, t = this.time, out = !this.inside;
    this._night = this.world?.isNight ? 1 : 0;
    const k = this._night ? 1 : 0.35, sp = t % 1.2, flash = sp < 0.05 || (sp > 0.12 && sp < 0.17) ? 1 : 0;
    for (const n in this.spr) {
      const s = this.spr[n];
      if (/^nav|^tail/.test(n)) this._spr(s, on && lt.nav ? 1 : 0, k);
      else if (/^strobe/.test(n)) this._spr(s, on && lt.strobe ? flash : 0, this._night ? 2.5 : 0.4);
      else if (/^beacon/.test(n)) this._spr(s, on && lt.beacon ? Math.max(0, Math.sin(t * 5.6)) ** 6 : 0, 2.2);
      else this._spr(s, on && out && (lt.landing || lt.taxi) ? 1 : 0, lt.landing ? 1.3 : 0.9);
    }
    this.landingLight.intensity = on && lt.landing ? 3200 : 0; this.taxiLight.intensity = on && lt.taxi ? 90 + 700 * this._night : 0;
  }

  _animate(dt, fm, r) {
    this.propRpm = r?.rpm ?? fm?.rpm ?? 0;
    if (dt) this.propAng = (this.propAng + this.propRpm * 6 * dt) % 360;
    const P = (this._P2 = this._props(dt, fm, r)), get = (p) => P[p] ?? 0, gs = fm?.gearState || [], n = this.propRpm;
    if (dt) for (let i = 0; i < 3; i++) this.wheelAng[i] = (this.wheelAng[i] + ((gs[i]?.omega || 0) * dt) / DEG) % 360;
    const dn = this.inside ? 700 : 1300; this._evenDisc(fm, n); if (this.seatDisc) this.seatDisc.visible = n > dn;
    for (const o of this.objs) {
      const p = this.propObj?.get(o), w = this.wheelOfObj?.get(o);
      if (this.seatDisc && n > dn && (p === 'blades' || p === 'blur' || p === 'disc')) o.bone.matrix.copy(HIDE);
      else if (p === 'blades' ? n > 900 : p === 'blur' ? n < 420 || n > 1500 : p === 'disc' ? n < 1100 : false) o.bone.matrix.copy(HIDE);
      else { fgMatrix(o.recs, get, o.st, dt, this._M, p ? () => this.propAng * (this.cfg.spinDir || 1) : w !== undefined ? () => this.wheelAng[w] : null, null); o.bone.matrix.copy(this._M); }
      o.bone.matrixWorldNeedsUpdate = true;
    }
  }

  // at speed the source's painted blur sectors read as solid wedges turning at the frame rate: a plain even disc instead
  _evenDisc(fm, n) {
    const h = fm?.spec?.propHub, R = (fm?.spec?.propDiameter || 0) / 2; if (!h || !R) return;
    if (!this.seatDisc) {
      const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'), q = g.createRadialGradient(128, 128, 0, 128, 128, 127);
      q.addColorStop(0, 'rgba(30,31,33,.5)'); q.addColorStop(0.25, 'rgba(34,35,37,.26)'); q.addColorStop(0.8, 'rgba(38,39,41,.12)'); q.addColorStop(0.94, 'rgba(60,60,58,.09)'); q.addColorStop(1, 'rgba(60,60,58,0)'); g.fillStyle = q; g.fillRect(0, 0, 256, 256);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
      this.seatDisc = new THREE.Mesh(new THREE.CircleGeometry(R, 48), new THREE.MeshStandardMaterial({ map: t, transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 1, envMapIntensity: 0.4 }));
      this.seatDisc.position.set(h[0], h[1], h[2]); this.root.add(this.seatDisc);
    }
    this.seatDisc.material.opacity = clamp((n - 500) / 700, 0, 1) * (this.inside ? 0.8 : 1.7);
  }

  setInterior(inside) {
    this.inside = !!inside;
    if (this.innerSkin) { for (const o of this.innerSkin) o.visible = this.inside; for (const m of this.outerSkin) m.side = inside ? THREE.FrontSide : THREE.DoubleSide; }
    if (this.glass) this.glass.opacity = inside ? 0.05 : this.cfg.glassOut;
    for (const k in this.spr) { const s = this.spr[k]; s.scale.setScalar(s.userData.size * (inside ? 0.25 : 1)); }
  }

  update(dt, readouts) {
    const d0 = this.door;
    super.update(dt, readouts);
    if (dt) this.door = approach(d0, this.doorCmd, dt / 2.5);
  }

  toggleCargoDoor() {
    const fm = this.fm, v = Math.hypot(fm?.vel?.[0] || 0, fm?.vel?.[2] || 0), N = this.cfg.doorName || 'Kapılar';
    if (!this.doorCmd && (!(fm?.onGround ?? true) || v > 0.5)) return `${N} yalnız yerde, dururken açılır`;
    this.doorCmd = this.doorCmd ? 0 : 1;
    return this.doorCmd ? `${N} AÇILIYOR` : `${N} KAPANIYOR`;
  }

  dispose() { this.cockpit?.disp?.dispose?.(); super.dispose(); }
}
