// Automatic level of detail by screen size for the jets page: every mesh in the scene whose bounding sphere would cover
// less than ~2 pixels on screen is not drawn (and casts no shadow). One rule for everything: parked aircraft, windsocks
// and lights of a far airfield, the carrier's deck clutter, the small parts of a far tanker / bandit / enemy base, the
// cockpit switches seen from outside. The terrain / tree / cloud systems have their own LOD and are left alone
// (instanced meshes, points, and objects that opt out of frustum culling are skipped).
// Hiding works on render layers, not on .visible, so code that animates visibility is never fought with: a hidden mesh
// moves to layer HIDE; the camera, the shadow cameras and the cockpit pointer ray only see layer 0.
// The mesh list is refreshed about once a second; meshes are tested in slices every frame (bounded CPU).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const HIDE = 5;
const _s = new THREE.Sphere(), _v = new THREE.Vector3();

export class AutoLOD {
  constructor({ scene, camera, renderer, minPx = 2 }) {
    Object.assign(this, { scene, camera, renderer, minPx });
    this.list = [];
    this.i = 0;
    this.listT = 0;
    this.enabled = true;
    this.hidden = 0;
    this._sz = new THREE.Vector2();
  }

  _collect() {
    const out = [];
    this.scene.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || o.frustumCulled === false || o.userData.noLOD) return;
      if (!o.geometry?.attributes?.position) return;
      out.push(o);
    });
    // anything dropped from the list must be visible again
    const keep = new Set(out);
    for (const o of this.list) if (!keep.has(o) && o.layers.mask === 1 << HIDE) o.layers.set(0);
    this.list = out;
  }

  update(dt) {
    this.listT -= dt;
    if (this.listT <= 0) { this.listT = 1; this._collect(); }
    const L = this.list;
    if (!L.length) return;
    const cam = this.camera;
    if (!this.enabled) { for (const o of L) if (o.layers.mask === 1 << HIDE) o.layers.set(0); return; }
    // pixels per unit of (radius / distance)
    const H = this.renderer.getDrawingBufferSize(this._sz).y;
    const K = H / (2 * Math.tan(((cam.fov || 60) * Math.PI) / 360));
    const cp = cam.getWorldPosition(_v.set(0, 0, 0)).clone();
    const n = Math.min(L.length, 700); // meshes tested this frame
    let hidden = 0;
    for (let k = 0; k < n; k++) {
      const o = L[this.i++ % L.length];
      const mask = o.layers.mask;
      if (mask !== 1 && mask !== 1 << HIDE) continue; // someone else's layer setup: leave it
      const g = o.geometry;
      if (!g.boundingSphere) g.computeBoundingSphere();
      if (!g.boundingSphere || !isFinite(g.boundingSphere.radius)) continue;
      _s.copy(g.boundingSphere).applyMatrix4(o.matrixWorld);
      const d = Math.max(_s.center.distanceTo(cp) - _s.radius, 0.01);
      const small = (_s.radius * K) / d < this.minPx;
      if (small) { if (mask === 1) o.layers.set(HIDE); hidden++; }
      else if (mask !== 1) o.layers.set(0);
    }
    this.hidden = hidden;
  }
}

// ---- static batching -------------------------------------------------------------------------------------------
// Cockpits are built from hundreds of small meshes (panel bodies, screws, knobs, keys, breakers) that never move and
// share a handful of materials: merge every group of static meshes with the same material into one mesh. Anything
// that moves or is clicked (switches, buttons, levers, sticks, screens, hover targets) stays a separate object.

// objects of a cockpit that must stay separate: everything its controller references
export function dynamicObjects(cp) {
  const out = new Set();
  const add = (v, depth = 0) => {
    if (!v || depth > 3) return;
    if (v.isObject3D) { if (v !== cp.group) out.add(v); return; }
    if (Array.isArray(v)) { for (const x of v) add(x, depth + 1); return; }
    if (typeof v === 'object' && !v.isMaterial && !v.isTexture && !v.isBufferGeometry && !(v instanceof HTMLElement) && !ArrayBuffer.isView(v)) for (const x of Object.values(v)) add(x, depth + 1);
  };
  for (const [k, v] of Object.entries(cp)) {
    if (['group', 'body', 'fm', 'world', 'renderer', 'scene', 'mfd', 'ctl', 'state', 'glow'].includes(k)) continue;
    add(v);
  }
  return out;
}

export function batchStatic(root, dynamic = new Set()) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const isDyn = (o) => { for (let p = o; p && p !== root; p = p.parent) if (dynamic.has(p)) return true; return false; };
  const groups = new Map();
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || Array.isArray(o.material) || !o.visible || isDyn(o)) return;
    const g = o.geometry;
    if (!g?.attributes?.position || g.morphAttributes?.position) return;
    const key = o.material.uuid + '|' + Object.keys(g.attributes).sort().join(',') + '|' + (o.renderOrder || 0);
    (groups.get(key) || groups.set(key, []).get(key)).push(o);
  });
  let merged = 0, removed = 0;
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const allIdx = list.every((o) => o.geometry.index); // keep indexed when possible (memory: 3x fewer vertices)
    const geos = list.map((o) => {
      let g = o.geometry.index && !allIdx ? o.geometry.toNonIndexed() : o.geometry.clone();
      g.morphAttributes = {};
      return g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    });
    const geo = mergeGeometries(geos, false);
    if (!geo) continue;
    const m = new THREE.Mesh(geo, list[0].material);
    m.castShadow = list.some((o) => o.castShadow); m.receiveShadow = list.some((o) => o.receiveShadow);
    m.renderOrder = list[0].renderOrder;
    m.name = 'batched';
    root.add(m);
    for (const o of list) { o.parent?.remove(o); }
    for (const g of geos) g.dispose();
    merged++; removed += list.length;
  }
  return { merged, removed };
}
