// Reader for DCS World model files (.edm, version 8 and 10). Own code; the layout of the format is documented by
// Nicholas Devenish's Blender_ioEDM (MIT). Everything in the file is treated as plain data.
//
//   import { readEDM } from './edm.mjs';
//   const m = readEDM('cockpit.edm');   // { materials, nodes, render, connectors, lights, box }
//   m.world(nodeIndex, { 12: 1 })       // matrix (column-major, 16 numbers) of a node, with animation arguments set
//   node tools/gltf/edm.mjs file.edm    // prints what is inside
//
// Space: metres, x forward, y up, z to the right (as DCS). Quaternions are kept as [x, y, z, w].
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const mul = (a, b) => { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; };
export const ident = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
export const fromTRS = (t, q, s = [1, 1, 1]) => {
  const [x, y, z, w] = q, n = Math.hypot(x, y, z, w) || 1, a = x / n, b = y / n, c = z / n, d = w / n;
  return [(1 - 2 * (b * b + c * c)) * s[0], 2 * (a * b + c * d) * s[0], 2 * (a * c - b * d) * s[0], 0, 2 * (a * b - c * d) * s[1], (1 - 2 * (a * a + c * c)) * s[1], 2 * (b * c + a * d) * s[1], 0,
    2 * (a * c + b * d) * s[2], 2 * (b * c - a * d) * s[2], (1 - 2 * (a * a + b * b)) * s[2], 0, t[0], t[1], t[2], 1];
};
export const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
export const slerp = (a, b, t) => { let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3], s = 1; if (d < 0) { d = -d; s = -1; } if (d > 0.9999) { const o = a.map((v, i) => v + (s * b[i] - v) * t), n = Math.hypot(...o); return o.map((v) => v / n); } const h = Math.acos(d), k = Math.sin(h), p = Math.sin((1 - t) * h) / k, q = Math.sin(t * h) / k * s; return a.map((v, i) => v * p + b[i] * q); };
const sample = (K, t, mix) => { if (t <= K[0].t) return K[0].v; for (let i = 1; i < K.length; i++) if (t <= K[i].t) { const u = K[i].t === K[i - 1].t ? 1 : (t - K[i - 1].t) / (K[i].t - K[i - 1].t); return mix(K[i - 1].v, K[i].v, u); } return K[K.length - 1].v; };
const lerp3 = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

