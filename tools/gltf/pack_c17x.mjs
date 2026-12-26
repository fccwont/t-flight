// Delta Simulations C-17 flight deck (MSFS glTF) -> assets/models/c17x_pit.bin (geometry, controls) and c17x_tex.bin
// (block-compressed textures) for sim/f22/c17xpit.js. Same container as the A380X deck (pack_a380x.mjs).
// Source: github.com/Delta-Simulations/MSFS-C-17, 3D assets CC BY-NC 4.0 (see c17x_pit-LICENSE.txt).
//   node tools/gltf/pack_c17x.mjs <C17int.gltf> <texture dir (*.PNG.DDS)> <work dir> [geo|tex]      (from the repo root)
// Plain-coloured materials (about 110) share one palette material; lettering, lamp captions and gauge faces are cut out of
// their 4k-10k sheets and packed into two atlases by pack_c17x_atlas.py.
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import { execFileSync } from 'node:child_process';
import { MeshoptSimplifier, MeshoptEncoder } from 'meshoptimizer';
import { Src, M4 } from './pack_a380x_src.mjs';
import { sourceNormals } from './pack_a380x_normals.mjs';

const [gltf, texDir, work, only = ''] = process.argv.slice(2);
await MeshoptSimplifier.ready; await MeshoptEncoder.ready;

// plain glTF accessors (Blender export), own compact copy of each primitive
class BSrc extends Src {
  prim(q) {
    const A = q.attributes, f = (k, n, d) => (A[k] != null ? Float32Array.from(this.acc(A[k])) : new Float32Array(n * d)), pos = f('POSITION', 0, 3), nv = pos.length / 3;
    return { pos, nrm: f('NORMAL', nv, 3), uv: f('TEXCOORD_0', nv, 2), idx: Uint32Array.from(this.acc(q.indices)) };
  }
}
const S = new BSrc(gltf), g = S.g;

// ---------------------------------------------------------------- what to keep: the flight deck in front of its aft bulkhead
const ZAFT = +(process.env.ZAFT || 13.9);
const SKIP_MAT = /^(OCCLUDER BOOLS|Collision|VOID|WINDSHEILD|GLASS EXT|Exterior_Windshield|EFB_Suction|Coffee.*|RBF_Tag|Heart white|C_17_mirror|C-17_body|FUSE_.*|Cockpit Int Lod01|\(none\))$/;
const SKIP_NODE = /^(EFB|Hide_|collision|HeadAllign|OCCLUDER|WindowSlideL\.001|WindowSlideR\.001)/i;
const SCREEN = /^\$(?!EFB)/;
const GLASS = /^(Gauge glass|GLASS DISP|GLASS HUD|Glaresheild glass|Green Glass Fake)$/;
const DECAL = { 'PANEL OH DECAL': 1, 'Panels_Text_Decals': 1, 'Panels_Text_Decals_mETAL': 1, 'Decal Korry': 1, 'Panel LOADMASTER DECAL': 1, 'Cpit_Gauges': 1 };
const GLOW = /^(Paint_Glow|NIGHT LUMINATE)$/;
// nodes that move, or that the game reads for its click zones
const STATIC_ANIM = /_BACKLIGHT|^Hide_|^WindowSlide|^Visor_/;
const EYES = [[0.532, 1.888, 17.8], [-0.532, 1.888, 17.8]];
const COARSE = [[/^Breaker_bttn|Breaker_Readouts|Opaque Cover Breaker/, 2.6], [/^ScrewNew|^SCREWS/, 1.8], [/^CPit_seats|^Crew Seat/, 1.6], [/^Radome|^Wire$|^Fire|^White Cooler|^Linen|^Canvas|^Plastic_white|^Int Wall Paint/, 2.4], [/^BUTTONS|^Bttn|^METAL CLICK|^ENG METAL|^Black Metal|^Metal Purple/, 1.15]], coarse = (m) => COARSE.find((c) => c[0].test(m))?.[1] ?? 1;

// ---------------------------------------------------------------- parts (animated nodes)
const chans = new Map();
for (const a of g.animations) for (const c of a.channels) {
  if (STATIC_ANIM.test(a.name)) continue;
  const s = a.samplers[c.sampler], v = S.acc(s.output); let move = false; const w = c.target.path === 'rotation' ? 4 : 3; for (let k = w; k < v.length; k++) if (Math.abs(v[k] - v[k % w]) > 1e-5) { move = true; break; } if (!move) continue;
  let L = chans.get(c.target.node); if (!L) chans.set(c.target.node, L = []); L.push({ a: a.name, path: c.target.path, t: Array.from(S.acc(s.input)), v: Array.from(v) });
}
const parts = [{ n: '', p: -1 }], partOf = new Map(), hasMesh = new Array(g.nodes.length).fill(false);
g.nodes.forEach((n, i) => { if (n.mesh != null) for (let k = i; k >= 0; k = S.parent[k]) hasMesh[k] = true; });
const partFor = (i) => {
  if (i < 0) return 0; if (partOf.has(i)) return partOf.get(i);
  const up = partFor(S.parent[i]), n = g.nodes[i]; let r = up;
  if (chans.has(i) && hasMesh[i]) {
    r = parts.length; const pn = parts[up], pre = S.parent[i] < 0 ? M4.id() : up ? M4.mul(M4.inv(S.world(pn.i)), S.world(S.parent[i])) : S.world(S.parent[i]);
    parts.push({ i, n: n.name, p: up, pre, T: n.translation || [0, 0, 0], R: n.rotation || [0, 0, 0, 1], C: n.scale || [1, 1, 1], W: S.world(i), ch: chans.get(i), box: [1e9, 1e9, 1e9, -1e9, -1e9, -1e9], use: 0 });
  }
  partOf.set(i, r); return r;
};

