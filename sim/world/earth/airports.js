// Earth airports from the OurAirports runway list (tile.json): airport objects in the island-world format
// (sim/world/layout.js buildAirports) so AirportBuilder, groundAt, starts, map, radios and the approach assist work
// unchanged. Runways use the real centre, true heading, length, width, surface and threshold elevation; taxiways,
// aprons and buildings are generated (simple parallel taxiway + apron + terminal); ILS are synthesised for long
// paved runways at large / medium airports (OurAirports has no ILS data).
import { frame } from '../layout.js';

const FT = 0.3048;
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const rectOf = (cx, cz, heading, length, width) => ({ cx, cz, heading, length, width });
function inRectP(p, x, z, m = 0) {
  const f = frame(p.heading), dx = x - p.cx, dz = z - p.cz;
  return Math.abs(dx * f.dx + dz * f.dz) <= p.length / 2 + m && Math.abs(dx * f.rx + dz * f.rz) <= p.width / 2 + m;
}
function rectsOverlap(a, b) {
  // sample a's outline + centre against b (good enough for layout conflict tests)
  const f = frame(a.heading);
  for (const u of [-0.5, -0.25, 0, 0.25, 0.5]) for (const v of [-0.5, 0, 0.5]) {
    const x = a.cx + f.dx * u * a.length + f.rx * v * a.width, z = a.cz + f.dz * u * a.length + f.rz * v * a.width;
    if (inRectP(b, x, z)) return true;
  }
  return false;
}

// field elevation at (x, z) on the airport's plane (see buildEarthAirports)
export const fieldOffset = (a, x, z) => (a._gx || 0) * (x - a.x) + (a._gz || 0) * (z - a.z);

// runways from a detailed OSM layout (scenery/earth/airports/<ICAO>.json.gz, tools/earth/bake_airports.mjs): ways
// grouped by designator, ends = farthest pair of points (incl. displaced-threshold parts), displaced length per end;
// published threshold elevations are kept where OurAirports has the same runway
export function detailRunways(D, A, geo) {
  const P = (la, lo) => geo.toXZ(la, lo);
  const groups = new Map(), loose = [];
  for (const r of D.runways) {
    const ref = (r.ref || '').replace(/\s/g, '');
    if (r.disp || !/^\d\d[LRC]?\/\d\d[LRC]?$/.test(ref)) { loose.push(r); continue; }
    if (!groups.has(ref)) groups.set(ref, []);
    groups.get(ref).push(r);
  }
  const out = [];
  for (const [ref, ws] of groups) {
    const pts = [];
    for (const w of ws) for (let i = 0; i < w.pts.length; i += 2) pts.push([w.pts[i], w.pts[i + 1], ...P(w.pts[i], w.pts[i + 1])]);
    let best = [0, 0, -1];
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) { const d = Math.hypot(pts[i][2] - pts[j][2], pts[i][3] - pts[j][3]); if (d > best[2]) best = [i, j, d]; }
    let e0 = pts[best[0]], e1 = pts[best[1]];
    const ux = (e1[2] - e0[2]) / best[2], uz = (e1[3] - e0[3]) / best[2];
    // displaced-threshold / unnamed parts on the same centre line extend the runway
    const disp = [0, 0];
    for (const w of loose) {
      const q = [];
      for (let i = 0; i < w.pts.length; i += 2) q.push([w.pts[i], w.pts[i + 1], ...P(w.pts[i], w.pts[i + 1])]);
      if (!q.every((p) => Math.abs((p[2] - e0[2]) * uz - (p[3] - e0[3]) * ux) < 12)) continue;
      const s = q.map((p) => (p[2] - e0[2]) * ux + (p[3] - e0[3]) * uz);
      const s0 = Math.min(...s), s1 = Math.max(...s), L = Math.hypot(e1[2] - e0[2], e1[3] - e0[3]);
      if (s1 < L * 0.5) { disp[0] = Math.max(disp[0], w.disp ? s1 - Math.min(0, s0) : 0); if (s0 < 0) e0 = q[s.indexOf(s0)]; }
      else { disp[1] = Math.max(disp[1], w.disp ? Math.max(L, s1) - s0 : 0); if (s1 > L) e1 = q[s.indexOf(s1)]; }
    }
    const len = Math.hypot(e1[2] - e0[2], e1[3] - e0[3]);
    let hdg = (Math.atan2(e1[2] - e0[2], -(e1[3] - e0[3])) * 180 / Math.PI + 360) % 360;
    let [le, he] = ref.split('/');
    // le end: the runway heading from it matches its number
    const dn = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);
    let a0 = e0, a1 = e1, d0 = disp[0], d1 = disp[1];
    if (dn(hdg, +le.slice(0, 2) * 10) > 90) { [a0, a1] = [e1, e0]; [d0, d1] = [d1, d0]; hdg = (hdg + 180) % 360; }
    const oa = (A.runways || []).find((r) => r.le === le && r.he === he) || (A.runways || []).find((r) => r.le === he && r.he === le);
    const sameDir = oa && oa.le === le;
    out.push({ le, he, lat: (a0[0] + a1[0]) / 2, lon: (a0[1] + a1[1]) / 2, hdg, len, wid: Math.max(...ws.map((w) => w.w || 45)), surface: /concrete|cement/.test(ws[0].surface) ? 'concrete' : /grass|ground|dirt/.test(ws[0].surface) ? 'grass' : 'asphalt',
      lighted: true, leElev: oa ? (sameDir ? oa.leElev : oa.heElev) : A.elevFt, heElev: oa ? (sameDir ? oa.heElev : oa.leElev) : A.elevFt, leDisp: d0 || null, heDisp: d1 || null, exact: true, osm: true });
  }
  return out;
}

