// FlightGear F-16 cockpit parts (GPL-2.0, assets/models/f16_parts.glb, tools/gltf/pack_f16parts.mjs): side consoles, throttle and
// ejection seat, dropped into the jets that have no FlightGear office of their own (F-117, SR-71, B-2).
//   await loadF16Parts()   before the cockpit is built (false when the file is missing: the cockpit keeps its own consoles)
//   f16Part(cp, name, [x, y, z], opts)   part copy hung on cp.group, offset from the F-16 frame (x right, y up, z aft)
//   f16Zones(cp, offset, { box: [label, act] })   click boxes on named FG switches
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

let P = null;
export async function loadF16Parts() {
  if (P) return true;
  if (/[?&]pit=proc/.test(location.search)) return false;
  try {
    const g = await new GLTFLoader().loadAsync(new URL('../../assets/models/f16_parts.glb', import.meta.url).href);
    P = { scene: g.scene, boxes: g.scene.userData.boxes || g.userData.boxes || {} };
  } catch (e) { console.warn('F-16 cockpit parts', e); return false; }
  return true;
}
export const hasF16 = () => !!P;

const mats = new Map();
function material(src, o) {
  const key = src.uuid + '|' + (o.tint || '') + '|' + (o.lit ?? '');
  if (mats.has(key)) return mats.get(key);
  const m = src.clone();
  m.envMapIntensity = o.env ?? 0.35; m.roughness = 0.8;
  if (o.tint) m.color.setHex(o.tint);
  if (m.map) m.map.anisotropy = 8;
  if (o.lit && m.map) { // white legends lit from behind at night (the cockpits drive every userData.panelLit material)
    m.emissiveMap = m.map; m.emissive = new THREE.Color(o.lit); m.emissiveIntensity = 0; m.userData.panelLit = true;
    m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#ifdef USE_EMISSIVEMAP\n totalEmissiveRadiance *= diffuseColor.rgb * smoothstep( 0.4, 0.8, dot( diffuseColor.rgb, vec3( 0.333 ) ) );\n#endif'); };
    m.customProgramCacheKey = () => 'f16part-lit';
  }
  mats.set(key, m);
  return m;
}

export function f16Part(cp, name, at, o = {}) {
  const src = P?.scene.getObjectByName(name), g = new THREE.Group();
  g.position.set(...at); g.name = 'f16-' + name;
  (o.parent || cp.group).add(g);
  src?.traverse((q) => {
    if (!q.isMesh) return;
    const tint = /cushion/.test(q.material.name) ? o.cushion : o.tint;
    g.add(new THREE.Mesh(q.geometry, material(q.material, { ...o, tint })));
  });
  return g;
}

// the throttle on its own hinge: rotation.x follows cp's lever (set(0..1))
export function f16Throttle(cp, at, label) {
  const HINGE = [-0.51, 0.06, -4.3], piv = new THREE.Group();
  piv.position.set(at[0] + HINGE[0], at[1] + HINGE[1], at[2] + HINGE[2]); cp.group.add(piv);
  f16Part(cp, 'thr', HINGE.map((v) => -v), { parent: piv });
  cp.clickables.push({ obj: piv, label, drag: 'throttle' });
  piv.userData.set = (t) => { piv.rotation.x = 0.3 - t * 0.62; };
  piv.userData.set(0);
  return piv;
}

const hit = new THREE.MeshBasicMaterial();
export function f16Zones(cp, at, map) {
  for (const [k, [label, act]] of Object.entries(map)) {
    const b = P?.boxes[k]; if (!b) { console.warn('f16 zone', k); continue; }
    const s = [0, 1, 2].map((i) => Math.max(0.02, b[i + 3] - b[i] + 0.004)), m = new THREE.Mesh(new THREE.BoxGeometry(...s), hit);
    m.position.set(...[0, 1, 2].map((i) => (b[i] + b[i + 3]) / 2 + at[i])); m.visible = false;
    cp.group.add(m); cp.clickables.push({ obj: m, label, act });
  }
}

// our own panels the parts replace: hidden, their click targets dropped (the switch objects stay for update())
export function retire(cp, groups) {
  const under = (o) => { for (let q = o; q; q = q.parent) if (groups.includes(q)) return true; return false; };
  cp.clickables = cp.clickables.filter((c) => !under(c.obj));
  for (const g of groups) { g.visible = false; g.parent?.remove(g); }
}