// ---------------------------------------------------------------- palette of the plain colours
const pal = [], palIx = new Map(), palOf = (M) => {
  const r = M.pbrMetallicRoughness || {}, c = r.baseColorFactor || [1, 1, 1, 1], q = [...c.map((x) => +x.toFixed(4)), +(r.roughnessFactor ?? 1).toFixed(3), +(r.metallicFactor ?? 1).toFixed(3), GLOW.test(M.name) ? 1 : 0], k = q.join();
  if (!palIx.has(k)) { palIx.set(k, pal.length); pal.push(q); } return palIx.get(k);
};

// ---------------------------------------------------------------- geometry
const RG = (e) => ({ n: e / 0.45, uv: e * 420 });
const legends = [{ n: '' }], legIx = new Map(), groups = new Map(), screens = {}, dens = new Map(), stat = { src: 0, out: 0 }, isl = []; // isl: atlas islands
const kErr = +(process.env.KERR || 0.0009), kAft = +(process.env.KAFT || 0.005), tris = new Map();
const img = (t) => { if (t?.index == null) return null; const T = g.textures[t.index], s = T.extensions?.MSFT_texture_dds?.source ?? T.source; return path.win32.basename(decodeURIComponent(g.images[s].uri)).toUpperCase().replace(/\.PNG.*$/, ''); };
// backlight zone of a node: name of the animation the source uses for its panel lighting (own node or a parent)
const zoneOf = new Map(); for (const a of g.animations) if (/_BACKLIGHT$/.test(a.name)) for (const c of a.channels) zoneOf.set(c.target.node, a.name.replace('_PNL_BACKLIGHT', '').replace('_BACKLIGHT', ''));
const leg = (n, k) => { if (!legIx.has(n)) { legIx.set(n, legends.length); legends.push({ n, k }); } return legIx.get(n); };

