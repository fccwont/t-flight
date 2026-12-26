// Baked daylight for cockpits that are put together in the page (own panels + imported parts) and not in one glb file:
// light of the sky, of the ground and from wall to wall per vertex, worked out by tools/gltf/pagecabin.mjs and stored part by
// part in assets/models/<id>_cabin.bin; read by sim/aircraft/cabinLight.js.
//   tagParts(root)                       numbers the meshes; same call, same place in the tool's run and in the game
//   const cab = await pageCabin(root, url, { key, gain, soft })   null without a (fitting) file: the old look stays
// File: u32 length of the JSON, JSON { parts: [{ k: key, n: vertices, lit, pos?, nor?, uv?, idx?, big?, tris? }] }, numbers.
// Parts with large plain triangles bring a finer geometry of their own (pos .. idx).
import * as THREE from 'three';
import { CabinLight } from './cabinLight.js';

export function tagParts(root) { let i = 0; root.traverse((o) => { if (o.isMesh) o.userData.cab = i++; }); return i; }
const byTag = (o) => (o.userData.cab === undefined ? null : `${o.userData.cab}#${o.geometry.attributes.position.count}`);

export async function pageCabin(root, url, { key = byTag, gain = 2.1, soft = 0.6, floor = 0.032, flood = null, least = 0.8 } = {}) {
  let buf; try { const r = await fetch(url); if (!r.ok) return null; buf = await r.arrayBuffer(); } catch { return null; }
  const n = new DataView(buf).getUint32(0, true), H = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))), at = 4 + n + ((4 - ((n + 4) % 4)) % 4);
  const parts = new Map(H.parts.map((p) => [p.k, p])), lit = new Map(), dark = [];
  root.traverse((o) => {
    if (!o.isMesh || !o.geometry?.attributes?.position) return;
    const p = parts.get(key(o)); if (p && !Array.isArray(o.material) && o.material.isMeshStandardMaterial) lit.set(o, p); else dark.push(o);
  });
  if (!lit.size || lit.size < H.parts.length * least) { if (H.parts.length) console.warn(`baked cabin light does not fit any more: ${lit.size} of ${H.parts.length} parts (${url})`); return null; }
  const cab = new CabinLight({ gain, soft, floor }), used = new Set([...lit.keys()].map((o) => o.material)), left = dark.filter((o) => [].concat(o.material).some((m) => used.has(m)));
  for (const [o, p] of lit) {
    const L = new THREE.BufferAttribute(new Uint8Array(buf, at + p.lit, p.n * 4), 4, true);
    if (p.pos == null) { o.geometry = o.geometry.clone(); o.geometry.setAttribute('_lit', L); } else {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(buf, at + p.pos, p.n * 3), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(buf, at + p.nor, p.n * 3), 3, true));
      if (p.uv != null) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(buf, at + p.uv, p.n * 2), 2));
      g.setIndex(new THREE.BufferAttribute(p.big ? new Uint32Array(buf, at + p.idx, p.tris * 3) : new Uint16Array(buf, at + p.idx, p.tris * 3), 1)); g.setAttribute('_lit', L); o.geometry = g;
    }
  }
  // parts without light of their own that share a paint with lit ones (moving bits, things added later): next to the cabin they
  // take the light of the nearest surface, elsewhere (outside skin) they keep a copy of the old material
  const own = new Map(), near = [], box = new THREE.Box3(), q = new THREE.Box3(); root.updateMatrixWorld(true); for (const o of lit.keys()) box.union(q.setFromObject(o)); box.expandByScalar(0.1);
  for (const o of left) { if (Array.isArray(o.material) || !box.containsBox(q.setFromObject(o))) { o.material = Array.isArray(o.material) ? o.material.map((m) => copy(m)) : copy(o.material); } else near.push(o); }
  function copy(m) { if (!used.has(m)) return m; if (!own.has(m)) { const c = m.clone(); c.onBeforeCompile = m.onBeforeCompile; c.customProgramCacheKey = m.customProgramCacheKey; own.set(m, c); if (flood?.includes?.(m)) flood.push(c); } return own.get(m); }
  for (const m of used) { m.userData.keepColor = true; cab.light(m); }
  if (near.length) cab.adopt(root, near);
  cab.count = { lit: lit.size, near: near.length, copies: own.size, missing: H.parts.length - lit.size };
  return cab;
}
