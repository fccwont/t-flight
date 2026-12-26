// F-22A office from the Grinnelli Designs F-22A Raptor, a mod for DCS World: GPL-3.0-or-later, (C) 2024 Joseph Grinnelli,
// https://github.com/grinnellidesigns/f-22a  (modified here: other file formats, toys left out, live displays, baked light)
//   -> assets/models/f22x_pit.glb   shape, moving parts, daylight per vertex
//   -> assets/models/f22x_tex.bin   its textures, still block compressed (DXT1 / DXT5), ready for the graphics card
//
//   node tools/gltf/pack_f22x.mjs geo      model file -> _dbg/f22x/pit_raw.glb
//   node tools/gltf/pack_f22x.mjs light    daylight of the open canopy (cabinlight.mjs) -> _dbg/f22x/pit_lit.glb
//   node tools/gltf/pack_f22x.mjs fin      -> assets/models/f22x_pit.glb
//   node tools/gltf/pack_f22x.mjs tex      -> assets/models/f22x_tex.bin
//
// Frame of the files: metres, x right, y up, z aft; origin = origin of the source (0.19 m behind and 0.07 m above the eye
// point the game uses, see sim/f22/f22xpit.js).
// Moving parts: every vertex of a moving mesh carries the number of its part (_PART); the parts hang on each other as in
// the source (scene extras "rig": parent, matrix, position, turn, size, keys per animation argument).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readEDM, split, layout, mul, ident } from './edm.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), D = path.join(ROOT, '_dbg/f22x'), SRC = process.env.F22X || path.join(D, 'gd/f-22a');
const RAW = path.join(D, 'pit_raw.glb'), LIT = path.join(D, 'pit_lit.glb'), OUT = path.join(ROOT, 'assets/models/f22x_pit.glb'), TEX = path.join(ROOT, 'assets/models/f22x_tex.bin');
const DROP = /garfield|PHOTO|TAPE|Clipboard|^Material #|^0[123] - Default/i;   // toys, a family photo, knee boards
const GLASS = /GLASS/;
const TOL = { F22_ACES_II: 0.0003, F22_ACC: 0.00012, F22_FRAME_UPPER: 0.0003, F22_FRAME_LOWER: 0.0003, F22_SIDE: 0.0002, F22_TUB: 0.0003, F22_HOOD: 0.0002, F22_EXTRA: 0.0002, F22_MFD: 0.00008 }; // allowed shape error (m)
const job = process.argv[2];

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], sub = (a, b) => a.map((v, i) => v - b[i]);
const C = (p) => [p[2], p[1], -p[0]]; // source axes (x ahead, y up, z right) -> ours

if (job === 'geo') await geo();
else if (job === 'light') light();
else if (job === 'fin') await fin();
else if (job === 'tex') tex();
else { console.error('geo | light | fin | tex'); process.exit(2); }