g.nodes.forEach((n, i) => {
  if (n.mesh == null) return; for (let k = i; k >= 0; k = S.parent[k]) if (SKIP_NODE.test(g.nodes[k].name || '')) return;
  const w = S.world(i), det = w[0] * (w[5] * w[10] - w[6] * w[9]) - w[4] * (w[1] * w[10] - w[2] * w[9]) + w[8] * (w[1] * w[6] - w[2] * w[5]);
  for (const q of g.meshes[n.mesh].primitives) {
    if (q.material == null) continue; const M = g.materials[q.material], mn = M.name; if (SKIP_MAT.test(mn) || mn === '$EFB_DISP') continue;
    const B = g.accessors[q.attributes.POSITION]; let bz = -1e9, by = -1e9, lz = 1e9; for (let k = 0; k < 8; k++) { const a = M4.pt(w, k & 1 ? B.max[0] : B.min[0], k & 2 ? B.max[1] : B.min[1], k & 4 ? B.max[2] : B.min[2]); bz = Math.max(bz, a[2]); by = Math.max(by, a[1]); lz = Math.min(lz, a[2]); }
    if (bz < ZAFT || by < 0.34 || lz < ZAFT - 1.4) continue;
    const p = S.prim(q), nv = p.pos.length / 3; if (!p.idx.length) continue;
    const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3); let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let k = 0; k < nv; k++) {
      const a = M4.pt(w, p.pos[k * 3], p.pos[k * 3 + 1], p.pos[k * 3 + 2]), b = M4.dir(w, p.nrm[k * 3], p.nrm[k * 3 + 1], p.nrm[k * 3 + 2]), l = Math.hypot(...b) || 1;
      for (let c = 0; c < 3; c++) { P[k * 3 + c] = a[c]; N[k * 3 + c] = b[c] / l; lo[c] = Math.min(lo[c], a[c]); hi[c] = Math.max(hi[c], a[c]); }
    }
    let idx = p.idx; if (det < 0) { idx = p.idx.slice(); for (let k = 0; k < idx.length; k += 3) { const t = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = t; } }
    const part = partFor(i);
    if (SCREEN.test(mn)) { (screens[mn.slice(1)] ||= []).push({ node: n.name, part, pos: Array.from(P, (x) => +x.toFixed(5)), uv: Array.from(p.uv, (x) => +x.toFixed(5)), idx: Array.from(idx) }); continue; }
    const deco = !!DECAL[mn] || /^Bolts Decal/.test(mn);
    if (part && !deco) for (let P0 = part; P0 > 0; P0 = parts[P0].p) { const Q = parts[P0], bx = Q.box, inv = Q.inv ||= M4.inv(Q.W); Q.use = 1; for (let k = 0; k < nv; k++) { const a = M4.pt(inv, P[k * 3], P[k * 3 + 1], P[k * 3 + 2]); for (let c = 0; c < 3; c++) { bx[c] = Math.min(bx[c], a[c]); bx[c + 3] = Math.max(bx[c + 3], a[c]); } } }
    if (part) parts[part].use = 1;
    stat.src += idx.length / 3; tris.set(mn, (tris.get(mn) || 0) + idx.length / 3);
    let d = 1e9, aft = 0; for (const e of EYES) { const x = [0, 1, 2].map((c) => Math.max(lo[c] - e[c], 0, e[c] - hi[c])); d = Math.min(d, Math.hypot(...x)); }
    if (hi[2] < 17.35 && !/DECAL/i.test(mn)) aft = 1;
    const err = Math.max(0.42, d) * (kErr + (kAft - kErr) * aft) * coarse(mn), rg = RG(err), ext = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) || 1e-3, small = idx.length <= 36, src = idx;
    const plain = !M.pbrMetallicRoughness?.baseColorTexture, uv = p.uv;
    if (!small) {
      const at = new Float32Array(nv * 5); for (let k = 0; k < nv; k++) { at.set(N.subarray(k * 3, k * 3 + 3), k * 5); if (!plain) { at[k * 5 + 3] = uv[k * 2]; at[k * 5 + 4] = uv[k * 2 + 1]; } }
      [idx] = MeshoptSimplifier.simplifyWithAttributes(idx, P, 3, at, 5, [rg.n / ext, rg.n / ext, rg.n / ext, rg.uv / ext, rg.uv / ext], null, 0, err, ['ErrorAbsolute', 'Prune']);
      if (!idx.length) continue;
    }
    stat.out += idx.length / 3;
    // px per uv unit wanted on screen (area weighted)
    const px = []; if (!plain) for (let k = 0; k < idx.length; k += 3) {
      const [a, b, c] = [idx[k], idx[k + 1], idx[k + 2]], e = (A, s, u, v, o) => A[v * s + o] - A[u * s + o], ux = e(P, 3, a, b, 0), uy = e(P, 3, a, b, 1), uz = e(P, 3, a, b, 2), vx = e(P, 3, a, c, 0), vy = e(P, 3, a, c, 1), vz = e(P, 3, a, c, 2);
      const ar = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2, uvA = Math.abs(e(uv, 2, a, b, 0) * e(uv, 2, a, c, 1) - e(uv, 2, a, c, 0) * e(uv, 2, a, b, 1)) / 2; px.push(ar > 1e-11 && uvA > 1e-13 ? [ar, Math.sqrt(ar / uvA) / (Math.max(0.4, d) * 0.00097)] : [0, 0]);
    }
    let key, G, U = uv, L = 0, mat = mn;
    if (DECAL[mn]) {
      // connected pieces of the decal -> atlas islands
      const root = new Int32Array(nv).map((_, k) => k), fd = (x) => { while (root[x] !== x) x = root[x] = root[root[x]]; return x; }, at = new Map(); // weld by position + uv
      for (const v of idx) { const h = `${(P[v * 3] * 2e4) | 0},${(P[v * 3 + 1] * 2e4) | 0},${(P[v * 3 + 2] * 2e4) | 0},${(uv[v * 2] * 2e4) | 0},${(uv[v * 2 + 1] * 2e4) | 0}`; if (at.has(h)) root[fd(v)] = fd(at.get(h)); else at.set(h, v); }
      for (let k = 0; k < idx.length; k += 3) { root[fd(idx[k + 1])] = fd(idx[k]); root[fd(idx[k + 2])] = fd(idx[k]); }
      const by = new Map(); for (let k = 0; k < idx.length; k += 3) { const r = fd(idx[k]); let o = by.get(r); if (!o) by.set(r, o = { t: [], b: [1e9, 1e9, -1e9, -1e9], px: 0 }); o.t.push(idx[k], idx[k + 1], idx[k + 2]); o.px = Math.max(o.px, px[k / 3][1]); for (let c = 0; c < 3; c++) { const v = idx[k + c]; o.b[0] = Math.min(o.b[0], uv[v * 2]); o.b[1] = Math.min(o.b[1], uv[v * 2 + 1]); o.b[2] = Math.max(o.b[2], uv[v * 2]); o.b[3] = Math.max(o.b[3], uv[v * 2 + 1]); } }
      // light: captions of lamps one by one, lettering by panel zone
      let zn = null; for (let k = i; k >= 0 && !zn; k = S.parent[k]) zn = zoneOf.get(k) || null;
      const lamp = mn === 'Decal Korry' && !zn, L0 = lamp ? leg(n.name, 'p') : zn ? leg('Z_' + zn, 'z') : 0;
      for (const o of by.values()) isl.push({ tex: img(M.pbrMetallicRoughness.baseColorTexture), em: img(M.emissiveTexture), b: o.b, px: o.px, x: { P, N, uv, idx: Uint32Array.from(o.t), part, leg: L0 }, mat: mn });
      continue;
    }
    if (GLASS.test(mn)) mat = 'GLASS'; else if (plain) { mat = M.alphaMode === 'BLEND' ? 'PLAINT' : 'PLAIN'; const c = palOf(M); U = new Float32Array(nv * 2); for (let k = 0; k < nv; k++) { U[k * 2] = c + 0.5; U[k * 2 + 1] = 0.5; } if (GLOW.test(mn)) L = 0; }
    else { let D = dens.get(q.material); if (!D) dens.set(q.material, D = []); for (const x of px) if (x[0]) D.push(x); }
    key = mat + (part ? '|m' : hi[2] < 17.0 ? '|a' : '|s'); G = groups.get(key); if (!G) groups.set(key, G = { mat, src: plain ? null : q.material, mv: !!part, L: [] });
    G.L.push({ ...(small ? { P, N, uv: U, idx } : sourceNormals(P, N, U, src, idx, 0.002 + err * 2, stat)), part, leg: L });
  }
});

