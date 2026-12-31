// OpenStreetMap layers for the installed earth tiles (docs/EARTH_WORLD.md, "OSM layers"):
//   node tools/earth/bake_osm.mjs [--pbf _earthcache/turkey.osm.pbf[,greece.osm.pbf…]] [--keep] [TILE ...]
// Several extracts (tiles on a border): what is in two of them is taken once.
// Reads a Geofabrik extract (download: https://download.geofabrik.de/europe/turkey-latest.osm.pbf) in two passes
// and writes per tile scenery/earth/<TILE>/osm.bin.gz (roads / rail / rivers / taxiways, buildings as oriented boxes
// + footprints for large irregular ones, aprons, points of interest) and folds OSM land use into landcover.u8.gz.
// The pbf is deleted afterwards unless --keep. Data © OpenStreetMap contributors, ODbL 1.0.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { blocks, decodeBlock, tagMap } from './pbf.mjs';
import { dressTile } from './greek.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..', '..');
const OUT = path.join(ROOT, 'scenery', 'earth');
const args = process.argv.slice(2);
const val = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const PBFS = (val('--pbf') || path.join(ROOT, '_earthcache', 'turkey.osm.pbf')).split(','), SEEN = PBFS.length > 1 ? { rel: new Set(), way: new Set(), poi: new Set() } : null;
const T0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - T0) / 1000).toFixed(1)}s]`, ...a);
const tileName = (lat, lon) => `${lat >= 0 ? 'N' : 'S'}${String(Math.abs(lat)).padStart(2, '0')}${lon >= 0 ? 'E' : 'W'}${String(Math.abs(lon)).padStart(3, '0')}`;
const parseTile = (s) => { const m = /^([NS])(\d\d)([EW])(\d\d\d)$/.exec(s); return m ? { lat: (m[1] === 'N' ? 1 : -1) * +m[2], lon: (m[3] === 'E' ? 1 : -1) * +m[4], name: s } : null; };

let TILES = args.map(parseTile).filter(Boolean);
if (!TILES.length) TILES = JSON.parse(fs.readFileSync(path.join(OUT, 'index.json'), 'utf8')).tiles.map(parseTile).filter(Boolean);
const TMAP = new Map(TILES.map((t) => [t.name, t]));
const LA0 = Math.min(...TILES.map((t) => t.lat)) - 0.02, LA1 = Math.max(...TILES.map((t) => t.lat)) + 1.02;
const LO0 = Math.min(...TILES.map((t) => t.lon)) - 0.02, LO1 = Math.max(...TILES.map((t) => t.lon)) + 1.02;
const M = 111194.9, DEG = Math.PI / 180;
const tileOf = (lat, lon) => TMAP.get(tileName(Math.floor(lat), Math.floor(lon)));

// ------------------------------------------------------------------ classification
// road / line classes (runtime: sim/world/earth/osm.js)
export const RC = { motorway: 1, trunk: 2, primary: 3, secondary: 4, tertiary: 5, residential: 6, service: 7, track: 8, rail: 10, tram: 11, river: 12, canal: 13, taxiway: 14, runway: 15 };
const HW = {
  motorway: [1, 11], motorway_link: [1, 7], trunk: [2, 10], trunk_link: [2, 7], primary: [3, 9], primary_link: [3, 7],
  secondary: [4, 8], secondary_link: [4, 6.5], tertiary: [5, 7], tertiary_link: [5, 6], residential: [6, 6], unclassified: [6, 5.5],
  living_street: [6, 5], road: [6, 5.5], service: [7, 4], track: [8, 3], pedestrian: [7, 6],
};
const num = (s) => { if (s == null) return NaN; const m = /-?\d+(\.\d+)?/.exec(String(s)); return m ? +m[0] : NaN; };

function lineClass(t) {
  if (t.area === 'yes') return null;
  if (t.highway && HW[t.highway]) {
    if (t.highway === 'service' && t.service && t.service !== 'driveway' && t.service !== 'alley') return null; // parking aisles etc.
    if (t.highway === 'service' && t.service === 'driveway') return null;
    const [c, w] = HW[t.highway];
    let wid = num(t.width);
    const lanes = num(t.lanes);
    if (!(wid > 2 && wid < 60)) wid = lanes > 0 ? Math.max(w * 0.6, lanes * 3.4 + (c <= 2 ? 2 : 1)) : w;
    return { c, w: wid, link: t.highway.endsWith('_link') };
  }
  if (t.railway === 'rail' || t.railway === 'narrow_gauge' || t.railway === 'light_rail' || t.railway === 'subway') {
    if (t.railway === 'subway' && t.tunnel !== 'no' && t.layer && +t.layer < 0) return null;
    if (t.service === 'yard' || t.service === 'siding' || t.service === 'spur') return { c: RC.rail, w: 4 };
    return { c: RC.rail, w: 5 };
  }
  if (t.railway === 'tram') return { c: RC.tram, w: 3.5 };
  if (t.waterway === 'river') return { c: RC.river, w: Math.min(120, num(t.width) || 20) };
  if (t.waterway === 'canal') return { c: RC.canal, w: Math.min(60, num(t.width) || 8) };
  if (t.waterway === 'stream' && t.tunnel !== 'culvert') return { c: RC.canal, w: 3 };
  if (t.aeroway === 'taxiway' || t.aeroway === 'taxilane') return { c: RC.taxiway, w: Math.min(40, num(t.width) || (t.aeroway === 'taxilane' ? 15 : 23)) };
  return null;
}

// area classes for the land-use raster (higher = drawn later when areas are equal) ; water always last
const AC = { farmland: 1, orchard: 2, vineyard: 2, meadow: 3, grass: 4, park: 5, cemetery: 5, residential: 6, commercial: 7, retail: 7, industrial: 8, construction: 8, quarry: 9, forest: 10, scrub: 11, beach: 12, rock: 13, airport: 14, water: 15 };
function areaClass(t) {
  if (t.natural === 'water' || t.waterway === 'riverbank' || t.landuse === 'reservoir' || t.landuse === 'basin' || t.water) return AC.water;
  if (t.natural === 'wood' || t.landuse === 'forest') return AC.forest;
  if (t.natural === 'scrub' || t.natural === 'heath') return AC.scrub;
  if (t.natural === 'beach' || t.natural === 'sand') return AC.beach;
  if (t.natural === 'bare_rock' || t.natural === 'scree' || t.natural === 'cliff') return AC.rock;
  if (t.natural === 'grassland') return AC.meadow;
  if (t.aeroway === 'aerodrome') return AC.airport;
  const lu = t.landuse;
  if (lu === 'farmland' || lu === 'farm' || lu === 'greenhouse_horticulture' || lu === 'plant_nursery' || lu === 'farmyard') return AC.farmland;
  if (lu === 'orchard') return AC.orchard;
  if (lu === 'vineyard') return AC.vineyard;
  if (lu === 'meadow') return AC.meadow;
  if (lu === 'grass' || lu === 'village_green' || lu === 'recreation_ground' || t.leisure === 'golf_course' || t.leisure === 'pitch') return AC.grass;
  if (t.leisure === 'park' || t.leisure === 'garden' || lu === 'cemetery' || t.amenity === 'grave_yard') return AC.park;
  if (lu === 'residential') return AC.residential;
  if (lu === 'commercial' || lu === 'retail') return AC.commercial;
  if (lu === 'industrial' || lu === 'railway' || lu === 'construction' || lu === 'brownfield' || lu === 'garages' || lu === 'military') return AC.industrial;
  if (lu === 'quarry' || lu === 'landfill') return AC.quarry;
  return 0;
}

// building kinds: 0 residential, 1 commercial/office, 2 industrial, 3 religious, 4 public, 5 airport, 6 small (shed/garage), 7 house
function buildingKind(t) {
  const b = t.building || t['building:part'] || '';
  if (t.aeroway === 'terminal' || t.aeroway === 'hangar' || b === 'terminal' || b === 'hangar' || t.aeroway === 'control_tower') return 5;
  if (b === 'mosque' || b === 'church' || b === 'cathedral' || b === 'chapel' || b === 'synagogue' || b === 'religious' || t.amenity === 'place_of_worship') return 3;
  if (b === 'industrial' || b === 'warehouse' || b === 'factory' || b === 'manufacture' || b === 'storage_tank' || b === 'silo' || b === 'farm_auxiliary' || b === 'barn') return 2;
  if (b === 'commercial' || b === 'office' || b === 'retail' || b === 'hotel' || b === 'supermarket' || b === 'mall') return 1;
  if (b === 'school' || b === 'university' || b === 'hospital' || b === 'public' || b === 'government' || b === 'civic' || b === 'stadium' || b === 'sports_hall' || b === 'train_station' || b === 'transportation' || b === 'college' || b === 'kindergarten') return 4;
  if (b === 'garage' || b === 'garages' || b === 'shed' || b === 'hut' || b === 'cabin' || b === 'kiosk' || b === 'roof' || b === 'carport' || b === 'service' || b === 'container') return 6;
  if (b === 'house' || b === 'detached' || b === 'semidetached_house' || b === 'terrace' || b === 'bungalow' || b === 'villa' || b === 'farm' || b === 'static_caravan') return 7;
  return 0;
}
// roof shape: 0 flat, 1 hipped, 2 gabled, 3 dome ; -1 unknown
const ROOF = { flat: 0, hipped: 1, pyramidal: 1, half_hipped: 1, gabled: 2, skillion: 0, dome: 3, onion: 3 };

// POI types (runtime osm.js)
const POI = { minaret: 1, tower: 2, lighthouse: 3, mast: 4, chimney: 5, stand: 6, windturbine: 7, crane: 8, dome: 9 };

// ------------------------------------------------------------------ pass 1: multipolygon relations of interest
const relWays = new Map(); // way id -> [{ rel, role }]
const rels = [];
async function pass1() {
  for (const PBF of PBFS) for await (const { data, progress } of blocks(PBF)) {
    decodeBlock(data, {
      relation(id, tags, members) {
        if (SEEN?.rel.has(id)) return;
        const t = tagMap(tags);
        if (t.type !== 'multipolygon' && t.type !== 'building') return;
        const ac = areaClass(t), bld = !!(t.building || t['building:part']), apron = t.aeroway === 'apron';
        if (!ac && !bld && !apron) return;
        SEEN?.rel.add(id);
        const r = { id, ac, bld, apron, t: bld ? t : null, ways: [] };
        for (const m of members()) if (m.type === 1 && (m.role === 'outer' || m.role === 'inner' || m.role === '')) {
          r.ways.push({ ref: m.ref, inner: m.role === 'inner' });
          if (!relWays.has(m.ref)) relWays.set(m.ref, []);
          relWays.get(m.ref).push(r);
        }
        rels.push(r);
      },
    });
    if (Math.random() < 0.01) process.stdout.write(`\r  pass 1 ${(progress * 100).toFixed(0)}%   `);
  }
  log(`pass 1: ${rels.length} multipolygons, ${relWays.size} member ways`);
}

// ------------------------------------------------------------------ pass 2: nodes in the box, ways
let NC = 0, nId = new Float64Array(1 << 23), nLat = new Int32Array(1 << 23), nLon = new Int32Array(1 << 23);
let sorted = true;
function addNode(id, lat, lon) {
  if (NC === nId.length) {
    const g = (A, T) => { const b = new T(A.length * 2); b.set(A); return b; };
    nId = g(nId, Float64Array); nLat = g(nLat, Int32Array); nLon = g(nLon, Int32Array);
  }
  if (NC && id < nId[NC - 1]) sorted = false;
  nId[NC] = id; nLat[NC] = Math.round(lat * 1e7); nLon[NC] = Math.round(lon * 1e7); NC++;
}
function findNode(id) {
  let lo = 0, hi = NC - 1;
  while (lo <= hi) { const m = (lo + hi) >> 1, v = nId[m]; if (v === id) return m; if (v < id) lo = m + 1; else hi = m - 1; }
  return -1;
}
// coordinates of a way: Float64Array [lat, lon, ...]; missing nodes split the way (array of parts)
function coords(refs) {
  const parts = [];
  let cur = [];
  for (const r of refs) {
    const k = findNode(r);
    if (k < 0) { if (cur.length >= 4) parts.push(cur); cur = []; continue; }
    cur.push(nLat[k] * 1e-7, nLon[k] * 1e-7);
  }
  if (cur.length >= 4) parts.push(cur);
  return parts;
}

const pois = [];       // { type, lat, lon, h }
const lines = [];      // { c, w, flags, layer, pts: [lat, lon, ...] }
const areas = [];      // { ac, rings: [[lat, lon, ...]], area }
const aprons = [];     // rings
const bld = [];        // building records (see addBuilding)
const memberCoords = new Map(); // way id -> coords (relation members)
let stat = { ways: 0, bldWays: 0 };

function poiOf(t) {
  if (t['tower:type'] === 'minaret' || t.man_made === 'minaret' || t.building === 'minaret') return POI.minaret;
  if (t.man_made === 'lighthouse') return POI.lighthouse;
  if (t.aeroway === 'parking_position') return POI.stand;
  if (t.man_made === 'tower' && (t['tower:type'] === 'communication' || t['tower:type'] === 'observation' || t['tower:type'] === 'bell_tower' || t['tower:type'] === 'clock' || !t['tower:type'])) return POI.tower;
  if (t.man_made === 'mast' || t.man_made === 'communications_tower') return POI.mast;
  if (t.man_made === 'chimney') return POI.chimney;
  if (t['generator:source'] === 'wind' || t['generator:method'] === 'wind_turbine') return POI.windturbine;
  return 0;
}

async function pass2() { for (const f of PBFS) { NC = 0; sorted = true; await readFile2(f); } assemble(); }
async function readFile2(PBF) { // (the ways of an extract only use its own nodes)
  let wayPhase = false;
  for await (const { data, progress } of blocks(PBF)) {
    decodeBlock(data, {
      node: wayPhase ? null : (id, lat, lon, tags) => {
        if (lat < LA0 || lat > LA1 || lon < LO0 || lon > LO1) return;
        addNode(id, lat, lon);
        if (tags) {
          const t = tagMap(tags), p = poiOf(t);
          if (p && !SEEN?.poi.has(id)) SEEN?.poi.add(id), pois.push({ type: p, lat, lon, h: num(t.height) || 0, name: t.name || '' });
        }
      },
      way(id, tagsFn, refsFn) {
        wayPhase = true;
        stat.ways++;
        const member = relWays.has(id);
        const tags = tagsFn();
        if (!tags.length && !member) return;
        const t = tagMap(tags);
        const lc = lineClass(t), ac = areaClass(t), isB = !!(t.building || t['building:part']) && t.building !== 'no', apron = t.aeroway === 'apron', poi = poiOf(t);
        if (!lc && !ac && !isB && !apron && !member && !poi) return;
        if (SEEN?.way.has(id)) return;
        const parts = coords(refsFn());
        if (!parts.length) return;
        SEEN?.way.add(id);
        if (member) memberCoords.set(id, parts.length === 1 ? parts[0] : null);
        const closed = parts.length === 1 && refsClosed(parts[0]);
        if (lc && t.tunnel !== 'yes' && t.tunnel !== 'building_passage' && t.covered !== 'yes' && !(t.location === 'underground')) {
          const layer = num(t.layer) || 0;
          const flags = (t.bridge && t.bridge !== 'no' ? 1 : 0) | (lc.link ? 2 : 0) | (t.oneway === 'yes' ? 4 : 0);
          for (const p of parts) lines.push({ c: lc.c, w: lc.w, flags, layer, pts: p, name: t.bridge && t.bridge !== 'no' ? (t['bridge:name'] || t.name || '') : '' });
        }
        if (!closed) return;
        const ring = parts[0];
        if (isB) { stat.bldWays++; addBuilding(ring, t); if (poi === POI.minaret) addPoi(ring, POI.minaret, t); return; }
        if (poi) addPoi(ring, poi, t);
        if (ac) areas.push({ ac, rings: [ring], area: ringArea(ring) });
        if (apron) aprons.push(ring);
      },
    });
    if (Math.random() < 0.01) process.stdout.write(`\r  pass 2 ${(progress * 100).toFixed(0)}%  nodes ${NC}  ways ${stat.ways}  bld ${stat.bldWays}   `);
  }
  log(`\npass 2: ${NC} nodes in box (sorted ${sorted}), ${lines.length} lines, ${areas.length} areas, ${bld.length} buildings, ${pois.length} pois, ${aprons.length} aprons`);
}
function assemble() { // multipolygons
  let nr = 0;
  for (const r of rels) {
    const outer = [], inner = [];
    let ok = true;
    for (const w of r.ways) { const c = memberCoords.get(w.ref); if (!c) { ok = false; break; } (w.inner ? inner : outer).push(c); }
    if (!ok || !outer.length) continue;
    const ro = joinRings(outer), ri = joinRings(inner);
    if (!ro.length) continue;
    nr++;
    if (r.bld) { for (const ring of ro) addBuilding(ring, r.t); continue; }
    if (r.apron) { aprons.push(...ro); continue; }
    const area = ro.reduce((s, q) => s + ringArea(q), 0) - ri.reduce((s, q) => s + ringArea(q), 0);
    areas.push({ ac: r.ac, rings: [...ro, ...ri], area });
  }
  log(`multipolygons assembled: ${nr}`);
}
const refsClosed = (p) => p.length >= 8 && Math.abs(p[0] - p[p.length - 2]) < 1e-9 && Math.abs(p[1] - p[p.length - 1]) < 1e-9;
function joinRings(ways) {
  const rings = [], open = [];
  for (const w of ways) (refsClosed(w) ? rings : open).push(w);
  const key = (a, b) => `${a.toFixed(7)},${b.toFixed(7)}`;
  while (open.length) {
    let cur = open.pop().slice();
    let grew = true;
    while (!refsClosed(cur) && grew) {
      grew = false;
      const ek = key(cur[cur.length - 2], cur[cur.length - 1]);
      for (let i = 0; i < open.length; i++) {
        const w = open[i], s = key(w[0], w[1]), e = key(w[w.length - 2], w[w.length - 1]);
        if (s === ek) { cur = cur.concat(w.slice(2)); open.splice(i, 1); grew = true; break; }
        if (e === ek) { const rv = []; for (let k = w.length - 2; k >= 0; k -= 2) rv.push(w[k], w[k + 1]); cur = cur.concat(rv.slice(2)); open.splice(i, 1); grew = true; break; }
      }
    }
    if (refsClosed(cur)) rings.push(cur);
  }
  return rings;
}
function ringArea(r) {
  const lat0 = r[0], k = Math.cos(lat0 * DEG) * M;
  let a = 0;
  for (let i = 0; i < r.length - 2; i += 2) a += (r[i + 1] * k) * (r[i + 2] * M) - (r[i + 3] * k) * (r[i] * M);
  return Math.abs(a / 2);
}
function addPoi(ring, type, t) {
  let la = 0, lo = 0; const n = ring.length / 2 - 1;
  for (let i = 0; i < n; i++) { la += ring[i * 2]; lo += ring[i * 2 + 1]; }
  pois.push({ type, lat: la / n, lon: lo / n, h: num(t.height) || 0, name: t.name || '' });
}

// building: local metres -> convex hull -> minimum-area oriented box
function addBuilding(ring, t) {
  const n = ring.length / 2 - 1;
  if (n < 3) return;
  const lat0 = ring[0], lon0 = ring[1], kx = Math.cos(lat0 * DEG) * M;
  const P = [];
  for (let i = 0; i < n; i++) P.push([(ring[i * 2 + 1] - lon0) * kx, (ring[i * 2] - lat0) * M]);
  let area = 0, cx = 0, cy = 0;
  for (let i = 0; i < n; i++) { const [x0, y0] = P[i], [x1, y1] = P[(i + 1) % n]; const c = x0 * y1 - x1 * y0; area += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c; }
  area /= 2;
  if (Math.abs(area) < 12) return; // sheds / mapping noise
  cx /= 6 * area; cy /= 6 * area; area = Math.abs(area);
  const H = hull(P);
  let best = null;
  for (let i = 0; i < H.length; i++) {
    const [x0, y0] = H[i], [x1, y1] = H[(i + 1) % H.length];
    const a = Math.atan2(y1 - y0, x1 - x0), c = Math.cos(a), s = Math.sin(a);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [x, y] of H) { const u = x * c + y * s, v = -x * s + y * c; if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v; }
    const A = (u1 - u0) * (v1 - v0);
    if (!best || A < best.A) best = { A, a, u0, u1, v0, v1 };
  }
  if (!best) return;
  const { a, u0, u1, v0, v1 } = best, c = Math.cos(a), s = Math.sin(a);
  const uc = (u0 + u1) / 2, vc = (v0 + v1) / 2;
  const ox = uc * c - vc * s, oy = uc * s + vc * c; // box centre
  const lat = lat0 + oy / M, lon = lon0 + ox / kx;
  if (!tileOf(lat, lon)) return;
  let w = u1 - u0, d = v1 - v0, ang = a; // w along angle a (east-north frame, counter-clockwise from east)
  const fill = area / Math.max(1, w * d);
  const kind = buildingKind(t);
  const lv = num(t['building:levels']), ht = num(t.height), mh = num(t.min_height), rl = num(t['roof:levels']);
  const rs = ROOF[t['roof:shape']] ?? -1;
  const rec = { lat, lon, w, d, ang, area, fill, kind, lv, ht, mh, rl, rs, name: t.name || '', ring: null, minaret: t['tower:type'] === 'minaret' || t.building === 'minaret' };
  // footprint kept for big irregular buildings (terminals, malls, stadiums, mosque complexes)
  if ((area > 1800 && fill < 0.8) || (kind === 5 && area > 600) || (area > 12000 && fill < 0.92)) rec.ring = ring;
  bld.push(rec);
}
function hull(P) {
  const p = P.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

// ------------------------------------------------------------------ land-use raster (per tile, 4096², class id)
const RS = 4096;
const rasters = new Map();
function rasterize(rings, ac) {
  // bounding box -> tiles
  let a0 = Infinity, a1 = -Infinity, o0 = Infinity, o1 = -Infinity;
  for (const r of rings) for (let i = 0; i < r.length; i += 2) { a0 = Math.min(a0, r[i]); a1 = Math.max(a1, r[i]); o0 = Math.min(o0, r[i + 1]); o1 = Math.max(o1, r[i + 1]); }
  for (let tl = Math.floor(a0); tl <= Math.floor(a1); tl++) for (let tn = Math.floor(o0); tn <= Math.floor(o1); tn++) {
    const T = TMAP.get(tileName(tl, tn));
    if (!T) continue;
    if (!rasters.has(T.name)) rasters.set(T.name, new Uint8Array(RS * RS));
    const R = rasters.get(T.name);
    const X = (lon) => (lon - T.lon) * RS, Y = (lat) => (T.lat + 1 - lat) * RS;
    const y0 = Math.max(0, Math.floor(Y(a1))), y1 = Math.min(RS - 1, Math.ceil(Y(a0)));
    const edges = [];
    for (const r of rings) for (let i = 0; i < r.length - 2; i += 2) edges.push([X(r[i + 1]), Y(r[i]), X(r[i + 3]), Y(r[i + 2])]);
    const xs = [];
    for (let y = y0; y <= y1; y++) {
      const sy = y + 0.5;
      xs.length = 0;
      for (const [xa, ya, xb, yb] of edges) if ((ya <= sy) !== (yb <= sy)) xs.push(xa + (sy - ya) / (yb - ya) * (xb - xa));
      if (xs.length < 2) continue;
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const s = Math.max(0, Math.ceil(xs[k] - 0.5)), e = Math.min(RS - 1, Math.floor(xs[k + 1] - 0.5));
        R.fill(ac, y * RS + s, y * RS + e + 1);
      }
    }
  }
}

// ------------------------------------------------------------------ output
class W {
  constructor() { this.b = Buffer.alloc(1 << 20); this.p = 0; }
  need(n) { if (this.p + n > this.b.length) { const nb = Buffer.alloc(Math.max(this.b.length * 2, this.p + n)); this.b.copy(nb); this.b = nb; } }
  u8(v) { this.need(1); this.b[this.p++] = v; }
  u16(v) { this.need(2); this.b.writeUInt16LE(Math.max(0, Math.min(65535, Math.round(v))), this.p); this.p += 2; }
  i16(v) { this.need(2); this.b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v))), this.p); this.p += 2; }
  u32(v) { this.need(4); this.b.writeUInt32LE(v >>> 0, this.p); this.p += 4; }
  str(s) { const b = Buffer.from(s.slice(0, 60), 'utf8'); this.u8(b.length); this.need(b.length); b.copy(this.b, this.p); this.p += b.length; }
  out() { return this.b.subarray(0, this.p); }
}
const hash = (a, b) => { let h = Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

// the WorldCover planes are kept in _earthcache/lc/ while baking, so re-running the OSM bake never folds twice
function readLand(T) {
  const f = path.join(OUT, T.name, 'landcover.u8.gz'), bk = path.join(ROOT, '_earthcache', 'lc', T.name + '.gz');
  if (!fs.existsSync(bk)) { fs.mkdirSync(path.dirname(bk), { recursive: true }); fs.copyFileSync(f, bk); }
  return new Uint8Array(zlib.gunzipSync(fs.readFileSync(bk)));
}

// fold OSM land use into the WorldCover fraction planes (tree, built, crop, water, dry), 2048² cells
function foldLand(T, R, L) {
  const LN = 2048, P = LN * LN;
  // a water area cut open by the edge of the extract can fill the whole tile: ignore OSM water when it covers far more
  // than WorldCover does
  let osmWet = 0, wcWet = 0;
  for (let k = 0; k < R.length; k += 7) if (R[k] === AC.water) osmWet++;
  for (let k = 0; k < P; k += 7) if (L[3 * P + k] > 127) wcWet++;
  const flooded = osmWet / (R.length / 7) > wcWet / (P / 7) + 0.25;
  if (flooded) console.log(`\n${T.name}: OSM water ignored (unclosed area)`);
  // same for forest / residential areas
  const share = (c) => { let n = 0; for (let k = 0; k < R.length; k += 7) if (R[k] === c) n++; return n / (R.length / 7); };
  const mean = (p) => { let v = 0; for (let k = 0; k < P; k += 7) v += L[p * P + k]; return v / (P / 7) / 255; };
  const noForest = share(AC.forest) > mean(0) + 0.35, noResid = share(AC.residential) > mean(1) + 0.3;
  if (noForest || noResid) console.log(`\n${T.name}: OSM ${noForest ? 'forest' : 'residential'} ignored (unclosed area)`);
  const cnt = new Uint8Array(16);
  for (let y = 0; y < LN; y++) for (let x = 0; x < LN; x++) {
    cnt.fill(0);
    let any = 0;
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) { const c = R[(y * 2 + dy) * RS + x * 2 + dx]; if (c) { cnt[c]++; any++; } }
    if (!any) continue;
    const k = y * LN + x;
    const f = (c) => cnt[c] / 4;
    const tree = L[k], built = L[P + k], crop = L[2 * P + k], water = L[3 * P + k], dry = L[4 * P + k];
    let nt = tree, nb = built, nc = crop, nw = water, nd = dry;
    const fo = noForest ? 0 : f(AC.forest), ff = f(AC.farmland) + f(AC.meadow) * 0.5, fr = f(AC.orchard), fres = noResid ? 0 : f(AC.residential), fcom = f(AC.commercial), find = f(AC.industrial), fw = flooded ? 0 : f(AC.water);
    const fpark = f(AC.park) + f(AC.grass), fsc = f(AC.scrub), frock = f(AC.rock) + f(AC.quarry) * 0.7, fapt = f(AC.airport);
    if (fo) { nt = Math.max(nt, fo * 235); nc *= 1 - fo * 0.8; nd *= 1 - fo * 0.6; }
    if (fr) { nt = Math.max(nt, fr * 120); nc = Math.max(nc, fr * 150); }
    if (ff) { nc = Math.max(nc, ff * 225); nd *= 1 - ff * 0.6; nt *= 1 - ff * 0.4; }
    if (fres) nb = Math.max(nb, fres * 150);
    if (fcom) nb = Math.max(nb, fcom * 190);
    if (find) nb = Math.max(nb, find * 200);
    if (fpark) { nb *= 1 - fpark * 0.75; nt = Math.max(nt, fpark * 70); }
    if (fsc) nd = Math.max(nd, fsc * 160);
    if (frock) nd = Math.max(nd, frock * 230);
    if (fapt) nb *= 1 - fapt * 0.8;
    if (fw) nw = Math.max(nw, fw * 255);
    L[k] = nt; L[P + k] = nb; L[2 * P + k] = nc; L[3 * P + k] = nw; L[4 * P + k] = nd;
  }
}

// building height (m) / roof for records without tags, from size, kind, land use and the WorldCover built density
function finishBuilding(b, dens, lu) {
  const r1 = hash(Math.round(b.lat * 1e6), Math.round(b.lon * 1e6)), r2 = hash(Math.round(b.lon * 1e6), 7), r3 = hash(Math.round(b.lat * 3e5), 13);
  let h = b.ht;
  if (!(h > 2)) {
    let lv = b.lv;
    if (!(lv > 0)) {
      const A = b.area;
      if (b.kind === 6) lv = 1;
      else if (b.kind === 7) lv = A > 160 && r1 > 0.5 ? 2 : r1 > 0.35 ? 2 : 1;
      else if (b.kind === 2) lv = 0;
      else if (b.kind === 3) lv = 0;
      else if (b.kind === 5) lv = 0;
      else if (A < 50) lv = 1;
      else if (A < 110) lv = dens > 0.6 ? 2 + Math.floor(r1 * 3) : 1 + Math.floor(r1 * 2);
      else if (A < 900) lv = dens > 0.7 ? 4 + Math.floor(r1 * 4) : dens > 0.45 ? 3 + Math.floor(r1 * 3) : 2 + Math.floor(r1 * 2);
      else lv = lu === AC.industrial ? 0 : dens > 0.6 ? 5 + Math.floor(r1 * 5) : 3 + Math.floor(r1 * 3);
      if (lu === AC.industrial && b.area > 300 && b.kind === 0) lv = 0;
    }
    if (lv > 0) h = lv * 3.0 + 1.0;
    else h = b.kind === 3 ? Math.min(28, 8 + Math.sqrt(b.area) * 0.35) : b.kind === 5 ? 18 : Math.min(16, 7 + Math.sqrt(b.area) * 0.12 + r1 * 3);
  }
  h = Math.max(2.5, Math.min(330, h));
  // roof: 0 flat, 1 hipped, 2 gabled, 3 dome
  let roof = b.rs;
  if (roof < 0) {
    if (b.kind === 3 && b.area > 150) roof = 3;
    else if (b.kind === 2 || b.kind === 5 || b.kind === 1 || b.area > 900 || h > 30) roof = 0;
    else if (b.kind === 7 || b.kind === 6) roof = r2 < 0.75 ? (b.w / b.d > 1.6 || b.d / b.w > 1.6 ? 2 : 1) : 0;
    else roof = r2 < 0.62 ? 1 : 0;
  }
  // palette: walls (0..7) / roof colour (0..3)
  const wall = b.kind === 2 ? 6 + (r3 > 0.5 ? 1 : 0) : b.kind === 1 && h > 25 ? 5 : Math.floor(r3 * 5);
  const rc = roof === 0 ? (r2 > 0.85 ? 3 : 2) : roof === 3 ? 1 : r3 < 0.85 ? 0 : 1; // 0 terracotta, 1 grey-lead, 2 flat light, 3 flat dark
  return { h, roof, wall, rc };
}

function writeTile(T, data) {
  const w = new W();
  w.u32(0x4d534f54); w.u16(1); // 'TOSM' v1
  // lines
  const L = data.lines;
  w.u32(L.length);
  for (const l of L) {
    w.u8(l.c); w.u8(l.flags); w.u8(Math.min(255, Math.round(l.w * 4))); w.u8((l.layer + 8) & 15); w.u16(l.n); w.str(l.name || '');
    for (let i = 0; i < l.n; i++) { w.u16(l.u[i]); w.u16(l.v[i]); }
  }
  // buildings: 64x64 cells, records sorted by cell
  const B = data.blds;
  const CN = 64;
  B.sort((a, b) => a.cell - b.cell);
  w.u32(B.length);
  const off = new Uint32Array(CN * CN + 1);
  for (const b of B) off[b.cell + 1]++;
  for (let i = 0; i < CN * CN; i++) off[i + 1] += off[i];
  for (let i = 0; i <= CN * CN; i++) w.u32(off[i]);
  for (const b of B) {
    w.u16(b.u); w.u16(b.v); w.u16(b.w * 10); w.u16(b.d * 10); w.u8(Math.round(((b.ang % Math.PI) + Math.PI) % Math.PI / Math.PI * 256) & 255);
    w.u8(b.h <= 100 ? Math.round(b.h * 2) : Math.min(255, 200 + Math.round((b.h - 100) / 4)));
    w.u8((b.roof & 3) | ((b.rc & 3) << 2) | ((b.gen ? 1 : 0) << 4) | ((b.poly ? 1 : 0) << 5));
    w.u8((b.wall & 7) | ((b.kind & 7) << 3) | ((b.minh > 0 ? 1 : 0) << 6));
  }
  // footprints (index into building array, ring in tile units)
  const PL = B.map((b, i) => [i, b]).filter(([, b]) => b.poly);
  w.u32(PL.length);
  for (const [i, b] of PL) { w.u32(i); w.u16(b.poly.length / 2); for (let k = 0; k < b.poly.length; k++) w.u16(b.poly[k]); }
  // aprons
  w.u32(data.aprons.length);
  for (const r of data.aprons) { w.u16(r.length / 2); for (const v of r) w.u16(v); }
  // pois
  w.u32(data.pois.length);
  for (const p of data.pois) { w.u8(p.type); w.u16(p.u); w.u16(p.v); w.u16(p.h * 10); w.str(p.name || ''); }
  const gz = zlib.gzipSync(w.out(), { level: 9 });
  fs.writeFileSync(path.join(OUT, T.name, 'osm.bin.gz'), gz);
  return gz.length;
}

// clip a polyline (lat/lon pairs) to a tile and to 1/16° cells; returns parts in tile units
function clipLine(pts, T) {
  const U = (lon) => (lon - T.lon) * 65536, V = (lat) => (T.lat + 1 - lat) * 65536;
  const out = [];
  let cur = null, curCell = -1;
  const cellOf = (u, v) => (u < 0 || v < 0 || u >= 65536 || v >= 65536) ? -1 : (Math.floor(v / 4096) * 16 + Math.floor(u / 4096));
  for (let i = 0; i < pts.length; i += 2) {
    const u = U(pts[i + 1]), v = V(pts[i]);
    const c = cellOf(u, v);
    if (i > 0 && c !== curCell) {
      // split at the crossing: interpolate the boundary point (approx: midpoint refinement)
      const pu = U(pts[i - 1]), pv = V(pts[i - 2]);
      let a = 0, b = 1;
      for (let it = 0; it < 14; it++) { const m = (a + b) / 2; if (cellOf(pu + (u - pu) * m, pv + (v - pv) * m) === curCell) a = m; else b = m; }
      const mu = pu + (u - pu) * a, mv = pv + (v - pv) * a, nu = pu + (u - pu) * b, nv = pv + (v - pv) * b;
      if (cur) { cur.u.push(mu); cur.v.push(mv); if (cur.u.length >= 2) out.push(cur); }
      cur = c >= 0 ? { u: [nu], v: [nv] } : null;
      curCell = c;
    }
    if (i === 0) { curCell = c; cur = c >= 0 ? { u: [], v: [] } : null; }
    if (cur) { cur.u.push(u); cur.v.push(v); }
  }
  if (cur && cur.u.length >= 2) out.push(cur);
  return out;
}

// ------------------------------------------------------------------ main
for (const PBF of PBFS) if (!fs.existsSync(PBF)) { console.error('missing ' + PBF + ' (download https://download.geofabrik.de/europe/turkey-latest.osm.pbf)'); process.exit(1); }
log('tiles', TILES.map((t) => t.name).join(' '));
await pass1();
await pass2();
nId = null;
// areas: big first, small on top, water last
areas.sort((a, b) => (a.ac === AC.water) - (b.ac === AC.water) || b.area - a.area);
let na = 0;
for (const a of areas) { rasterize(a.rings, a.ac); if (++na % 20000 === 0) process.stdout.write(`\r  raster ${na}/${areas.length}  `); }
log(`rasterized ${areas.length} areas`);

const per = new Map(TILES.map((t) => [t.name, { lines: [], blds: [], aprons: [], pois: [] }]));
// airport features (tile.json osmAirports): aprons, taxiway centre lines, stands, for physics / flattening / starts
const apts = [];
for (const T of TILES) {
  const meta = JSON.parse(fs.readFileSync(path.join(OUT, T.name, 'tile.json'), 'utf8'));
  for (const A of meta.airports || []) apts.push({ A, T, R: A.type === 'large_airport' ? 5500 : A.type === 'medium_airport' ? 3200 : 1200, d: { aprons: [], taxiways: [], stands: [] } });
}
const aptOf = (lat, lon) => {
  let best = null, bd = Infinity;
  for (const a of apts) { const d = Math.hypot((lat - a.A.lat) * M, (lon - a.A.lon) * M * Math.cos(lat * DEG)); if (d < a.R && d < bd) { bd = d; best = a; } }
  return best;
};
const r6 = (v) => Math.round(v * 1e6) / 1e6;
for (const r of aprons) { const a = aptOf(r[0], r[1]); if (a) a.d.aprons.push(r.map(r6)); }
for (const l of lines) if (l.c === RC.taxiway) { const a = aptOf(l.pts[0], l.pts[1]); if (a) a.d.taxiways.push({ w: l.w, pts: l.pts.map(r6) }); }
for (const p of pois) if (p.type === POI.stand) { const a = aptOf(p.lat, p.lon); if (a) a.d.stands.push([r6(p.lat), r6(p.lon), p.name]); }
for (const a of apts) if (a.d.aprons.length || a.d.taxiways.length) log(`  ${a.A.ident}: ${a.d.aprons.length} aprons, ${a.d.taxiways.length} taxiways, ${a.d.stands.length} stands`);
for (const l of lines) {
  const bridge = l.flags & 1;
  let a0 = Infinity, a1 = -Infinity, o0 = Infinity, o1 = -Infinity;
  for (let i = 0; i < l.pts.length; i += 2) { a0 = Math.min(a0, l.pts[i]); a1 = Math.max(a1, l.pts[i]); o0 = Math.min(o0, l.pts[i + 1]); o1 = Math.max(o1, l.pts[i + 1]); }
  for (let tl = Math.floor(a0); tl <= Math.floor(a1); tl++) for (let tn = Math.floor(o0); tn <= Math.floor(o1); tn++) {
    const T = TMAP.get(tileName(tl, tn));
    if (!T) continue;
    if (bridge) {
      // bridges stay whole (deck profile from both ends); assigned to the tile of their midpoint
      const mi = (l.pts.length / 4 | 0) * 2;
      if (tileOf(l.pts[mi], l.pts[mi + 1]) !== T) continue;
      const u = [], v = [];
      for (let i = 0; i < l.pts.length; i += 2) { u.push((l.pts[i + 1] - T.lon) * 65536); v.push((T.lat + 1 - l.pts[i]) * 65536); }
      per.get(T.name).lines.push({ ...l, u, v, n: u.length });
      continue;
    }
    for (const p of clipLine(l.pts, T)) per.get(T.name).lines.push({ ...l, u: p.u, v: p.v, n: p.u.length });
  }
}
for (const r of aprons) {
  const T = tileOf(r[0], r[1]);
  if (!T) continue;
  const o = [];
  for (let i = 0; i < r.length - 2; i += 2) o.push((r[i + 1] - T.lon) * 65536, (T.lat + 1 - r[i]) * 65536);
  per.get(T.name).aprons.push(o);
}
for (const p of pois) { const T = tileOf(p.lat, p.lon); if (T) per.get(T.name).pois.push({ ...p, u: (p.lon - T.lon) * 65536, v: (T.lat + 1 - p.lat) * 65536 }); }

let total = 0;
const sizes = {};
for (const T of TILES) {
  const D = per.get(T.name);
  const R = rasters.get(T.name) || new Uint8Array(RS * RS);
  const L = readLand(T);
  foldLand(T, R, L);
  const LN = 2048, P = LN * LN;
  // buildings of this tile
  const occ = new Uint8Array(LN * LN); // OSM building count per land-cover cell (saturating)
  for (const b of bld) {
    if (tileOf(b.lat, b.lon) !== T) continue;
    const u = (b.lon - T.lon) * 65536, v = (T.lat + 1 - b.lat) * 65536;
    const ci = Math.min(LN - 1, v / 32 | 0) * LN + Math.min(LN - 1, u / 32 | 0);
    if (occ[ci] < 255) occ[ci]++;
    const dens = L[P + ci] / 255, lu = R[Math.min(RS - 1, v / 16 | 0) * RS + Math.min(RS - 1, u / 16 | 0)];
    const f = finishBuilding(b, dens, lu);
    let poly = null;
    if (b.ring) { poly = []; for (let i = 0; i < b.ring.length - 2; i += 2) poly.push((b.ring[i + 1] - T.lon) * 65536, (T.lat + 1 - b.ring[i]) * 65536); }
    D.blds.push({ u, v, w: Math.min(6000, b.w), d: Math.min(6000, b.d), ang: b.ang, h: f.h, roof: f.roof, rc: f.rc, wall: f.wall, kind: b.kind, minh: b.mh || 0, gen: false, poly, cell: Math.min(63, v / 1024 | 0) * 64 + Math.min(63, u / 1024 | 0) });
  }
  const nOsm = D.blds.length;
  // generic fill: dense built-up cells (WorldCover + OSM land use) without any OSM building nearby
  // road segment grid for orientation and clearance (64 m buckets of road segments, tile units)
  const seg = new Map();
  for (const l of D.lines) {
    if (l.c > 8) continue;
    for (let i = 0; i + 1 < l.n; i++) {
      const k = (Math.floor(l.v[i] / 1024) * 64 + Math.floor(l.u[i] / 1024));
      if (!seg.has(k)) seg.set(k, []);
      seg.get(k).push([l.u[i], l.v[i], l.u[i + 1], l.v[i + 1], l.w]);
    }
  }
  const mx = Math.cos((T.lat + 0.5) * DEG) * M / 65536, mz = M / 65536; // metres per tile unit
  let gen = 0;
  for (let y = 1; y < LN - 1; y++) for (let x = 1; x < LN - 1; x++) {
    const k = y * LN + x;
    const bf = L[P + k] / 255;
    if (bf < 0.42 || L[3 * P + k] > 60) continue;
    let near = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) near += occ[k + dy * LN + dx];
    if (near > 0) continue;
    const lu = R[y * 2 * RS + x * 2];
    if (lu === AC.airport || lu === AC.park || lu === AC.water || lu === AC.grass || lu === AC.forest) continue;
    // nearest road segment within ~120 m
    const cu = (x + 0.5) * 32, cv = (y + 0.5) * 32;
    let bd = Infinity, bs = null;
    const ck = Math.floor(cv / 1024) * 64 + Math.floor(cu / 1024);
    for (const dk of [0, -1, 1, -64, 64, -65, -63, 63, 65]) {
      const arr = seg.get(ck + dk); if (!arr) continue;
      for (const s of arr) {
        const ax = s[0] * mx, az = s[1] * mz, bx = s[2] * mx, bz = s[3] * mz, px = cu * mx, pz = cv * mz;
        const ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez || 1;
        const t = Math.max(0, Math.min(1, ((px - ax) * ex + (pz - az) * ez) / l2));
        const dd = Math.hypot(px - ax - ex * t, pz - az - ez * t);
        if (dd < bd) { bd = dd; bs = s; }
      }
    }
    if (bd > 140) continue;
    const ang = bs ? Math.atan2(-(bs[3] - bs[1]) * mz, (bs[2] - bs[0]) * mx) : 0;
    // cell 54 x 41 m: 2-4 buildings on a local grid aligned to the road, clear of all nearby road ribbons
    const cw = 32 * mx, ch = 32 * mz;
    const nB = bf > 0.75 ? 4 : bf > 0.55 ? 3 : 2;
    for (let q = 0; q < nB; q++) {
      const rx = hash(x * 4 + q, y), ry = hash(y * 4 + q, x + 11), rz = hash(x + q * 7, y * 3 + 5);
      const px = (x + 0.15 + rx * 0.7) * 32, pz = (y + 0.15 + ry * 0.7) * 32;
      let clear = true;
      for (const dk of [0, -1, 1, -64, 64]) {
        const arr = seg.get(ck + dk); if (!arr || !clear) continue;
        for (const s of arr) {
          const ax = s[0] * mx, az = s[1] * mz, bx = s[2] * mx, bz = s[3] * mz, ppx = px * mx, ppz = pz * mz;
          const ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez || 1;
          const t = Math.max(0, Math.min(1, ((ppx - ax) * ex + (ppz - az) * ez) / l2));
          if (Math.hypot(ppx - ax - ex * t, ppz - az - ez * t) < s[4] / 2 + 9) { clear = false; break; }
        }
      }
      if (!clear) continue;
      const big = bf > 0.65;
      const w = big ? 12 + rz * 14 : 8 + rz * 8, d = big ? 10 + rx * 8 : 7 + ry * 5;
      const fb = finishBuilding({ lat: T.lat + 1 - pz / 65536, lon: T.lon + px / 65536, w, d, area: w * d, kind: big ? 0 : 7, lv: NaN, ht: NaN, rs: -1 }, bf, lu);
      D.blds.push({ u: px, v: pz, w, d, ang: ang + (rz > 0.85 ? Math.PI / 2 : 0), h: fb.h, roof: fb.roof, rc: fb.rc, wall: fb.wall, kind: big ? 0 : 7, minh: 0, gen: true, poly: null, cell: Math.min(63, pz / 1024 | 0) * 64 + Math.min(63, px / 1024 | 0) });
      gen++;
    }
  }
  // write land cover back
  fs.writeFileSync(path.join(OUT, T.name, 'landcover.u8.gz'), zlib.gzipSync(Buffer.from(L.buffer, L.byteOffset, L.length), { level: 9 }));
  const sz = writeTile(T, D);
  total += sz;
  sizes[T.name] = sz;
  const tj = path.join(OUT, T.name, 'tile.json'), meta = JSON.parse(fs.readFileSync(tj, 'utf8'));
  meta.osm = { file: 'osm.bin.gz', version: 1, lines: D.lines.length, buildings: D.blds.length, osmBuildings: nOsm, generic: gen, aprons: D.aprons.length, pois: D.pois.length, bytes: sz, date: new Date().toISOString().slice(0, 10) };
  meta.osmAirports = {};
  for (const a of apts) if (a.T === T && (a.d.aprons.length || a.d.taxiways.length)) meta.osmAirports[a.A.ident] = a.d;
  meta.sources = Object.assign(meta.sources || {}, { osm: '© OpenStreetMap contributors, ODbL 1.0 (Geofabrik extract)' });
  fs.writeFileSync(tj, JSON.stringify(meta));
  { const s = dressTile(T.name); if (s) log(s); } // the houses of Greece
  log(`${T.name}: ${D.lines.length} lines, ${nOsm} OSM + ${gen} generic buildings, ${D.aprons.length} aprons, ${D.pois.length} pois -> ${(sz / 1048576).toFixed(2)} MB`);
}
log(`done: ${(total / 1048576).toFixed(1)} MB OSM layers`);
if (!args.includes('--keep')) for (const PBF of PBFS) { fs.unlinkSync(PBF); log('deleted ' + PBF); }
