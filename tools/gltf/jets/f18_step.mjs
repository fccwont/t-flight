// OpenHornet's reference cockpit (STEP, CC BY-NC-SA 4.0) -> triangles with the names and colours of its parts, for f18_pit.mjs
//   node tools/gltf/jets/f18_step.mjs <in.step> <out> [deflection mm] [angle rad]
// writes <out>.json (tree of names, list of meshes with offsets) and <out>.bin (float32 positions, float32 normals, uint32 indices); metres
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const [, , inp, out, defl = '0.25', ang = '0.35'] = process.argv, lib = path.resolve('_dbg/f18/step/node_modules/occt-import-js/dist');
const occt = await createRequire(import.meta.url)(path.join(lib, 'occt-import-js.js'))({ locateFile: (f) => path.join(lib, f) });
let t = Date.now(); const r = occt.ReadStepFile(new Uint8Array(fs.readFileSync(inp)), { linearUnit: 'meter', linearDeflectionType: 'absolute_value', linearDeflection: +defl / 1000, angularDeflection: +ang });
if (!r.success) throw new Error('STEP not read'); console.log('read in', (Date.now() - t) / 1000, 's', r.meshes.length, 'meshes');
const bins = [], M = []; let o = 0, tris = 0; const put = (A) => { const b = Buffer.from(A.buffer, A.byteOffset, A.byteLength), at = o; bins.push(b); o += b.length; return at; };
for (const m of r.meshes) {
  const P = new Float32Array(m.attributes.position.array), N = m.attributes.normal ? new Float32Array(m.attributes.normal.array) : null, I = new Uint32Array(m.index.array), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (let i = 0; i < P.length; i++) { const k = i % 3; if (P[i] < lo[k]) lo[k] = P[i]; if (P[i] > hi[k]) hi[k] = P[i]; } tris += I.length / 3;
  const faces = (m.brep_faces || []).filter((f) => f.color).map((f) => [f.first, f.last, f.color.map((x) => +x.toFixed(3))]);
  M.push({ name: m.name, color: m.color?.map((x) => +x.toFixed(3)), n: P.length / 3, t: I.length / 3, p: put(P), nm: N ? put(N) : -1, i: put(I), lo: lo.map((x) => +x.toFixed(4)), hi: hi.map((x) => +x.toFixed(4)), ...(faces.length ? { faces } : {}) });
}
const tree = (n) => ({ name: n.name, ...(n.meshes.length ? { m: n.meshes } : {}), ...(n.children.length ? { c: n.children.map(tree) } : {}) });
fs.writeFileSync(out + '.bin', Buffer.concat(bins)); fs.writeFileSync(out + '.json', JSON.stringify({ root: tree(r.root), meshes: M })); console.log(tris, 'triangles,', (o / 1e6).toFixed(1), 'MB,', (Date.now() - t) / 1000, 's');
