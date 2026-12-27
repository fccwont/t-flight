// new paint for the packed cockpit without baking the light again (only while no part and no sheet has moved):
//   node tools/gltf/jets/f117_tex.mjs [glb]
import sharp from 'sharp'; import { Document, NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions'; import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer'; import { pit } from './f117_pit.mjs';
await MeshoptEncoder.ready; await MeshoptDecoder.ready; const f = process.argv[2] || 'assets/models/f117_pit.glb', io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const doc = new Document(); doc.createBuffer(); doc.createScene(); doc.createExtension(EXTTextureWebP).setRequired(true); await pit(doc, { sharp, only: true }); const T = new Map(doc.getRoot().listTextures().map((t) => [t.getName(), t])), out = await io.read(f);
for (const t of out.getRoot().listTextures()) { const n = T.get(t.getName()); if (!n || !/^f117_(front|side)$/.test(t.getName())) continue; t.setImage(await sharp(n.getImage()).webp({ quality: 95, alphaQuality: 100, effort: 5, smartSubsample: true }).toBuffer()).setMimeType('image/webp'); console.log('new paint:', t.getName(), t.getImage().length); }
await io.write(f, out); console.log(f, out.getRoot().listTextures().length, 'pictures');
