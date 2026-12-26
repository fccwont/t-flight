// Crash / landing effects for the Learjet: the C172 CrashEffects machinery (fm.events / fm.contacts →
// tyre smoke, skid marks, sparks, dust, splashes, debris fragments) reused as is, without the C172-specific
// DamageVisuals (procedural skin dents / prop bending): those calls go to a no-op stub. Engine smoke / fire
// come out of the two tail-mounted engines instead of a cowling.
import * as THREE from 'three';
import { CrashEffects } from '../effects.js';
import { Particles, PT } from '../particles.js';
import { SkidMarks } from '../skidmarks.js';
import { Debris } from '../debris.js';

const DMG_STUB = {
  _deformDirty: false, glassBroken: null,
  addSphere() {}, setGlobal() {}, setGlass() {}, bendProp() {}, reset() {}, applyDeform() {},
};
const _UP = new THREE.Vector3(0, 1, 0);
const _e = new THREE.Vector3();
const ZERO3 = [0, 0, 0];
const rnd = (a, b) => a + Math.random() * (b - a);

// ac: JetAircraft (root, scene, world, fm, Q, ext = { parts: {} }); exhausts: body-frame exhaust points
export function createJetEffects(ac, exhausts) {
  const fx = Object.create(CrashEffects.prototype);
  const Q = ac.Q, setup = (m) => ac.world?.setupMaterial?.(m);
  const k = Q.low ? 0.25 : Q.hi ? 1.6 : 1;
  Object.assign(fx, { ac, world: ac.world, fm: ac.fm, k, sparkGain: Q.low ? 0.4 : 1 });
  fx.particles = new Particles({ capacity: Q.low ? 900 : Q.hi ? 6000 : 3500 });
  fx.marks = new SkidMarks({ capacity: Q.low ? 400 : Q.hi ? 3000 : 1600, setup });
  fx.debris = new Debris({ scene: ac.scene, world: ac.world, maxBodies: Q.low ? 10 : Q.hi ? 30 : 20, maxFragments: Q.low ? 40 : Q.hi ? 260 : 140, setup,
    onHit: (p, speed, surface, g) => fx._debrisHit(p, speed, surface, g) });
  fx.dmg = DMG_STUB;
  ac.scene?.add(fx.particles.mesh, fx.marks.mesh);
  fx.origin = new THREE.Vector3(NaN, 0, 0);
  fx.wind = new THREE.Vector3();
  fx.particles.mesh.onBeforeRender = (r, s, cam) => {
    const P = fx.particles.uniforms, sd = fx.world?.sunDirection || _UP;
    P.uSunV.value.copy(sd).transformDirection(cam.matrixWorldInverse);
    const day = THREE.MathUtils.clamp(sd.y * 4 + 0.3, 0, 1) * (fx.world?.isNight ? 0.04 : 1);
    P.uSunCol.value.setRGB(1.75 * day, 1.6 * day, 1.4 * day);
    P.uAmb.value.setRGB(0.03 + 0.55 * day, 0.035 + 0.6 * day, 0.05 + 0.68 * day);
  };
  fx.exhausts = exhausts;
  if (!Q.low) {
    fx.fireLight = new THREE.PointLight(0xff7428, 0, 30, 1.6);
    fx.fireLight.position.set(0, exhausts[0][1], exhausts[0][2] - 0.6);
    ac.root.add(fx.fireLight);
  }
  fx.tracks = [];
  for (let i = 0; i < 10; i++) fx.tracks.push({ on: false, t: -1, x: 0, z: 0, cx: 0, cz: 0, fresh: false, lx: 0, lz: 0, rx: 0, rz: 0, ly: 0, ry: 0, v: 0, kind: '', a: 0 });
  fx.acc = new Float32Array(32);
  fx.time = 0;
  fx._seen = new WeakSet();
  fx._detVel = new Map();
  fx._cool = { scrape: 0, impact: 0, splash: 0, deform: 0 };
  fx._evPos = new Map();
  fx.gear = { nose: { x: 0, z: 0 }, splay: [0, 0], toe: [0, 0] };
  fx._resetState();
  fx._engine = jetEngineFx;
  return fx;
}

// engine smoke (seized / damaged) and fire, alternating between the two exhausts
function jetEngineFx(dt) {
  const st = this.state, P = this.particles, fm = this.fm;
  const fire = st.engine === 'fire', seized = st.engine === 'seized';
  if (this.smokeT > 0) this.smokeT -= dt;
  let smokeRate = 0;
  if (this.smokeT > 0) smokeRate = 4 + 18 * Math.min(1, this.smokeT / 10);
  if (seized) smokeRate = Math.max(smokeRate, 3);
  if (fire) smokeRate = 30;
  const v = fm.vel || ZERO3, ex = this.exhausts;
  if (smokeRate > 0) {
    this.acc[31] += smokeRate * this.k * dt;
    while (this.acc[31] >= 1) {
      this.acc[31] -= 1;
      const e = ex[(Math.random() * ex.length) | 0];
      this._toWorld(e[0] + rnd(-0.15, 0.15), e[1] + rnd(-0.1, 0.2), e[2] + rnd(0, 0.4), _e);
      const c = fire ? rnd(0.03, 0.08) : 0.35 * rnd(0.7, 1.15);
      P.emit(PT.SMOKE, _e.x, _e.y, _e.z, v[0] * 0.4 + rnd(-0.4, 0.4), v[1] * 0.4 + rnd(0.2, 1.2), v[2] * 0.4 + rnd(-0.4, 0.4),
        fire ? rnd(6, 10) : rnd(4, 7), rnd(0.25, 0.5), fire ? rnd(4, 9) : rnd(1.6, 3.4), c, c, c, fire ? rnd(0.3, 0.55) : rnd(0.2, 0.38), 0.9, fire ? -rnd(0.2, 0.4) : -0.03, -1e6, 1);
    }
  }
  if (fire) {
    this.acc[30] += 160 * Math.max(0.5, this.k) * dt;
    while (this.acc[30] >= 1) {
      this.acc[30] -= 1;
      const e = ex[(Math.random() * ex.length) | 0];
      this._toWorld(e[0] + rnd(-0.25, 0.25), e[1] + rnd(-0.2, 0.25), e[2] + rnd(-1.6, 0.2), _e);
      P.emit(PT.FIRE, _e.x, _e.y, _e.z, v[0] * 0.5 + rnd(-0.6, 0.6), v[1] * 0.5 + rnd(1.0, 3.0), v[2] * 0.5 + rnd(-0.6, 0.6),
        rnd(0.35, 0.85), rnd(0.2, 0.4), rnd(0.6, 1.4), 1, 1, 1, rnd(0.3, 0.65), 1.5, -0.45, -1e6, 1);
    }
  }
  if (this.fireLight) {
    this.fireLight.intensity = fire ? (this.world?.isNight ? 1 : 0.5) * (14 + 7 * Math.sin(this.time * 23) * Math.sin(this.time * 7.3) + 4 * Math.random()) : 0;
  }
}
