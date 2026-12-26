// Detailed airport layouts from an OpenStreetMap PBF extract (same output as tools/earth/bake_airports.mjs, which
// uses the Overpass API — use this one when Overpass is down / overloaded):
//   node tools/earth/bake_airports_pbf.mjs <turkey.osm.pbf> [ICAO ...] [--force]
// One streaming pass keeps the nodes inside the airport boxes (catalogue position ± 0.05° / 0.035°), the ways
// touching them and the multipolygon relations built from those ways; then per airport: aerodrome boundary (by ICAO,
// else the aerodrome containing the reference point) and the same classification as bake_airports.mjs ->
// scenery/earth/airports/<ICAO>.json.gz + index.json. Data © OpenStreetMap contributors, ODbL 1.0.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { blocks, decodeBlock, tagMap } from './pbf.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..', '..');
const OUT = path.join(ROOT, 'scenery', 'earth', 'airports');
const args = process.argv.slice(2);
const PBF = args.find((a) => a.endsWith('.pbf'));
const FORCE = args.includes('--force');
const T0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - T0) / 1000).toFixed(1)}s]`, ...a);
const cat = JSON.parse(fs.readFileSync(path.join(OUT, 'catalog.json'), 'utf8')).airports;
const want = args.filter((a) => /^[A-Z]{4}$/.test(a));
const list = cat.filter((a) => (!want.length || want.includes(a.icao)) && (FORCE || !fs.existsSync(path.join(OUT, a.icao + '.json.gz'))))
  .map((a) => ({ ident: a.icao, name: a.name, type: a.type, lat: a.lat, lon: a.lon, R: a.type === 'large_airport' ? 0.06 : 0.045 }));
if (!list.length) { console.log('nothing to do'); process.exit(0); }
log(`${list.length} airports: ${list.map((a) => a.ident).join(' ')}`);
const boxes = list.map((a) => [a.lat - a.R, a.lon - a.R * 1.35, a.lat + a.R, a.lon + a.R * 1.35]);
const inBox = (la, lo) => { for (const b of boxes) if (la >= b[0] && la <= b[2] && lo >= b[1] && lo <= b[3]) return true; return false; };

// ---------------------------------------------------------------- one pass: nodes in boxes, ways, relations
let nIds = new Float64Array(1 << 20), nLat = new Int32Array(1 << 20), nLon = new Int32Array(1 << 20), nN = 0;
const tagged = []; // tagged nodes { lat, lon, tags }
const ways = new Map(); // id -> { tags, refs }
const rels = [];
const REL = /^(multipolygon|boundary)$/;
const relevant = (t) => t.aeroway || t.building || t['building:part'] || t.amenity === 'parking' || (t.barrier && /^(fence|wall)$/.test(t.barrier)) || t.highway || (t.landuse && /^(grass|meadow|construction)$/.test(t.landuse)) || (t.man_made && /^(tower|mast)$/.test(t.man_made));
let sorted = false;
const findNode = (id) => { let lo = 0, hi = nN - 1; while (lo <= hi) { const m = (lo + hi) >> 1, v = nIds[m]; if (v === id) return m; if (v < id) lo = m + 1; else hi = m - 1; } return -1; };
const sortNodes = () => {
  let ok = true; for (let i = 1; i < nN; i++) if (nIds[i] < nIds[i - 1]) { ok = false; break; }
  if (!ok) { const ix = Array.from({ length: nN }, (_, i) => i).sort((a, b) => nIds[a] - nIds[b]); const I = new Float64Array(nN), A = new Int32Array(nN), B = new Int32Array(nN); ix.forEach((k, i) => { I[i] = nIds[k]; A[i] = nLat[k]; B[i] = nLon[k]; }); nIds = I; nLat = A; nLon = B; }
  sorted = true;
  log(`nodes kept ${nN}`);
};
let lastP = 0;
for await (const { data, progress } of blocks(PBF)) {
  decodeBlock(data, {
    node(id, lat, lon, tags) {
      if (!inBox(lat, lon)) return;
      if (nN === nIds.length) { const g = (A, T) => { const B = new T(A.length * 2); B.set(A); return B; }; nIds = g(nIds, Float64Array); nLat = g(nLat, Int32Array); nLon = g(nLon, Int32Array); }
      nIds[nN] = id; nLat[nN] = Math.round(lat * 1e7); nLon[nN] = Math.round(lon * 1e7); nN++;
      if (tags && tags.length) { const t = tagMap(tags); if (t.aeroway || t.man_made) tagged.push({ lat, lon, tags: t }); }
    },
    way(id, tagsFn, refsFn) {
      if (!sorted) sortNodes();
      const refs = refsFn();
      let hit = false; for (let i = 0; i < refs.length; i++) if (findNode(refs[i]) >= 0) { hit = true; break; }
      if (!hit) return;
      const tags = tagsFn(), t = tags && tags.length ? tagMap(tags) : {};
      if (Object.keys(t).length && !relevant(t) && !t.area) return; // untagged ways stay (relation members)
      ways.set(id, { tags: t, refs: Array.from(refs) });
    },
    relation(id, tags, membersFn) {
      const t = tagMap(tags);
      if (!REL.test(t.type || '') || !relevant(t)) return;
      const members = membersFn().map((m) => ({ ...m, type: m.type === 1 ? 'way' : m.type === 0 ? 'node' : 'relation' }));
      if (!members.some((m) => m.type === 'way' && ways.has(m.ref))) return;
      rels.push({ id, tags: t, members: members.filter((m) => m.type === 'way').map((m) => ({ ref: m.ref, role: m.role })) });
    },
  });
  if (progress - lastP > 0.1) { lastP = progress; log(`pbf ${(progress * 100).toFixed(0)} %, ${nN} nodes, ${ways.size} ways, ${rels.length} relations`); }
}
if (!sorted) sortNodes();
log(`pass done: ${nN} nodes, ${ways.size} ways, ${rels.length} relations`);
// Overpass-like elements ("out geom")
const geomOf = (refs) => refs.map((r) => { const k = findNode(r); return k < 0 ? null : { lat: nLat[k] / 1e7, lon: nLon[k] / 1e7 }; });
const bbOf = (g) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const p of g) if (p) { a = Math.min(a, p.lat); b = Math.min(b, p.lon); c = Math.max(c, p.lat); d = Math.max(d, p.lon); } return [a, b, c, d]; };
const elements = [];
for (const n of tagged) elements.push({ type: 'node', lat: n.lat, lon: n.lon, tags: n.tags, _bb: [n.lat, n.lon, n.lat, n.lon] });
for (const [id, w] of ways) { if (!Object.keys(w.tags).length) continue; const g = geomOf(w.refs); elements.push({ type: 'way', id, tags: w.tags, geometry: g, _bb: bbOf(g) }); }
for (const r of rels) {
  const members = r.members.filter((m) => ways.has(m.ref)).map((m) => ({ type: 'way', role: m.role, geometry: geomOf(ways.get(m.ref).refs) }));
  elements.push({ type: 'relation', tags: r.tags, members, _bb: bbOf(members.flatMap((m) => m.geometry)) });
}
log(`${elements.length} elements`);
const hits = (e, b) => !(e._bb[2] < b[0] || e._bb[0] > b[2] || e._bb[3] < b[1] || e._bb[1] > b[3]);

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
  const R = A.R;
  const bb0 = [A.lat - R, A.lon - R * 1.35, A.lat + R, A.lon + R * 1.35];
  let best = null;
  for (const e of elements) {
    if (e.tags?.aeroway !== 'aerodrome' || !hits(e, bb0)) continue;
    const ps = polysOf(e);
    if (!ps.length) continue;
    const score = (e.tags?.icao === A.ident ? 4 : 0) + (ps.some((p) => pip(p.outer, A.lat, A.lon)) ? 2 : 0) + (e.tags?.iata ? 1 : 0);
    // tiny / partial aerodrome polygons (mis-tagged areas, relations cut by the node box) do not count
    const area = ps.reduce((s0, p) => { let a2 = 0; const r = p.outer; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a2 += (r[j + 1] - r[i + 1]) * (r[j] + r[i]); return s0 + Math.abs(a2 / 2) * 111195 * 111195 * Math.cos(A.lat * Math.PI / 180); }, 0);
    if (area < 4e5 && !(score & 2)) continue;
    if (!best || score > best.score) best = { score, polys: ps, tags: e.tags };
  }
  let la0 = Infinity, la1 = -Infinity, lo0 = Infinity, lo1 = -Infinity;
  const boundary = best ? best.polys.map((p) => p.outer) : [];
  if (!boundary.length) {
    // no usable aerodrome polygon: convex hull of the runways / taxiways / aprons near the reference point, 250 m out
    const b1 = [A.lat - R / 2, A.lon - R * 0.7, A.lat + R / 2, A.lon + R * 0.7], P = [];
    for (const e of elements) if (/^(runway|taxiway|apron)$/.test(e.tags?.aeroway || '') && hits(e, b1)) for (const g of e.geometry || e.members?.flatMap((m) => m.geometry) || []) if (g) P.push([g.lon, g.lat]);
    if (P.length >= 3) {
      P.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
      const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
      const lo = [], up = [];
      for (const p of P) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
      for (const p of P.slice().reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
      const H = lo.slice(0, -1).concat(up.slice(0, -1));
      const cx = H.reduce((a, p) => a + p[0], 0) / H.length, cy = H.reduce((a, p) => a + p[1], 0) / H.length, k = Math.cos(A.lat * Math.PI / 180);
      const ring = [];
      for (const [x, y] of H) { const dx = (x - cx) * k, dy = y - cy, l = Math.hypot(dx, dy) || 1, o = 250 / 111195; ring.push(r7(y + dy / l * o), r7(x + dx / l * o / k)); }
      ring.push(ring[0], ring[1]);
      boundary.push(ring);
    }
  }
  for (const r of boundary) for (let i = 0; i < r.length; i += 2) { la0 = Math.min(la0, r[i]); la1 = Math.max(la1, r[i]); lo0 = Math.min(lo0, r[i + 1]); lo1 = Math.max(lo1, r[i + 1]); }
  if (!boundary.length) { la0 = A.lat - R / 2; la1 = A.lat + R / 2; lo0 = A.lon - R * 0.7; lo1 = A.lon + R * 0.7; }
  const pad = 0.003;
  const bb = [la0 - pad, lo0 - pad * 1.35, la1 + pad, lo1 + pad * 1.35];
  log(`${A.ident} ${A.name}: boundary ${boundary.length} ring(s)`);
  const q2 = { elements: elements.filter((e) => hits(e, bb)) };
  const DATES = {};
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
}
const idx = fs.readdirSync(OUT).filter((f) => f.endsWith('.json.gz')).map((f) => f.replace('.json.gz', '')).sort();
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify({ version: 1, airports: idx, source: 'OpenStreetMap (Overpass API / Geofabrik extract), © OpenStreetMap contributors, ODbL 1.0' }));
log('index: ' + idx.join(' '));
