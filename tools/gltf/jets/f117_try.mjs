// quick look at the panels alone: node tools/gltf/jets/f117_try.mjs [front|all] [--png]  -> _dbg/f117w/try.glb, _dbg/f117w/atlas_<n>.png
import sharp from 'sharp'; import { Document, NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions'; import { write } from './kit.mjs'; import { front } from './f117_front.mjs';
const LIFT = [[0, 6], [8, 20], [23, 50], [43, 78], [80, 106], [130, 138], [255, 255]];
const what = process.argv[2] || 'front', doc = new Document(); doc.createBuffer(); doc.createScene(); doc.createExtension(EXTTextureWebP).setRequired(true);
if (what === 'front') { const { wings } = await import('./f117_wings.mjs'); const q = front(); wings(q); await write(doc, q.K, sharp, { lift: LIFT }); } else { const { pit } = await import('./f117_pit.mjs'); await pit(doc, { sharp, only: true }); }
await new NodeIO().registerExtensions(ALL_EXTENSIONS).write('_dbg/f117w/try.glb', doc); if (process.argv.includes('--png')) { let i = 0; for (const t of doc.getRoot().listTextures()) await sharp(t.getImage()).png({ compressionLevel: 1 }).toFile(`_dbg/f117w/atlas_${i++}.png`); }
