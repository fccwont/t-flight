// X-Plane Scenery Gateway airports (community layouts, GPL v2+) as the primary ground source of the earth world's
// airport generator (sim/world/earth/aptgen.js, docs/EARTH_WORLD.md "Airport generator"):
//   node tools/earth/bake_xpgw.mjs [ICAO[=sceneryId] ...]
// Downloads https://gateway.x-plane.com/apiv1/scenery/<id> (masterZipBlob = base64 zip with <ICAO>.dat in apt.dat
// 1200 format + <ICAO>.txt = DSF2Text object placements), parses
//   100 runways (width, surface, shoulder, ends: designator, lat/lon, displaced threshold, blast pad, markings,
//       approach lights, TDZ, REIL), 110 pavement polygons (111-116 nodes, Bézier edges flattened, holes), 120 linear
//       features + the line / light codes on pavement edges, 130 boundary, 19 windsocks, 20 signs, 21 PAPI/VASI,
//   1300/1301 ramp starts (+ ICAO size category), DSF OBJECTs (library path, position, heading)
// and writes scenery/earth/airports/xp/<ICAO>.json.gz + index.json + LICENSE.txt.
// LTBA uses scenery 83544 (2021, still with the 17/35 runways; the 2025 upload shows the closed airport).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..', '..');
const OUT = path.join(ROOT, 'scenery', 'earth', 'airports', 'xp');
const IDS = { LTBA: 83544, LTFM: 105504, LTFJ: 108112, LTAC: 110310 };
const args = process.argv.slice(2).filter((a) => a !== '--index'), indexOnly = process.argv.includes('--index'); // --index: only write the lists again, no download
const list = indexOnly ? [] : args.length ? args.map((a) => { const [k, v] = a.split('='); if (v) IDS[k] = +v; return k; }) : Object.keys(IDS);
const UA = { 'User-Agent': 'generic-client' };
fs.mkdirSync(OUT, { recursive: true });

// ---------------------------------------------------------------- zip (stored / deflate), central directory
function unzip(buf) {
  const out = {};
  let e = buf.length - 22;
  while (e > 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  const n = buf.readUInt16LE(e + 10);
  let p = buf.readUInt32LE(e + 16);
  for (let i = 0; i < n; i++) {
    const meth = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), lo = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nl).toString();
    const lnl = buf.readUInt16LE(lo + 26), lxl = buf.readUInt16LE(lo + 28), d = buf.slice(lo + 30 + lnl + lxl, lo + 30 + lnl + lxl + csize);
    out[name] = meth === 0 ? d : zlib.inflateRawSync(d);
    p += 46 + nl + xl + cl;
  }
  return out;
}

