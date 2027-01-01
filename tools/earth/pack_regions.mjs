// Regional scenery packs for distribution (X-Plane style: install any subset), docs/EARTH_WORLD.md "Scenery packs".
//   node tools/earth/pack_regions.mjs [--out dist/earth] [--only marmara,ege] [--list]
//   node tools/earth/pack_regions.mjs --join Turkiye=akdeniz,karadeniz,... : several regions in one zip (T-Flight-Earth-Turkiye.zip), nothing else
// Every 1°x1° tile in scenery/earth/ (tile.json + photo + osm) is assigned to one of the seven geographic regions of
// Turkey or to Greece. Each region becomes dist/earth/T-Flight-Earth-<Region>.zip (stored, the tile files are already
// compressed; < 1 GB for the itch.io web uploader) whose root is the content of scenery/earth/:
//   <TILE>/...                    the tiles
//   packs/<id>.json               { id, name, tiles, bytes } -> the runtime adds these tiles (tiles.js TileSet.index)
//   packs/<id>-CREDITS.txt        data sources / licences
// scenery/earth/packs.json (the manifest of all packs, shipped with the game) and dist/earth/manifest.json are written
// too. No dependencies (minimal zip writer, CRC from node:zlib).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..', '..');
const SCN = path.join(ROOT, 'scenery', 'earth');
const args = process.argv.slice(2);
const val = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const OUTD = path.resolve(ROOT, val('--out') || 'dist/earth');
const ONLY = val('--only') ? new Set(val('--only').split(',')) : null;
const LIMIT = 1e9; // itch.io web upload limit per file

export const REGIONS = [
  { id: 'marmara', name: 'Marmara', file: 'T-Flight-Earth-Marmara.zip' },
  { id: 'ege', name: 'Ege', file: 'T-Flight-Earth-Ege.zip' },
  { id: 'akdeniz', name: 'Akdeniz', file: 'T-Flight-Earth-Akdeniz.zip' },
  { id: 'ic-anadolu', name: 'İç Anadolu', file: 'T-Flight-Earth-IcAnadolu.zip' },
  { id: 'karadeniz', name: 'Karadeniz', file: 'T-Flight-Earth-Karadeniz.zip' },
  { id: 'dogu-anadolu', name: 'Doğu Anadolu', file: 'T-Flight-Earth-DoguAnadolu.zip' },
  { id: 'guneydogu-anadolu', name: 'Güneydoğu Anadolu', file: 'T-Flight-Earth-GuneydoguAnadolu.zip' },
  { id: 'yunanistan', name: 'Yunanistan', file: 'T-Flight-Earth-Yunanistan.zip' },
];
// tile (SW corner) -> region; 1° tiles follow the real region borders only roughly
export function regionOf(lat, lon) {
  if (lon <= 24 || (lon === 25 && lat !== 39 && lat !== 40) || (lon === 26 && lat <= 37) || (lat === 35 && lon === 27)) return 'yunanistan'; // (the Turkish coast's own tiles hold Midilli, Sakız, İstanköy and Rodos)
  if ((lat >= 40 && lon <= 30) || (lat === 39 && lon === 25)) return 'marmara';
  if (lat >= 41 && lon >= 31 && lon <= 41) return 'karadeniz';
  if (lat === 40 && lon >= 34 && lon <= 39) return 'karadeniz';
  if ((lat >= 38 && lon >= 37) || (lat === 40 && lon >= 40) || (lat === 41 && lon >= 42) || (lat <= 37 && lon >= 43)) return 'dogu-anadolu';
  if (lat <= 37 && lon >= 37) return 'guneydogu-anadolu';
  if (lat <= 36 && lon <= 28) return 'ege';
  if (lat <= 36 || (lat === 37 && (lon === 30 || lon === 31 || lon >= 35))) return 'akdeniz';
  if (lon <= 29 || (lat <= 38 && lon === 30)) return 'ege';
  return 'ic-anadolu';
}

const CREDITS = `T-Flight Earth scenery pack - data sources and licences
Elevation: Copernicus DEM GLO-30 (c) DLR e.V. 2010-2014 and (c) Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA.
Land cover: ESA WorldCover 2021 v200 (c) ESA WorldCover project / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium, CC-BY 4.0.
Photo: Sentinel-2 cloudless - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2017), CC-BY 4.0.
Roads / buildings / land use (osm.bin.gz): (c) OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright); the baked OSM layers are a derived database under ODbL.
Airports / navaids: OurAirports (public domain).
Install: unzip into <game>/app/scenery/earth/ (portable app) or scenery/earth/ (source tree) so that the tile folders (N41E028 ...) and packs/ sit next to packs.json. Restart the game.
`;

const parseTile = (s) => { const m = /^N(\d\d)E(\d\d\d)$/.exec(s); return m ? { lat: +m[1], lon: +m[2], name: s } : null; };
function walk(dir, rel = '') {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const p = path.join(dir, e.name), r = rel ? rel + '/' + e.name : e.name;
    if (e.isDirectory()) out.push(...walk(p, r)); else if (!/\.(tmp|part)$/.test(e.name)) out.push({ p, r });
  }
  return out;
}

