// FlightGear ground vehicles (GPL) -> assets/models/static/gse.bin + gse.webp (one atlas), for sim/world/earth/fgse.js.
//   python -I tools/gltf/gse_tex.py <dl> <tex>  &&  node tools/gltf/pack_gse.mjs <dl> <tex>
// Local frame: front -z, wheels on y = 0, metres. Every vertex carries a part number (bone) for the lifts:
// 0 chassis; cater 1 box + bridge, 2 / 3 scissor arms; stairs 1 stairs, 2 struts; belt 1 arm; kLoader 1 front platform,
// 2 front scissors, 3 rear platform, 4 rear scissors, 5 bumper cylinder.
// Format: u32 json length, json, then per LOD Float32 xyz, Int8 normal xyz0, Uint16 uv (norm), Uint8 bone, indices.
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import { MeshoptSimplifier } from 'meshoptimizer';
import { loadParts } from './gse_src.mjs';
const [D, TX] = process.argv.slice(2), root = path.resolve(import.meta.dirname, '../..'), OUT = path.join(root, 'assets/models/static');
await MeshoptSimplifier.ready;
const S7 = '777/Models/Ground/Services/', S8 = '737-800YV/Models/Services/', PB = 'fgdata/Airport/Pushback/';
const cx = (p) => { let a = 1e9, b = -1e9; for (let i = 0; i < p.P.length; i += 3) { a = Math.min(a, p.P[i]); b = Math.max(b, p.P[i]); } return (a + b) / 2; };
const inBox = (x0, x1, z0, z1) => (p) => { let ok = true; for (let i = 0; i < p.P.length; i += 3) if (p.P[i] < x0 || p.P[i] > x1 || p.P[i + 2] < z0 || p.P[i + 2] > z1) { ok = false; break; } return ok; };
// front = the file's axis that points forward; bone(name); tri(P, i) keeps a triangle
const M = {
  cater: { f: S7 + 'Catering/Catering_Loader_Truck_VolvoFM_2R.ac', front: '+z', turn: true, bone: (n) => (/scissor_inner/.test(n) ? 2 : /scissor_outer/.test(n) ? 3 : /bridge|gourmet_/.test(n) ? 1 : 0), n: [3000, 500] },
  fuel: { f: S7 + 'Fuel-Truck/Fuel_Truck_Short_VolvoFM.ac', front: '+x', turn: true, part: (p) => !/^fuel_pipe/.test(p.name), n: [3400, 500] },
  stairs: { f: S7 + 'Stairs/stairs-300.ac', front: '-z', part: (p) => cx(p) > -16 && cx(p) < -11, bone: (n) => (/^(cover|block|mesh|paint|cylinder$)/.test(n) ? 1 : /^(cylinder\d|gourmet)/.test(n) ? 2 : 0), n: [3600, 700] },
  belt: { f: '707/bellyLoader.ac', front: '+z', bone: (n) => (/arm/.test(n) ? 1 : 0), n: [2600, 450] },
  kLoader: { f: '707/loader.ac', front: '-z', part: (p) => !/Container/.test(p.name), bone: (n) => ({ jourPlatform: 1, 'jourPlatform.001': 3, jourShear: 2, 'jourShear.001': 2, 'jourShear.002': 4, 'jourShear.003': 4, jourCylinder: 5 })[n] || 0, n: [2200, 450] },
  bus: { f: S8 + 'Bus/bus.ac', front: '-x', n: [600, 300] },
  tugTBL: { f: PB + 'Goldhofert.ac', front: '-x', z: 3.7, n: [6000, 700] },
  tugTB: { f: '737-800YV/Models/Autopush/Kalmar_FB250.ac', front: '+x', n: [4900, 600] },
  bagTrac: { f: PB + 'Forklift.ac', front: '-x', tri: (P, i) => Math.max(P[i], P[i + 3], P[i + 6]) < -1.95, n: [5000, 450] },
  bagCart: { f: '737-300/Baggage.ac', front: '+z', n: [1700, 420] },
  dolly: { f: S7 + 'Baggage/cargo_ramp_1.ac', part: (p) => p.name !== 'cargo1_16' && inBox(-20.9, -17.0, -17.7, -15.4)(p), pca: true, n: [1800, 250] },
  uld: { f: S7 + 'Baggage/cargo_ramp_1.ac', front: '-z', part: (p) => p.name === 'cargo_container', n: [60, 28] },
  gpu: { f: S7 + 'External-Power/ext_pwr-box.ac', front: '-z', part: (p) => !/primary|secondary/.test(p.name), n: [700, 150] },
  deice: { f: S8 + 'De-Icing/volvo_deicing_truck.ac', front: '-x', n: [3000, 500] },
  follow: { f: '767-300/Models/Operations/Followme/followme.ac', front: '-x', n: [3500, 400] },
  fire: { f: 'fgdata/Airport/Vehicle/hoskosh-ti-1500.ac', front: '-x', n: [600, 350] },
};
const TEX = { truck: 'volvo', Catering_Loader_Truck_VolvoFM: 'volvo', Fuel_Truck_Short_VolvoFM: 'volvo', volvo_deicing_truck: 'volvo', Catering_Loader_Truck_VolvoFM_cargo: 'cbox', Fuel_Truck_Short_VolvoFM_cargo: 'fbox', volvo_deicing_truck_cargo: 'dbox',
  bus: 'bus', blank: 'stairs', 'stairs-metal': 'metal', Kalmar_FB250: 'kalmar', Goldhofert: 'goldhofert', Forklift: 'forklift', loader: 'loader', container_trailer: 'trailer', baggage_trailer: 'trailer', container_AKH: 'akh', texture: 'gpu', gputex: 'cart', 'hoskosh-ti-1500': 'fire',
  follow_me: 'follow_me', followme_wheel: 'followme_wheel', followmeoutside_sider: 'followmeoutside_sider', followmeoutside_sidel: 'followmeoutside_sidel', followmeoutside_top: 'followmeoutside_top', Material1: 'Material1' };