// ============================================================================================================ shape
async function geo() {
  const { Document, NodeIO } = await import('@gltf-transform/core'), { MeshoptSimplifier } = await import('meshoptimizer'), sharp = (await import('sharp')).default; await MeshoptSimplifier.ready;
  const m = readEDM(path.join(SRC, 'Cockpit/Shape/Cockpit_F-22A.EDM')), rig = [], num = new Map(), r6 = (v) => +v.toFixed(6);
  // ---- moving nodes
  const moves = (k) => { const n = m.nodes[k]; return !!n.pos && [...n.P, ...n.R].some((c) => c.K.length > 1); };
  const part = (k) => { // the nearest moving node at or above k; 0 = fixed to the airframe
    let pre = ident(); for (; k >= 0 && !moves(k); k = m.nodes[k].parent); if (k < 0) return 0; if (num.has(k)) return num.get(k);
    const n = m.nodes[k]; let u = n.parent; for (; u >= 0 && !moves(u); u = m.nodes[u].parent) pre = mul(m.local(m.nodes[u], {}), pre);
    const p = u >= 0 ? part(u) : 0; pre = mul(pre, n.matrix);
    const id = rig.push({ p, m: pre.map(r6), t: n.pos.map(r6), q: n.q1.map(r6), s: n.scale.map(r6), P: n.P.filter((c) => c.K.length > 1).map((c) => [c.arg, c.K.map((q) => r6(q.t)), c.K.flatMap((q) => q.v.map(r6))]), R: n.R.filter((c) => c.K.length > 1).map((c) => [c.arg, c.K.map((q) => r6(q.t)), c.K.flatMap((q) => q.v.map(r6))]) }); num.set(k, id); return id;
  };
  // ---- triangles, sorted by material and by "moves or not"
  const G = new Map(), group = (key, mat) => G.get(key) || G.set(key, { mat, P: [], N: [], U: [], K: [], I: [] }).get(key); let flips = 0, tris = 0, out1 = 0;
  const put = (g, corner, map) => { let i = map.get(corner.key); if (i == null) { i = g.P.length / 3; map.set(corner.key, i); g.P.push(...corner.p); g.N.push(...corner.n); g.U.push(...corner.uv); g.K.push(corner.part); } g.I.push(i); };
  for (const r of m.render) {
    if (!r.I || r.bones) continue; const mt = m.materials[r.material]; if (DROP.test(mt.name) || DROP.test(r.name)) continue;
    const L = layout(mt.vertex_format), S = r.V.stride, V = r.V.a;
    for (const q of split(r)) {
      const lamp = /^ON_(\w+?)(_GEAR)?$/.exec(r.name)?.[1]?.toLowerCase(); if (/_ARG_7(19|2[01])$/.test(r.name)) continue; // the "display off" masks: our displays switch off themselves
      if (!lamp && !m.shown(q.node, {})) continue;
      const W = m.world(q.node, {}), pt = part(q.node), cache = new Map();
      const corner = (i) => { let c = cache.get(i); if (c) return c; const o = i * S, x = V[o], y = V[o + 1], z = V[o + 2], a = V[o + L.nor], b = V[o + L.nor + 1], d = V[o + L.nor + 2];
        const p = C([0, 1, 2].map((k) => W[k] * x + W[4 + k] * y + W[8 + k] * z + W[12 + k])), n0 = C([0, 1, 2].map((k) => W[k] * a + W[4 + k] * b + W[8 + k] * d)), l = Math.hypot(...n0) || 1, n = n0.map((v) => v / l), uv = [V[o + L.uv], V[o + L.uv + 1]];
        if (uv.some((v) => v < -0.001 || v > 1.001)) out1++; c = { p, n, uv, part: pt, key: [...p.map((v) => Math.round(v * 1e5)), ...n.map((v) => Math.round(v * 60)), ...uv.map((v) => Math.round(v * 16384)), pt].join() }; cache.set(i, c); return c; };
      // the display sheet falls apart into the six displays, the six text windows of the control panel and the rest
      const pick = mt.name === 'F22_SCREEN' && !pt ? pieces(q.idx, corner) : null, det = W[0] * (W[5] * W[10] - W[6] * W[9]) - W[4] * (W[1] * W[10] - W[2] * W[9]) + W[8] * (W[1] * W[6] - W[2] * W[5]) < 0;
      for (let t = 0; t < q.idx.length; t += 3) {
        const c = [corner(q.idx[t]), corner(q.idx[t + (det ? 2 : 1)]), corner(q.idx[t + (det ? 1 : 2)])], f = cross(sub(c[1].p, c[0].p), sub(c[2].p, c[0].p)); if (Math.hypot(...f) < 1e-12) continue; tris++;
        if (f[0] * (c[0].n[0] + c[1].n[0] + c[2].n[0]) + f[1] * (c[0].n[1] + c[1].n[1] + c[2].n[1]) + f[2] * (c[0].n[2] + c[1].n[2] + c[2].n[2]) < 0) flips++;
        const sp = pick?.(q.idx[t]), key = lamp ? 'on_' + lamp : sp ? sp.name : (pt ? 'm:' : 's:') + mt.name, g = group(key, sp ? 'DISPLAY' : mt.name); g.map ||= new Map();
        for (const x of c) put(g, sp ? { ...x, uv: sp.uv(x.p), key: x.key + sp.name } : lamp ? { ...x, p: x.p.map((v, k) => v + x.n[k] * 0.0003) } : x, g.map);
      }
    }
  }
  console.log(`${tris} triangles, ${rig.length} moving parts, ${G.size} meshes; triangles facing against their normals: ${flips}; corners outside the picture: ${out1}`);
  // ---- fewer triangles where nobody can tell
  let after = 0; for (const [key, g] of G) {
    const tol = TOL[g.mat] ?? 0.0001, n = g.P.length / 3, P = new Float32Array(g.P), A = new Float32Array(n * 5); for (let i = 0; i < n; i++) { A.set([g.N[i * 3], g.N[i * 3 + 1], g.N[i * 3 + 2], g.U[i * 2], g.U[i * 2 + 1]], i * 5); }
    let I = new Uint32Array(g.I); const was = I.length / 3;
    if (was > 600 && !GLASS.test(g.mat)) {
      const parts = new Map(); for (let t = 0; t < I.length; t += 3) { const k = g.K[I[t]]; if (!parts.has(k)) parts.set(k, []); parts.get(k).push(I[t], I[t + 1], I[t + 2]); }
      const res = []; for (const L of parts.values()) { const J = new Uint32Array(L); if (J.length < 1200) { res.push(J); continue; } const [K] = MeshoptSimplifier.simplifyWithAttributes(J, P, 3, A, 5, [0.0025, 0.0025, 0.0025, 0.08, 0.08], null, 0, tol, ['ErrorAbsolute', 'Sparse']); res.push(K); }
      I = new Uint32Array(res.reduce((a, q) => a + q.length, 0)); let o = 0; for (const q of res) { I.set(q, o); o += q.length; }
    }
    const [map, cnt] = MeshoptSimplifier.compactMesh(I), F = { P: new Float32Array(cnt * 3), N: new Float32Array(cnt * 3), U: new Float32Array(cnt * 2), K: new Float32Array(cnt) };
    for (let i = 0; i < n; i++) { const j = map[i]; if (j === 0xffffffff) continue; F.P.set(P.subarray(i * 3, i * 3 + 3), j * 3); F.N.set(g.N.slice(i * 3, i * 3 + 3), j * 3); F.U.set(g.U.slice(i * 2, i * 2 + 2), j * 2); F.K[j] = g.K[i]; }
    g.F = F; g.J = I; after += I.length / 3; console.log(key.padEnd(22), String(was).padStart(6), '->', String(I.length / 3).padStart(6), 'tris', cnt, 'corners');
  }
  console.log('triangles', tris, '->', after);
  // ---- file for the light calculation (with small pictures: how much light each surface gives back)
  const doc = new Document(), buf = doc.createBuffer(), sc = doc.createScene('f22x'), mats = new Map(), acc = (a, t) => doc.createAccessor().setBuffer(buf).setType(t).setArray(a);
  const mat = async (name) => {
    if (mats.has(name)) return mats.get(name); const q = doc.createMaterial(name).setRoughnessFactor(0.8).setMetallicFactor(0); mats.set(name, q);
    if (GLASS.test(name)) return q.setAlphaMode('BLEND').setBaseColorFactor([0.8, 0.85, 0.8, 0.12]); if (name === 'DISPLAY') return q.setBaseColorFactor([0.01, 0.012, 0.012, 1]);
    const src = m.materials.find((x) => x.name === name).textures[0].name, f = path.join(D, 'tex', src + '.png'); if (fs.existsSync(f)) q.setBaseColorTexture(doc.createTexture(src).setMimeType('image/png').setImage(new Uint8Array(await sharp(f).removeAlpha().resize(256).png().toBuffer()))); return q;
  };
  for (const [key, g] of G) {
    const p = doc.createPrimitive().setMaterial(await mat(g.mat)).setIndices(acc(g.J, 'SCALAR')).setAttribute('POSITION', acc(g.F.P, 'VEC3')).setAttribute('NORMAL', acc(g.F.N, 'VEC3')).setAttribute('TEXCOORD_0', acc(g.F.U, 'VEC2'));
    if (key.startsWith('m:')) p.setAttribute('_PART', acc(g.F.K, 'SCALAR')); sc.addChild(doc.createNode(key).setMesh(doc.createMesh(key).addPrimitive(p)));
  }
  // the fuselage around the office (box below the canopy sill, nose deck in front): only for the light calculation
  { const P = [], N = [], I = [], quad = (a, b, c, d) => { const n = cross(sub(b, a), sub(d, a)), l = Math.hypot(...n), o = P.length / 3; for (const v of [a, b, c, d]) { P.push(...v); N.push(...n.map((x) => x / l)); } I.push(o, o + 1, o + 2, o, o + 2, o + 3); }, X = 0.78, Y0 = -1.2, Y1 = -0.34, F = -2.35, B = 1.7;
    quad([-X, Y0, B], [X, Y0, B], [X, Y0, F], [-X, Y0, F]); quad([-X, Y0, B], [-X, Y0, F], [-X, Y1, F], [-X, Y1, B]); quad([X, Y0, F], [X, Y0, B], [X, Y1, B], [X, Y1, F]); quad([-X, Y0, F], [X, Y0, F], [X, Y1, F], [-X, Y1, F]); quad([X, Y0, B], [-X, Y0, B], [-X, Y1, B], [X, Y1, B]); quad([-X, Y1, -1.5], [X, Y1, -1.5], [X, Y1, F], [-X, Y1, F]);
    const p = doc.createPrimitive().setMaterial(doc.createMaterial('BLOCK').setBaseColorFactor([0.1, 0.1, 0.1, 1])).setIndices(acc(new Uint32Array(I), 'SCALAR')).setAttribute('POSITION', acc(new Float32Array(P), 'VEC3')).setAttribute('NORMAL', acc(new Float32Array(N), 'VEC3')); sc.addChild(doc.createNode('blocker').setMesh(doc.createMesh('blocker').addPrimitive(p))); }
  // click points: name -> [place, part it moves with]
  const pts = {}; for (const c of m.connectors) { if (!/_PNT$/.test(c.name)) continue; const W = m.world(c.node, {}); pts[c.name.replace(/_PNT$/, '')] = [...C([W[12], W[13], W[14]]).map((v) => +v.toFixed(4)), part(c.node)]; }
  const lights = {}; for (const l of m.lights) { const W = m.world(l.node, {}); lights[l.name] = C([W[12], W[13], W[14]]).map((v) => +v.toFixed(3)); }
  sc.setExtras({ rig, pts, lights });
  await new NodeIO().write(RAW, doc); console.log('written', path.relative(ROOT, RAW), (fs.statSync(RAW).size / 1e6).toFixed(1), 'MB;', Object.keys(pts).length, 'click points');
}

