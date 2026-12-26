// Navigation receivers: VOR/LOC/GS (NAV1/NAV2), DME, marker beacons, ADF, GPS nearest airport.
// World frame: north = -Z, east = +X, magnetic variation = 0.
import { DEG, FT, NM, clamp, wrap180, wrap360, bearing, morse } from './util.js';

const VOR_FS = 10; // deg full-scale CDI deflection (VOR)
const LOC_FS = 2.5; // deg (localizer)
const GS_FS = 0.7; // deg (glideslope)

// Radio horizon (m) between an antenna at hAc ft and a station at hSt ft (both above the station ground).
const losRange = (hAcFt, hStFt = 20) => 1.23 * (Math.sqrt(Math.max(0, hAcFt)) + Math.sqrt(hStFt)) * NM;

const sameFreq = (a, b, tol) => Math.abs(a - b) < tol;

export function inRange(nav, pos) {
  const d = Math.hypot(pos[0] - nav.x, pos[2] - nav.z);
  const hRel = (pos[1] - (nav.elev || 0)) * FT;
  const range = Math.min(nav.range || 40 * NM, losRange(hRel));
  return { ok: d <= range, d };
}

// Find the tuned station for a NAV receiver (VOR, VORDME, ILS) at `freq` MHz; nearest in range wins.
export function tuneNav(navaids, freq, pos) {
  let best = null, bestD = Infinity;
  for (const n of navaids) {
    if (n.type !== 'VOR' && n.type !== 'VORDME' && n.type !== 'ILS' && n.type !== 'LOC') continue;
    if (!sameFreq(n.freq, freq, 0.004)) continue;
    const r = inRange(n, pos);
    if (r.ok && r.d < bestD) { best = n; bestD = r.d; }
  }
  return best;
}

function dmeFor(navaids, station, freq, pos) {
  let src = null;
  if (station && (station.type === 'VORDME' || ((station.type === 'ILS' || station.type === 'LOC') && station.dme !== false))) src = station;
  if (!src) {
    for (const n of navaids) {
      if (n.type === 'DME' && sameFreq(n.freq, freq, 0.004) && inRange(n, pos).ok) { src = n; break; }
    }
  }
  if (!src) return null;
  if (!inRange(src, pos).ok) return null;
  return Math.hypot(pos[0] - src.x, pos[1] - (src.elev || 0) - 5, pos[2] - src.z) / NM;
}

// Glideslope antenna: ~300 m past the threshold along the landing direction (aim point / TCH ~50 ft).
export function gsAntenna(ils) {
  if (!ils.threshold) return null;
  const c = (ils.course || 0) * DEG;
  const d = [Math.sin(c), 0, -Math.cos(c)];
  const t = ils.threshold;
  return [t[0] + d[0] * 300, t[1], t[2] + d[2] * 300];
}

const blank = (freq) => ({ freq, ident: '', morse: '', name: '', type: '', valid: false, cdi: 0, cdiRaw: 0, toFrom: 'OFF', isLoc: false,
  gs: 0, gsRaw: 0, gsValid: false, dme: null, radial: null, distance: null, backCourse: false, course: null });

// Compute one NAV receiver. obs in deg. Returns the readout object (cdi > 0 = needle right = fly right,
// gs > 0 = needle up = fly up / aircraft below the glidepath).
export function navReceiver(navaids, freq, obs, pos, powered) {
  const out = blank(freq);
  if (!powered) return out;
  const st = tuneNav(navaids, freq, pos);
  out.dme = dmeFor(navaids, st, freq, pos);
  if (!st) return out;
  out.ident = st.id || '';
  out.morse = morse(st.id);
  out.name = st.name || '';
  out.type = st.type;
  const radial = bearing(st.x, st.z, pos[0], pos[2]); // from station to aircraft
  const dist = Math.hypot(pos[0] - st.x, pos[2] - st.z);
  out.radial = radial;
  out.distance = dist;
  if (st.type === 'ILS' || st.type === 'LOC') {
    out.isLoc = true;
    const crs = st.course || 0;
    out.course = crs;
    const front = wrap180(radial - (crs + 180)); // deviation seen from the front course side
    const isFront = Math.abs(front) <= 90;
    let dev;
    if (isFront) dev = front; // + = aircraft left of course (flying the course inbound)... sign handled below
    else dev = wrap180(radial - crs);
    if (Math.abs(dev) > 35 && dist > 2 * NM) return out; // outside the localizer coverage sector
    out.valid = true;
    out.backCourse = !isFront;
    // Needle: front side cdi = dev/FS (aircraft right of course -> dev < 0 -> needle left).
    // Back side: same physical signal -> reverse sensing when flying the back course inbound.
    const raw = isFront ? dev / LOC_FS : -dev / LOC_FS;
    out.cdiRaw = raw;
    out.cdi = clamp(raw, -1, 1);
    out.toFrom = isFront ? 'TO' : 'FROM';
    // Glideslope
    const ant = gsAntenna(st);
    if (ant && isFront) {
      const dx = pos[0] - ant[0], dz = pos[2] - ant[2];
      const c = crs * DEG;
      const along = -(dx * Math.sin(c) - dz * Math.cos(c)); // distance before the antenna (m)
      const h = pos[1] - ant[1];
      const theta = Math.atan2(h, Math.max(1, along)) / DEG;
      const gsA = st.gsAngle || 3;
      out.gsAngle = gsA;
      if (along > 50 && along < 10 * NM && Math.abs(dev) < 10 && theta > 0.3 * gsA && theta < 1.9 * gsA) {
        out.gsValid = true;
        out.gsRaw = (gsA - theta) / GS_FS;
        out.gs = clamp(out.gsRaw, -1, 1);
        out.gsHeight = along * (Math.tan(theta * DEG) - Math.tan(gsA * DEG)); // m above the glidepath
        out.gsAlong = along;
      }
    }
    return out;
  }
  // VOR
  out.valid = true;
  out.course = obs;
  const d = wrap180(radial - obs);
  const overhead = dist < Math.max(300, (pos[1] - (st.elev || 0)) * 0.7);
  if (Math.abs(d) <= 90) {
    out.toFrom = 'FROM';
    out.cdiRaw = -d / VOR_FS;
  } else {
    out.toFrom = 'TO';
    out.cdiRaw = wrap180(radial - obs - 180) / VOR_FS;
  }
  if (Math.abs(Math.abs(d) - 90) < 2 || overhead) out.toFrom = 'OFF';
  out.cdi = clamp(out.cdiRaw, -1, 1);
  return out;
}

