// How houses look in Greece: flat terraces and light plaster in the towns of the south, whitewashed cubes on the Cyclades, clay tiles in the
// north and on the Ionian islands. The maps hardly ever say it (roof:shape), the baker's own guess is a Turkish town: 62 % clay tiles.
//   import { dress } from './greek.mjs'             used by tools/earth/bake_osm.mjs
//   node tools/earth/greek.mjs [N37E023 …]          changes finished tiles in place (once: tile.json then says osm.dress = 1)
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import { fileURLToPath } from 'node:url';

// share of clay tiles for houses of one or two floors, for higher ones, share that is whitewashed (walls and terrace), share of grey slabs among the tiles
const S = {
  cyclades: [0.03, 0.02, 0.94, 0], syros: [0.45, 0.35, 0.1, 0], dodecanese: [0.12, 0.06, 0.55, 0], rhodes: [0.2, 0.06, 0.35, 0], pastel: [0.8, 0.7, 0.05, 0], ikaria: [0.45, 0.2, 0.45, 0.3],
  crete: [0.2, 0.06, 0.16, 0], kythira: [0.3, 0.2, 0.55, 0], skyros: [0.12, 0.05, 0.8, 0], sporades: [0.88, 0.75, 0, 0.1], lesvos: [0.84, 0.6, 0, 0], chios: [0.42, 0.15, 0.05, 0], limnos: [0.72, 0.4, 0.05, 0],
  ionian: [0.9, 0.72, 0, 0], attica: [0.26, 0.06, 0.06, 0], epirus: [0.84, 0.4, 0, 0.25], pelion: [0.86, 0.4, 0, 0.5], north: [0.72, 0.36, 0, 0], south: [0.64, 0.24, 0.02, 0],
};
// the islands' building rules allow two floors, three at most: [metres, share of the houses that reach them]
const TOP = { cyclades: [7.5, 0.45], syros: [10.5, 0.5], dodecanese: [8.5, 0.4], pastel: [9.5, 0.6], ikaria: [8, 0.4], kythira: [7.5, 0.5], skyros: [7.5, 0.5], sporades: [8.5, 0.5], pelion: [10.5, 0.4], ionian: [13, 0.5], limnos: [10.5, 0.4], lesvos: [14, 0.5] };
// islands first: south, north, west, east
const BOX = [
  [36.1, 36.18, 29.5, 29.65, 'pastel'], [36.5, 36.69, 27.73, 27.93, 'pastel'], [35.8, 36.5, 27.45, 28.3, 'rhodes'], [35.25, 36.0, 26.75, 27.35, 'dodecanese'], [36.3, 36.64, 26.2, 27.5, 'dodecanese'], [36.6, 36.94, 26.15, 27.37, 'dodecanese'], [36.94, 37.45, 26.2, 27.15, 'dodecanese'],
  [37.6, 37.84, 26.5, 27.075, 'lesvos'], [37.45, 37.75, 25.9, 26.65, 'ikaria'], [37.415, 37.46, 24.915, 24.965, 'syros'], [36.25, 38.0, 24.22, 26.2, 'cyclades'], [34.7, 35.78, 23.3, 26.6, 'crete'], [35.78, 36.41, 22.8, 23.5, 'kythira'],
  [38.7, 39.06, 24.3, 24.8, 'skyros'], [39.05, 39.4, 23.36, 24.3, 'sporades'], [38.1, 38.65, 25.4, 26.185, 'chios'], [38.49, 38.55, 26.18, 26.32, 'chios'], [38.9, 39.28, 25.75, 26.63, 'lesvos'], [39.28, 39.43, 25.75, 26.5, 'lesvos'], [39.4, 40.08, 24.85, 25.5, 'limnos'], [40.3, 40.56, 25.35, 25.77, 'lesvos'],
  [39.0, 39.7, 19.5, 20.12, 'ionian'], [39.7, 39.9, 19.3, 19.95, 'ionian'], [37.55, 38.87, 20.2, 20.73, 'ionian'], [37.55, 38.5, 20.73, 21.0, 'ionian'],
];
// the mainland along its land border, latitude and longitude; the sea side runs well outside the coast
const LAND = [39.60, 19.98, 39.66, 20.25, 39.70, 20.31, 39.80, 20.31, 39.82, 20.40, 40.02, 20.50, 40.09, 20.66, 40.27, 20.72, 40.45, 20.82, 40.57, 21.02, 40.70, 20.97, 40.85, 21.00, 40.90, 21.20, 40.87, 21.45, 40.93, 21.65, 40.93, 21.80, 41.02, 21.92, 41.13, 22.18, 41.16, 22.42, 41.12, 22.60, 41.19, 22.74, 41.34, 22.80, 41.34, 22.95,
  41.36, 23.18, 41.40, 23.35, 41.37, 23.52, 41.45, 23.65, 41.43, 23.90, 41.53, 24.05, 41.55, 24.25, 41.55, 24.52, 41.42, 24.60, 41.40, 24.80, 41.36, 24.95, 41.32, 25.10, 41.24, 25.25, 41.31, 25.50, 41.32, 25.70, 41.35, 25.95, 41.40, 26.13, 41.55, 26.17, 41.62, 26.07, 41.71, 26.10, 41.71, 26.36, 41.67, 26.46, 41.62, 26.57, 41.35, 26.61, 41.25, 26.53, 41.10, 26.33, 40.93, 26.35, 40.75, 26.12,
  40.60, 26.00, 40.60, 24.80, 39.90, 24.60, 39.40, 24.10, 38.70, 24.40, 38.20, 24.75, 37.95, 24.65, 37.55, 24.15, 37.10, 23.60, 36.40, 23.40, 36.25, 22.30, 36.65, 21.60, 37.60, 21.00, 38.60, 20.60, 39.00, 20.60, 39.35, 20.10, 39.55, 19.95];
