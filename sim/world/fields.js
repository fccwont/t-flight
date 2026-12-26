// Procedural field parcels (warped Voronoi + strip subdivision), hedgerows, farm tracks, country lanes,
// woodlots and farmsteads. The same functions exist in GLSL (terrain shader) and JS (tree / building
// placement), so hedgerow trees stand on the drawn hedges and lanes stay clear of trees.
import { sampleTile } from './noise.js';

export const FIELD_CELL = 195;   // m, mean parcel size
export const LANE_CELL = 1150;   // m, country-lane network cell
export const WOOD_T = 0.955;     // parcel hash above -> woodlot
export const FARM_T0 = 0.925, FARM_T1 = 0.95; // parcel hash in [T0,T1) -> farmstead at the parcel site

export const GLSL_FIELDS = /* glsl */ `
const float FIELD_CELL = ${FIELD_CELL.toFixed(1)};
const float LANE_CELL = ${LANE_CELL.toFixed(1)};
bool voroWide = true;
vec2 fWarp(vec2 P, float sc, float amp) {
  return (vec2(textureLod(uNoise, P / sc, 0.0).b, textureLod(uNoise, P / sc + vec2(0.5, 0.25), 0.0).b) - 0.5) * amp;
}
// Voronoi with exact border distance (cell units). cid: cell id, nid: neighbour across the nearest border, site: cell site
float voro(vec2 x, out vec2 cid, out vec2 nid, out vec2 site) {
  vec2 n = floor(x), f = x - n;
  vec2 mg = vec2(0.0), mr = vec2(0.0);
  float md = 8.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = vec2(float(i), float(j));
    vec2 o = hash22(n + g) * 0.84 + 0.08;
    vec2 r = g + o - f;
    float d = dot(r, r);
    if (d < md) { md = d; mr = r; mg = g; }
  }
  md = 8.0; vec2 nb = n;
#ifdef HQ
  // exact border distance (5x5) only close up: from a distance the 3x3 search is indistinguishable
  int R = voroWide ? 2 : 1;
  for (int j = -R; j <= R; j++) for (int i = -R; i <= R; i++) {
#else
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
#endif
    vec2 g = mg + vec2(float(i), float(j));
    vec2 o = hash22(n + g) * 0.84 + 0.08;
    vec2 r = g + o - f;
    vec2 dr = r - mr;
    if (dot(dr, dr) > 1e-5) {
      float d = dot(0.5 * (mr + r), normalize(dr));
      if (d < md) { md = d; nb = n + g; }
    }
  }
  cid = n + mg; nid = nb; site = x + mr;
  return md;
}
// field parcel at P. returns edge distance (m) to the parcel border; out: parcel/sub-parcel ids, strip coordinate, edge hash
struct Field { float edge; float strip; float edgeH; float cellH; vec2 cid; vec2 sub; float s; vec2 dir; vec2 site; };
Field fieldAt(vec2 P) {
  Field F;
  vec2 Q = P + fWarp(P, 1700.0, 55.0);
  vec2 cid, nid, site;
  F.edge = voro(Q / FIELD_CELL, cid, nid, site) * FIELD_CELL;
  F.cid = cid; F.site = site * FIELD_CELL;
  F.cellH = hash12(cid + 0.37);
  F.edgeH = hash12(cid + nid + 11.3);
  float ang = hash12(cid + 3.1) * 3.14159;
  F.dir = vec2(cos(ang), sin(ang));
  F.s = dot(Q - F.site, F.dir);
  F.sub = cid; F.strip = 1e4;
  if (F.cellH < 0.62) {
    float w = mix(30.0, 95.0, hash12(cid + 5.7));
    float sf = F.s / w, si = floor(sf);
    F.sub = cid + vec2(si * 0.618, si * 1.37);
    F.strip = min(sf - si, 1.0 - (sf - si)) * w;
  }
  return F;
}
// distance (m) to the nearest country lane (1e4 if none nearby)
float laneDist(vec2 P) {
  vec2 Q = P + fWarp(P, 5300.0, 500.0);
  vec2 cid, nid, site;
  float e = voro(Q / LANE_CELL, cid, nid, site) * LANE_CELL;
  return hash12(cid + nid + 4.7) < 0.62 ? e : 1e4;
}
`;