// runways from an X-Plane Scenery Gateway layout (row 100): ends, width, surface, displaced thresholds, markings
export function xpRunways(X, A) {
  const out = [];
  const M = 111194.9, d2r = Math.PI / 180;
  for (const r of X.runways) {
    const [e0, e1] = r.ends;
    if (!e0 || !e1 || !isFinite(e0.lat) || !isFinite(e1.lat)) continue;
    const dy = (e1.lat - e0.lat) * M, dx = (e1.lon - e0.lon) * M * Math.cos((e0.lat + e1.lat) / 2 * d2r);
    const len = Math.hypot(dx, dy);
    if (len < 100) continue;
    const hdg = (Math.atan2(dx, dy) / d2r + 360) % 360;
    const oa = (A.runways || []).find((q) => (q.le === e0.num && q.he === e1.num) || (q.le === e1.num && q.he === e0.num));
    const same = oa && oa.le === e0.num;
    out.push({ le: e0.num, he: e1.num, lat: (e0.lat + e1.lat) / 2, lon: (e0.lon + e1.lon) / 2, hdg, len, wid: r.w, surface: r.surf === 2 || (r.surf >= 50 && r.surf <= 57) ? 'concrete' : r.surf === 3 ? 'grass' : 'asphalt',
      lighted: !!r.el, leElev: oa ? (same ? oa.leElev : oa.heElev) : A.elevFt, heElev: oa ? (same ? oa.heElev : oa.leElev) : A.elevFt, leDisp: e0.disp || null, heDisp: e1.disp || null,
      xpMark: [e0.mark, e1.mark], xpAls: [e0.als, e1.als], exact: true, xp: true });
  }
  return out;
}
const xpAsOsm = (X) => ({ aprons: X.pavements.filter((p) => p.s !== 3).map((p) => p.rings[0]), taxiways: [], stands: [] });

// airports shown in the earth world: the catalogue scenery/earth/airports/catalog.json (tools/earth/airport_catalog.mjs:
// every Turkish airport with scheduled service + large military / GA fields, built from the X-Plane Scenery Gateway +
// OSM); EARTH_AIRPORTS is the fallback without a catalogue. `?earthApts=ALL` (or a comma list) overrides for testing.
export const EARTH_AIRPORTS = ['LTBA', 'LTFM', 'LTFJ', 'LTAC'];
let CATALOG = null; // Map ICAO -> catalogue entry
const allowed = () => {
  const q = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('earthApts') : null;
  if (q === 'ALL') return null;
  return new Set(q ? q.toUpperCase().split(',') : CATALOG ? CATALOG.keys() : EARTH_AIRPORTS);
};

