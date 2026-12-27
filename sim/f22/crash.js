// Crash physics visuals for the jets page (F-22, B-2, A400M, F-117). Reads what flight/fdm.js publishes every step
// (fm.damage / fm.events / fm.contacts, see sim/CONTRACT.md "Damage & crash physics") and makes it visible:
//   - break-up: a part the physics tears off (wing panels, tails, gear legs) is cut out of the airframe geometry by
//     the spec's body-frame part bounds (whole sub-meshes moved, skins split triangle by triangle) and becomes a
//     tumbling rigid body (sim/aircraft/debris.js: box inertia, ground impulses, friction, sleeping, buoyancy);
//     a violent destruction also snaps the aft fuselage off
//   - explosion: fireball, flash, shock dust ring, burning fragments; the wreck and the heavy debris keep burning with
//     a tall black smoke column for a minute or two; scorch marks on the ground
//   - ground contacts: sparks on pavement, dust / clods on soft ground, tyre smoke at touchdown, rubber / metal / gouge
//     marks (sim/aircraft/skidmarks.js), spray in water
//   - an engine fire or a torn-off wing in flight trails flames, fuel vapour and smoke
//   - camera shake (crash.shake) for main.js
// The particle system (sim/aircraft/particles.js) is one instanced GPU draw call; everything is pooled.
import * as THREE from 'three';
import { Particles, PT } from '../aircraft/particles.js';
import { SkidMarks } from '../aircraft/skidmarks.js';
import { Debris } from '../aircraft/debris.js';
import { pickTris, dropTris } from './meshsplit.js';

const WING_KEYS = ['leftWingInner', 'rightWingInner', 'leftWingOuter', 'rightWingOuter', 'hstab', 'vstab']; // inner first
const GEAR_KEYS = [['noseGear', 0], ['leftGear', 1], ['rightGear', 2]];
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _e = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _p = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const EMPTY = new THREE.BufferGeometry(); // stands in for sub-meshes that went with a broken-off part
EMPTY.setAttribute('position', new THREE.Float32BufferAttribute([], 3));
// parts moved by a matrix table (fgrig.js: skinned meshes without bones): their triangles where they stand right now
const isRig = (o) => o.isSkinnedMesh && o.skeleton && !o.skeleton.bones.length;
function posed(o) {
  const g = new THREE.BufferGeometry(), A = o.geometry.attributes, B = o.skeleton.boneMatrices, n = A.position.count, P = new Float32Array(n * 3), N = A.normal && new Float32Array(n * 3), M = new THREE.Matrix4(); let last = -1, on = true;
  for (let i = 0; i < n; i++) {
    const k = A.skinIndex.getX(i); if (k !== last) { last = k; M.fromArray(B, k * 16); on = !!(B[k * 16] || B[k * 16 + 1] || B[k * 16 + 2]); } // (hidden parts: far away, no box takes them)
    if (on) _v.fromBufferAttribute(A.position, i).applyMatrix4(M).toArray(P, i * 3); else P[i * 3] = P[i * 3 + 1] = P[i * 3 + 2] = 1e7;
    if (N && on) _v.fromBufferAttribute(A.normal, i).transformDirection(M).toArray(N, i * 3);
  }
  for (const k in A) if (!/^(position|normal|skinIndex|skinWeight)$/.test(k)) g.setAttribute(k, A[k]);
  g.setAttribute('position', new THREE.BufferAttribute(P, 3)); if (N) g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setIndex(o.geometry.index); return g;
}
const DARK = [0.05, 0.05, 0.05], GREY = [0.32, 0.33, 0.35], ALU = [0.6, 0.61, 0.64], DIRT = [0.24, 0.17, 0.1], TURF = [0.16, 0.2, 0.08];

export class JetCrash {
  constructor({ scene, world, fm, ac, quality = 'medium' }) {
    Object.assign(this, { scene, world, fm, ac });
    const low = quality === 'low', hi = quality === 'high';
    this.k = low ? 0.35 : hi ? 1.5 : 1;
    this.sparkGain = low ? 0.4 : 1;
    this.particles = new Particles({ capacity: low ? 1500 : hi ? 9000 : 5000 });
    const setup = (m) => world?.setupMaterial?.(m);
    this.marks = new SkidMarks({ capacity: low ? 500 : hi ? 3000 : 1800, setup });
    this.debris = new Debris({ scene, world, maxBodies: 14, maxFragments: low ? 60 : hi ? 400 : 220, setup, onHit: (p, sp, surf, g) => this._debrisHit(p, sp, g) });
    scene.add(this.particles.mesh, this.marks.mesh);
    this.particles.mesh.onBeforeRender = (r, s, cam) => {
      const P = this.particles.uniforms, sd = world?.sunDirection || UP;
      P.uSunV.value.copy(sd).transformDirection(cam.matrixWorldInverse);
      const day = clamp(sd.y * 4 + 0.3, 0, 1) * (world?.isNight ? 0.05 : 1);
      P.uSunCol.value.setRGB(1.75 * day, 1.6 * day, 1.4 * day);
      P.uAmb.value.setRGB(0.03 + 0.55 * day, 0.035 + 0.6 * day, 0.05 + 0.68 * day);
    };
    this.light = new THREE.PointLight(0xff7a30, 0, 220, 1.6);
    scene.add(this.light);
    this.origin = new THREE.Vector3(NaN, 0, 0);
    this.wind = new THREE.Vector3();
    this.tracks = [];
    for (let i = 0; i < 14; i++) this.tracks.push({ on: false, t: -1, x: 0, z: 0, cx: 0, cz: 0, fresh: false, lx: 0, lz: 0, rx: 0, rz: 0, ly: 0, ry: 0, v: 0, kind: '', a: 0 });
    this.acc = new Float32Array(48);
    this.time = 0;
    this.cuts = [];
    this._seen = new WeakSet();
    this._cool = { impact: 0, scrape: 0, splash: 0 };
    this.shake = 0;
    // size of the aircraft for emission scales (span)
    this.size = clamp((fm.spec.ref?.span || 12) / 13, 0.7, 3.5);
    this.reset();
  }