// ---------------------------------------------------------------- atlases (python: cuts, scales, packs, compresses)
fs.mkdirSync(work, { recursive: true });
{ // (the atlases are only made again when a piece or the script changed)
  const f = path.join(work, 'islands.json'), py = 'tools/gltf/pack_c17x_atlas.py', t = JSON.stringify(isl.map(({ tex, em, b, px, mat }) => ({ tex, em, b: b.map((x) => +x.toFixed(6)), px: Math.round(px), mat }))), at = path.join(work, 'atlas.json');
  if (!fs.existsSync(at) || fs.statSync(at).mtimeMs < fs.statSync(py).mtimeMs || !fs.existsSync(f) || fs.readFileSync(f, 'utf8') !== t) { fs.writeFileSync(f, t); execFileSync('python', ['-I', py, texDir, work], { stdio: 'inherit' }); }
}
const AT = JSON.parse(fs.readFileSync(path.join(work, 'atlas.json'), 'utf8')); // [{ a: 'L'|'C', r: [u0, v0, su, sv] }] : u' = u0 + (u - b0) * su
isl.forEach((o, k) => {
  const r = AT[k]; if (!r) return; const mat = r.a === 'L' ? 'LETTER' : o.mat === 'Cpit_Gauges' ? 'GAUGE' : 'PLACARD', { P, N, uv, idx, part, leg: L } = o.x, U = new Float32Array(uv.length);
  for (const v of idx) { U[v * 2] = r.r[0] + (uv[v * 2] - o.b[0]) * r.r[2]; U[v * 2 + 1] = r.r[1] + (uv[v * 2 + 1] - o.b[1]) * r.r[3]; }
  const key = mat + (part ? '|m' : '|s'); let G = groups.get(key); if (!G) groups.set(key, G = { mat, mv: !!part, L: [] }); G.L.push({ P, N, uv: U, idx, part, leg: L });
});