export function buildEarthAirports(metas, geo, details = null) {
  const out = [];
  const seen = new Set();
  if (details?.catalog) CATALOG = details.catalog;
  const allow = allowed();
  for (const m of metas) for (const A0 of m.airports) {
    if (seen.has(A0.ident) || (allow && !allow.has(A0.ident))) continue;
    seen.add(A0.ident);
    const det = details?.get(A0.ident), xp = details?.xp?.get(A0.ident);
    const drw = xp && xp.runways.length ? xpRunways(xp, A0) : det ? detailRunways(det, A0, geo) : null;
    const cat = CATALOG?.get(A0.ident) || null;
    const A = { ...A0, runways: drw && drw.length ? drw : A0.runways };
    if (cat) { A.name = cat.name; A.city = cat.city; A.town = cat.town; }
    const big = A.type === 'large_airport', med = A.type === 'medium_airport';
    const rws = A.runways.map((r) => {
      const [cx, cz] = geo.toXZ(r.lat, r.lon);
      return { r, cx, cz, heading: r.hdg, length: r.len, width: Math.min(75, r.wid), surface: r.surface === 'grass' ? 'grass' : r.surface === 'concrete' ? 'concrete' : 'asphalt' };
    });
    if (!rws.length) continue;
    // field elevation: mean published threshold elevation, else the airport elevation
    const ev = [];
    for (const { r } of rws) { if (r.leElev != null) ev.push(r.leElev); if (r.heElev != null) ev.push(r.heElev); }
    let elev = (ev.length ? ev.reduce((a, b) => a + b, 0) / ev.length : A.elevFt) * FT;
    // main runway = longest paved
    const main = rws.slice().sort((a, b) => (b.surface !== 'grass') - (a.surface !== 'grass') || b.length - a.length)[0];
    // field plane through the published threshold elevations (real runways slope: LTFM 17L/35R 62 m -> 94 m):
    // least squares e = e0 + gx·(x - cx) + gz·(z - cz); single runway / one direction -> slope along it only
    const pts = [];
    for (const w of rws) {
      const f = frame(w.heading);
      if (w.r.leElev != null) pts.push([w.cx - f.dx * w.length / 2 - main.cx, w.cz - f.dz * w.length / 2 - main.cz, w.r.leElev * FT]);
      if (w.r.heElev != null) pts.push([w.cx + f.dx * w.length / 2 - main.cx, w.cz + f.dz * w.length / 2 - main.cz, w.r.heElev * FT]);
    }
    let gx = 0, gz = 0;
    if (pts.length >= 2) {
      const n = pts.length, mx = pts.reduce((s, p) => s + p[0], 0) / n, mz = pts.reduce((s, p) => s + p[1], 0) / n, me = pts.reduce((s, p) => s + p[2], 0) / n;
      let sxx = 0, szz = 0, sxz = 0, sxe = 0, sze = 0;
      for (const [x, z, e] of pts) { const X = x - mx, Z = z - mz, E = e - me; sxx += X * X; szz += Z * Z; sxz += X * Z; sxe += X * E; sze += Z * E; }
      const det = sxx * szz - sxz * sxz;
      if (det > 1e-6 * (sxx * szz + 1)) { gx = (sxe * szz - sze * sxz) / det; gz = (sze * sxx - sxe * sxz) / det; }
      else { const s2 = sxx + szz; if (s2 > 0) { gx = sxe / s2; gz = sze / s2; } } // collinear: slope along the runway
      const gl = Math.hypot(gx, gz);
      if (gl > 0.02) { gx *= 0.02 / gl; gz *= 0.02 / gl; }
      elev = me - gx * mx - gz * mz;
    }
    const runways = rws.map((w) => {
      const paved = w.surface !== 'grass';
      // ILS ends from the catalogue (invented table), else every paved runway >= 1800 m at large / medium airports;
      // approach lights where the Gateway layout has them, else at large airports
      const ils0 = paved && w.length >= 1800 && (big || med) && w.r.lighted !== false;
      const ils = cat ? [w.r.le, w.r.he].map((e) => cat.ils.some((q) => q.rwy === e)) : [ils0, ils0];
      const als = w.r.xpAls ? w.r.xpAls.map((v, i) => ils[i] && v > 0) : [ils[0] && big, ils[1] && big];
      return { heading: w.heading, length: w.length, width: w.width, ends: [w.r.le || '??', w.r.he || '??'], surface: w.surface, cx: w.cx, cz: w.cz, disp: [w.r.leDisp || 0, w.r.heDisp || 0],
        spec: { ils, papi: [paved && (w.r.lighted || big || med), paved && (w.r.lighted || big || med)], als } };
    });
    const paved = [], flat = [];
    runways.forEach((r, i) => {
      paved.push({ kind: 'runway', ...rectOf(r.cx, r.cz, r.heading, r.length, r.width), top: elev + (r.surface === 'grass' ? 0.03 : 0.05), surface: r.surface, rw: r, index: i });
      flat.push(rectOf(r.cx, r.cz, r.heading, r.length + 300, r.width + 160));
    });
    const rwRects = paved.slice();
    const conflicts = (p) => rwRects.some((q) => rectsOverlap(p, q) || rectsOverlap(q, p));
    // generated airside: next to the longest paved runway, on the side of the airport reference point if it is free;
    // otherwise the other side / the next runway (dense multi-runway layouts such as LTFM)
    const [ax, az] = geo.toXZ(A.lat, A.lon);
    const cands = [];
    for (const r of runways.filter((q) => q.surface !== 'grass').sort((p, q) => q.length - p.length)) {
      const f0 = frame(r.heading), pr = ((ax - r.cx) * f0.rx + (az - r.cz) * f0.rz) >= 0 ? 1 : -1;
      for (const du of [0, -0.3, 0.3]) cands.push([r, pr, du], [r, -pr, du]);
    }
    for (const c of cands.slice()) cands.push([...c, true]); // fallback: apron + one connector, no parallel taxiway
    if (!cands.length) cands.push([runways[rws.indexOf(main)], 1, 0]);
    let mr = cands[0][0];
    let spec = null;
    // real airside from OpenStreetMap (tile.json osmAirports, tools/earth/bake_osm.mjs): aprons + taxiways replace the
    // generated layout; terminals / hangars come from the OSM building layer (sim/world/earth/osm.js)
    const osm = xp ? xpAsOsm(xp) : det ? detailAsOsm(det) : m.osmAirports?.[A.ident];
    const osmA = osm && (osm.aprons.length || osm.taxiways.length > 2) ? osmAirside(osm, geo) : null;
    if (osmA) cands.length = 0;
    for (const [rc, side, duF, noTaxi] of cands) {
      const L = rc.length, W = rc.width, pavedMain = rc.surface !== 'grass';
      const off = W / 2 + (L >= 2500 ? 160 : L >= 1500 ? 105 : 70), tw = L >= 2500 ? 23 : L >= 1500 ? 18 : 12;
      const apL = Math.min(L * 0.45, big ? 1000 : med ? 520 : 220), apD = big ? 230 : med ? 140 : 70, du = duF * L;
      mr = rc;
      const hdg = side > 0 ? mr.heading : (mr.heading + 180) % 360;
      const F = frame(hdg);
      const toW = (u, v) => [mr.cx + F.dx * u + F.rx * v, mr.cz + F.dz * u + F.rz * v];
      const pv = [], fl = [];
      const rect = (u0, v0, u1, v1, w, kind) => {
        const [x0, z0] = toW(u0, v0), [x1, z1] = toW(u1, v1), len = Math.hypot(x1 - x0, z1 - z0);
        const h = (Math.atan2(x1 - x0, -(z1 - z0)) * 180 / Math.PI + 360) % 360;
        return { kind, ...rectOf((x0 + x1) / 2, (z0 + z1) / 2, h, len + (kind === 'taxiway' ? w : 0), w) };
      };
      const apV = off + tw / 2 + 8 + apD / 2;
      if (pavedMain && noTaxi) pv.push(rect(du, W / 2 - 2, du, apV - apD / 2 + 2, tw, 'taxiway'));
      else if (pavedMain) {
        pv.push(rect(-L / 2, off, L / 2, off, tw, 'taxiway'));
        const nconn = Math.max(2, Math.round(L / 900) + 1);
        for (let k = 0; k < nconn; k++) { const u = -L / 2 + tw / 2 + (L - tw) * k / (nconn - 1); pv.push(rect(u, W / 2 - 2, u, off, tw, 'taxiway')); }
      }
      const apron = { kind: 'apron', ...rectOf(...toW(du, apV), hdg, apL, apD) };
      pv.push(apron);
      if (pv.some((p) => rwRects.some((q) => q.rw !== rc && (rectsOverlap(p, q) || rectsOverlap(q, p))))) continue; // own runway: connectors touch it by design
      for (const p of pv) { p.top = elev + (p.kind === 'apron' ? 0.03 : 0.04); p.surface = p.kind === 'apron' ? 'concrete' : 'asphalt'; fl.push(rectOf(p.cx, p.cz, p.heading, p.length + 60, p.width + 60)); }
      const tv = apV + apD / 2 + (big ? 45 : 20);
      const buildings = [];
      if (big || med) {
        buildings.push({ type: 'terminal', u: 0, v: tv, w: apL * 0.75, d: big ? 70 : 30, h: big ? 20 : 11, big });
        buildings.push({ type: 'tower', u: apL / 2 + 90, v: tv + 10, h: big ? 60 : 28 });
        buildings.push({ type: 'carpark', u: 0, v: tv + (big ? 95 : 50), w: apL * 0.6, d: big ? 80 : 40 });
        buildings.push({ type: 'hangar', u: -apL / 2 - 70, v: apV + 10, w: big ? 90 : 50, d: big ? 70 : 40, h: big ? 26 : 14 });
      } else {
        buildings.push({ type: 'hangar', u: -apL / 4, v: apV + apD / 2 + 25, w: 32, d: 26, h: 9 });
        buildings.push({ type: 'shed', u: apL / 4, v: apV + apD / 2 + 18, w: 18, d: 12, h: 5 });
      }
      for (const b of buildings) { b.u += du; const [x, z] = toW(b.u, b.v); fl.push(rectOf(x, z, hdg, (b.w || 20) + 40, (b.d || 20) + 40)); }
      const parked = [];
      const nP = big ? 6 : med ? 3 : 2;
      for (let k = 0; k < nP; k++) parked.push({ u: du - apL / 2 + apL * (k + 0.5) / nP, v: apV + apD * 0.25, rot: 180, kind: big ? 'jet' : med ? (k % 2 ? 'turboprop' : 'jet') : 'ga' });
      spec = { heading: hdg, side, toW, F, paved: pv, flat: fl, buildings, parked, windsocks: [[-L / 2 + 300, -W / 2 - 45], [L / 2 - 300, -W / 2 - 45]], beacon: big || med ? [du + apL / 2 + 120, tv + 40] : null };
      break;
    }
    if (!spec) {
      // no conflict-free side (dense multi-runway layouts): runways only
      const hdg = mr.heading, F = frame(hdg), L = mr.length, W = mr.width;
      spec = { heading: hdg, toW: (u, v) => [mr.cx + F.dx * u + F.rx * v, mr.cz + F.dz * u + F.rz * v], F, paved: [], flat: [], buildings: [], parked: [], windsocks: [[-L / 2 + 300, -W / 2 - 45]], beacon: null };
    }
    // secondary paved runways: parallel taxiway if free
    runways.forEach((r) => {
      if (osmA || r === mr || r.surface === 'grass' || r.length < 1500) return;
      const f = frame(r.heading);
      for (const s of [1, -1]) {
        const o = r.width / 2 + 160;
        const t = { kind: 'taxiway', ...rectOf(r.cx + f.rx * o * s, r.cz + f.rz * o * s, r.heading, r.length + 23, 23), top: elev + 0.04, surface: 'asphalt' };
        if (conflicts(t) || spec.paved.some((p) => rectsOverlap(t, p))) continue;
        spec.paved.push(t); spec.flat.push(rectOf(t.cx, t.cz, t.heading, t.length + 60, t.width + 60));
        break;
      }
    });
    if (xp && xp.windsocks.length) {
      const F = spec.F, o = spec.toW(0, 0);
      spec.windsocks = xp.windsocks.map(([la, lo]) => { const [x, z] = geo.toXZ(la, lo); return [(x - o[0]) * F.dx + (z - o[1]) * F.dz, (x - o[0]) * F.rx + (z - o[1]) * F.rz]; });
    } else if (det) {
      // windsocks beside both ends of every runway (left of the landing direction, abeam the touchdown zone)
      spec.windsocks = [];
      const F = spec.F, o = spec.toW(0, 0);
      for (const r of runways) {
        const f = frame(r.heading);
        for (const sg of [1, -1]) {
          const s0 = r.length / 2 - 260, side = -(r.width / 2 + 80) * sg;
          const x = r.cx - f.dx * sg * s0 + f.rx * side, z = r.cz - f.dz * sg * s0 + f.rz * side;
          spec.windsocks.push([(x - o[0]) * F.dx + (z - o[1]) * F.dz, (x - o[0]) * F.rx + (z - o[1]) * F.rz]);
        }
      }
    }
    for (const p of spec.paved) paved.push(p);
    for (const q of spec.flat) flat.push(q);
    if (osmA) for (const q of osmA.flat) flat.push(q);
    const tw2 = spec.buildings.find((b) => b.type === 'tower');
    let towerPos;
    if (tw2) { const [x, z] = spec.toW(tw2.u, tw2.v); towerPos = [x, elev + tw2.h + 2, z]; }
    else { const [x, z] = spec.toW(0, mr.width / 2 + 120); towerPos = [x, elev + 10, z]; }
    const a = {
      _gx: gx, _gz: gz,
      id: A.ident, name: A.name, x: main.cx, z: main.cz, elev, towerPos, type: A.type, city: A.city, town: A.town, kind: cat?.kind, lat: A.lat, lon: A.lon, freqs: A.freqs,
      runways: runways.map((r) => ({ heading: r.heading, length: r.length, width: r.width, ends: r.ends, surface: r.surface, cx: r.cx, cz: r.cz })),
      _spec: { heading: spec.heading, buildings: spec.buildings, parked: spec.parked, windsocks: spec.windsocks, beacon: spec.beacon, taxiways: [], aprons: [] },
      _rw: runways, _paved: paved, _toW: spec.toW, _frame: spec.F, _flat: flat, _blend: big ? 600 : med ? 450 : 300,
    };
    let rad = 0;
    for (const p of paved) rad = Math.max(rad, Math.hypot(p.cx - a.x, p.cz - a.z) + Math.hypot(p.length, p.width) / 2);
    if (xp) a._xp = xp;
    const bnd = det && det.boundary.length ? det.boundary : xp ? xp.boundary : [];
    if (det || xp) {
      a._det = det || null;
      // the whole aerodrome is graded to the field plane (the DEM predates LTFM's earthworks; piers / buildings
      // would otherwise sit in pre-construction hills): 250 m cells inside the boundary
      for (const r of bnd) {
        const ring = []; for (let i = 0; i + 1 < r.length; i += 2) ring.push(geo.toXZ(r[i], r[i + 1]));
        let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        for (const [x, z] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
        if ((x1 - x0) * (z1 - z0) > 2.5e8) continue; // guard: absurd boundaries
        for (let zz = z0; zz < z1; zz += 250) for (let xx = x0; xx < x1; xx += 250) {
          const mx = xx + 125, mz = zz + 125;
          if (!pip(ring, mx, mz) && !pip(ring, xx, zz) && !pip(ring, xx + 250, zz + 250) && !pip(ring, xx + 250, zz) && !pip(ring, xx, zz + 250)) continue;
          flat.push(rectOf(mx, mz, 0, 270, 270));
        }
      }
    }
    if (osmA) {
      a._osm = osmA;
      for (const q of flat) rad = Math.max(rad, Math.hypot(q.cx - a.x, q.cz - a.z) + Math.hypot(q.length, q.width) / 2);
      osmPavedMask(a);
      a._stands = xp && xp.starts.length
        ? xp.starts.filter((st) => st.type !== 'misc' || !xp.starts.some((q) => q.type !== 'misc')).map((st) => { const [x, z] = geo.toXZ(st.lat, st.lon); return { x, z, name: st.name, heading: st.hdg, clear: 60, cat: st.cat || '', gate: st.type === 'gate' }; })
        : osmStands(a, osmA, osm.taxiways.length);
      pickStartStands(a._stands);
      { const jet = ((xp && xp.facs) || []).filter((f) => /Jetway/i.test(f.d)), T = (jet.length ? jet.map((f) => f.ring) : det?.jetbridges || []).flatMap((r) => [geo.toXZ(r[0], r[1])].concat(jet.length ? [] : [geo.toXZ(r[r.length - 2], r[r.length - 1])])); pickGates(a._stands, T); }
      if (!spec.buildings.length) {
        // tower position for radios / tower view: centre of the largest apron, 40 m up
        const big = osmA.aprons.slice().sort((p, q) => q.area - p.area)[0];
        if (big) a.towerPos = [big.cx, elev + 40, big.cz];
      }
    }
    a._radius = rad + 50;
    out.push(a);
  }
  // large first (start list order, map labels)
  const rank = { large_airport: 0, medium_airport: 1, small_airport: 2 };
  out.sort((p, q) => rank[p.type] - rank[q.type] || q.runways[0].length - p.runways[0].length);
  return out;
}

// ---------------------------------------------------------------- OSM airside
// detailed layout -> the tile.json osmAirports shape (aprons: flat rings, taxiways: { w, pts }, stands: [lat, lon, ref])
function detailAsOsm(D) {
  const stands = [];
  for (const s of D.stands) { const p = s.p || (s.line && s.line.slice(-2)); if (p) stands.push([p[0], p[1], s.ref || '']); }
  return { aprons: D.aprons.map((a) => a.outer), taxiways: D.taxiways.map((t) => ({ w: t.w, pts: t.pts })), stands };
}
function osmAirside(osm, geo) {
  const aprons = [], taxi = [], flat = [];
  for (const r of osm.aprons) {
    const pts = [];
    for (let i = 0; i < r.length - 1; i += 2) pts.push(geo.toXZ(r[i], r[i + 1]));
    if (pts.length < 3) continue;
    let ar = 0, cx = 0, cz = 0;
    for (let i = 0; i < pts.length; i++) { const [x0, z0] = pts[i], [x1, z1] = pts[(i + 1) % pts.length]; const c = x0 * z1 - x1 * z0; ar += c; cx += (x0 + x1) * c; cz += (z0 + z1) * c; }
    if (Math.abs(ar) < 1) continue;
    cx /= 3 * ar; cz /= 3 * ar;
    aprons.push({ pts, cx, cz, area: Math.abs(ar / 2) });
    // flatten under the apron: its bounding box in the main axes, in strips of <= 250 m
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    for (let zz = z0; zz < z1; zz += 250) for (let xx = x0; xx < x1; xx += 250) {
      const xa = xx, xb = Math.min(x1, xx + 250), za = zz, zb = Math.min(z1, zz + 250);
      const mx = (xa + xb) / 2, mz = (za + zb) / 2;
      if (!pip(pts, mx, mz) && !pts.some(([x, z]) => x >= xa && x <= xb && z >= za && z <= zb)) continue;
      flat.push(rectOf(mx, mz, 0, zb - za + 40, xb - xa + 40));
    }
  }
  for (const t of osm.taxiways) {
    const pts = [];
    for (let i = 0; i < t.pts.length - 1; i += 2) pts.push(geo.toXZ(t.pts[i], t.pts[i + 1]));
    taxi.push({ w: t.w, pts });
    // flatten rects along the centre line, resampled to >= 60 m pieces (keeps the flatten pass cheap)
    const rs = [pts[0]];
    let accL = 0;
    for (let i = 1; i < pts.length; i++) { accL += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); if (accL >= 60 || i === pts.length - 1) { rs.push(pts[i]); accL = 0; } }
    for (let i = 0; i + 1 < rs.length; i++) {
      const [xa, za] = rs[i], [xb, zb] = rs[i + 1], L = Math.hypot(xb - xa, zb - za);
      if (L < 1) continue;
      flat.push(rectOf((xa + xb) / 2, (za + zb) / 2, (Math.atan2(xb - xa, -(zb - za)) * 180 / Math.PI + 360) % 360, L + 20, t.w + 30));
    }
  }
  const stands = (osm.stands || []).map(([la, lo, name]) => { const [x, z] = geo.toXZ(la, lo); return { x, z, name }; });
  return { aprons, taxi, flat, stands };
}
function pip(pts, x, z) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i], [xj, zj] = pts[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c;
  }
  return c;
}
// 4 m raster of the OSM paved areas (aprons 1, taxiways 2) around the airport, for groundAt
function osmPavedMask(a) {
  const o = a._osm, C = 4;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const p of o.aprons) for (const [x, z] of p.pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  for (const t of o.taxi) for (const [x, z] of t.pts) { x0 = Math.min(x0, x - 30); x1 = Math.max(x1, x + 30); z0 = Math.min(z0, z - 30); z1 = Math.max(z1, z + 30); }
  if (!isFinite(x0)) return;
  const W = Math.min(4000, Math.ceil((x1 - x0) / C) + 1), H = Math.min(4000, Math.ceil((z1 - z0) / C) + 1), m = new Uint8Array(W * H);
  for (const p of o.aprons) {
    let pz0 = Infinity, pz1 = -Infinity;
    for (const [, z] of p.pts) { pz0 = Math.min(pz0, z); pz1 = Math.max(pz1, z); }
    for (let r = Math.max(0, Math.floor((pz0 - z0) / C)); r <= Math.min(H - 1, Math.ceil((pz1 - z0) / C)); r++) {
      const z = z0 + (r + 0.5) * C, xs = [];
      for (let i = 0, j = p.pts.length - 1; i < p.pts.length; j = i++) { const [xi, zi] = p.pts[i], [xj, zj] = p.pts[j]; if ((zi > z) !== (zj > z)) xs.push(xi + (z - zi) / (zj - zi) * (xj - xi)); }
      xs.sort((u, v) => u - v);
      for (let k = 0; k + 1 < xs.length; k += 2) for (let c = Math.max(0, Math.ceil((xs[k] - x0) / C - 0.5)); c <= Math.min(W - 1, Math.floor((xs[k + 1] - x0) / C - 0.5)); c++) m[r * W + c] = 1;
    }
  }
  for (const t of o.taxi) for (let i = 0; i + 1 < t.pts.length; i++) {
    const [xa, za] = t.pts[i], [xb, zb] = t.pts[i + 1], L = Math.hypot(xb - xa, zb - za), n = Math.ceil(L / 2), hw = t.w / 2 + 1.5;
    for (let k = 0; k <= n; k++) {
      const x = xa + (xb - xa) * k / n, z = za + (zb - za) * k / n;
      for (let r = Math.max(0, Math.floor((z - hw - z0) / C)); r <= Math.min(H - 1, Math.floor((z + hw - z0) / C)); r++) for (let c = Math.max(0, Math.floor((x - hw - x0) / C)); c <= Math.min(W - 1, Math.floor((x + hw - x0) / C)); c++) {
        const dx = x0 + (c + 0.5) * C - x, dz = z0 + (r + 0.5) * C - z;
        if (dx * dx + dz * dz <= hw * hw && !m[r * W + c]) m[r * W + c] = 2;
      }
    }
  }
  a._osmMask = { x0, z0, W, H, C, m };
}
// player ramp starts (main.js buildStarts) are kept free of static aircraft / ground vehicles (aptgen.js): up to 7
// stands for narrow-bodies and light aircraft (start = 's', remote / tie-down stands first, spread >= 70 m) and up to
// 3 wide-body stands (start = 'b', ICAO category E / F, >= 140 m apart)
function pickStartStands(st) {
  const far = (s, list, d) => list.every((q) => Math.hypot(q.x - s.x, q.z - s.z) >= d);
  const S = [], B = [];
  const order = st.slice().sort((p, q) => (!!p.gate - !!q.gate) || (p.name || '').localeCompare(q.name || '', 'en', { numeric: true }));
  for (const s of order) if (/[EF]/.test(s.cat || "") && B.length < Math.min(3, Math.ceil(st.length / 8)) && far(s, B, 140)) { s.start = 'b'; B.push(s); }
  for (const s of order) if (!s.start && s.clear >= 35 && !/[EF]/.test(s.cat || "") && S.length < Math.min(7, Math.max(2, Math.ceil(st.length / 3))) && far(s, S.concat(B), 70)) { s.start = 's'; S.push(s); }
}
// contact gates with a passenger bridge on the port side as extra starts: up to 5 for narrow-bodies ('g'), 3 for wide-bodies ('G')
function pickGates(st, T) {
  const G = { g: [], G: [] };
  for (const s of st) {
    if (!s.gate || s.start || G.g.length + G.G.length >= 8) continue;
    const kind = /[EF]/.test(s.cat || '') ? 'G' : 'g', h = s.heading * Math.PI / 180, px = -Math.cos(h), pz = -Math.sin(h); // port
    if (G[kind].length >= (kind === 'g' ? 5 : 3) || st.some((q) => q.start && Math.hypot(q.x - s.x, q.z - s.z) < 90)) continue;
    const cx = s.x + px * 5, cz = s.z + pz * 5;
    if (!T.some(([x, z]) => { const d = Math.hypot(x - cx, z - cz); return d > 9 && d < 36 && (x - cx) * px + (z - cz) * pz > 5; })) continue;
    s.start = kind; G[kind].push(s);
  }
}
// 0 = not paved, 1 = apron (concrete), 2 = taxiway (asphalt)
export function osmPavedAt(a, x, z) {
  const k = a._osmMask;
  if (!k) return 0;
  const c = Math.floor((x - k.x0) / k.C), r = Math.floor((z - k.z0) / k.C);
  return c < 0 || r < 0 || c >= k.W || r >= k.H ? 0 : k.m[r * k.W + c];
}
// ramp starts at the OSM parking positions: nose away from the nearest taxiway (towards the terminal)
function osmStands(a, o) {
  const out = [];
  for (const s of o.stands) {
    if (osmPavedAt(a, s.x, s.z) !== 1) continue;
    let bd = Infinity, bx = 0, bz = 0;
    for (const t of o.taxi) for (let i = 0; i + 1 < t.pts.length; i++) {
      const [xa, za] = t.pts[i], [xb, zb] = t.pts[i + 1], ex = xb - xa, ez = zb - za, l2 = ex * ex + ez * ez || 1;
      const f = Math.max(0, Math.min(1, ((s.x - xa) * ex + (s.z - za) * ez) / l2)), px = xa + ex * f, pz = za + ez * f, d = Math.hypot(s.x - px, s.z - pz);
      if (d < bd) { bd = d; bx = px; bz = pz; }
    }
    if (bd < 25 || bd > 160) continue;
    out.push({ x: s.x, z: s.z, name: s.name, heading: (Math.atan2(s.x - bx, -(s.z - bz)) * 180 / Math.PI + 360) % 360, clear: bd });
  }
  return out;
}

