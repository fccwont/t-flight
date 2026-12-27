// SR-71A office -> assets/models/sr71_office.glb with baked daylight (read by sim/f22/fgrig.js, sim/f22/sr71office.js). Own packer because
// tools/gltf/pack_jetpit.mjs always writes <id>_pit.glb, and sr71_pit.glb is the cockpit behind ?pit=old.
//   node tools/gltf/jets/sr71_pack.mjs [--part front,wings,ped,side,tub] [--mid] [--nolight] [--pictures (keep the last bake, new colours only)] [--tag x (files in between)] [--rays 128] [--threads 4] [--out file]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { NodeIO, Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { weld, dedup, prune, meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import CFG from './sr71.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..'), flag = (k) => process.argv.includes(k), arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; }, C = CFG.pit, WORK = path.join(ROOT, '_dbg/jets/work'), rel = (f) => path.relative(ROOT, f).replace(/\\/g, '/');
const TAG = arg('--tag', ''), MID = path.join(WORK, `sr71_office1${TAG}.glb`), LIT = path.join(WORK, `sr71_office2${TAG}.glb`), OUT = path.resolve(ROOT, arg('--out', 'assets/models/sr71_office.glb')); fs.mkdirSync(WORK, { recursive: true });
await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder }), doc = new Document(); doc.createBuffer(); doc.createScene('office');
await C.edit(doc, { sharp, io, root: ROOT, parts: new Set(arg('--part', 'front,wings,ped,side,tub').split(',')) });
await doc.transform(prune({ keepAttributes: true, keepLeaves: true }), dedup(), weld());
const count = (d) => { let t = 0; for (const n of d.getRoot().listNodes()) for (const p of n.getMesh()?.listPrimitives() || []) t += p.getIndices().getCount() / 3; return t; }; console.log(`before the light: ${count(doc)} triangles`); await io.write(MID, doc); if (flag('--mid')) process.exit(0);
if (!flag('--nolight') && !flag('--pictures')) { const a = ['tools/gltf/cabinlight.mjs', rel(MID), rel(LIT), ...C.eyes.flatMap((e) => ['--eye', e.join(',')]), '--rays', arg('--rays', '128'), '--bounces', '4', '--threads', arg('--threads', '4'), ...(C.blockers || []).flatMap((b) => ['--blockers', b]), ...C.bake]; if (C.clear) a.push('--clear', C.clear.source); if (C.dropLight) a.push('--drop', C.dropLight.source); console.log(execFileSync(process.execPath, a, { cwd: ROOT, maxBuffer: 1 << 26 }).toString().split('\n').slice(-6).join('\n')); }
const d2 = await io.read(flag('--nolight') ? MID : LIT); if (flag('--pictures')) for (const t of d2.getRoot().listTextures()) { const n = doc.getRoot().listTextures().find((x) => x.getName() === t.getName()); if (n) t.setImage(n.getImage()).setMimeType(n.getMimeType()); } // (same geometry: the baked model stays, only colours and lettering are new)
let webp = false; for (const t of d2.getRoot().listTextures()) if (t.getMimeType() === 'image/webp') webp = true; if (webp) d2.createExtension(EXTTextureWebP).setRequired(true);
// the darkest corners get a little of the light of the many reflections the bake leaves out (foot wells are dark, never black)
for (const p of d2.getRoot().listMeshes().flatMap((m) => m.listPrimitives())) { const a = p.getAttribute('_LIT'), e = []; if (a) for (let i = 0; i < a.getCount(); i++) { a.getElement(i, e); if (e[0] < 0.034 || e[1] < 0.02) a.setElement(i, [Math.max(e[0], 0.034), Math.max(e[1], 0.02), e[2], e[3]]); } }
await d2.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 16, quantizeTexcoord: 16, quantizeNormal: 10, quantizeGeneric: 16, quantizationVolume: 'scene' })); await io.write(OUT, d2);
fs.writeFileSync(OUT.replace(/\.glb$/, '-LICENSE.txt'), `${C.title}\n${C.license}\nConverted and changed for T-Flight (tools/gltf/jets/sr71_pack.mjs, sr71.mjs, sr71_front.mjs, sr71_side.mjs, sr71_tub.mjs).\n`);
console.log(`${rel(OUT)}: ${count(d2)} triangles, ${(fs.statSync(OUT).size / 1e6).toFixed(1)} MB, textures ${d2.getRoot().listTextures().map((t) => `${t.getName()} ${(t.getSize() || []).join('x')}`).join(', ')}`);
