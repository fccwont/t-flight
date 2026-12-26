// Detailed airport layouts from OpenStreetMap (Overpass API) for the earth world's airport generator
// (sim/world/earth/aptgen.js; docs/EARTH_WORLD.md "Airport generator"):
//   node tools/earth/bake_airports.mjs [ICAO ...] [--date ICAO=YYYY-MM-DD ...] [--force]
// For each airport in the installed tiles (or the listed ones): the aerodrome boundary, runways (centre lines +
// width + displaced-threshold parts), taxiways / taxilanes (centre line + width), aprons, stands, holding positions,
// buildings (terminal / hangar / tower / other with height / levels), jet bridges, car parks, fences, grass areas and
// service roads inside the boundary -> scenery/earth/airports/<ICAO>.json.gz + scenery/earth/airports/index.json.
// LTBA defaults to the 2018 OSM state (Overpass attic query): the 17/35 runways were removed after the 2019 closure,
// but the 2017 photo layer and the user's reference show the working airport.
// Data © OpenStreetMap contributors, ODbL 1.0.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..', '..');
const OUT = path.join(ROOT, 'scenery', 'earth', 'airports');
const args = process.argv.slice(2);
const DATES = { LTBA: '2018-10-01' };
for (let i = 0; i < args.length; i++) if (args[i] === '--date') { const [k, v] = args[i + 1].split('='); DATES[k] = v; }
const FORCE = args.includes('--force');
const ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const T0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - T0) / 1000).toFixed(1)}s]`, ...a);

async function overpass(q) {
  let wait = 8000;
  for (let attempt = 0; attempt < 14; attempt++) {
    const url = ENDPOINTS[attempt % ENDPOINTS.length];
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'User-Agent': 'T-Engine-earth-baker/1.0 (offline flight sim scenery bake)', 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(q) });
      const txt = await r.text();
      if (r.ok && txt.trimStart().startsWith('{')) return JSON.parse(txt);
      log(`  overpass ${url.split('/')[2]} ${r.status}: ${txt.slice(0, 60).replace(/\s+/g, ' ')}`);
    } catch (e) { log(`  overpass ${url.split('/')[2]} error ${e.message}`); }
    await sleep(wait); wait = Math.min(60000, wait * 1.5);
  }
  throw new Error('overpass failed');
}

// airports of the installed tiles
const tiles = JSON.parse(fs.readFileSync(path.join(ROOT, 'scenery', 'earth', 'index.json'), 'utf8')).tiles;
const all = [];
for (const t of tiles) { const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'scenery', 'earth', t, 'tile.json'), 'utf8')); for (const a of m.airports || []) all.push({ ...a, tile: t }); }
const want = args.filter((a) => /^[A-Z]{4}$/.test(a));
// airports outside the installed tiles (prepared ahead of the terrain bake): position / type from OurAirports
const missing = want.filter((id) => !all.some((a) => a.ident === id));
if (missing.length) {
  const csv = await (await fetch('https://davidmegginson.github.io/ourairports-data/airports.csv')).text();
  for (const line of csv.split('\n')) {
    const c = line.match(/("([^"]|"")*"|[^,]*)(,|$)/g).map((s) => s.replace(/,$/, '').replace(/^"|"$/g, ''));
    if (missing.includes(c[1])) all.push({ ident: c[1], type: c[2], name: c[3], lat: +c[4], lon: +c[5], elevFt: +c[6], tile: null });
  }
}
const list = want.length ? all.filter((a) => want.includes(a.ident)) : all;
fs.mkdirSync(OUT, { recursive: true });

const num = (s) => { if (s == null) return NaN; const m = /-?\d+(\.\d+)?/.exec(String(s)); return m ? +m[0] : NaN; };
const r7 = (v) => Math.round(v * 1e7) / 1e7;
const flat = (geom) => { const o = []; for (const g of geom) if (g) o.push(r7(g.lat), r7(g.lon)); return o; };
const closed = (p) => p.length >= 8 && p[0] === p[p.length - 2] && p[1] === p[p.length - 1];
// ring assembly for relations (outer / inner way pieces)
function joinRings(parts) {
  const rings = [], open = parts.filter((p) => p.length >= 4).map((p) => p.slice());
  for (let i = open.length - 1; i >= 0; i--) if (closed(open[i])) rings.push(open.splice(i, 1)[0]);
  while (open.length) {
    let cur = open.shift(), guard = 0;
    while (!closed(cur) && guard++ < 1000) {
      const ex = cur[cur.length - 2], ey = cur[cur.length - 1];
      const k = open.findIndex((p) => (p[0] === ex && p[1] === ey) || (p[p.length - 2] === ex && p[p.length - 1] === ey));
      if (k < 0) break;
      let p = open.splice(k, 1)[0];
      if (!(p[0] === ex && p[1] === ey)) { const q = []; for (let i = p.length - 2; i >= 0; i -= 2) q.push(p[i], p[i + 1]); p = q; }
      cur = cur.concat(p.slice(2));
    }
    if (closed(cur)) rings.push(cur);
  }
  return rings;
}
function polysOf(e) {
  // -> [{ outer, inners }]
  if (e.type === 'way') return e.geometry && closed(flat(e.geometry)) ? [{ outer: flat(e.geometry), inners: [] }] : [];
  if (e.type !== 'relation' || !e.members) return [];
  const outer = joinRings(e.members.filter((m) => m.type === 'way' && m.geometry && m.role !== 'inner').map((m) => flat(m.geometry)));
  const inner = joinRings(e.members.filter((m) => m.type === 'way' && m.geometry && m.role === 'inner').map((m) => flat(m.geometry)));
  return outer.map((o) => ({ outer: o, inners: inner.filter((r) => pip(o, r[0], r[1])) }));
}
function pip(r, la, lo) {
  let c = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const yi = r[i], xi = r[i + 1], yj = r[j], xj = r[j + 1];
    if ((yi > la) !== (yj > la) && lo < (xj - xi) * (la - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}
const centroid = (r) => { let a = 0, b = 0, n = 0; for (let i = 0; i < r.length - 2; i += 2) { a += r[i]; b += r[i + 1]; n++; } return [a / n, b / n]; };

for (const A of list) {
  const file = path.join(OUT, A.ident + '.json.gz');
  if (fs.existsSync(file) && !FORCE) { log(`${A.ident}: exists`); continue; }
  const date = DATES[A.ident] ? `[date:"${DATES[A.ident]}T00:00:00Z"]` : '';
  log(`${A.ident} ${A.name}${date ? ' @ ' + DATES[A.ident] : ''}`);
  // 1. aerodrome boundary (by ICAO, else the aerodrome containing the reference point)
  const R = A.type === 'large_airport' ? 0.05 : 0.03;
  const bb0 = `${A.lat - R},${A.lon - R * 1.35},${A.lat + R},${A.lon + R * 1.35}`;
  const q1 = await overpass(`[out:json][timeout:120]${date};(nwr["aeroway"="aerodrome"](${bb0}););out geom;`);
  let best = null;
  for (const e of q1.elements) {
    const ps = polysOf(e);
    if (!ps.length) continue;
    const score = (e.tags?.icao === A.ident ? 4 : 0) + (ps.some((p) => pip(p.outer, A.lat, A.lon)) ? 2 : 0) + (e.tags?.iata ? 1 : 0);
    if (!best || score > best.score) best = { score, polys: ps, tags: e.tags };
  }
  let la0 = Infinity, la1 = -Infinity, lo0 = Infinity, lo1 = -Infinity;
  const boundary = best ? best.polys.map((p) => p.outer) : [];
  for (const r of boundary) for (let i = 0; i < r.length; i += 2) { la0 = Math.min(la0, r[i]); la1 = Math.max(la1, r[i]); lo0 = Math.min(lo0, r[i + 1]); lo1 = Math.max(lo1, r[i + 1]); }
  if (!boundary.length) { la0 = A.lat - R / 2; la1 = A.lat + R / 2; lo0 = A.lon - R * 0.7; lo1 = A.lon + R * 0.7; }
  const pad = 0.003;
  const bb = `${la0 - pad},${lo0 - pad * 1.35},${la1 + pad},${lo1 + pad * 1.35}`;
  log(`  boundary ${boundary.length} ring(s), bbox ${bb}`);
  await sleep(1500);
  // 2. everything airport related in the box
  const q2 = await overpass(`[out:json][timeout:180]${date};(
    nwr["aeroway"](${bb});
    nwr["building"](${bb});
    nwr["amenity"="parking"](${bb});
    way["barrier"~"^(fence|wall)$"](${bb});
    way["highway"](${bb});
    nwr["landuse"~"^(grass|meadow|construction)$"](${bb});
    nwr["man_made"~"^(tower|mast)$"](${bb});
  );out geom;`);
  const inB = (la, lo, m = 0) => !boundary.length || boundary.some((r) => pip(r, la, lo)) || (m > 0 && boundary.some((r) => { for (let i = 0; i < r.length - 2; i += 2) if (Math.hypot((r[i] - la) * 111195, (r[i + 1] - lo) * 111195 * Math.cos(la * Math.PI / 180)) < m) return true; return false; }));
  const D = { icao: A.ident, name: A.name, date: DATES[A.ident] || new Date().toISOString().slice(0, 10), boundary, runways: [], thresholds: [], taxiways: [], aprons: [], stands: [], holds: [], buildings: [], jetbridges: [], parkings: [], fences: [], roads: [], grass: [], towers: [], blastpads: [] };
  for (const e of q2.elements) {
    const t = e.tags || {};
    const ae = t.aeroway;
    if (e.type === 'node') {
      if (!inB(e.lat, e.lon, 300)) continue;
      if (ae === 'parking_position' || ae === 'gate') D.stands.push({ p: [r7(e.lat), r7(e.lon)], ref: t.ref || t.name || '', gate: ae === 'gate' });
      else if (ae === 'holding_position') D.holds.push([r7(e.lat), r7(e.lon)]);
      else if (ae === 'control_tower' || (t.man_made === 'tower' && (t['tower:type'] === 'observation' || t.service === 'aircraft_control'))) D.towers.push({ p: [r7(e.lat), r7(e.lon)], h: num(t.height) || 0 });
      continue;
    }
    const line = e.type === 'way' && e.geometry ? flat(e.geometry) : null;
    if (line && line.length >= 4) {
      const [cla, clo] = centroid(line);
      const isClosed = closed(line);
      if (ae === 'runway' && !isClosed) { D.runways.push({ ref: t.ref || '', w: num(t.width) || 45, surface: t.surface || 'asphalt', pts: line, disp: t.runway === 'displaced_threshold' }); continue; }
      if (ae === 'runway' && isClosed && t.area !== 'yes') { /* outline drawn as a closed way: skip */ }
      if ((ae === 'taxiway' || ae === 'taxilane') && !isClosed && inB(cla, clo, 400)) { D.taxiways.push({ ref: t.ref || '', w: num(t.width) || (ae === 'taxilane' ? 15 : 23), lane: ae === 'taxilane', pts: line }); continue; }
      if ((ae === 'parking_position' || ae === 'stopway') && !isClosed && inB(cla, clo, 300)) { if (ae === 'parking_position') D.stands.push({ line, ref: t.ref || '' }); else D.blastpads.push({ pts: line, w: num(t.width) || 45 }); continue; }
      if (ae === 'jet_bridge' && !isClosed) { D.jetbridges.push(line); continue; }
      if (ae === 'holding_position' && !isClosed) { D.holds.push(line.slice(0, 2)); continue; }
      if (t.barrier && inB(cla, clo, 250)) { D.fences.push(line); continue; }
      if (t.highway && !isClosed && t.area !== 'yes' && inB(cla, clo, 60)) {
        const w = num(t.width) || ({ motorway: 11, trunk: 10, primary: 9, secondary: 8, tertiary: 7, service: 5, residential: 6, unclassified: 6, footway: 0, path: 0, steps: 0, cycleway: 0 }[t.highway] ?? 5);
        if (w > 0 && t.tunnel !== 'yes') D.roads.push({ w, cls: t.highway, bridge: t.bridge && t.bridge !== 'no' ? 1 : 0, layer: num(t.layer) || 0, pts: line });
        continue;
      }
    }
    const polys = polysOf(e);
    if (!polys.length) continue;
    for (const P of polys) {
      const [cla, clo] = centroid(P.outer);
      const poly = { outer: P.outer, inners: P.inners };
      if (ae === 'apron' && inB(cla, clo, 300)) { D.aprons.push(poly); continue; }
      if ((ae === 'taxiway' || ae === 'runway') && t.area === 'yes') continue;
      if (ae === 'jet_bridge') { D.jetbridges.push(P.outer); continue; }
      if (t.amenity === 'parking' && inB(cla, clo, 30) && t.parking !== 'underground' && t.parking !== 'multi-storey') { D.parkings.push(poly); }
      if ((t.landuse === 'grass' || t.landuse === 'meadow' || ae === 'grass') && inB(cla, clo)) { D.grass.push(poly); continue; }
      if ((t.building || t['building:part']) && t.building !== 'no' && inB(cla, clo, 40)) {
        const b = t.building || '';
        const kind = ae === 'terminal' || b === 'terminal' ? 'terminal' : ae === 'hangar' || b === 'hangar' ? 'hangar' : ae === 'control_tower' || t.man_made === 'tower' ? 'tower'
          : b === 'parking' || t.amenity === 'parking' ? 'carpark' : b === 'roof' ? 'roof' : ae === 'jet_bridge' ? 'jetbridge' : 'other';
        if (kind === 'jetbridge') { D.jetbridges.push(P.outer); continue; }
        D.buildings.push({ kind, h: num(t.height) || 0, lv: num(t['building:levels']) || 0, min: num(t.min_height) || 0, name: t.name || '', part: !!t['building:part'], ...poly });
        if (kind === 'tower') D.towers.push({ p: [r7(cla), r7(clo)], h: num(t.height) || 0, fp: true });
        continue;
      }
      if (t.landuse === 'construction' && inB(cla, clo)) continue;
    }
  }
  const buf = zlib.gzipSync(JSON.stringify(D), { level: 9 });
  fs.writeFileSync(file, buf);
  log(`  ${D.runways.length} runway ways, ${D.taxiways.length} taxiways, ${D.aprons.length} aprons, ${D.stands.length} stands, ${D.holds.length} holds, ${D.buildings.length} buildings, ${D.jetbridges.length} jet bridges, ${D.parkings.length} car parks, ${D.fences.length} fences, ${D.roads.length} roads, ${D.grass.length} grass, ${D.towers.length} towers -> ${(buf.length / 1024).toFixed(0)} kB`);
  await sleep(2000);
}
const idx = fs.readdirSync(OUT).filter((f) => f.endsWith('.json.gz')).map((f) => f.replace('.json.gz', '')).sort();
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify({ version: 1, airports: idx, source: 'OpenStreetMap (Overpass API), © OpenStreetMap contributors, ODbL 1.0' }));
log(`index: ${idx.join(' ')}`);