// ---------------------------------------------------------------- apt.dat
const r7 = (v) => Math.round(v * 1e7) / 1e7;
function bez(p0, p1, p2, p3, n) { const o = []; for (let k = 1; k <= n; k++) { const t = k / n, u = 1 - t; o.push([u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0], u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]]); } return o; }
const dm = (a, b) => Math.hypot((a[0] - b[0]) * 111195, (a[1] - b[1]) * 111195 * 0.755);
// a chain of nodes { p, c (bezier ctrl or null), line, light } -> flattened points with per-segment codes
function flatten(nodes, closed) {
  const pts = [nodes[0].p], seg = []; // seg[i] = { line, light } for pts[i] -> pts[i+1]
  const N = closed ? nodes.length : nodes.length - 1;
  for (let i = 0; i < N; i++) {
    const A = nodes[i], B = nodes[(i + 1) % nodes.length];
    const c1 = A.c ? A.c : A.p, c2 = B.c ? [2 * B.p[0] - B.c[0], 2 * B.p[1] - B.c[1]] : B.p;
    const L = dm(A.p, B.p);
    const n = A.c || B.c ? Math.max(2, Math.min(24, Math.ceil(L / 4))) : 1;
    const q = n === 1 ? [B.p] : bez(A.p, c1, c2, B.p, n);
    for (const x of q) { pts.push(x); seg.push({ line: A.line || 0, light: A.light || 0 }); }
  }
  return { pts, seg };
}
function parseApt(txt) {
  const L = txt.split(/\r?\n/).map((l) => l.trim().split(/\s+/));
  const D = { runways: [], pavements: [], lines: [], lights: [], boundary: [], signs: [], windsocks: [], papi: [], starts: [], elevFt: 0, name: '' };
  let i = 0;
  // node chains after a 110 / 120 / 130 header
  const readChains = () => {
    const rings = []; let cur = [];
    while (i < L.length) {
      const r = L[i], c = +r[0];
      if (c < 111 || c > 116) break;
      const p = [+r[1], +r[2]];
      const bz = c === 112 || c === 114 || c === 116;
      const node = { p, c: bz ? [+r[3], +r[4]] : null, line: +(r[bz ? 5 : 3] || 0), light: +(r[bz ? 6 : 4] || 0) };
      // codes may come in any order: line types are < 100, lights >= 100
      for (const v of [node.line, node.light]) { if (v >= 100) node.light = v; }
      if (node.line >= 100) node.line = 0;
      if (node.light && node.light < 100) node.light = 0;
      cur.push(node);
      i++;
      if (c === 113 || c === 114) { rings.push({ nodes: cur, closed: true }); cur = []; }
      if (c === 115 || c === 116) { rings.push({ nodes: cur, closed: false }); cur = []; }
    }
    if (cur.length) rings.push({ nodes: cur, closed: false });
    return rings;
  };
  const emitLines = (rings) => {
    for (const rg of rings) {
      if (rg.nodes.length < 2) continue;
      const f = flatten(rg.nodes, rg.closed);
      // split by line code and by light code into runs
      for (const key of ['line', 'light']) {
        let run = null;
        for (let k = 0; k < f.seg.length; k++) {
          const v = f.seg[k][key];
          if (run && run.code === v) { run.pts.push(f.pts[k + 1]); continue; }
          if (run && run.code) (key === 'line' ? D.lines : D.lights).push({ t: run.code, pts: run.pts.flat().map(r7) });
          run = { code: v, pts: [f.pts[k], f.pts[k + 1]] };
        }
        if (run && run.code) (key === 'line' ? D.lines : D.lights).push({ t: run.code, pts: run.pts.flat().map(r7) });
      }
    }
  };
  while (i < L.length) {
    const r = L[i], c = +r[0];
    if (c === 1) { D.elevFt = +r[1]; D.name = r.slice(5).join(' '); i++; continue; }
    if (c === 100) {
      const e = (o) => ({ num: r[o], lat: +r[o + 1], lon: +r[o + 2], disp: +r[o + 3], blast: +r[o + 4], mark: +r[o + 5], als: +r[o + 6], tdz: +r[o + 7], reil: +r[o + 8] });
      D.runways.push({ w: +r[1], surf: +r[2], shoulder: +r[3], cl: +r[6], el: +r[7], ends: [e(8), e(17)] });
      i++; continue;
    }
    if (c === 110) {
      const surf = +r[1], orient = +r[3];
      i++;
      const rings = readChains();
      const rr = rings.filter((g) => g.closed && g.nodes.length >= 3).map((g) => flatten(g.nodes, true));
      if (rr.length) D.pavements.push({ s: surf, o: orient, rings: rr.map((f) => f.pts.slice(0, -1).flat().map(r7)) });
      emitLines(rings);
      continue;
    }
    if (c === 120) { i++; emitLines(readChains()); continue; }
    if (c === 130) { i++; const rings = readChains(); for (const g of rings) if (g.nodes.length >= 3) D.boundary.push(flatten(g.nodes, true).pts.flat().map(r7)); continue; }
    if (c === 19) { D.windsocks.push([+r[1], +r[2]]); i++; continue; }
    if (c === 20) { D.signs.push({ lat: +r[1], lon: +r[2], hdg: +r[3], size: +r[5], text: r.slice(6).join(' ') }); i++; continue; }
    if (c === 21) { D.papi.push({ lat: +r[1], lon: +r[2], type: +r[3], hdg: +r[4], ang: +r[5], rwy: r[6] }); i++; continue; }
    if (c === 1300) {
      const st = { lat: +r[1], lon: +r[2], hdg: +r[3], type: r[4], ac: r[5], name: r.slice(6).join(' '), cat: '' };
      i++;
      if (L[i] && +L[i][0] === 1301) { st.cat = L[i][1]; i++; }
      D.starts.push(st);
      continue;
    }
    i++;
  }
  return D;
}

