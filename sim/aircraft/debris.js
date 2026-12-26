// Debris: lightweight rigid bodies for detached airframe parts (box inertia, 8 corner contacts against
// world.groundAt height, impulse response with restitution + Coulomb friction, buoyancy in water, sleeping)
// and an instanced pool of small fragments (fairing bits, glass, prop chips) with point physics.
import * as THREE from 'three';

const G = 9.81;
const _v = new THREE.Vector3(), _r = new THREE.Vector3(), _c = new THREE.Vector3(), _t = new THREE.Vector3();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _n = new THREE.Vector3(0, 1, 0);
const _q = new THREE.Quaternion(), _qi = new THREE.Quaternion(), _m = new THREE.Matrix4(), _s = new THREE.Vector3();
const CORNERS = [[-1, -1, -1], [1, -1, -1], [-1, 1, -1], [1, 1, -1], [-1, -1, 1], [1, -1, 1], [-1, 1, 1], [1, 1, 1]];

class Body {
  constructor() {
    this.obj = new THREE.Group();
    this.obj.name = 'debrisBody';
    this.v = new THREE.Vector3();
    this.w = new THREE.Vector3();
    this.h = new THREE.Vector3(0.5, 0.5, 0.5);
    this.invI = new THREE.Vector3(1, 1, 1);
    this.invM = 1;
    this.radius = 1;
    this.sleep = false;
    this.still = 0;
    this.active = false;
    this.part = null; // { node, parent, pos, quat, scale } for re-attaching
    this.cd = 0.01;
    this.float = 0;
    this.inWater = false;
    this.age = 0;
  }
  // world inverse inertia applied to a vector (in place)
  applyInvI(v) {
    _qi.copy(this.obj.quaternion).invert();
    v.applyQuaternion(_qi);
    v.x *= this.invI.x; v.y *= this.invI.y; v.z *= this.invI.z;
    return v.applyQuaternion(this.obj.quaternion);
  }
}