// ---------------------------------------------------------------- daylight through the windows, one value set per vertex
//   RAW=<file.glb> pack ... geo   writes the deck as a plain model and stops
//   node tools/gltf/cabinlight.mjs <file.glb> <lit.glb> --eye 0.532,1.888,17.8 --eye -0.532,1.888,17.8 ...
//   LIT=<lit.glb> pack ... geo    packs the result: finer triangles where the light changes, light in the free bytes of a vertex
const PN = 128, srgb = (v) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)), isPal = (G) => G.mat === 'PLAIN' || G.mat === 'PLAINT';
// walls where the source is open: behind the bunks, under the floor, in front of the panel below the windows, outside the side
// consoles (the same boxes are drawn dark by c17xcockpit.js)
const WALLS = [[[-2.9, -1.8, 11.8], [2.9, 3.2, 16.7], 'FB'], [[-2.3, 0.45, 16.7], [2.3, 1.25, 19.4], 'B']];
if (process.env.RAW) {
  const sharp = (await import('sharp')).default, png = (d, w, h) => sharp(Buffer.from(d), { raw: { width: w, height: h, channels: 4 } }).png().toBuffer(), GL = [...groups.values()], names = [...new Set(GL.filter((G) => G.src != null).map((G) => img(g.materials[G.src].pbrMetallicRoughness?.baseColorTexture)).filter(Boolean))], dir = path.join(work, 'small');
  execFileSync('python', ['-I', 'tools/gltf/pack_c17x_small.py', texDir, dir, ...names], { stdio: 'inherit' });
  const bin = [], J = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], materials: [], textures: [], images: [], accessors: [], bufferViews: [], buffers: [] }; let o = 0;
  const view = (u8) => { const b = Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength); J.bufferViews.push({ buffer: 0, byteOffset: o, byteLength: b.length }); bin.push(b); o += b.length; const p = (4 - (o & 3)) & 3; if (p) { bin.push(Buffer.alloc(p)); o += p; } return J.bufferViews.length - 1; };
  const acc = (a, type, n) => { const x = { bufferView: view(a), componentType: a instanceof Uint32Array ? 5125 : 5126, count: a.length / n, type }; if (type === 'VEC3') { x.min = [1e9, 1e9, 1e9]; x.max = [-1e9, -1e9, -1e9]; for (let i = 0; i < a.length; i++) { x.min[i % 3] = Math.min(x.min[i % 3], a[i]); x.max[i % 3] = Math.max(x.max[i % 3], a[i]); } } J.accessors.push(x); return J.accessors.length - 1; };
  const texs = new Map(), tex = async (k, f) => { if (!texs.has(k)) { J.images.push({ mimeType: 'image/png', bufferView: view(await f()) }); J.textures.push({ source: J.images.length - 1 }); texs.set(k, J.textures.length - 1); } return texs.get(k); };
  const palPng = () => { const d = new Uint8Array(PN * PN * 4); for (let y = 0; y < PN; y++) for (let x = 0; x < PN; x++) { const c = pal[Math.min(x, pal.length - 1)]; d.set([srgb(c[0]), srgb(c[1]), srgb(c[2]), Math.round(c[3] * 255)], (y * PN + x) * 4); } return png(d, PN, PN); };
  const add = (n, mat, P, N, U, part, leg, I) => { const at = { POSITION: acc(P, 'VEC3', 3), NORMAL: acc(N, 'VEC3', 3), TEXCOORD_0: acc(U, 'VEC2', 2) }; if (part) { at._PART = acc(part, 'SCALAR', 1); at._LEG = acc(leg, 'SCALAR', 1); } J.meshes.push({ name: n, primitives: [{ attributes: at, indices: acc(I, 'SCALAR', 1), material: J.materials.push(mat) - 1 }] }); J.nodes.push({ mesh: J.meshes.length - 1, name: n }); J.scenes[0].nodes.push(J.nodes.length - 1); };
  for (const [gi, G] of GL.entries()) {
    const V = new Map(), P = [], N = [], U = [], A = [], L = [], I = []; for (const x of G.L) for (const v of x.idx) { const q = [x.P[v * 3], x.P[v * 3 + 1], x.P[v * 3 + 2], x.N[v * 3], x.N[v * 3 + 1], x.N[v * 3 + 2], x.uv[v * 2], x.uv[v * 2 + 1], x.part, x.leg], k = q.map((t, i) => (i < 3 ? Math.round(t * 2e5) : i < 6 ? Math.round(t * 200) : Math.round(t * 1e5))).join(); let id = V.get(k); if (id == null) { V.set(k, id = V.size); P.push(q[0], q[1], q[2]); N.push(q[3], q[4], q[5]); U.push(isPal(G) ? Math.floor(q[6]) / PN + 0.5 / PN : q[6], q[7]); A.push(q[8]); L.push(q[9]); } I.push(id); }
    const M = G.src != null ? g.materials[G.src] : null, r = M?.pbrMetallicRoughness || {}, deco = /^(LETTER|PLACARD|GAUGE)$/.test(G.mat), bt = M && img(r.baseColorTexture), m = { name: G.mat, doubleSided: !!M?.doubleSided, alphaMode: G.mat === 'GLASS' || G.mat === 'PLAINT' || deco || M?.alphaMode === 'BLEND' || /^Bolts Decal/.test(G.mat) ? 'BLEND' : 'OPAQUE', pbrMetallicRoughness: { baseColorFactor: r.baseColorFactor || [1, 1, 1, 1] } };
    const file = bt && path.join(dir, bt + '.png'), ti = isPal(G) ? await tex('pal', palPng) : deco ? await tex('deco', () => png(new Uint8Array(64).map((_, i) => (i % 4 === 3 ? 60 : 200)), 4, 4)) : file && fs.existsSync(file) ? await tex(bt, () => fs.promises.readFile(file)) : null; if (ti != null) m.pbrMetallicRoughness.baseColorTexture = { index: ti };
    add('G' + gi, m, new Float32Array(P), new Float32Array(N), new Float32Array(U), new Float32Array(A), new Float32Array(L), new Uint32Array(I));
  }
  { // (F = open to the front, B = open to the back; top and front of the second box are the windows)
    const P = [], N = [], I = [], quad = (a, b, c, d, n) => { const s = P.length / 3; for (const q of [a, b, c, d]) { P.push(...q); N.push(...n); } I.push(s, s + 1, s + 2, s, s + 2, s + 3); };
    for (const [[x0, y0, z0], [x1, y1, z1], k] of WALLS) { quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, 1, 0]); quad([x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1], [1, 0, 0]); quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], [-1, 0, 0]); if (k === 'FB') { quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], [0, -1, 0]); quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [0, 0, 1]); } else quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, -1]); }
    add('WALLS', { name: 'WALLS', doubleSided: true, pbrMetallicRoughness: { baseColorFactor: [0.02, 0.02, 0.02, 1] } }, new Float32Array(P), new Float32Array(N), new Float32Array((P.length / 3) * 2), null, null, new Uint32Array(I));
  }
  J.buffers.push({ byteLength: o }); let js = Buffer.from(JSON.stringify(J)); js = Buffer.concat([js, Buffer.alloc((4 - (js.length & 3)) & 3, 32)]); const h = Buffer.alloc(20); h.write('glTF'); h.writeUInt32LE(2, 4); h.writeUInt32LE(28 + js.length + o, 8); h.writeUInt32LE(js.length, 12); h.write('JSON', 16); const h2 = Buffer.alloc(8); h2.writeUInt32LE(o, 0); h2.write('BIN\0', 4, 'latin1');
  fs.writeFileSync(process.env.RAW, Buffer.concat([h, js, h2, ...bin])); console.log('raw model', ((28 + js.length + o) / 1e6).toFixed(1), 'MB, vertices', J.meshes.reduce((a, m) => a + J.accessors[m.primitives[0].attributes.POSITION].count, 0)); process.exit(0);
}
if (process.env.LIT) {
  // the bake cut the triangles finely wherever the light changes: what neither shape nor picture nor light needs goes again
  // (piece by piece; a wrong light of 5 % counts as much as the error of shape allowed at that distance)
  let t0 = 0, t1 = 0; const kL = +(process.env.KLIT || 0.05), slim = (G, x) => {
    const by = new Map(), pal1 = isPal(G); for (let t = 0; t < x.idx.length; t += 3) { const v = x.idx[t], k = `${Math.round(x.pv[v])},${Math.round(x.lv[v])},${pal1 ? x.uv[v * 2] : 0}`; let a = by.get(k); if (!a) by.set(k, (a = [])); a.push(v, x.idx[t + 1], x.idx[t + 2]); }
    const out = []; for (const T of by.values()) {
      t0 += T.length / 3; const loc = new Map(), src = [], idx = new Uint32Array(T.length); T.forEach((v, i) => { let id = loc.get(v); if (id == null) { loc.set(v, (id = src.length)); src.push(v); } idx[i] = id; });
      const n = src.length, P = new Float32Array(n * 3), at = new Float32Array(n * 8), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
      src.forEach((v, i) => { for (let c = 0; c < 3; c++) { const p = (P[i * 3 + c] = x.P[v * 3 + c]); lo[c] = Math.min(lo[c], p); hi[c] = Math.max(hi[c], p); at[i * 8 + c] = x.N[v * 3 + c]; at[i * 8 + 5 + c] = x.lit[v * 4 + c] / 255; } if (!pal1) { at[i * 8 + 3] = x.uv[v * 2]; at[i * 8 + 4] = x.uv[v * 2 + 1]; } });
      let d = 1e9; for (const e of EYES) d = Math.min(d, Math.hypot(...[0, 1, 2].map((c) => Math.max(lo[c] - e[c], 0, e[c] - hi[c])))); const aft = hi[2] < 17.35 ? 1 : 0, err = Math.max(0.42, d) * (kErr * 0.6 + (kAft - kErr) * aft * 0.6), ext = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) || 1e-3, w = (q) => q / ext;
      const r = T.length <= 36 ? idx : MeshoptSimplifier.simplifyWithAttributes(idx, P, 3, at, 8, [w(err / 0.3), w(err / 0.3), w(err / 0.3), w(err * 600), w(err * 600), w(err / kL), w(err / kL), w(err / kL)], null, 0, err, ['ErrorAbsolute'])[0];
      t1 += r.length / 3; for (const i of r) out.push(src[i]);
    }
    return { ...x, idx: new Uint32Array(out) };
  };
  const { NodeIO } = await import('@gltf-transform/core'), { ALL_EXTENSIONS } = await import('@gltf-transform/extensions'), doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(process.env.LIT), GL = [...groups.values()], by = new Map(doc.getRoot().listNodes().map((n) => [n.getName(), n.getMesh()]));
  GL.forEach((G, gi) => {
    const p = by.get('G' + gi).listPrimitives()[0], A = (s) => p.getAttribute(s).getArray(), P = A('POSITION'), N = Float32Array.from(A('NORMAL'), (v) => Math.max(-1, v / 127)), uv = Float32Array.from(A('TEXCOORD_0')); if (isPal(G)) for (let i = 0; i < uv.length; i += 2) { uv[i] = Math.floor(uv[i] * PN) + 0.5; uv[i + 1] = 0.5; }
    // top edge of the dark strip over the windscreen: baked without the outer skin it took daylight from above, and its front
    // edge showed as a white line along the ceiling
    if (G.mat === 'Cockpit_2') { const L = A('_LIT'); for (let i = 0; i < N.length / 3; i++) if (P[i * 3 + 1] > 2.03 && P[i * 3 + 1] < 2.09 && P[i * 3 + 2] > 18.05 && P[i * 3 + 2] < 18.62 && Math.abs(P[i * 3]) < 0.85 && (N[i * 3 + 1] > 0 || N[i * 3 + 2] > 0.2)) for (let c = 0; c < 3; c++) L[i * 4 + c] = Math.min(L[i * 4 + c], 34); }
    G.L = [slim(G, { P, N, uv, idx: p.getIndices().getArray(), pv: A('_PART'), lv: A('_LEG'), lit: A('_LIT') })];
  });
  { const p = by.get('WALLS').listPrimitives()[0], A = (s) => p.getAttribute(s).getArray(), P = A('POSITION'), uv = new Float32Array((P.length / 3) * 2).map((_, i) => (i & 1 ? 0.5 : pal.length + 0.5)); pal.push([0.02, 0.02, 0.021, 1, 0.95, 0, 0]); groups.set('WALLS', { mat: 'PLAIN', mv: false, L: [{ P, N: Float32Array.from(A('NORMAL'), (v) => Math.max(-1, v / 127)), uv, idx: p.getIndices().getArray(), part: 0, leg: 0, lit: A('_LIT') }] }); }
  console.log('light taken from', process.env.LIT, 'triangles', t0, '->', t1);
}

