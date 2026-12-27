// Brake chute as a model of its own (F-117): ribbon canopy with its lines from the FlightGear Lockheed-SR71 (E. Baranger, GPL-2.0-or-later;
// FGAddon, Models/sr71.ac, object "parachute"). Fetched into _dbg/fgsr71out/{sr71.ac,texture.png}.
//   node tools/gltf/jets/brakechute.mjs      -> assets/models/brakechute.glb: riser fixed at the origin, chute towards +z, one metre across
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..'), SRC = path.join(ROOT, '_dbg/fgsr71out');
const L = fs.readFileSync(path.join(SRC, 'sr71.ac'), 'latin1').split(/\r?\n/); let i = L.findIndex((l) => l.trim() === 'name "parachute"');
while (!L[i].startsWith('numvert')) i++; const n = +L[i].split(' ')[1], V = L.slice(i + 1, i + 1 + n).map((l) => l.split(' ').slice(0, 3).map(Number)); i += n + 1; while (!L[i].startsWith('numsurf')) i++;
const F = []; for (let k = +L[i++].split(' ')[1]; k > 0;) { if (L[i].startsWith('refs')) { const m = +L[i].split(' ')[1]; F.push(L.slice(i + 1, i + 1 + m).map((l) => l.trim().split(/\s+/).map(Number))); i += m; k--; } i++; }
// AC3D: x aft, y up, z left. Front end of the riser = origin, axis through the middle of the canopy, scaled to 1 m across
const x0 = Math.min(...V.map((v) => v[0])), front = V.filter((v) => v[0] < x0 + 0.05), o = [0, 1, 2].map((k) => front.reduce((s, v) => s + v[k], 0) / front.length), back = V.filter((v) => v[0] > 24), c = [1, 2].map((k) => (Math.min(...back.map((v) => v[k])) + Math.max(...back.map((v) => v[k]))) / 2), xb = 25.5 - o[0], D = Math.max(...V.map((v) => v[2])) * 2;
const P = V.map((v) => { const x = v[0] - o[0]; return [-(v[2] - o[2] - (c[1] - o[2]) * x / xb) / D, (v[1] - o[1] - (c[0] - o[1]) * x / xb) / D, x / D]; }); console.log('riser', o.map((v) => v.toFixed(2)), 'middle', c.map((v) => v.toFixed(2)), 'width', D.toFixed(2), 'length', Math.max(...P.map((p) => p[2])).toFixed(2));
const N = V.map(() => [0, 0, 0]), sub = (a, b) => a.map((v, k) => v - b[k]), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
for (const f of F) { const q = cross(sub(P[f[1][0]], P[f[0][0]]), sub(P[f[2][0]], P[f[0][0]])); for (const [v] of f) for (let k = 0; k < 3; k++) N[v][k] += q[k]; }
const uv = F.flat(), u0 = Math.min(...uv.map((q) => q[1])), u1 = Math.max(...uv.map((q) => q[1])), v0 = Math.min(...uv.map((q) => q[2])), v1 = Math.max(...uv.map((q) => q[2])), key = new Map(), pos = [], nor = [], tex = [], idx = [];
const vert = ([v, a, b]) => { const s = `${v},${a.toFixed(4)},${b.toFixed(4)}`; if (!key.has(s)) { key.set(s, pos.length / 3); const l = Math.hypot(...N[v]) || 1; pos.push(...P[v]); nor.push(...N[v].map((q) => q / l)); tex.push((a - u0) / (u1 - u0), 1 - (b - v0) / (v1 - v0)); } return key.get(s); };
for (const f of F) for (let k = 2; k < f.length; k++) idx.push(vert(f[0]), vert(f[k - 1]), vert(f[k]));
const pic = sharp(path.join(SRC, 'texture.png')), { width: W, height: H } = await pic.metadata(), img = await pic.extract({ left: Math.floor(u0 * W), top: Math.floor((1 - v1) * H), width: Math.ceil((u1 - u0) * W), height: Math.ceil((v1 - v0) * H) }).removeAlpha().webp({ quality: 84 }).toBuffer();
const d = new Document(), b = d.createBuffer(), A = (type, arr) => d.createAccessor().setType(type).setArray(arr).setBuffer(b); d.createExtension(EXTTextureWebP).setRequired(true);
const mat = d.createMaterial('chute').setBaseColorTexture(d.createTexture('chute').setImage(img).setMimeType('image/webp')).setRoughnessFactor(0.95).setMetallicFactor(0).setDoubleSided(true);
const prim = d.createPrimitive().setMaterial(mat).setIndices(A('SCALAR', new Uint16Array(idx))).setAttribute('POSITION', A('VEC3', new Float32Array(pos))).setAttribute('NORMAL', A('VEC3', new Float32Array(nor))).setAttribute('TEXCOORD_0', A('VEC2', new Float32Array(tex)));
d.createScene().addChild(d.createNode('chute').setMesh(d.createMesh('chute').addPrimitive(prim))); const out = await new NodeIO().registerExtensions(ALL_EXTENSIONS).writeBinary(d);
fs.writeFileSync(path.join(ROOT, 'assets/models/brakechute.glb'), out); console.log('brakechute.glb', idx.length / 3, 'triangles', (out.length / 1024).toFixed(0), 'KB');
