// Concorde (Sketchfab "Concorde 3D Model" by thomas333, CC-BY-4.0): _dbg/concorde/scene.gltf -> assets/models/concorde.glb
// Keeps the node structure (the aircraft module cuts the movable parts at load time by node name), welds / dedups the
// geometry, re-encodes the base-colour maps as JPEG (q 90, full 4096 px for the fuselage) and keeps the normal and
// metal/roughness maps lossless; geometry meshopt-compressed (loader needs MeshoptDecoder; the aircraft module
// dequantizes the attributes to float before cutting).
// Usage (repo root): node tools/gltf/pack_concorde.mjs
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, dedup, prune, textureCompress, meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(path.join(root, '_dbg/concorde/scene.gltf'));
const tris = () => doc.getRoot().listMeshes().reduce((a, m) => a + m.listPrimitives().reduce((b, p) => b + p.getIndices().getCount() / 3, 0), 0);
await MeshoptEncoder.ready;
io.registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const before = tris();
await doc.transform(dedup(), weld(), prune({ keepLeaves: true }),
  textureCompress({ encoder: sharp, targetFormat: 'jpeg', quality: 90, slots: /^baseColorTexture$/ }),
  // EXT_meshopt_compression + quantization (14-bit positions / UVs: 4 mm over the 62 m airframe, 1/4 texel on 4 k maps)
  meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 14, quantizeTexcoord: 14, quantizeNormal: 10 }));
const out = path.join(root, 'assets/models/concorde.glb');
await io.write(out, doc);
console.log(`tris ${before} -> ${tris()}, ${(fs.statSync(out).size / 1048576).toFixed(1)} MB`);