// ---------------------------------------------------------------- write geometry
const toHalf = (() => { const f = new Float32Array(1), u = new Uint32Array(f.buffer); return (v) => { f[0] = v; const x = u[0], s = (x >> 16) & 0x8000, e = ((x >> 23) & 255) - 112, m = x & 0x7fffff; if (e <= 0) return e < -10 ? s : s | ((m | 0x800000) >> (14 - e)); if (e >= 31) return s | 0x7c00; return s | (e << 10) | (m >> 13); }; })();
const blobs = []; let off = 0; const put = (u8) => { const o = off; blobs.push(Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength)); off += u8.byteLength; const pad = (4 - (off & 3)) & 3; if (pad) { blobs.push(Buffer.alloc(pad)); off += pad; } return [o, u8.byteLength]; };
// unused parts out, numbering kept dense
const keep = parts.map((p, i) => !i || p.use || parts.some((q) => q.use && (() => { for (let k = q.p; k > 0; k = parts[k].p) if (k === i) return true; return false; })())), ren = []; let np = 0; parts.forEach((p, i) => { ren[i] = keep[i] ? np++ : 0; });
if (only !== 'tex') {
  const meshes = []; let nvT = 0;
  for (const G of groups.values()) {
    let ni = 0; for (const x of G.L) ni += x.idx.length;
    const seen = new Map(), I = new Uint32Array(ni), V = []; let k = 0;
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; let u0 = 1e9, v0 = 1e9, u1 = -1e9, v1 = -1e9; for (const x of G.L) for (const v of x.idx) { for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], x.P[v * 3 + c]); hi[c] = Math.max(hi[c], x.P[v * 3 + c]); } u0 = Math.min(u0, x.uv[v * 2]); u1 = Math.max(u1, x.uv[v * 2]); v0 = Math.min(v0, x.uv[v * 2 + 1]); v1 = Math.max(v1, x.uv[v * 2 + 1]); }
    const sc = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 65535 || 1e-6, uq = G.mat === 'PLAIN' || G.mat === 'PLAINT' || (u1 - u0 < 3 && v1 - v0 < 3) ? [u0, v0, Math.max(1e-9, (u1 - u0) / 65535), Math.max(1e-9, (v1 - v0) / 65535)] : null;
    G.L.forEach((x) => { const loc = new Map(); for (const v of x.idx) { let id = loc.get(v); if (id == null) {
      const U = x.uv[v * 2], T = x.uv[v * 2 + 1], q = [Math.round((x.P[v * 3] - lo[0]) / sc), Math.round((x.P[v * 3 + 1] - lo[1]) / sc), Math.round((x.P[v * 3 + 2] - lo[2]) / sc), ren[x.pv ? Math.round(x.pv[v]) : x.part], Math.round(x.N[v * 3] * 127) & 255 | (Math.round(x.N[v * 3 + 1] * 127) & 255) << 8, (Math.round(x.N[v * 3 + 2] * 127) & 255) | (x.lit ? x.lit[v * 4] << 8 : 0), uq ? Math.round((U - uq[0]) / uq[2]) : toHalf(U), uq ? Math.round((T - uq[1]) / uq[3]) : toHalf(T), (x.lv ? Math.round(x.lv[v]) : x.leg) | (x.lit ? x.lit[v * 4 + 1] << 8 : 0), x.lit ? x.lit[v * 4 + 2] | (x.lit[v * 4 + 3] << 8) : 0];
      const kk = q.join(','); id = seen.get(kk); if (id == null) { seen.set(kk, id = V.length); V.push(q); } loc.set(v, id); } I[k++] = id; } });
    let m = 0; for (let t = 0; t < ni; t += 3) { const a = I[t], b = I[t + 1], c = I[t + 2]; if (a !== b && b !== c && a !== c) { I[m++] = a; I[m++] = b; I[m++] = c; } }
    if (!m) continue; const J = I.slice(0, m), [remap, unique] = MeshoptEncoder.reorderMesh(J, true, false), vb = new Uint16Array(unique * 10);
    V.forEach((q, i) => { if (remap[i] !== 0xffffffff) vb.set(q, remap[i] * 10); }); nvT += unique;
    meshes.push({ mat: G.mat, mv: G.mv ? 1 : 0, nv: unique, ni: m, o: lo.map((x) => +x.toFixed(6)), s: sc, uq: uq?.map((x) => +x.toPrecision(9)), vb: put(MeshoptEncoder.encodeVertexBuffer(new Uint8Array(vb.buffer), unique, 20)), ib: put(MeshoptEncoder.encodeIndexBuffer(new Uint8Array(J.buffer, J.byteOffset, m * 4), m, 4)) });
  }
  const mats = [...new Set([...groups.values()].filter((G) => G.src != null).map((G) => G.src))].map((i) => { const M = g.materials[i], r = M.pbrMetallicRoughness || {}; return { n: M.name, map: img(r.baseColorTexture), orm: img(r.metallicRoughnessTexture), nrm: img(M.normalTexture), em: img(M.emissiveTexture), col: r.baseColorFactor, rm: r.metallicRoughnessTexture ? undefined : [r.roughnessFactor ?? 1, r.metallicFactor ?? 1], alpha: M.alphaMode, ds: M.doubleSided ? 1 : undefined }; });
  const r5 = (a) => a.map((x) => +x.toFixed(6));
  const J = { v: 1, lit: process.env.LIT ? 1 : undefined, mats, pal, meshes, screens: Object.fromEntries(Object.entries(screens).map(([k, L]) => [k, L.map((s) => ({ ...s, part: ren[s.part] }))])), legends,
    parts: parts.filter((_, i) => keep[i]).map((p) => p.i == null ? { n: '', p: -1 } : { n: p.n, p: ren[p.p], pre: r5(p.pre), T: r5(p.T), R: r5(p.R), C: r5(p.C), W: r5(p.W), box: p.box[0] < 1e8 ? r5(p.box) : undefined, ch: p.ch.map((c) => ({ a: c.a === p.n ? undefined : c.a, k: c.path[0], t: c.t.map((x) => +x.toFixed(4)), v: r5(c.v) })) }) };
  const js = Buffer.from(JSON.stringify(J)), body = Buffer.concat(blobs), jz = zlib.zstdCompressSync(js, { params: { [zlib.constants.ZSTD_c_compressionLevel]: 19 } });
  const hd = Buffer.alloc(16); hd.write('A38P'); hd.writeUInt32LE(jz.length, 4); hd.writeUInt32LE(js.length, 8); hd.writeUInt32LE(body.length, 12);
  fs.writeFileSync('assets/models/c17x_pit.bin', Buffer.concat([hd, jz, Buffer.alloc((4 - (jz.length & 3)) & 3), body]));
  console.log('source tris', stat.src | 0, '-> kept', stat.out | 0, 'after weld', meshes.reduce((a, m) => a + m.ni / 3, 0) | 0, 'verts', nvT, 'meshes', meshes.length, 'moving tris', meshes.filter((m) => m.mv).reduce((a, m) => a + m.ni / 3, 0) | 0, 'parts', np, 'legends', legends.length, 'palette', pal.length, 'islands', isl.length, 'json', js.length, '->', jz.length, 'geo MB', (body.length / 1e6).toFixed(2));
  if (process.env.LIST) { for (const m of [...meshes].sort((a, b) => b.ni - a.ni).slice(0, 40)) console.log(String(m.ni / 3).padStart(7), m.mv ? 'mv' : '  ', m.mat); console.log([...tris].sort((a, b) => b[1] - a[1]).slice(0, 24).map((x) => x.join(' ')).join(' | ')); }
}

