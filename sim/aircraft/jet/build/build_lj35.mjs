// Builds assets/models/learjet35a_opt.glb from the Sketchfab source (_shots/lj35src/scene.gltf, CC-BY-4.0
// mudkipz321). Offline tool, run from the project root:
//
//   node sim/aircraft/jet/build/build_lj35.mjs [--src _shots/lj35src/scene.gltf] [--out assets/models/learjet35a_opt.glb]
//
// 1. python tools/pack_glb.py: drops the passenger-cabin interior + hidden micro detail (lj35_drop.txt),
//    textures ≤ 2K (fuselage livery + tail; the small door / nacelle / rudder / cockpit textures ≤ 1K),
//    fuselage alpha BLEND → MASK (window cut-outs), animation channels of removed nodes dropped.
// 2. here: darkens the (kept) cabin wall shell so the windows read as tinted, simplifies the over-dense
//    meshes with meshoptimizer (vendored, WASM; absolute error ≤ 1.5–4 mm outside, ≤ 0.35–0.5 mm on the dash),
//    merges every static (non-animated) mesh per material into one mesh per zone ('ext' exterior, 'pit' cockpit:
//    JetAircraft hides the cockpit zone from far away), merges each animated node's rigid children per material,
//    keeps lamps and glass separate, and rewrites a compact GLB.
// 3. the Learjet's own dash / glareshield / pedestal / throttle quadrant / yokes / rudder pedals / compass
//    (lj35_dash.txt [keep]) are NOT merged: every node keeps its original name (three.js: sanitized name in
//    .name, the original in .userData.name) and transform, grouped under the node "LJ35_Dash" (identity, child of
//    GLTF_SceneRootNode, so world = model space = lj35_dashmap.json space; userData.lj35 = 'dash'), for
//    lj35Panel.js / lj35Instruments.js / lj35Controls.js. Pure decor (instrument cases, deck plates, rails:
//    lj35_dash.txt [decor]) joins the cockpit zone merge.
// Result (Nov 2026 build, v2 with the dash): see the console summary (≈ 12–14 MB).
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MeshoptSimplifier } from '../../../../vendor/three/jsm/libs/meshopt_simplifier.module.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../../../..');
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const SRC = resolve(ROOT, opt('--src', '_shots/lj35src/scene.gltf'));
const OUT = resolve(ROOT, opt('--out', 'assets/models/learjet35a_opt.glb'));

// ---------------------------------------------------------------- stage 1 (python)
const tmp = mkdtempSync(join(tmpdir(), 'lj35-'));
const stage1 = join(tmp, 'stage1.glb');
const py = process.env.PYTHON || 'python';
const packArgs = [resolve(ROOT, 'tools/pack_glb.py'), SRC, stage1, '--max-tex', '2048',
  '--tex', 'Carpet=1024', '--tex', 'Wood=1024', '--tex', 'Leather=1024', '--tex', 'Fabric=1024',
  '--tex', 'Door_=1024', '--tex', 'Nacelle=1024', '--tex', 'RudderPaint=1024',
  '--drop-file', join(HERE, 'lj35_drop.txt'), '--alpha-mask', 'Fuselage'];
console.log(execFileSync(py, packArgs, { encoding: 'utf8' }).trim());

// ---------------------------------------------------------------- GLB in
function readGlb(buf) {
  const jl = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jl).toString('utf8'));
  const bl = buf.readUInt32LE(20 + jl);
  const bin = buf.subarray(28 + jl, 28 + jl + bl);
  return { json, bin };
}
const { json: G, bin: BIN } = readGlb(readFileSync(stage1));
rmSync(tmp, { recursive: true, force: true });

const COMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const TYPED = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array, 5121: Uint8Array, 5122: Int16Array, 5120: Int8Array };
function readAccessor(i) {
  const a = G.accessors[i], bv = G.bufferViews[a.bufferView], T = TYPED[a.componentType], n = COMP[a.type];
  const es = T.BYTES_PER_ELEMENT, stride = bv.byteStride || es * n, off = (bv.byteOffset || 0) + (a.byteOffset || 0);
  const out = new T(a.count * n);
  const dv = new DataView(BIN.buffer, BIN.byteOffset, BIN.byteLength);
  const get = { 5126: 'getFloat32', 5125: 'getUint32', 5123: 'getUint16', 5121: 'getUint8', 5122: 'getInt16', 5120: 'getInt8' }[a.componentType];
  for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) out[k * n + c] = dv[get](off + k * stride + c * es, true);
  return { data: out, type: a.type, normalized: !!a.normalized };
}
function viewBytes(bvi) {
  const bv = G.bufferViews[bvi];
  return BIN.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
}

// in-memory model ------------------------------------------------------------
const nodes = G.nodes.map((n) => ({ ...n, children: [...(n.children || [])] }));
const meshes = G.meshes.map((m) => ({
  name: m.name,
  primitives: m.primitives.map((p) => ({
    material: p.material,
    attributes: Object.fromEntries(Object.entries(p.attributes).map(([k, v]) => [k, readAccessor(v)])),
    indices: p.indices != null ? Uint32Array.from(readAccessor(p.indices).data) : null,
  })),
}));
const materials = G.materials.map((m) => JSON.parse(JSON.stringify(m)));
const animations = (G.animations || []).map((an) => ({
  name: an.name,
  channels: an.channels.map((c) => ({ sampler: c.sampler, target: { ...c.target } })),
  samplers: an.samplers.map((s) => ({ interpolation: s.interpolation || 'LINEAR', input: readAccessor(s.input), output: readAccessor(s.output) })),
}));
const images = (G.images || []).map((im) => ({ name: im.name, mimeType: im.mimeType, data: Buffer.from(viewBytes(im.bufferView)) }));
const textures = (G.textures || []).map((t) => ({ ...t }));
const samplers = (G.samplers || []).map((s) => ({ ...s }));
let sceneRoots = [...G.scenes[G.scene || 0].nodes];

// ---------------------------------------------------------------- matrices (column-major)
const I4 = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function mul(a, b) {
  const o = new Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += a[r + 4 * k] * b[k + 4 * c];
    o[r + 4 * c] = s;
  }
  return o;
}
function localMatrix(n) {
  if (n.matrix) return [...n.matrix];
  const [x, y, z, w] = n.rotation || [0, 0, 0, 1], [sx, sy, sz] = n.scale || [1, 1, 1], t = n.translation || [0, 0, 0];
  return [
    (1 - 2 * (y * y + z * z)) * sx, (2 * (x * y + z * w)) * sx, (2 * (x * z - y * w)) * sx, 0,
    (2 * (x * y - z * w)) * sy, (1 - 2 * (x * x + z * z)) * sy, (2 * (y * z + x * w)) * sy, 0,
    (2 * (x * z + y * w)) * sz, (2 * (y * z - x * w)) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    t[0], t[1], t[2], 1,
  ];
}
const parent = new Map();
nodes.forEach((n, i) => n.children.forEach((c) => parent.set(c, i)));
const world = new Map();
(function walk(list, P) { for (const i of list) { const M = mul(P, localMatrix(nodes[i])); world.set(i, M); walk(nodes[i].children, M); } })(sceneRoots, I4());
const det3 = (m) => m[0] * (m[5] * m[10] - m[9] * m[6]) - m[4] * (m[1] * m[10] - m[9] * m[2]) + m[8] * (m[1] * m[6] - m[5] * m[2]);
const maxScale = (m) => Math.max(Math.hypot(m[0], m[1], m[2]), Math.hypot(m[4], m[5], m[6]), Math.hypot(m[8], m[9], m[10]));
function normalMatrix(m) { // inverse transpose of the upper 3x3 (column-major 3x3 out)
  const a = m[0], b = m[4], c = m[8], d = m[1], e = m[5], f = m[9], g = m[2], h = m[6], k = m[10];
  const A = e * k - f * h, B = -(d * k - f * g), C = d * h - e * g;
  const D = -(b * k - c * h), E = a * k - c * g, F = -(a * h - b * g);
  const Gg = b * f - c * e, H = -(a * f - c * d), K = a * e - b * d;
  const det = a * A + b * B + c * C;
  // inverse = adj^T / det; inverse-transpose = adj / det (rows of cofactors)
  return [A / det, B / det, C / det, D / det, E / det, F / det, Gg / det, H / det, K / det];
}