export function buildEarthNavaids(metas, geo, airports, groundH) {
  const nav = [];
  const allow = allowed();
  for (const m of metas) for (const n of m.navaids) {
    if (allow && n.airport && !allow.has(n.airport)) continue; // navaids of airports that are not shown
    const [x, z] = geo.toXZ(n.lat, n.lon);
    nav.push({ type: n.type, id: n.id, name: n.name, freq: n.freq, x, z, elev: n.elevFt * FT || Math.max(groundH(x, z), 0),
      range: n.type === 'NDB' ? 46000 : 74000, course: null, gsAngle: null, threshold: null, airport: n.airport });
  }
  // synthesised ILS: one channel per runway end, unique within 250 km where possible (108.10 .. 111.95, odd tenths
  // + 50 kHz = 40 channels; beyond that the channel whose nearest use is farthest away), idents unique
  const FREQS = [];
  for (let k = 0; k < 40; k++) FREQS.push(+(108.1 + Math.floor(k / 2) * 0.2 + (k % 2) * 0.05).toFixed(2));
  const placed = []; // { freq, x, z }
  const idents = new Set(nav.map((n) => n.id));
  for (const a of airports) {
    a._rw.forEach((r) => {
      if (!r.spec.ils[0] && !r.spec.ils[1]) return;
      const f = frame(r.heading);
      for (const end of [0, 1]) {
        if (!r.spec.ils[end]) continue;
        // catalogue table (tools/earth/airport_catalog.mjs: unique idents, same channel >= ~270 km apart)
        const ce = CATALOG?.get(a.id)?.ils.find((q) => q.rwy === r.ends[end]);
        // otherwise: frequency preferred by hash, else the channel whose nearest use is farthest away (the receiver
        // tunes the nearest station on a frequency, so both ends of a runway need different channels)
        let best = ce ? { fr: ce.freq, d: Infinity } : null;
        const h0 = hash(a.id + r.ends[end]) % 40;
        for (let k = 0; k < 40 && !ce; k++) {
          const fr = FREQS[(h0 + k) % 40];
          let dmin = Infinity;
          for (const p of placed) if (p.freq === fr) dmin = Math.min(dmin, Math.hypot(p.x - r.cx, p.z - r.cz));
          if (dmin > 250000) { best = { fr, d: dmin }; break; }
          if (!best || dmin > best.d) best = { fr, d: dmin };
        }
        const freq = best.fr;
        placed.push({ freq, x: r.cx, z: r.cz });
        const sg = end === 0 ? 1 : -1;
        const dsp = (r.disp && r.disp[end]) || 0; // displaced threshold: glide path from the painted threshold
        const thx = r.cx - f.dx * sg * (r.length / 2 - dsp), thz = r.cz - f.dz * sg * (r.length / 2 - dsp);
        const course = (r.heading + (end ? 180 : 0)) % 360;
        const lx = r.cx + f.dx * sg * (r.length / 2 + 300), lz = r.cz + f.dz * sg * (r.length / 2 + 300);
        // ident: I + last two ICAO letters + runway number (+ side letter when it fits), made unique
        const rn = r.ends[end].replace(/[^0-9LRC]/g, '');
        let id = ce ? ce.id : /[LRC]/.test(rn) ? 'I' + a.id[3] + rn : 'I' + a.id.slice(2, 4) + rn; // IAC03L / IBA05
        if (!ce && idents.has(id)) id = ('I' + a.id[2] + rn).slice(0, 5);
        for (let k = 0; !ce && idents.has(id) && k < 26; k++) id = ('I' + String.fromCharCode(65 + k) + rn).slice(0, 5);
        idents.add(id);
        const te = a.elev + fieldOffset(a, thx, thz);
        nav.push({ type: 'ILS', id, name: `${a.name} ILS ${r.ends[end]}`, freq, x: lx, z: lz, elev: te, range: 33000, course, gsAngle: 3, threshold: [thx, te + 0.05, thz], airport: a.id, runway: r.ends[end], synthetic: true });
        nav.push({ type: 'DME', id, name: `${a.name} DME ${r.ends[end]}`, freq, x: lx, z: lz, elev: te, range: 33000, course: null, gsAngle: null, threshold: null, airport: a.id });
      }
    });
  }
  return nav;
}
