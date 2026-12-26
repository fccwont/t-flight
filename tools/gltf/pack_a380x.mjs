// FlyByWire A380X flight deck (MSFS 2024 glTF, LOD00) -> assets/models/a380x_pit.bin (geometry, controls) and
// a380x_tex.bin (block-compressed textures) for sim/aircraft/a380/a380xPit.js.
// Source: github.com/flybywiresim/aircraft-large-files (CC BY-NC 4.0, FlyByWire Simulations); see a380x_pit-LICENSE.txt.
// node tools/gltf/pack_a380x.mjs <model dir> <texture dir> [geo|tex]      (run from the repo root)
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib';
import { MeshoptSimplifier, MeshoptEncoder } from 'meshoptimizer';
import { Src, M4 } from './pack_a380x_src.mjs';
import { sourceNormals } from './pack_a380x_normals.mjs';

const [modelDir, texDir, only = ''] = process.argv.slice(2);
const S = new Src(path.join(modelDir, 'A380_COCKPIT_LOD00.gltf')), g = S.g;
await MeshoptSimplifier.ready; await MeshoptEncoder.ready;

// ---------------------------------------------------------------- what to keep
// left out: click volumes, rain / ice effect layers, the lower deck corridor behind the door, and a toy on the glareshield
const SKIP_MAT = /^(INVISBLE_CLICKSPOTS|COLLISION|INVISIBLE|WINDSHIELD_RAIN.*|A380_EXTERIOR_ICE|ENVIRONMENT_OCCLUDER_CHECKED|DISPLAY_RAINBOW.*|SCREEN_DISPLAY_BACKLIGHT|A380_WINDSHIELD_HEATING_ELMT|A380X_MAIN_DECK_.*|A380X_REGISTRATION|A380X_WINDSHIELD|A380_WINDSHIELD_FRONT_GLASS|MISC|SUNBLOCKER)$/;
// lowered roller shades of the aft side windows (and two unposed copies at the origin): the windows stay free
const SKIP_NODE = /^SUNSHADE_(LH|RH|LH\.001|YELLOW_AFT_RH)$/;
const SCREEN = /^(SCREEN_|FCU$|CLOCK$|RTPI$|BAT$)/;
// emissive maps that nothing here lights (placards, cables, fire handles): fewer shader variants
for (const M of g.materials) if (/^A380_(COCKPIT_MISC02(_NO_EMIS|_LED_GREEN)?|COCKPIT_WINDSHIELD_FRAME_4k|mikes_cables_4k|COCKPIT_OVHD_KNOBS_FIRE_4k)$/.test(M.name)) delete M.emissiveTexture;
// outer rim of the windscreens: light grey paint in the source, here a dark seal
const RIM = g.materials.push({ name: 'A380X_WINDOW_RIM', pbrMetallicRoughness: { baseColorFactor: [0.03, 0.031, 0.034, 1], roughnessFactor: 0.75, metallicFactor: 0 } }) - 1; for (const n of g.nodes) if (n.name === 'MAIN FUSELAGE.011') for (const q of g.meshes[n.mesh].primitives) q.material = RIM;
// parts that move or are read by the click code (the rest is baked at rest)
const MOVE = /^(PUSH_(OVHD|FCU|EFIS|KNOB|ECAM|SURV|GLARESHIELD|AUTOBKR|RTO|ISIS|CHRONO|CKPT|PRINTER|TERR|XFR)|KNOB_(?!RMP|KCCU)|SWITCH_|LEVER_|LOCK_|LIGHTING_Knob|ENG_START$|HANDLE_(LEFT|RIGHT)_YOKE|PEDALS_|YOKE_|ATHR_|HANDLING_Switch|Plane\.131$)/;
const EYES = [[0.524, 3.158, 32.07], [-0.524, 3.158, 32.07]];
// coarser where nobody reads anything: screws, cables, seats, keyboards' key caps, side consoles, aft cabin items;
// finer on the big flat overhead panels, whose shading shows every misplaced corner
const COARSE = [[/SCREWS|_cables|Rudder_Cables|SEATBELT/i, 2.2], [/SEATS0|SEAT_TEXTILE|AFT_MISC|LEATHER/, 1.7], [/KEYBOARD|SIDEBOARDS/, 2.3], [/OVHD_KNOBS/, 1.5], [/OVHD0[12]/, 0.45]], coarse = (m) => COARSE.find((c) => c[0].test(m))?.[1] ?? 1;

