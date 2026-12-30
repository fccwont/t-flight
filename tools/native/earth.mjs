// What the browser game works out when it loads a terrain tile, done once for the native program: airfields and building sites
// levelled, bridges and breakwaters taken out of the heights and the land cover.
//   node tools/native/earth.mjs [N40E028,N41E028…]      -> native/data/earth/index.bin and <tile>.fix (native/src/earth.rpp reads them)
// A .fix file holds what differs from the tile's own files: heights, water, land cover, cells below a bridge; each part = number of
// runs, then per run first cell, number of cells, values (float / byte / four bytes / none).
import './browserless.mjs';
import fs from 'node:fs';
import zlib from 'node:zlib';
const { GeoFrame, parseTile, tileName } = await import('../../sim/world/earth/geo.js');
const { TileSet, EarthTile } = await import('../../sim/world/earth/tiles.js');
const { buildEarthAirports } = await import('../../sim/world/earth/airports.js');
const { loadAirportDetails } = await import('../../sim/world/earth/aptgen.js');
const { Landmarks } = await import('../../sim/world/earth/landmarks.js');
const { pathToFileURL } = await import('node:url');
const BASE = pathToFileURL('scenery/earth/').href, OUT = 'native/data/earth'; fs.mkdirSync(OUT, { recursive: true });

const index = await TileSet.index(BASE), metas = new Map(index.tiles.map((n) => [n, JSON.parse(fs.readFileSync(`scenery/earth/${n}/tile.json`, 'utf8'))]));
{
  const b = Buffer.alloc(8 + metas.size * 32); b.writeInt32LE(metas.size, 0); let i = 0;
  for (const m of metas.values()) { [m.lat, m.lon, m.elev.offset, m.elev.scale].forEach((v, k) => b.writeDoubleLE(v, 8 + i * 32 + k * 8)); i++; }
  fs.writeFileSync(`${OUT}/index.bin`, b);
}
const raw = (n, f) => zlib.gunzipSync(fs.readFileSync(`scenery/earth/${n}/${f}`));
const runs = (n, differs, gap) => { const l = []; let s = -1, e = -1; for (let k = 0; k < n; k++) if (differs(k)) { if (s >= 0 && k - e > gap) { l.push([s, e - s + 1]); s = -1; } if (s < 0) s = k; e = k; } if (s >= 0) l.push([s, e - s + 1]); return l; };