// ---------------------------------------------------------------- JS mirror (float32-emulated hashes)
const f32 = Math.fround;
const fract = (x) => x - Math.floor(x);
export function hash12(px, py) {
  let ax = fract(f32(px * f32(0.1031))), ay = fract(f32(py * f32(0.1031))), az = ax;
  const d = f32(f32(ax * f32(ay + 33.33)) + f32(ay * f32(az + 33.33)) + f32(az * f32(ax + 33.33)));
  ax = f32(ax + d); ay = f32(ay + d); az = f32(az + d);
  return fract(f32(f32(ax + ay) * az));
}
export function hash22(px, py, out) {
  let ax = fract(f32(px * f32(0.1031))), ay = fract(f32(py * f32(0.1030))), az = fract(f32(px * f32(0.0973)));
  const d = f32(f32(ax * f32(ay + 33.33)) + f32(ay * f32(az + 33.33)) + f32(az * f32(ax + 33.33)));
  ax = f32(ax + d); ay = f32(ay + d); az = f32(az + d);
  out[0] = fract(f32(f32(ax + ay) * az));
  out[1] = fract(f32(f32(ax + az) * ay));
  return out;
}

const _o = [0, 0];
function voro(x, y, res) {
  const nx = Math.floor(x), ny = Math.floor(y), fx = x - nx, fy = y - ny;
  let md = 8, mgx = 0, mgy = 0, mrx = 0, mry = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    hash22(nx + i, ny + j, _o);
    const rx = i + _o[0] * 0.84 + 0.08 - fx, ry = j + _o[1] * 0.84 + 0.08 - fy;
    const d = rx * rx + ry * ry;
    if (d < md) { md = d; mrx = rx; mry = ry; mgx = i; mgy = j; }
  }
  md = 8; let nbx = nx, nby = ny;
  // 3x3 around the nearest cell (the shader uses 5x5; differences are rare and only shift a border slightly)
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const gx = mgx + i, gy = mgy + j;
    hash22(nx + gx, ny + gy, _o);
    const rx = gx + _o[0] * 0.84 + 0.08 - fx, ry = gy + _o[1] * 0.84 + 0.08 - fy;
    const dx = rx - mrx, dy = ry - mry, l2 = dx * dx + dy * dy;
    if (l2 > 1e-5) {
      const l = Math.sqrt(l2), d = (0.5 * (mrx + rx) * dx + 0.5 * (mry + ry) * dy) / l;
      if (d < md) { md = d; nbx = nx + gx; nby = ny + gy; }
    }
  }
  res.cx = nx + mgx; res.cy = ny + mgy; res.nx = nbx; res.ny = nby; res.sx = x + mrx; res.sy = y + mry;
  return md;
}

export class FieldMap {
  constructor(noiseData, noiseSize) { this.nd = noiseData; this.ns = noiseSize; this._v = {}; }
  warp(x, z, sc, amp) {
    const nd = this.nd, ns = this.ns;
    return [(sampleTile(nd, ns, x / sc, z / sc, 2) - 0.5) * amp, (sampleTile(nd, ns, x / sc + 0.5, z / sc + 0.25, 2) - 0.5) * amp];
  }
  // { edge (m), edgeH, cellH, site:[x,z] (warped space), hedge, track, wood, farmstead }
  field(x, z) {
    const w = this.warp(x, z, 1700, 55), v = this._v;
    const e = voro((x + w[0]) / FIELD_CELL, (z + w[1]) / FIELD_CELL, v) * FIELD_CELL;
    const cellH = hash12(v.cx + 0.37, v.cy + 0.37), edgeH = hash12(v.cx + v.nx + 11.3, v.cy + v.ny + 11.3);
    return { edge: e, edgeH, cellH, siteX: v.sx * FIELD_CELL - w[0], siteZ: v.sy * FIELD_CELL - w[1], cx: v.cx, cy: v.cy,
      hedge: edgeH < 0.45, track: edgeH >= 0.45 && edgeH < 0.58, wood: cellH > WOOD_T, farmstead: cellH >= FARM_T0 && cellH < FARM_T1 };
  }
  laneDist(x, z) {
    const w = this.warp(x, z, 5300, 500), v = this._v;
    const e = voro((x + w[0]) / LANE_CELL, (z + w[1]) / LANE_CELL, v) * LANE_CELL;
    return hash12(v.cx + v.nx + 4.7, v.cy + v.ny + 4.7) < 0.62 ? e : 1e4;
  }
}
