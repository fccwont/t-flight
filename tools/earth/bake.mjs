// Earth scenery baker (docs/EARTH_WORLD.md): downloads public, login-free source data for 1°x1° tiles and writes
// compact runtime tiles to scenery/earth/<TILE>/.
//
//   node tools/earth/bake.mjs N40E028 N41E028            explicit tiles (SW corner names)
//   node tools/earth/bake.mjs --bbox 40,26,42,30         lat0,lon0,lat1,lon1 (all tiles with SW corner inside [lat0,lat1) x [lon0,lon1))
//   options: --cache DIR (raw cache dir, default _earthcache/)  --keep (keep the raw download cache)  --force (rebake existing tiles)  --name marmara (region name for regions.json)  --noindex (leave index.json alone)
//
// Sources: Copernicus GLO-30 DEM (AWS open data, s3://copernicus-dem-30m), ESA WorldCover 2021 v200 10 m (AWS open
// data, s3://esa-worldcover), OurAirports CSVs (public domain). Raw files go to _earthcache/ and are deleted after
// baking unless --keep is given.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { readTiff, readTiffHeader, readTiffWindow } from './tiff.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..', '..');
const CACHE = process.argv.includes('--cache') ? path.resolve(process.argv[process.argv.indexOf('--cache') + 1]) : path.join(ROOT, '_earthcache'); // --cache DIR: private raw cache (parallel bakes)
const OUT = process.env.EARTH_OUT ? path.resolve(process.env.EARTH_OUT) : path.join(ROOT, 'scenery', 'earth');
const GN = 2049; // elevation samples per tile edge (corner-inclusive grid, ~54 m N-S)
const LN = 2048; // land-cover cells per tile edge
const H_OFF = 500, H_Q = 5; // uint16 = (h + 500) * 5  -> 0.2 m steps, -500 .. 12607 m
const VERSION = 1;

const args = process.argv.slice(2);
const opt = (k) => args.includes(k);
const val = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const tileName = (lat, lon) => `${lat >= 0 ? 'N' : 'S'}${String(Math.abs(lat)).padStart(2, '0')}${lon >= 0 ? 'E' : 'W'}${String(Math.abs(lon)).padStart(3, '0')}`;
const parseTile = (s) => { const m = /^([NS])(\d\d)([EW])(\d\d\d)$/.exec(s); if (!m) return null; return { lat: (m[1] === 'N' ? 1 : -1) * +m[2], lon: (m[3] === 'E' ? 1 : -1) * +m[4] }; };