// ---------------------------------------------------------------- textures: source levels as they are, atlases from python
if (only !== 'geo') {
  const need = new Map(), mark = (t, px, kind) => { if (!t) return; const o = need.get(t) || { px: 0, kind }; o.px = Math.max(o.px, px); need.set(t, o); };
  for (const [mi, D] of dens) {
    const M = g.materials[mi], r = M.pbrMetallicRoughness || {}; D.sort((a, b) => a[1] - b[1]); const tot = D.reduce((a, x) => a + x[0], 0); let s = 0, px = 256; for (const x of D) { s += x[0]; if (s > tot * 0.8) { px = x[1]; break; } }
    const P2 = 2 ** Math.round(Math.log2(Math.max(128, Math.min(4096, px)))); if (process.env.LIST) console.log(String(px | 0).padStart(6), P2, M.name);
    mark(img(r.baseColorTexture), P2, 'map'); mark(img(M.normalTexture), P2, 'nrm'); mark(img(r.metallicRoughnessTexture), P2 / 2, 'orm'); if (!/PLACEHOLDER/.test(img(M.emissiveTexture) || '')) mark(img(M.emissiveTexture), P2, 'em');
  }
  const tex = [], out = []; let to = 0, gpu = 0; const capM = +(process.env.TEXCAP || 2048);
  const add = (n, f, L, s) => { const raw = Buffer.concat(L.map((l) => l[2])), z = zlib.zstdCompressSync(raw, { params: { [zlib.constants.ZSTD_c_compressionLevel]: +(process.env.ZL || 12) } }); gpu += raw.length; tex.push({ n, f, w: L[0][0], h: L[0][1], l: L.length, o: to, z: z.length, r: raw.length, s }); out.push(z); to += z.length; };
  for (const [f, o] of [...need].sort()) {
    const px = o.kind === 'map' || o.kind === 'em' ? Math.max(512, Math.min(o.px, capM)) : o.kind === 'nrm' ? Math.max(512, Math.min(o.px, 1024)) : Math.max(256, Math.min(o.px, 512)), own = path.join(work, 'own', f + '.PNG.DDS'), file = fs.existsSync(own) ? own : path.join(texDir, f + '.PNG.DDS'); // (own drawings: pack_c17x_own.py)
    if (!fs.existsSync(file)) { console.log('missing', f); continue; }
    const b = fs.readFileSync(file), cc = b.toString('latin1', 84, 88), dx = cc === 'DX10' ? b.readUInt32LE(128) : 0, fm = cc === 'DXT1' || dx === 71 ? 133 : cc === 'DXT5' || dx === 77 ? 137 : dx === 98 || dx === 99 ? 145 : cc === 'BC5S' || dx === 84 ? 142 : 0; if (!fm) { console.log('format?', f, cc, dx); continue; }
    let w = b.readUInt32LE(16), h = b.readUInt32LE(12), n = b.readUInt32LE(28), p = cc === 'DX10' ? 148 : 128; const bb = fm === 133 ? 8 : 16, L = [];
    for (let k = 0; k < n; k++) { const len = Math.max(1, (w + 3) >> 2) * Math.max(1, (h + 3) >> 2) * bb; if (Math.max(w, h) <= px && p + len <= b.length) { const x = Buffer.from(b.subarray(p, p + len)); if (fm === 142) for (let q = 0; q < len; q += 8) { x[q] ^= 0x80; x[q + 1] ^= 0x80; } L.push([w, h, x]); } p += len; w = Math.max(1, w >> 1); h = Math.max(1, h >> 1); }
    add(f, fm, L, o.kind === 'map' || o.kind === 'em' ? 1 : 0);
  }
  for (const n of ['LETTER', 'COLOUR']) { const j = JSON.parse(fs.readFileSync(path.join(work, n + '.json'), 'utf8')), b = fs.readFileSync(path.join(work, n + '.bin')); let p = 0; const L = j.levels.map(([w, h, len]) => { const x = b.subarray(p, p + len); p += len; return [w, h, x]; }); add(n, j.f, L, n === 'COLOUR' ? 1 : 0); }
  const js = Buffer.from(JSON.stringify({ v: 1, tex })), hd = Buffer.alloc(16); hd.write('A38T'); hd.writeUInt32LE(js.length, 4); hd.writeUInt32LE(js.length, 8); hd.writeUInt32LE(to, 12);
  fs.writeFileSync('assets/models/c17x_tex.bin', Buffer.concat([hd, js, Buffer.alloc((4 - (js.length & 3)) & 3), ...out]));
  console.log('textures', tex.length, 'gpu MB', (gpu / 1e6).toFixed(1), 'file MB', (to / 1e6).toFixed(1));
  if (process.env.LIST) for (const t of tex) console.log(String(t.w).padStart(5), t.f, t.n, (t.r / 1e6).toFixed(2));
}