// ---------------------------------------------------------------- names / zones
const nameOf = (i) => nodes[i].name || '';
const topOf = (i) => { let a = i; while (parent.has(a) && parent.get(a) !== 2 && nameOf(parent.get(a)) !== 'GLTF_SceneRootNode') a = parent.get(a); return a; };
const animated = new Set();
for (const an of animations) for (const c of an.channels) animated.add(c.target.node);
const underAnimated = new Set();
(function mark(list, inAnim) { for (const i of list) { const a = inAnim || animated.has(i); if (a) underAnimated.add(i); mark(nodes[i].children, a); } })(sceneRoots, false);
// Learjet dash nodes (lj35_dash.txt): [keep] = separate nodes under LJ35_Dash, [decor] = cockpit-zone merge
const DASH = { keep: [], decor: [] };
{
  let sec = null;
  for (const raw of readFileSync(join(HERE, 'lj35_dash.txt'), 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = line.match(/^\[(keep|decor)\]$/);
    if (m) { sec = m[1]; continue; }
    if (sec) DASH[sec].push(new RegExp(line));
  }
}
const dashKind = (i) => { const n = nameOf(topOf(i)); return DASH.keep.some((r) => r.test(n)) ? 'keep' : DASH.decor.some((r) => r.test(n)) ? 'decor' : null; };
const COCKPIT = /^(Cockpit Seat Back_26|Sun Visor_28|Sun Visor Mounts_29|Cockpit Seat Bottom_32|Cockpit Seat Base_33|Seat Panel 1_34|Seat Mount 2_35|Rudder Pedals_46|Rudder Pedal Arms_48|Cockpit Side Detail 1_50|Side Detail 1 \(1\)_51|Side Detail 1 \(4\)_52|Side Detail 1 \(5\)_53|Cup Holders_54|Chair Brace_56|Side Storage_72|Side Detail Prongs_76|Wedge_77|Wire Mount 1_78|Head Rests_79|Seat Belts_80|Compass Mount_88|Compass_117|Seat Recliner Axle_119|Wire Cap_120|Prongs_121|Wire 2 _122|Wire Mount 2_123|Rudder Pedals Wall Mount_128|Seat Rears_150|Cockpit Inner Shell_415|Door Frame_414)$/;
// lamps (emissive 'Light' material, switched individually at runtime) stay separate nodes
const SEPARATE = /^(Nav Lights_522|Tail Rear Light_514|Tail Top Light_513|Underside Light\.001_412|Wing Pod Lights_521|Cocopit Glass_391)$/;
const zoneOf = (i) => (nameOf(i) === 'Object_812' || COCKPIT.test(nameOf(topOf(i))) || dashKind(i) ? 'pit' : 'ext');

// ---------------------------------------------------------------- 2a. cabin walls: matte dark (windows read as tinted)
const cabinDark = materials.push({ name: 'Cabin_Dark', pbrMetallicRoughness: { baseColorFactor: [0.018, 0.019, 0.022, 1], metallicFactor: 0, roughnessFactor: 0.92 }, doubleSided: true }) - 1;
for (let i = 0; i < nodes.length; i++) if (nameOf(i) === 'Object_809' && nodes[i].mesh != null) for (const p of meshes[nodes[i].mesh].primitives) p.material = cabinDark;

// ---------------------------------------------------------------- 2b. simplification
await MeshoptSimplifier.ready;
// first match wins; ratio = target triangle fraction, err = max deviation in metres (world), lock = keep open borders
const RULES = [
  [/Seat Belts_80|Seat Recliner Axle_119/, { ratio: 0.06, err: 0.004 }],
  [/^(Wheel (L|LL|R|RR)_\d+|Nose Gear Wheel_498)$/, { ratio: 0.07, err: 0.004 }],
  [/^Object_808$/, { ratio: 0.5, err: 0.0015, lock: true }], // fuselage skin (livery UVs)
  [/^(Lower Door_302|Upper Door_313)$/, { ratio: 0.3, err: 0.0015, lock: true }],
  [/^(Wings_516|Tail Wings_518|Tail_509|Wing Pods_517|Nacelle_373|Fuselage Wing Section_395)$/, { ratio: 0.45, err: 0.0015, lock: true }],
  [/Sun Visor|Cup Holders|Side Detail|Chair Brace|Cockpit Seat|Seat Rears|Head Rests|Wire 2 _122/, { ratio: 0.3, err: 0.002 }],
  [/./, null],
];
const ruleFor = (i, tris) => {
  // dash: seen from 0.4–0.9 m, so a much tighter error; the over-tessellated switch / knob / dial clusters
  // (up to 4 K triangles per toggle) still drop to a fraction
  if (dashKind(i)) {
    if (nameOf(topOf(i)) === 'Main Console + Dash_27') return { ratio: 0.4, err: 0.0005, lock: true };
    return tris > 600 ? { ratio: 0.12, err: 0.00035 } : null;
  }
  for (let a = i; a != null; a = parent.get(a)) for (const [re, r] of RULES.slice(0, -1)) if (re.test(nameOf(a))) return r;
  return null;
};
// weld exact duplicates first (some parts were exported fully unwelded, which blocks every collapse)
function weld(p) {
  const keys = Object.keys(p.attributes), nv = p.attributes.POSITION.data.length / 3;
  const map = new Map(), remap = new Uint32Array(nv);
  let n = 0;
  for (let v = 0; v < nv; v++) {
    let key = '';
    for (const k of keys) {
      const a = p.attributes[k], c = COMP[a.type];
      for (let j = 0; j < c; j++) key += Math.round(a.data[v * c + j] * 1e5) + ',';
    }
    let t = map.get(key);
    if (t === undefined) { t = n++; map.set(key, t); }
    remap[v] = t;
  }
  if (n === nv) return;
  for (const k of keys) {
    const a = p.attributes[k], c = COMP[a.type], dst = new a.data.constructor(n * c);
    for (let v = 0; v < nv; v++) for (let j = 0; j < c; j++) dst[remap[v] * c + j] = a.data[v * c + j];
    a.data = dst;
  }
  p.indices = p.indices.map((i) => remap[i]);
}
for (const m of meshes) for (const p of m.primitives) weld(p);

let before = 0, after = 0;
const meshOwners = new Map();
nodes.forEach((n, i) => { if (n.mesh != null) { if (!meshOwners.has(n.mesh)) meshOwners.set(n.mesh, []); meshOwners.get(n.mesh).push(i); } });
for (const [mi, owners] of meshOwners) {
  const i = owners[0];
  const M = world.get(i);
  if (!M) continue;
  for (const p of meshes[mi].primitives) {
    const tris = p.indices.length / 3;
    before += tris;
    let rule = ruleFor(i, tris);
    if (!rule && !dashKind(i) && tris > 6000) rule = { ratio: 0.35, err: 0.0015 };
    else if (!rule && !dashKind(i) && tris > 1500) rule = { ratio: 0.55, err: 0.001 };
    if (!rule) { after += tris; continue; }
    const pos = p.attributes.POSITION.data;
    const target = Math.max(3, Math.floor((tris * rule.ratio)) * 3);
    const errLocal = rule.err / maxScale(M);
    const flags = ['ErrorAbsolute', ...(rule.lock ? ['LockBorder'] : [])];
    let idx;
    if (p.attributes.NORMAL) {
      // normals as attributes (weight 0.5) so creases / smooth shading survive; UVs follow the position-based seams
      const nrm = p.attributes.NORMAL.data;
      idx = MeshoptSimplifier.simplifyWithAttributes(p.indices, pos, 3, nrm, 3, [0.5, 0.5, 0.5], null, target, errLocal, flags)[0];
    } else idx = MeshoptSimplifier.simplify(p.indices, pos, 3, target, errLocal, flags)[0];
    if (idx.length < 3) { after += tris; continue; }
    // compact vertices
    const remap = new Int32Array(pos.length / 3).fill(-1);
    let nv = 0;
    for (let k = 0; k < idx.length; k++) if (remap[idx[k]] < 0) remap[idx[k]] = nv++;
    for (const key in p.attributes) {
      const at = p.attributes[key], n = COMP[at.type], src = at.data, dst = new src.constructor(nv * n);
      for (let v = 0; v < remap.length; v++) if (remap[v] >= 0) for (let c = 0; c < n; c++) dst[remap[v] * n + c] = src[v * n + c];
      at.data = dst;
    }
    p.indices = Uint32Array.from(idx, (v) => remap[v]);
    after += p.indices.length / 3;
  }
}
console.log(`simplified: ${before} -> ${after} triangles`);

// ---------------------------------------------------------------- 2c. merge static meshes per (zone, material)
const groups = new Map();
for (let i = 0; i < nodes.length; i++) {
  const n = nodes[i];
  if (n.mesh == null || !world.has(i) || underAnimated.has(i) || SEPARATE.test(nameOf(i)) || SEPARATE.test(nameOf(topOf(i))) || dashKind(i) === 'keep') continue;
  const M = world.get(i), N3 = normalMatrix(M), flip = det3(M) < 0;
  for (const p of meshes[n.mesh].primitives) {
    const sig = Object.keys(p.attributes).sort().join(',');
    const key = `${zoneOf(i)}|${p.material}|${sig}`;
    if (!groups.has(key)) groups.set(key, { zone: zoneOf(i), material: p.material, sig, parts: [] });
    groups.get(key).parts.push({ p, M, N3, flip });
  }
  delete n.mesh;
}
function mergeGroup(gr) {
  let nv = 0, ni = 0;
  for (const { p } of gr.parts) { nv += p.attributes.POSITION.data.length / 3; ni += p.indices.length; }
  const attrs = {};
  for (const key of gr.sig.split(',')) {
    const a0 = gr.parts[0].p.attributes[key];
    attrs[key] = { type: a0.type, normalized: a0.normalized, data: new a0.data.constructor(nv * COMP[a0.type]) };
  }
  const index = new Uint32Array(ni);
  let vo = 0, io = 0;
  for (const { p, M, N3, flip } of gr.parts) {
    const cnt = p.attributes.POSITION.data.length / 3;
    for (const key in attrs) {
      const src = p.attributes[key].data, dst = attrs[key].data, n = COMP[attrs[key].type];
      if (key === 'POSITION') {
        for (let v = 0; v < cnt; v++) {
          const x = src[v * 3], y = src[v * 3 + 1], z = src[v * 3 + 2];
          dst[(vo + v) * 3] = M[0] * x + M[4] * y + M[8] * z + M[12];
          dst[(vo + v) * 3 + 1] = M[1] * x + M[5] * y + M[9] * z + M[13];
          dst[(vo + v) * 3 + 2] = M[2] * x + M[6] * y + M[10] * z + M[14];
        }
      } else if (key === 'NORMAL') {
        for (let v = 0; v < cnt; v++) {
          const x = src[v * 3], y = src[v * 3 + 1], z = src[v * 3 + 2];
          let nx = N3[0] * x + N3[1] * y + N3[2] * z, ny = N3[3] * x + N3[4] * y + N3[5] * z, nz = N3[6] * x + N3[7] * y + N3[8] * z;
          const l = Math.hypot(nx, ny, nz) || 1;
          dst[(vo + v) * 3] = nx / l; dst[(vo + v) * 3 + 1] = ny / l; dst[(vo + v) * 3 + 2] = nz / l;
        }
      } else dst.set(src.subarray(0, cnt * n), vo * n);
    }
    for (let k = 0; k < p.indices.length; k += 3) {
      index[io + k] = p.indices[k] + vo;
      index[io + k + 1] = p.indices[k + (flip ? 2 : 1)] + vo;
      index[io + k + 2] = p.indices[k + (flip ? 1 : 2)] + vo;
    }
    vo += cnt; io += p.indices.length;
  }
  return meshes.push({ name: `Merged_${gr.zone}_${materials[gr.material].name}`, primitives: [{ material: gr.material, attributes: attrs, indices: index }] }) - 1;
}
const mergedRoots = [];
for (const gr of groups.values()) {
  const mi = mergeGroup(gr);
  mergedRoots.push(nodes.push({ name: `Merged_${gr.zone}_${materials[gr.material].name}`, mesh: mi, children: [] }) - 1);
}
// the merged meshes live in model space (identity transform) under a new root node
const mergedRoot = nodes.push({ name: 'LJ35_Static', children: mergedRoots }) - 1;
sceneRoots.push(mergedRoot);

// animated sub-trees: everything rigidly attached to the same animated node (itself or a static descendant
// without another animated node in between) is merged per material into one child mesh of that node
function invertAffine(m) {
  const a = m[0], b = m[4], c = m[8], d = m[1], e = m[5], f = m[9], g = m[2], h = m[6], k = m[10];
  const A = e * k - f * h, B = -(d * k - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  const r = [
    A / det, B / det, C / det, 0,
    -(b * k - c * h) / det, (a * k - c * g) / det, -(a * h - b * g) / det, 0,
    (b * f - c * e) / det, -(a * f - c * d) / det, (a * e - b * d) / det, 0,
    0, 0, 0, 1,
  ];
  // r is column-major inverse of the 3x3 part (columns = rows of the cofactor matrix / det)
  const tx = m[12], ty = m[13], tz = m[14];
  r[12] = -(r[0] * tx + r[4] * ty + r[8] * tz);
  r[13] = -(r[1] * tx + r[5] * ty + r[9] * tz);
  r[14] = -(r[2] * tx + r[6] * ty + r[10] * tz);
  return r;
}
const agroups = new Map();
for (let i = 0; i < nodes.length; i++) {
  const n = nodes[i];
  if (n.mesh == null || !underAnimated.has(i) || !world.has(i) || SEPARATE.test(nameOf(i))) continue;
  let A = i;
  while (!animated.has(A)) A = parent.get(A);
  const M = mul(invertAffine(world.get(A)), world.get(i)), N3 = normalMatrix(M), flip = det3(M) < 0;
  for (const p of meshes[n.mesh].primitives) {
    const sig = Object.keys(p.attributes).sort().join(',');
    const key = `${A}|${p.material}|${sig}`;
    if (!agroups.has(key)) agroups.set(key, { zone: 'anim', anchor: A, material: p.material, sig, parts: [] });
    agroups.get(key).parts.push({ p, M, N3, flip });
  }
  delete n.mesh;
}
for (const gr of agroups.values()) {
  const mi = mergeGroup(gr);
  nodes[gr.anchor].children.push(nodes.push({ name: `${nameOf(gr.anchor)}~${materials[gr.material].name}`, mesh: mi, children: [] }) - 1);
}

// ---------------------------------------------------------------- 2c'. the dash group (original nodes, not merged)
{
  const sceneRootNode = nodes.findIndex((n) => n.name === 'GLTF_SceneRootNode');
  const P = nodes[sceneRootNode];
  const tops = P.children.filter((c) => dashKind(c) === 'keep');
  P.children = P.children.filter((c) => dashKind(c) !== 'keep');
  const g = nodes.push({ name: 'LJ35_Dash', children: tops, extras: { lj35: 'dash' } }) - 1;
  P.children.push(g);
  console.log(`dash: ${tops.length} top-level nodes kept separate under LJ35_Dash`);
}

// ---------------------------------------------------------------- 2d. prune empty nodes, rebuild everything
const keepNode = new Map();
function keepWalk(i) {
  const n = nodes[i];
  n.children = n.children.filter((c) => keepWalk(c));
  const k = n.mesh != null || n.children.length > 0 || animated.has(i);
  return k;
}
sceneRoots = sceneRoots.filter((r) => keepWalk(r));
const order = [];
(function walk(list) { for (const i of list) { keepNode.set(i, order.length); order.push(i); walk(nodes[i].children); } })(sceneRoots);

const out = { asset: { ...G.asset, generator: 'T-Flight 3D build_lj35.mjs (from Sketchfab-14.85.0)' }, scene: 0, scenes: [{ name: 'Learjet35A', nodes: [] }],
  nodes: [], meshes: [], materials: [], textures: [], images: [], samplers: [], accessors: [], bufferViews: [], buffers: [], animations: [] };
const chunks = [];
let blen = 0;
function pushView(bytes, target) {
  while (blen % 4) { chunks.push(Buffer.alloc(1)); blen++; }
  const v = { buffer: 0, byteOffset: blen, byteLength: bytes.byteLength };
  if (target) v.target = target;
  chunks.push(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  blen += bytes.byteLength;
  return out.bufferViews.push(v) - 1;
}
const CT = (arr) => (arr instanceof Float32Array ? 5126 : arr instanceof Uint32Array ? 5125 : arr instanceof Uint16Array ? 5123 : arr instanceof Uint8Array ? 5121 : arr instanceof Int16Array ? 5122 : 5120);
function pushAccessor({ data, type, normalized }, { target, minmax } = {}) {
  const n = COMP[type];
  const acc = { bufferView: pushView(data, target), componentType: CT(data), count: data.length / n, type };
  if (normalized) acc.normalized = true;
  if (minmax) {
    const mn = new Array(n).fill(Infinity), mx = new Array(n).fill(-Infinity);
    for (let k = 0; k < data.length; k += n) for (let c = 0; c < n; c++) { const v = data[k + c]; if (v < mn[c]) mn[c] = v; if (v > mx[c]) mx[c] = v; }
    acc.min = mn; acc.max = mx;
  }
  return out.accessors.push(acc) - 1;
}
const matMap = new Map(), texMap = new Map(), imgMap = new Map(), sampMap = new Map(), meshMap = new Map();
function texRefs(o, list) {
  if (Array.isArray(o)) o.forEach((v) => texRefs(v, list));
  else if (o && typeof o === 'object') for (const k in o) { if (k === 'index' && typeof o[k] === 'number') list.push(o); else texRefs(o[k], list); }
  return list;
}
function useMaterial(mi) {
  if (matMap.has(mi)) return matMap.get(mi);
  const m = JSON.parse(JSON.stringify(materials[mi]));
  for (const ref of texRefs(m, [])) {
    const ti = ref.index;
    if (!texMap.has(ti)) {
      const t = { ...textures[ti] };
      if (t.source != null) {
        if (!imgMap.has(t.source)) {
          const im = images[t.source];
          imgMap.set(t.source, out.images.push({ name: im.name, mimeType: im.mimeType, bufferView: pushView(im.data) }) - 1);
        }
        t.source = imgMap.get(t.source);
      }
      if (t.sampler != null) {
        if (!sampMap.has(t.sampler)) sampMap.set(t.sampler, out.samplers.push({ ...samplers[t.sampler] }) - 1);
        t.sampler = sampMap.get(t.sampler);
      }
      texMap.set(ti, out.textures.push(t) - 1);
    }
    ref.index = texMap.get(ti);
  }
  const k = out.materials.push(m) - 1;
  matMap.set(mi, k);
  return k;
}
let triTotal = 0, triPit = 0, triDash = 0, drawCalls = 0, dashCalls = 0;
const dashMeshes = new Set();
(function mark(list, inDash) { for (const i of list) { const d = inDash || nodes[i].name === 'LJ35_Dash'; if (d && nodes[i].mesh != null) dashMeshes.add(nodes[i].mesh); mark(nodes[i].children, d); } })(sceneRoots, false);
function useMesh(mi) {
  if (meshMap.has(mi)) return meshMap.get(mi);
  const m = meshes[mi];
  const prims = m.primitives.map((p) => {
    const nv = p.attributes.POSITION.data.length / 3;
    const attributes = {};
    for (const key of Object.keys(p.attributes).sort()) attributes[key] = pushAccessor(p.attributes[key], { target: 34962, minmax: key === 'POSITION' });
    const idx = nv < 65536 ? Uint16Array.from(p.indices) : p.indices;
    triTotal += p.indices.length / 3;
    if (/^Merged_pit_/.test(m.name || '')) triPit += p.indices.length / 3;
    if (dashMeshes.has(mi)) { triDash += p.indices.length / 3; dashCalls++; }
    drawCalls++;
    return { attributes, indices: pushAccessor({ data: idx, type: 'SCALAR' }, { target: 34963 }), material: useMaterial(p.material), mode: 4 };
  });
  const k = out.meshes.push({ name: m.name, primitives: prims }) - 1;
  meshMap.set(mi, k);
  return k;
}
for (const i of order) {
  const n = nodes[i], o = { name: n.name };
  for (const k of ['matrix', 'translation', 'rotation', 'scale']) if (n[k]) o[k] = n[k];
  if (n.mesh != null) o.mesh = useMesh(n.mesh);
  if (n.extras) o.extras = n.extras;
  if (n.children.length) o.children = n.children.map((c) => keepNode.get(c));
  out.nodes.push(o);
}
out.scenes[0].nodes = sceneRoots.map((r) => keepNode.get(r));
for (const an of animations) {
  const chans = an.channels.filter((c) => keepNode.has(c.target.node));
  if (!chans.length) continue;
  const sMap = new Map(), samp = [];
  for (const c of chans) {
    if (!sMap.has(c.sampler)) {
      const s = an.samplers[c.sampler];
      sMap.set(c.sampler, samp.push({ interpolation: s.interpolation, input: pushAccessor(s.input, { minmax: true }), output: pushAccessor(s.output) }) - 1);
    }
  }
  out.animations.push({ name: an.name, samplers: samp, channels: chans.map((c) => ({ sampler: sMap.get(c.sampler), target: { node: keepNode.get(c.target.node), path: c.target.path } })) });
}
while (blen % 4) { chunks.push(Buffer.alloc(1)); blen++; }
out.buffers.push({ byteLength: blen });
for (const k of ['textures', 'images', 'samplers', 'animations']) if (!out[k].length) delete out[k];
const used = new Set();
JSON.stringify(out, (k, v) => { if (k === 'extensions' && v && typeof v === 'object') Object.keys(v).forEach((e) => used.add(e)); return v; });
if (used.size) out.extensionsUsed = [...used];
let js = Buffer.from(JSON.stringify(out), 'utf8');
if (js.length % 4) js = Buffer.concat([js, Buffer.alloc(4 - (js.length % 4), 0x20)]);
const bin = Buffer.concat(chunks);
const header = Buffer.alloc(12), jh = Buffer.alloc(8), bh = Buffer.alloc(8);
const total = 12 + 8 + js.length + 8 + bin.length;
header.write('glTF', 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(total, 8);
jh.writeUInt32LE(js.length, 0); jh.write('JSON', 4);
bh.writeUInt32LE(bin.length, 0); bh.write('BIN\0', 4);
writeFileSync(OUT, Buffer.concat([header, jh, js, bh, bin]));
console.log(`${OUT}: ${(total / 1e6).toFixed(1)} MB, nodes ${out.nodes.length}, meshes ${out.meshes.length}, draw calls ${drawCalls}, ` +
  `materials ${out.materials.length}, images ${out.images?.length || 0}, triangles ${triTotal} (cockpit zone ${triPit}, dash ${triDash} in ${dashCalls} meshes), ` +
  `animation channels ${out.animations?.reduce((s, a) => s + a.channels.length, 0) || 0}`);
