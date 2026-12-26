// only the new front, for a quick look: node tools/gltf/jets/su35_try.mjs [out.glb]
import sharp from 'sharp'; import { Document, NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions'; import { write } from './su35_kit.mjs'; import { build } from './su35_front.mjs';
const doc = new Document(); doc.createBuffer(); doc.createScene(); doc.createExtension(EXTTextureWebP).setRequired(true); await write(doc, build(), sharp); await new NodeIO().registerExtensions(ALL_EXTENSIONS).write(process.argv[2] || '_dbg/su35w/front.glb', doc);
const t = doc.getRoot().listTextures()[0]; if (process.argv.includes('--png')) await sharp(t.getImage()).png().toFile('_dbg/su35w/atlas.png');