// loose pieces of the display sheet: which display is it, and where on it
function pieces(idx, corner) {
  const up = new Map(), key = (i) => corner(i).p.map((v) => Math.round(v * 2e4)).join(), f = (a) => { while (up.get(a) !== a) a = up.get(a); return a; };
  for (const i of idx) if (!up.has(key(i))) up.set(key(i), key(i)); for (let t = 0; t < idx.length; t += 3) for (const j of [1, 2]) { const a = f(key(idx[t])), b = f(key(idx[t + j])); if (a !== b) up.set(b, a); }
  const box = new Map(); for (const i of idx) { const g = f(key(i)), p = corner(i).p; if (!box.has(g)) box.set(g, [9, 9, 9, -9, -9, -9]); const b = box.get(g); for (let k = 0; k < 3; k++) { b[k] = Math.min(b[k], p[k]); b[k + 3] = Math.max(b[k + 3], p[k]); } }
  const is = new Map(); let win = [];
  for (const [g, b] of box) {
    const w = b[3] - b[0], h = b[4] - b[1], x = (b[0] + b[3]) / 2, y = (b[1] + b[4]) / 2, full = (p) => [(p[0] - b[0]) / w, (b[4] - p[1]) / h];
    if (w < 0.012 && Math.abs(Math.abs(x) - 0.235) < 0.02 && y > -0.32 && y < -0.26) is.set(g, { name: y > -0.292 ? 'lamp_warn' : 'lamp_caut', uv: full }); // the two master lights under the hood, four cells each, left and right
    else if (w > 0.1) is.set(g, { name: 'scr_' + (y < -0.6 ? 'smfdC' : y > -0.4 ? (x < 0 ? 'ufdL' : 'ufdR') : Math.abs(x) < 0.05 ? 'pmfd' : x < 0 ? 'smfdL' : 'smfdR'), uv: full });
    else if (w > 0.055 && w < 0.062 && h < 0.013) win.push([g, b, full]);
  }
  win.sort((a, b) => b[1][1] - a[1][1] || a[1][0] - b[1][0]); // from top to bottom, left before right
  win.forEach(([g, , full], i) => is.set(g, { name: 'scr_icp', uv: (p) => { const [u, v] = full(p); return [u, (i + v) / win.length]; } }));
  console.log('displays:', [...is.values()].map((q) => q.name).join(' '));
  return (i) => is.get(f(key(i)));
}