// ------------------------------------------------------------------ minimal zip writer (stored entries)
class Zip {
  constructor(file) { this.fd = fs.openSync(file, 'w'); this.off = 0; this.cd = []; const d = new Date(); this.time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1); this.date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(); }
  add(name, data) {
    const nb = Buffer.from(name, 'utf8'), crc = zlib.crc32(data) >>> 0, h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(0, 8);
    h.writeUInt16LE(this.time, 10); h.writeUInt16LE(this.date, 12); h.writeUInt32LE(crc, 14);
    h.writeUInt32LE(data.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(nb.length, 26); h.writeUInt16LE(0, 28);
    fs.writeSync(this.fd, h); fs.writeSync(this.fd, nb); fs.writeSync(this.fd, data);
    this.cd.push({ nb, crc, size: data.length, off: this.off });
    this.off += 30 + nb.length + data.length;
    if (this.off > 0xfffffff0) throw new Error('zip > 4 GB (no zip64)');
  }
  close() {
    const start = this.off;
    for (const e of this.cd) {
      const c = Buffer.alloc(46);
      c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(0, 10);
      c.writeUInt16LE(this.time, 12); c.writeUInt16LE(this.date, 14); c.writeUInt32LE(e.crc, 16); c.writeUInt32LE(e.size, 20); c.writeUInt32LE(e.size, 24);
      c.writeUInt16LE(e.nb.length, 28); c.writeUInt32LE(e.off, 42);
      fs.writeSync(this.fd, c); fs.writeSync(this.fd, e.nb); this.off += 46 + e.nb.length;
    }
    const z = Buffer.alloc(22);
    z.writeUInt32LE(0x06054b50, 0); z.writeUInt16LE(this.cd.length, 8); z.writeUInt16LE(this.cd.length, 10);
    z.writeUInt32LE(this.off - start, 12); z.writeUInt32LE(start, 16);
    fs.writeSync(this.fd, z); fs.closeSync(this.fd);
    return this.off + 22;
  }
}

// ------------------------------------------------------------------ main
const tiles = fs.readdirSync(SCN).map(parseTile).filter(Boolean).filter((t) => {
  try { const m = JSON.parse(fs.readFileSync(path.join(SCN, t.name, 'tile.json'), 'utf8')); return m.photo && m.osm; } catch { return false; }
});
const packs = REGIONS.map((r) => ({ ...r, tiles: tiles.filter((t) => regionOf(t.lat, t.lon) === r.id).map((t) => t.name).sort() }));
for (const p of packs) {
  p.bytes = 0;
  for (const n of p.tiles) for (const f of walk(path.join(SCN, n))) p.bytes += fs.statSync(f.p).size;
}
if (args.includes('--list')) {
  for (const p of packs) console.log(p.id.padEnd(18), String(p.tiles.length).padStart(3), 'tiles', (p.bytes / 1e6).toFixed(0).padStart(5), 'MB ', p.tiles.join(' '));
  process.exit(0);
}
fs.mkdirSync(OUTD, { recursive: true });
function put(z, p) {
  const info = { id: p.id, name: p.name, version: 1, tiles: p.tiles, bytes: p.bytes, date: new Date().toISOString().slice(0, 10) };
  z.add(`packs/${p.id}.json`, Buffer.from(JSON.stringify(info, null, 1)));
  z.add(`packs/${p.id}-CREDITS.txt`, Buffer.from(CREDITS.replace(/\n/g, '\r\n')));
  for (const n of p.tiles) for (const f of walk(path.join(SCN, n), n)) z.add(f.r, fs.readFileSync(f.p));
}
if (val('--join')) {
  const [name, ids] = val('--join').split('='), file = path.join(OUTD, `T-Flight-Earth-${name}.zip`), z = new Zip(file + '.part'), t0 = Date.now();
  for (const id of ids.split(',')) { const p = packs.find((q) => q.id === id); if (!p) throw new Error('no region ' + id); put(z, p); }
  const size = z.close(); fs.renameSync(file + '.part', file);
  console.log(`${file}: ${ids}, ${(size / 1e6).toFixed(0)} MB in ${((Date.now() - t0) / 1000).toFixed(0)} s${size >= 2147483648 ? '  TOO BIG FOR GITHUB (2 GB)' : ''}`);
  process.exit(0);
}
for (const p of packs) {
  if (!p.tiles.length || (ONLY && !ONLY.has(p.id))) continue;
  const t0 = Date.now(), file = path.join(OUTD, p.file), z = new Zip(file + '.part');
  put(z, p); p.zipBytes = z.close();
  fs.renameSync(file + '.part', file);
  if (p.zipBytes > LIMIT) console.warn(`WARNING ${p.file} is ${(p.zipBytes / 1e9).toFixed(2)} GB > 1 GB (use butler or split the region)`);
  console.log(`${p.file}: ${p.tiles.length} tiles, ${(p.zipBytes / 1e6).toFixed(0)} MB in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
const manifest = {
  version: 1,
  note: 'T-Flight Earth scenery packs: unzip any of them into scenery/earth/ (app/scenery/earth/ in the portable app). Tiles that are not installed are open sea.',
  packs: packs.filter((p) => p.tiles.length).map((p) => {
    let zipBytes = p.zipBytes;
    if (zipBytes == null) try { zipBytes = fs.statSync(path.join(OUTD, p.file)).size; } catch { zipBytes = null; }
    return { id: p.id, name: p.name, file: p.file, tiles: p.tiles, bytes: p.bytes, zipBytes };
  }),
};
fs.writeFileSync(path.join(SCN, 'packs.json'), JSON.stringify(manifest, null, 1));
fs.writeFileSync(path.join(OUTD, 'manifest.json'), JSON.stringify(manifest, null, 1));
console.log(`manifest: ${manifest.packs.length} packs, ${(manifest.packs.reduce((s, p) => s + p.bytes, 0) / 1e9).toFixed(2)} GB of tiles`);