// ---------------------------------------------------------------- parts (animated nodes)
const chans = new Map(); // node -> [{ path, times, vals, anim }]
for (const a of g.animations) for (const c of a.channels) {
  const s = a.samplers[c.sampler]; let L = chans.get(c.target.node); if (!L) chans.set(c.target.node, L = []);
  L.push({ a: a.name, path: c.target.path, t: Array.from(S.acc(s.input)), v: Array.from(S.acc(s.output)) });
}
const parts = [{ n: '', p: -1 }], partOf = new Map();
const hasMesh = new Array(g.nodes.length).fill(false);
g.nodes.forEach((n, i) => { if (n.mesh != null) for (let k = i; k >= 0; k = S.parent[k]) hasMesh[k] = true; });
const partFor = (i) => { // nearest moving ancestor-or-self -> part index
  if (i < 0) return 0; if (partOf.has(i)) return partOf.get(i);
  const up = partFor(S.parent[i]), n = g.nodes[i]; let r = up;
  if (chans.has(i) && hasMesh[i] && MOVE.test(n.name) && n.skin == null) {
    r = parts.length; const pn = parts[up], T = n.translation || [0, 0, 0], R = n.rotation || [0, 0, 0, 1], C = n.scale || [1, 1, 1];
    // pre: rest matrix from the parent part's node to this node's parent
    const pre = S.parent[i] < 0 ? M4.id() : up ? M4.mul(M4.inv(S.world(pn.i)), S.world(S.parent[i])) : S.world(S.parent[i]);
    parts.push({ i, n: n.name, p: up, pre, T, R, C, W: S.world(i), ch: chans.get(i), box: [1e9, 1e9, 1e9, -1e9, -1e9, -1e9] });
  }
  partOf.set(i, r); return r;
};