  // ---------- reset: everything back on the airframe ----------
  reset() {
    this.debris.reset();
    for (const c of this.cuts.reverse()) {
      c.group.parent?.remove(c.group);
      for (const s of c.split) s.mesh.geometry = s.geo0;
      for (const h of c.hidden) h.obj.scale.copy(h.scale0);
    }
    this.cuts = [];
    this.particles.clear();
    this.marks.clear();
    this.state = {};
    for (const k of WING_KEYS) this.state[k] = 'ok';
    for (const [k] of GEAR_KEYS) this.state[k] = 'ok';
    this.cut = new Set();
    this.destroyed = false;
    this.burn = null;
    this.burning = [];
    this.trails = [];
    this.engineFire = false;
    this.scorched = false;
    this.light.intensity = 0;
    this.shake = 0;
    this._restoreSoot();
    for (const t of this.tracks) t.on = false;
    this.acc.fill(0);
  }

  // ---------- per frame ----------
  update(dt, ctx = {}) {
    const fm = this.fm;
    dt = Math.min(Math.max(dt || 0, 0), 0.1);
    if (ctx.paused) dt = 0;
    this.inside = !!ctx.inside;
    this.time += dt;
    this._rebase(fm.pos);
    const w = ctx.wind;
    if (w) this.wind.set(w[0], 0, w[2]); else this.wind.set(0, 0, 0);
    const ev = fm.events;
    if (dt > 0 && ev) for (const e of ev) { if (!e || this._seen.has(e)) continue; this._seen.add(e); try { this._event(e); } catch (err) { console.warn('crash fx', err); } }
    if (dt > 0) {
      this._sync(fm.damage);
      this.prevSpeed = Math.hypot(fm.vel[0], fm.vel[1], fm.vel[2]);
      if (fm.contacts?.length) this._contacts(fm.contacts, dt);
      this._fires(dt);
    }
    this.particles.update(dt, null, null, false, this.wind);
    this.debris.update(dt);
    this.marks.update();
    this.shake = Math.max(0, this.shake - dt * 1.6);
  }

  _rebase(p) {
    const o = this.origin;
    if (o.x === o.x && Math.abs(p[0] - o.x) + Math.abs(p[2] - o.z) < 3000 && Math.abs(p[1] - o.y) < 2000) return;
    const has = o.x === o.x, dx = has ? p[0] - o.x : 0, dy = has ? p[1] - o.y : 0, dz = has ? p[2] - o.z : 0;
    o.set(p[0], p[1], p[2]);
    for (const m of [this.particles.mesh, this.marks.mesh, this.debris.frags]) m.position.copy(o);
    if (has) { this.particles.rebase(dx, dy, dz); this.marks.rebase(dx, dy, dz); this.debris.rebase(dx, dy, dz); }
  }

  _ground(x, z) { return this.world?.groundAt ? this.world.groundAt(x, z) : null; }
  _toWorld(b, out) { return out.set(b[0], b[1], b[2]).applyQuaternion(this.ac.root.quaternion).add(this.ac.root.position); }
  _pointVel(p, out) {
    const fm = this.fm, r = this.ac.root;
    out.set(fm.vel[0], fm.vel[1], fm.vel[2]);
    if (fm.w) { _w.set(fm.w[0], fm.w[1], fm.w[2]).applyQuaternion(r.quaternion); out.add(_e.copy(p).sub(r.position).cross(_w).negate()); }
    return out;
  }

  // ---------- damage transitions ----------
  _sync(d) {
    if (!d) return;
    const spec = this.fm.spec, parts = spec.parts || {};
    // wings / tails torn off
    const fresh = [];
    for (const k of WING_KEYS) { const s = d[k] || 'ok'; if (s !== this.state[k]) { this.state[k] = s; if (s === 'detached') fresh.push(k); } }
    for (const k of fresh) {
      if (this.cut.has(k) || !parts[k]) continue;
      const keys = [k];
      const child = parts[k].child;
      if (child && (d[child] === 'detached') && !this.cut.has(child)) keys.push(child);
      for (const kk of keys) this.cut.add(kk);
      const boxes = keys.map((kk) => parts[kk].bounds).filter(Boolean);
      const mass = keys.reduce((s, kk) => s + (parts[kk].mass || 300), 0);
      this._breakOff(boxes, mass, /stab/.test(k) ? 'tail' : 'wing', parts[k].centroid);
    }
    // gear legs
    for (const [k, i] of GEAR_KEYS) {
      const s = d[k] || 'ok';
      if (s === this.state[k]) continue;
      this.state[k] = s;
      if (s !== 'collapsed' || this.cut.has(k)) continue;
      const g = spec.gear?.[i];
      if (!g) continue;
      this.cut.add(k);
      const top = (g.stub?.[1] ?? g.pos[1] + 1) + 0.6;
      const box = [[g.pos[0] - 1.3, g.pos[1] - 0.4, g.pos[2] - 1.8], [g.pos[0] + 1.3, top, g.pos[2] + 1.8]];
      this._breakOff([box], i ? 450 : 160, 'gear', g.pos, true);
    }
    // destruction: fireball, burning wreck, maybe the tail section snaps off
    if (d.destroyed && !this.destroyed) {
      this.destroyed = true;
      this._explode();
    }
    this.engineFire = d.engine === 'fire';
  }