// ============================================================================================================ daylight
function light() {
  // the canopy frame is part of the model; the eye and two more points inside the bubble tell which side of a sheet is the inside
  execFileSync(process.execPath, [path.join(ROOT, 'tools/gltf/cabinlight.mjs'), RAW, LIT, '--eye', '0,-0.07,-0.19', '--eye', '0,-0.25,-0.45', '--eye', '0,-0.05,0.25', '--rays', process.env.RAYS || '144', '--threads', process.env.THREADS || '4', '--max', process.env.MAXV || '330000', '--split', '0.07', '--fine', '0.018', '--low', '1'], { stdio: 'inherit' });
}

// ============================================================================================================ finished model
async function fin() {
  const { NodeIO } = await import('@gltf-transform/core'), { ALL_EXTENSIONS, EXTMeshoptCompression } = await import('@gltf-transform/extensions'), F = await import('@gltf-transform/functions'), { MeshoptEncoder, MeshoptDecoder } = await import('meshoptimizer');
  await MeshoptEncoder.ready; await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder }), doc = await io.read(fs.existsSync(LIT) && !process.argv.includes('--raw') ? LIT : RAW), root = doc.getRoot(), buf = root.listBuffers()[0];
  for (const n of root.listNodes()) if (n.getName() === 'blocker') { n.getMesh().dispose(); n.dispose(); }
  // two flaws of the source: a large stray quad crosses the left text window of the control panel, thin stray rods cross the foot wells
  for (const n of root.listNodes()) { const p = n.getMesh()?.listPrimitives()[0]; if (n.getName() === 's:F22_UFC') { const A = [-0.1028, -0.2164, -0.6728], C = [-0.0176, -0.1714, -0.668]; dropSheet(p, A, [-0.0176, -0.2051, -0.6681], C); dropSheet(p, A, C, [-0.1028, -0.1496, -0.6728]); dropRim(p, A, [-0.0176, -0.2051, -0.6681]); dropRim(p, [-0.1028, -0.1496, -0.6728], C); } if (n.getName() === 's:F22_SIDE') dropBox(p, [0.125, 0.237, -0.755, -0.712, -0.724, -0.683]); }
  for (const m of root.listMaterials()) m.setBaseColorTexture(null).setBaseColorFactor([1, 1, 1, 1]).setAlphaMode('OPAQUE'); for (const t of root.listTextures()) t.dispose();
  for (const me of root.listMeshes()) for (const p of me.listPrimitives()) { const a = p.getAttribute('_PART'); if (a) p.setAttribute('_PART', doc.createAccessor().setBuffer(buf).setType('SCALAR').setArray(Uint8Array.from(a.getArray(), (v) => Math.round(v)))); }
  await doc.transform(F.weld(), F.reorder({ encoder: MeshoptEncoder, target: 'size' }), F.quantize({ pattern: /^(POSITION|NORMAL|TEXCOORD_0)$/, patternTargets: /^(POSITION)$/, quantizationVolume: 'mesh', quantizePosition: 16, quantizeNormal: 8, quantizeTexcoord: 16 }), F.prune({ keepAttributes: true, keepExtras: true }));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  root.getAsset().copyright = '(C) 2024 Joseph Grinnelli, Grinnelli Designs F-22A Raptor, GPL-3.0-or-later; modified for T-Flight';
  await io.write(OUT, doc); let t = 0, v = 0; for (const me of root.listMeshes()) for (const p of me.listPrimitives()) { t += p.getIndices().getCount() / 3; v += p.getAttribute('POSITION').getCount(); }
  console.log('written', path.relative(ROOT, OUT), (fs.statSync(OUT).size / 1e6).toFixed(2), 'MB,', t, 'triangles', v, 'corners;', root.listNodes().map((n) => n.getName()).join(' '));
  fs.writeFileSync(OUT.replace('.glb', '-LICENSE.txt'), `assets/models/f22x_pit.glb, assets/models/f22x_tex.bin, assets/models/f22x_pilot.glb

Cockpit and pilot of the "Grinnelli Designs F-22A Raptor", a mod for DCS World.
Copyright (C) 2024 Joseph Grinnelli.  Source: https://github.com/grinnellidesigns/f-22a (release v2.1.0)
Licence: GNU General Public License, version 3 or (at your option) any later version: https://www.gnu.org/licenses/gpl-3.0.html
There is no warranty, to the extent permitted by law.

Changes made for T-Flight (December 2026): converted from EDM / DDS by tools/gltf/edm.mjs, pack_f22x.mjs and pack_f22pilot.mjs, very
small triangles merged, toy figure, photo and knee boards left out, daylight worked out per vertex, displays, HUD and
switch functions replaced by the simulator's own. The files above, in this form, are under the same licence.
`);
}