// ---------------------------------------------------------------- DSF text: OBJECTs (+ facade footprints)
function parseDsf(txt) {
  const defs = [], pdefs = [], objs = [], facs = [];
  const L = txt.split(/\r?\n/);
  for (let i = 0; i < L.length; i++) {
    const r = L[i].trim().split(/\s+/);
    if (r[0] === 'OBJECT_DEF') defs.push(r[1]);
    else if (r[0] === 'POLYGON_DEF') pdefs.push(r[1]);
    else if (r[0] === 'OBJECT') objs.push({ di: +r[1], lon: r7(+r[2]), lat: r7(+r[3]), hdg: +r[4] });
    else if (r[0] === 'BEGIN_POLYGON') {
      const di = +r[1], param = +r[2];
      const ring = [];
      let j = i + 1;
      for (; j < L.length && !L[j].startsWith('END_POLYGON'); j++) {
        const q = L[j].trim().split(/\s+/);
        if (q[0] === 'POLYGON_POINT' && ring.length < 4000) ring.push(r7(+q[2]), r7(+q[1]));
        if (q[0] === 'END_WINDING' && ring.length) break; // outer winding only
      }
      facs.push({ di, h: param, ring });
      i = j;
    }
  }
  // DSF2Text lists the definitions after the placements: resolve now
  for (const o of objs) { o.d = defs[o.di]; delete o.di; }
  const fac = facs.map((f) => ({ d: pdefs[f.di], h: f.h, ring: f.ring })).filter((f) => f.d && f.d.endsWith('.fac'));
  return { objs: objs.filter((o) => o.d), facs: fac };
}

const index = [];
for (const icao of list) {
  const id = IDS[icao];
  let sid = id;
  if (!sid) {
    const a = await (await fetch(`https://gateway.x-plane.com/apiv1/airport/${icao}`, { headers: UA })).json();
    sid = a.airport?.recommendedSceneryId;
  }
  if (!sid) { console.log(icao, 'no scenery'); continue; }
  const j = await (await fetch(`https://gateway.x-plane.com/apiv1/scenery/${sid}`, { headers: UA })).json();
  const s = j.scenery || j;
  const files = unzip(Buffer.from(s.masterZipBlob, 'base64'));
  const datName = Object.keys(files).find((f) => f.toLowerCase().endsWith('.dat'));
  const txtName = Object.keys(files).find((f) => f.toLowerCase().endsWith('.txt'));
  const D = parseApt(files[datName].toString('utf8'));
  D.icao = icao; D.sceneryId = sid; D.author = s.userName; D.date = (s.dateApproved || s.dateUploaded || '').slice(0, 10);
  if (txtName) Object.assign(D, parseDsf(files[txtName].toString('utf8')));
  const buf = zlib.gzipSync(JSON.stringify(D), { level: 9 });
  fs.writeFileSync(path.join(OUT, icao + '.json.gz'), buf);
  index.push(icao);
  console.log(`${icao} scenery ${sid} (${D.date}, ${D.author}): ${D.runways.length} runways, ${D.pavements.length} pavements, ${D.lines.length} line runs, ${D.lights.length} light runs, ${D.signs.length} signs, ${D.starts.length} starts, ${(D.objs || []).length} objects, ${(D.facs || []).length} facades -> ${(buf.length / 1024).toFixed(0)} kB`);
}
const all = fs.readdirSync(OUT).filter((f) => f.endsWith('.json.gz')).map((f) => f.replace('.json.gz', '')).sort();
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify({ version: 1, airports: all, source: 'X-Plane Scenery Gateway (gateway.x-plane.com), community airport layouts, GPL v2 or later' }));
fs.writeFileSync(path.join(OUT, 'LICENSE.txt'), `Airport layouts in this folder (<ICAO>.json.gz) are converted from the X-Plane Scenery Gateway
(https://gateway.x-plane.com), contributed by the X-Plane community. They are licensed under the GNU General Public
License, version 2 or (at your option) any later version: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
Credit: X-Plane Scenery Gateway contributors. Converted by tools/earth/bake_xpgw.mjs; scenery ids and artists per airport: AUTHORS.txt.
`);
// per-airport attribution (Gateway scenery id, artist, approval date)
const authors = all.map((id) => { const D = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(OUT, id + '.json.gz')))); return `${id}  scenery ${D.sceneryId}  ${D.date || ''}  by ${D.author || '?'}  (${D.name || ''})`; });
fs.writeFileSync(path.join(OUT, 'AUTHORS.txt'), 'X-Plane Scenery Gateway contributors (GPL v2+), https://gateway.x-plane.com/airports/<ICAO>\n\n' + authors.join('\n') + '\n');
console.log('index', all.join(' '));