  // cut the triangles / sub-meshes inside the body-frame boxes out of the airframe and throw them as one rigid body
  _breakOff(boxes, mass, kind, at, wholeOnly = false) {
    const ac = this.ac, body = ac.body;
    if (!body || !boxes.length) return;
    body.updateWorldMatrix(true, true);
    const inv = new THREE.Matrix4().copy(body.matrixWorld).invert();
    const B = boxes.map(([a, b]) => new THREE.Box3(new THREE.Vector3(...a).addScalar(-0.1), new THREE.Vector3(...b).addScalar(0.1)));
    const inside = (p) => B.some((bx) => bx.containsPoint(p));
    const group = new THREE.Group();
    group.name = 'crashPart';
    const cut = { group, split: [], hidden: [] };
    const skip = new Set();
    ac.cockpit?.group?.traverse((o) => skip.add(o));
    const meshes = [];
    ac.root.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || skip.has(o) || !o.geometry?.attributes?.position) return;
      if (o.material?.isShaderMaterial || o.material?.transparent && o.material?.blending === THREE.AdditiveBlending) return;
      if (o.geometry === EMPTY) return; // already broken off
      let hidden = false;
      for (let p = o; p; p = p.parent) if (p.visible === false) { hidden = true; break; }
      if (!hidden) meshes.push(o);
    });
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (const o of meshes) {
      const M = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
      const geo = o.geometry, rig = isRig(o), src = rig ? posed(o) : geo, pos = src.attributes.position, idx = geo.index, nT = (idx ? idx.count : pos.count) / 3;
      const tris = [];
      for (let t = 0; t < nT; t++) {
        const i0 = idx ? idx.getX(t * 3) : t * 3, i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1, i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
        a.fromBufferAttribute(pos, i0); b.fromBufferAttribute(pos, i1); c.fromBufferAttribute(pos, i2);
        _p.copy(a).add(b).add(c).multiplyScalar(1 / 3).applyMatrix4(M);
        if (inside(_p)) tris.push(t);
      }
      if (!tris.length) continue;
      const frac = tris.length / nT;
      if (frac > 0.6 && !rig) {
        // (nearly) the whole sub-mesh: copy it into the part, shrink the original away
        const m = new THREE.Mesh(geo, o.material);
        m.matrixAutoUpdate = false; m.matrix.copy(M); m.castShadow = true;
        group.add(m);
        // empty the original (an animation clip may rewrite scale / visibility every frame; geometry it leaves alone)
        cut.split.push({ mesh: o, geo0: geo });
        o.geometry = EMPTY;
      } else if (!wholeOnly || rig) {
        // a skin crossing the break line: split it triangle by triangle
        const m = new THREE.Mesh(pickTris(src, tris), o.material);
        m.matrixAutoUpdate = false; m.matrix.copy(M); m.castShadow = true;
        group.add(m);
        cut.split.push({ mesh: o, geo0: geo });
        o.geometry = dropTris(geo, tris);
      }
    }
    if (!group.children.length) return;
    body.add(group);
    group.updateMatrixWorld(true);
    this.cuts.push(cut);
    // velocity of the break point + a separation kick and tumble
    const P = this._toWorld(at || [0, 0, 0], new THREE.Vector3());
    const vel = this._pointVel(P, new THREE.Vector3());
    const side = (at?.[0] || 0) < -0.5 ? -1 : (at?.[0] || 0) > 0.5 ? 1 : 0;
    vel.add(_v.set(side * rnd(1, 4), rnd(1, 4), rnd(-1, 2)).applyQuaternion(this.ac.root.quaternion));
    const fm = this.fm;
    const ang = new THREE.Vector3(fm.w?.[0] || 0, fm.w?.[1] || 0, fm.w?.[2] || 0).applyQuaternion(this.ac.root.quaternion);
    ang.x += rnd(-4, 4); ang.y += rnd(-3, 3); ang.z += rnd(-4, 4);
    const flat = kind === 'wing' || kind === 'tail';
    const bd = this.debris.spawnPart(group, vel, ang, { mass, cd: flat ? 0.03 : 0.01, float: flat ? 0.6 : 0.2 });
    // burst at the break: torn skin, sparks, a fuel / smoke puff
    const n = Math.round((flat ? 18 : 8) * Math.max(0.5, this.k));
    for (let j = 0; j < n; j++) { const col = j % 3 ? GREY : ALU; this.debris.fragment(P.x, P.y, P.z, vel.x * 0.7 + rnd(-4, 4), vel.y * 0.5 + rnd(0, 5), vel.z * 0.7 + rnd(-4, 4), rnd(0.06, 0.25) * this.size, col[0], col[1], col[2]); }
    for (let j = 0; j < 30 * this.k; j++) this._spark(P.x, P.y, P.z, vel, 1);
    const airborne = !fm.onGround && this._agl(P) > 4;
    if (flat && kind === 'wing') {
      // the wing tanks go: a burning fuel trail from the stub (and from the falling wing) while airborne
      this.trails.push({ src: at, t: airborne ? rnd(6, 12) : 3, fire: Math.random() < 0.75 });
      this.burning.push({ b: bd, t: rnd(25, 60), big: true });
    } else if (mass > 300 && Math.random() < 0.5) this.burning.push({ b: bd, t: rnd(10, 30), big: false });
    this.shake = Math.max(this.shake, 0.5);
  }

  _agl(p) { const g = this._ground(p.x, p.z); return p.y - Math.max(0, g?.height ?? 0); }

  // ---------- explosion + burning wreck ----------
  _explode() {
    const fm = this.fm, P = new THREE.Vector3(...fm.pos), g = this._ground(P.x, P.z);
    const water = !!g?.water && P.y < (g.height ?? 0) + 4;
    const s = this.size, v = _v.set(fm.vel[0], fm.vel[1], fm.vel[2]);
    const speed = Math.max(v.length(), this.prevSpeed || 0); // the impact itself already slowed the airframe
    this.shake = 1;
    if (water) {
      this._splash(P.x, g.height, P.z, 1, v);
      for (let i = 0; i < 40 * this.k; i++) this.particles.emit(PT.WATER, P.x + rnd(-6, 6) * s, g.height + rnd(0, 3), P.z + rnd(-6, 6) * s, rnd(-2, 2), rnd(2, 6), rnd(-2, 2), rnd(4, 9), rnd(1, 3), rnd(6, 14) * s, 0.93, 0.95, 1, rnd(0.08, 0.18), 1.2, -0.02, -1e6, 1);
      this.burn = null;
      return;
    }
    // fireball
    const F = this.particles;
    for (let i = 0; i < 160 * Math.max(0.5, this.k); i++) {
      const d = _w.set(rnd(-1, 1), rnd(-0.3, 1), rnd(-1, 1)).normalize().multiplyScalar(rnd(4, 18) * s);
      F.emit(PT.FIRE, P.x + rnd(-2, 2) * s, P.y + rnd(0, 2), P.z + rnd(-2, 2) * s, v.x * 0.25 + d.x, v.y * 0.1 + d.y + 4, v.z * 0.25 + d.z,
        rnd(0.8, 2.4), rnd(1.5, 3) * s, rnd(7, 16) * s, 1, 1, 1, rnd(0.6, 1), 1.6, -0.3, -1e6, 1);
    }
    // black smoke billowing out of the fireball
    for (let i = 0; i < 70 * Math.max(0.5, this.k); i++) {
      const c = rnd(0.03, 0.09);
      F.emit(PT.SMOKE, P.x + rnd(-4, 4) * s, P.y + rnd(0, 4), P.z + rnd(-4, 4) * s, v.x * 0.15 + rnd(-6, 6), rnd(3, 10), v.z * 0.15 + rnd(-6, 6),
        rnd(6, 14), rnd(3, 6) * s, rnd(14, 30) * s, c, c, c, rnd(0.4, 0.7), 0.7, -0.08, -1e6, 1);
    }
    // shock ring of dust along the ground
    if (g && P.y - g.height < 25) {
      for (let i = 0; i < 70 * this.k; i++) {
        const a = Math.random() * Math.PI * 2, sp = rnd(12, 30);
        const col = g.paved ? 0.55 : 0.42;
        F.emit(PT.DUST, P.x, g.height + 0.5, P.z, Math.cos(a) * sp, rnd(0.5, 2), Math.sin(a) * sp, rnd(3, 6), rnd(1, 2), rnd(5, 10) * s, col, col * 0.92, col * 0.8, rnd(0.25, 0.4), 1.2, 0.03, g.height, 1);
      }
      this._scorch(P.x, g.height, P.z, 9 * s);
    }
    // burning fragments thrown out
    for (let i = 0; i < 50 * Math.max(0.5, this.k); i++) {
      const col = i % 4 === 0 ? ALU : i % 3 === 0 ? GREY : DARK;
      this.debris.fragment(P.x, P.y + 1, P.z, v.x * 0.4 + rnd(-18, 18), rnd(4, 22), v.z * 0.4 + rnd(-18, 18), rnd(0.1, 0.6) * s, col[0], col[1], col[2]);
    }
    this.flash = 1;
    // a hard enough hit snaps the aft fuselage off (not the flying wing)
    const hull = this.fm.spec.hull || [];
    const tailZ = Math.max(...hull.filter((h) => h[4] === 'fuselage').map((h) => h[3]));
    if (speed > 40 && isFinite(tailZ) && tailZ > 4 && !/B-2/.test(this.fm.spec.name || '')) {
      const z0 = tailZ * 0.35;
      this._breakOff([[[-30, -10, z0], [30, 20, tailZ + 12]]], (this.fm.spec.mass || 20000) * 0.25, 'fuselage', [0, 0, z0 + 2]);
    }
    // the wreck burns: fire + a tall smoke column, fading over a couple of minutes
    this.burn = { t: 0, life: rnd(90, 150) };
    this._soot();
  }

  // airframe charred: darken the exterior materials (restored on reset)
  _soot() {
    if (this.sooted) return;
    this.sooted = [];
    const seen = new Set();
    this.ac.model?.traverse((o) => {
      if (!o.isMesh) return;
      for (const m of [].concat(o.material)) {
        if (!m?.color || seen.has(m) || m.transparent || m.isShaderMaterial) continue;
        seen.add(m);
        this.sooted.push({ m, c: m.color.clone(), r: m.roughness });
        m.color.multiplyScalar(0.28);
        if (m.roughness !== undefined) m.roughness = Math.min(1, (m.roughness || 0.5) + 0.35);
      }
    });
  }
  _restoreSoot() {
    for (const s of this.sooted || []) { s.m.color.copy(s.c); if (s.r !== undefined) s.m.roughness = s.r; }
    this.sooted = null;
  }

  _fires(dt) {
    const F = this.particles, fm = this.fm, k = this.k;
    let glow = 0;
    // something that left the aircraft (at _p, give or take j) at a moment of the last frame. The particles are moved on by a whole frame right
    // after this: without taking that back, the flames of the engines burned in front of the cockpit at a low frame rate
    const off = (type, j, vx, vy, vz, ...how) => {
      const v = fm.vel, t = Math.random() * dt, u = dt - t;
      F.emit(type, _p.x + rnd(-j, j) - v[0] * t - vx * u, _p.y + rnd(-j, j) - v[1] * t - vy * u, _p.z + rnd(-j, j) - v[2] * t - vz * u, vx, vy, vz, ...how);
    };
    // in-flight engine fire: flames + smoke from the engines
    if (this.engineFire && !this.destroyed) {
      for (const e of fm.spec.engines || []) {
        this._toWorld([e.pos[0], e.pos[1], e.pos[2] + 1.5], _p);
        const v = fm.vel;
        this.acc[40] += 60 * k * dt;
        while (this.acc[40] >= 1) {
          this.acc[40] -= 1;
          off(PT.FIRE, 0.35, v[0] * 0.85 + rnd(-1, 1), v[1] * 0.85 + rnd(0, 2), v[2] * 0.85 + rnd(-1, 1), rnd(0.3, 0.7), rnd(0.5, 1), rnd(2, 4) * this.size, 1, 1, 1, rnd(0.5, 0.9), 2, -0.3, -1e6, 1);
          const c = rnd(0.04, 0.1);
          off(PT.SMOKE, 0, v[0] * 0.6 + rnd(-1, 1), v[1] * 0.6 + rnd(0, 1), v[2] * 0.6 + rnd(-1, 1), rnd(5, 9), rnd(1, 2), rnd(6, 12) * this.size, c, c, c, rnd(0.3, 0.55), 0.9, -0.05, -1e6, 1);
        }
      }
      glow = Math.max(glow, 0.6);
      this._lightAt(fm.pos);
    }
    // fuel / fire trails from torn-off wings
    for (const tr of this.trails) {
      if (tr.t <= 0) continue;
      tr.t -= dt;
      this._toWorld(tr.src || [0, 0, 0], _p);
      const v = fm.vel;
      this.acc[41] += (tr.fire ? 70 : 40) * k * dt;
      while (this.acc[41] >= 1) {
        this.acc[41] -= 1;
        if (tr.fire) off(PT.FIRE, 0, v[0] * 0.8 + rnd(-1.5, 1.5), v[1] * 0.8 + rnd(-1, 1), v[2] * 0.8 + rnd(-1.5, 1.5), rnd(0.4, 0.9), rnd(0.6, 1.2), rnd(3, 6) * this.size, 1, 1, 1, rnd(0.5, 0.85), 1.8, -0.25, -1e6, 1);
        const c = tr.fire ? rnd(0.04, 0.1) : rnd(0.8, 0.92); // burning: black smoke; not burning: white fuel vapour
        off(PT.SMOKE, 0, v[0] * 0.7 + rnd(-1, 1), v[1] * 0.7, v[2] * 0.7 + rnd(-1, 1), rnd(3, 7), rnd(0.8, 1.5), rnd(4, 9) * this.size, c, c, c, rnd(0.2, 0.45), 1, -0.02, -1e6, 1);
      }
      if (tr.fire) glow = Math.max(glow, 0.5);
    }
    // the burning wreck
    const B = this.burn;
    if (B && B.t < B.life) {
      B.t += dt;
      const f = 1 - B.t / B.life, s = this.size, P = _e.set(fm.pos[0], fm.pos[1], fm.pos[2]);
      const g = this._ground(P.x, P.z), gy = Math.max(0, g?.height ?? 0);
      if (!(g?.water && P.y < gy + 2)) {
        this.acc[42] += (90 * f + 15) * k * dt;
        while (this.acc[42] >= 1) {
          this.acc[42] -= 1;
          const x = P.x + rnd(-5, 5) * s, z = P.z + rnd(-5, 5) * s, y = Math.max(gy, P.y - 1) + rnd(0, 1.5);
          F.emit(PT.FIRE, x, y, z, rnd(-0.8, 0.8), rnd(2, 6), rnd(-0.8, 0.8), rnd(0.5, 1.3), rnd(1, 2) * s, rnd(3, 7) * s * (0.5 + f), 1, 1, 1, rnd(0.5, 0.9), 1.4, -0.5, gy, 1);
        }
        this.acc[43] += (26 * f + 6) * k * dt;
        while (this.acc[43] >= 1) {
          this.acc[43] -= 1;
          const c = rnd(0.03, 0.08) + (1 - f) * 0.15; // the smoke greys as the fire dies down
          F.emit(PT.SMOKE, P.x + rnd(-4, 4) * s, Math.max(gy, P.y) + rnd(1, 4), P.z + rnd(-4, 4) * s, rnd(-0.5, 0.5), rnd(4, 8), rnd(-0.5, 0.5),
            rnd(14, 24), rnd(3, 5) * s, rnd(22, 45) * s, c, c, c, rnd(0.35, 0.6) * (0.4 + 0.6 * f), 0.35, -0.12, gy, 1);
        }
        glow = Math.max(glow, f);
        this._lightAt(fm.pos, 3);
      }
    }
    // burning debris
    for (const bb of this.burning) {
      if (bb.t <= 0 || !bb.b?.active) continue;
      bb.t -= dt;
      const p = bb.b.obj.position, g = this._ground(p.x, p.z);
      if (g?.water && p.y < g.height + 0.5) { bb.t = 0; continue; }
      this.acc[44] += (bb.big ? 30 : 14) * k * dt;
      while (this.acc[44] >= 1) {
        this.acc[44] -= 1;
        F.emit(PT.FIRE, p.x + rnd(-1, 1), p.y + rnd(0, 0.5), p.z + rnd(-1, 1), bb.b.v.x * 0.5 + rnd(-0.5, 0.5), bb.b.v.y * 0.5 + rnd(1, 3), bb.b.v.z * 0.5 + rnd(-0.5, 0.5), rnd(0.4, 1), rnd(0.6, 1.2), rnd(2, 4) * (bb.big ? 1.5 : 1), 1, 1, 1, rnd(0.5, 0.85), 1.5, -0.4, -1e6, 1);
        if (Math.random() < 0.5) { const c = rnd(0.04, 0.1); F.emit(PT.SMOKE, p.x, p.y + 1, p.z, bb.b.v.x * 0.4, rnd(2, 5), bb.b.v.z * 0.4, rnd(8, 14), rnd(1.5, 2.5), rnd(10, 22), c, c, c, rnd(0.3, 0.5), 0.5, -0.1, -1e6, 1); }
      }
      glow = Math.max(glow, 0.3);
    }
    // flash of the explosion, then the flicker of whatever burns
    this.flash = Math.max(0, (this.flash || 0) - dt * 2.5);
    // (this lamp has no shadows: in the cockpit the walls would let all of it through, so only a faint flicker and flash are left there)
    this.light.intensity = (this.world?.isNight ? 1.6 : 0.7) * (glow * (this.inside ? 0.004 : 1) * (2200 + 900 * Math.sin(this.time * 21) * Math.sin(this.time * 6.7) + 500 * Math.random()) + this.flash * (this.inside ? 600 : 60000));
  }
  _lightAt(p, up = 1.5) { this.light.position.set(p[0], p[1] + up, p[2]); }

  // ---------- events from the physics ----------
  _event(e) {
    const t = e.type, s = clamp(+e.severity || 0, 0, 1), p = e.pos;
    if (!p) return;
    const C = this._cool;
    if ((t === 'scrape' || t === 'impact') && s < 0.6 || t === 'splash') {
      if (this.time < C[t]) return;
      C[t] = this.time + (t === 'impact' ? 0.08 : t === 'splash' ? 0.2 : 0.12);
    }
    const g = this._ground(p[0], p[2]);
    const gy = g ? g.height : p[1];
    const water = !!g?.water, paved = !!g?.paved;
    _v.set(e.vel?.[0] || 0, e.vel?.[1] || 0, e.vel?.[2] || 0);
    switch (t) {
      case 'touchdown':
        if (water) this._splash(p[0], gy, p[2], s * 0.5, _v);
        else if (paved) this._tireSmoke(p[0], gy, p[2], 0.4 + s);
        else this._dust(p[0], gy, p[2], 0.25 + 0.5 * s, g, _v);
        if (s > 0.5) this.shake = Math.max(this.shake, 0.25 * s);
        break;
      case 'impact':
        if (water) { this._splash(p[0], gy, p[2], s, _v); break; }
        this._dust(p[0], gy, p[2], s * this.size, g, _v);
        if (paved && s > 0.15) this._sparks(p[0], gy, p[2], 0.5 + s, _v);
        if (s > 0.25) this._frags(p[0], p[1], p[2], s, _v);
        this.shake = Math.max(this.shake, 0.6 * s);
        break;
      case 'gearCollapse':
        if (!water) { this._dust(p[0], gy, p[2], 0.5 + 0.4 * s, g, _v); if (paved) this._sparks(p[0], gy, p[2], 0.8, _v); }
        this._frags(p[0], p[1], p[2], 0.3 + 0.3 * s, _v);
        this.shake = Math.max(this.shake, 0.5);
        break;
      case 'partDetached':
        if (!water && p[1] - gy < 2) this._dust(p[0], gy, p[2], 0.4 + 0.4 * s, g, _v);
        break;
      case 'scrape':
        if (water) break;
        if (paved) this._sparks(p[0], gy, p[2], 0.3 + 0.5 * s, _v);
        else this._dust(p[0], gy, p[2], 0.2 + 0.3 * s, g, _v);
        break;
      case 'splash':
        this._splash(p[0], gy, p[2], Math.max(0.2, s), _v);
        break;
    }
  }

  // ---------- emitters ----------
  _tireSmoke(x, y, z, amount) {
    const P = this.particles, n = Math.round((8 + 18 * amount) * this.k + 2), v = this.fm.vel;
    for (let i = 0; i < n; i++) {
      const c = rnd(0.78, 0.9);
      P.emit(PT.SMOKE, x + rnd(-0.3, 0.3), y + rnd(0.05, 0.3), z + rnd(-0.3, 0.3), v[0] * rnd(0.03, 0.12) + rnd(-1, 1), rnd(0.2, 1.2), v[2] * rnd(0.03, 0.12) + rnd(-1, 1),
        rnd(2, 4.5), rnd(0.2, 0.4), rnd(1, 2.6) * (0.6 + amount * 0.5), c, c, c * 1.02, rnd(0.12, 0.3), 1.3, -0.012, y, 1);
    }
  }
  _dust(x, y, z, amount, g, v) {
    const P = this.particles, paved = !!g?.paved, dirt = !g || g.surface === 'dirt' || g.surface === 'sand';
    const n = Math.round((10 + 60 * amount) * this.k + 2);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, sp = rnd(0.5, 1) * (2 + 8 * amount);
      let r, gg, b;
      if (paved) { const c = rnd(0.5, 0.62); r = c; gg = c * 0.98; b = c * 0.95; }
      else if (dirt) { r = rnd(0.42, 0.52); gg = r * 0.82; b = r * 0.62; }
      else { r = rnd(0.36, 0.44); gg = r * 0.88; b = r * 0.62; }
      P.emit(PT.DUST, x + rnd(-0.8, 0.8), y + rnd(0.05, 0.5), z + rnd(-0.8, 0.8), Math.cos(a) * sp + v.x * 0.3, rnd(0.5, 3) * (0.5 + amount), Math.sin(a) * sp + v.z * 0.3,
        rnd(3, 8) * (0.7 + amount), rnd(0.4, 0.8), rnd(2, 5) * (0.6 + amount), r, gg, b, rnd(0.2, 0.42) * (paved ? 0.6 : 1), 1.4, 0.05, y, 1);
    }
    if (!paved && !g?.water && amount > 0.3) {
      const c = dirt ? DIRT : TURF, m = Math.round(amount * 14 * Math.max(0.5, this.k));
      for (let i = 0; i < m; i++) this.debris.fragment(x, y + 0.2, z, v.x * 0.4 + rnd(-5, 5), rnd(2, 7), v.z * 0.4 + rnd(-5, 5), rnd(0.06, 0.18), c[0], c[1], c[2]);
    }
  }
  _sparks(x, y, z, amount, v) { const n = Math.round((15 + 50 * amount) * Math.max(0.4, this.k)); for (let i = 0; i < n; i++) this._spark(x, y, z, v, 1); }
  _spark(x, y, z, v, k) {
    const h = Math.random();
    k *= this.sparkGain;
    const sp = rnd(0.5, 1.1);
    this.particles.emit(PT.SPARK, x + rnd(-0.2, 0.2), y + 0.03, z + rnd(-0.2, 0.2), v.x * sp + rnd(-3, 3), rnd(0.5, 5), v.z * sp + rnd(-3, 3),
      rnd(0.25, 0.9), rnd(0.016, 0.03), 0.006, 9 * k, (3.2 + 3.5 * h) * k, (0.6 + 1.6 * h * h) * k, 1, 0.9, 1, y + 0.01, 0);
  }
  _frags(x, y, z, s, v) {
    const n = Math.round((6 + 30 * s) * Math.max(0.4, this.k));
    for (let i = 0; i < n; i++) {
      const c = Math.random() < 0.5 ? GREY : Math.random() < 0.6 ? ALU : DARK;
      this.debris.fragment(x + rnd(-0.5, 0.5), y + rnd(0, 0.5), z + rnd(-0.5, 0.5), v.x * rnd(0.3, 0.9) + rnd(-6, 6) * s, rnd(1, 8) * s + 1, v.z * rnd(0.3, 0.9) + rnd(-6, 6) * s, rnd(0.05, 0.3) * this.size, c[0], c[1], c[2]);
    }
  }
  _splash(x, y, z, s, v) {
    const P = this.particles, n = Math.round((80 + 320 * s) * this.k * this.size + 4);
    const spd = Math.hypot(v.x, v.z), fx = spd > 0.5 ? v.x / spd : 0, fz = spd > 0.5 ? v.z / spd : 0;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, out = rnd(1, 6) * (0.5 + s) * this.size, fwd = rnd(0.15, 0.6) * spd, c = rnd(0.82, 0.95), drop = i % 3 !== 0;
      P.emit(drop ? PT.DROPS : PT.WATER, x + rnd(-1, 1), y + 0.05, z + rnd(-1, 1), Math.cos(a) * out + fx * fwd, rnd(3, 10) * (0.5 + 0.6 * s), Math.sin(a) * out + fz * fwd,
        drop ? rnd(0.8, 1.8) : rnd(1, 2.2), drop ? rnd(0.015, 0.03) : rnd(0.1, 0.3), drop ? rnd(0.02, 0.05) : rnd(0.5, 1.5) * (0.6 + s) * this.size, c, c * 1.02, c * 1.05, drop ? rnd(0.35, 0.7) : rnd(0.12, 0.3), 0.4, 1, y - 0.1, 0.2);
    }
  }
  _debrisHit(p, speed, g) {
    if (g?.water) return;
    const s = Math.min(1, speed / 10);
    _v.set(0, 0, 0);
    this._dust(p.x, g ? g.height : p.y, p.z, 0.15 + 0.35 * s, g, _v);
    if (g?.paved && speed > 4) this._sparks(p.x, g.height, p.z, 0.25 * s, _v);
  }
  // a black burn patch on the ground (several overlapping dark quads)
  _scorch(x, y, z, r) {
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2, d = rnd(0, r * 0.6), cx = x + Math.cos(a) * d, cz = z + Math.sin(a) * d, h = rnd(0.4, 0.8) * r, b = rnd(0, Math.PI);
      const ca = Math.cos(b) * h, sa = Math.sin(b) * h, g = this._ground(cx, cz), gy = (g ? g.height : y) + 0.03;
      this.marks.quad(cx - ca, gy, cz - sa, cx - sa, gy, cz + ca, cx + sa, gy, cz - ca, cx + ca, gy, cz + sa, 0.02, 0.018, 0.015, rnd(0.5, 0.8), rnd(0.5, 0.8), 0, 1);
    }
  }

  // ---------- continuous contacts: rubber, sparks, gouges ----------
  _contacts(list, dt) {
    const fm = this.fm, P = this.particles, n = Math.min(list.length, 16);
    const vx = fm.vel[0], vz = fm.vel[2], spd = Math.hypot(vx, vz);
    _v.set(vx, fm.vel[1], vz);
    for (let i = 0; i < n; i++) {
      const c = list[i];
      if (!c?.pos) continue;
      const x = c.pos[0], y = c.pos[1], z = c.pos[2], slip = Math.abs(c.slip || 0), surf = c.surface || 'asphalt';
      const water = c.kind === 'water' || surf === 'water', paved = surf === 'asphalt' || surf === 'concrete' || surf === 'paved';
      if (water) {
        this.acc[i] += Math.min(140, spd * 5) * this.k * dt;
        while (this.acc[i] >= 1) {
          this.acc[i] -= 1;
          const cc = rnd(0.85, 0.95), drop = Math.random() < 0.85;
          P.emit(drop ? PT.DROPS : PT.WATER, x, y + 0.05, z, vx * rnd(0.3, 0.7) + rnd(-3, 3), rnd(1, 5) * Math.min(1.5, spd / 12), vz * rnd(0.3, 0.7) + rnd(-3, 3),
            rnd(0.6, 1.4), drop ? 0.02 : rnd(0.1, 0.25), drop ? 0.04 : rnd(0.5, 1.4), cc, cc, cc * 1.04, drop ? rnd(0.35, 0.65) : rnd(0.12, 0.25), 0.6, 1, y - 0.1, 0.2);
        }
        continue;
      }
      if (c.kind === 'tire') {
        const sk = Math.max(0, (slip - 2.5) / 14);
        if (paved) {
          this.acc[i] += (sk > 0 ? 4 + 30 * Math.min(1, sk) : 0) * this.k * dt;
          while (this.acc[i] >= 1) { this.acc[i] -= 1; this._tireSmoke(x, y, z, 0.2); }
          if (sk > 0) this._mark(x, y, z, 'tire', 0.3, Math.min(0.95, 0.4 + sk * 1.5), 0.025, 0.025, 0.025);
        } else {
          this.acc[i] += ((spd > 6 ? Math.min(14, spd * 0.4) : 0) + (sk > 0 ? 25 * Math.min(1, sk) : 0)) * this.k * dt;
          while (this.acc[i] >= 1) { this.acc[i] -= 1; this._dust(x, y, z, 0.05, this._ground(x, z), _v); }
          if (spd > 3) this._mark(x, y, z, 'tire', 0.3, 0.3 + Math.min(0.4, sk), 0.1, 0.11, 0.05);
        }
      } else if (c.kind === 'metal') {
        if (slip < 0.4) continue;
        if (paved) {
          this.acc[i] += Math.min(300, 12 + slip * 15) * Math.max(0.4, this.k) * dt;
          _e.copy(_v); if (spd > 0.1) _e.multiplyScalar(Math.min(1, slip / spd));
          while (this.acc[i] >= 1) { this.acc[i] -= 1; this._spark(x, y, z, _e, 1); }
          this.acc[i + 16] += Math.min(24, slip * 1.4) * this.k * dt;
          while (this.acc[i + 16] >= 1) { this.acc[i + 16] -= 1; this._dust(x, y, z, 0.03, this._ground(x, z), _v); }
          this._mark(x, y, z, 'metal', 0.5, 0.5, 0.48, 0.48, 0.46);
        } else {
          this.acc[i] += Math.min(80, 5 + slip * 3.5) * this.k * dt;
          while (this.acc[i] >= 1) { this.acc[i] -= 1; this._dust(x, y, z, 0.12, this._ground(x, z), _v); }
          if (Math.random() < dt * slip * 0.8) { const cc = surf === 'grass' ? TURF : DIRT; this.debris.fragment(x, y + 0.1, z, vx * 0.5 + rnd(-2, 2), rnd(1, 5), vz * 0.5 + rnd(-2, 2), rnd(0.06, 0.16), cc[0], cc[1], cc[2]); }
          this._mark(x, y, z, 'gouge', 0.9, 0.85, 0.17, 0.12, 0.07);
        }
        this.shake = Math.max(this.shake, Math.min(0.35, slip / 60));
      }
    }
  }

  _mark(x, y, z, kind, width, alpha, r, g, b) {
    const now = this.time, v = this.fm.vel, reach = 0.4 + Math.hypot(v[0], v[2]) * 0.06;
    let tr = null, best = reach * reach;
    for (const t of this.tracks) {
      if (!t.on || t.kind !== kind || now - t.t > 0.25) continue;
      const d = (t.cx - x) ** 2 + (t.cz - z) ** 2;
      if (d < best) { best = d; tr = t; }
    }
    const gnd = this._ground(x, z), gy = (gnd ? gnd.height : y) + 0.025;
    if (!tr) {
      tr = this.tracks.find((t) => !t.on || now - t.t > 0.25) || this.tracks[0];
      Object.assign(tr, { on: true, kind, x, z, t: now, v: Math.random() * 4, a: 0, ly: gy, ry: gy, lx: x, rx: x, lz: z, rz: z, fresh: true, cx: x, cz: z });
      return;
    }
    tr.t = now; tr.cx = x; tr.cz = z;
    const dx = x - tr.x, dz = z - tr.z, L = Math.hypot(dx, dz);
    if (L < 0.5) return;
    const px = -dz / L * width * 0.5, pz = dx / L * width * 0.5;
    if (tr.fresh) { tr.lx = tr.x - px; tr.lz = tr.z - pz; tr.rx = tr.x + px; tr.rz = tr.z + pz; tr.fresh = false; }
    const v1 = tr.v + L / (width * 6), a1 = alpha * (0.85 + 0.3 * Math.random());
    this.marks.quad(tr.lx, tr.ly, tr.lz, tr.rx, tr.ry, tr.rz, x - px, gy, z - pz, x + px, gy, z + pz, r, g, b, tr.a || a1 * 0.3, a1, tr.v, v1);
    Object.assign(tr, { lx: x - px, lz: z - pz, rx: x + px, rz: z + pz, ly: gy, ry: gy, x, z, v: v1 % 64, a: a1 });
  }
}
