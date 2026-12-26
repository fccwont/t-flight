// Practice ranges for the jets page in the Türkiye world (RANGES in sim/f22/earthSites.js is copied from the output): for every base three
// fictional training-range sites on empty, flat land. Checked against the full-resolution scenery: no OSM building in
// the ~1.5 km cell (at most a few sheds around it), almost no built-up land cover within 3 km, no water, far from airports, towns and the border.
// Usage: node tools/earth/mil_ranges.mjs
import fs from 'node:fs';
import zlib from 'node:zlib';
const E = new URL('../../scenery/earth/', import.meta.url);
const M = 111194.9, D = Math.PI / 180;
const cat = JSON.parse(fs.readFileSync(new URL('airports/catalog.json', E))).airports;
const BASES = ['LTAG', 'LTAN', 'LTCC', 'LTBI', 'LTBG', 'LTBL', 'LTBF', 'LTAE', 'LTAU', 'LTAP', 'LTAT', 'LTCE'];
const { CITIES } = await import(new URL('../../sim/world/earth/overview.js', import.meta.url));
// land border, coarse (lat, lon)
const BORDER = [[40.73, 26.05], [41.2, 26.32], [41.7, 26.45], [42.1, 26.6], [42.0, 27.1], [41.98, 28.03], null, [41.52, 41.55], [41.45, 42.0], [41.58, 42.6], [41.1, 43.45], [40.75, 43.75], [40.1, 43.65], [39.98, 44.3], [39.7, 44.8], [39.4, 44.1], [38.4, 44.3], [37.9, 44.25], [37.4, 44.6], [37.0, 44.3], [37.3, 43.0], [37.1, 42.35], [37.05, 41.2], [37.07, 40.7], [36.8, 40.0], [36.65, 39.2], [36.7, 38.3], [36.85, 37.9], [36.63, 37.1], [36.83, 36.6], [36.2, 36.65], [35.8, 36.15], [36.0, 35.95]];
const dist = (a, b) => Math.hypot((a[0] - b[0]) * M, (a[1] - b[1]) * M * Math.cos((a[0] + b[0]) / 2 * D));
const segD = (p, a, b) => { const k = Math.cos(p[0] * D), ax = (a[1] - p[1]) * k, ay = a[0] - p[0], bx = (b[1] - p[1]) * k, by = b[0] - p[0]; const dx = bx - ax, dy = by - ay; const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy))); return Math.hypot(ax + dx * t, ay + dy * t) * M; };
const borderD = (p) => { let m = 1e9; for (let i = 1; i < BORDER.length; i++) if (BORDER[i] && BORDER[i - 1]) m = Math.min(m, segD(p, BORDER[i - 1], BORDER[i])); return m; };
const cache = new Map();
const nm = (la, lo) => `N${String(la).padStart(2, '0')}E${String(lo).padStart(3, '0')}`;
const gz = (u) => { const b = fs.readFileSync(u); return b[0] === 0x1f ? zlib.gunzipSync(b) : b; };
const apts = [];
for (const n of fs.readdirSync(E)) if (/^N\d\dE\d\d\d$/.test(n)) { const t = JSON.parse(fs.readFileSync(new URL(n + '/tile.json', E))); for (const a of t.airports || []) apts.push([a.lat, a.lon, a.ident]); }
for (const a of cat) apts.push([a.lat, a.lon, a.icao]);
function tile(la, lo) {
  const n = nm(la, lo);
  if (cache.has(n)) return cache.get(n);
  let t = null;
  if (fs.existsSync(new URL(n + '/tile.json', E))) {
    const m = JSON.parse(fs.readFileSync(new URL(n + '/tile.json', E))), GN = m.elev.n, LN = m.landcover.n;
    const eb = gz(new URL(n + '/' + m.elev.file, E)), q = new Uint16Array(eb.buffer.slice(eb.byteOffset, eb.byteOffset + GN * GN * 2)), h = new Float32Array(GN * GN);
    for (let i = 0; i < GN; i++) { let p = 0; for (let j = 0; j < GN; j++) { const k = i * GN + j; p = (p + q[k]) & 0xffff; h[k] = p * m.elev.scale - m.elev.offset; } }
    const lc = gz(new URL(n + '/' + m.landcover.file, E));
    // OSM building count per 1/64° cell: header, lines, then the cell offset table (osm.js parseOsm)
    let off = null;
    if (fs.existsSync(new URL(n + '/osm.bin.gz', E))) {
      const o = gz(new URL(n + '/osm.bin.gz', E));
      let p = 6; const nl = o.readUInt32LE(p); p += 4;
      for (let i = 0; i < nl; i++) { p += 4; const c = o.readUInt16LE(p); p += 2; const s = o[p]; p += 1 + s + c * 4; }
      p += 4; off = new Uint32Array(64 * 64 + 1); for (let i = 0; i <= 4096; i++) { off[i] = o.readUInt32LE(p); p += 4; }
    }
    t = { h, GN, LN, lc, off };
  }
  cache.set(n, t); if (cache.size > 12) cache.delete(cache.keys().next().value);
  return t;
}
const H = (la, lo) => { const t = tile(Math.floor(la), Math.floor(lo)); if (!t) return -60; const i = Math.round((1 - (la - Math.floor(la))) * (t.GN - 1)), j = Math.round((lo - Math.floor(lo)) * (t.GN - 1)); return t.h[i * t.GN + j]; };
const LC = (la, lo, c) => { const t = tile(Math.floor(la), Math.floor(lo)); if (!t) return c === 3 ? 255 : 0; const i = Math.min(t.LN - 1, Math.floor((1 - (la - Math.floor(la))) * t.LN)), j = Math.min(t.LN - 1, Math.floor((lo - Math.floor(lo)) * t.LN)); return t.lc[c * t.LN * t.LN + i * t.LN + j]; };
const BLD = (la, lo) => { const t = tile(Math.floor(la), Math.floor(lo)); if (!t || !t.off) return 0; const i = Math.min(63, Math.floor((1 - (la - Math.floor(la))) * 64)), j = Math.min(63, Math.floor((lo - Math.floor(lo)) * 64)); const k = i * 64 + j; return t.off[k + 1] - t.off[k]; };
const mv = (p, dx, dz) => [p[0] - dz / M, p[1] + dx / (M * Math.cos(p[0] * D))];
const out = {};
for (const id of BASES) {
  const b = cat.find((a) => a.icao === id), P0 = [b.lat, b.lon], c = [];
  for (let dz = -95000; dz <= 95000; dz += 1300) for (let dx = -95000; dx <= 95000; dx += 1300) {
    const R = Math.hypot(dx, dz); if (R < 26000 || R > 92000) continue;
    const p = mv(P0, dx, dz), h = H(...p);
    if (h < 15 || h > 1900) continue;
    if (BLD(...p) || borderD(p) < 40000) continue;
    let ok = true, veg = 0;
    for (let k = 0; k < 16 && ok; k++) for (const r of [120, 230, 400]) { const a = k / 16 * 6.283, q = mv(p, Math.cos(a) * r, Math.sin(a) * r), hh = H(...q); if (Math.abs(hh - h) > (r < 300 ? 13 : 32) || LC(...q, 3) > 60) { ok = false; break; } veg += LC(...q, 0) / 255 + LC(...q, 2) / 510; }
    if (!ok) continue;
    let bl = 0, bu = 0;
    for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) bl += BLD(p[0] + y / 64, p[1] + x / 64);
    if (bl > 5) continue;
    for (let y = -3000; y <= 3000 && ok; y += 60) for (let x = -3000; x <= 3000; x += 60) if (Math.hypot(x, y) < 3000 && LC(...mv(p, x, y), 1) > 90) bu++;
    if (bu > 20) continue;
    if (apts.some((a) => dist(a, p) < 11000) || CITIES.some((t) => dist([t[1], t[2]], p) < 16000)) continue;
    c.push({ p, h, R, s: veg / 48 + bu * 0.03 + bl * 0.15 + Math.max(0, R - 45000) / 30000 + Math.max(0, h - 1300) / 800 });
  }
  c.sort((a, z) => a.s - z.s);
  const pick = [];
  for (const q of c) { if (pick.every((o) => { const d = dist(o.p, q.p); return d > 7000 && dist(pick[0].p, q.p) < 42000; })) pick.push(q); if (pick.length === 3) break; }
  out[id] = pick.map((q) => [+q.p[0].toFixed(5), +q.p[1].toFixed(5)]);
  console.log(id, b.name, 'cand', c.length, pick.map((q) => `${q.p.map((v) => v.toFixed(3))} h${q.h | 0} R${q.R / 1000 | 0}km border${borderD(q.p) / 1000 | 0} s${q.s.toFixed(2)}`).join(' | '));
}
console.log(JSON.stringify(out)); // -> RANGES in sim/f22/earthSites.js
