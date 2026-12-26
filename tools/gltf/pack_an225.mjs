// An-225 Mriya (Sketchfab "Antonov An-225 Mriya" by Giallovero, CC-BY-4.0): _dbg/an225/scene.gltf -> assets/models/an225.glb
// Keeps the skin + the 9 clips; decimates the over-detailed wheel bolts / main gear legs / wheels; drops constant
// animation channels that only restate the rest pose (each Sketchfab clip writes every bone).
// Usage (repo root): node tools/gltf/pack_an225.mjs
import path from 'path';
import { fileURLToPath } from 'url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, simplify, dedup, prune } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
await MeshoptSimplifier.ready;
const doc = await io.read(path.join(root, '_dbg/an225/scene.gltf'));
const tris = (m) => m.listPrimitives().reduce((b, p) => b + (p.getIndices() ? p.getIndices().getCount() : p.getAttribute('POSITION').getCount()) / 3, 0);
// mesh name -> keep ratio
const RATIO = { Object_32: 0.1, Object_33: 0.15, Object_25: 0.35, Object_29: 0.45, Object_30: 0.45, Object_31: 0.15, Object_26: 0.6, Object_24: 0.7 };
let before = 0, after = 0;
for (const m of doc.getRoot().listMeshes()) before += tris(m);
await doc.transform(dedup(), weld());
for (const m of doc.getRoot().listMeshes()) {
  const r = RATIO[m.getName()];
  if (!r) continue;
}
// simplify only the listed meshes: temporarily tag the others
const { simplifyPrimitive } = await import('@gltf-transform/functions');
for (const m of doc.getRoot().listMeshes()) {
  const r = RATIO[m.getName()];
  if (!r) continue;
  for (const p of m.listPrimitives()) simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio: r, error: 0.004, lockBorder: false });
}
// constant channels (all keyframes equal to the node's rest value) carry no motion
let dropped = 0;
for (const a of doc.getRoot().listAnimations()) {
  for (const ch of a.listChannels()) {
    const s = ch.getSampler(), out = s.getOutput().getArray(), n = s.getOutput().getElementSize(), cnt = s.getOutput().getCount();
    let varies = false;
    for (let i = 1; i < cnt && !varies; i++) for (let k = 0; k < n; k++) if (Math.abs(out[i * n + k] - out[k]) > 1e-5) { varies = true; break; }
    if (varies) continue;
    const node = ch.getTargetNode(), p = ch.getTargetPath();
    const rest = p === 'translation' ? node.getTranslation() : p === 'rotation' ? node.getRotation() : p === 'scale' ? node.getScale() : null;
    if (rest && rest.every((v, k) => Math.abs(v - out[k]) < 1e-4)) { ch.dispose(); dropped++; }
  }
}
await doc.transform(prune());
for (const m of doc.getRoot().listMeshes()) after += tris(m);
await io.write(path.join(root, 'assets/models/an225.glb'), doc);
console.log(`tris ${Math.round(before)} -> ${Math.round(after)}, dropped ${dropped} constant channels`);