// removes the triangles that lie in a box, both sides of the cabin
function dropBox(p, [x0, x1, y0, y1, z0, z1]) {
  const a = p.getAttribute('POSITION'), ix = p.getIndices(), v = [], I = []; let k = 0;
  for (let i = 0; i < ix.getCount(); i += 3) { const T = [0, 1, 2].map((j) => ix.getScalar(i + j)), inside = T.every((q) => { a.getElement(q, v); const x = Math.abs(v[0]); return x > x0 && x < x1 && v[1] > y0 && v[1] < y1 && v[2] > z0 && v[2] < z1; }); if (inside) k++; else I.push(...T); }
  ix.setArray(new Uint32Array(I)); console.log('stray triangles removed:', k);
}
// the thin turned-over edge of that sheet: long slivers along the line A - B
function dropRim(p, A, B) {
  const a = p.getAttribute('POSITION'), nn = p.getAttribute('NORMAL'), ix = p.getIndices(), I = [], d = B.map((c, i) => c - A[i]), L = Math.hypot(...d), u = d.map((c) => c / L), near = (q) => { const r = q.map((c, i) => c - A[i]), t = r[0] * u[0] + r[1] * u[1] + r[2] * u[2]; return t > -0.003 && t < L + 0.003 && Math.hypot(...r.map((c, i) => c - t * u[i])) < 0.0027; }; let k = 0;
  for (let i = 0; i < ix.getCount(); i += 3) { const T = [0, 1, 2].map((j) => ix.getScalar(i + j)), P = T.map((j) => a.getElement(j, [])), long = Math.max(...[[0, 1], [1, 2], [2, 0]].map(([r, s]) => Math.hypot(...P[r].map((c, j) => c - P[s][j])))); if (long > 0.012 && P.every(near) && T.every((j) => nn.getElement(j, [])[0] < -0.7)) k++; else I.push(...T); }
  ix.setArray(new Uint32Array(I)); console.log('slivers of its edge removed:', k);
}
// removes a stray triangle of the source: every piece of it that lies in the plane of A, B, C and between them
function dropSheet(p, A, B, C) {
  const a = p.getAttribute('POSITION'), nn = p.getAttribute('NORMAL'), ix = p.getIndices(), I = [], sub = (u, v) => u.map((c, k) => c - v[k]), cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const N = cross(sub(B, A), sub(C, A)), L = Math.hypot(...N), n = N.map((c) => c / L), at = (i) => a.getElement(i, []), side = [[A, B], [B, C], [C, A]], on = (q) => Math.abs(dot(sub(q, A), n)) < 2.5e-4 && side.every(([u, v]) => dot(cross(sub(v, u), sub(q, u)), n) / Math.hypot(...sub(v, u)) > -4e-4); let k = 0;
  for (let i = 0; i < ix.getCount(); i += 3) { const T = [0, 1, 2].map((j) => ix.getScalar(i + j)); if (T.every((q) => on(at(q)) && nn.getElement(q, [])[2] < 0.75)) k++; else I.push(...T); }
  ix.setArray(new Uint32Array(I)); console.log('pieces of the stray sheet removed:', k);
}