let tiles = [];
if (val('--bbox')) {
  const [a, b, c, d] = val('--bbox').split(',').map(Number);
  for (let lat = a; lat < c; lat++) for (let lon = b; lon < d; lon++) tiles.push({ lat, lon });
}
for (const s of args) { const t = parseTile(s); if (t) tiles.push(t); }
if (!tiles.length) { console.log('usage: node tools/earth/bake.mjs N41E028 [...] | --bbox lat0,lon0,lat1,lon1 [--keep] [--force]'); process.exit(1); }
const JOB = new Set(tiles.map((t) => tileName(t.lat, t.lon)));
fs.mkdirSync(CACHE, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
const T0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - T0) / 1000).toFixed(1)}s]`, ...a);

// ------------------------------------------------------------------ downloads
async function download(url, file) {
  if (fs.existsSync(file)) return true;
  for (let tries = 0; tries < 3; tries++) {
    try {
      const r = await fetch(url);
      if (r.status === 404 || r.status === 403) return false;
      if (!r.ok) throw new Error(r.status + ' ' + url);
      const buf = Buffer.from(await r.arrayBuffer());
      fs.writeFileSync(file + '.part', buf);
      fs.renameSync(file + '.part', file);
      return true;
    } catch (e) { log('retry', url, e.message); await new Promise((r) => setTimeout(r, 1500)); }
  }
  throw new Error('download failed ' + url);
}
async function range(url, off, len) {
  for (let tries = 0; tries < 4; tries++) {
    try {
      const r = await fetch(url, { headers: { Range: `bytes=${off}-${off + len - 1}` } });
      if (!r.ok) throw new Error(r.status);
      return Buffer.from(await r.arrayBuffer());
    } catch (e) { await new Promise((r) => setTimeout(r, 1000)); }
  }
  throw new Error('range failed ' + url);
}

// ------------------------------------------------------------------ DEM (Copernicus GLO-30)
const demCache = new Map(); // name -> { W, H, data, mn } | null (no tile = sea)
async function dem(lat, lon) {
  const name = tileName(lat, lon);
  if (demCache.has(name)) return demCache.get(name);
  const ns = lat >= 0 ? 'N' : 'S', ew = lon >= 0 ? 'E' : 'W';
  const id = `Copernicus_DSM_COG_10_${ns}${String(Math.abs(lat)).padStart(2, '0')}_00_${ew}${String(Math.abs(lon)).padStart(3, '0')}_00_DEM`;
  const file = path.join(CACHE, `dem_${name}.tif`);
  const ok = await download(`https://copernicus-dem-30m.s3.amazonaws.com/${id}/${id}.tif`, file);
  // GLO-30 is not public everywhere (e.g. east of Kars): a missing tile is only open sea if GLO-90 has none either
  if (!ok) {
    const id90 = id.replace('COG_10', 'COG_30');
    const r = await fetch(`https://copernicus-dem-90m.s3.amazonaws.com/${id90}/${id90}.tif`, { method: 'HEAD' });
    if (r.ok) log('WARNING', name, 'has land but no public GLO-30: run node tools/earth/repair_tiles.mjs dem', name, 'afterwards');
  }
  let d = null;
  if (ok) {
    const t = readTiff(fs.readFileSync(file));
    // 3x3 minimum (strips most building / canopy height of the DSM where land cover says forest or built-up)
    const W = t.width, H = t.height, src = t.data, mn = new Float32Array(W * H), tmp = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const k = y * W + x;
      tmp[k] = Math.min(src[k], src[y * W + Math.max(x - 1, 0)], src[y * W + Math.min(x + 1, W - 1)]);
    }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      mn[y * W + x] = Math.min(tmp[y * W + x], tmp[Math.max(y - 1, 0) * W + x], tmp[Math.min(y + 1, H - 1) * W + x]);
    }
    d = { W, H, data: src, mn };
  }
  demCache.set(name, d);
  // keep memory bounded
  if (demCache.size > 6) { const k = demCache.keys().next().value; demCache.delete(k); }
  return d;
}
// global DEM sampler: bilinear between pixel centres (pixel-is-area grid, rows from the north edge)
async function demSampler(lat, lon) {
  const need = new Map();
  // neighbours only when they are part of this bake job (edge samples otherwise clamp; the runtime stitches seams)
  for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1], [-1, 0], [0, -1], [-1, -1], [1, -1], [-1, 1]]) {
    if ((a || b) && !JOB.has(tileName(lat + a, lon + b))) continue;
    need.set(tileName(lat + a, lon + b), await dem(lat + a, lon + b));
  }
  // simpler: sample function over (latDeg, lonDeg)
  return (la, lo, wMin) => {
    const fx = (lo - lon) * 3600 - 0.5, fy = (lat + 1 - la) * 3600 - 0.5; // relative to this tile's pixel grid
    const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
    const get = (x, y) => {
      let tla = lat, tlo = lon;
      if (x < 0) { tlo--; x += 3600; } else if (x >= 3600) { tlo++; x -= 3600; }
      if (y < 0) { tla++; y += 3600; } else if (y >= 3600) { tla--; y -= 3600; }
      let d = need.get(tileName(tla, tlo));
      if (d === undefined) { d = need.get(tileName(lat, lon)); x = Math.min(3599, Math.max(0, x0 + (x - x0))); x = tlo > lon ? 3599 : tlo < lon ? 0 : x; y = tla > lat ? 0 : tla < lat ? 3599 : y; }
      if (!d) return 0; // no DEM tile: open sea
      const W = d.W, H = d.H;
      const xx = Math.min(W - 1, Math.max(0, Math.floor(x * W / 3600))), yy = Math.min(H - 1, Math.max(0, y));
      const k = yy * W + xx;
      return d.data[k] + (d.mn[k] - d.data[k]) * wMin;
    };
    const a = get(x0, y0), b = get(x0 + 1, y0), c = get(x0, y0 + 1), e = get(x0 + 1, y0 + 1);
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + e * tx) * ty;
  };
}

