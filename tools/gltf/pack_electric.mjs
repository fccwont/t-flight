// Packs the Poly Haven job-site props for the electrician game into single .glb files.
//   assets/electric/models/<name>/<name>.gltf  ->  assets/electric/glb/<name>.glb   (1k jpeg textures, light decimation)
// Usage (from repo root): node tools/gltf/pack_electric.mjs [model_name]
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, simplify, dedup, prune, textureCompress } from '@gltf-transform/functions';
import sharp from 'sharp';
import { MeshoptSimplifier } from 'meshoptimizer';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const src = path.join(root, 'assets/electric/models'), out = path.join(root, 'assets/electric/glb');
fs.mkdirSync(out, { recursive: true });
const DEFAULT_BUDGET = 20000;
// exterior clutter is cloned many times (grass clumps, cement bags, crates): keep those light
const BUDGET = {
  grass_medium_01: 2500, grass_medium_02: 2500, weed_plant_02: 2500, nettle_plant: 2500, fern_02: 2500, dandelion_01: 2000,
  shrub_02: 7000, shrub_03: 7000, shrub_04: 7000, modular_chainlink_fence: 6000, cement_bag: 2500, plastic_crate_01: 3000,
  old_tyre: 3000, trashbag: 2500, wooden_crate_01: 2500, metal_jerrycan: 2500, Barrel_01: 2500, covered_car: 12000,
  concrete_road_barrier: 3000, boulder_01: 4000, tree_stump_01: 4000, street_lamp_01: 5000, metal_trash_can: 4000,
};
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
await MeshoptSimplifier.ready;
const tris = (doc) => doc.getRoot().listMeshes().reduce((a, m) => a + m.listPrimitives().reduce((b, p) => {
  const idx = p.getIndices();
  return b + (idx ? idx.getCount() : p.getAttribute('POSITION').getCount()) / 3;
}, 0), 0);
const only = process.argv[2];   // optional: pack a single model
for (const name of fs.readdirSync(src)) {
  if (only && name !== only) continue;
  const file = path.join(src, name, name + '.gltf');
  if (!fs.existsSync(file)) continue;
  const doc = await io.read(file);
  const before = tris(doc), ratio = Math.min(1, (BUDGET[name] ?? DEFAULT_BUDGET) / before);
  const steps = [dedup(), weld()];
  if (ratio < 1) steps.push(simplify({ simplifier: MeshoptSimplifier, ratio, error: name === 'boulder_01' ? 0.5 : 0.01, lockBorder: false }));
  steps.push(textureCompress({ encoder: sharp, resize: [1024, 1024], targetFormat: 'jpeg', quality: 90 }), prune());
  await doc.transform(...steps);
  await io.write(path.join(out, name + '.glb'), doc);
  console.log(`${name.padEnd(28)} ${String(Math.round(before)).padStart(7)} -> ${Math.round(tris(doc))}`);
}