function onLand(la, lo) { let c = false; for (let i = 0, j = LAND.length - 2; i < LAND.length; j = i, i += 2) { const a = LAND[i], b = LAND[i + 1], d = LAND[j], e = LAND[j + 1]; if (a > la !== d > la && lo < (e - b) * (la - a) / (d - a) + b) c = !c; } return c; }
export function region(la, lo) {
  for (const b of BOX) if (la >= b[0] && la < b[1] && lo >= b[2] && lo < b[3]) return b[4];
  if (!onLand(la, lo)) return null;
  if (la > 37.6 && la < 38.33 && lo > 23.18) return 'attica';
  if (la > 39.13 && la < 39.52 && lo > 22.98 && lo < 23.36) return 'pelion';
  if (lo < 21.35 && la > 39.05) return 'epirus';
  return la > 39.95 ? 'north' : 'south';
}
const hash = (a, b) => { let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
// a house of the maps (kind, height, footprint, roof, colour of roof and wall) as it looks there; known = the maps say what roof it has; town = share of the ground that is built on
export function dress(where, b, seed, known = false, town = 0) {
  const s = S[where], r = hash(seed, 17), w = hash(seed, 59), c = hash(seed, 113), low = b.h <= 7.6, home = b.kind === 0 || b.kind === 7 || b.kind === 6, small = b.w * b.d <= 900 && b.h <= 30; let { roof, rc, wall } = b, white = false;
  if (home && small && !known && roof !== 3) {
    const share = s[low ? 0 : 1] * (town > 0.24 ? 0.55 : 1); roof = r < share ? (b.kind !== 0 && roof === 2 ? 2 : 1) : 0;
    rc = roof ? (c < s[3] ? 1 : 0) : c > 0.93 ? 3 : 2;
  }
  if (home || (b.kind === 1 && b.h <= 25) || b.kind === 4) wall = w < 0.5 ? 0 : w < 0.77 ? 1 : w < 0.87 ? 2 : w < 0.92 ? 3 : 4;
  if (b.kind !== 2 && b.kind !== 5 && b.h < 26 && c < (b.kind === 3 ? Math.min(1, s[2] * 1.3) : s[2]) * (town > 0.3 && s[2] < 0.5 ? 0.6 : 1)) { white = true; wall = 0; if (roof === 0) rc = 2; }
  if (b.kind === 3 && where === 'cyclades' && b.w * b.d < 700 && !known) roof = 3; // chapels with a dome
  const t = TOP[where]; let h = b.h; if (t && h > t[0] * 0.8 && b.kind !== 2 && b.kind !== 5) { const top = b.kind === 3 ? t[0] * 1.7 : hash(seed, 211) < t[1] ? t[0] : t[0] * 0.62; h = Math.min(h, top * (0.94 + 0.12 * hash(seed, 307))); }
  return { roof, rc, wall, white, h };
}

const EARTH = path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), 'scenery/earth');
export function dressTile(n) { // -> what has been done, '' = nothing to do
  const la0 = +n.slice(1, 3), lo0 = +n.slice(4), tj = path.join(EARTH, n, 'tile.json'), meta = JSON.parse(fs.readFileSync(tj, 'utf8')); if (!meta.osm || la0 > 41 || lo0 > 29 || meta.osm.dress) return '';
  const f = path.join(EARTH, n, meta.osm.file), b = zlib.gunzipSync(fs.readFileSync(f)); let p = 6; const u16 = () => (p += 2, b.readUInt16LE(p - 2)), u32 = () => (p += 4, b.readUInt32LE(p - 4));
  for (let i = u32(); i > 0; i--) { p += 4; const k = u16(); p += 1 + b[p] + k * 4; } // lines
  const nb = u32(), off = []; for (let i = 0; i <= 4096; i++) off.push(u32()); const at = p, mla = 111195 / 64, mlo = mla * Math.cos((la0 + 0.5) * Math.PI / 180); let done = 0, flat = 0, tiles = 0, white = 0; const seen = {};
  for (let k = 0; k < 4096; k++) {
    let built = 0; for (let i = off[k]; i < off[k + 1]; i++) built += b.readUInt16LE(at + i * 12 + 4) * b.readUInt16LE(at + i * 12 + 6) / 100; const town = built / (mla * mlo);
    for (let i = off[k]; i < off[k + 1]; i++) {
      const o = at + i * 12, u = b.readUInt16LE(o), v = b.readUInt16LE(o + 2), R = region(la0 + 1 - v / 65536, lo0 + u / 65536); if (!R) continue;
      const f1 = b[o + 10], f2 = b[o + 11], hb = b[o + 9], roof = f1 & 3, kind = (f2 >> 3) & 7, q = { kind, h: hb <= 200 ? hb / 2 : 100 + (hb - 200) * 4, w: b.readUInt16LE(o + 4) / 10, d: b.readUInt16LE(o + 6) / 10, roof, rc: (f1 >> 2) & 3, wall: f2 & 7 };
      // a gabled house of the plain kind can only come from the maps' own word
      const n1 = dress(R, q, u * 65536 + v, roof === 2 && kind === 0, town); b[o + 10] = (f1 & 0xf0) | n1.roof | (n1.rc << 2); b[o + 11] = (f2 & 0x78) | n1.wall | (n1.white ? 128 : 0); if (n1.h < q.h) b[o + 9] = Math.max(4, Math.round(n1.h * 2));
      done++; seen[R] = (seen[R] || 0) + 1; if (n1.roof === 0) flat++; else if (n1.roof < 3) tiles++; if (n1.white) white++;
    }
  }
  if (done) fs.writeFileSync(f, zlib.gzipSync(b, { level: 9 }));
  meta.osm.dress = 1; meta.osm.bytes = fs.statSync(f).size; fs.writeFileSync(tj, JSON.stringify(meta));
  const pc = (v) => (v / (done || 1) * 100).toFixed(0) + '%'; return `${n} ${nb} houses, ${done} in Greece ${JSON.stringify(seen)} flat ${pc(flat)} tiles ${pc(tiles)} white ${pc(white)}`;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const want = process.argv.slice(2); for (const n of want.length ? want : JSON.parse(fs.readFileSync(path.join(EARTH, 'index.json'))).tiles) { const s = dressTile(n); if (s) console.log(s); }
}
