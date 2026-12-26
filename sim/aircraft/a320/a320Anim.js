// FlightGear animation records of the imported A320 exterior (assets/models/a320.glb, node.userData.fg written by
// tools/gltf/ac2glb.mjs --fgtree: rotate / translate / spin / locked-track / lt-slave with centres + axes already in
// the pit frame) evaluated into one matrix per object. FG order: the first record is the innermost transform.
//   rotate / translate / spin as in b744Anim.js; locked-track = FG SGTrackToAnimation (gear side stays, drag struts,
//   lock stays, torque links): the object turns about its centre around the lock axis so that its track axis points at
//   the target object's (animated) target centre; with a slave the pair solves the 2-bone triangle (scissor links),
//   the slave turning about its own centre ('lt-slave' record directly above the slave node).
import * as THREE from 'three';
import { interp, evalExpr, recValue } from '../b744/b744Anim.js';

export { interp, evalExpr, recValue };
const DEG = Math.PI / 180;
const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const _q = new THREE.Quaternion(), _a = new THREE.Vector3(), _T = new THREE.Matrix4(), _R = new THREE.Matrix4(), _Ti = new THREE.Matrix4();
const _inv = new THREE.Matrix4(), _p = new THREE.Vector3(), _d = new THREE.Vector3();

function rotAbout(out, c, axis, rad) {
  _q.setFromAxisAngle(axis, rad);
  return out.makeTranslation(c.x, c.y, c.z).multiply(_R.makeRotationFromQuaternion(_q)).multiply(_Ti.makeTranslation(-c.x, -c.y, -c.z));
}
const sss = (s1, s2, opp) => { const c = (s1 * s1 + s2 * s2 - opp * opp) / (2 * s1 * s2); return c <= -1 ? Math.PI : c >= 1 ? 0 : Math.acos(c); };

// constants of a locked-track record (FG UpdateCallback constructor)
function ltSetup(a) {
  if (a._k) return a._k;
  const c = V(a.c || [0, 0, 0]), lock = V(a.lock || [0, 1, 0]).normalize(), tc = V(a.ltc || [0, 0, 0]);
  const k = { c, lock, tc, rootLen: 0, slaveLen: 0, rootInit: 0, slaveInit: 0 };
  let track = a.track ? V(a.track) : tc.clone().sub(c);
  if (a.sc) {
    k.sc = V(a.sc);
    k.rootLen = k.sc.distanceTo(c);
    k.slaveLen = tc.distanceTo(k.sc);
    const dist = tc.distanceTo(c);
    k.rootInit = sss(k.rootLen, dist, k.slaveLen);
    k.slaveInit = sss(k.rootLen, k.slaveLen, dist) - Math.PI;
    track = tc.clone().sub(c);
  }
  track.addScaledVector(lock, -lock.dot(track));
  if (track.lengthSq() < 1e-12) track.set(Math.abs(lock.x) < 0.1 ? 1 : 0, Math.abs(lock.x) < 0.1 ? 0 : 1, 0);
  k.track = track.normalize();
  k.up = new THREE.Vector3().crossVectors(lock, k.track);
  return (a._k = k);
}

// root / slave angles of a locked-track record; outer = transforms above the record, target = target object matrix
function ltAngles(a, outer, target) {
  const k = ltSetup(a);
  _p.copy(k.tc);
  if (target) _p.applyMatrix4(target);
  _p.applyMatrix4(_inv.copy(outer).invert());
  _d.copy(_p).sub(k.c);
  _d.addScaledVector(k.lock, -k.lock.dot(_d));
  let root = -k.rootInit + Math.atan2(_d.dot(k.up), _d.dot(k.track)), slave = -k.slaveInit;
  if (k.rootLen > 0) {
    const dist = _d.length();
    if (dist < k.rootLen + k.slaveLen) {
      root += sss(k.rootLen, dist, k.slaveLen);
      slave += sss(k.rootLen, k.slaveLen, dist) - Math.PI;
    }
  }
  return { root, slave, k };
}

// recs -> out (Matrix4). st: per-object state { spin: [] }; ctx.target(name) -> that object's current matrix (or null
// = unanimated); spinFn(rec) -> absolute spin angle (deg) or null
export function fgMatrix(recs, get, st, dt, out, spinFn, ctx) {
  const n = recs.length;
  const L = st.L || (st.L = []), O = st.O || (st.O = []);
  let hasLT = false;
  for (let i = 0; i < n; i++) {
    const a = recs[i];
    const m = L[i] || (L[i] = new THREE.Matrix4());
    m.identity();
    if (a.t === 'rotate' || a.t === 'spin') {
      let ang;
      if (a.t === 'spin') {
        const own = spinFn?.(a);
        if (own != null) ang = own;
        else { st.spin[i] = ((st.spin[i] || 0) + (a.p ? get(a.p) : 0) * (a.f ?? 1) * 6 * dt) % 360; ang = st.spin[i]; }
      } else ang = recValue(a, get);
      if (!ang) continue;
      const c = a.c || [0, 0, 0];
      _a.set(...(a.a || [0, 0, 1])).normalize();
      rotAbout(m, _p.set(c[0], c[1], c[2]), _a, ang * DEG);
    } else if (a.t === 'translate') {
      const d = recValue(a, get);
      if (!d) continue;
      _a.set(...(a.a || [0, 0, 1])).normalize();
      m.makeTranslation(_a.x * d, _a.y * d, _a.z * d);
    } else if (a.t === 'locked-track' || a.t === 'lt-slave') hasLT = true;
  }
  // outermost -> innermost: O[i] = product of the records above i (the frame a locked-track works in)
  const acc = out.identity();
  for (let i = n - 1; i >= 0; i--) {
    const a = recs[i];
    (O[i] || (O[i] = new THREE.Matrix4())).copy(acc);
    if (hasLT && a.t === 'locked-track') {
      const { root, k } = ltAngles(a, O[i], a.tgt ? ctx?.target?.(a.tgt) : null);
      rotAbout(L[i], k.c, k.lock, root);
    } else if (hasLT && a.t === 'lt-slave') {
      let j = i + 1;
      while (j < n && !(recs[j].t === 'locked-track' && recs[j].id === a.id)) j++;
      if (j < n) {
        // the root record (above this one) has its frame O[j] already
        const r = recs[j], { slave } = ltAngles(r, O[j], r.tgt ? ctx?.target?.(r.tgt) : null);
        const k = ltSetup(r);
        rotAbout(L[i], k.sc, k.lock, slave);
      }
    }
    acc.multiply(L[i]);
  }
  return out;
}