// ============================================================================================================ textures
// The source files are DXT5 with all sizes in them. Where the fourth channel says nothing the colour half of every block is
// kept as DXT1 (no loss, half the memory); only sheets with lettering that glows keep DXT5.
function tex() {
  const zip = fs.readFileSync(path.join(SRC, 'Textures/F-22A_Cockpit.zip')), files = new Map();
  { let e = zip.length - 22; while (zip.readUInt32LE(e) !== 0x06054b50) e--; let n = zip.readUInt16LE(e + 10), p = zip.readUInt32LE(e + 16); for (; n > 0; n--) { const l = zip.readUInt16LE(p + 28); files.set(path.posix.basename(zip.toString('utf8', p + 46, p + 46 + l)).toLowerCase(), { m: zip.readUInt16LE(p + 10), z: zip.readUInt32LE(p + 20), o: zip.readUInt32LE(p + 42) }); p += 46 + l + zip.readUInt16LE(p + 30) + zip.readUInt16LE(p + 32); } }
  const read = (name) => { const f = files.get(name); if (!f) return null; const a = f.o + 30 + zip.readUInt16LE(f.o + 26) + zip.readUInt16LE(f.o + 28), b = zip.subarray(a, a + f.z); return f.m === 8 ? zlib.inflateRawSync(b) : b; };
  const GLOW = /^f22_(panel_front|panel_left|panel_right|screen|mfd|switch|lables_green|canopy_glass)$/, BIG = /^f22_(aces_ii|tub|hood|frame_lower|frame_upper|panel_front|panel_left|panel_right)$/;
  const sets = ['aces_ii', 'acc', 'acc2', 'extra', 'frame_lower', 'frame_upper', 'hood', 'mfd', 'panel_front', 'panel_left', 'panel_right', 'rudder', 'screen', 'side', 'stick', 'switch', 'throttle', 'tub', 'ufc'].map((s) => 'f22_' + s);
  const want = []; for (const s of sets) want.push([s, 'map', BIG.test(s) ? 4096 : 2048], [s + '_nrm', 'nrm', 2048], [s + '_roughmet', 'orm', 1024]); want.push(['f22_lables', 'map', 512], ['f22_lables_green', 'map', 512], ['f22_canopy_glass', 'map', 1024]);
  const dir = [], out = []; let at = 0, gpu = 0;
  for (const [n, kind, cap] of want) {
    const b = read(n + '.dds'); if (!b) { console.log('missing', n); continue; } if (b.toString('latin1', 84, 88) !== 'DXT5') { console.log('not DXT5', n); continue; }
    let h = b.readUInt32LE(12), w = b.readUInt32LE(16), o = 128; const cnt = Math.max(1, b.readUInt32LE(28)), five = GLOW.test(n) && kind === 'map', L = [];
    for (let i = 0; i < cnt; i++) { const bw = Math.max(1, (w + 3) >> 2), bh = Math.max(1, (h + 3) >> 2), len = bw * bh * 16; if (o + len > b.length) break; if (Math.max(w, h) <= cap) L.push([w, h, five ? b.subarray(o, o + len) : dxt1(b.subarray(o, o + len))]); o += len; w = Math.max(1, w >> 1); h = Math.max(1, h >> 1); }
    const raw = Buffer.concat(L.map((l) => l[2])), z = zlib.zstdCompressSync(raw, { params: { [zlib.constants.ZSTD_c_compressionLevel]: +(process.env.ZL || 15) } }); gpu += raw.length;
    dir.push({ n, k: kind, f: five ? 5 : 1, w: L[0][0], h: L[0][1], l: L.length, o: at, z: z.length, r: raw.length }); out.push(z); at += z.length;
  }
  const js = Buffer.from(JSON.stringify({ v: 1, tex: dir })), hd = Buffer.alloc(16); hd.write('F22T'); hd.writeUInt32LE(js.length, 4); hd.writeUInt32LE(at, 8); const pad = Buffer.alloc((4 - (js.length & 3)) & 3);
  fs.writeFileSync(TEX, Buffer.concat([hd, js, pad, ...out])); console.log(dir.length, 'textures,', (at / 1e6).toFixed(1), 'MB in the file,', (gpu / 1e6).toFixed(0), 'MB on the graphics card');
}
// colour half of DXT5 blocks as DXT1: there the order of the two end colours has a meaning, so some blocks are turned round
function dxt1(s) {
  const n = s.length / 16, d = Buffer.allocUnsafe(n * 8), S = new DataView(s.buffer, s.byteOffset, s.length), T = new DataView(d.buffer, d.byteOffset, d.length);
  for (let i = 0; i < n; i++) { const a = S.getUint16(i * 16 + 8, true), b = S.getUint16(i * 16 + 10, true), x = S.getUint32(i * 16 + 12, true), o = i * 8;
    if (a > b) { T.setUint16(o, a, true); T.setUint16(o + 2, b, true); T.setUint32(o + 4, x, true); } else if (a < b) { T.setUint16(o, b, true); T.setUint16(o + 2, a, true); T.setUint32(o + 4, (x ^ 0x55555555) >>> 0, true); } else { T.setUint16(o, a, true); T.setUint16(o + 2, b, true); T.setUint32(o + 4, 0, true); } }
  return d;
}