// ---------------------------------------------------------------- geometry
const RG = (e) => ({ n: e / 0.45, uv: e * 420 });
const legends = [{ n: '' }], groups = new Map(), screens = {}, dens = new Map(), stat = { src: 0, out: 0 };
const kErr = +(process.env.KERR || 0.0009), kAft = +(process.env.KAFT || 0.006);
g.nodes.forEach((n, i) => {
  if (n.mesh == null || SKIP_NODE.test(n.name)) return;
  const w = S.world(i), det = w[0] * (w[5] * w[10] - w[6] * w[9]) - w[4] * (w[1] * w[10] - w[2] * w[9]) + w[8] * (w[1] * w[6] - w[2] * w[5]);
  const part = partFor(i);
  for (const q of g.meshes[n.mesh].primitives) {
    const mn = g.materials[q.material].name; if (SKIP_MAT.test(mn)) continue;
    const p = S.prim(q), nv = p.pos.length / 3; if (!p.idx.length) continue;
    const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3); let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let k = 0; k < nv; k++) {
      const a = M4.pt(w, p.pos[k * 3], p.pos[k * 3 + 1], p.pos[k * 3 + 2]), b = M4.dir(w, p.nrm[k * 3], p.nrm[k * 3 + 1], p.nrm[k * 3 + 2]), l = Math.hypot(...b) || 1;
      for (let c = 0; c < 3; c++) { P[k * 3 + c] = a[c]; N[k * 3 + c] = b[c] / l; lo[c] = Math.min(lo[c], a[c]); hi[c] = Math.max(hi[c], a[c]); }
    }
    let idx = p.idx; if (det < 0) { idx = p.idx.slice(); for (let k = 0; k < idx.length; k += 3) { const t = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = t; } }
    if (SCREEN.test(mn)) { (screens[mn] ||= []).push({ node: n.name, pos: Array.from(P, (x) => +x.toFixed(5)), uv: Array.from(p.uv, (x) => +x.toFixed(5)), idx: Array.from(idx) }); continue; }
    // local box of the part (click zone); legends do not count
    if (part && !/DECAL|LOVIS/.test(mn)) { const B = parts[part].box, inv = parts[part].inv ||= M4.inv(parts[part].W); for (let k = 0; k < nv; k++) { const a = M4.pt(inv, P[k * 3], P[k * 3 + 1], P[k * 3 + 2]); for (let c = 0; c < 3; c++) { B[c] = Math.min(B[c], a[c]); B[c + 3] = Math.max(B[c + 3], a[c]); } } }
    stat.src += idx.length / 3;
    // tolerance grows with the distance from the nearer pilot's eye, faster behind the seats
    let d = 1e9, aft = 0; for (const e of EYES) { const x = [0, 1, 2].map((c) => Math.max(lo[c] - e[c], 0, e[c] - hi[c])); d = Math.min(d, Math.hypot(...x)); }
    if (hi[2] < 31.75 && !/OVHD/.test(mn)) aft = 1; if (/Rudder_Cables|RUDDER_4k|mikes_cables|ISOLATION|SCREWS/.test(mn)) aft = 0.7;
    const err = Math.max(0.45, d) * (kErr + (kAft - kErr) * aft) * (aft === 1 ? 1 : coarse(mn)), rg = RG(err);
    const ext = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) || 1e-3, small = idx.length <= 36;
    const src = idx;
    if (!small) {
      const at = new Float32Array(nv * 5); for (let k = 0; k < nv; k++) { at.set(N.subarray(k * 3, k * 3 + 3), k * 5); at[k * 5 + 3] = p.uv[k * 2]; at[k * 5 + 4] = p.uv[k * 2 + 1]; }
      const W = [rg.n / ext, rg.n / ext, rg.n / ext, rg.uv / ext, rg.uv / ext];
      [idx] = MeshoptSimplifier.simplifyWithAttributes(idx, P, 3, at, 5, W, null, 0, err, ['ErrorAbsolute', 'Prune']);
      if (!idx.length) continue;
    }
    stat.out += idx.length / 3;
    // texel density needed on screen (for the texture sizes): px per uv unit at the eye distance, area weighted
    { let D = dens.get(q.material); if (!D) dens.set(q.material, D = []); for (let k = 0; k < idx.length; k += 3) { const [a, b, c] = [idx[k], idx[k + 1], idx[k + 2]], e = (u, v, A, s) => A[v * s] - A[u * s];
      const ux = e(a, b, P, 3), uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2], vx = e(a, c, P, 3), vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
      const ar = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2, u = p.uv, uvA = Math.abs((u[b * 2] - u[a * 2]) * (u[c * 2 + 1] - u[a * 2 + 1]) - (u[c * 2] - u[a * 2]) * (u[b * 2 + 1] - u[a * 2 + 1])) / 2;
      if (ar > 1e-10 && uvA > 1e-12) D.push([ar, Math.sqrt(ar / uvA) / (Math.max(0.4, d) * 0.00097)]); } }
    // legend quads (pushbutton lamps) get their own index so each can be lit alone
    // (0 = printed lettering, follows the integral lighting); EFIS / FCU buttons carry their green bars in their own texture
    let leg = 0; if ((/_SEQ\d/.test(n.name) && (/PUSHBUTTON_DECAL|LOVIS/.test(mn) || (/DECAL_EMIS/.test(mn) && /SURV_.*_SEQ1|RANGE_ZOOM/.test(n.name)))) || (/MIP_KNOB/.test(mn) && /^PUSH_(EFIS|FCU)_/.test(n.name))) { leg = legends.length; legends.push({ n: n.name, k: /PUSHBUTTON/.test(mn) ? 'p' : /MIP_KNOB/.test(mn) ? 'b' : 'g' }); }
    if (/^ON BLUE/.test(n.name)) continue; // (empty quads)
    // what lies wholly behind the pilots goes into meshes of its own: culled while they look ahead
    const key = q.material + (part ? '|m' : hi[2] < 31.6 ? '|a' : '|s'); let G = groups.get(key); if (!G) groups.set(key, G = { mat: q.material, mv: !!part, L: [] });
    G.L.push({ ...(small ? { P, N, uv: p.uv, idx } : sourceNormals(P, N, p.uv, src, idx, 0.002 + err * 2, stat)), part, leg });
  }
});