export class Debris {
  constructor({ scene, world, maxBodies = 24, maxFragments = 150, setup, onHit } = {}) {
    this.scene = scene;
    this.world = world;
    this.onHit = onHit; // (pos Vector3, speed, surface, kind) – dust / sparks on hard debris hits
    this.bodies = [];
    for (let i = 0; i < maxBodies; i++) this.bodies.push(new Body());
    this.group = new THREE.Group();
    this.group.name = 'debris';
    scene?.add(this.group);
    // ---- fragments ----
    this.nf = maxFragments;
    const shard = new THREE.BufferGeometry();
    // irregular flat shard (two triangles with thickness) – reads as a torn sheet / glass piece
    const P = [[-0.5, 0, -0.45], [0.55, 0, -0.3], [0.35, 0, 0.5], [-0.4, 0, 0.35]];
    const pos = [];
    const t = 0.06;
    for (const s of [t, -t]) for (const p of P) pos.push(p[0], s, p[2]);
    shard.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    shard.setIndex([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7]);
    shard.computeVertexNormals();
    this.fragMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0.35 });
    setup?.(this.fragMat);
    this.frags = new THREE.InstancedMesh(shard, this.fragMat, maxFragments);
    this.frags.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.frags.frustumCulled = false;
    this.frags.castShadow = true;
    this.frags.name = 'fxFragments';
    this.frags.setColorAt(0, new THREE.Color(1, 1, 1));
    this.fp = new Float32Array(maxFragments * 3); // position (relative to origin)
    this.fv = new Float32Array(maxFragments * 3);
    this.fq = []; this.fw = []; this.fs = new Float32Array(maxFragments); this.fstate = new Uint8Array(maxFragments); // 0 dead, 1 flying, 2 resting
    this.fage = new Float32Array(maxFragments);
    for (let i = 0; i < maxFragments; i++) { this.fq.push(new THREE.Quaternion()); this.fw.push(new THREE.Vector3()); }
    this.fhead = 0;
    this.frags.count = maxFragments;
    this._zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < maxFragments; i++) this.frags.setMatrixAt(i, this._zero);
    scene?.add(this.frags);
    this._col = new THREE.Color();
    this._fragsDirty = false;
  }

  get origin() { return this.frags.position; }

  // ---- rigid bodies ----
  // Detach `node` (any Object3D of the airframe) into a free body keeping its world pose.
  spawnPart(node, vel, angVel, { mass = 20, cd = 0.02, float = 0.6 } = {}) {
    let b = this.bodies.find((x) => !x.active);
    if (!b) { // recycle the oldest sleeping body: put its part back (hidden) on its parent
      b = this.bodies.filter((x) => x.sleep).sort((x, y) => y.age - x.age)[0] || this.bodies[0];
      this._release(b, false);
    }
    node.updateWorldMatrix(true, true);
    const lb = localBox(node);
    lb.getCenter(_c);
    lb.getSize(_s).multiplyScalar(0.5);
    b.h.set(Math.max(0.04, _s.x), Math.max(0.04, _s.y), Math.max(0.04, _s.z));
    b.radius = b.h.length();
    // body frame = node frame (rotation), origin at the box centre
    const wm = node.matrixWorld;
    wm.decompose(_a, _q, _b);
    b.obj.position.copy(_c).applyMatrix4(wm);
    b.obj.quaternion.copy(_q);
    b.obj.scale.set(1, 1, 1);
    b.part = { node, parent: node.parent, pos: node.position.clone(), quat: node.quaternion.clone(), scale: node.scale.clone() };
    this.group.add(b.obj);
    b.obj.updateMatrixWorld(true);
    _m.copy(b.obj.matrixWorld).invert().multiply(wm);
    _m.decompose(node.position, node.quaternion, node.scale);
    b.obj.add(node);
    node.visible = true;
    const hx = b.h.x * 2, hy = b.h.y * 2, hz = b.h.z * 2;
    b.invM = 1 / mass;
    b.invI.set(12 / (mass * (hy * hy + hz * hz)), 12 / (mass * (hx * hx + hz * hz)), 12 / (mass * (hx * hx + hy * hy)));
    b.v.copy(vel);
    b.w.copy(angVel);
    b.cd = cd;
    b.float = float;
    b.sleep = false;
    b.still = 0;
    b.age = 0;
    b.active = true;
    b.inWater = false;
    return b;
  }

  _release(b, reattach = true) {
    if (b.part) {
      const p = b.part;
      p.parent.add(p.node);
      p.node.position.copy(p.pos);
      p.node.quaternion.copy(p.quat);
      p.node.scale.copy(p.scale);
      if (!reattach) p.node.visible = false;
    }
    b.part = null;
    this.group.remove(b.obj);
    b.active = false;
  }

  // put every detached part back on the airframe
  reset() {
    for (const b of this.bodies) if (b.active) this._release(b, true);
    this.fstate.fill(0);
    for (let i = 0; i < this.nf; i++) this.frags.setMatrixAt(i, this._zero);
    this.frags.instanceMatrix.needsUpdate = true;
  }

  isDetached(node) { return this.bodies.some((b) => b.active && b.part?.node === node); }

  // ---- fragments ----
  // world pos, velocity, scale (m), colour
  fragment(x, y, z, vx, vy, vz, size, r, g, b) {
    const i = this.fhead;
    this.fhead = (i + 1) % this.nf;
    const o = this.origin, k = i * 3;
    this.fp[k] = x - o.x; this.fp[k + 1] = y - o.y; this.fp[k + 2] = z - o.z;
    this.fv[k] = vx; this.fv[k + 1] = vy; this.fv[k + 2] = vz;
    this.fq[i].set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
    this.fw[i].set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(30);
    this.fs[i] = size;
    this.fstate[i] = 1;
    this.fage[i] = 0;
    this.frags.setColorAt(i, this._col.setRGB(r, g, b));
    this.frags.instanceColor.needsUpdate = true;
  }

  rebase(dx, dy, dz) {
    for (let i = 0; i < this.nf; i++) { const k = i * 3; this.fp[k] -= dx; this.fp[k + 1] -= dy; this.fp[k + 2] -= dz; }
    for (let i = 0; i < this.nf; i++) if (this.fstate[i]) this._fragMatrix(i);
    this.frags.instanceMatrix.needsUpdate = true;
  }

  _fragMatrix(i) {
    const k = i * 3, s = this.fs[i];
    _m.compose(_a.set(this.fp[k], this.fp[k + 1], this.fp[k + 2]), this.fq[i], _s.set(s, s, s));
    this.frags.setMatrixAt(i, _m);
  }

  update(dt) {
    if (dt <= 0) return;
    const n = Math.min(4, Math.ceil(dt / (1 / 120)));
    const h = dt / n;
    for (const b of this.bodies) {
      if (!b.active || b.sleep) continue;
      b.age += dt;
      for (let s = 0; s < n; s++) this._stepBody(b, h);
    }
    this._updateFrags(dt);
  }

  _stepBody(b, h) {
    const o = b.obj;
    // gravity + quadratic air drag
    b.v.y -= G * h;
    const sp = b.v.length();
    if (sp > 0) b.v.multiplyScalar(Math.max(0, 1 - b.cd * sp * h));
    o.position.addScaledVector(b.v, h);
    // orientation
    _q.set(b.w.x * h * 0.5, b.w.y * h * 0.5, b.w.z * h * 0.5, 0).multiply(o.quaternion);
    o.quaternion.set(o.quaternion.x + _q.x, o.quaternion.y + _q.y, o.quaternion.z + _q.z, o.quaternion.w + _q.w).normalize();
    // ground
    const gnd = this.world?.groundAt ? this.world.groundAt(o.position.x, o.position.z) : null;
    const gh = gnd ? gnd.height : 0;
    if (o.position.y - b.radius > gh + 0.05) { b.still = 0; return; }
    const water = !!gnd?.water;
    let maxPen = 0, touching = false;
    const mu = water ? 0.05 : gnd?.paved ? 0.55 : 0.75;
    for (let i = 0; i < 8; i++) {
      const C = CORNERS[i];
      _r.set(C[0] * b.h.x, C[1] * b.h.y, C[2] * b.h.z).applyQuaternion(o.quaternion);
      const pen = gh - (o.position.y + _r.y);
      if (pen <= 0) continue;
      touching = true;
      if (water) {
        // buoyancy per submerged corner + strong water drag
        const f = Math.min(pen, 0.5) * 2.2 * G * b.float * h / 8;
        b.v.y += f * 8;
        _v.crossVectors(b.w, _r).add(b.v);
        _t.copy(_v).multiplyScalar(-Math.min(1, 1.2 * h));
        b.v.addScaledVector(_t, 1 / 8);
        _a.crossVectors(_r, _t).multiplyScalar(0.3 / 8);
        b.w.add(b.applyInvI(_a).multiplyScalar(1 / b.invM));
        continue;
      }
      if (pen > maxPen) maxPen = pen;
      // velocity of the contact point
      _v.crossVectors(b.w, _r).add(b.v);
      const vn = _v.y;
      if (vn >= 0) continue;
      // normal impulse
      _a.crossVectors(_r, _n);
      b.applyInvI(_a);
      _b.crossVectors(_a, _r);
      const kn = b.invM + _b.y;
      const e = vn < -2 ? 0.28 : 0.05;
      const jn = (-(1 + e) * vn) / kn;
      b.v.y += jn * b.invM;
      _a.crossVectors(_r, _n).multiplyScalar(jn);
      b.w.add(b.applyInvI(_a));
      if (vn < -3 && this.onHit) { _c.copy(o.position).add(_r); this.onHit(_c, -vn, gnd?.surface, gnd); }
      // friction impulse
      _v.crossVectors(b.w, _r).add(b.v);
      _t.set(_v.x, 0, _v.z);
      const vt = _t.length();
      if (vt > 1e-4) {
        _t.multiplyScalar(1 / vt);
        _a.crossVectors(_r, _t);
        b.applyInvI(_a);
        _b.crossVectors(_a, _r);
        const kt = b.invM + _b.dot(_t);
        const jt = Math.min(vt / kt, mu * jn);
        b.v.addScaledVector(_t, -jt * b.invM);
        _a.crossVectors(_r, _t).multiplyScalar(-jt);
        b.w.add(b.applyInvI(_a));
      }
    }
    if (maxPen > 0) o.position.y += maxPen * 0.6;
    if (touching) {
      b.w.multiplyScalar(Math.max(0, 1 - (water ? 1.5 : 0.8) * h));
      if (water) {
        b.v.x *= 1 - 0.8 * h; b.v.z *= 1 - 0.8 * h;
        b.inWater = true;
        if (b.float < 0.35) b.float = Math.max(0, b.float - 0.01 * h); // waterlogged parts slowly sink
      }
      const slow = b.v.lengthSq() < 0.04 && b.w.lengthSq() < 0.09;
      b.still = slow ? b.still + h : 0;
      if (b.still > 0.6 && !water) { b.sleep = true; b.v.set(0, 0, 0); b.w.set(0, 0, 0); }
    } else b.still = 0;
  }

  _updateFrags(dt) {
    let dirty = false;
    const o = this.origin;
    for (let i = 0; i < this.nf; i++) {
      const st = this.fstate[i];
      if (st !== 1) continue;
      dirty = true;
      const k = i * 3;
      this.fage[i] += dt;
      this.fv[k + 1] -= G * dt;
      const dr = 1 - Math.min(1, 0.25 * dt * Math.hypot(this.fv[k], this.fv[k + 1], this.fv[k + 2]) / (1 + this.fs[i] * 10));
      this.fv[k] *= dr; this.fv[k + 1] *= dr; this.fv[k + 2] *= dr;
      this.fp[k] += this.fv[k] * dt; this.fp[k + 1] += this.fv[k + 1] * dt; this.fp[k + 2] += this.fv[k + 2] * dt;
      const w = this.fw[i];
      const ang = w.length() * dt;
      if (ang > 1e-5) { _q.setFromAxisAngle(_a.copy(w).multiplyScalar(1 / w.length()), ang); this.fq[i].premultiply(_q); }
      const gnd = this.world?.groundAt ? this.world.groundAt(this.fp[k] + o.x, this.fp[k + 2] + o.z) : null;
      const gh = (gnd ? gnd.height : 0) - o.y + this.fs[i] * 0.06;
      if (this.fp[k + 1] < gh) {
        if (gnd?.water) {
          // sinks: hide once under
          this.fv[k] *= 0.8; this.fv[k + 2] *= 0.8; this.fv[k + 1] = Math.max(this.fv[k + 1] * 0.5, -0.3);
          if (this.fp[k + 1] < gh - 0.4) { this.fstate[i] = 0; this.frags.setMatrixAt(i, this._zero); continue; }
        } else {
          this.fp[k + 1] = gh;
          const vy = -this.fv[k + 1];
          this.fv[k + 1] = vy > 1 ? vy * 0.3 : 0;
          const fr = gnd?.paved ? 0.7 : 0.45;
          this.fv[k] *= fr; this.fv[k + 2] *= fr;
          w.multiplyScalar(0.5);
          if (vy < 1 && this.fv[k] * this.fv[k] + this.fv[k + 2] * this.fv[k + 2] < 0.25) {
            // lie flat-ish
            this.fstate[i] = 2;
            const e = _a.set(0, 1, 0).applyQuaternion(this.fq[i]);
            _q.setFromUnitVectors(e, _b.set(0, e.y >= 0 ? 1 : -1, 0));
            this.fq[i].premultiply(_q);
          }
        }
      }
      this._fragMatrix(i);
    }
    if (dirty) this.frags.instanceMatrix.needsUpdate = true;
  }
}

// bounding box of all meshes under `node`, in node's local frame
const _inv = new THREE.Matrix4(), _bb = new THREE.Box3();
function localBox(node) {
  if (node.userData.localBox) return node.userData.localBox;
  const box = new THREE.Box3();
  _inv.copy(node.matrixWorld).invert();
  node.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    _bb.copy(o.geometry.boundingBox).applyMatrix4(_m.multiplyMatrices(_inv, o.matrixWorld));
    box.union(_bb);
  });
  if (box.isEmpty()) box.set(new THREE.Vector3(-0.2, -0.2, -0.2), new THREE.Vector3(0.2, 0.2, 0.2));
  node.userData.localBox = box;
  return box;
}