const want = process.argv[2] ? process.argv[2].split(',') : index.tiles, details = await loadAirportDetails(BASE, [...metas.values()]);
const t0 = Date.now(); let bytes = 0;
for (const name of want) {
  const { lat, lon } = parseTile(name), around = []; for (const a of [-1, 0, 1]) for (const o of [-1, 0, 1]) { const m = metas.get(tileName(lat + a, lon + o)); if (m) around.push(m); }
  const home = new GeoFrame(lat + 0.5, lon + 0.5), t = new EarthTile(metas.get(name), home, `${BASE}${name}/`); await t.load();
  // shared edges: the mean with the neighbour's own heights, the same from both sides
  const GN = t.GN, nb = (dl, dn) => { const n = tileName(lat + dl, lon + dn), m = metas.get(n); if (!m || m.elev.n !== GN) return null; const b = raw(n, m.elev.file), q = new Uint16Array(b.buffer, b.byteOffset, GN * GN); return (i, j) => { let p = 0; for (let k = 0; k <= j; k++) p = (p + q[i * GN + k]) & 0xffff; return p * m.elev.scale - m.elev.offset; }; };
  const E = nb(0, 1), W = nb(0, -1), N = nb(1, 0), S = nb(-1, 0), h = t.h;
  for (let i = 0; i < GN; i++) { if (E) h[i * GN + GN - 1] = (h[i * GN + GN - 1] + E(i, 0)) / 2; if (W) h[i * GN] = (h[i * GN] + W(i, GN - 1)) / 2; }
  const row = (f, i) => { const o = new Float32Array(GN); for (let j = 0; j < GN; j++) o[j] = f(i, j); return o; };
  if (N) { const o = row(N, GN - 1); for (let j = 0; j < GN; j++) h[j] = (h[j] + o[j]) / 2; }
  if (S) { const o = row(S, 0); for (let j = 0; j < GN; j++) h[(GN - 1) * GN + j] = (h[(GN - 1) * GN + j] + o[j]) / 2; }
  // every airfield on its own map (the origin the game takes when a flight starts there): both sides of a tile border get the same
  let fields = 0;
  for (const m of around) for (const A of m.airports || []) {
    if (details.catalog && !details.catalog.has(A.ident)) continue;
    const geo = new GeoFrame(Math.round(A.lat * 4) / 4, Math.round(A.lon * 4) / 4), [a] = buildEarthAirports([{ ...m, airports: [A] }], geo, details); if (!a) continue;
    const set = new TileSet(geo, BASE), r = geo.tileRect(lat, lon), view = Object.create(t, { rect: { value: r }, dx: { value: r.w / (GN - 1) }, dz: { value: r.h / (GN - 1) } });
    const R = a._radius + a._blend; if (a.x + R < r.x0 || a.x - R > r.x0 + r.w || a.z + R < r.z0 || a.z - R > r.z0 + r.h) continue;
    set.tiles.set(name, view); set.flatten([a], view); fields++;
  }
  const world = { geo: home, tileSet: { flatten() {}, tileAt: () => t } }, box = { ...world, noiseTex: null };
  for (const L of [await Landmarks.load(box, BASE), await Landmarks.loadAirports(box, BASE)]) { L.world.tileSet = new TileSet(home, BASE); L.world.tileSet.tiles.set(name, t); L.flattenTile(t); }
  // --- what is different now ---
  const m = t.meta, eb = raw(name, m.elev.file), q = new Uint16Array(eb.buffer, eb.byteOffset, GN * GN), was = new Float32Array(GN * GN), lb = raw(name, m.landcover.file), P = t.LN * t.LN, cov = t.landTex.image.data;
  for (let i = 0; i < GN; i++) { let p = 0; for (let j = 0; j < GN; j++) { p = (p + q[i * GN + j]) & 0xffff; was[i * GN + j] = p * m.elev.scale - m.elev.offset; } }
  const parts = [], add = (l, value) => { parts.push(Buffer.from(new Int32Array([l.length]).buffer)); for (const [s, n] of l) parts.push(Buffer.from(new Int32Array([s, n]).buffer), value ? value(s, n) : Buffer.alloc(0)); };
  const RH = runs(GN * GN, (k) => h[k] !== was[k], 2), RW = runs(P, (k) => t.water[k] !== lb[3 * P + k], 8), RC = runs(P, (k) => cov[k * 4] !== lb[k] || cov[k * 4 + 1] !== lb[P + k] || cov[k * 4 + 2] !== lb[2 * P + k] || cov[k * 4 + 3] !== lb[4 * P + k], 2);
  add(RH, (s, n) => Buffer.from(h.slice(s, s + n).buffer)); add(RW, (s, n) => Buffer.from(t.water.slice(s, s + n))); add(RC, (s, n) => Buffer.from(cov.slice(s * 4, (s + n) * 4)));
  add(runs(P, (k) => t.brg.has(k), 0));
  const b = Buffer.concat(parts); fs.writeFileSync(`${OUT}/${name}.fix`, b); bytes += b.length;
  console.log(name, fields, 'airfields,', RH.reduce((a, r) => a + r[1], 0), 'heights,', RW.reduce((a, r) => a + r[1], 0), 'water,', RC.reduce((a, r) => a + r[1], 0), 'cover,', t.brg.size, 'bridge cells,', (b.length / 1e6).toFixed(2), 'MB');
}
console.log(want.length, 'tiles', (bytes / 1e6).toFixed(1), 'MB', ((Date.now() - t0) / 1000).toFixed(0), 's');