export function readEDM(file) {
  const b = fs.readFileSync(file); let p = 0, V = 0, strings = null;
  const fail = (m) => { throw new Error(`${path.basename(file)} at byte ${p}: ${m}`); };
  const u8 = () => b[p++], u16 = () => { p += 2; return b.readUInt16LE(p - 2); }, u32 = () => { p += 4; return b.readUInt32LE(p - 4); }, i32 = () => { p += 4; return b.readInt32LE(p - 4); }, f32 = () => { p += 4; return b.readFloatLE(p - 4); }, f64 = () => { p += 8; return b.readDoubleLE(p - 8); };
  const many = (n, f) => { if (n > b.length) fail(`list of ${n}`); const o = new Array(n); for (let i = 0; i < n; i++) o[i] = f(); return o; };
  const cyr = new TextDecoder('windows-1251'), text = () => { const n = u32(); if (n > 4096) fail(`text of ${n} bytes`); p += n; return cyr.decode(b.subarray(p - n, p)); };
  const str = () => { if (V !== 10) return text(); const i = u32(); if (i >= strings.length) fail(`text number ${i} of ${strings.length}`); return strings[i]; };
  const len = u32, list = (f) => many(len(), f), vd = (n) => many(n, f64), vf = (n) => many(n, f32); // matrices are stored column by column, the way WebGL wants them

  // ---- properties
  const VAL = { 'unsigned int': u32, float: f32, 'osg::Vec2f': () => vf(2), 'osg::Vec3f': () => vf(3), 'osg::Vec4f': () => vf(4), 'osg::Vec3d': () => vd(3), 'const char*': str };
  function prop() {
    const T = str(); let m;
    if ((m = /^model::Property<(.+)>$/.exec(T))) { const n = str(), f = VAL[m[1]]; if (!f) fail(`property type ${m[1]}`); return { n, v: f() }; }
    if ((m = /^model::AnimatedProperty<(.+)>$/.exec(T))) { const n = str(), arg = u32(), f = VAL[m[1]]; if (!f) fail(`animated type ${m[1]}`); return { n, arg, keys: many(u32(), () => ({ t: f64(), v: f() })) }; }
    if (T === 'model::ArgumentProperty') return { n: str(), arg: u32() };
    return fail(`property ${T}`);
  }
  const props = () => { const o = {}; for (let n = u32(); n > 0; n--) { const q = prop(); o[q.n] = q.keys ? { arg: q.arg, keys: q.keys } : q.arg != null ? { arg: q.arg } : q.v; } return o; };
  const base = () => ({ name: text(), version: u32(), props: props() });

  // ---- header, materials
  if (b.subarray(0, 3).toString('latin1') !== 'EDM') fail('not an EDM file'); p = 3; V = u16(); if (V !== 8 && V !== 10) fail(`version ${V}`);
  if (V === 10) { const n = u32(); strings = cyr.decode(b.subarray(p, p + n)).split('\0').filter(Boolean); p += n; }
  for (let k = 0; k < 2; k++) for (let n = u32(); n > 0; n--) { str(); u32(); } // two counts of what follows
  if (str() !== 'model::RootNode') fail('no root'); const root = base(); if (root.props.__VERSION__ === 2) u8(); const lo = vd(3), hi = vd(3); vd(12);
  const MAT = {
    BLENDING: u8, CULLING: u8, DEPTH_BIAS: u32, TEXTURE_COORDINATES_CHANNELS: () => many(u32(), i32), MATERIAL_NAME: str, NAME: str, SHADOWS: u8, VERTEX_FORMAT: () => many(u32(), u8), UNIFORMS: props, ANIMATED_UNIFORMS: props,
    TEXTURES: () => list(() => { const slot = u32(); i32(); const name = str(); p += 16; return { slot, name, matrix: vf(16) }; }),
  };
  const materials = many(len(), () => { const o = {}; for (let n = u32(); n > 0; n--) { const k = str(); if (!MAT[k]) fail(`material entry ${k}`); o[k.toLowerCase()] = MAT[k](); } return o; }); u32(); const args = u32();

  // ---- the tree of moving parts
  const key = (n) => () => ({ t: f64(), v: vd(n) });
  const NODE = {
    'model::Node': base, 'model::TransformNode': () => ({ ...base(), matrix: vd(16) }), 'model::Bone': () => ({ ...base(), matrix: vd(16), bind: vd(16) }),
    'model::ArgAnimationNode': () => ({ ...base(), matrix: vd(16), pos: vd(3), q1: vd(4), q2: vd(4), scale: vd(3), P: list(() => ({ arg: u32(), K: many(u32(), key(3)) })), R: list(() => ({ arg: u32(), K: many(u32(), key(4)) })), S: list(() => ({ arg: u32(), K: many(u32(), key(4)), K2: many(u32(), key(3)) })) }),
    'model::ArgVisibilityNode': () => ({ ...base(), vis: list(() => ({ arg: u32(), ranges: many(u32(), () => vd(2)) })) }), 'model::LodNode': () => ({ ...base(), lod: many(u32(), () => vd(2)) }), 'model::BillboardNode': () => { const o = base(); p += 154; return o; },
  };
  for (const k of ['ArgRotationNode', 'ArgPositionNode', 'ArgScaleNode']) NODE['model::' + k] = NODE['model::ArgAnimationNode'];
  NODE['model::ArgAnimatedBone'] = () => ({ ...NODE['model::ArgAnimationNode'](), bind: vd(16) });
  const typed = (T) => () => { const t = str(); if (!T[t]) fail(`unknown part ${t}`); return { type: t.replace('model::', ''), ...T[t]() }; };
  const nodes = list(typed(NODE)); for (const n of nodes) { n.parent = i32(); if (n.parent >= nodes.length) fail('parent out of range'); }

  // ---- what is drawn
  const numbers = (f) => { const n = u32(), stride = u32(), a = new Float32Array(n * stride); if (p + a.byteLength > b.length) fail('vertices run past the end'); new Uint8Array(a.buffer).set(b.subarray(p, p + a.byteLength)); p += a.byteLength; return { n, stride, a, f }; };
  const indices = () => { const k = u8(), n = u32(); u32(); const T = [Uint8Array, Uint16Array, Uint32Array][k]; if (!T) fail(`index type ${k}`); const a = new T(n); if (p + a.byteLength > b.length) fail('triangles run past the end'); new Uint8Array(a.buffer).set(b.subarray(p, p + a.byteLength)); p += a.byteLength; return a; };
  const parents = () => { const n = u32(); return n === 1 ? [{ node: u32(), to: i32() && -1, damage: -1 }] : many(n, () => ({ node: u32(), to: i32(), damage: i32() })); };
  const DRAW = {
    'model::RenderNode': () => { const o = base(); u32(); o.material = u32(); o.parents = parents(); o.V = numbers(); o.I = indices(); return o; },
    'model::SkinNode': () => { const o = base(); u32(); o.material = u32(); o.bones = many(u32(), u32); u32(); o.V = numbers(); o.I = indices(); return o; },
    'model::Connector': () => ({ ...base(), node: u32(), data: u32() }),
    'model::ShellNode': () => { const o = base(); o.node = u32(); o.format = many(u32(), u8); o.V = numbers(); o.I = indices(); return o; },
    'model::SegmentsNode': () => { const o = base(); u32(); o.seg = many(u32(), () => vf(6)); return o; },
    'model::LightNode': () => { const o = base(); o.node = u32(); u8(); o.light = props(); u8(); return o; },
    'model::FakeOmniLightsNode': () => { const o = base(); p += 20; o.omni = many(u32(), () => vd(6)); return o; },
    'model::FakeSpotLightsNode': () => { const o = base(); u32(); u32(); o.parents = many(u32(), () => ({ node: u32(), to: u32(), v: vf(3) })); const n = u32(); p += 65 * n; o.spots = n; return o; },
  };
  const groups = {}; for (let n = u32(); n > 0; n--) { const k = str(); groups[k] = list(typed(DRAW)); }
  if (p !== b.length) console.warn(`${path.basename(file)}: ${b.length - p} bytes left over`);

  // ---- poses
  const local = (n, A) => {
    if (n.pos) { let t = n.pos.slice(), q = [0, 0, 0, 1]; for (const c of n.P) if (c.K.length) t = t.map((v, i) => v + sample(c.K, A[c.arg] ?? 0, lerp3)[i]); for (const c of n.R) if (c.K.length) q = qmul(q, sample(c.K, A[c.arg] ?? 0, slerp)); return mul(n.matrix, fromTRS(t, qmul(n.q1, q), n.scale)); }
    return n.matrix || ident();
  };
  const world = (i, A = {}) => { let m = ident(); for (let k = i, guard = 0; k >= 0 && guard < 200; k = nodes[k].parent, guard++) m = mul(local(nodes[k], A), m); return m; };
  const chain = (i) => { const o = []; for (let k = i, g = 0; k >= 0 && g < 200; k = nodes[k].parent, g++) o.push(k); return o; }; // nearest first
  const shown = (i, A = {}) => chain(i).every((k) => !nodes[k].vis || nodes[k].vis.every((v) => v.ranges.some(([a, z]) => (A[v.arg] ?? 0) >= a && (A[v.arg] ?? 0) < z)));
  return { version: V, box: [lo, hi], args, materials, nodes, render: groups.RENDER_NODES || [], connectors: groups.CONNECTORS || [], lights: groups.LIGHT_NODES || [], shells: groups.SHELL_NODES || [], groups: Object.keys(groups), local, world, chain, shown };
}

