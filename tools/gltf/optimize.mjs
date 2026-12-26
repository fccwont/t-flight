// Decimates the Poly Haven models to a per-model triangle budget and packs each into one .glb.
//   assets/house/models/<name>/<name>.gltf  ->  assets/house/opt/<name>.glb
// Usage (from repo root): node tools/gltf/optimize.mjs            (detailed set)
//                         node tools/gltf/optimize.mjs retro      (-> assets/house/retro: same detail, crisp 512px textures)
//                         node tools/gltf/optimize.mjs lowpoly    (-> assets/house/lowpoly, ~5x fewer triangles, 256px)
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, simplify, dedup, prune, textureCompress } from '@gltf-transform/functions';
import sharp from 'sharp';
import { MeshoptSimplifier } from 'meshoptimizer';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MODE = process.argv[2] || 'opt', LOW = MODE === 'lowpoly';
const TEX = { lowpoly: 256, retro: 512 }[MODE];
const src = path.join(root, 'assets/house/models'), out = path.join(root, 'assets/house', MODE);
fs.mkdirSync(out, { recursive: true });

const DEFAULT_BUDGET = 5000;
const BUDGET = {
  potted_plant_01: 14000, potted_plant_02: 12000, pachira_aquatica_01: 16000, calathea_orbifolia_01: 10000,
  chess_set: 6000, dining_chair_02: 3500, dining_table: 6000, mid_century_lounge_chair: 9000, modern_arm_chair_01: 7000,
  modern_wooden_cabinet: 6000, Chandelier_02: 6000, ceiling_fan: 4000, tea_set_01: 5000, shrub_02: 6000,
};

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
await MeshoptSimplifier.ready;

const tris = (doc) => doc.getRoot().listMeshes().reduce((a, m) => a + m.listPrimitives().reduce((b, p) => {
  const idx = p.getIndices();
  return b + (idx ? idx.getCount() : p.getAttribute('POSITION').getCount()) / 3;
}, 0), 0);

for (const name of fs.readdirSync(src)) {
  const file = path.join(src, name, name + '.gltf');
  if (!fs.existsSync(file)) continue;
  const doc = await io.read(file);
  const before = tris(doc), budget = Math.max(LOW ? 250 : 0, (BUDGET[name] ?? DEFAULT_BUDGET) * (LOW ? 0.18 : 1));
  const ratio = Math.min(1, budget / before);
  const steps = [dedup(), weld()];
  if (ratio < 1) steps.push(simplify({ simplifier: MeshoptSimplifier, ratio, error: LOW ? 0.1 : 0.02 }));
  // retro sets: small crisp textures (rendered with nearest filtering)
  if (TEX) steps.push(textureCompress({ encoder: sharp, resize: [TEX, TEX], targetFormat: 'jpeg', quality: 88 }));
  steps.push(prune());
  await doc.transform(...steps);
  await io.write(path.join(out, name + '.glb'), doc);
  console.log(`${name.padEnd(28)} ${String(Math.round(before)).padStart(7)} -> ${Math.round(tris(doc))}`);
}