// ------------------------------------------------------------------ land cover (ESA WorldCover 2021, 10 m)
const wcHeaders = new Map();
async function worldCover(lat, lon) {
  const la3 = Math.floor(lat / 3) * 3, lo3 = Math.floor(lon / 3) * 3;
  const id = `ESA_WorldCover_10m_2021_v200_${la3 >= 0 ? 'N' : 'S'}${String(Math.abs(la3)).padStart(2, '0')}${lo3 >= 0 ? 'E' : 'W'}${String(Math.abs(lo3)).padStart(3, '0')}_Map`;
  const url = `https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/${id}.tif`;
  let hdr = wcHeaders.get(url);
  if (hdr === undefined) {
    const head = await range(url, 0, 1 << 20).catch(() => null);
    hdr = head && head.length > 1000 ? readTiffHeader(head) : null;
    if (hdr && (!hdr.offsets || hdr.offsets.length < (hdr.width / hdr.tileW) * (hdr.height / hdr.tileH) - 1)) throw new Error('worldcover header truncated');
    wcHeaders.set(url, hdr);
  }
  const S = 12000; // pixels per degree
  if (!hdr) return null;
  const x0 = (lon - lo3) * S, y0 = (la3 + 3 - (lat + 1)) * S;
  let bytes = 0;
  const data = await readTiffWindow(hdr, async (o, n) => { bytes += n; return range(url, o, n); }, x0, y0, S, S);
  return { data, S, bytes };
}