const CROP = { goldhofert: [0.5, 1], forklift: [0.5, 1], loader: [0.5, 1] }; // the texture was cut to this part of the original (u, v)

// ---- atlas: shelf packing on a 256 grid, one cell of colour swatches for the untextured parts
const AW = 2048, AH = 3072, grid = Array.from({ length: AH / 256 }, () => new Uint8Array(AW / 256)), cells = {}, comp = [];
const spot = (w, h) => { const a = w / 256, b = h / 256; for (let y = 0; y + b <= grid.length; y++) for (let x = 0; x + a <= AW / 256; x++) { let ok = true; for (let j = 0; j < b && ok; j++) for (let i = 0; i < a; i++) if (grid[y + j][x + i]) { ok = false; break; } if (ok) { for (let j = 0; j < b; j++) for (let i = 0; i < a; i++) grid[y + j][x + i] = 1; return { x: x * 256, y: y * 256, w, h }; } } throw new Error('atlas full'); };
const names = [...new Set(Object.values(TEX))], size = {};
for (const n of names) { const m = await sharp(path.join(TX, n + '.png')).metadata(); size[n] = [m.width, m.height]; }
for (const n of names.sort((a, b) => size[b][0] * size[b][1] - size[a][0] * size[a][1])) { const c = (cells[n] = spot(...size[n])); comp.push({ input: path.join(TX, n + '.png'), left: c.x, top: c.y }); }
const sw = spot(256, 256), swatch = new Map(), swBuf = Buffer.alloc(256 * 256 * 4, 255);
const srgb = (c) => Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055));
const swUV = (r, g, b) => { const k = [r, g, b].map((v) => Math.round(srgb(v) / 6) * 6); const key = k.join(); if (!swatch.has(key)) { const i = swatch.size; if (i > 255) throw new Error('swatches full'); swatch.set(key, i); for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) swBuf.set([...k.map((v) => Math.min(255, v)), 255], (((i >> 4) * 16 + y) * 256 + (i & 15) * 16 + x) * 4); } const i = swatch.get(key); return [(sw.x + (i & 15) * 16 + 8) / AW, 1 - (sw.y + (i >> 4) * 16 + 8) / AH]; };

