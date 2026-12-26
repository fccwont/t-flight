// Fills the buildings that OpenStreetMap does not have with Microsoft's Global ML Building Footprints (CDLA-Permissive-2.0 /
// ODbL) and drops the invented "generic" boxes of bake_osm.mjs. Works on the baked osm.bin.gz tiles (the pbf is not needed).
//   node tools/earth/add_msbuildings.mjs parse <dir with *.gz> <work dir> [k/n]   footprints -> boxes, one .f32 per 1° tile and file
//   node tools/earth/add_msbuildings.mjs merge <work dir> <backup dir> [k/n] [TILE…]   -> scenery/earth/<tile>/osm.bin.gz (from the backup copy)
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import readline from 'node:readline'; import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), OUT = path.join(ROOT, 'scenery/earth'), DEG = Math.PI / 180, M = 111319.49;
const [cmd, A1, A2, ...rest] = process.argv.slice(2), sh = (rest.find((a) => /^\d+\/\d+$/.test(a)) || '0/1').split('/').map(Number), names = rest.filter((a) => /^N\d/.test(a));
const TILES = new Set(fs.readdirSync(OUT).filter((f) => /^N\d\dE\d\d\d$/.test(f) && fs.existsSync(path.join(OUT, f, 'osm.bin.gz'))));
const tn = (la, lo) => `N${String(Math.floor(la)).padStart(2, '0')}E${String(Math.floor(lo)).padStart(3, '0')}`, F = 7; // record: lat', lon' (tile fraction), w, d, ang, area, group
function obb(P) { // minimum-area box over the edge directions
  let b = null; const n = P.length;
  for (let i = 0; i < n; i++) {
    const [x0, y0] = P[i], [x1, y1] = P[(i + 1) % n], l = Math.hypot(x1 - x0, y1 - y0); if (l < 0.5) continue; const c = (x1 - x0) / l, s = (y1 - y0) / l;
    let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9; for (const [x, y] of P) { const u = x * c + y * s, v = -x * s + y * c; if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v; }
    const A = (u1 - u0) * (v1 - v0); if (!b || A < b.A) b = { A, c, s, u0, u1, v0, v1 };
  } return b;
}
const areaOf = (P) => { let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a / 2); };
// keep the part of a polygon on one side of axis k (k = 0: u, 1: v)
const cut = (P, k, t, sg) => { const o = []; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length], a = (p[k] - t) * sg, b = (q[k] - t) * sg; if (a >= 0) o.push(p); if ((a > 0 && b < 0) || (a < 0 && b > 0)) { const f = a / (a - b); o.push([p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f]); } } return o; };
const box2 = (P) => { let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9; for (const [u, v] of P) { if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v; } return [u0, u1, v0, v1, (u1 - u0) * (v1 - v0)]; };
// L / T / U plans -> up to 3 axis-aligned boxes in the frame of the building
function split(P, depth, ar) {
  const B = box2(P); if (depth === 0 || ar / Math.max(1, B[4]) > 0.86) return [[...B, ar]];
  let best = null; for (const k of [0, 1]) for (const p of P) { const t = p[k], lo = B[k * 2], hi = B[k * 2 + 1]; if (t - lo < 3 || hi - t < 3) continue; const a = cut(P, k, t, -1), b = cut(P, k, t, 1); if (a.length < 3 || b.length < 3) continue; const s = box2(a)[4] + box2(b)[4]; if (!best || s < best.s) best = { s, a, b }; }
  if (!best || best.s > B[4] * 0.93) return [[...B, ar]];
  return [...split(best.a, depth - 1, areaOf(best.a)), ...split(best.b, depth - 1, areaOf(best.b))];
}
async function parse() {
  const files = fs.readdirSync(A1).filter((f) => f.endsWith('.gz')).sort((a, b) => fs.statSync(path.join(A1, b)).size - fs.statSync(path.join(A1, a)).size).filter((_, i) => i % sh[1] === sh[0]); fs.mkdirSync(A2, { recursive: true });
  let N = 0, bad = 0, parts = 0;
  for (const f of files) {
    const out = new Map(), rl = readline.createInterface({ input: fs.createReadStream(path.join(A1, f)).pipe(zlib.createGunzip()), crlfDelay: Infinity });
    for await (const line of rl) {
      const i = line.indexOf('[[['); if (i < 0) { bad++; continue; } const j = line.indexOf(']]', i), S = line.slice(i + 3, j).split(/[\[\], ]+/), R = [];
      const lo0 = +S[0], la0 = +S[1], kx = Math.cos(la0 * DEG) * M; if (!isFinite(la0 + lo0)) { bad++; continue; }
      for (let k = 0; k + 1 < S.length; k += 2) R.push([(+S[k] - lo0) * kx, (+S[k + 1] - la0) * M]); const q = R.at(-1); if (Math.hypot(q[0], q[1]) < 0.05) R.pop(); if (R.length < 3) { bad++; continue; }
      const ar = areaOf(R), b = ar > 14 && obb(R); if (!b) { bad++; continue; }
      const U = R.map(([x, y]) => [x * b.c + y * b.s, -x * b.s + y * b.c]), bx = ar > 130 && ar / b.A < 0.84 ? split(U, 2, ar) : [[b.u0, b.u1, b.v0, b.v1, b.A, ar]], ang = Math.atan2(b.s, b.c);
      N++; for (const [u0, u1, v0, v1] of bx) {
        const u = (u0 + u1) / 2, v = (v0 + v1) / 2, w = u1 - u0, d = v1 - v0; if (w < 2 || d < 2) continue;
        const la = la0 + (u * b.s + v * b.c) / M, lo = lo0 + (u * b.c - v * b.s) / kx, t = tn(la, lo); if (!TILES.has(t)) continue;
        let o = out.get(t); if (!o) out.set(t, (o = [])); o.push(la - Math.floor(la), lo - Math.floor(lo), w, d, ang, ar, bx.length > 1 ? N % 1e6 : 0); parts++;
      }
    }
    for (const [t, o] of out) fs.writeFileSync(path.join(A2, `${t}.${f.replace('.gz', '')}.f32`), Buffer.from(new Float32Array(o).buffer));
  }
  console.log('parse', sh.join('/'), files.length, 'files', N, 'buildings', parts, 'boxes', bad, 'dropped');
}
const hash = (a, b) => { let h = Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
// same rules as finishBuilding() in bake_osm.mjs, for records without any tag; dens = built density around it 0..1
function finish(s1, s2, area, w, d, dens) {
  const r1 = hash(s1, s2), r2 = hash(s2, 7), r3 = hash(s1 * 3, 13), house = area < 260 && dens < 0.5; let lv, kind = house ? 7 : 0, h;
  if (area < 45) { lv = 1; if (dens < 0.5) kind = 6; } else if (house) lv = r1 > (area > 160 ? 0.5 : 0.35) ? 2 : 1;
  else if (area < 110) lv = 1 + Math.floor(r1 * (dens > 0.6 ? 2.6 : 2)); // small footprints in dense old quarters are low houses
  else if (area < 190) lv = 2 + Math.floor(r1 * (dens > 0.6 ? 2.7 : 1.8));
  else if (area < 900) lv = dens > 0.6 ? 3 + Math.floor(r1 * (area > 280 ? 5 : 3)) : dens > 0.45 ? 2 + Math.floor(r1 * 3) : 1 + Math.floor(r1 * 2); else { lv = 0; kind = dens > 0.62 && area < 1600 ? 0 : 2; }
  h = lv ? lv * 3 + 1 : Math.min(14, 6 + Math.sqrt(area) * 0.1 + r1 * 3); const lr = w / d > 1.6 || d / w > 1.6;
  const roof = kind === 2 ? (area < 2500 && r2 < 0.5 ? 2 : 0) : house || kind === 6 ? (r2 < 0.75 ? (lr ? 2 : 1) : 0) : r2 < 0.62 ? 1 : 0;
  return { h, roof, kind, wall: kind === 2 ? 6 + (r3 > 0.5 ? 1 : 0) : Math.floor(r3 * 5), rc: kind === 2 ? 2 : roof === 0 ? (r2 > 0.85 ? 3 : 2) : r3 < 0.85 ? 0 : 1 };
}
function merge() {
  const all = [...TILES].filter((t) => !names.length || names.includes(t)).sort((a, b) => fs.statSync(path.join(OUT, b, 'osm.bin.gz')).size - fs.statSync(path.join(OUT, a, 'osm.bin.gz')).size).filter((_, i) => i % sh[1] === sh[0]), files = fs.readdirSync(A1); fs.mkdirSync(A2, { recursive: true });
  for (const t of all) {
    const src = path.join(OUT, t, 'osm.bin.gz'), bk = path.join(A2, t + '.gz'); if (!fs.existsSync(bk)) fs.copyFileSync(src, bk);
    const b = zlib.gunzipSync(fs.readFileSync(bk)), lat = +t.slice(1, 3), mx = Math.cos((lat + 0.5) * DEG) * M / 65536, mz = M / 65536; let p = 6; const u16 = () => { const v = b.readUInt16LE(p); p += 2; return v; }, u32 = () => { const v = b.readUInt32LE(p); p += 4; return v; };
    const seg = new Map(), push = (m, k, v) => { const a = m.get(k); if (a) a.push(v); else m.set(k, [v]); };
    const nl = u32(); for (let i = 0; i < nl; i++) { const c = b[p], w = b[p + 2] / 4; p += 4; const n = u16(); p += 1 + b[p]; let a, q; for (let k = 0; k < n; k++) { const u = u16(), v = u16(); if (k && c <= 6) { const e = [a * mx, q * mz, u * mx, v * mz, w / 2], ns = Math.ceil(Math.max(Math.abs(u - a), Math.abs(v - q)) / 256) || 1; for (let j = 0; j <= ns; j++) push(seg, (q + (v - q) * j / ns >> 8) * 256 + (a + (u - a) * j / ns >> 8), e); } a = u; q = v; } }
    const headEnd = p, nb = u32(); p += 4 * 4097; const recP = p; p += nb * 12; const np = u32(), polyAt = new Map(); for (let i = 0; i < np; i++) { const bi = u32(), q = p; const n = u16(); p += n * 4; polyAt.set(bi, [q, p]); } const tail = p;
    // Microsoft boxes
    const P = []; for (const f of files) if (f.startsWith(t + '.')) { const B = fs.readFileSync(path.join(A1, f)), v = new Float32Array(B.buffer.slice(B.byteOffset, B.byteOffset + B.length)); for (let i = 0; i < v.length; i += F) P.push({ u: v[i + 1] * 65536, v: (1 - v[i]) * 65536, w: v[i + 2], d: v[i + 3], a: v[i + 4], ar: v[i + 5], g: v[i + 6] }); }
    const L = zlib.gunzipSync(fs.readFileSync(path.join(OUT, t, 'landcover.u8.gz'))), PN = 2048 * 2048;
    const has = new Uint8Array(4096); for (const q of P) has[Math.min(63, q.v >> 10) * 64 + Math.min(63, q.u >> 10)] = 1;
    const G = 256, grid = new Map(), key = (u, v) => (v / G | 0) * 256 + (u / G | 0), rec = [], cov = new Float32Array(512 * 512), addCov = (u, v, a) => { cov[Math.min(511, v / 128 | 0) * 512 + Math.min(511, u / 128 | 0)] += a; }; let gen = 0, osm = 0;
    const inBox = (px, pz, q, m) => { const dx = (px - q.u) * mx, dz = -(pz - q.v) * mz, c = Math.cos(q.a), s = Math.sin(q.a); return Math.abs(dx * c + dz * s) < q.w / 2 + m && Math.abs(-dx * s + dz * c) < q.d / 2 + m; };
    for (let i = 0; i < nb; i++) { const o = recP + i * 12, u = b.readUInt16LE(o), v = b.readUInt16LE(o + 2), g = b[o + 10] & 16; if (g) { // keep an invented box only where Microsoft has no data at all (across the border)
        let any = 0; const cx = u >> 10, cz = v >> 10; for (let y = Math.max(0, cz - 1); y <= Math.min(63, cz + 1); y++) for (let x = Math.max(0, cx - 1); x <= Math.min(63, cx + 1); x++) any |= has[y * 64 + x]; if (any) continue; gen++; }
      else { osm++; const q = { u, v, w: b.readUInt16LE(o + 4) / 10, d: b.readUInt16LE(o + 6) / 10, a: b[o + 8] / 256 * Math.PI }, r = Math.hypot(q.w, q.d) / 2; addCov(u, v, q.w * q.d); const ru = r / mx, rv = r / mz; for (let y = Math.max(0, v - rv) / G | 0; y <= Math.min(65535, v + rv) / G; y++) for (let x = Math.max(0, u - ru) / G | 0; x <= Math.min(65535, u + ru) / G; x++) push(grid, y * 256 + x, q); }
      rec.push({ cell: Math.min(63, v >> 10) * 64 + Math.min(63, u >> 10), raw: o, i }); }
    for (const q of P) addCov(q.u, q.v, q.w * q.d);
    const cellA = 128 * mx * 128 * mz; let ms = 0, dup = 0, road = 0; const K = 0.5;
    for (const q of P) {
      let hit = false; const r = Math.min(q.w, q.d) * K / 2, c = Math.cos(q.a), s = Math.sin(q.a), T = [[0, 0], [q.w * 0.3, 0], [-q.w * 0.3, 0]].map(([e, f]) => [q.u + (e * c - f * s) / mx, q.v - (e * s + f * c) / mz]);
      for (const k of new Set(T.map((e) => key(Math.max(0, Math.min(65535, e[0])), Math.max(0, Math.min(65535, e[1])))))) for (const o of grid.get(k) || []) if (T.some((e) => inBox(e[0], e[1], o, 0.5)) || inBox(o.u, o.v, q, 0)) { hit = true; break; }
      if (hit) { dup++; continue; } const lc = Math.min(2047, q.v >> 5) * 2048 + Math.min(2047, q.u >> 5); if (L[3 * PN + lc] > 200) continue;
      const px = q.u * mx, pz = q.v * mz, gx = q.u >> 8, gz = q.v >> 8; let on = false; for (let y = gz - 1; y <= gz + 1 && !on; y++) for (let x = gx - 1; x <= gx + 1 && !on; x++) for (const e of seg.get(y * 256 + x) || []) { const ex = e[2] - e[0], ez = e[3] - e[1], f = Math.max(0, Math.min(1, ((px - e[0]) * ex + (pz - e[1]) * ez) / (ex * ex + ez * ez || 1))); if (Math.hypot(px - e[0] - ex * f, pz - e[1] - ez * f) < e[4]) { on = true; break; } } if (on) { road++; continue; }
      let cv = 0, cn = 0; const kx = q.u / 128 | 0, kz = q.v / 128 | 0; for (let y = Math.max(0, kz - 1); y <= Math.min(511, kz + 1); y++) for (let x = Math.max(0, kx - 1); x <= Math.min(511, kx + 1); x++) { cv += cov[y * 512 + x]; cn++; }
      const dens = Math.min(1, cv / (cn * cellA) * 2.6), s1 = q.g || Math.round(q.v * 16), s2 = q.g || Math.round(q.u * 16); q.f = finish(s1, s2, q.ar, q.w, q.d, dens); rec.push({ cell: Math.min(63, q.v >> 10) * 64 + Math.min(63, q.u >> 10), q }); ms++;
    }
    rec.sort((a, c) => a.cell - c.cell);
    const O = Buffer.alloc(4 + 4 * 4097 + rec.length * 12), off = new Uint32Array(4097); O.writeUInt32LE(rec.length, 0); for (const r of rec) off[r.cell + 1]++; for (let i = 0; i < 4096; i++) off[i + 1] += off[i]; for (let i = 0; i <= 4096; i++) O.writeUInt32LE(off[i], 4 + i * 4);
    const pl = []; let o = 4 + 4 * 4097; rec.forEach((r, i) => {
      if (r.q) { const q = r.q, f = q.f, ang = ((q.a % Math.PI) + Math.PI) % Math.PI; O.writeUInt16LE(Math.min(65535, Math.round(q.u)), o); O.writeUInt16LE(Math.min(65535, Math.max(0, Math.round(q.v))), o + 2); O.writeUInt16LE(Math.min(6000, q.w) * 10 | 0, o + 4); O.writeUInt16LE(Math.min(6000, q.d) * 10 | 0, o + 6); O[o + 8] = Math.round(ang / Math.PI * 256) & 255; O[o + 9] = Math.round(f.h * 2); O[o + 10] = f.roof | f.rc << 2; O[o + 11] = f.wall | f.kind << 3; }
      else { b.copy(O, o, r.raw, r.raw + 12); const y = polyAt.get(r.i); if (y) { const h = Buffer.alloc(4); h.writeUInt32LE(i); pl.push(h, b.subarray(...y)); } } o += 12; });
    const n4 = Buffer.alloc(4); n4.writeUInt32LE(pl.length / 2); const gz = zlib.gzipSync(Buffer.concat([b.subarray(0, headEnd), O, n4, ...pl, b.subarray(tail)]), { level: 9 }); fs.writeFileSync(src, gz);
    const tj = path.join(OUT, t, 'tile.json'), J = JSON.parse(fs.readFileSync(tj, 'utf8')); Object.assign(J.osm, { buildings: rec.length, osmBuildings: osm, generic: gen, msBuildings: ms, bytes: gz.length }); J.sources = { ...J.sources, buildings: 'Microsoft Global ML Building Footprints (2026-11-12), CDLA-Permissive-2.0' }; fs.writeFileSync(tj, JSON.stringify(J));
    console.log(t, 'osm', osm, 'ms', ms, 'same', dup, 'on road', road, 'generic', nb - osm, '->', gen, (gz.length / 1e6).toFixed(1) + ' MB (was ' + (fs.statSync(bk).size / 1e6).toFixed(1) + ')');
  }
}
if (cmd === 'parse') await parse(); else if (cmd === 'merge') merge(); else console.log('parse | merge');
