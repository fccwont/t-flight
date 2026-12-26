// The pilot of the F-22 for the outside views, from the Grinnelli Designs F-22A Raptor (DCS World mod), GPL-3.0-or-later,
// (C) 2024 Joseph Grinnelli, https://github.com/grinnellidesigns/f-22a          -> assets/models/f22x_pilot.glb
//   node tools/gltf/pack_f22pilot.mjs        needs _dbg/f22x/gd/f-22a/Shapes/F-22A.EDM and _dbg/f22x/tex/{f22a_pilot,hgu-55p}*.png
// Frame: the same as f22x_pit.glb (metres, x right, y up, z aft; origin of the cockpit file of the source).
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS, EXTMeshoptCompression, EXTTextureWebP } from '@gltf-transform/extensions'; import * as F from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer'; import sharp from 'sharp'; import { readEDM, split, layout } from './edm.mjs';
await MeshoptEncoder.ready; await MeshoptSimplifier.ready;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), D = path.join(ROOT, '_dbg/f22x'), OUT = path.join(ROOT, 'assets/models/f22x_pilot.glb');
const m = readEDM(path.join(D, 'gd/f-22a/Shapes/F-22A.EDM')), OFF = [0, -1.339, 6.956], C = (p) => [p[2], p[1], -p[0]]; // both files hold the same seat: this is the way from one to the other
const SET = { F22A_PILOT: ['pilot', 0.0012], F22A_HELMET: ['helmet', 0.0008], F22A_VISOR_TINTED: ['visor', 0.0004] }, G = {};
for (const r of m.render) {
  const mt = m.materials[r.material], w = SET[mt.name]; if (!w || !r.I) continue; const L = layout(mt.vertex_format), S = r.V.stride, V = r.V.a, g = (G[w[0]] ||= { P: [], N: [], U: [], I: [], tol: w[1] });
  for (const q of split(r)) { const W = m.world(q.node, {}), map = new Map(), at = (i) => { if (map.has(i)) return map.get(i); const o = i * S, v = [V[o], V[o + 1], V[o + 2]], n = [V[o + L.nor], V[o + L.nor + 1], V[o + L.nor + 2]], j = g.P.length / 3, nn = C([0, 1, 2].map((k) => W[k] * n[0] + W[4 + k] * n[1] + W[8 + k] * n[2])), l = Math.hypot(...nn) || 1; g.P.push(...C([0, 1, 2].map((k) => W[k] * v[0] + W[4 + k] * v[1] + W[8 + k] * v[2] + W[12 + k])).map((c, k) => c + OFF[k])); g.N.push(...nn.map((c) => c / l)); g.U.push(V[o + L.uv], V[o + L.uv + 1]); map.set(i, j); return j; };
    for (let t = 0; t < q.idx.length; t += 3) g.I.push(at(q.idx[t]), at(q.idx[t + 1]), at(q.idx[t + 2])); }
}
const doc = new Document(), buf = doc.createBuffer(), sc = doc.createScene('pilot'), acc = (a, t) => doc.createAccessor().setBuffer(buf).setType(t).setArray(a); doc.createExtension(EXTTextureWebP).setRequired(true);
const pic = async (n, size, q) => doc.createTexture(n).setMimeType('image/webp').setImage(new Uint8Array(await sharp(path.join(D, 'tex', n + '.png')).removeAlpha().resize(size).webp({ quality: q }).toBuffer()));
const mat = { pilot: doc.createMaterial('pilot').setRoughnessFactor(0.9).setMetallicFactor(0).setBaseColorTexture(await pic('f22a_pilot', 1024, 80)), helmet: doc.createMaterial('helmet').setRoughnessFactor(0.45).setMetallicFactor(0).setBaseColorTexture(await pic('hgu-55p', 512, 80)), visor: doc.createMaterial('visor').setBaseColorFactor([0.012, 0.013, 0.015, 1]).setRoughnessFactor(0.08).setMetallicFactor(0) };
for (const [k, g] of Object.entries(G)) {
  const n = g.P.length / 3, P = new Float32Array(g.P), A = new Float32Array(n * 5); for (let i = 0; i < n; i++) A.set([g.N[i * 3], g.N[i * 3 + 1], g.N[i * 3 + 2], g.U[i * 2], g.U[i * 2 + 1]], i * 5);
  const [I] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(g.I), P, 3, A, 5, [0.004, 0.004, 0.004, 0.2, 0.2], null, 0, g.tol, ['ErrorAbsolute']); console.log(k, g.I.length / 3, '->', I.length / 3);
  sc.addChild(doc.createNode(k).setMesh(doc.createMesh(k).addPrimitive(doc.createPrimitive().setMaterial(mat[k]).setIndices(acc(I, 'SCALAR')).setAttribute('POSITION', acc(P, 'VEC3')).setAttribute('NORMAL', acc(new Float32Array(g.N), 'VEC3')).setAttribute('TEXCOORD_0', acc(new Float32Array(g.U), 'VEC2')))));
}
await doc.transform(F.weld(), F.prune(), F.reorder({ encoder: MeshoptEncoder, target: 'size' }), F.quantize({ quantizePosition: 14, quantizeNormal: 8, quantizeTexcoord: 12 })); doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
doc.getRoot().getAsset().copyright = '(C) 2024 Joseph Grinnelli, Grinnelli Designs F-22A Raptor, GPL-3.0-or-later; modified for T-Flight';
await new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder }).write(OUT, doc); console.log((fs.statSync(OUT).size / 1024).toFixed(0), 'KB');