// ---------------------------------------------------------------- write geometry
const toHalf = (() => { const f = new Float32Array(1), u = new Uint32Array(f.buffer); return (v) => { f[0] = v; const x = u[0], s = (x >> 16) & 0x8000, e = ((x >> 23) & 255) - 112, m = x & 0x7fffff; if (e <= 0) return e < -10 ? s : s | ((m | 0x800000) >> (14 - e)) ; if (e >= 31) return s | 0x7c00; return s | (e << 10) | (m >> 13); }; })();
const blobs = []; let off = 0; const put = (u8) => { const o = off; blobs.push(Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength)); off += u8.byteLength; const pad = (4 - (off & 3)) & 3; if (pad) { blobs.push(Buffer.alloc(pad)); off += pad; } return [o, u8.byteLength]; };
if (only !== 'tex') {
  const meshes = [], matsUsed = new Map(); let nvT = 0;
  for (const G of groups.values()) {
    let ni = 0, nvMax = 0; for (const x of G.L) { ni += x.idx.length; nvMax += x.idx.length; }
    // weld + compact
    const seen = new Map(), I = new Uint32Array(ni), V = []; let k = 0;
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const x of G.L) for (const v of x.idx) for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], x.P[v * 3 + c]); hi[c] = Math.max(hi[c], x.P[v * 3 + c]); }
    const sc = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 65535 || 1e-6;
    G.L.forEach((x) => { const loc = new Map(); for (const v of x.idx) { let id = loc.get(v); if (id == null) {
      const q = [Math.round((x.P[v * 3] - lo[0]) / sc), Math.round((x.P[v * 3 + 1] - lo[1]) / sc), Math.round((x.P[v * 3 + 2] - lo[2]) / sc), x.part, Math.round(x.N[v * 3] * 127) & 255 | (Math.round(x.N[v * 3 + 1] * 127) & 255) << 8, Math.round(x.N[v * 3 + 2] * 127) & 255, toHalf(x.uv[v * 2]), toHalf(x.uv[v * 2 + 1]), x.leg, 0];
      const key = q.join(','); id = seen.get(key); if (id == null) { seen.set(key, id = V.length); V.push(q); } loc.set(v, id); } I[k++] = id; } });
    // drop degenerate triangles after welding
    let m = 0; for (let t = 0; t < ni; t += 3) { const a = I[t], b = I[t + 1], c = I[t + 2]; if (a !== b && b !== c && a !== c) { I[m++] = a; I[m++] = b; I[m++] = c; } }
    const J = I.slice(0, m), [remap, unique] = MeshoptEncoder.reorderMesh(J, true, false), vb = new Uint16Array(unique * 10);
    V.forEach((q, i) => { if (remap[i] !== 0xffffffff) vb.set(q, remap[i] * 10); }); nvT += unique;
    const M = g.materials[G.mat]; matsUsed.set(G.mat, M.name);
    meshes.push({ mat: M.name, mv: G.mv ? 1 : 0, nv: unique, ni: m, o: lo.map((x) => +x.toFixed(6)), s: sc, vb: put(MeshoptEncoder.encodeVertexBuffer(new Uint8Array(vb.buffer), unique, 20)), ib: put(MeshoptEncoder.encodeIndexBuffer(new Uint8Array(J.buffer, J.byteOffset, m * 4), m, 4)) });
  }
  const tx = (t) => { if (t?.index == null) return undefined; return path.win32.basename(decodeURIComponent(g.images[g.textures[t.index].extensions.MSFT_texture_dds.source].uri)).toUpperCase().replace(/\.PNG.*$/, '').replace(/\.KTX2$/, ''); };
  const mats = [...matsUsed.keys()].map((i) => { const M = g.materials[i], r = M.pbrMetallicRoughness || {}, x = Object.keys(M.extensions || {}).map((s) => s.replace(/^ASOBO_material_/, '')); return { n: M.name, map: tx(r.baseColorTexture), orm: tx(r.metallicRoughnessTexture), nrm: tx(M.normalTexture), em: tx(M.emissiveTexture), col: r.baseColorFactor, rm: r.metallicRoughnessTexture ? undefined : [r.roughnessFactor ?? 1, r.metallicFactor ?? 1], alpha: M.alphaMode, ds: M.doubleSided ? 1 : undefined, x: x.length ? x : undefined }; });
  const r5 = (a) => a.map((x) => +x.toFixed(6));
  const J = { v: 1, mats, meshes, screens, legends,
    parts: parts.map((p) => p.i == null ? { n: '', p: -1 } : { n: p.n, p: p.p, pre: r5(p.pre), T: r5(p.T), R: r5(p.R), C: r5(p.C), W: r5(p.W), box: p.box[0] < 1e8 ? r5(p.box) : undefined, ch: p.ch.map((c) => ({ a: c.a === p.n ? undefined : c.a, k: c.path[0], t: c.t.map((x) => +x.toFixed(4)), v: r5(c.v) })) }) };
  const js = Buffer.from(JSON.stringify(J)), body = Buffer.concat(blobs), jz = zlib.zstdCompressSync(js, { params: { [zlib.constants.ZSTD_c_compressionLevel]: 19 } });
  const hd = Buffer.alloc(16); hd.write('A38P'); hd.writeUInt32LE(jz.length, 4); hd.writeUInt32LE(js.length, 8); hd.writeUInt32LE(body.length, 12); const pad = Buffer.alloc((4 - (jz.length & 3)) & 3);
  fs.writeFileSync('assets/models/a380x_pit.bin', Buffer.concat([hd, jz, pad, body]));
  console.log('source tris', stat.src | 0, '-> kept', stat.out | 0, 'after weld', meshes.reduce((a, m) => a + m.ni / 3, 0) | 0, 'verts', nvT, 'meshes', meshes.length, 'moving tris', meshes.filter((m) => m.mv).reduce((a, m) => a + m.ni / 3, 0) | 0, 'parts', parts.length, 'legends', legends.length, 'json', js.length, '->', jz.length, 'geo MB', (body.length / 1e6).toFixed(2));
  if (process.env.LIST) for (const m of [...meshes].sort((a, b) => b.ni - a.ni).slice(0, 60)) console.log(String(m.ni / 3).padStart(7), m.mv ? 'mv' : '  ', m.mat);
}

