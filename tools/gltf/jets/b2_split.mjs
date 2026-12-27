// The throttles of the B-2 deck come from the C-17 cockpit by Delta Simulations (CC BY-NC 4.0), the other foreign parts from GPL
// aircraft. They stay in files of their own: b2_pit.glb (GPL parts and T-Flight) and b2_levers.glb. FGRig.load() takes both.
//   node tools/gltf/jets/b2_split.mjs            (after node tools/gltf/pack_jetpit.mjs b2)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../assets/models'), IN = path.join(DIR, 'b2_pit.glb'), NC = /^b2_levers$/;
await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const count = (d) => { let t = 0; for (const n of d.getRoot().listNodes()) for (const p of n.getMesh()?.listPrimitives() || []) t += p.getIndices().getCount() / 3; return t; };
const src = fs.readFileSync(IN), all = count(await io.readBinary(src)); let sum = 0;
for (const [file, want] of [['b2_levers.glb', true], ['b2_pit.glb', false]]) {
  const d = await io.readBinary(src), R = d.getRoot();
  for (const m of R.listMeshes()) { for (const p of m.listPrimitives()) if (NC.test(p.getMaterial()?.getName() || '') !== want) p.dispose(); if (!m.listPrimitives().length) m.dispose(); }
  // parts that are empty now go; the node 'animated' and nodes that were kept empty on purpose (zones, lamps) stay in b2_pit.glb
  if (want) { const a = R.listNodes().find((n) => n.getName() === 'animated'); for (const n of a?.listChildren() || []) { let has = !!n.getMesh(); n.traverse((q) => { if (q.getMesh()) has = true; }); if (!has) n.dispose(); } }
  else { const lev = new Set(); const o = await io.readBinary(src); for (const n of o.getRoot().listNodes()) { const L = []; n.traverse((q) => { for (const p of q.getMesh()?.listPrimitives() || []) L.push(NC.test(p.getMaterial()?.getName() || '')); }); if (L.length && L.every(Boolean) && n.getExtras().obj) lev.add(`${n.getExtras().inst}|${n.getExtras().obj}`); } for (const n of R.listNodes()) { const e = n.getExtras(); if (e.obj && lev.has(`${e.inst}|${e.obj}`)) n.dispose(); } }
  await d.transform(prune({ keepAttributes: true, keepLeaves: !want })); const t = count(d); sum += t; const b = await io.writeBinary(d); fs.writeFileSync(path.join(DIR, file), b); console.log(file, t, 'triangles', (b.length / 1e6).toFixed(2), 'MB', R.listMaterials().map((m) => m.getName()).join(' '));
}
if (sum !== all) throw new Error(`triangles lost: ${all} -> ${sum}`);
