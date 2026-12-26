// Repairs baked tiles in place (keeps osm / photo / airports):
//   node tools/earth/repair_tiles.mjs cover N38E042 [...]   land cover back from ESA WorldCover (tiles that an unclosed
//                                                           OSM water area had flooded completely)
//   node tools/earth/repair_tiles.mjs dem N40E043 [...]     heights from Copernicus GLO-90 (no public GLO-30 there)
// The replaced files are kept in _backup/earth_tiles/<tile>/.
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { readTiff, readTiffHeader, readTiffWindow } from './tiff.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..'), OUT = path.join(ROOT, 'scenery/earth'), [mode, ...names] = process.argv.slice(2);
const GN = 2049, LN = 2048, OFF = 500, Q = 5;
const p2 = (n) => String(n).padStart(2, '0'), p3 = (n) => String(n).padStart(3, '0');
async function get(url, headers) {
  for (let i = 0; ; i++) {
    try { const r = await fetch(url, { headers, signal: AbortSignal.timeout(60000) }); if (!r.ok) throw new Error(`${r.status} ${url}`); return Buffer.from(await r.arrayBuffer()); }
    catch (e) { if (i >= 3) throw e; await new Promise((q) => setTimeout(q, 1000)); }
  }
}
function backup(dir, name, file) {
  const b = path.join(ROOT, '_backup/earth_tiles', name); fs.mkdirSync(b, { recursive: true });
  if (!fs.existsSync(path.join(b, file))) fs.copyFileSync(path.join(dir, file), path.join(b, file));
}

async function cover(name, lat, lon) {
  const dir = path.join(OUT, name), la3 = Math.floor(lat / 3) * 3, lo3 = Math.floor(lon / 3) * 3, S = 12000;
  const url = `https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N${p2(la3)}E${p3(lo3)}_Map.tif`;
  const rng = (o, n) => get(url, { Range: `bytes=${o}-${o + n - 1}` });
  const d = await readTiffWindow(readTiffHeader(await rng(0, 1 << 20)), rng, (lon - lo3) * S, (la3 + 3 - (lat + 1)) * S, S, S);
  const P = LN * LN, s = new Float32Array(P * 5), cnt = new Uint16Array(P);
  for (let y = 0; y < S; y++) for (let x = 0, r = Math.floor(y * LN / S) * LN; x < S; x++) { // same classes as bake.mjs
    const c = d[y * S + x], k = r + Math.floor(x * LN / S); cnt[k]++;
    if (c === 10 || c === 95) s[k]++; else if (c === 50) s[P + k]++; else if (c === 40) s[2 * P + k]++; else if (c === 80 || c === 0) s[3 * P + k]++;
    else if (c === 20) s[4 * P + k] += 0.7; else if (c === 60) s[4 * P + k]++; else if (c === 30) s[4 * P + k] += 0.3; else if (c === 90) s[3 * P + k] += 0.25;
  }
  const out = Buffer.alloc(P * 5), old = zlib.gunzipSync(fs.readFileSync(path.join(dir, 'landcover.u8.gz')));
  for (let p = 0; p < 5; p++) for (let k = 0; k < P; k++) out[p * P + k] = Math.round(Math.min(1, s[p * P + k] / Math.max(1, cnt[k])) * 255);
  const mean = (a, p) => { let v = 0; for (let k = p * P; k < (p + 1) * P; k++) v += a[k]; return (v / P / 2.55).toFixed(0); };
  backup(dir, name, 'landcover.u8.gz');
  fs.writeFileSync(path.join(dir, 'landcover.u8.gz'), zlib.gzipSync(out, { level: 9 }));
  console.log(`${name} cover %: ` + ['tree', 'built', 'crop', 'water', 'dry'].map((c, p) => `${c} ${mean(old, p)}->${mean(out, p)}`).join('  '));
}

async function dem(name, lat, lon) {
  const dir = path.join(OUT, name), id = `Copernicus_DSM_COG_30_N${p2(lat)}_00_E${p3(lon)}_00_DEM`;
  const t = readTiff(await get(`https://copernicus-dem-90m.s3.amazonaws.com/${id}/${id}.tif`)), W = t.width, H = t.height, D = t.data;
  const q = new Uint16Array(GN * GN); let mn = 1e9, mx = -1e9;
  const at = (x, y) => D[Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))];
  for (let i = 0; i < GN; i++) for (let j = 0, prev = 0; j < GN; j++) {
    const fx = j / (GN - 1) * W - 0.5, fy = i / (GN - 1) * H - 0.5, x = Math.floor(fx), y = Math.floor(fy), a = fx - x, b = fy - y;
    const h = Math.max(0.6, (at(x, y) * (1 - a) + at(x + 1, y) * a) * (1 - b) + (at(x, y + 1) * (1 - a) + at(x + 1, y + 1) * a) * b);
    if (h < mn) mn = h; if (h > mx) mx = h;
    const v = Math.round((h + OFF) * Q); q[i * GN + j] = (v - prev) & 0xffff; prev = v;
  }
  const mp = path.join(dir, 'tile.json'), m = JSON.parse(fs.readFileSync(mp, 'utf8'));
  if (m.elev.n !== GN || m.elev.offset !== OFF || Math.abs(m.elev.scale * Q - 1) > 1e-9) throw new Error(name + ': other elevation encoding');
  backup(dir, name, 'elev.u16.gz'); backup(dir, name, 'tile.json');
  fs.writeFileSync(path.join(dir, 'elev.u16.gz'), zlib.gzipSync(Buffer.from(q.buffer), { level: 9 }));
  m.elev.min = +mn.toFixed(1); m.elev.max = +mx.toFixed(1); m.sources[0] = m.sources[0].replace('GLO-30', 'GLO-90');
  fs.writeFileSync(mp, JSON.stringify(m));
  console.log(`${name} dem: ${mn.toFixed(0)}..${mx.toFixed(0)} m from ${W}x${H}`);
}

for (const n of names) { const m = /^N(\d\d)E(\d\d\d)$/.exec(n); await (mode === 'dem' ? dem : cover)(n, +m[1], +m[2]); }