// Marker beacons for every ILS: world-provided OM/MM/IM navaids, else synthesized on the approach course.
export function markerPositions(navaids) {
  const list = [];
  const explicit = navaids.filter((n) => n.type === 'OM' || n.type === 'MM' || n.type === 'IM');
  for (const n of explicit) list.push({ kind: n.type, x: n.x, z: n.z, elev: n.elev || 0, course: n.course || 0 });
  for (const ils of navaids) {
    if (ils.type !== 'ILS' || !ils.threshold) continue;
    if (explicit.some((m) => m.airport && m.airport === ils.airport)) continue;
    const c = (ils.course || 0) * DEG;
    const d = [Math.sin(c), -Math.cos(c)];
    const t = ils.threshold;
    for (const [kind, nm] of [['OM', 4], ['MM', 0.5], ['IM', 0.15]]) {
      list.push({ kind, x: t[0] - d[0] * nm * NM, z: t[2] - d[1] * nm * NM, elev: t[1], course: ils.course || 0 });
    }
  }
  return list;
}

export function markers(list, pos, powered) {
  const out = { outer: false, middle: false, inner: false };
  if (!powered) return out;
  for (const m of list) {
    const h = pos[1] - m.elev;
    if (h < 0) continue;
    const dx = pos[0] - m.x, dz = pos[2] - m.z;
    const c = m.course * DEG;
    const along = dx * Math.sin(c) - dz * Math.cos(c);
    const cross = dx * Math.cos(c) + dz * Math.sin(c);
    // Fan beam: narrow along the course (+-~20 deg), wide across it.
    if (Math.abs(along) < 60 + h * 0.36 && Math.abs(cross) < 400 + h * 1.5) {
      if (m.kind === 'OM') out.outer = true;
      else if (m.kind === 'MM') out.middle = true;
      else out.inner = true;
    }
  }
  return out;
}

export function adfReceiver(navaids, freqKHz, pos, trueHeading, powered) {
  const out = { valid: false, bearing: 0, ident: '', morse: '', freq: freqKHz };
  if (!powered) return out;
  let best = null, bestD = Infinity;
  for (const n of navaids) {
    if (n.type !== 'NDB' || Math.abs(n.freq - freqKHz) > 0.6) continue;
    const d = Math.hypot(pos[0] - n.x, pos[2] - n.z);
    if (d <= (n.range || 25 * NM) && d < bestD) { best = n; bestD = d; }
  }
  if (!best) return out;
  out.valid = true;
  out.ident = best.id || '';
  out.morse = morse(best.id);
  out.bearing = wrap360(bearing(pos[0], pos[2], best.x, best.z) - trueHeading);
  out.distance = bestD / NM;
  return out;
}

export function gpsNearest(world, pos, gsKt, powered) {
  const out = { id: '', name: '', dist: null, brg: null, ete: null, eteText: '--:--', valid: false };
  if (!powered || !world) return out;
  let ap = null, d = Infinity;
  if (typeof world.nearestAirport === 'function') {
    const r = world.nearestAirport(pos[0], pos[2]);
    if (r && r.airport) { ap = r.airport; d = Math.hypot(ap.x - pos[0], ap.z - pos[2]); }
  } else if (world.airports) {
    for (const a of world.airports) {
      const dd = Math.hypot(a.x - pos[0], a.z - pos[2]);
      if (dd < d) { d = dd; ap = a; }
    }
  }
  if (!ap) return out;
  out.valid = true;
  out.id = ap.id;
  out.name = ap.name || '';
  out.dist = d / NM;
  out.brg = bearing(pos[0], pos[2], ap.x, ap.z);
  if (gsKt > 5) {
    out.ete = (out.dist / gsKt) * 60; // minutes
    const s = Math.round(out.ete * 60);
    out.eteText = `${Math.floor(s / 3600) ? Math.floor(s / 3600) + ':' : ''}${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }
  return out;
}
