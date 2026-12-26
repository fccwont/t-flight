// Country overview for the moving map: every baked tile averaged down to PX cells per degree (height, tree / built /
// water fraction), so the map shows all of Turkey although only the tiles around the aircraft are loaded.
//   node tools/earth/bake_overview.mjs      -> scenery/earth/overview.json + overview.bin.gz
// overview.bin (gunzipped): int16 height in metres (NODATA = no tile), then uint8 tree, built, water; row 0 = north.
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

const ROOT = path.resolve(import.meta.dirname, '../..'), DIR = path.join(ROOT, 'scenery/earth');
const PX = 128, NODATA = -32768;
const parse = (s) => { const m = /^N(\d\d)E(\d\d\d)$/.exec(s); return m && { name: s, lat: +m[1], lon: +m[2] }; };
const tiles = JSON.parse(fs.readFileSync(path.join(DIR, 'index.json'), 'utf8')).tiles.map(parse).filter(Boolean);
const la0 = Math.min(...tiles.map((t) => t.lat)), la1 = Math.max(...tiles.map((t) => t.lat)) + 1;
const lo0 = Math.min(...tiles.map((t) => t.lon)), lo1 = Math.max(...tiles.map((t) => t.lon)) + 1;
const W = (lo1 - lo0) * PX, H = (la1 - la0) * PX, P = W * H;
const height = new Int16Array(P).fill(NODATA), tree = new Uint8Array(P), built = new Uint8Array(P), water = new Uint8Array(P);

for (const t of tiles) {
  const m = JSON.parse(fs.readFileSync(path.join(DIR, t.name, 'tile.json'), 'utf8'));
  const GN = m.elev.n, LN = m.landcover.n;
  const eb = zlib.gunzipSync(fs.readFileSync(path.join(DIR, t.name, m.elev.file)));
  const lb = zlib.gunzipSync(fs.readFileSync(path.join(DIR, t.name, m.landcover.file)));
  if (eb.length !== GN * GN * 2 || lb.length < LN * LN * 4) throw new Error(`${t.name}: unexpected grid size`);
  const q = new Uint16Array(eb.buffer.slice(eb.byteOffset, eb.byteOffset + eb.length));
  const step = (GN - 1) / PX, ls = LN / PX, sum = new Float64Array(PX * PX);
  for (let i = 0; i < GN - 1; i++) {
    const r = Math.floor(i / step) * PX;
    for (let j = 0, p = 0; j < GN - 1; j++) { p = (p + q[i * GN + j]) & 0xffff; sum[r + Math.floor(j / step)] += p; }
  }
  const cover = [0, 1, 3].map((c) => {
    const s = new Float64Array(PX * PX), o = c * LN * LN;
    for (let i = 0; i < LN; i++) { const r = Math.floor(i / ls) * PX; for (let j = 0; j < LN; j++) s[r + Math.floor(j / ls)] += lb[o + i * LN + j]; }
    return s;
  });
  const ox = (t.lon - lo0) * PX, oy = (la1 - 1 - t.lat) * PX;
  for (let y = 0; y < PX; y++) for (let x = 0; x < PX; x++) {
    const k = y * PX + x, o = (oy + y) * W + ox + x;
    height[o] = Math.round(sum[k] / (step * step) * m.elev.scale - m.elev.offset);
    tree[o] = cover[0][k] / (ls * ls); built[o] = cover[1][k] / (ls * ls); water[o] = cover[2][k] / (ls * ls);
  }
}
const bin = zlib.gzipSync(Buffer.concat([Buffer.from(height.buffer), tree, built, water]), { level: 9 });
fs.writeFileSync(path.join(DIR, 'overview.bin.gz'), bin);
fs.writeFileSync(path.join(DIR, 'overview.json'), JSON.stringify({ version: 1, px: PX, w: W, h: H, la0, la1, lo0, lo1, nodata: NODATA, tiles: tiles.length }) + '\n');
console.log(`${tiles.length} tiles -> ${W}x${H}, ${(bin.length / 1e6).toFixed(2)} MB`);