// clip a triangle ([x, y, z, nx, ny, nz, u, v] corners) into the unit squares of its texture
const cut = (poly, k, at, keepLow) => { const o = []; for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length], ia = keepLow ? a[k] <= at : a[k] >= at, ib = keepLow ? b[k] <= at : b[k] >= at; if (ia) o.push(a); if (ia !== ib) { const t = (at - a[k]) / (b[k] - a[k]); o.push(a.map((v, j) => v + (b[j] - v) * t)); } } return o; };
function tiles(tri) {
  const lo = (k) => Math.floor(Math.min(...tri.map((v) => v[k])) + 0.02), hi = (k) => Math.ceil(Math.max(...tri.map((v) => v[k])) - 0.02), out = [];
  const u0 = lo(6), u1 = Math.max(u0 + 1, hi(6)), v0 = lo(7), v1 = Math.max(v0 + 1, hi(7));
  if ((u1 - u0) * (v1 - v0) > 60) return [tri.map((v) => [...v.slice(0, 6), 0.5, 0.5])];
  for (let a = u0; a < u1; a++) for (let b = v0; b < v1; b++) { let p = tri; if (u1 - u0 > 1) { p = cut(p, 6, a, false); p = p.length ? cut(p, 6, a + 1, true) : p; } if (v1 - v0 > 1 && p.length) { p = cut(p, 7, b, false); p = p.length ? cut(p, 7, b + 1, true) : p; } for (let i = 1; i + 1 < p.length; i++) out.push([p[0], p[i], p[i + 1]].map((v) => [...v.slice(0, 6), v[6] - a, v[7] - b])); }
  return out;
}
const chunks = [], meta = { models: {}, atlas: [AW, AH] };
let off = 0;
const push = (t) => { const b = Buffer.from(t.buffer, t.byteOffset, t.byteLength), pad = (4 - (b.length % 4)) % 4, o = off; chunks.push(b); if (pad) chunks.push(Buffer.alloc(pad)); off += b.length + pad; return o; };
const only = process.env.ONLY?.split(',');
for (const [name, d] of Object.entries(M)) {
  if (only && !only.includes(name)) continue;
  let parts = loadParts(path.join(D, d.f)); if (d.part) parts = parts.filter(d.part);
  let rot = { '-z': [1, 0, 0, 1], '+z': [-1, 0, 0, -1], '+x': [0, 1, -1, 0], '-x': [0, -1, 1, 0] }[d.front]; // x' = a x + b z, z' = c x + d z
  if (d.pca || d.turn) { // modelled at an angle: the heading with the smallest bounding rectangle
    let best = 1e9; const r0 = rot || [1, 0, 0, 1];
    for (let g = -44.75; g < 45; g += 0.25) {
      const c = Math.cos(g * Math.PI / 180), s = Math.sin(g * Math.PI / 180), R = [c * r0[0] - s * r0[2], c * r0[1] - s * r0[3], s * r0[0] + c * r0[2], s * r0[1] + c * r0[3]], q = [1e9, -1e9, 1e9, -1e9];
      for (const p of parts) for (let i = 0; i < p.P.length; i += 3) { const x = R[0] * p.P[i] + R[1] * p.P[i + 2], z = R[2] * p.P[i] + R[3] * p.P[i + 2]; q[0] = Math.min(q[0], x); q[1] = Math.max(q[1], x); q[2] = Math.min(q[2], z); q[3] = Math.max(q[3], z); }
      const A = (q[1] - q[0]) * (q[3] - q[2]); if (A < best) { best = A; rot = d.pca && q[1] - q[0] > q[3] - q[2] ? [R[2], R[3], -R[0], -R[1]] : R; }
    }
  }
  const T = [], bones = [];
  for (const p of parts) {
    const tn = p.tex ? path.parse(p.tex).name : null, cell = tn && cells[TEX[tn]], bone = d.bone ? d.bone(p.name) : 0;
    if (tn && !cell) console.log(`  ${name}: no texture for ${tn}`);
    const cr = CROP[TEX[tn]] || [1, 1];
    for (let i = 0; i < p.P.length; i += 9) {
      if (d.tri && !d.tri(p.P, i)) continue;
      const tri = [0, 1, 2].map((k) => { const j = i + k * 3, u = (i / 9 * 3 + k) * 2; return [rot[0] * p.P[j] + rot[1] * p.P[j + 2], p.P[j + 1], rot[2] * p.P[j] + rot[3] * p.P[j + 2], rot[0] * p.N[j] + rot[1] * p.N[j + 2], p.N[j + 1], rot[2] * p.N[j] + rot[3] * p.N[j + 2], p.UV[u], p.UV[u + 1]]; });
      if (!cell) { const uv = swUV(p.C[i], p.C[i + 1], p.C[i + 2]); T.push(tri.map((v) => [...v.slice(0, 6), ...uv])); bones.push(bone); continue; }
      for (const t of tiles(tri)) { T.push(t.map((v) => { const u = Math.min(1, v[6] / cr[0]), w = v[7], e = 0.75; return [...v.slice(0, 6), (cell.x + e + Math.max(0, u) * (cell.w - 2 * e)) / AW, 1 - (cell.y + e + (1 - Math.min(1, Math.max(0, w))) * (cell.h - 2 * e)) / AH]; })); bones.push(bone); }
    }
  }
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const t of T) for (const v of t) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], v[k]); hi[k] = Math.max(hi[k], v[k]); }
  const sh = [-(lo[0] + hi[0]) / 2, -lo[1], d.z != null ? d.z : -(lo[2] + hi[2]) / 2]; for (const t of T) for (const v of t) for (let k = 0; k < 3; k++) v[k] += sh[k];
  // weld
  const key = new Map(), V = [], I = [];
  T.forEach((t, ti) => { const ix = t.map((v) => { const k = [v[0] * 500, v[1] * 500, v[2] * 500, v[3] * 20, v[4] * 20, v[5] * 20, v[6] * 4096, v[7] * 4096].map(Math.round).join() + ',' + bones[ti]; let j = key.get(k); if (j === undefined) { key.set(k, (j = V.length)); V.push([...v, bones[ti]]); } return j; }); if (new Set(ix).size === 3) I.push(...ix); });
  const pos = new Float32Array(V.flatMap((v) => v.slice(0, 3))), at = new Float32Array(V.flatMap((v) => [v[6], v[7], v[3], v[4], v[5], v[8]]));
  const lods = [], info = [];
  d.n.forEach((n, l) => {
    let ix = new Uint32Array(I);
    if (I.length / 3 > n) {
      const wt = l ? [6, 6, 0.1, 0.1, 0.1, 5] : [20, 20, 0.4, 0.4, 0.4, 5];
      let [r] = MeshoptSimplifier.simplifyWithAttributes(ix, pos, 3, at, 6, wt, null, n * 3, l ? 0.08 : 0.01, l ? ['Prune', 'Permissive'] : ['Prune']);
      if (r.length / 3 > n * 1.5) [r] = MeshoptSimplifier.simplifyWithAttributes(ix, pos, 3, at, 6, wt, null, n * 3, l ? 0.2 : 0.02, ['Prune', 'Permissive']);
      ix = r;
    }
    const used = new Map(), vs = [], ii = []; for (const v of ix) { let j = used.get(v); if (j === undefined) { used.set(v, (j = vs.length)); vs.push(V[v]); } ii.push(j); }
    const nv = vs.length, o = push(new Float32Array(vs.flatMap((v) => v.slice(0, 3))));
    push(new Int8Array(vs.flatMap((v) => [v[3] * 127, v[4] * 127, v[5] * 127, 0].map(Math.round)))); push(new Uint16Array(vs.flatMap((v) => [v[6] * 65535, v[7] * 65535].map(Math.round)))); push(new Uint8Array(vs.map((v) => v[8]))); push(new Uint16Array(ii));
    lods.push({ nv, ni: ii.length, off: o }); info.push(ii.length / 3);
  });
  meta.models[name] = { size: hi.map((v, k) => +(v - lo[k]).toFixed(3)), z: [+(lo[2] + sh[2]).toFixed(3), +(hi[2] + sh[2]).toFixed(3)], sh: sh.map((v) => +v.toFixed(3)), lods };
  console.log(name.padEnd(8), `${T.length} tris -> ${info.join(' / ')}`, 'size', meta.models[name].size.join(' x '), 'shift', meta.models[name].sh.join(' '));
}
if (only) process.exit();
const js = Buffer.from(JSON.stringify(meta)), jp = (4 - (js.length % 4)) % 4, head = Buffer.alloc(4); head.writeUInt32LE(js.length + jp);
fs.writeFileSync(path.join(OUT, 'gse.bin'), Buffer.concat([head, js, Buffer.alloc(jp, 32), ...chunks]));
comp.push({ input: swBuf, raw: { width: 256, height: 256, channels: 4 }, left: sw.x, top: sw.y });
await sharp({ create: { width: AW, height: AH, channels: 4, background: { r: 120, g: 120, b: 120, alpha: 1 } } }).composite(comp.map((c) => ({ ...c, blend: 'over' }))).removeAlpha().webp({ quality: 88 }).toFile(path.join(OUT, 'gse.webp'));
console.log('gse.bin', (fs.statSync(path.join(OUT, 'gse.bin')).size / 1024) | 0, 'kB, gse.webp', (fs.statSync(path.join(OUT, 'gse.webp')).size / 1024) | 0, 'kB, swatches', swatch.size);