// where the channels of a material's vertices start: position 0, normal 1, texture 4, bone weights 21
export const layout = (f) => { const at = (k) => f.slice(0, k).reduce((a, v) => a + v, 0); return { pos: 0, w: f[0] > 3 ? 3 : -1, nor: f[1] ? at(1) : -1, uv: f[4] ? at(4) : -1, uvs: f[4] || 0, bones: f[21] ? at(21) : -1 }; };

// the triangles of a render node per parent node: [{ node, damage, idx }]
export function split(r) {
  if (r.parents.length === 1) return [{ node: r.parents[0].node, damage: -1, idx: r.I }];
  if (r.parents[r.parents.length - 1].to === r.I.length) { let a = 0; return r.parents.map((q) => { const o = { node: q.node, damage: q.damage, idx: r.I.subarray(a, q.to) }; a = q.to; return o; }).filter((q) => q.idx.length); }
  const by = r.parents.map(() => []); for (let t = 0; t + 2 < r.I.length; t += 3) by[Math.round(r.V.a[r.I[t] * r.V.stride + 3])]?.push(r.I[t], r.I[t + 1], r.I[t + 2]); // the parent's number sits in the 4th position value
  return r.parents.map((q, k) => ({ node: q.node, damage: q.damage, idx: by[k] })).filter((q) => q.idx.length);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const m = readEDM(process.argv[2]), T = new Map(), cnt = (L) => Object.entries(L.reduce((a, n) => ((a[n.type] = (a[n.type] || 0) + 1), a), {})).map(([k, v]) => `${v} ${k}`).join(', '), r3 = (v) => (Array.isArray(v) ? v.map((q) => +q.toFixed(3)) : typeof v === 'number' ? +v.toFixed(3) : v);
  for (const r of m.render) if (r.I) T.set(r.material, (T.get(r.material) || 0) + r.I.length / 3);
  console.log(`version ${m.version}, box ${m.box.map((q) => r3(q).join(' ')).join(' .. ')}, ${m.args} arguments\nnodes: ${cnt(m.nodes)}\ndrawn: ${cnt(m.render)}; ${m.connectors.length} connectors, ${m.lights.length} lights, ${m.shells.length} shells; groups ${m.groups}`);
  m.materials.forEach((q, i) => console.log(String(T.get(i) || 0).padStart(7), `#${i} ${q.name} | ${q.material_name} | blend ${q.blending} cull ${q.culling} | ${(q.textures || []).map((t) => t.slot + ':' + t.name).join(' ')} | ${Object.entries(q.uniforms || {}).map(([k, v]) => k + '=' + JSON.stringify(v?.keys ? { arg: v.arg } : r3(v))).join(' ')} | anim ${Object.entries(q.animated_uniforms || {}).map(([k, v]) => k + ':' + v.arg).join(' ')} | ${q.vertex_format?.join('')}`));
  console.log('triangles', [...T.values()].reduce((a, v) => a + v, 0));
}
