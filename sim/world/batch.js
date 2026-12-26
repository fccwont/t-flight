// Draw-call batching for static procedural props: merge every plain Mesh below `root` that shares a material (and
// attribute layout / shadow flags) into one mesh, with the transforms baked relative to `root`. Integrated GPUs (and
// the CPU cost of ~25 µs per three.js draw call through ANGLE) make 100 tiny boxes far more expensive than one mesh.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const STD = ['position', 'normal', 'uv', 'color', 'uv1', 'uv2', 'tangent'];

export function mergeStatic(root, { minGroup = 2 } = {}) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const groups = new Map();
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || Array.isArray(o.material) || !o.visible) return;
    if (o.morphAttributes && Object.keys(o.geometry.morphAttributes || {}).length) return;
    if (o.userData.noMerge || o.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender) return;
    const g = o.geometry;
    if (Object.keys(g.attributes).some((k) => !STD.includes(k))) return; // custom shader attributes: leave alone
    const sig = Object.keys(g.attributes).sort().map((k) => k + g.attributes[k].itemSize).join(',') + (g.index ? 'i' : 'n');
    const key = `${o.material.uuid}|${sig}|${o.castShadow}|${o.receiveShadow}|${o.renderOrder}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(o);
  });
  const m = new THREE.Matrix4();
  let merged = 0;
  for (const list of groups.values()) {
    if (list.length < minGroup) continue;
    const geos = list.map((o) => {
      const g = o.geometry.clone();
      g.morphAttributes = {};
      g.applyMatrix4(m.multiplyMatrices(inv, o.matrixWorld));
      return g;
    });
    // all-or-nothing index layout
    const anyIdx = geos.some((g) => g.index);
    const ready = anyIdx ? geos.map((g) => (g.index ? g : (g.setIndex([...Array(g.attributes.position.count).keys()]), g))) : geos;
    for (const g of ready) g.clearGroups();
    const geo = mergeGeometries(ready, false);
    if (!geo) continue;
    const src = list[0];
    const mesh = new THREE.Mesh(geo, src.material);
    mesh.castShadow = src.castShadow; mesh.receiveShadow = src.receiveShadow; mesh.renderOrder = src.renderOrder;
    mesh.name = 'merged';
    for (const o of list) { o.parent.remove(o); o.geometry.dispose(); }
    root.add(mesh);
    merged += list.length - 1;
  }
  // drop now-empty groups
  const empty = [];
  root.traverse((o) => { if (o !== root && !o.isMesh && !o.isPoints && !o.isLine && !o.isLight && o.children.length === 0 && o.type === 'Group') empty.push(o); });
  for (const o of empty) o.parent?.remove(o);
  return merged;
}