// ------------------------------------------------------------------ OurAirports
function parseCSV(text) {
  const rows = [];
  let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cur); cur = ''; }
    else if (ch === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
    else if (ch !== '\r') cur += ch;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  const head = rows.shift();
  return rows.filter((r) => r.length >= head.length - 1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}
let OA = null;
async function ourAirports() {
  if (OA) return OA;
  const base = 'https://davidmegginson.github.io/ourairports-data/';
  const get = async (n) => { const f = path.join(CACHE, n); await download(base + n, f); return parseCSV(fs.readFileSync(f, 'utf8')); };
  const [airports, runways, navaids, freqs] = await Promise.all([get('airports.csv'), get('runways.csv'), get('navaids.csv'), get('airport-frequencies.csv')]);
  OA = { airports, runways, navaids, freqs };
  return OA;
}
const R_E = 6371008.8, D2R = Math.PI / 180;
const hav = (la1, lo1, la2, lo2) => { const a = Math.sin((la2 - la1) * D2R / 2) ** 2 + Math.cos(la1 * D2R) * Math.cos(la2 * D2R) * Math.sin((lo2 - lo1) * D2R / 2) ** 2; return 2 * R_E * Math.asin(Math.sqrt(a)); };
const brg = (la1, lo1, la2, lo2) => { const y = Math.sin((lo2 - lo1) * D2R) * Math.cos(la2 * D2R), x = Math.cos(la1 * D2R) * Math.sin(la2 * D2R) - Math.sin(la1 * D2R) * Math.cos(la2 * D2R) * Math.cos((lo2 - lo1) * D2R); return (Math.atan2(y, x) / D2R + 360) % 360; };

function airportsFor(lat, lon) {
  const inT = (la, lo) => la >= lat && la < lat + 1 && lo >= lon && lo < lon + 1;
  const MAGVAR = 5.5; // east, Turkey ~2026 (only used when a runway has no true heading / end coordinates)
  const out = [];
  for (const a of OA.airports) {
    if (!/^(large_airport|medium_airport|small_airport)$/.test(a.type)) continue;
    const la = +a.latitude_deg, lo = +a.longitude_deg;
    if (!inT(la, lo)) continue;
    const rws = [];
    for (const r of OA.runways) {
      if (r.airport_ident !== a.ident || r.closed === '1') continue;
      const lenFt = +r.length_ft || 0;
      if (lenFt < 1000) continue;
      if (/^H/i.test(r.le_ident)) continue; // helipads
      let rla, rlo, hdg, len = lenFt * 0.3048;
      const has = r.le_latitude_deg && r.he_latitude_deg;
      if (has) {
        const l1 = +r.le_latitude_deg, o1 = +r.le_longitude_deg, l2 = +r.he_latitude_deg, o2 = +r.he_longitude_deg;
        rla = (l1 + l2) / 2; rlo = (o1 + o2) / 2; hdg = brg(l1, o1, l2, o2);
        const dEnds = hav(l1, o1, l2, o2);
        if (dEnds > 200) len = Math.max(dEnds, Math.min(len, dEnds * 1.15));
      } else {
        rla = la; rlo = lo;
        const m = /^(\d\d?)/.exec(r.le_ident);
        hdg = r.le_heading_degT ? +r.le_heading_degT : m ? (+m[1] * 10 + MAGVAR) % 360 : 0;
      }
      const surf = (r.surface || '').toUpperCase();
      const surface = /ASP|ASPH|BIT|TAR|PEM/.test(surf) ? 'asphalt' : /CON|PEM/.test(surf) ? 'concrete' : /GRS|GRASS|TURF/.test(surf) ? 'grass'
        : /GRV|GRAVEL|DIRT|SAND|SOIL|CLA|EARTH/.test(surf) ? 'grass' : (lenFt > 4000 ? 'asphalt' : 'grass');
      const f = (v) => (v === '' ? null : +v);
      rws.push({ le: r.le_ident || '', he: r.he_ident || '', lat: +rla.toFixed(7), lon: +rlo.toFixed(7), hdg: +hdg.toFixed(2), len: Math.round(len), wid: Math.round(Math.max(15, (+r.width_ft || 75) * 0.3048)), surface, lighted: r.lighted === '1',
        leElev: f(r.le_elevation_ft), heElev: f(r.he_elevation_ft), leDisp: f(r.le_displaced_threshold_ft), heDisp: f(r.he_displaced_threshold_ft), exact: !!has });
    }
    // a runway without end coordinates is placed at the reference point: drop it when the others are located (LTAC 03C/21C)
    if (rws.some((r) => r.exact)) for (let i = rws.length - 1; i >= 0; i--) if (!rws[i].exact) rws.splice(i, 1);
    if (!rws.length) continue;
    const fr = OA.freqs.filter((q) => q.airport_ident === a.ident).map((q) => ({ type: q.type, desc: q.description, mhz: +q.frequency_mhz }));
    out.push({ ident: a.ident, name: a.name, type: a.type, lat: la, lon: lo, elevFt: +a.elevation_ft || 0, city: a.municipality, iata: a.iata_code, runways: rws, freqs: fr.slice(0, 12) });
  }
  const navs = [];
  for (const n of OA.navaids) {
    const la = +n.latitude_deg, lo = +n.longitude_deg;
    if (!inT(la, lo)) continue;
    const type = n.type === 'NDB' || n.type === 'NDB-DME' ? 'NDB' : n.type === 'VOR' ? 'VOR' : /VOR-DME|VORTAC/.test(n.type) ? 'VORDME' : n.type === 'DME' ? 'DME' : n.type === 'TACAN' ? 'DME' : null;
    if (!type) continue;
    const khz = +n.frequency_khz;
    navs.push({ type, id: n.ident, name: n.name, freq: type === 'NDB' ? khz : +(khz / 1000).toFixed(2), lat: la, lon: lo, elevFt: +n.elevation_ft || 0, airport: n.associated_airport || null });
  }
  return { airports: out, navaids: navs };
}

// ------------------------------------------------------------------ bake one tile
async function bakeTile(lat, lon) {
  const name = tileName(lat, lon), dir = path.join(OUT, name);
  if (!opt('--force') && fs.existsSync(path.join(dir, 'tile.json'))) { log(name, 'exists, skip (use --force)'); return; }
  const t0 = Date.now();
  fs.mkdirSync(dir, { recursive: true });
  // land cover -> 5 fraction planes at LN x LN: tree, built, crop, water, dry
  const wc = await worldCover(lat, lon);
  log(name, 'worldcover', wc ? `${(wc.bytes / 1e6).toFixed(1)} MB` : 'none (sea)');
  const P = [0, 1, 2, 3, 4].map(() => new Float32Array(LN * LN));
  if (wc) {
    const S = wc.S, cnt = new Float32Array(LN * LN), d = wc.data;
    for (let y = 0; y < S; y++) {
      const cy = Math.floor(y * LN / S);
      for (let x = 0; x < S; x++) {
        const c = d[y * S + x], k = cy * LN + Math.floor(x * LN / S);
        cnt[k]++;
        if (c === 10 || c === 95) P[0][k]++;
        else if (c === 50) P[1][k]++;
        else if (c === 40) P[2][k]++;
        else if (c === 80 || c === 0) P[3][k]++;
        else if (c === 20) P[4][k] += 0.7;
        else if (c === 60) P[4][k] += 1;
        else if (c === 30) P[4][k] += 0.3;
        else if (c === 90) { P[3][k] += 0.25; }
      }
    }
    for (let k = 0; k < LN * LN; k++) for (let p = 0; p < 5; p++) P[p][k] /= Math.max(1, cnt[k]);
  } else P[3].fill(1);
  const lcBytes = new Uint8Array(LN * LN * 5);
  for (let p = 0; p < 5; p++) for (let k = 0; k < LN * LN; k++) lcBytes[p * LN * LN + k] = Math.round(Math.min(1, P[p][k]) * 255);
  const frac = (p, la, lo) => {
    let fx = (lo - lon) * LN - 0.5, fy = (lat + 1 - la) * LN - 0.5;
    fx = Math.min(LN - 1.001, Math.max(0, fx)); fy = Math.min(LN - 1.001, Math.max(0, fy));
    const x = Math.floor(fx), y = Math.floor(fy), tx = fx - x, ty = fy - y, A = P[p], k = y * LN + x;
    return (A[k] * (1 - tx) + A[k + 1] * tx) * (1 - ty) + (A[k + LN] * (1 - tx) + A[k + LN + 1] * tx) * ty;
  };

  // elevation
  const sample = await demSampler(lat, lon);
  log(name, 'dem ready');
  const H = new Float32Array(GN * GN), water = new Uint8Array(GN * GN);
  for (let i = 0; i < GN; i++) {
    const la = lat + 1 - i / (GN - 1);
    for (let j = 0; j < GN; j++) {
      const lo = lon + j / (GN - 1);
      const wMin = Math.min(1, frac(0, la, lo) + frac(1, la, lo));
      let h = sample(la, lo, wMin);
      const wf = frac(3, la, lo);
      const k = i * GN + j;
      if (wf > 0.5) water[k] = h < 1.5 ? 1 : 2; // 1 sea, 2 lake
      H[k] = h;
    }
  }
  // sea: fake bathymetry from the distance to the nearest land sample (chamfer distance transform)
  const D = new Float32Array(GN * GN);
  for (let k = 0; k < GN * GN; k++) D[k] = water[k] === 1 ? 1e9 : 0;
  const cellM = 111320 / (GN - 1) * Math.cos((lat + 0.5) * D2R) * 0.5 + 111320 / (GN - 1) * 0.5;
  for (let i = 0; i < GN; i++) for (let j = 0; j < GN; j++) {
    const k = i * GN + j; if (!D[k]) continue;
    let v = D[k];
    if (j > 0) v = Math.min(v, D[k - 1] + 1);
    if (i > 0) { v = Math.min(v, D[k - GN] + 1); if (j > 0) v = Math.min(v, D[k - GN - 1] + 1.414); if (j < GN - 1) v = Math.min(v, D[k - GN + 1] + 1.414); }
    D[k] = v;
  }
  for (let i = GN - 1; i >= 0; i--) for (let j = GN - 1; j >= 0; j--) {
    const k = i * GN + j; if (!D[k]) continue;
    let v = D[k];
    if (j < GN - 1) v = Math.min(v, D[k + 1] + 1);
    if (i < GN - 1) { v = Math.min(v, D[k + GN] + 1); if (j < GN - 1) v = Math.min(v, D[k + GN + 1] + 1.414); if (j > 0) v = Math.min(v, D[k + GN - 1] + 1.414); }
    D[k] = v;
  }
  let hmin = 1e9, hmax = -1e9;
  for (let k = 0; k < GN * GN; k++) {
    let h = H[k];
    if (water[k] === 1) { const dm = Math.min(D[k], 4000) * cellM; h = -(1.5 + Math.min(70, dm * 0.035 + Math.sqrt(dm) * 0.25)); }
    else if (!water[k]) h = Math.max(h, 0.6);
    H[k] = h;
    if (h < hmin) hmin = h; if (h > hmax) hmax = h;
  }
  // encode: uint16 quantised, row-wise delta, deflate
  const q = new Uint16Array(GN * GN);
  for (let i = 0; i < GN; i++) {
    let prev = 0;
    for (let j = 0; j < GN; j++) {
      const v = Math.max(0, Math.min(65535, Math.round((H[i * GN + j] + H_OFF) * H_Q)));
      q[i * GN + j] = (v - prev) & 0xffff;
      prev = v;
    }
  }
  const elevGz = zlib.gzipSync(Buffer.from(q.buffer), { level: 9 });
  const lcGz = zlib.gzipSync(Buffer.from(lcBytes.buffer), { level: 9 });
  fs.writeFileSync(path.join(dir, 'elev.u16.gz'), elevGz);
  fs.writeFileSync(path.join(dir, 'landcover.u8.gz'), lcGz);
  await ourAirports();
  const apt = airportsFor(lat, lon);
  const meta = {
    version: VERSION, name, lat, lon, elev: { n: GN, file: 'elev.u16.gz', offset: H_OFF, scale: 1 / H_Q, encoding: 'uint16 row-delta, gzip', min: +hmin.toFixed(1), max: +hmax.toFixed(1) },
    landcover: { n: LN, file: 'landcover.u8.gz', planes: ['tree', 'built', 'crop', 'water', 'dry'], encoding: 'uint8 planar, gzip' },
    airports: apt.airports, navaids: apt.navaids,
    sources: ['Copernicus GLO-30 DEM (c) DLR e.V. 2010-2014 and (c) Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA',
      'ESA WorldCover 2021 v200 (c) ESA WorldCover project / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium, CC-BY 4.0',
      'OurAirports (public domain)'],
    baked: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(dir, 'tile.json'), JSON.stringify(meta));
  const size = elevGz.length + lcGz.length + JSON.stringify(meta).length;
  log(name, `done in ${((Date.now() - t0) / 1000).toFixed(1)} s: elev ${(elevGz.length / 1e6).toFixed(2)} MB, landcover ${(lcGz.length / 1e6).toFixed(2)} MB, total ${(size / 1e6).toFixed(2)} MB, h ${hmin.toFixed(0)}..${hmax.toFixed(0)} m, ${apt.airports.length} airports, ${apt.navaids.length} navaids`);
}

// ------------------------------------------------------------------ main
for (const t of tiles) await bakeTile(t.lat, t.lon);
// scenery index (what the runtime may load); --noindex: a driver script maintains index.json (parallel bakes)
if (opt('--noindex')) { if (!opt('--keep')) fs.rmSync(CACHE, { recursive: true, force: true }); process.exit(0); }
const all = fs.readdirSync(OUT).filter((n) => parseTile(n) && fs.existsSync(path.join(OUT, n, 'tile.json')));
let bytes = 0;
for (const n of all) for (const f of fs.readdirSync(path.join(OUT, n))) bytes += fs.statSync(path.join(OUT, n, f)).size;
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify({ version: VERSION, tiles: all.sort(), bytes }, null, 1));
log(`index: ${all.length} tiles, ${(bytes / 1e6).toFixed(1)} MB`);
if (!opt('--keep')) { fs.rmSync(CACHE, { recursive: true, force: true }); log('raw cache deleted'); }