// ---------------------------------------------------------------- textures
// size per texture: the texel density the pilot sees (90th percentile by area), with floors for panels with lettering
const need = new Map(), mark = (t, px, kind) => { if (!t) return; const o = need.get(t) || { px: 0, kind }; o.px = Math.max(o.px, px); need.set(t, o); };
const name = (t) => t?.index == null ? null : path.win32.basename(decodeURIComponent(g.images[g.textures[t.index].extensions.MSFT_texture_dds.source].uri)).toUpperCase();
const BIG = /PUSH_|DECAL|MIP01|MIP03|FCU|OVHD01|OVHD02|OVHD_KNOBS_ALBD|PEDESTAL0[12]|STICKER/, SMALL = /AFT_MISC|ISOLATION|CABLE|SCREWS|FLOOR|BACKWALL|SEATBELT|RUDDER|SIDEWALL_MISC|MISC03/;
for (const [mi, D] of dens) {
  const M = g.materials[mi], r = M.pbrMetallicRoughness || {}; D.sort((a, b) => a[1] - b[1]); const tot = D.reduce((a, x) => a + x[0], 0); let s = 0, px = 256; for (const x of D) { s += x[0]; if (s > tot * 0.8) { px = x[1]; break; } }
  let P2 = 2 ** Math.round(Math.log2(Math.max(128, Math.min(4096, px)))); M._px = [px | 0, P2];
  mark(name(r.baseColorTexture), P2, 'map'); mark(name(M.normalTexture), P2 / 2, 'nrm'); mark(name(r.metallicRoughnessTexture), P2 / 4, 'orm'); mark(name(M.emissiveTexture), P2, 'em');
}
if (process.env.LIST) for (const [mi] of dens) console.log(String(g.materials[mi]._px).padStart(12), g.materials[mi].name);
if (only !== 'geo') {
  const tex = [], out = []; let to = 0, gpu = 0; const cap = +(process.env.TEXCAP || 2048);
  for (const [f, o] of [...need].sort()) {
    const base = f.replace(/\.PNG.*$/, ''); let px = o.px;
    if (o.kind === 'map' || o.kind === 'em') px = Math.max(BIG.test(base) ? 2048 : SMALL.test(base) ? 256 : 512, Math.min(px, BIG.test(base) ? cap : 1024)); else if (o.kind === 'nrm') px = Math.max(256, Math.min(px, BIG.test(base) ? 1024 : 512)); else px = Math.max(256, Math.min(px, 512));
    const file = path.join(texDir, f + '.part'); if (!fs.existsSync(file)) { console.log('missing', f); continue; }
    const b = fs.readFileSync(file), vk = b.readUInt32LE(12), w = b.readUInt32LE(20), h = b.readUInt32LE(24), n = b.readUInt32LE(40), L = []; let skip = null;
    for (let i = 0; i < n; i++) { const a = 80 + i * 24, lo = Number(b.readBigUInt64LE(a)), ln = Number(b.readBigUInt64LE(a + 8)); const lw = Math.max(1, w >> i), lh = Math.max(1, h >> i); if (Math.max(lw, lh) > px) { skip = i; continue; } if (lo + ln > b.length) { skip = i; continue; } const x = Buffer.from(b.subarray(lo, lo + ln)); if (vk === 142) for (let k = 0; k < ln; k += 8) { x[k] ^= 0x80; x[k + 1] ^= 0x80; } L.push([lw, lh, x]); }
    if (!L.length) { console.log('no level', f, w, h); continue; }
    const raw = Buffer.concat(L.map((l) => l[2])), z = zlib.zstdCompressSync(raw, { params: { [zlib.constants.ZSTD_c_compressionLevel]: +(process.env.ZL || 12) } }); gpu += raw.length;
    tex.push({ n: base, f: vk, w: L[0][0], h: L[0][1], l: L.length, o: to, z: z.length, r: raw.length, s: o.kind === 'map' || o.kind === 'em' ? 1 : 0 }); out.push(z); to += z.length;
  }
  const js = Buffer.from(JSON.stringify({ v: 1, tex })), hd = Buffer.alloc(16); hd.write('A38T'); hd.writeUInt32LE(js.length, 4); hd.writeUInt32LE(js.length, 8); hd.writeUInt32LE(to, 12); const pad = Buffer.alloc((4 - (js.length & 3)) & 3);
  fs.writeFileSync('assets/models/a380x_tex.bin', Buffer.concat([hd, js, pad, ...out]));
  console.log('textures', tex.length, 'gpu MB', (gpu / 1e6).toFixed(1), 'file MB', (to / 1e6).toFixed(1));
  if (process.env.LIST) for (const t of tex) console.log(String(t.w).padStart(5), t.f, t.n, (t.r / 1e6).toFixed(2));
}
