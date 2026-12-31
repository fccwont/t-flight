// Detailed airport generator for the earth world (docs/EARTH_WORLD.md "Airport generator"): turns an OSM airport
// layout (scenery/earth/airports/<ICAO>.json.gz, tools/earth/bake_airports.mjs) into
//  * pavement: taxiway ribbons with round joins + junction fillets, aprons (polygons with holes), car parks —
//    asphalt / concrete shader with slab joints, patches, tyre and oil staining
//  * crisp markings as AA line geometry: taxiway centre + edge lines, runway hold-short (pattern A), stand lead-in
//    lines, stop bars, wingtip clearance lines
//  * the aerodrome grounds: a mask texture the terrain shader uses to replace the satellite photo by mown grass inside
//    the boundary (and paved underlay below the pavement) — LTFM's 2017 construction site disappears
//  * buildings: OSM footprints extruded (terminal glass curtain walls, hangar cladding + doors, offices, car-park
//    decks), a control tower, jet bridges, rooftop plant
//  * static airliners at the stands (assets/models/static/airliners.bin: textured, 3 LODs, instanced), ground
//    equipment, cars on the car parks
//  * night: taxiway centre (green) / edge (blue) lights, apron flood light masts, tower beacon
// Built lazily within BUILD_R of the camera, dropped beyond DROP_R. Runways themselves come from AirportBuilder
// (sim/world/airports.js) with the OSM runway geometry (sim/world/earth/airports.js detailRunways).
import * as THREE from 'three';
import { extendStandard } from '../shaderlib.js';
import { LightSet, MODE } from '../lights.js';
import { fieldOffset } from './airports.js';
import { liveryMaterials, liveryList, carriersOf, getLiveryTexture } from '../../aircraft/liveries.js';
import { GSE_AC, placeGSE, buildGSE, gseLod, gseCheck } from './aptgse.js';
import { loadFGSE } from './fgse.js';
import { depotFrames, depotPads } from './depot.js';
import { HR, CAB, GAP, feetOf, buildBridges } from './jetway.js';
import { buildGseGarage } from '../gse.js';
import { vdgs } from './aptdecor.js';
import { POOL_PARS, POOL_EMIS, POOL_COL, poolUniforms, paintPools, mast, decor, xpCars, carMeshes } from './aptdecor.js';

const BUILD_R = 22000, DROP_R = 32000;
const PAVE_TOP = 0.06; // pavement polygons are lifted 0.03-0.06 m above the field plane (_xpGround)
const hashS = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const rnd = (seed) => { let s = seed >>> 0 || 1; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const lin = (r, g, b) => [r, g, b].map((c) => Math.pow(c / 255, 2.2));

// ------------------------------------------------------------------------------------------------ loading
async function gunzipJson(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  const buf = new Uint8Array(await r.arrayBuffer());
  if (buf[0] !== 0x1f || buf[1] !== 0x8b) return JSON.parse(new TextDecoder().decode(buf));
  const ds = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
  return JSON.parse(await new Response(ds).text());
}
// catalogue (scenery/earth/airports/catalog.json, tools/earth/airport_catalog.mjs): shown airports, Turkish names,
// provinces, invented ILS table. Only the layouts of airports in the installed tiles are fetched (metas = tile.json).
export async function loadAirportDetails(base, metas = null) {
  const out = new Map();
  out.catalog = null;
  try {
    const c = await (await fetch(base + 'airports/catalog.json')).json();
    out.catalog = new Map(c.airports.map((a) => [a.icao, a]));
  } catch (e) { /* no catalogue: EARTH_AIRPORTS fallback */ }
  const here = metas ? new Set(metas.flatMap((m) => (m.airports || []).map((a) => a.ident))) : null;
  const want = (id) => (!here || here.has(id)) && (!out.catalog || out.catalog.has(id) || /[?&]earthApts=ALL/.test(location.search));
  try {
    const idx = await (await fetch(base + 'airports/index.json')).json();
    await Promise.all(idx.airports.filter(want).map(async (id) => { try { out.set(id, await gunzipJson(`${base}airports/${id}.json.gz`)); } catch (e) { console.warn('airport detail', id, e); } }));
  } catch (e) { /* no detailed airports installed */ }
  // X-Plane Scenery Gateway layouts (tools/earth/bake_xpgw.mjs, GPL): the primary ground source where present
  out.xp = new Map();
  try {
    const idx = await (await fetch(base + 'airports/xp/index.json')).json();
    await Promise.all(idx.airports.filter(want).map(async (id) => { try { out.xp.set(id, await gunzipJson(`${base}airports/xp/${id}.json.gz`)); } catch (e) { console.warn('airport xp', id, e); } }));
  } catch (e) { /* none */ }
  return out;
}

let modelsP = null;
export function loadModels() {
  modelsP ||= (async () => {
    const buf = await (await fetch(new URL('../../../assets/models/static/airliners.bin', import.meta.url).href)).arrayBuffer();
    const jl = new DataView(buf).getUint32(0, true), meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, jl)));
    const base = 4 + jl, out = {};
    for (const m of meta.models) {
      out[m.name] = { len: m.len, span: m.span, liv: m.liv || 0, tex: m.tex || [], texSize: m.texSize || 512, lods: m.lods.map((l) => {
        let o = base + l.off;
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(buf, o, l.nv * 3), 3)); o += l.nv * 12;
        o += l.nv * 4; // Int8 normals (xyz + pad), set below as an interleaved view
        g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(buf, o, l.nv * 4), 4, true)); o += l.nv * 4;
        g.setIndex(new THREE.BufferAttribute(l.i32 ? new Uint32Array(buf, o, l.ni) : new Uint16Array(buf, o, l.ni), 1));
        // Int8 normals are stored xyz + pad: expose as a 3-component interleaved view
        const n8 = new Int8Array(buf, base + l.off + l.nv * 12, l.nv * 4);
        g.setAttribute('normal', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(n8, 4), 3, 0, true));
        // livery parts (tools/gltf/pack_static_ac.mjs LIV): UVs + material slot 1..7 (0 = vertex colour only)
        if (l.uvOff != null) {
          g.setAttribute('aLUv', new THREE.BufferAttribute(new Float32Array(buf, base + l.uvOff, l.nv * 2), 2));
          g.setAttribute('aSlot', new THREE.BufferAttribute(new Uint8Array(buf, base + l.slotOff, l.nv), 1));
        }
        g.computeBoundingSphere();
        return g;
      }) };
      const P = out[m.name].lods[0].attributes.position.array;
      // lowest vertex (gear / nacelle) -> ground contact offset (the b779 pack sits 0.68 m above its origin)
      let yLow = Infinity; for (let i = 1; i < P.length; i += 3) yLow = Math.min(yLow, P[i]);
      out[m.name].minY = yLow;
    }
    return out;
  })();
  return modelsP;
}

// the models' own textures (assets/models/static/<model>_<layer>.webp) as one array texture per model, loaded on first use
let dummyA = null;
const baseDummy = () => (dummyA ||= Object.assign(new THREE.DataArrayTexture(new Uint8Array([200, 200, 200, 255]), 1, 1, 1), { needsUpdate: true }));
const baseTex = {};
function baseTextures(m, model) {
  if (!m || !m.tex.some(Boolean)) return Promise.resolve(null);
  return (baseTex[model] ||= (async () => {
    const S = m.texSize, d = new Uint8Array(S * S * 4 * m.tex.length), cv = new OffscreenCanvas(S, S), g = cv.getContext('2d', { willReadFrequently: true });
    await Promise.all(m.tex.map(async (f, k) => {
      if (!f) return;
      const bmp = await createImageBitmap(await (await fetch(new URL('../../../assets/models/static/' + f, import.meta.url))).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      g.clearRect(0, 0, S, S); g.drawImage(bmp, 0, 0, S, S); bmp.close();
      d.set(g.getImageData(0, 0, S, S).data, k * S * S * 4);
    }));
    const t = new THREE.DataArrayTexture(d, S, S, m.tex.length);
    t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
    t.onUpdate = () => { t.image = { width: S, height: S, depth: m.tex.length, data: null }; t.onUpdate = null; };
    return t;
  })());
}

// ------------------------------------------------------------------------------------------------ geometry utils
function pip(pts, x, z) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i], [xj, zj] = pts[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c;
  }
  return c;
}
const ringArea = (r) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j][0] * r[i][1] - r[i][0] * r[j][1]; return a / 2; };
function segDist(px, pz, ax, az, bx, bz) {
  const ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez || 1, f = Math.max(0, Math.min(1, ((px - ax) * ex + (pz - az) * ez) / l2));
  const x = ax + ex * f, z = az + ez * f;
  return [Math.hypot(px - x, pz - z), x, z, f];
}
// raster (2 m) of the paved surfaces: 0 none, 1 apron, 2 taxiway, 3 runway, 4 car park / landside
class Raster {
  constructor(x0, z0, x1, z1, C = 2) { this.C = C; this.x0 = x0; this.z0 = z0; this.W = Math.ceil((x1 - x0) / C) + 1; this.H = Math.ceil((z1 - z0) / C) + 1; this.m = new Uint8Array(this.W * this.H); }
  at(x, z) { const c = Math.floor((x - this.x0) / this.C), r = Math.floor((z - this.z0) / this.C); return c < 0 || r < 0 || c >= this.W || r >= this.H ? 0 : this.m[r * this.W + c]; }
  tri(ax, az, bx, bz, cx, cz, v, over = true) {
    const C = this.C, x0 = this.x0, z0 = this.z0;
    const c0 = Math.max(0, Math.floor((Math.min(ax, bx, cx) - x0) / C)), c1 = Math.min(this.W - 1, Math.ceil((Math.max(ax, bx, cx) - x0) / C));
    const r0 = Math.max(0, Math.floor((Math.min(az, bz, cz) - z0) / C)), r1 = Math.min(this.H - 1, Math.ceil((Math.max(az, bz, cz) - z0) / C));
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(d) < 1e-9) return;
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const px = x0 + (c + 0.5) * C, pz = z0 + (r + 0.5) * C;
      const l1 = ((bz - cz) * (px - cx) + (cx - bx) * (pz - cz)) / d, l2 = ((cz - az) * (px - cx) + (ax - cx) * (pz - cz)) / d;
      if (l1 < -0.02 || l2 < -0.02 || l1 + l2 > 1.02) continue;
      const k = r * this.W + c;
      if (over || !this.m[k]) this.m[k] = v;
    }
  }
}

// vertex buffers with a fixed attribute layout
class Buf {
  constructor(attrs) { this.attrs = attrs; this.P = []; this.N = []; this.A = {}; for (const [k] of attrs) this.A[k] = []; this.I = []; }
  get n() { return this.P.length / 3; }
  v(x, y, z, nx, ny, nz, ...vals) { this.P.push(x, y, z); this.N.push(nx, ny, nz); let o = 0; for (const [k, s] of this.attrs) { for (let i = 0; i < s; i++) this.A[k].push(vals[o + i] ?? 0); o += s; } return this.n - 1; }
  geo(fix = true) {
    if (!this.I.length) return null;
    if (fix) for (let i = 0; i < this.I.length; i += 3) {
      const a = this.I[i], b = this.I[i + 1], c = this.I[i + 2], P = this.P, N = this.N;
      const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2], vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
      const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
      if (cx * N[a * 3] + cy * N[a * 3 + 1] + cz * N[a * 3 + 2] < 0) { this.I[i + 1] = c; this.I[i + 2] = b; }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
    for (const [k, s] of this.attrs) g.setAttribute(k, new THREE.Float32BufferAttribute(this.A[k], s));
    g.setIndex(this.n > 65535 ? new THREE.Uint32BufferAttribute(this.I, 1) : new THREE.Uint16BufferAttribute(this.I, 1));
    g.computeBoundingSphere();
    return g;
  }
}

// ------------------------------------------------------------------------------------------------ materials
const PAVE_PARS = /* glsl */ `
varying vec4 vP; uniform sampler2D uAsph; uniform sampler2D uConc; uniform sampler2D uNoise; uniform vec2 uAxis;
float pRough; vec3 pEmis;
${POOL_PARS}
`;
const PAVE_COLOR = /* glsl */ `
float kind = vP.x, pu = vP.y, pv = vP.z, phw = vP.w;
float dist = length(vWPos - cameraPosition);
vec2 Q = vec2(dot(vWPos.xz, uAxis), dot(vWPos.xz, vec2(-uAxis.y, uAxis.x))); // airport axes
vec4 nz = texture(uNoise, vWPos.xz / 173.0), nz2 = texture(uNoise, vWPos.xz / 41.0), nz3 = texture(uNoise, vWPos.xz / 11.0);
vec3 col;
float farK = smoothstep(150.0, 900.0, dist);
if (kind < 0.5 || kind > 2.5) {
  // asphalt (taxiways; landside 3)
  vec3 at = texture(uAsph, Q / 9.0).rgb, am = textureLod(uAsph, Q / 9.0, 12.0).rgb;
  col = am * mix(max(dot(at, vec3(0.33)) / max(dot(am, vec3(0.33)), 1e-3), 0.8), 1.0, farK); // (the photo's cracks, enlarged, are left out)
  col *= (kind > 3.5 ? 1.15 : kind > 2.5 ? 0.72 : 0.98) * (0.86 + 0.26 * nz.r) * (0.94 + 0.1 * nz2.g);
  if (kind > 3.5) col = mix(col, col * vec3(1.06, 1.04, 0.98), smoothstep(0.4, 0.8, nz3.b)); // dusty shoulders
  // patch repairs: darker rectangles; sealed cracks
  vec2 pc = floor(Q / vec2(23.0, 13.0));
  float pt = step(0.86, hash12(pc + 3.1)) * step(0.15, fract(Q.x / 23.0)) * step(fract(Q.x / 23.0), 0.85) * step(0.2, fract(Q.y / 13.0)) * step(fract(Q.y / 13.0), 0.8);
  col *= 1.0 - 0.18 * pt;
  float crack = 1.0 - smoothstep(0.0, 0.018, abs(texture(uNoise, vWPos.xz / 29.0).g - 0.5));
  col *= 1.0 - 0.16 * crack * (1.0 - smoothstep(25.0, 90.0, dist));
  // taxiway: tyre / oil staining along the centre, lighter dusty edges
  if (kind < 0.5 && phw > 0.5) {
    float cen = 1.0 - smoothstep(1.0, 5.5, abs(pv));
    col *= 1.0 - 0.22 * cen * (0.6 + 0.4 * nz3.r);
    col = mix(col, col * vec3(1.12, 1.1, 1.05), smoothstep(phw - 3.0, phw, abs(pv)) * 0.6);
  }
  pRough = 0.88;
} else {
  // concrete (aprons 1, concrete taxiways / taxilanes 2): 5 m slabs cast one by one on the airport grid, sealed joints with dirt
  // along them, brushed grain close up, tyre and drain marks drawn out along the two taxi directions, drips where aircraft stand
  vec2 S = Q / 5.0, sc = floor(S), jd = abs(fract(S + 0.5) - 0.5) * 5.0, fw = fwidth(Q) + 1e-4;
  float h1 = hash12(sc + 0.5), h2 = hash12(sc + 17.3), jm = min(jd.x, jd.y);
  col = vec3(0.272, 0.268, 0.256) * (kind > 1.5 ? 0.88 : 1.0) * (0.95 + 0.09 * h1) * (1.0 - 0.12 * step(0.965, h2)) * (0.91 + 0.18 * nz.g);
  if (farK < 1.0) col *= mix(1.0, (texture(uConc, Q / 2.7).g * 0.55 + texture(uConc, Q.yx / 7.1 + 0.3).g * 0.45) / 0.158, 0.3 * (1.0 - farK));
  vec2 jl = clamp((vec2(0.012) - jd) / fw + 0.5, 0.0, 1.0) * min(vec2(1.0), 0.024 / fw);
  col *= 1.0 - 0.5 * max(jl.x, jl.y);
  col *= 1.0 - (0.05 + 0.06 * h2) * (1.0 - smoothstep(0.02, 0.45, jm)) * (1.0 - smoothstep(60.0, 260.0, dist));
  float sx = texture(uNoise, Q * vec2(1.0 / 140.0, 1.0 / 7.0)).r, sy = texture(uNoise, Q.yx * vec2(1.0 / 140.0, 1.0 / 7.0) + 0.37).g;
  col *= 1.0 - 0.14 * smoothstep(0.55, 0.85, sx) - 0.10 * smoothstep(0.58, 0.88, sy);
  col *= 1.0 - 0.30 * smoothstep(0.74, 0.9, nz3.b) * smoothstep(0.52, 0.72, nz2.b) * (1.0 - smoothstep(200.0, 700.0, dist));
  if (kind > 1.5 && phw > 0.5) col *= 1.0 - 0.2 * (1.0 - smoothstep(1.0, 5.5, abs(pv))) * (0.6 + 0.4 * nz3.r);
  pRough = 0.8;
}
float wet = clamp(uCloudB.z * 2.0, 0.0, 1.0);
col *= mix(1.0, 0.6, wet);
pRough = mix(pRough, 0.4, wet);
if (wet > 0.0) { // standing water in the low spots
  float pud = smoothstep(0.55, 0.78, nz2.r * 0.35 + nz.b * 0.5 + nz3.g * 0.15) * wet;
  col *= 1.0 - 0.4 * pud; pRough = mix(pRough, 0.06, pud);
}
diffuseColor.rgb = col;
// night: flood-lit aprons (sodium / LED masts), dimmer pools on taxiways near them
pEmis = col * ${POOL_COL} * uNight * (agPool(vWPos.xz) * 0.72 + (kind > 0.5 && kind < 2.5 ? 0.035 : 0.015));
`;

const LINE_PARS = /* glsl */ `
varying vec4 vL;
float bAA(float x, float a, float b) { float w = max(fwidth(x), 1e-4); return clamp((x - a) / w + 0.5, 0.0, 1.0) * clamp((b - x) / w + 0.5, 0.0, 1.0); }
`;
const LINE_COLOR = /* glsl */ `
float lv = vL.x, lu = vL.y, ty = vL.z;
float av = abs(lv), c = 0.0;
vec3 lc = vec3(0.80, 0.50, 0.03); // ICAO yellow
if (ty < 0.5) c = bAA(av, -1.0, 0.09);                                     // taxiway centre line (0.15 m, a bit wider)
else if (ty < 1.5) c = bAA(av, 0.075, 0.225);                              // taxiway edge: double line
else if (ty < 2.5) {                                                       // runway holding position, pattern A
  float dash = step(mod(lu, 2.0), 1.0);
  c = bAA(lv, 0.0, 0.3) + bAA(lv, 0.45, 0.75) + (bAA(lv, 0.9, 1.2) + bAA(lv, 1.35, 1.65)) * dash;
} else if (ty < 3.5) { c = bAA(av, -1.0, 0.075); lc = vec3(0.78); }        // white safety / wingtip line
else if (ty < 4.5) c = bAA(av, -1.0, 0.25);                                // stop bar
else if (ty < 5.5) {                                                       // ILS critical-area hold, pattern B (ladder)
  c = bAA(lv, 0.0, 0.3) + bAA(lv, 1.5, 1.8) + bAA(lv, 0.3, 1.5) * bAA(mod(lu, 3.0), 0.0, 0.3);
} else if (ty < 6.5) { c = bAA(av, -1.0, 0.075); lc = vec3(0.55, 0.06, 0.04); } // red apron boundary
else if (ty < 7.5) c = bAA(av, -1.0, 0.09) * step(mod(lu, 6.0), 3.0);    // broken yellow
else if (ty < 8.5) c = bAA(lv, 0.0, 0.15) + bAA(lv, 0.3, 0.45) * step(mod(lu, 2.0), 1.0); // other hold: solid + broken
else if (ty < 9.5) c = bAA(av, -1.0, 0.075) + bAA(av, 0.225, 0.375) * step(mod(lu, 2.0), 1.0); // ILS critical boundary
else if (ty < 10.5) c = bAA(av, -1.0, 0.09) * step(mod(lu, 12.0), 3.0);  // widely separated broken
else if (ty < 11.5) c = bAA(av, 0.075, 0.225) * step(mod(lu, 12.0), 3.0); // widely separated broken double
else if (ty < 12.5) { c = bAA(av, -1.0, 0.075) * step(mod(lu, 6.0), 3.0); lc = vec3(0.78); } // broken white
else { c = bAA(av, -1.0, 0.15) * step(0.5, fract(floor(lu / 0.6) * 0.5 + step(0.0, lv) * 0.5)); lc = vec3(0.78); } // chequered white
// black border (apt.dat 51+ line types): dark band around the paint
float bord = 0.0;
if (vL.w > 0.5 && ty < 1.5) bord = bAA(av, -1.0, ty < 0.5 ? 0.24 : 0.37);
else if (vL.w > 0.5 && ty > 6.5 && ty < 7.5) bord = bAA(av, -1.0, 0.24) * step(mod(lu, 6.0), 3.0);
float dist = length(vWPos - cameraPosition);
c = clamp(c, 0.0, 1.0);
float fade = 1.0 - smoothstep(1800.0, 3200.0, dist);
float cov = max(c, bord * 0.85);
if (cov * fade < 0.01) discard;
float wet = clamp(uCloudB.z * 2.0, 0.0, 1.0);
diffuseColor.rgb = mix(vec3(0.015), lc, c / max(cov, 1e-3)) * mix(1.0, 0.7, wet);
diffuseColor.a = cov * fade * 0.95;
`;

const BLD_PARS = /* glsl */ `
varying vec4 vB; uniform sampler2D uNoise;
float bRough; float bMetal; float bGls; vec3 bEmis;
`;
const BLD_COLOR = /* glsl */ `
float bu = vB.x, bh = vB.y, kind = vB.z, door = vB.w;
float dist = length(vWPos - cameraPosition);
bool roof = vWNrm.y > 0.6;
vec3 col; bRough = 0.7; bMetal = 0.0; bGls = 0.0; bEmis = vec3(0.0);
vec4 nz = texture(uNoise, vWPos.xz / 57.0 + vWPos.y / 91.0);
if (roof) {
  if (kind > 0.5 && kind < 2.5) {
    // metal roofs (terminal / hangar): light standing-seam sheets
    float seam = 1.0 - smoothstep(0.0, 0.06, abs(fract((vWPos.x * 0.7 + vWPos.z * 0.7) / 0.9) - 0.5) * 0.9 - 0.4);
    col = (kind < 1.5 ? vec3(0.30, 0.31, 0.32) : vec3(0.40, 0.41, 0.42)) * (0.92 + 0.1 * nz.r) * (1.0 - 0.08 * seam * (1.0 - smoothstep(80.0, 300.0, dist)));
    col *= 0.9 + 0.1 * step(0.5, fract((vWPos.x * 0.7 - vWPos.z * 0.7) / 36.0)); // roof bays
    bRough = 0.6; bMetal = 0.1;
  } else {
    col = vec3(0.33, 0.32, 0.30) * (0.8 + 0.35 * nz.g) * (0.9 + 0.1 * texture(uNoise, vWPos.xz / 9.0).b);
    bRough = 0.9;
  }
} else if (kind > 0.5 && kind < 1.5) {
  // terminal: glass curtain wall (1.6 m mullions, 4.5 m floors with spandrels), concrete plinth
  float mu = fract(bu / 1.6), fl = fract(bh / 4.5);
  float mull = max(1.0 - smoothstep(0.03, 0.06, min(mu, 1.0 - mu)), 1.0 - smoothstep(0.02, 0.05, min(fl, 1.0 - fl)));
  float spand = step(fl, 0.13);
  vec3 glass = vec3(0.045, 0.07, 0.09) * (0.85 + 0.3 * hash12(floor(vec2(bu / 1.6, bh / 4.5)) + 0.3));
  col = mix(glass, vec3(0.42, 0.44, 0.45), max(mull * (1.0 - smoothstep(250.0, 900.0, dist)), spand * 0.8));
  vec3 vd = normalize(vWPos - cameraPosition), rf = reflect(vd, normalize(vWNrm));
  vec3 mir = glassSky(vWPos, rf, floor(vec2(bu / 1.6, bh / 4.5))) * (0.16 + 0.84 * pow(1.0 - clamp(-dot(vd, normalize(vWNrm)), 0.0, 1.0), 5.0));
  col = mix(col, vec3(0.34, 0.33, 0.31), step(bh, 0.6));
  // roof-edge fascia (light metal) and a recessed shadow line under it
  float fas = step(door - 1.6, bh) * step(1.0, door);
  col = mix(col, vec3(0.62, 0.63, 0.64), fas);
  col *= 1.0 - 0.5 * step(door - 2.0, bh) * step(bh, door - 1.6) * step(1.0, door);
  mull = max(mull, fas);
  bRough = mix(0.08, 0.5, max(mull, spand)); bMetal = 0.1 * max(mull, spand); bGls = 1.0 - max(mull, spand);
  // night: lit concourse behind the glass
  { vec2 bay = floor(vec2(bu / 6.4, bh / 4.5)); float hl = hash12(bay + 0.7), hc = hash12(bay + 5.3);
    float lvl = hl < 0.18 ? 0.2 : 0.55 + 0.45 * hash12(bay + 2.1), room = 0.32 + 0.3 * smoothstep(0.2, 0.85, fl) + 0.9 * smoothstep(0.86, 0.89, fl) * step(fl, 0.95); // (light strips on the ceiling)
    vec3 lc = mix(vec3(1.0, 0.86, 0.66), vec3(0.95, 0.93, 0.88), hc * 0.5);
    bEmis = (lc * 0.2 * lvl * uNight * mix(room, 0.6, smoothstep(150.0, 600.0, dist)) + mir * (1.0 - fas)) * (1.0 - max(mull, spand)) * step(0.6, bh); }
} else if (kind > 1.5 && kind < 2.5) {
  // hangar: ribbed metal cladding, big sliding doors on the apron side
  float rib = abs(fract(bu / 0.33) - 0.5);
  col = vec3(0.56, 0.58, 0.60) * (0.93 + 0.07 * smoothstep(0.1, 0.4, rib)) * (0.9 + 0.12 * nz.b);
  col *= 1.0 - 0.25 * step(fract(bh / 6.0), 0.02);
  if (door > 0.5 && bh < door) {
    float pan = abs(fract(bu / 8.0) - 0.5);
    col = vec3(0.40, 0.43, 0.46) * (0.95 + 0.08 * hash12(vec2(floor(bu / 8.0), 1.0)));
    col *= 1.0 - 0.45 * (1.0 - smoothstep(0.47, 0.49, 0.5 - pan + 0.47 - 0.47));
    col *= 1.0 - 0.35 * step(abs(fract(bu / 8.0) - 0.5), 0.012);
    col = mix(col, vec3(0.12, 0.35, 0.65), step(door - 1.2, bh) * 0.6);
  }
  bRough = 0.5; bMetal = 0.3;
} else if (kind > 2.5 && kind < 3.5) {
  // multi-storey car park: open decks
  float fl = fract(bh / 3.2);
  col = mix(vec3(0.42, 0.41, 0.39), vec3(0.04), step(0.32, fl) * step(fl, 0.88) * step(1.0, bh));
  bEmis = vec3(1.0, 0.9, 0.7) * 0.25 * uNight * step(0.32, fl) * step(fl, 0.88);
} else if (kind > 3.5 && kind < 4.5) {
  col = vec3(0.62, 0.62, 0.60) * (0.9 + 0.12 * nz.r); // tower shaft (fair-faced concrete)
  bRough = 0.75;
} else if (kind > 4.5 && kind < 5.5) {
  // tower cab glass
  float mu = fract(bu / 2.2);
  col = mix(vec3(0.04, 0.07, 0.07), vec3(0.25), 1.0 - smoothstep(0.03, 0.07, min(mu, 1.0 - mu)));
  bRough = 0.06; bMetal = 0.7;
  bEmis = vec3(0.35, 0.6, 0.45) * 0.6 * uNight;
} else if (kind > 5.5 && kind < 6.5) {
  col = vec3(0.70, 0.71, 0.72); bRough = 0.4; bMetal = 0.4; // jet bridge / white steel
} else {
  // offices / workshops / cargo sheds: light walls with ribbon windows per 3.8 m floor
  float fl = fract(bh / 3.8), win = step(0.35, fl) * step(fl, 0.8) * step(1.0, bh) * step(0.12, fract(bu / 3.0));
  vec3 wall = mix(vec3(0.55, 0.53, 0.49), vec3(0.62, 0.62, 0.60), hash12(vec2(door * 7.0, 3.0)));
  col = mix(wall * (0.9 + 0.12 * nz.r), vec3(0.06, 0.08, 0.1), win * (1.0 - smoothstep(400.0, 1500.0, dist) * 0.5));
  bRough = mix(0.85, 0.15, win);
  bEmis = vec3(1.0, 0.88, 0.7) * 0.2 * uNight * win * step(0.55, hash12(floor(vec2(bu / 3.0, bh / 3.8)) + door));
}
diffuseColor.rgb = col;
`;

// real airline liveries on the static airliners (sim/aircraft/liveries.js, 512 px copies): vertices of the livery
// materials carry their UVs + slot (1..7 = liveryMaterials(model)[slot - 1]); the texture replaces the vertex colour
// after color_fragment (hooked in front of roughnessmap_fragment), slot 0 keeps the baked vertex colour
const LIV_SLOTS = 7;
const LIV_PARS = 'flat varying float vSlot; varying vec2 vLUv; uniform float uLivOn, uLivN, uBaseOn; uniform highp sampler2DArray uBase;\n' + Array.from({ length: LIV_SLOTS }, (_, i) => `uniform sampler2D uL${i + 1};`).join('\n');
// slot 1..uLivN: airline texture; every other textured slot: the model's own paint, layer slot-1 of uBase
const LIV_APPLY = 'if (vSlot > 0.5 && !(uLivOn > 0.5 && vSlot < uLivN + 0.5)) { if (uBaseOn > 0.5) { vec4 bt = texture(uBase, vec3(vLUv, floor(vSlot - 0.5))); if (bt.a < 0.4) discard; diffuseColor.rgb = bt.rgb; } } else if (vSlot > 0.5) { vec4 lt = ' + Array.from({ length: LIV_SLOTS }, (_, i) => (i < LIV_SLOTS - 1 ? `vSlot < ${i + 1}.5 ? texture(uL${i + 1}, vLUv) : ` : `texture(uL${i + 1}, vLUv)`)).join('') + '; diffuseColor.rgb = lt.rgb; }';

// unit box (base at y 0) with chamfer faces folded into its corners; aRound = the same vertex on an octagon (z = 1: end cap)
function poleGeo() {
  const P = [], N = [], R = [], I = [], C = [[0.5, 0.5], [-0.5, 0.5], [-0.5, -0.5], [0.5, -0.5]];
  const box = (k) => C[(k >> 1) & 3], oct = (k) => { const a = ((k + 0.5) / 8) * 2 * Math.PI; return [Math.cos(a) * 0.52, Math.sin(a) * 0.52]; };
  for (let k = 0; k < 8; k++) {
    const a = box(k), b = box((k + 1) & 7), mx = a[0] + b[0], mz = a[1] + b[1], l = Math.hypot(mx, mz) || 1, n = P.length / 3;
    for (const [q, y] of [[k, 0], [(k + 1) & 7, 0], [(k + 1) & 7, 1], [k, 1]]) { const c = box(q), o = oct(q); P.push(c[0], y, c[1]); N.push(mx / l, 0, mz / l); R.push(o[0], o[1], 0); }
    I.push(n, n + 2, n + 1, n, n + 3, n + 2);
  }
  for (const y of [1, 0]) {
    const n = P.length / 3;
    for (let k = 0; k < 8; k++) { const c = box(k), o = oct(k); P.push(c[0], y, c[1]); N.push(0, y ? 1 : -1, 0); R.push(o[0], o[1], 1); }
    for (let k = 1; k < 7; k++) I.push(n, y ? n + k + 1 : n + k, y ? n + k : n + k + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('aRound', new THREE.Float32BufferAttribute(R, 3));
  g.setIndex(I);
  return g;
}

function makeMaterials(world) {
  const tex = world.tex;
  const pave = (bias, key) => {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0 });
    m.userData.uAxis = { value: new THREE.Vector2(1, 0) };
    extendStandard(m, { uniforms: { uAsph: { value: tex.asph }, uConc: { value: tex.conc }, uAxis: m.userData.uAxis, ...poolUniforms(world.aptGen) }, vertexPars: 'attribute vec4 aP; varying vec4 vP;', vertexMain: 'vP = aP;', fragPars: PAVE_PARS, color: PAVE_COLOR, rough: 'roughnessFactor = pRough;', emissive: 'totalEmissiveRadiance += pEmis;', depthBias: bias, key });
    return m;
  };
  const line = new THREE.MeshStandardMaterial({ roughness: 0.7, metalness: 0, transparent: true, depthWrite: false });
  extendStandard(line, { vertexPars: 'attribute vec4 aL; varying vec4 vL;', vertexMain: 'vL = aL;', fragPars: LINE_PARS, color: LINE_COLOR, depthBias: 0.9968, key: 'apt-lines' });
  line.extensions = { derivatives: true };
  const bld = new THREE.MeshStandardMaterial({ roughness: 0.7, metalness: 0 });
  extendStandard(bld, { vertexPars: 'attribute vec4 aB; varying vec4 vB;', vertexMain: 'vB = aB;', fragPars: BLD_PARS, color: BLD_COLOR, rough: 'roughnessFactor = bRough;', emissive: 'totalEmissiveRadiance += bEmis;', key: 'apt-bld',
    onShader: (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = bMetal;')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularF90 = 1.0 - bGls;'); } }); // (what glass mirrors is in bEmis)
  const inst = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.1 });
  // unit prisms (poleGeo): tall thin ones and flat plates with a square base are drawn round (lamp masts taper by a quarter)
  extendStandard(inst, { vertexPars: 'attribute vec3 aRound;', key: 'apt-inst', onShader: (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
      float rnd = 0.0;
      #ifdef USE_INSTANCING
      { vec3 s = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        if (abs(s.x - s.z) < 0.01 && (s.y > 7.0 * s.x || s.y < 0.1 * s.x)) { rnd = s.y > s.x ? 0.75 : 1.0; if (aRound.z < 0.5) objectNormal = vec3(normalize(aRound.xy).x, 0.0, normalize(aRound.xy).y); } }
      #endif`).replace('#include <begin_vertex>', `#include <begin_vertex>
      if (rnd > 0.0) transformed.xz = aRound.xy * (transformed.y > 0.5 ? rnd : 1.0);`);
  } });
  const veh = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.1 });
  extendStandard(veh, { key: 'apt-veh' });
  const ac = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.15 });
  extendStandard(ac, { uniforms: poolUniforms(world.aptGen), fragPars: POOL_PARS, emissive: POOL_EMIS, key: 'apt-ac' });
  // airline liveries painted from the model-space position (static airliners; 1 THY, 2 Pegasus-like, 3 AJet-like)
  const acLiv = (model, carrier) => {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.12 });
    const uni = { uLivOn: { value: 0 }, uLivN: { value: liveryMaterials(model).length }, uBaseOn: { value: 0 }, uBase: { value: null } }, white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    white.needsUpdate = true;
    for (let i = 1; i <= LIV_SLOTS; i++) uni['uL' + i] = { value: white };
    extendStandard(m, { uniforms: { ...uni, ...poolUniforms(world.aptGen) }, vertexPars: 'attribute vec2 aLUv; attribute float aSlot; flat varying float vSlot; varying vec2 vLUv;', vertexMain: 'vSlot = aSlot; vLUv = aLUv;',
      fragPars: LIV_PARS + POOL_PARS, rough: LIV_APPLY + '\nroughnessFactor = 0.32;', emissive: POOL_EMIS, key: 'apt-ac-liv' });
    uni.uBase.value = baseDummy();
    loadModels().then((M) => baseTextures(M[model], model)).then((t) => { if (t) { uni.uBase.value = t; uni.uBaseOn.value = 1; } }).catch((e) => console.warn('static ac textures', model, e));
    if (carrier) Promise.all(liveryMaterials(model).map((mn, i) => getLiveryTexture(model, carrier, mn, world.renderer, { lo: true }).then((t) => { if (t) uni['uL' + (i + 1)].value = t; return t; })))
      .then((ts) => { uni.uLivOn.value = ts.some(Boolean) ? 1 : 0; }).catch((e) => console.warn('livery', model, carrier, e));
    return m;
  };
  return { taxi: pave(0.9986, 'apt-taxi'), apron: pave(0.9981, 'apt-apron'), land: pave(0.999, 'apt-land'), line, bld, inst, ac, acLiv, veh };
}

// ------------------------------------------------------------------------------------------------ generator
export class AirportGen {
  constructor(world) {
    this.w = world;
    this.list = world.airports.filter((a) => a._det || a._xp);
    this.built = new Map();
    this.frame = 0;
    this.mats = null;
    this.models = null;
    Promise.all([loadModels(), loadFGSE()]).then(([m]) => { this.models = m; for (const b of this.built.values()) if (!b.acDone) this._aircraft(b); }).catch((e) => console.warn('static airliners', e));
    // terrain hook: 2 mask slots (nearest built airports)
    this.slots = [0, 1].map(() => ({ rect: { value: new THREE.Vector4(0, 0, -1, -1) }, tex: { value: null }, opt: { value: new THREE.Vector4(1, 0, 0, 0) }, a: null }));
    this._dummy = new THREE.DataTexture(new Uint8Array(4), 1, 1); this._dummy.needsUpdate = true;
    for (const s of this.slots) s.tex.value = this._dummy;
    for (const a of this.list) this._boundary(a);
  }
  terrainUniforms() {
    const s = this.slots;
    return { uAgRect0: s[0].rect, uAgRect1: s[1].rect, uAgMask0: s[0].tex, uAgMask1: s[1].tex, uAgOpt0: s[0].opt, uAgOpt1: s[1].opt };
  }

  // boundary rings in world xz + 8 m inside-raster (OSM layer filter: osm.js skips its own buildings / aprons /
  // taxiways inside detailed airports)
  _boundary(a) {
    const D = a._det && a._det.boundary.length ? a._det : { boundary: a._xp ? a._xp.boundary : [] }, geo = this.w.geo;
    a._bnd = D.boundary.map((r) => { const o = []; for (let i = 0; i + 1 < r.length; i += 2) o.push(geo.toXZ(r[i], r[i + 1])); return o; });
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const r of a._bnd) for (const [x, z] of r) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    if (!isFinite(x0)) { x0 = a.x - a._radius; x1 = a.x + a._radius; z0 = a.z - a._radius; z1 = a.z + a._radius; a._bnd = [[[x0, z0], [x1, z0], [x1, z1], [x0, z1]]]; }
    a._bb = { x0: x0 - 300, z0: z0 - 300, x1: x1 + 300, z1: z1 + 300 };
    const C = 8, W = Math.ceil((x1 - x0) / C) + 1, H = Math.ceil((z1 - z0) / C) + 1, m = new Uint8Array(W * H);
    for (let r = 0; r < H; r++) {
      const z = z0 + (r + 0.5) * C, xs = [];
      for (const ring of a._bnd) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, zi] = ring[i], [xj, zj] = ring[j]; if ((zi > z) !== (zj > z)) xs.push(xi + (z - zi) / (zj - zi) * (xj - xi)); }
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) for (let c = Math.max(0, Math.floor((xs[k] - x0) / C)); c <= Math.min(W - 1, Math.floor((xs[k + 1] - x0) / C)); c++) m[r * W + c] = 1;
    }
    a._bndR = { x0, z0, W, H, C, m };
  }
  near(x0, z0, S) { return this.list.filter(({ _bndR: b }) => b && b.x0 < x0 + S && b.z0 < z0 + S && b.x0 + b.W * b.C > x0 && b.z0 + b.H * b.C > z0); }
  inside(x, z, list = this.list) {
    for (const a of list) {
      const b = a._bndR;
      const c = Math.floor((x - b.x0) / b.C), r = Math.floor((z - b.z0) / b.C);
      if (c >= 0 && r >= 0 && c < b.W && r < b.H && b.m[r * b.W + c]) return a;
    }
    return null;
  }

  update(cp) {
    if (++this.frame % 15 !== 1 && this.built.size) { if (this.frame % 15 === 8) this._lod(cp); return; }
    for (const a of this.list) {
      const d = Math.hypot(a.x - cp.x, a.z - cp.z);
      const b = this.built.get(a);
      if (!b && d < BUILD_R && this._tilesReady(a)) { this._build(a); break; } // (terrain first: building bases sample it)
      if (b && d > DROP_R) this._drop(a);
    }
    const near = [...this.built.values()].sort((p, q) => Math.hypot(p.a.x - cp.x, p.a.z - cp.z) - Math.hypot(q.a.x - cp.x, q.a.z - cp.z));
    this.slots.forEach((s, i) => {
      const b = near[i];
      if (!b) { s.rect.value.set(0, 0, -1, -1); s.tex.value = this._dummy; s.a = null; return; }
      if (s.a === b.a) return;
      s.a = b.a; s.tex.value = b.mask; s.rect.value.copy(b.maskRect); s.opt.value.copy(b.maskOpt);
    });
    this._lod(cp);
  }
  buildNear(cp) { for (const a of this.list) if (Math.hypot(a.x - cp.x, a.z - cp.z) < BUILD_R && !this.built.has(a) && this._tilesReady(a)) this._build(a); this.frame = 0; this.update(cp); }
  // every installed tile under the airport's box is loaded (airports on a tile edge, e.g. LTAC at 33.0° E)
  _tilesReady(a) {
    const ts = this.w.tileSet, bb = a._bb;
    for (const [x, z] of [[a.x, a.z], [bb.x0, bb.z0], [bb.x1, bb.z0], [bb.x0, bb.z1], [bb.x1, bb.z1]]) {
      const [lat, lon] = this.w.geo.toLatLon(x, z), t = ts.tiles.get(`N${String(Math.floor(lat)).padStart(2, '0')}E${String(Math.floor(lon)).padStart(3, '0')}`);
      if (t && !t.loaded) return false;
    }
    return true;
  }

  // the world seen by the generator: terrainHeight = the drawn ground (pavement in the raster -> field plane + 5 cm,
  // the pavement top; else the terrain; a tile that is not loaded yet -> the field plane instead of the -60 sentinel)
  _groundView(a, R) {
    const wT = this.w, v = Object.create(wT);
    v.terrainHeight = (x, z) => { const k = R.at(x, z), f = a.elev + fieldOffset(a, x, z); if (k && k !== 4) return f + 0.05; const t = wT.terrainHeight(x, z); return t < a.elev - 300 ? f : t; };
    return v;
  }

  _drop(a) {
    const b = this.built.get(a);
    this.built.delete(a);
    this.w.root.remove(b.group);
    b.group.traverse((o) => { if (o.geometry && !o.userData.shared) o.geometry.dispose(); });
    b.mask.dispose();
  }

  // ---------------------------------------------------------------------------------------------- build
  _build(a) {
    if (/[?&]noaptgen/.test(location.search)) { this.built.set(a, { a, group: new THREE.Group(), mask: this._dummy, maskRect: new THREE.Vector4(0, 0, -1, -1), maskOpt: new THREE.Vector4() }); return; }
    const t0 = performance.now(); let tl = t0; const tms = []; const tm = (n) => { const t = performance.now(); tms.push(n + ' ' + (t - tl).toFixed(0)); tl = t; };
    this.mats ||= makeMaterials(this.w);
    let w = this.w; const geo = w.geo, XP = a._xp || null;
    const D = a._det || { boundary: [], runways: [], taxiways: [], aprons: [], stands: [], holds: [], buildings: [], jetbridges: [], parkings: [], fences: [], roads: [], grass: [], towers: [] };
    const ox = a.x, oz = a.z;
    const yF = (x, z) => a.elev + fieldOffset(a, x, z);
    const L = (la, lo) => geo.toXZ(la, lo);
    const ring = (r) => { const o = []; for (let i = 0; i + 1 < r.length; i += 2) o.push(L(r[i], r[i + 1])); if (o.length > 2 && o[0][0] === o[o.length - 1][0] && o[0][1] === o[o.length - 1][1]) o.pop(); return o; };
    const group = new THREE.Group();
    group.name = 'aptgen-' + a.id;
    group.position.set(ox, 0, oz);
    const b = { a, group, acDone: false };
    const R = new Raster(a._bb.x0, a._bb.z0, a._bb.x1, a._bb.z1, 2);
    b.R = R;
    w = this._groundView(a, R);
    // main axis (pavement texture / slab grid / mowing stripes): longest runway
    const mr = a._rw.slice().sort((p, q) => q.length - p.length)[0];
    const hd = (mr ? mr.heading : 0) * Math.PI / 180, ax = [Math.sin(hd), -Math.cos(hd)];
    b.axis = ax;
    for (const k of ['taxi', 'apron', 'land']) this.mats[k].userData.uAxis.value.set(ax[0], ax[1]);

    // ---------------- runways into the raster (rects from AirportBuilder data)
    for (const r of a._rw) {
      const f = [Math.sin(r.heading * Math.PI / 180), -Math.cos(r.heading * Math.PI / 180)], rr = [-f[1], f[0]];
      const hl = r.length / 2, hw = r.width / 2, c = (u, v) => [r.cx + f[0] * u + rr[0] * v, r.cz + f[1] * u + rr[1] * v];
      const p0 = c(-hl, -hw), p1 = c(hl, -hw), p2 = c(hl, hw), p3 = c(-hl, hw);
      R.tri(...p0, ...p1, ...p2, 3); R.tri(...p0, ...p2, ...p3, 3);
    }

    tm('pave0');
    // ---------------- pavement
    // (Gateway airports draw only the Gateway pavement: the OSM ribbons / aprons below stay out of the raster, which
    //  drives the grass mask, markings, aircraft / vehicle placement)
    const RP = XP ? { tri() {} } : R;
    const PT = new Buf([['aP', 4]]), PA = new Buf([['aP', 4]]), PL = new Buf([['aP', 4]]);
    const pv = (B, x, z, lift, kind, u, v, hw) => B.v(x - ox, yF(x, z) + lift, z - oz, 0, 1, 0, kind, u, v, hw);
    const taxis = D.taxiways.map((t) => { const o = []; for (let i = 0; i + 1 < t.pts.length; i += 2) o.push(L(t.pts[i], t.pts[i + 1])); return { w: Math.max(8, Math.min(40, t.w || 23)), lane: t.lane, ref: (t.ref || '').toUpperCase().replace(/\s+/g, '').slice(0, 4), pts: o }; }).filter((t) => t.pts.length >= 2);
    // aprons first (raster value 1), so taxiways on aprons can be found
    const aprons = [];
    for (const ap of D.aprons) {
      const outer = ring(ap.outer), inners = (ap.inners || []).map(ring).filter((r) => r.length >= 3);
      if (outer.length < 3) continue;
      const area = Math.abs(ringArea(outer)) - inners.reduce((s, r) => s + Math.abs(ringArea(r)), 0);
      aprons.push({ outer, inners, area });
      const tris = THREE.ShapeUtils.triangulateShape(outer.map(([x, z]) => new THREE.Vector2(x, z)), inners.map((r) => r.map(([x, z]) => new THREE.Vector2(x, z))));
      const all = outer.concat(...inners), base = PA.n;
      for (const [x, z] of all) pv(PA, x, z, 0.05, 1, 0, 0, 0);
      for (const [i0, i1, i2] of tris) { PA.I.push(base + i0, base + i1, base + i2); RP.tri(...all[i0], ...all[i1], ...all[i2], 1, false); }
    }
    // taxiway ribbons (miter joins, round caps / sharp-turn disks); taxilanes on aprons: concrete
    const disk = (B, x, z, r, kind, lift, seg = 12) => {
      const c = pv(B, x, z, lift, kind, 0, 0, r);
      const first = B.n;
      for (let i = 0; i <= seg; i++) { const t = i / seg * Math.PI * 2; pv(B, x + Math.cos(t) * r, z + Math.sin(t) * r, lift, kind, 0, r, r); }
      for (let i = 0; i < seg; i++) B.I.push(c, first + i, first + i + 1);
    };
    const ribbon = (pts, hw, kind, B, lift, rv, over) => {
      let u = 0, prev = null;
      for (let i = 0; i < pts.length; i++) {
        const [x, z] = pts[i];
        const a0 = pts[Math.max(0, i - 1)], a1 = pts[Math.min(pts.length - 1, i + 1)];
        let dx = a1[0] - a0[0], dz = a1[1] - a0[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
        let mit = 1;
        if (i > 0 && i < pts.length - 1) {
          const e0x = x - pts[i - 1][0], e0z = z - pts[i - 1][1], e1x = pts[i + 1][0] - x, e1z = pts[i + 1][1] - z, l0 = Math.hypot(e0x, e0z) || 1, l1 = Math.hypot(e1x, e1z) || 1;
          const cos = (e0x * e1x + e0z * e1z) / (l0 * l1);
          mit = 1 / Math.max(0.6, Math.sqrt((1 + cos) / 2));
          if (cos < 0.9) disk(B, x, z, hw, kind, lift - 0.002);
        }
        if (i > 0) u += Math.hypot(x - pts[i - 1][0], z - pts[i - 1][1]);
        const nx = -dz * hw * mit, nz = dx * hw * mit;
        const l0 = pv(B, x + nx, z + nz, lift, kind, u, hw, hw), r0 = pv(B, x - nx, z - nz, lift, kind, u, -hw, hw);
        if (prev) { B.I.push(prev[0], prev[1], l0, prev[1], r0, l0); RP.tri(...prev[2], ...prev[3], x + nx, z + nz, rv, over); RP.tri(...prev[3], x - nx, z - nz, x + nx, z + nz, rv, over); }
        prev = [l0, r0, [x + nx, z + nz], [x - nx, z - nz]];
      }
      disk(B, ...pts[0], hw, kind, lift - 0.002); disk(B, ...pts[pts.length - 1], hw, kind, lift - 0.002);
    };
    for (const t of taxis) {
      // resample to <= 25 m
      const pts = [t.pts[0]];
      for (let i = 1; i < t.pts.length; i++) { const [x0, z0] = t.pts[i - 1], [x1, z1] = t.pts[i], l = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(l / 25); for (let k = 1; k <= n; k++) pts.push([x0 + (x1 - x0) * k / n, z0 + (z1 - z0) * k / n]); }
      t.rs = pts;
      // paved shoulders on wide taxiways (code D-F: 7.5 m each side)
      t.sh = !t.lane && t.w >= 18 ? 7.5 : 0;
      if (t.sh) ribbon(pts, t.w / 2 + t.sh, 4, PT, 0.02, 6, false);
    }
    for (const t of taxis) ribbon(t.rs, t.w / 2, t.lane ? 2 : 0, t.lane ? PA : PT, t.lane ? 0.05 : 0.03, t.lane ? 5 : 2, true);
    tm('ribbons');
    // junction fillets: nodes shared by >= 2 pavement lines (taxiways + runway centre lines)
    {
      const key = (x, z) => `${Math.round(x * 2)},${Math.round(z * 2)}`;
      const nodes = new Map();
      const addBr = (x, z, tx, tz, hw, kind) => { const k = key(x, z); if (!nodes.has(k)) nodes.set(k, { x, z, br: [] }); const dx = tx - x, dz = tz - z, l = Math.hypot(dx, dz); if (l < 1) return; nodes.get(k).br.push({ dx: dx / l, dz: dz / l, hw, kind, len: l }); };
      for (const t of taxis) {
        const p = t.pts, hw = t.w / 2;
        for (let i = 0; i < p.length; i++) {
          if (i > 0) addBr(p[i][0], p[i][1], p[i - 1][0], p[i - 1][1], hw + t.sh * 0.6, t.lane ? 2 : 0);
          if (i < p.length - 1) addBr(p[i][0], p[i][1], p[i + 1][0], p[i + 1][1], hw + t.sh * 0.6, t.lane ? 2 : 0);
        }
      }
      const rwLines = D.runways.filter((r) => !r.disp).map((r) => { const o = []; for (let i = 0; i + 1 < r.pts.length; i += 2) o.push(L(r.pts[i], r.pts[i + 1])); return { pts: o, hw: (r.w || 45) / 2 }; });
      for (const r of rwLines) for (let i = 0; i < r.pts.length; i++) {
        const k = key(...r.pts[i]);
        if (!nodes.has(k)) continue; // only where a taxiway meets the runway
        const p = r.pts;
        // runway branches: far direction points along the runway (long)
        if (i > 0) addBr(p[i][0], p[i][1], p[i - 1][0], p[i - 1][1], r.hw, 9);
        if (i < p.length - 1) addBr(p[i][0], p[i][1], p[i + 1][0], p[i + 1][1], r.hw, 9);
      }
      for (const nd of nodes.values()) {
        if (nd.br.length < 2) continue;
        const br = nd.br.map((q) => ({ ...q, ang: Math.atan2(q.dz, q.dx) })).sort((p, q) => p.ang - q.ang);
        if (br.length === 2 && Math.abs(Math.abs(br[1].ang - br[0].ang) - Math.PI) < 0.35) continue; // straight through
        for (let i = 0; i < br.length; i++) {
          const b1 = br[i], b2 = br[(i + 1) % br.length];
          if (b1.kind === 9 && b2.kind === 9) continue;
          let th = b2.ang - b1.ang; if (th <= 0) th += Math.PI * 2;
          if (th > Math.PI * 0.85 || th < 0.15) continue;
          // edge of b1 facing b2 (offset towards +90°) and edge of b2 facing b1 (offset towards -90°)
          const n1 = [-b1.dz, b1.dx], n2 = [b2.dz, -b2.dx];
          const p1 = [nd.x + n1[0] * b1.hw, nd.z + n1[1] * b1.hw], p2 = [nd.x + n2[0] * b2.hw, nd.z + n2[1] * b2.hw];
          // intersection P of p1 + s·d1 and p2 + t·d2
          const det = b1.dx * (-b2.dz) - b1.dz * (-b2.dx);
          if (Math.abs(det) < 1e-4) continue;
          const rx = p2[0] - p1[0], rz = p2[1] - p1[1], s = (rx * (-b2.dz) - rz * (-b2.dx)) / det;
          const P = [p1[0] + b1.dx * s, p1[1] + b1.dz * s];
          const wide = Math.max(b1.hw, b2.hw);
          let tl = Math.min((b1.kind === 9 || b2.kind === 9 ? 2.2 : 1.6) * wide / Math.tan(th / 2) * 0.5 + 12, b1.kind === 9 ? 120 : b1.len * 0.9, b2.kind === 9 ? 120 : b2.len * 0.9, 90);
          if (tl < 3) continue;
          const T1 = [P[0] + b1.dx * tl, P[1] + b1.dz * tl], T2 = [P[0] + b2.dx * tl, P[1] + b2.dz * tl];
          const Rr = tl * Math.tan(th / 2), bis = [b1.dx + b2.dx, b1.dz + b2.dz], bl = Math.hypot(...bis) || 1;
          const C = [P[0] + bis[0] / bl * Rr / Math.sin(th / 2), P[1] + bis[1] / bl * Rr / Math.sin(th / 2)];
          const a1 = Math.atan2(T1[1] - C[1], T1[0] - C[0]); let a2 = Math.atan2(T2[1] - C[1], T2[0] - C[0]);
          let da = a2 - a1; while (da > Math.PI) da -= Math.PI * 2; while (da < -Math.PI) da += Math.PI * 2;
          const kind = b1.kind === 2 && b2.kind === 2 ? 2 : 0, B = kind === 2 ? PA : PT, lift = kind === 2 ? 0.05 : 0.031;
          const cP = pv(B, P[0], P[1], lift, kind, 0, wide, wide), seg = 10, arc = [];
          for (let k = 0; k <= seg; k++) { const an = a1 + da * k / seg; arc.push([C[0] + Math.cos(an) * Rr, C[1] + Math.sin(an) * Rr]); }
          const ids = arc.map(([x, z]) => pv(B, x, z, lift, kind, 0, wide * 0.5, wide));
          for (let k = 0; k < seg; k++) { B.I.push(cP, ids[k], ids[k + 1]); RP.tri(...P, ...arc[k], ...arc[k + 1], 2, false); }
        }
      }
    }
    tm('fillets');
    // car parks (landside asphalt)
    const parks = [];
    for (const p of D.parkings) {
      const outer = ring(p.outer), inners = (p.inners || []).map(ring).filter((r) => r.length >= 3);
      if (outer.length < 3) continue;
      parks.push({ outer, inners });
      const tris = THREE.ShapeUtils.triangulateShape(outer.map(([x, z]) => new THREE.Vector2(x, z)), inners.map((r) => r.map(([x, z]) => new THREE.Vector2(x, z))));
      const all = outer.concat(...inners), base = PL.n;
      for (const [x, z] of all) PL.v(x - ox, w.terrainHeight(x, z) + 0.12, z - oz, 0, 1, 0, 3, 0, 0, 0);
      for (const [i0, i1, i2] of tris) { PL.I.push(base + i0, base + i1, base + i2); R.tri(...all[i0], ...all[i1], ...all[i2], 4, false); }
    }
    const addMesh = (B, mat, shadow = false, order = 0) => { const g = B.geo(); if (!g) return null; const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.castShadow = shadow; m.renderOrder = order; group.add(m); return m; };
    if (XP) this._xpGround(b, { a, R, ox, oz, yF, L, group, XP, aprons });
    else { addMesh(PT, this.mats.taxi); addMesh(PA, this.mats.apron); }
    addMesh(PL, this.mats.land);

    tm('parks');
    // ---------------- markings
    const ML = new Buf([['aL', 4]]);
    const lineStrip = (pts, G, type, lift = 0.09) => {
      let u = 0;
      for (let i = 0; i + 1 < pts.length; i++) {
        const [x0, z0] = pts[i], [x1, z1] = pts[i + 1], l = Math.hypot(x1 - x0, z1 - z0);
        if (l < 0.05) continue;
        const nx = -(z1 - z0) / l * G, nz = (x1 - x0) / l * G;
        const a0 = ML.v(x0 + nx - ox, yF(x0, z0) + lift, z0 + nz - oz, 0, 1, 0, G, u, type, 0), b0 = ML.v(x0 - nx - ox, yF(x0, z0) + lift, z0 - nz - oz, 0, 1, 0, -G, u, type, 0);
        const a1 = ML.v(x1 + nx - ox, yF(x1, z1) + lift, z1 + nz - oz, 0, 1, 0, G, u + l, type, 0), b1 = ML.v(x1 - nx - ox, yF(x1, z1) + lift, z1 - nz - oz, 0, 1, 0, -G, u + l, type, 0);
        ML.I.push(a0, b0, a1, b0, b1, a1);
        u += l;
      }
    };
    // quad spanning v0..v1 across a centre line p0 -> p1 (hold lines: v runs along the taxiway)
    const quadLine = (c, dir, halfLen, v0, v1, type) => {
      const [cx, cz] = c, [dx, dz] = dir, nx = -dz, nz = dx; // the line runs along n; v along dir
      const P = (s, v) => [cx + nx * s + dx * v, cz + nz * s + dz * v];
      const q = [[-halfLen, v0], [halfLen, v0], [halfLen, v1], [-halfLen, v1]].map(([s, v]) => { const [x, z] = P(s, v); return ML.v(x - ox, yF(x, z) + 0.1, z - oz, 0, 1, 0, v, s + halfLen, type, 0); });
      ML.I.push(q[0], q[1], q[2], q[0], q[2], q[3]);
    };
    const inRunway = (x, z, m = 0) => { for (const r of a._rw) { const f = [Math.sin(r.heading * Math.PI / 180), -Math.cos(r.heading * Math.PI / 180)], dx = x - r.cx, dz = z - r.cz; if (Math.abs(dx * f[0] + dz * f[1]) < r.length / 2 + m && Math.abs(-dx * f[1] + dz * f[0]) < r.width / 2 + m) return r; } return null; };
    // taxiway centre lines (not on runways), edge lines where the outside is unpaved
    for (const t of taxis) {
      let run = [];
      const flush = () => { if (run.length >= 2) lineStrip(run, 0.6, 0); run = []; };
      for (const p of t.rs) { if (inRunway(p[0], p[1], 1)) { flush(); continue; } run.push(p); }
      flush();
      if (t.lane) continue;
      const hw = t.w / 2;
      for (const sd of [1, -1]) {
        let ed = [];
        const flushE = () => { if (ed.length >= 2) lineStrip(ed, 0.5, 1); ed = []; };
        const p = t.rs;
        for (let i = 0; i < p.length; i++) {
          const a0 = p[Math.max(0, i - 1)], a1 = p[Math.min(p.length - 1, i + 1)];
          let dx = a1[0] - a0[0], dz = a1[1] - a0[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
          const nx = -dz * sd, nz = dx * sd;
          // densify to 5 m so the outside test follows junctions
          const steps = i + 1 < p.length ? Math.max(1, Math.ceil(Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]) / 5)) : 1;
          for (let k = 0; k < steps; k++) {
            const f = k / steps, x = p[i][0] + (i + 1 < p.length ? (p[i + 1][0] - p[i][0]) * f : 0), z = p[i][1] + (i + 1 < p.length ? (p[i + 1][1] - p[i][1]) * f : 0);
            const ex = x + nx * (hw - 0.45), ez = z + nz * (hw - 0.45);
            const out = R.at(x + nx * (hw + t.sh + 3), z + nz * (hw + t.sh + 3));
            if ((out === 0 || out === 6) && !inRunway(ex, ez, 8)) ed.push([ex, ez]); else flushE();
          }
        }
        flushE();
      }
    }
    tm('lines');
    // runway holding positions: OSM nodes, else computed where taxiway centre lines enter the protected strip
    const holds = [];
    const nearestTaxiDir = (x, z) => {
      let best = [1e9, 1, 0, null];
      for (const t of taxis) for (let i = 0; i + 1 < t.pts.length; i++) {
        const [d] = segDist(x, z, ...t.pts[i], ...t.pts[i + 1]);
        if (d < best[0]) { const dx = t.pts[i + 1][0] - t.pts[i][0], dz = t.pts[i + 1][1] - t.pts[i][1], l = Math.hypot(dx, dz) || 1; best = [d, dx / l, dz / l, t]; }
      }
      return best;
    };
    const rwDist = (x, z) => { let best = [1e9, null]; for (const r of a._rw) { const f = [Math.sin(r.heading * Math.PI / 180), -Math.cos(r.heading * Math.PI / 180)], dx = x - r.cx, dz = z - r.cz, al = dx * f[0] + dz * f[1]; if (Math.abs(al) > r.length / 2 + 150) continue; const ac = Math.abs(-dx * f[1] + dz * f[0]); if (ac < best[0]) best = [ac, r]; } return best; };
    if (D.holds.length) {
      for (const [la, lo] of D.holds) {
        const [x, z] = L(la, lo), [d, dx, dz, t] = nearestTaxiDir(x, z);
        if (d > 25 || !t) continue;
        const [rd, rw] = rwDist(x, z);
        if (!rw || rd > 200) continue;
        // v must point towards the runway
        const [rd2] = rwDist(x + dx * 5, z + dz * 5);
        const s = rd2 < rd ? 1 : -1;
        holds.push({ x, z, dx: dx * s, dz: dz * s, hw: t.w / 2, sh: t.sh || 0, ref: t.ref, rw });
      }
    } else {
      for (const t of taxis) {
        if (t.lane) continue;
        const p = t.rs;
        for (let i = 0; i + 1 < p.length; i++) {
          const [d0, r0] = rwDist(...p[i]), [d1, r1] = rwDist(...p[i + 1]);
          for (const r of new Set([r0, r1])) {
            if (!r) continue;
            const HD = r.width >= 40 ? 90 : 75;
            const dd = (q) => { const f = [Math.sin(r.heading * Math.PI / 180), -Math.cos(r.heading * Math.PI / 180)], dx = q[0] - r.cx, dz = q[1] - r.cz; return Math.abs(dx * f[0] + dz * f[1]) > r.length / 2 + 120 ? 1e9 : Math.abs(-dx * f[1] + dz * f[0]); };
            const e0 = dd(p[i]), e1 = dd(p[i + 1]);
            if ((e0 - HD) * (e1 - HD) >= 0 || e0 > 1e8 || e1 > 1e8) continue;
            const f = (e0 - HD) / (e0 - e1), x = p[i][0] + (p[i + 1][0] - p[i][0]) * f, z = p[i][1] + (p[i + 1][1] - p[i][1]) * f;
            if (R.at(x, z) === 3) continue;
            let dx = p[i + 1][0] - p[i][0], dz = p[i + 1][1] - p[i][1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
            if (e1 > e0) { dx = -dx; dz = -dz; }
            if (holds.some((h) => Math.hypot(h.x - x, h.z - z) < 20)) continue;
            holds.push({ x, z, dx, dz, hw: t.w / 2, sh: t.sh || 0, ref: t.ref, rw: r });
          }
        }
      }
    }
    for (const h of holds) {
      // solid lines on the holding side (v from -0.3 back) — pattern v: 0 = solid edge, dashes towards the runway
      quadLine([h.x, h.z], [h.dx, h.dz], h.hw - 0.6, 0, 1.75, 2);
      // ILS critical area hold (pattern B) 70 m further back on long precision runways
      const bx = h.x - h.dx * 60, bz = h.z - h.dz * 60;
      if (R.at(bx, bz) === 2 && !holds.some((q) => q !== h && Math.hypot(q.x - bx, q.z - bz) < 30)) quadLine([bx, bz], [h.dx, h.dz], h.hw - 0.6, 0, 1.8, 5);
    }
    b.holds = holds;

    tm('holds');
    // ---------------- stands: lead-in lines, stop bars, wingtip lines; aircraft slots
    const stands = [];
    // segment grid (100 m cells) for nearest-centre-line queries
    const SG = new Map(), SC = 100;
    for (const t of taxis) for (let i = 0; i + 1 < t.pts.length; i++) {
      const [ax0, az0] = t.pts[i], [bx0, bz0] = t.pts[i + 1];
      const c0 = Math.floor(Math.min(ax0, bx0) / SC), c1 = Math.floor(Math.max(ax0, bx0) / SC), r0 = Math.floor(Math.min(az0, bz0) / SC), r1 = Math.floor(Math.max(az0, bz0) / SC);
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) { const k = r * 100000 + c; if (!SG.has(k)) SG.set(k, []); SG.get(k).push([ax0, az0, bx0, bz0]); }
    }
    const taxiFoot = (x, z) => {
      let best = [1e9, 0, 0];
      const c0 = Math.floor(x / SC), r0 = Math.floor(z / SC);
      for (let rad = 0; rad <= 3; rad++) {
        for (let r = r0 - rad; r <= r0 + rad; r++) for (let c = c0 - rad; c <= c0 + rad; c++) {
          if (Math.max(Math.abs(r - r0), Math.abs(c - c0)) !== rad) continue;
          const L2 = SG.get(r * 100000 + c);
          if (L2) for (const q of L2) { const [d, px, pz] = segDist(x, z, q[0], q[1], q[2], q[3]); if (d < best[0]) best = [d, px, pz]; }
        }
        if (best[0] < rad * SC) break;
      }
      return best;
    };
    const lineStands = D.stands.filter((s) => s.line && s.line.length >= 4);
    for (const s of lineStands) {
      const pts = []; for (let i = 0; i + 1 < s.line.length; i += 2) pts.push(L(s.line[i], s.line[i + 1]));
      const fa = taxiFoot(...pts[0]), fb = taxiFoot(...pts[pts.length - 1]);
      if (fa[0] > fb[0]) pts.reverse(); // pts[last] = stop end (away from the taxilane)
      const e = pts[pts.length - 1], p = pts[pts.length - 2];
      const l = Math.hypot(e[0] - p[0], e[1] - p[1]) || 1;
      stands.push({ x: e[0], z: e[1], dx: (e[0] - p[0]) / l, dz: (e[1] - p[1]) / l, ref: s.ref, line: pts });
    }
    // gates only (no parking positions mapped, e.g. LTBA 2018): the stand is ~14 m out from the gate, nose in
    const useGates = !D.stands.some((s) => (s.p && !s.gate) || s.line);
    for (const s of D.stands) {
      if (!s.p || (s.gate && !useGates)) continue;
      let [x, z] = L(...s.p);
      if (s.gate) {
        const [d, fx, fz] = taxiFoot(x, z);
        if (d < 25 || d > 250) continue;
        const ux = (fx - x) / d, uz = (fz - z) / d, o = Math.min(16, d * 0.35);
        x += ux * o; z += uz * o;
        if (stands.some((q) => Math.hypot(q.x - x, q.z - z) < 18)) continue;
        stands.push({ x, z, dx: -ux, dz: -uz, ref: s.ref, line: [[fx, fz], [x, z]], gate: true });
        continue;
      }
      if (stands.some((q) => Math.hypot(q.x - x, q.z - z) < 18)) continue;
      const [d, fx, fz] = taxiFoot(x, z);
      if (d < 20 || d > 220) continue;
      const dx = (x - fx) / d, dz = (z - fz) / d;
      stands.push({ x, z, dx, dz, ref: s.ref, line: [[fx, fz], [x, z]] });
    }
    for (const s of stands) {
      // spacing to the nearest neighbour (lateral) -> the biggest aircraft that fits
      let ds = 1e9;
      for (const q of stands) if (q !== s) { const d = Math.hypot(q.x - s.x, q.z - s.z); if (d < ds) ds = d; }
      s.space = ds;
      lineStrip(s.line, 0.6, 0);
      quadLine([s.x + s.dx * 0.2, s.z + s.dz * 0.2], [s.dx, s.dz], 3, -0.25, 0.25, 4);
    }
    b.stands = stands;
    if (XP && XP.starts.length) {
      // X-Plane ramp starts: exact stand positions + headings, ICAO size category -> aircraft class
      const span = { A: 15, B: 24, C: 36, D: 52, E: 65, F: 80 };
      b.stands = XP.starts.filter((st) => st.type !== 'misc' || !XP.starts.some((q) => q.type !== 'misc')).map((st) => {
        const [x, z] = L(st.lat, st.lon), h = st.hdg * Math.PI / 180;
        return { x, z, dx: Math.sin(h), dz: -Math.cos(h), ref: st.name, space: (span[st.cat] || 36) + 4, cat: st.cat, xp: true, gate: st.type === 'gate' };
      });
    }
    // wingtip clearance lines between neighbouring parallel stands (white), from the stop bar back 45 m
    for (const s of stands) {
      let nb = null, nd = 1e9;
      for (const q of stands) { if (q === s) continue; const d = Math.hypot(q.x - s.x, q.z - s.z); if (d < nd && d < 95 && Math.abs(q.dx * s.dx + q.dz * s.dz) > 0.94 && (q.x - s.x) * -s.dz + (q.z - s.z) * s.dx > 0) { nd = d; nb = q; } }
      if (!nb) continue;
      const mx = (s.x + nb.x) / 2, mz = (s.z + nb.z) / 2, len = Math.min(60, s.space * 1.1);
      if (R.at(mx - s.dx * len, mz - s.dz * len) !== 1) continue;
      lineStrip([[mx + s.dx * 4, mz + s.dz * 4], [mx - s.dx * len, mz - s.dz * len]], 0.5, 3);
    }
    const mlg = ML.geo(true);
    if (mlg && !XP) { const m = new THREE.Mesh(mlg, this.mats.line); m.renderOrder = 3; m.receiveShadow = true; group.add(m); }

    tm('stands');
    // ---------------- buildings, tower, jet bridges
    const BB = new Buf([['aB', 4]]);
    const boxes = []; // [x, y, z, sx, sy, sz, yaw, r, g, b] (world; y = bottom)
    const box = (x, y, z, sx, sy, sz, yaw, c) => boxes.push(x, y, z, sx, sy, sz, yaw, c[0], c[1], c[2]);
    const terminals = [];
    const towerSpots = D.towers.map((t) => ({ p: L(...t.p), h: t.h, fp: t.fp }));
    // X-Plane gateway: control tower objects + facade buildings (terminal kit, hangars, offices); jetway facades
    const xpB = [], xpJet = [];
    if (XP) {
      for (const o of XP.objs || []) if (/control_towers|Control_Towers|\/towers\//.test(o.d) && !/base_buildings|_base\.|office/i.test(o.d)) { const m = /(\d+)m/.exec(o.d.split('/').pop()); towerSpots.push({ p: L(o.lat, o.lon), h: m ? Math.max(25, +m[1]) : 45, xp: true }); }
      for (const f of XP.facs || []) {
        const d = f.d;
        if (/Jetway/i.test(d)) { xpJet.push(f); continue; }
        if (/Fence|fencing|Barrier|Walkway|Blast_Shield|Parking_\d/i.test(d) || f.ring.length < 6) continue;
        const kind = /Terminal_kit|high_glass|BigHall/i.test(d) ? 'terminal' : /hangar/i.test(d) ? 'hangar' : 'other';
        xpB.push({ kind, h: f.h > 0 && f.h < 120 ? f.h : 0, lv: 0, min: 0, outer: f.ring, inners: [], name: '', xp: true });
      }
    }
    const xpRings = xpB.map((q) => ring(q.outer));
    const inXP = (x, z) => xpRings.some((r) => r.length > 2 && pip(r, x, z));
    const wall = (ringPts, yb, top, kind, seed, doorFn) => {
      // outward side: test the longest edge
      let li = 0, ll = 0;
      for (let i = 0; i < ringPts.length; i++) { const p = ringPts[i], q = ringPts[(i + 1) % ringPts.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l > ll) { ll = l; li = i; } }
      return (outerRing, isInner) => {
        const p = ringPts[li], q = ringPts[(li + 1) % ringPts.length];
        const mx = (p[0] + q[0]) / 2, mz = (p[1] + q[1]) / 2, nx = (q[1] - p[1]) / ll, nz = -(q[0] - p[0]) / ll;
        let sg = pip(outerRing, mx + nx * 0.3, mz + nz * 0.3) ? -1 : 1;
        if (isInner) sg = -sg;
        let u = 0;
        for (let i = 0; i < ringPts.length; i++) {
          const a0 = ringPts[i], a1 = ringPts[(i + 1) % ringPts.length], l = Math.hypot(a1[0] - a0[0], a1[1] - a0[1]);
          if (l < 0.05) continue;
          const ex = (a1[1] - a0[1]) / l * sg, ez = -(a1[0] - a0[0]) / l * sg;
          const H = top - yb;
          const dr = doorFn ? doorFn(a0, a1, ex, ez, l) : kind === 1 ? H : 0;
          const v0 = BB.v(a0[0] - ox, yb, a0[1] - oz, ex, 0, ez, u, 0, kind, dr || seed), v1 = BB.v(a1[0] - ox, yb, a1[1] - oz, ex, 0, ez, u + l, 0, kind, dr || seed);
          const v2 = BB.v(a1[0] - ox, top, a1[1] - oz, ex, 0, ez, u + l, H, kind, dr || seed), v3 = BB.v(a0[0] - ox, top, a0[1] - oz, ex, 0, ez, u, H, kind, dr || seed);
          BB.I.push(v0, v1, v2, v0, v2, v3);
          u += l;
        }
      };
    };
    const roofPoly = (outer, inners, top, kind, seed) => {
      const tris = THREE.ShapeUtils.triangulateShape(outer.map(([x, z]) => new THREE.Vector2(x, z)), inners.map((r) => r.map(([x, z]) => new THREE.Vector2(x, z))));
      const all = outer.concat(...inners), base = BB.n;
      for (const [x, z] of all) BB.v(x - ox, top, z - oz, 0, 1, 0, 0, 0, kind, seed);
      for (const [i0, i1, i2] of tris) BB.I.push(base + i0, base + i1, base + i2);
    };
    const rng = rnd(hashS(a.id));
    const bldRings = [];
    b.bldRings = bldRings;
    // own terminal / tower models (landmarks.js loadAirports): their footprints replace the generated buildings
    const AM = w.aptm?.apt?.get(a.id), amR = AM ? [...AM.T.map((t) => t.ring), ...AM.tw.filter((t) => t.ring).map((t) => t.ring)] : [];
    if (AM) for (const t of AM.T) { const r = t.ring.slice(); r.kind = 'terminal'; const yb = AM.it.y ?? w.terrainHeight(AM.it.x, AM.it.z); r.top = yb + t.h; r.h = t.h; bldRings.push(r); terminals.push({ outer: r, top: yb + t.h, yb, area: Math.abs(ringArea(r)), kind: 1, sign: t.sign && { ...t.sign, y: yb + t.sign.y } }); }
    const inAM = (outer, cx, cz) => amR.some((r) => { if (pip(r, cx, cz)) return true; let k = 0; for (const [x, z] of outer) if (pip(r, x, z)) k++; if (k > outer.length * 0.45) return true; let mx = 0, mz = 0; for (const [x, z] of r) { mx += x; mz += z; } return pip(outer, mx / r.length, mz / r.length); });
    for (const bd of xpB.concat(D.buildings)) {
      const outer = ring(bd.outer), inners = (bd.inners || []).map(ring).filter((r) => r.length >= 3);
      if (outer.length < 3) continue;
      const area = Math.abs(ringArea(outer));
      if (area < 12) continue;
      if (bd.kind === 'tower') continue; // drawn as a tower model
      let cx = 0, cz = 0; for (const [x, z] of outer) { cx += x; cz += z; } cx /= outer.length; cz /= outer.length;
      if (AM && inAM(outer, cx, cz)) continue; // drawn by the airport model
      if (AM && AM.tw.some((t) => area < 900 && pip(outer, ...t.xz))) continue;
      if (!bd.xp && xpRings.length && (inXP(cx, cz) || outer.some(([x, z], i) => i % 3 === 0 && inXP(x, z)))) continue; // drawn from the gateway facades
      bldRings.push(outer); outer.xp = !!bd.xp; outer.kind = bd.kind;
      if (towerSpots.some((t) => t.fp && Math.hypot(t.p[0] - cx, t.p[1] - cz) < 25)) continue;
      const kind = bd.kind === 'terminal' ? 1 : bd.kind === 'hangar' ? 2 : bd.kind === 'carpark' ? 3 : bd.kind === 'roof' ? 7 : 0;
      let h = bd.h || (bd.lv ? bd.lv * (kind === 1 ? 5 : 3.6) + 1 : 0);
      if (!h) h = kind === 1 ? 24 : kind === 2 ? (area > 8000 ? 28 : area > 2500 ? 20 : 12) : kind === 3 ? 13 : area > 15000 ? 16 : area > 4000 ? 12 : area > 800 ? 8 : 5;
      let yb = Infinity;
      // (heights of tiles that are not loaded come back as a sentinel far below: ignored)
      const tH = (x, z) => { const h = w.terrainHeight(x, z); return h < a.elev - 300 ? a.elev : h; };
      for (const [x, z] of outer.length > 24 ? outer.filter((_, i) => i % Math.ceil(outer.length / 24) === 0) : outer) yb = Math.min(yb, tH(x, z));
      yb = Math.min(yb, tH(cx, cz)) - 0.3;
      const minH = bd.min || 0;
      const top = yb + 0.3 + h, y0 = yb + (minH ? minH + 0.3 : 0);
      outer.top = top; outer.h = h;
      const seed = 0.1 + rng() * 0.8;
      // hangar doors: walls whose outside faces pavement (apron / taxiway) within 40 m
      const doorFn = kind === 2 ? (p, q, ex, ez, l) => (l > 18 && [0.25, 0.5, 0.75].filter((f) => { const x = p[0] + (q[0] - p[0]) * f + ex * 25, z = p[1] + (q[1] - p[1]) * f + ez * 25; const v = R.at(x, z); return v === 1 || v === 2; }).length >= 2 ? Math.min(h - 3, 16) : 0) : null;
      wall(outer, y0, top, kind, seed, doorFn)(outer, false);
      for (const r of inners) wall(r, y0, top, kind, seed, doorFn)(outer, true);
      roofPoly(outer, inners, top, kind, seed);
      if (kind === 1 || (kind === 0 && area > 6000 && h > 10)) terminals.push({ outer, top, yb, area, kind });
      // rooftop plant on big flat roofs
      if (kind !== 2 && area > 1500 && kind !== 7) {
        const n = Math.min(10, Math.floor(area / 1500));
        for (let k = 0; k < n; k++) {
          const px = cx + (rng() - 0.5) * Math.sqrt(area) * 0.5, pz = cz + (rng() - 0.5) * Math.sqrt(area) * 0.5;
          if (!pip(outer, px, pz)) continue;
          box(px, top, pz, 3 + rng() * 5, 1.5 + rng() * 2, 2 + rng() * 4, rng() * 0.2 + hd, [0.55, 0.56, 0.57]);
        }
      }
    }
    // control tower(s): OSM often maps several (ATC tower + observation / fire-training towers): one per airport,
    // two at large airports when they are > 1 km apart (apron towers), mapped heights / footprints first
    let towers = [];
    for (const t of towerSpots.slice().sort((p, q) => (!!q.xp - !!p.xp) || (!!q.fp - !!p.fp) || (q.h || 0) - (p.h || 0))) {
      if (towers.length >= (a.type === 'large_airport' ? 2 : 1) || towers.some((q) => Math.hypot(q.p[0] - t.p[0], q.p[1] - t.p[1]) < 1000)) continue;
      towers.push(t);
    }
    if (AM && AM.tw.length) {
      const t = AM.tw[0], yb = AM.it.y ?? w.terrainHeight(...t.xz); towers = []; b.towerLight = [t.xz[0], yb + t.h + 4.4, t.xz[1]]; a.towerPos = [t.xz[0], yb + t.cab, t.xz[1]];
    } else if (!towers.length && terminals.length) {
      // none mapped: beside the biggest terminal, landside (away from the aprons)
      const T = terminals.slice().sort((p, q) => q.area - p.area)[0];
      let cx = 0, cz = 0; for (const [x, z] of T.outer) { cx += x; cz += z; } cx /= T.outer.length; cz /= T.outer.length;
      let best = null;
      for (let k = 0; k < 16; k++) {
        const an = k / 16 * Math.PI * 2, dx = Math.cos(an), dz = Math.sin(an);
        let r = 20; while (r < 600 && pip(T.outer, cx + dx * r, cz + dz * r)) r += 10;
        const x = cx + dx * (r + 60), z = cz + dz * (r + 60);
        if (R.at(x, z) || this.inside(x, z) !== a) continue;
        const sc = (R.at(cx - dx * (r + 80), cz - dz * (r + 80)) === 1 ? 2 : 0);
        if (!best || sc > best[0]) best = [sc, x, z];
      }
      if (best) towers = [{ p: [best[1], best[2]], h: 58 }];
    }
    for (const t of towers) {
      const [x, z] = t.p, H = Math.max(35, t.h || 60), yb = w.terrainHeight(x, z) - 0.5;
      const cyl = (r0, r1, y0, y1, seg, kind) => {
        let u = 0;
        for (let i = 0; i < seg; i++) {
          const a0 = i / seg * Math.PI * 2, a1 = (i + 1) / seg * Math.PI * 2, am = (a0 + a1) / 2, l = 2 * Math.PI * r0 / seg;
          const nx = Math.cos(am), nz = Math.sin(am), ny = (r0 - r1) / (y1 - y0);
          const q = [[a0, r0, y0], [a1, r0, y0], [a1, r1, y1], [a0, r1, y1]].map(([an, r, y], k) => BB.v(x + Math.cos(an) * r - ox, y, z + Math.sin(an) * r - oz, nx, ny, nz, u + (k === 1 || k === 2 ? l : 0), y - y0, kind, 0));
          BB.I.push(q[0], q[1], q[2], q[0], q[2], q[3]);
          u += l;
        }
        const c = BB.v(x - ox, y1, z - oz, 0, 1, 0, 0, 0, kind, 0);
        const ring2 = []; for (let i = 0; i <= seg; i++) { const an = i / seg * Math.PI * 2; ring2.push(BB.v(x + Math.cos(an) * r1 - ox, y1, z + Math.sin(an) * r1 - oz, 0, 1, 0, 0, 0, kind, 0)); }
        for (let i = 0; i < seg; i++) BB.I.push(c, ring2[i], ring2[i + 1]);
      };
      const top = yb + H;
      cyl(4.2, 3.6, yb, top - 13, 16, 4);
      cyl(6.5, 7.2, top - 13, top - 9.5, 12, 4);
      cyl(7.2, 8.4, top - 9.5, top - 4.5, 10, 5);
      cyl(8.8, 8.0, top - 4.5, top - 3.6, 12, 4);
      cyl(0.25, 0.2, top - 3.6, top + 4, 4, 4);
      // simple tower base building
      box(x + 9, yb, z, 16, 7, 16, hd, [0.6, 0.6, 0.58]);
      b.towerLight = [x, top + 4.2, z];
      a.towerPos = [x, top - 6, z];
    }
    // jet bridges: OSM ways, else generated from occupied contact stands (done with the aircraft, see _aircraft)
    b.terminals = terminals;
    b.jbXp = !!(XP && xpJet.length);
    b.jbOsm = (b.jbXp ? xpJet.map((f) => f.ring) : D.jetbridges).map((r) => { const o = []; for (let i = 0; i + 1 < r.length; i += 2) o.push(L(r[i], r[i + 1])); return o; }).filter((o) => o.length >= 2);
    const bg = BB.geo();
    if (bg) { const m = new THREE.Mesh(bg, this.mats.bld); m.castShadow = true; m.receiveShadow = true; group.add(m); }

    tm('bld');
    // ---------------- airfield signs (mandatory: white on red; location: yellow on black; direction: black on
    // yellow), terminal name board, ILS localiser arrays + glide-path masts
    {
      const signs = []; // { x, z, yaw (face normal), parts: [[text, kind]] } kind 0 location, 1 mandatory, 2 direction
      const rwName = (r) => r ? `${r.ends[0]}-${r.ends[1]}` : '';
      for (const h of holds) {
        const off = h.hw + (h.sh || 0) + 7, rx = -h.dz, rz = h.dx;
        for (const sd of [1, -1]) {
          const parts = [];
          if (h.ref && sd === 1) parts.push([h.ref, 0]);
          parts.push([rwName(h.rw), 1]);
          signs.push({ x: h.x - h.dx * 1.0 + rx * off * sd, z: h.z - h.dz * 1.0 + rz * off * sd, fx: -h.dx, fz: -h.dz, parts });
        }
      }
      // direction signs before junctions of differently named taxiways
      const key = (x, z) => `${Math.round(x)},${Math.round(z)}`;
      const ends = new Map();
      for (const t of taxis) {
        if (!t.ref || t.lane) continue;
        for (let i = 0; i < t.pts.length; i++) {
          const k = key(...t.pts[i]);
          if (!ends.has(k)) ends.set(k, []);
          ends.get(k).push({ t, i });
        }
      }
      let nDir = 0;
      for (const list of ends.values()) {
        const refs = new Set(list.map((e) => e.t.ref));
        if (refs.size < 2 || nDir > 260) continue;
        for (const e of list) {
          const p = e.t.pts, i = e.i;
          for (const back of [-1, 1]) {
            const j = i + back;
            if (j < 0 || j >= p.length) continue;
            // approaching along e.t from p[j] towards p[i]
            const L0 = Math.hypot(p[i][0] - p[j][0], p[i][1] - p[j][1]);
            if (L0 < 50) continue;
            const ax = (p[i][0] - p[j][0]) / L0, az = (p[i][1] - p[j][1]) / L0;
            const parts = [[e.t.ref, 0]];
            for (const o of list) {
              if (o.t.ref === e.t.ref) continue;
              const q = o.t.pts, k2 = o.i + 1 < q.length ? o.i + 1 : o.i - 1;
              if (k2 < 0) continue;
              const bx = q[k2][0] - q[o.i][0], bz = q[k2][1] - q[o.i][1], bl = Math.hypot(bx, bz) || 1;
              const cr = ax * (bz / bl) - az * (bx / bl), dt = ax * bx / bl + az * bz / bl;
              const arrow = dt > 0.7 ? '↑' : dt < -0.7 ? '' : cr > 0 ? (dt > 0.2 ? '↗' : '→') : (dt > 0.2 ? '↖' : '←');
              if (!arrow) continue;
              const txt = arrow === '→' || arrow === '↗' ? `${o.t.ref}${arrow}` : `${arrow}${o.t.ref}`;
              if (!parts.some((q2) => q2[0] === txt)) parts.push([txt, 2]);
            }
            if (parts.length < 2) continue;
            const d0 = Math.min(45, L0 * 0.6), rx = -az, rz = ax, off = e.t.w / 2 + (e.t.sh || 0) + 6;
            // left side of the taxiway, facing the approaching aircraft
            const x = p[i][0] - ax * d0 - rx * off, z = p[i][1] - az * d0 - rz * off;
            if (R.at(x, z) && R.at(x, z) !== 6) continue;
            signs.push({ x, z, fx: -ax, fz: -az, parts: parts.slice(0, 4) });
            nDir++;
          }
        }
      }
      if (XP) { const xs = this._xpSigns(XP, L); if (xs.length) group.add(this._signMesh(xs, ox, oz, (x, z) => w.terrainHeight(x, z))); }
      else if (signs.length) group.add(this._signMesh(signs, ox, oz, (x, z) => w.terrainHeight(x, z)));
      // terminal name board on the landside facade of the biggest terminal
      const NAMES = { LTBA: 'ATATÜRK HAVALİMANI', LTFM: 'İSTANBUL HAVALİMANI', LTFJ: 'SABİHA GÖKÇEN', LTBU: 'TEKİRDAĞ ÇORLU', LTBR: 'YENİŞEHİR', LTBH: 'ÇANAKKALE', LTBG: 'BANDIRMA', LTBQ: 'KOCAELİ CENGİZ TOPEL' };
      const T = terminals.filter((q) => q.kind === 1).sort((p2, q) => q.area - p2.area)[0] || terminals.sort((p2, q) => q.area - p2.area)[0];
      const board = NAMES[a.id] || (a.kind === 'c' && a.name ? a.name.replace(/ Havalimanı$/, '').toLocaleUpperCase('tr') + (a.name.length < 22 ? ' HAVALİMANI' : '') : null);
      if (T && board) {
        let best = null;
        for (let i = 0; i < T.outer.length; i++) {
          const p0 = T.outer[i], p1 = T.outer[(i + 1) % T.outer.length], l = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
          if (l < 40) continue;
          let nx = (p1[1] - p0[1]) / l, nz = -(p1[0] - p0[0]) / l;
          const mx = (p0[0] + p1[0]) / 2, mz = (p0[1] + p1[1]) / 2;
          if (pip(T.outer, mx + nx * 2, mz + nz * 2)) { nx = -nx; nz = -nz; }
          const v = R.at(mx + nx * 40, mz + nz * 40), v2 = R.at(mx + nx * 90, mz + nz * 90);
          if (v === 1 || v === 2 || v2 === 1) continue; // airside
          if (!best || l > best.l) best = { l, mx, mz, nx, nz };
        }
        const sg = T.sign; if (sg) best = { l: sg.l, mx: sg.xz[0], mz: sg.xz[1], nx: sg.n[0], nz: sg.n[1], h: sg.h, col: sg.col };
        if (best) group.add(this._nameBoard((sg && sg.t) || board, best, sg ? sg.y : T.top, ox, oz));
      }
      // ILS: localiser antenna array 300 m beyond the far end, glide-path mast beside the touchdown zone
      for (const r of a._rw) {
        if (!r.spec || !r.spec.ils) continue;
        const f = [Math.sin(r.heading * Math.PI / 180), -Math.cos(r.heading * Math.PI / 180)], rr = [-f[1], f[0]];
        for (const e of [0, 1]) {
          if (!r.spec.ils[e]) continue;
          const sg = e === 0 ? 1 : -1, dsp = (r.disp && r.disp[e]) || 0;
          // localiser serves landings towards the far end: array beyond it
          const lx = r.cx + f[0] * sg * (r.length / 2 + 300), lz = r.cz + f[1] * sg * (r.length / 2 + 300);
          const ly = w.terrainHeight(lx, lz);
          if (ly > 0.5 && !(R.at(lx, lz) === 3)) {
            for (let k = -6; k <= 6; k++) { const x = lx + rr[0] * k * 3.2, z = lz + rr[1] * k * 3.2; box(x, w.terrainHeight(x, z), z, 0.25, 3.2, 0.25, 0, [0.85, 0.85, 0.82]); }
            box(lx, ly + 3.0, lz, 0.4, 0.35, 40, Math.atan2(rr[0], rr[1]), [0.8, 0.8, 0.78]);
            box(lx - f[0] * sg * 25, w.terrainHeight(lx - f[0] * sg * 25, lz - f[1] * sg * 25) - 0.1, lz - f[1] * sg * 25, 4, 2.8, 3, Math.atan2(f[0], f[1]), [0.85, 0.84, 0.8]); // shelter
          }
          // glide path: 300 m in from the threshold, 120 m to the side
          const s0 = -r.length / 2 + dsp + 300;
          const gx = r.cx + f[0] * sg * s0 + rr[0] * sg * (r.width / 2 + 120), gz = r.cz + f[1] * sg * s0 + rr[1] * sg * (r.width / 2 + 120);
          if (R.at(gx, gz) === 0) {
            const gy = w.terrainHeight(gx, gz);
            box(gx, gy, gz, 0.5, 15, 0.5, 0, [0.9, 0.3, 0.2]);
            for (const hh of [5, 9, 13]) box(gx, gy + hh, gz, 1.4, 0.7, 0.4, Math.atan2(f[0], f[1]), [0.88, 0.88, 0.85]);
            box(gx + rr[0] * sg * 6, gy, gz + rr[1] * sg * 6, 3, 2.6, 2.5, Math.atan2(f[0], f[1]), [0.85, 0.84, 0.8]);
          }
        }
      }
    }
    // ---------------- apron flood light masts, taxiway / apron lights
    const ls = new LightSet();
    if (XP) this._xpLights(XP, ls, L, yF);
    for (const t of XP ? [] : taxis) {
      if (t.lane) continue;
      let acc = 0;
      const p = t.rs;
      for (let i = 0; i + 1 < p.length; i++) {
        const [x0, z0] = p[i], [x1, z1] = p[i + 1], l = Math.hypot(x1 - x0, z1 - z0);
        while (acc < l) {
          const f = acc / l, x = x0 + (x1 - x0) * f, z = z0 + (z1 - z0) * f;
          if (!inRunway(x, z, 2) && R.at(x, z) === 2) {
            ls.add([x, yF(x, z) + 0.25, z], [0.1, 1, 0.35], 0.22, 1.1, MODE.STEADY, 0, 0);
            const nx = -(z1 - z0) / l, nz = (x1 - x0) / l, hw = t.w / 2 + t.sh + 0.8;
            if ((Math.floor(acc / 30) + i) % 2 === 0) for (const sd of [1, -1]) { const ex = x + nx * hw * sd, ez = z + nz * hw * sd; if (R.at(ex, ez) === 0) ls.add([ex, yF(ex, ez) + 0.35, ez], [0.12, 0.25, 1], 0.25, 1.2, MODE.STEADY, 0, 0); }
          }
          acc += 30;
        }
        acc -= l;
      }
    }
    if (XP) this._xpObjects(b, XP, { L, yF, box, ls, w });
    for (const ap of XP && XP.objs && XP.objs.some((o) => /Lighting|streetlights|apron_light|HighMast/.test(o.d)) ? [] : aprons) {
      if (ap.area < 6000) continue;
      const o = ap.outer;
      let acc = 40;
      const ccw = ringArea(o) > 0 ? 1 : -1;
      for (let i = 0; i < o.length; i++) {
        const [x0, z0] = o[i], [x1, z1] = o[(i + 1) % o.length], l = Math.hypot(x1 - x0, z1 - z0);
        while (acc < l) {
          const f = acc / l;
          let x = x0 + (x1 - x0) * f, z = z0 + (z1 - z0) * f;
          // just outside the apron edge
          const nx = (z1 - z0) / l * ccw, nz = -(x1 - x0) / l * ccw;
          x += nx * 4; z += nz * 4;
          if (R.at(x, z) === 0 || R.at(x, z) === 4) {
            const y = w.terrainHeight(x, z);
            mast(b, box, ls, x, y, z, 28, Math.atan2(nx, nz));
          }
          acc += 120;
        }
        acc -= l;
      }
    }
    if (b.towerLight) { ls.add(b.towerLight, [1, 1, 1], 1.2, 10, MODE.BEACON, 0, 0, [0.1, 1.0, 0.3]); ls.add([b.towerLight[0] + 1, b.towerLight[1] - 0.6, b.towerLight[2]], [1, 0.06, 0.03], 0.4, 2.2, MODE.STEADY, 0, 0); }
    try { decor(this, b, { a, XP, L, yF, w, R, box, ls, group, ox, oz, terminals: b.terminals, mats: this.mats }); } catch (e) { console.warn('aptdecor', a.id, e); }
    if (ls.count) { const p = ls.build([ox, 0, oz]); p.position.set(0, 0, 0); p.userData.night = true; group.add(p); } // (group is already at ox / oz: positions are relative)

    tm('lights');
    // ---------------- car park cars
    const cars = [];
    const carCol = [[0.85, 0.85, 0.85], [0.06, 0.06, 0.07], [0.55, 0.56, 0.58], [0.32, 0.33, 0.35], [0.5, 0.08, 0.06], [0.1, 0.18, 0.4], [0.82, 0.82, 0.8], [0.7, 0.7, 0.72]];
    for (const p of parks) {
      const o = p.outer;
      // orientation: longest edge
      let li = 0, ll = 0;
      for (let i = 0; i < o.length; i++) { const q = o[(i + 1) % o.length], l = Math.hypot(q[0] - o[i][0], q[1] - o[i][1]); if (l > ll) { ll = l; li = i; } }
      const q = o[(li + 1) % o.length], ux = (q[0] - o[li][0]) / ll, uz = (q[1] - o[li][1]) / ll;
      let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
      for (const [x, z] of o) { const u = x * ux + z * uz, v = -x * uz + z * ux; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
      if ((u1 - u0) * (v1 - v0) > 4e6) continue;
      for (let v = v0 + 3; v < v1 - 2; v += 16) for (const vo of [0, 5.2]) for (let u = u0 + 2; u < u1 - 2; u += 2.6) {
        const vv = v + vo, x = u * ux - vv * uz, z = u * uz + vv * ux;
        if (rng() > 0.72) continue;
        if (!pip(o, x, z) || p.inners.some((r) => pip(r, x, z))) continue;
        const c = carCol[(rng() * carCol.length) | 0];
        cars.push(x, w.terrainHeight(x, z) + 0.12, z, Math.atan2(-uz, ux) + Math.PI / 2 + (rng() - 0.5) * 0.08, c[0], c[1], c[2]);
      }
    }
    if (XP) xpCars(XP, L, w, R, cars, rng);
    if (cars.length) group.add(this._carMesh(cars, ox, oz));
    b.boxes = boxes;

    tm('cars');
    // ---------------- terrain mask (1 px ≈ 4 m; R = aerodrome grass, G = paved underlay)
    const MS = 1024, bb = a._bb, mw = bb.x1 - bb.x0, mh = bb.z1 - bb.z0, S = Math.max(mw, mh) / MS;
    const MW = Math.min(MS, Math.ceil(mw / S)), MH = Math.min(MS, Math.ceil(mh / S));
    const cv = document.createElement('canvas'); cv.width = MW; cv.height = MH;
    const g2 = cv.getContext('2d');
    g2.fillStyle = '#000'; g2.fillRect(0, 0, MW, MH);
    const toPx = (x, z) => [(x - bb.x0) / S, (z - bb.z0) / S];
    g2.filter = 'blur(2px)';
    g2.fillStyle = '#f00';
    g2.beginPath();
    for (const r of a._bnd) { r.forEach(([x, z], i) => { const [px, pz] = toPx(x, z); i ? g2.lineTo(px, pz) : g2.moveTo(px, pz); }); g2.closePath(); }
    g2.fill('evenodd');
    g2.filter = 'none';
    const img = g2.getImageData(0, 0, MW, MH), d = img.data;
    // paved underlay from the raster (G), buildings / car parks keep photo-free grey too
    for (let y = 0; y < MH; y++) {
      const wz = bb.z0 + (y + 0.5) * S;
      for (let x = 0; x < MW; x++) {
        const wx = bb.x0 + (x + 0.5) * S;
        const v = (R.at(wx, wz) ? 1 : 0) + (R.at(wx - 1.3, wz - 1.3) ? 1 : 0) + (R.at(wx + 1.3, wz + 1.3) ? 1 : 0) + (R.at(wx - 1.3, wz + 1.3) ? 1 : 0) + (R.at(wx + 1.3, wz - 1.3) ? 1 : 0);
        const k = (y * MW + x) * 4;
        d[k + 1] = v * 51; d[k + 3] = 255;
      }
    }
    // courtyards / notches between buildings and pavement (e.g. LTFM's pier recesses) are paved too: morphological
    // closing (dilate + erode) of pavement ∪ building footprints, applied only next to buildings; then the grass
    // replacement is limited to ~380 m from the pavement (chamfer distance) except at LTFM
    {
      const N = MW * MH;
      const cb = document.createElement('canvas'); cb.width = MW; cb.height = MH;
      const gb = cb.getContext('2d'); gb.fillStyle = '#000'; gb.fillRect(0, 0, MW, MH); gb.fillStyle = '#fff';
      for (const ring of b.bldRings) { gb.beginPath(); ring.forEach(([x, z], i) => { const [px, pz] = toPx(x, z); i ? gb.lineTo(px, pz) : gb.moveTo(px, pz); }); gb.closePath(); gb.fill(); }
      const bd = gb.getImageData(0, 0, MW, MH).data;
      const bldM = new Uint8Array(N), pv = new Uint8Array(N);
      for (let k = 0; k < N; k++) { bldM[k] = bd[k * 4] > 100 ? 1 : 0; pv[k] = d[k * 4 + 1] > 200 || bldM[k] ? 1 : 0; }
      // separable max / min filters (square structuring element)
      const morph = (src, r, dil) => {
        const tmp = new Uint8Array(N), out = new Uint8Array(N);
        for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
          let v = dil ? 0 : 1;
          for (let k = Math.max(0, x - r); k <= Math.min(MW - 1, x + r); k++) { const q = src[y * MW + k]; if (dil ? q : !q) { v = dil ? 1 : 0; break; } }
          tmp[y * MW + x] = v;
        }
        for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
          let v = dil ? 0 : 1;
          for (let k = Math.max(0, y - r); k <= Math.min(MH - 1, y + r); k++) { const q = tmp[k * MW + x]; if (dil ? q : !q) { v = dil ? 1 : 0; break; } }
          out[y * MW + x] = v;
        }
        return out;
      };
      const r = Math.max(1, Math.round(28 / S));
      const closed = morph(morph(pv, r, true), r, false), nearB = morph(bldM, Math.max(1, Math.round(25 / S)), true);
      for (let k = 0; k < N; k++) if (closed[k] && nearB[k]) d[k * 4 + 1] = 255;
      if (a.id !== 'LTFM') {
        // chamfer distance (px) to pavement
        const D2 = new Float32Array(N).fill(1e9);
        for (let k = 0; k < N; k++) if (d[k * 4 + 1] > 100) D2[k] = 0;
        const s2 = Math.SQRT2;
        for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
          const k = y * MW + x; let v = D2[k];
          if (x > 0) v = Math.min(v, D2[k - 1] + 1); if (y > 0) { v = Math.min(v, D2[k - MW] + 1); if (x > 0) v = Math.min(v, D2[k - MW - 1] + s2); if (x < MW - 1) v = Math.min(v, D2[k - MW + 1] + s2); }
          D2[k] = v;
        }
        for (let y = MH - 1; y >= 0; y--) for (let x = MW - 1; x >= 0; x--) {
          const k = y * MW + x; let v = D2[k];
          if (x < MW - 1) v = Math.min(v, D2[k + 1] + 1); if (y < MH - 1) { v = Math.min(v, D2[k + MW] + 1); if (x < MW - 1) v = Math.min(v, D2[k + MW + 1] + s2); if (x > 0) v = Math.min(v, D2[k + MW - 1] + s2); }
          D2[k] = v;
        }
        for (let k = 0; k < N; k++) { const dm = D2[k] * S, f = Math.min(1, Math.max(0, (420 - dm) / 160)); d[k * 4] = Math.round(d[k * 4] * f); }
      }
    }
    // (+ the lamps in and in front of the ground handling garages)
    const lamps = depotFrames(a).flatMap((D) => [-0.32, 0, 0.32].map((k) => { const p = D.front.clone().addScaledVector(D.along, k * D.w).addScaledVector(D.out, -2); return [p.x, p.z, 8, 0.55]; }));
    paintPools((b.masts || []).concat(lamps), d, MW, MH, S, bb); // flood-light pools (B)
    const mt = new THREE.DataTexture(new Uint8Array(d.buffer), MW, MH, THREE.RGBAFormat);
    mt.flipY = false; mt.magFilter = THREE.LinearFilter; mt.minFilter = THREE.LinearMipmapLinearFilter; mt.generateMipmaps = true; mt.needsUpdate = true;
    b.mask = mt;
    b.maskRect = new THREE.Vector4(bb.x0, bb.z0, MW * S, MH * S);
    b.maskOpt = new THREE.Vector4(ax[0], ax[1], a.id === 'LTFM' ? 1 : 0, hashS(a.id) % 1000 / 1000);

    tm('mask');
    this.built.set(a, b);
    w.root.add(group);
    group.traverse((o) => o.layers.enable(5));
    if (this.models) this._aircraft(b);
    else this._boxMesh(b);
    if (/[?&]elog/.test(location.search)) console.log(`[aptgen] ${a.id} built in ${(performance.now() - t0).toFixed(0)} ms: ${taxis.length} taxiways, ${aprons.length} aprons, ${stands.length} stands, ${holds.length} holds, ${D.buildings.length} buildings, ${cars.length / 7} cars | ${tms.join(', ')}`);
  }

  // ---------------------------------------------------------------------------------------------- X-Plane gateway
  // pavement polygons (Bézier edges flattened at bake), in file order (later on top), every marking line with its
  // apt.dat line type, all into the raster for placement / grass mask
  _xpGround(b, { a, R, ox, oz, yF, L, group, XP, aprons }) {
    const PT = new Buf([['aP', 4]]), PA = new Buf([['aP', 4]]);
    // OSM aprons the gateway scenery leaves out (grass in front of the terminal otherwise: LTBA, LTAT, LTCR, LTBI …): under
    // the gateway pavement, only where it covers less than 85 % of the apron
    const inR = (r, x, z) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > z) !== (r[j][1] > z) && x < (r[j][0] - r[i][0]) * (z - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
    const xr = XP.pavements.filter((p) => p.s !== 3 && p.s !== 13 && p.s !== 15).map((p) => p.rings.map((r) => { const o = []; for (let i = 0; i + 1 < r.length; i += 2) o.push(L(r[i], r[i + 1])); return o; }));
    for (const ap of aprons) {
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, k = 0, cov = 0;
      for (const [x, z] of ap.outer) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
      for (let i = 0; i < 144; i++) { const x = x0 + (x1 - x0) * (i % 12 + 0.5) / 12, z = z0 + (z1 - z0) * ((i / 12 | 0) + 0.5) / 12; if (!inR(ap.outer, x, z) || ap.inners.some((r) => inR(r, x, z))) continue; k++; if (xr.some((r) => inR(r[0], x, z) && !r.slice(1).some((h) => inR(h, x, z)))) cov++; }
      if (!k || cov > k * 0.85) continue;
      const all = ap.outer.concat(...ap.inners), base = PA.n, tris = THREE.ShapeUtils.triangulateShape(ap.outer.map(([x, z]) => new THREE.Vector2(x, z)), ap.inners.map((r) => r.map(([x, z]) => new THREE.Vector2(x, z))));
      for (const [x, z] of all) PA.v(x - ox, yF(x, z) + 0.012, z - oz, 0, 1, 0, 1, 0, 0, 0);
      for (const [i0, i1, i2] of tris) { PA.I.push(base + i0, base + i1, base + i2); R.tri(...all[i0], ...all[i1], ...all[i2], 1, false); }
    }
    const n = XP.pavements.length;
    XP.pavements.forEach((p, idx) => {
      if (p.s === 3 || p.s === 13 || p.s === 15) return; // turf / water / transparent
      const rings = p.rings.map((r) => { const o = []; for (let i = 0; i + 1 < r.length; i += 2) o.push(L(r[i], r[i + 1])); return o; }).filter((r) => r.length >= 3);
      if (!rings.length) return;
      const conc = p.s === 2 || (p.s >= 50 && p.s <= 57);
      const dirt = p.s === 4 || p.s === 5;
      const B = conc ? PA : PT, kind = conc ? 1 : dirt ? 4 : 0, lift = 0.03 + 0.03 * idx / Math.max(1, n);
      let tris;
      try { tris = THREE.ShapeUtils.triangulateShape(rings[0].map(([x, z]) => new THREE.Vector2(x, z)), rings.slice(1).map((r) => r.map(([x, z]) => new THREE.Vector2(x, z)))); } catch (e) { return; }
      const all = [].concat(...rings), base = B.n;
      for (const [x, z] of all) B.v(x - ox, yF(x, z) + lift, z - oz, 0, 1, 0, kind, 0, 0, 0);
      for (const [i0, i1, i2] of tris) { B.I.push(base + i0, base + i1, base + i2); R.tri(...all[i0], ...all[i1], ...all[i2], conc ? 1 : 2, false); }
    });
    for (const pad of depotPads(a)) { // concrete under and in front of the ground handling garage (depot.js)
      const base = PA.n; for (const [x, z] of pad) PA.v(x - ox, yF(x, z) + 0.025, z - oz, 0, 1, 0, 1, 0, 0, 0);
      PA.I.push(base, base + 1, base + 2, base, base + 2, base + 3); R.tri(...pad[0], ...pad[1], ...pad[2], 1, false); R.tri(...pad[0], ...pad[2], ...pad[3], 1, false);
    }
    for (const [B, m] of [[PT, this.mats.taxi], [PA, this.mats.apron]]) { const g = B.geo(); if (g) { const me = new THREE.Mesh(g, m); me.receiveShadow = true; group.add(me); } }
    // markings: apt.dat line type -> line shader type (+ black border for the 50+ variants)
    const ML = new Buf([['aL', 4]]);
    const MAP = { 1: 0, 2: 7, 3: 1, 4: 2, 5: 8, 6: 5, 7: 9, 8: 10, 9: 11, 20: 3, 21: 13, 22: 12 };
    const rwy = a._rw.map((r) => ({ r, f: [Math.sin(r.heading * Math.PI / 180), -Math.cos(r.heading * Math.PI / 180)] }));
    const rwyDist = (x, z) => { let best = 1e9; for (const { r, f } of rwy) { const dx = x - r.cx, dz = z - r.cz; if (Math.abs(dx * f[0] + dz * f[1]) > r.length / 2 + 200) continue; best = Math.min(best, Math.abs(-dx * f[1] + dz * f[0])); } return best; };
    for (const ln of XP.lines) {
      const code = ln.t, base = code > 50 ? code - 50 : code, ty = MAP[base];
      if (ty === undefined) continue;
      const border = code > 50 ? 1 : 0;
      const pts = []; for (let i = 0; i + 1 < ln.pts.length; i += 2) pts.push(L(ln.pts[i], ln.pts[i + 1]));
      if (pts.length < 2) continue;
      // hold lines: the dashed side faces the runway
      let sgn = 1, v0 = -0.6, v1 = 0.6;
      if (ty === 2 || ty === 8 || ty === 5) {
        const m = Math.floor((pts.length - 1) / 2), [xa, za] = pts[m], [xb, zb] = pts[m + 1], l = Math.hypot(xb - xa, zb - za) || 1;
        const nx = -(zb - za) / l, nz = (xb - xa) / l, mx = (xa + xb) / 2, mz = (za + zb) / 2;
        sgn = rwyDist(mx + nx * 5, mz + nz * 5) < rwyDist(mx - nx * 5, mz - nz * 5) ? 1 : -1;
        v0 = -0.4; v1 = 2.1;
      }
      let u = 0;
      for (let i = 0; i + 1 < pts.length; i++) {
        const [x0, z0] = pts[i], [x1, z1] = pts[i + 1], l = Math.hypot(x1 - x0, z1 - z0);
        if (l < 0.05) continue;
        const nx = -(z1 - z0) / l * sgn, nz = (x1 - x0) / l * sgn;
        const q = [[x0, z0, v0, u], [x1, z1, v0, u + l], [x1, z1, v1, u + l], [x0, z0, v1, u]].map(([x, z, v, uu]) => ML.v(x + nx * v - ox, yF(x + nx * v, z + nz * v) + 0.1, z + nz * v - oz, 0, 1, 0, v, uu, ty, border));
        ML.I.push(q[0], q[1], q[2], q[0], q[2], q[3]);
        u += l;
      }
    }
    const mg = ML.geo(true);
    if (mg) { const m = new THREE.Mesh(mg, this.mats.line); m.renderOrder = 3; m.receiveShadow = true; group.add(m); }
  }
  // lights along apt.dat light runs: 101/107 green taxi centre, 102 blue edge, 103/104/108 amber hold / guard,
  // 105 alternating green-amber (ILS critical area), 106 red stop bar
  _xpLights(XP, ls, L, yF) {
    for (const lr of XP.lights) {
      const t = lr.t, sp = t === 102 ? 30 : t === 103 || t === 104 || t === 106 || t === 108 ? 3 : 15;
      const pts = []; for (let i = 0; i + 1 < lr.pts.length; i += 2) pts.push(L(lr.pts[i], lr.pts[i + 1]));
      let acc = 0, k = 0;
      for (let i = 0; i + 1 < pts.length; i++) {
        const [x0, z0] = pts[i], [x1, z1] = pts[i + 1], l = Math.hypot(x1 - x0, z1 - z0);
        while (acc < l) {
          const f = acc / l, x = x0 + (x1 - x0) * f, z = z0 + (z1 - z0) * f, y = yF(x, z) + (t === 102 ? 0.35 : 0.12);
          const amber = [1, 0.62, 0.08];
          if (t === 102) ls.add([x, y, z], [0.12, 0.25, 1], 0.22, 0.7, MODE.STEADY, 0, 0);
          else if (t === 103 || t === 108) ls.add([x, y, z], amber, 0.18, 1.2, MODE.STEADY, 0, 0);
          else if (t === 104) ls.add([x, y + 0.2, z], amber, 0.3, 2, MODE.BLINK, (k % 2) * 0.5, 0);
          else if (t === 105) ls.add([x, y, z], k % 2 ? amber : [0.1, 1, 0.35], 0.2, 1.1, MODE.STEADY, 0, 0);
          else if (t === 106) ls.add([x, y, z], [1, 0.08, 0.05], 0.2, 1.4, MODE.STEADY, 0, 0);
          else ls.add([x, y, z], [0.1, 1, 0.35], 0.18, 0.6, MODE.STEADY, 0, 0);
          acc += sp; k++;
        }
        acc -= l;
      }
    }
  }
  // apt.dat row 20 signs: {@Y} direction (black on yellow), {@L} location (yellow on black), {@R} mandatory (white
  // on red), {@B} distance remaining (white on black); {^l} etc. arrows; {@@} switches to the back face; '|' divider
  _xpSigns(XP, L) {
    const ARW = { u: '↑', d: '↓', l: '←', r: '→', lu: '↖', ru: '↗', ld: '↙', rd: '↘' };
    const MODE_K = { Y: 2, L: 0, R: 1, B: 3 };
    const out = [];
    for (const sg of XP.signs) {
      const faces = [[], []];
      let face = 0, mode = 2, cur = null;
      const push = (ch) => { if (!cur || cur[1] !== mode) { cur = [ch, mode]; faces[face].push(cur); } else cur[0] += ch; };
      const t = sg.text;
      for (let i = 0; i < t.length; i++) {
        const c = t[i];
        if (c === '{') {
          const j = t.indexOf('}', i);
          if (j < 0) break;
          for (const tok of t.slice(i + 1, j).split(',')) {
            const k = tok.trim();
            if (k === '@@') { face = 1; cur = null; }
            else if (k[0] === '@' && MODE_K[k[1]] !== undefined) { mode = MODE_K[k[1]]; cur = null; }
            else if (k[0] === '^' && ARW[k.slice(1)]) push(ARW[k.slice(1)]);
            else if (/^r\d$/.test(k)) push('•');
            else if (k === 'no-entry') push('⊘');
            else if (k.length === 1) push(k);
          }
          i = j;
        } else if (c === '|') { cur = null; }
        else if (c === '_') push(' ');
        else push(c);
      }
      if (!faces[0].length && !faces[1].length) continue;
      const [x, z] = L(sg.lat, sg.lon), h = sg.hdg * Math.PI / 180;
      out.push({ x, z, fx: -Math.sin(h), fz: Math.cos(h), parts: faces[0].length ? faces[0] : faces[1], back: faces[1].length ? faces[1] : null, size: sg.size });
    }
    return out;
  }
  // DSF objects (X-Plane library paths) -> our generated equivalents at the exact positions / headings
  _xpObjects(b, XP, { L, yF, box, ls, w }) {
    const veh = [], planes = [];
    for (const o of XP.objs || []) {
      const d = o.d, nm = d.split('/').pop(), [x, z] = L(o.lat, o.lon), yaw = -o.hdg * Math.PI / 180; // model nose (-z) to the heading
      const y = yF(x, z);
      // ramp equipment -> GSE models (sim/world/earth/aptgse.js), placed / filtered in _aircraft (placeGSE)
      const fwd = [-Math.sin(yaw), -Math.cos(yaw)], rgt = [Math.cos(yaw), -Math.sin(yaw)];
      const lot = (key, nx, nz, sx, sz) => { for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) { const u = (i - (nx - 1) / 2) * sx, v = (k - (nz - 1) / 2) * sz; veh.push([key, x + rgt[0] * u + fwd[0] * v, y, z + rgt[1] * u + fwd[1] * v, yaw]); } };
      if (/Belt_Loader/i.test(nm)) veh.push(['belt@1.6', x, y, z, yaw]);
      else if (/Tug|Tow_Tractor|Pushback/i.test(nm)) veh.push(['tugTBL', x, y, z, yaw]);
      else if (/Lugg_Train/i.test(nm)) veh.push(['bagTrain', x, y, z, yaw]);
      else if (/Luggage_Truck/i.test(nm)) veh.push(['bagTrac', x, y, z, yaw]);
      else if (/Cargo_Dolly_wPod/i.test(nm)) veh.push(['uldDolly', x, y, z, yaw]);
      else if (/Cargo_Dolly/i.test(nm)) veh.push(['dolly', x, y, z, yaw]);
      else if (/Lugg_Cart|Luggage_Cart|Dolly/i.test(nm)) veh.push(['bagCart', x, y, z, yaw]);
      else if (/Cargo_Loader/i.test(nm)) veh.push(['kLoader@1.5', x, y, z, yaw]);
      else if (/Catering/i.test(nm)) veh.push(['cater@0', x, y, z, yaw]);
      else if (/PAX_stairs|Stair/i.test(nm)) veh.push(['stairs@3.4', x, y, z, yaw]);
      else if (/Fuel_Truck|Fuel_truck/i.test(nm)) veh.push(['fuel', x, y, z, yaw]);
      else if (/Bus/i.test(nm) && /Ramp_Equipment|vehicles/i.test(d)) veh.push(['bus', x, y, z, yaw]);
      else if (/GPU|Air_Start/i.test(nm)) veh.push(['gpu', x, y, z, yaw]);
      else if (/Cargo_Container|Container/i.test(nm)) veh.push(['uld', x, y, z, yaw]);
      else if (/Pod_Lot|Pod_Pkng/i.test(nm)) lot('uld', 4, 2, 2.4, 2.0);
      else if (/Pallete_Pkng|Palette_Pkng/i.test(nm)) lot('pallet', 3, 2, 3.0, 3.8);
      else if (/Palette|Pallete/i.test(nm)) veh.push(['pallet', x, y, z, yaw]);
      else if (/fire_department|Fire_Truck|ARFF|striker/i.test(d)) veh.push(['fire', x, y, z, yaw]);
      else if (/Fire_Station/i.test(nm)) for (const sg of [1, -1]) for (let k = -1; k <= 1; k++) veh.push(['fire', x + fwd[0] * 22 * sg + rgt[0] * k * 5, y, z + fwd[1] * 22 * sg + rgt[1] * k * 5, sg > 0 ? yaw : yaw + Math.PI, null, 'fs' + o.lat + (sg > 0 ? 'a' : 'b')]);
      else if (/Lighting|streetlights|apron_light|HighMast|Flood/i.test(d) && !/uplights/.test(d)) {
        const H = /Tall|HighMast|High/i.test(nm) ? 28 : /Med/i.test(nm) ? 18 : /Short|Omni/i.test(nm) ? 10 : 14;
        const gy = w.terrainHeight(x, z);
        mast(b, box, ls, x, gy, z, H, yaw, /streetlights\/Hwy|Residential|HighwayLight/.test(d) ? 'road' : 'apron');
      } else if (/hangars\/(\d+)x(\d+)x(\d+)/.test(d)) {
        const m = /(\d+)x(\d+)x(\d+)/.exec(nm);
        box(x, w.terrainHeight(x, z), z, +m[1], +m[3] * 1.6, +m[2], yaw, [0.75, 0.77, 0.78]);
      } else if (/aircraft\/(airliners|cargo)\//.test(d) && !/prop|helo/i.test(nm)) planes.push({ x, z, hdg: o.hdg, heavy: /heavy|wide|747|777|A330|A340|A380/i.test(nm) }); // (military / GA / helicopter statics: no model)
    }
    b.xpVeh = veh;
    b.xpPlanes = planes;
  }

  // airfield signs: one textured mesh per airport (canvas atlas: 64 px per metre), panel 1.1 m tall on two legs,
  // both faces printed, internally lit at night
  _signMesh(signs, ox, oz, hAt) {
    const PX = 64, HP = 70;
    const partW = (t) => 0.5 + 0.62 * [...t].length;
    const fw = (parts) => parts.reduce((s2, p) => s2 + partW(p[0]), 0);
    const items = signs.map((sg) => { const wf = fw(sg.parts), wb = sg.back ? fw(sg.back) : wf; return { ...sg, w: Math.max(wf, wb), faces: [sg.parts, sg.back || sg.parts] }; });
    const CW = 2048;
    let x = 0, y = 0;
    for (const it of items) {
      it.cells = [];
      for (let f = 0; f < 2; f++) { const wp = Math.ceil(it.w * PX); if (x + wp > CW) { x = 0; y += HP + 2; } it.cells.push([x, y]); x += wp + 2; }
    }
    const CH = Math.min(4096, 1 << Math.ceil(Math.log2(y + HP + 8)));
    const c = document.createElement('canvas'); c.width = CW; c.height = CH;
    const g = c.getContext('2d');
    g.fillStyle = '#111'; g.fillRect(0, 0, CW, CH);
    const COL = [['#0d0d0d', '#f4c21b'], ['#c4161c', '#ffffff'], ['#f4c21b', '#0d0d0d'], ['#0d0d0d', '#ffffff']];
    for (const it of items) for (let f = 0; f < 2; f++) {
      const [cx0, cy0] = it.cells[f];
      if (cy0 + HP > CH) continue;
      const parts = it.faces[f], wf = fw(parts);
      g.fillStyle = '#0d0d0d'; g.fillRect(cx0, cy0, Math.ceil(it.w * PX), HP);
      let px = cx0 + Math.round((it.w - wf) * PX / 2);
      for (const [t, k] of parts) {
        const wp = Math.round(partW(t) * PX);
        g.fillStyle = COL[k][0]; g.fillRect(px, cy0, wp, HP);
        if (k === 0) { g.strokeStyle = COL[k][1]; g.lineWidth = 4; g.strokeRect(px + 5, cy0 + 5, wp - 10, HP - 10); }
        g.fillStyle = COL[k][1];
        g.font = `bold ${Math.round(HP * 0.68)}px Arial, Helvetica, sans-serif`;
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(t, px + wp / 2, cy0 + HP * 0.54);
        px += wp;
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = this.w.aniso || 8; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter;
    const P = [], N = [], UV = [], I = [];
    const quad = (pts, n, uv) => { const b0 = P.length / 3; for (let i = 0; i < 4; i++) { P.push(...pts[i]); N.push(...n); UV.push(...uv[i]); } I.push(b0, b0 + 1, b0 + 2, b0, b0 + 2, b0 + 3); };
    const dark = [(CW - 4) / CW, 1 - (CH - 4) / CH];
    for (const it of items) {
      const H = { 1: 0.8, 2: 1.0, 3: 1.25, 4: 0.9, 5: 0.75 }[it.size] || 1.1;
      const sc = H / 1.1, hw = it.w / 2 * sc;
      const y0 = hAt(it.x, it.z) + 0.55, y1 = y0 + H, fx = it.fx, fz = it.fz, rx = fz, rz = -fx, d = 0.15; // r = the viewer's right
      const X = it.x - ox, Z = it.z - oz;
      const C = (s1, s2, yy) => [X + rx * s1 + fx * s2, yy, Z + rz * s1 + fz * s2];
      const uv = (f) => { const [ax0, ay0] = it.cells[f]; return [ax0 / CW, (ax0 + it.w * PX) / CW, 1 - (ay0 + HP) / CH, 1 - ay0 / CH]; };
      let [u0, u1, v0, v1] = uv(0);
      // front (faces +f): left-to-right as seen by the viewer = -r .. +r
      quad([C(-hw, d, y0), C(hw, d, y0), C(hw, d, y1), C(-hw, d, y1)], [fx, 0, fz], [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
      [u0, u1, v0, v1] = uv(1);
      quad([C(hw, -d, y0), C(-hw, -d, y0), C(-hw, -d, y1), C(hw, -d, y1)], [-fx, 0, -fz], [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
      quad([C(-hw, -d, y1), C(-hw, d, y1), C(hw, d, y1), C(hw, -d, y1)], [0, 1, 0], [dark, dark, dark, dark]);
      quad([C(-hw, -d, y0), C(-hw, d, y0), C(-hw, d, y1), C(-hw, -d, y1)], [-rx, 0, -rz], [dark, dark, dark, dark]);
      quad([C(hw, d, y0), C(hw, -d, y0), C(hw, -d, y1), C(hw, d, y1)], [rx, 0, rz], [dark, dark, dark, dark]);
      for (const s1 of [-hw * 0.7, hw * 0.7]) {
        const g0 = y0 - 0.55;
        quad([C(s1 - 0.05, 0.02, g0), C(s1 + 0.05, 0.02, g0), C(s1 + 0.05, 0.02, y0), C(s1 - 0.05, 0.02, y0)], [fx, 0, fz], [dark, dark, dark, dark]);
        quad([C(s1 + 0.05, -0.02, g0), C(s1 - 0.05, -0.02, g0), C(s1 - 0.05, -0.02, y0), C(s1 + 0.05, -0.02, y0)], [-fx, 0, -fz], [dark, dark, dark, dark]);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
    geo.setIndex(I);
    // winding from the normals
    for (let i = 0; i < I.length; i += 3) {
      const a0 = I[i], b0 = I[i + 1], c0 = I[i + 2];
      const ux = P[b0 * 3] - P[a0 * 3], uy = P[b0 * 3 + 1] - P[a0 * 3 + 1], uz = P[b0 * 3 + 2] - P[a0 * 3 + 2], vx = P[c0 * 3] - P[a0 * 3], vy = P[c0 * 3 + 1] - P[a0 * 3 + 1], vz = P[c0 * 3 + 2] - P[a0 * 3 + 2];
      if ((uy * vz - uz * vy) * N[a0 * 3] + (uz * vx - ux * vz) * N[a0 * 3 + 1] + (ux * vy - uy * vx) * N[a0 * 3 + 2] < 0) { I[i + 1] = c0; I[i + 2] = b0; }
    }
    geo.setIndex(I);
    geo.computeBoundingSphere();
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, metalness: 0 });
    extendStandard(mat, { emissive: 'totalEmissiveRadiance += diffuseColor.rgb * uNight * 1.4;', key: 'apt-signs' });
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true; m.receiveShadow = true;
    return m;
  }

  // terminal name in big letters on the landside facade (alpha-tested plane, lit at night)
  _nameBoard(text, e, top, ox, oz) {
    const c = document.createElement('canvas'); c.width = 2048; c.height = 192;
    const g = c.getContext('2d');
    g.clearRect(0, 0, 2048, 192);
    g.font = 'bold 150px Arial, Helvetica, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const tw = g.measureText(text).width, sc = Math.min(1, 1980 / tw);
    g.save(); g.translate(1024, 100); g.scale(sc, 1);
    g.fillStyle = e.col || '#ffffff'; g.fillText(text, 0, 0); g.restore();
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = this.w.aniso || 8;
    const Hm = e.h || 4.2, Wm = Math.min(e.l * 0.8, Hm * 2048 / 192 * Math.min(1, tw * sc / 1980) * 1.0 + 2);
    const geo = new THREE.PlaneGeometry(Wm, Hm);
    const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: false, alphaTest: 0.4, roughness: 0.4, metalness: 0.2, side: THREE.DoubleSide });
    extendStandard(mat, { emissive: 'totalEmissiveRadiance += diffuseColor.rgb * uNight * 2.0;', key: 'apt-name' });
    const m = new THREE.Mesh(geo, mat);
    m.position.set(e.mx + e.nx * 0.6 - ox, top - Hm / 2 - 1.2, e.mz + e.nz * 0.6 - oz);
    m.rotation.y = Math.atan2(e.nx, e.nz);
    return m;
  }

  _carMesh(cars, ox, oz) {
    return carMeshes(this, cars, ox, oz);
  }
  _carMeshOld(cars, ox, oz) {
    const g = new THREE.BoxGeometry(4.4, 0.8, 1.8); g.translate(0, 0.55, 0);
    const c = new THREE.BoxGeometry(2.4, 0.6, 1.6); c.translate(-0.2, 1.25, 0);
    const geo = mergeGeos([g, c]);
    const n = cars.length / 7, m = new THREE.InstancedMesh(geo, this.mats.inst, n);
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), V = new THREE.Vector3(), Sc = new THREE.Vector3(1, 1, 1), C = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const k = i * 7;
      Q.setFromAxisAngle(Y, cars[k + 3]); V.set(cars[k] - ox, cars[k + 1], cars[k + 2] - oz);
      M.compose(V, Q, Sc); m.setMatrixAt(i, M); m.setColorAt(i, C.setRGB(cars[k + 4], cars[k + 5], cars[k + 6]));
    }
    m.receiveShadow = true;
    m.computeBoundingSphere();
    return m;
  }
  _boxMesh(b) {
    if (b.boxMesh) { b.group.remove(b.boxMesh); b.boxMesh.geometry.dispose(); b.boxMesh.dispose?.(); }
    const B = b.boxes, n = B.length / 10;
    if (!n) return;
    const g = poleGeo();
    const m = new THREE.InstancedMesh(g, this.mats.inst, n);
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), V = new THREE.Vector3(), Sc = new THREE.Vector3(), C = new THREE.Color();
    const ox = b.a.x, oz = b.a.z;
    for (let i = 0; i < n; i++) {
      const k = i * 10;
      Q.setFromAxisAngle(Y, B[k + 6]); V.set(B[k] - ox, B[k + 1], B[k + 2] - oz); Sc.set(B[k + 3], B[k + 4], B[k + 5]);
      M.compose(V, Q, Sc); m.setMatrixAt(i, M); m.setColorAt(i, C.setRGB(B[k + 7], B[k + 8], B[k + 9]));
    }
    m.castShadow = true; m.receiveShadow = true;
    m.computeBoundingSphere();
    b.group.add(m);
    b.boxMesh = m;
  }

  // static airliners at the stands + filler rows on aprons without mapped stands, GSE, jet bridges
  // ground handling garage: the hall the service vehicles and the pushback tug wait in
  _depot(b) {
    b.depots = depotFrames(b.a);
    for (const F of b.depots) this._hall(b, F);
  }
  _hall(b, F) {
    const g = buildGseGarage(F.spec, b.a.id, null, null), y = this._groundView(b.a, b.R).terrainHeight(F.c.x, F.c.z);
    g.position.set(F.c.x - b.a.x, y, F.c.z - b.a.z); g.rotation.y = F.yaw;
    b.group.add(g);
    const q = (l, o) => { const p = F.c.clone().addScaledVector(F.along, l).addScaledVector(F.out, o); return [p.x, p.z]; }, hw = F.w / 2, hd = F.spec.d / 2, r = [q(-hw, -hd), q(hw, -hd), q(hw, hd), q(-hw, hd)];
    r.kind = 'gse'; b.bldRings.push(r);
  }
  _aircraft(b) {
    b.acDone = true;
    this._depot(b);
    b.bridgeFeet = [];
    const M = this.models, a = b.a, R = b.R, w = this._groundView(b.a, b.R), rng = rnd(hashS(a.id + 'ac'));
    const yF = (x, z) => a.elev + fieldOffset(a, x, z);
    const place = []; // { model, x, z, hdg(rad, nose dir), }
    const occ = [];
    const bR = (b.bldRings || []).map((r) => { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const [x, z] of r) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } return { r, x0, x1, z0, z1 }; });
    const inBld = (x, z) => bR.some((q) => x > q.x0 && x < q.x1 && z > q.z0 && z < q.z1 && pip(q.r, x, z));
    const fits = (x, z, dx, dz, m, strict = true) => {
      // fuselage + wingtips on the apron (filler rows: clear of taxiways / taxilanes too), clear of other aircraft
      const len = m.len, sp = m.span / 2, rx = -dz, rz = dx;
      for (const [f, s] of [[0.1, 0], [0.5, 0], [0.92, 0], [0.48, 1], [0.48, -1], [0.95, 0.3], [0.95, -0.3]]) {
        const px = x - dx * len * f + rx * sp * s * 0.95, pz = z - dz * len * f + rz * sp * s * 0.95, v = R.at(px, pz);
        if (strict ? v !== 1 : !v || v === 3) return false;
        if (inBld(px, pz)) return false;
      }
      for (const o of occ) if (Math.hypot(o[0] - (x - dx * len / 2), o[1] - (z - dz * len / 2)) < (o[2] + Math.max(len, m.span)) * 0.5) return false;
      // clear of light masts (aptdecor.js mast(): b.mastFeet [x, z, r]): fuselage, wing and tailplane boxes + margin
      const ccx = x - dx * len / 2, ccz = z - dz * len / 2;
      for (const [mx, mz, mr] of b.mastFeet || []) {
        const ex = mx - ccx, ez = mz - ccz;
        if (ex * ex + ez * ez > (len + sp) * (len + sp)) continue;
        const al = -(ex * dx + ez * dz), ac = Math.abs(ex * rx + ez * rz);
        if ((Math.abs(al) < len / 2 + mr + 1.5 && ac < 3.5 + mr) || (Math.abs(al - len * 0.03) < len * 0.15 + mr && ac < sp + mr + 2) || (Math.abs(al - len * 0.42) < len * 0.09 + mr && ac < sp * 0.36 + mr + 1.5)) return false;
      }
      return true;
    };
    // realistic occupancy: only real stands (X-Plane ramp starts / OSM parking positions), ~60 % of the contact gates,
    // ~35 % of the remote stands; the type follows the stand's ICAO size category (C/D narrow-body, E 777, F 777 /
    // 747 / A380); the nose wheel sits on the ramp-start point (X-Plane convention) and nothing may overlap
    const NOSEGEAR = { a320: 5.1, b737: 4.9, b779: 6.6, b77f: 6.2, b744: 7.6, a380: 6.1 };
    // cargo aprons (X-Plane stand names): Istanbul's SmartIST cargo apron = the K stands west of the terminal, Atatürk's
    // cargo apron = the S stands south-east of the international terminal: only freighters there - Turkish Cargo 777Fs
    // (sim/aircraft/liveries.js b77f default), now and then a foreign one (FedEx / DHL / Emirates SkyCargo); wide-body
    // (E / F) stands only, at most CARGO.max of them
    const CARGO = { LTFM: { re: /^K\d+-/, max: 6, occ: 0.5 }, LTBA: { re: /^S\d+_/, max: 3, occ: 0.45 } }[a.id];
    let nCargo = 0;
    // carrier mix per airport (weights; '' = foreign / default paint): THY hub LTFM, Pegasus LTFJ, holiday coast
    // SunExpress / Corendon / THY, Izmir SunExpress / AJet / THY / Pegasus, elsewhere THY / AJet / Pegasus
    const MIXES = {
      LTFM: { thy: 0.72, ajet: 0.08, sxs: 0.05, '': 0.15 }, LTBA: { thy: 0.6, ajet: 0.1, '': 0.3 }, LTFJ: { pgt: 0.7, ajet: 0.2, thy: 0.05, '': 0.05 },
      LTAI: { sxs: 0.32, cai: 0.2, thy: 0.2, pgt: 0.08, '': 0.2 }, LTBS: { sxs: 0.3, cai: 0.25, thy: 0.15, '': 0.3 }, LTFE: { sxs: 0.3, cai: 0.25, thy: 0.15, '': 0.3 },
      LTFG: { sxs: 0.4, cai: 0.2, thy: 0.2, pgt: 0.1, '': 0.1 }, LTBJ: { sxs: 0.32, ajet: 0.25, thy: 0.2, pgt: 0.18, '': 0.05 }, LTAC: { ajet: 0.45, thy: 0.3, pgt: 0.2, '': 0.05 },
    };
    // Greece: Aegean and the airlines from abroad that fly there, charter flights on the islands
    const GREEK = {
      LGAV: { aee: 0.46, ryr: 0.1, ezy: 0.06, dlh: 0.06, baw: 0.05, wzz: 0.05, afr: 0.04, aza: 0.04, klm: 0.03, aua: 0.03, thy: 0.03, sas: 0.02, lot: 0.01, ein: 0.01, tap: 0.01 },
      LGTS: { aee: 0.3, ryr: 0.25, wzz: 0.11, ezy: 0.08, ewe: 0.08, dlh: 0.06, aua: 0.05, tui: 0.04, thy: 0.03 }, '': { aee: 0.3, tui: 0.14, exs: 0.13, ryr: 0.12, ezy: 0.11, cfg: 0.06, ewe: 0.04, 'ph-hsc': 0.04, nax: 0.03, edw: 0.03 },
    };
    const MIXD = MIXES[a.id] || (/^LG/.test(a.id) ? GREEK[a.id] || GREEK[''] : { thy: 0.38, ajet: 0.34, pgt: 0.28 });
    const ONLY = { ryr: 'b737', tui: 'b737', exs: 'b737', 'ph-hsc': 'b737', nax: 'b737', klm: 'b737', lot: 'b737', sas: 'b737', ajet: 'b737', sxs: 'b737', cai: 'b737' }; for (const k of ['aee', 'ezy', 'dlh', 'baw', 'wzz', 'afr', 'aza', 'aua', 'ein', 'tap', 'ewe', 'cfg', 'edw']) ONLY[k] = 'a320';
    const pickCarrier = () => { let r = rng(); for (const [k, v] of Object.entries(MIXD)) { if ((r -= v) < 0) return k; } return 'thy'; };
    // narrow-body stand: the carrier picks the type (AJet / SunExpress / Corendon fly 737s, THY / Pegasus both)
    const narrow = () => { const c = pickCarrier(), m = ONLY[c] || (rng() < 0.5 ? 'a320' : 'b737'); return [M[m] ? m : 'a320', c]; };
    const pickXp = (s) => {
      const r = rng(), cat = s.cat || (s.space >= 76 ? 'F' : s.space >= 64 ? 'E' : s.space >= 40 ? 'D' : 'C');
      if (cat === 'F') return r < 0.6 ? 'b779' : r < 0.78 && a.id === 'LTFM' ? 'a380' : r < 0.9 ? 'b744' : 'a320';
      if (cat === 'E') return r < 0.7 ? 'b779' : r < 0.78 ? 'b744' : 'a320';
      if (cat === 'C' || cat === 'D') return 'a320';
      return null; // A / B: light aircraft stands
    };
    // the player's ramp starts stay free (airports.js pickStartStands): wide-body starts keep a 45 m radius clear
    const starts = (a._stands || []).filter((q) => q.start);
    const reserved = (x, z) => starts.some((q) => Math.hypot(q.x - x, q.z - z) < (q.start === 'b' || q.start === 'G' ? 45 : 30)); // (MARS sub-stands overlap)
    b.reserved = reserved;
    // airliners only at civil airports (military / GA fields: no static airliners)
    const civil = !a.kind || a.kind === 'c';
    for (const s of b.stands) {
      if (!civil || reserved(s.x, s.z)) continue;
      if (CARGO && CARGO.re.test(s.ref || '')) {
        // freighter stand: 777F or nothing
        if (!M.b77f || nCargo >= CARGO.max || !/[EF]/.test(s.cat || '') || rng() > CARGO.occ) continue;
        const m = M.b77f, off = s.xp ? NOSEGEAR.b77f : -1.5, x = s.x + s.dx * off, z = s.z + s.dz * off;
        if (!fits(x, z, s.dx, s.dz, m, false)) continue;
        const r = rng(), liv = r < 0.75 ? 'thy' : r < 0.84 ? 'fedex' : r < 0.92 ? 'dhl' : 'uae';
        place.push({ m: 'b77f', x, z, dx: s.dx, dz: s.dz, s, carrier: liv === 'thy' ? 'thy' : '', cargoLiv: liv });
        occ.push([x - s.dx * m.len / 2, z - s.dz * m.len / 2, Math.max(m.len, m.span) * 0.92]);
        nCargo++;
        continue;
      }
      if (rng() > (s.gate ? 0.62 : 0.36)) continue;
      let name = pickXp(s), carrier = null;
      if (!name || !M[name]) continue;
      if (name === 'a320') [name, carrier] = narrow();
      for (const nm of [name, 'a320']) {
        const m = M[nm];
        // nose tip ahead of the ramp-start point by the nose-gear offset (OSM stop positions: 1.5 m short)
        const off = s.xp ? NOSEGEAR[nm] || 5 : -1.5;
        const x = s.x + s.dx * off, z = s.z + s.dz * off;
        if (!fits(x, z, s.dx, s.dz, m, false)) continue;
        place.push({ m: nm, x, z, dx: s.dx, dz: s.dz, s, carrier: nm === name ? carrier : null });
        occ.push([x - s.dx * m.len / 2, z - s.dz * m.len / 2, Math.max(m.len, m.span) * 0.92]);
        break;
      }
    }
    // a civil airport is never completely empty: one narrow-body at the first free contact / remote stand
    if (civil && !place.length && M.a320) {
      for (const s of b.stands.slice().sort((p, q) => (!!q.gate - !!p.gate))) {
        if (reserved(s.x, s.z) || (s.cat && !/[C-F]/.test(s.cat))) continue;
        const m = M.a320, off = s.xp ? NOSEGEAR.a320 : -1.5, x = s.x + s.dx * off, z = s.z + s.dz * off;
        if (!fits(x, z, s.dx, s.dz, m, false)) continue;
        place.push({ m: 'a320', x, z, dx: s.dx, dz: s.dz, s });
        occ.push([x - s.dx * m.len / 2, z - s.dz * m.len / 2, Math.max(m.len, m.span) * 0.92]);
        break;
      }
    }
    const geo = w.geo;
    // jet bridges + GSE
    const boxes = b.boxes, box = (x, y, z, sx, sy, sz, yaw, c) => boxes.push(x, y, z, sx, sy, sz, yaw, c[0], c[1], c[2]);
    // (jetway.js: model of every bridge, footprints for the GSE placement)
    const bridge = (Tx, Tz, Ex, Ez, floor, face = null, j = null) => {
      const l = Math.hypot(Ex - Tx, Ez - Tz) || 1, u = [(Ex - Tx) / l, (Ez - Tz) / l], y0 = yF(Tx, Tz), k = Math.max(4, l - 4.6);
      j ||= { T: [Tx, Tz], used: true };
      j.pose = { T: [Tx, Tz], C: [Ex, Ez], y0, yg: Math.min(y0, w.terrainHeight(Tx, Tz)) - 0.04, yc: w.terrainHeight(Tx + u[0] * k, Tz + u[1] * k) - 0.02, hr: HR, hc: floor, face: face || u, ext: face ? 1 : 0 };
      for (const q of feetOf(j.pose)) { q.j = j; b.bridgeFeet.push(q); }
      return j;
    };
    const vehA = (b.xpVeh || []).slice();
    for (const q of civil ? b.xpPlanes || [] : []) {
      const h = q.hdg * Math.PI / 180, name = q.heavy ? 'b744' : 'a320', m = M[name];
      if (!m) continue;
      const dx = Math.sin(h), dz = -Math.cos(h), x = q.x + dx * m.len * 0.4, z = q.z + dz * m.len * 0.4;
      if (reserved(q.x, q.z) || reserved(x - dx * m.len / 2, z - dz * m.len / 2) || !fits(x, z, dx, dz, m, false)) continue;
      place.push({ m: name, x, z, dx, dz });
      occ.push([x - dx * m.len / 2, z - dz * m.len / 2, Math.max(m.len, m.span) * 0.92]);
    }
    // jet bridges: each occupied contact stand docks the nearest free bridge (rotunda = first point of the mapped
    // way / gateway facade) to its L1 door; the other bridges stay parked as mapped
    const wallD = (p) => { let d = 1e9; for (const q of bR) if (p[0] > q.x0 - 60 && p[0] < q.x1 + 60 && p[1] > q.z0 - 60 && p[1] < q.z1 + 60) for (let i = 0; i < q.r.length; i++) d = Math.min(d, segDist(p[0], p[1], ...q.r[i], ...q.r[(i + 1) % q.r.length])[0]); return d; };
    const jbs = b.jbOsm.map((j) => { const T = j[0], E = j[j.length - 1]; return !b.jbXp && wallD(E) + 3 < wallD(T) ? { T: E, E: T, used: false } : { T, E, used: false }; });
    const doorOf = (p) => { const T = GSE_AC[p.m] || GSE_AC.a320, d = T.L1 * this.models[p.m].len, rx = -p.dz, rz = p.dx; return [p.x - p.dx * d - rx * T.dw, p.z - p.dz * d - rz * T.dw]; };
    for (const p of place) {
      if (!p.s || !p.s.gate) continue;
      const [doorX, doorZ] = doorOf(p), rx = -p.dz, rz = p.dx, floor = (GSE_AC[p.m] || GSE_AC.a320).sill - 0.04;
      let best = null;
      for (const j of jbs) {
        if (j.used) continue;
        const d = Math.hypot(j.T[0] - doorX, j.T[1] - doorZ), side = (j.T[0] - doorX) * -rx + (j.T[1] - doorZ) * -rz;
        if (d < 9 || d > 48 || side < 4) continue;
        if (!best || d < best[0]) best = [d, j];
      }
      p.served = true;
      if (best) { best[1].used = true; p.docked = true; const o = CAB + GAP; best[1].Ef = [doorX - rx * o, doorZ - rz * o]; bridge(...best[1].T, ...best[1].Ef, floor, [rx, rz], best[1]); continue; }
      if (b.jbOsm.length) continue;
      // no bridges mapped at all: from the nearest terminal wall
      let bw = null;
      for (const T of b.terminals) for (let i = 0; i < T.outer.length; i++) {
        const [d, x, z] = segDist(doorX, doorZ, ...T.outer[i], ...T.outer[(i + 1) % T.outer.length]);
        if (!bw || d < bw[0]) bw = [d, x, z];
      }
      if (bw && bw[0] > 8 && bw[0] < 48) {
        const ex = doorX - rx * (CAB + GAP), ez = doorZ - rz * (CAB + GAP);
        jbs.push(bridge(bw[1] + (ex - bw[1]) / bw[0] * 3, bw[2] + (ez - bw[2]) / bw[0] * 3, ex, ez, floor, [rx, rz])); p.docked = true;
      }
    }
    // contact gates are only occupied when a bridge can dock (no airliner beside an idle jet bridge)
    for (let i = place.length - 1; i >= 0; i--) { const p = place[i]; if (p.s && p.s.gate && !p.docked && jbs.some((j) => Math.hypot(j.T[0] - p.x, j.T[1] - p.z) < 50)) place.splice(i, 1); }
    // parked (undocked) bridges: retracted towards the rotunda where the mapped position would cut a parked aircraft
    // (the player's gate starts count as occupied by the largest type that fits, so its bridge waits clear of the nose)
    const guests = starts.filter((q) => q.start === 'g' || q.start === 'G').map((q) => { const m = q.start === 'G' ? 'b779' : 'a320', h = q.heading * Math.PI / 180, dx = Math.sin(h), dz = -Math.cos(h); return { m, x: q.x + dx * NOSEGEAR[m], z: q.z + dz * NOSEGEAR[m], dx, dz, pad: 5 }; }).filter((q) => M[q.m]);
    // several mapped ways from one rotunda (one per stand line): a single bridge
    const drawn = jbs.filter((j) => j.used && j.pose);
    const hitAc = (x, z) => place.concat(guests).some((p) => { const m = M[p.m], cx = p.x - p.dx * m.len / 2, cz = p.z - p.dz * m.len / 2, ex = x - cx, ez = z - cz; if (Math.abs(ex) > 45 || Math.abs(ez) > 45) return false; const al = -(ex * p.dx + ez * p.dz), ac = Math.abs(ex * -p.dz + ez * p.dx); return (Math.abs(al) < m.len / 2 + 1 + (p.pad || 0) && ac < 4 + (p.pad || 0)) || (Math.abs(al - m.len * 0.03) < m.len * 0.14 && ac < m.span / 2 + 1.5); });
    for (const j of jbs) {
      if (j.used || drawn.some((q) => Math.hypot(q.T[0] - j.T[0], q.T[1] - j.T[1]) < 4)) continue;
      drawn.push(j);
      const L0 = Math.hypot(j.E[0] - j.T[0], j.E[1] - j.T[1]) || 1;
      let f = 1;
      for (let d = 3; d <= L0; d += 2) if (hitAc(j.T[0] + (j.E[0] - j.T[0]) * d / L0, j.T[1] + (j.E[1] - j.T[1]) * d / L0)) { f = Math.max(6, d - 6) / L0; break; }
      j.Ef = [j.T[0] + (j.E[0] - j.T[0]) * Math.min(1, f), j.T[1] + (j.E[1] - j.T[1]) * Math.min(1, f)];
      bridge(j.T[0], j.T[1], j.Ef[0], j.Ef[1], 4.2, null, j);
    }
    b.bridges = jbs.filter((j) => j.pose && Math.hypot(j.pose.C[0] - j.T[0], j.pose.C[1] - j.T[1]) > 5);
    buildBridges(this, b);
    // ground equipment + crew (sim/world/earth/aptgse.js): turnaround sets around the served aircraft by type and stand
    // state, marshallers at arriving gates, authored gateway equipment away from empty stands (equipment parking)
    const empty = b.stands.filter((s) => !place.some((p) => p.s === s));
    const veh0 = vehA.filter((v) => !starts.some((q) => Math.hypot(q.x - v[1], q.z - v[3]) < 30) && !empty.some((s) => Math.abs(s.x - v[1]) < 60 && Math.abs(s.z - v[3]) < 60 && Math.hypot(s.x - s.dx * 20 - v[1], s.z - s.dz * 20 - v[3]) < 32));
    const gs = placeGSE(this, b, { place: civil ? place : [], M, starts, reserved, empty: civil ? empty : [], veh0, rng, NOSEGEAR, w });
    const hAt = (x, z) => w.terrainHeight(x, z) + (R.at(x, z) === 4 ? 0.12 : R.at(x, z) ? 0.01 : 0);
    b.gse = Object.assign(buildGSE(this, b, gs.V, gs.crew, a.x, a.z, hAt), { V: gs.V, crew: gs.crew });
    b.gseCheck = () => gseCheck(b);
    vdgs(b, place); // stand guidance boards: type + OK at docked gates
    b.place = place; // (verification: _dbg/apts/check.js)
    this._boxMesh(b);
    // liveries: narrow-bodies got their carrier at the stand; wide-bodies: THY 777s (THY flies no 747 / A380), the
    // rest foreign (default paint); a carrier the model has no livery for -> THY or the default paint
    for (const p of place) {
      if (p.cargoLiv) { p.liv = p.cargoLiv; continue; } // freighters: livery id (sim/aircraft/liveries.js b77f)
      if (p.carrier == null && /^LG/.test(a.id)) p.carrier = p.m === 'b779' ? ['uae', 'qtr', 'etd'][(rng() * 2.999) | 0] : '';
      if (p.carrier && liveryList(p.m).some((l) => l.id === p.carrier && !l.carrier)) { p.liv = p.carrier; continue; } // airlines from abroad: by the id of their paint
      if (p.carrier == null) p.carrier = p.m === 'b779' && rng() < (a.id === 'LTFM' || a.id === 'LTBA' ? 0.8 : 0.5) ? 'thy' : '';
      if (p.carrier && !carriersOf(p.m).includes(p.carrier)) p.carrier = carriersOf(p.m).includes('thy') && rng() < 0.5 ? 'thy' : '';
      p.liv = p.carrier;
    }
    // instanced aircraft (3 LODs per model and livery)
    b.ac = {};
    this.acMats ||= {};
    for (const name of Object.keys(M)) for (const liv of new Set(['', ...place.filter((p) => p.m === name).map((p) => p.liv)])) {
      const list = place.filter((p) => p.m === name && p.liv === liv);
      if (!list.length) continue;
      const mat = (this.acMats[name + liv] ||= this.mats.acLiv(name, liv));
      // tilted onto the field plane (LTFM's runways slope ~1 %: all gear legs on the pavement)
      const nrm = new THREE.Vector3(-(a._gx || 0), 1, -(a._gz || 0)).normalize(), qT = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), nrm);
      const mats = list.map((p) => {
        const yaw = Math.atan2(-p.dx, -p.dz); // model nose = -z
        // gear on the pavement top (pavement is drawn 3-6 cm above the field plane)
        return new THREE.Matrix4().compose(new THREE.Vector3(p.x - a.x, yF(p.x, p.z) + PAVE_TOP - M[name].minY, p.z - a.z), qT.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw)), new THREE.Vector3(1, 1, 1));
      });
      const meshes = M[name].lods.map((g, li) => {
        const im = new THREE.InstancedMesh(g, mat, list.length);
        im.userData.shared = true;
        im.castShadow = li < 2; im.receiveShadow = true;
        im.count = 0;
        im.frustumCulled = false;
        b.group.add(im);
        return im;
      });
      b.ac[name + liv] = { list, mats, meshes, pos: list.map((p) => [p.x - p.dx * M[name].len / 2, p.z - p.dz * M[name].len / 2]) };
    }
    b.lodAt = null;
  }

  // airliner material with a livery (also for sim/world/traffic.js)
  acMaterial(model, liv) { this.acMats ||= {}; return (this.acMats[model + liv] ||= (this.mats ||= makeMaterials(this.w)).acLiv(model, liv)); }

  _lod(cp) {
    for (const b of this.built.values()) {
      if (b.gse) gseLod(b.gse, cp);
      if (!b.cells) { b.cells = []; b.group.traverse((o) => { if (o.userData.cells) b.cells.push(...o.userData.cells); }); } // (parked cars: aptdecor.js)
      for (const c of b.cells) { const d = Math.hypot(c.x - cp.x, c.z - cp.z, cp.y - b.a.elev); c.a.visible = d < c.near; c.b.visible = d >= c.near && d < 2600; }
      if (!b.ac) continue;
      for (const k in b.ac) {
        const A = b.ac[k], [m0, m1, m2] = A.meshes;
        let n0 = 0, n1 = 0, n2 = 0;
        for (let i = 0; i < A.list.length; i++) {
          const d = Math.hypot(A.pos[i][0] - cp.x, A.pos[i][1] - cp.z, cp.y - b.a.elev);
          if (d < 170) m0.setMatrixAt(n0++, A.mats[i]);
          else if (d < 900) m1.setMatrixAt(n1++, A.mats[i]);
          else if (d < 14000) m2.setMatrixAt(n2++, A.mats[i]);
        }
        m0.count = n0; m1.count = n1; m2.count = n2;
        for (const m of A.meshes) m.instanceMatrix.needsUpdate = true;
      }
    }
  }
}

function mergeGeos(list) {
  const P = [], N = [], I = [];
  for (const g of list) {
    const base = P.length / 3, p = g.attributes.position.array, n = g.attributes.normal.array;
    for (let i = 0; i < p.length; i++) { P.push(p[i]); N.push(n[i]); }
    for (const i of g.index.array) I.push(base + i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setIndex(I);
  return g;
}

// terrain shader chunk: generated aerodrome grounds over the photo (sim/world/earth/terrain.js)
export const AG_PARS = /* glsl */ `
uniform vec4 uAgRect0; uniform vec4 uAgRect1; uniform sampler2D uAgMask0; uniform sampler2D uAgMask1; uniform vec4 uAgOpt0; uniform vec4 uAgOpt1;
vec3 agGround(sampler2D mk, vec4 r, vec4 o, vec2 P, vec3 col, float dist, vec4 n2, vec4 n3, vec4 n4, inout float agW) {
  if (r.z <= 0.0) return col;
  vec2 q = (P - r.xy) / r.zw;
  if (o.z > 0.5) { // the 2017 photo shows the building site here: grown over since (scrub, grass, some bare earth)
    vec2 od = max(abs(q - 0.5) - 0.5, 0.0) * r.zw;
    float site = 1.0 - smoothstep(1500.0, 5500.0, length(od)), l = dot(col, vec3(0.2126, 0.7152, 0.0722));
    site *= smoothstep(0.035, 0.09, l) * (1.0 - smoothstep(0.02, 0.10, col.g - col.r) * (1.0 - smoothstep(0.1, 0.2, l)));
    if (site > 0.0) {
      float v = n2.b * 0.55 + n3.r * 0.3 + n4.g * 0.15;
      vec3 t = mix(vec3(0.052, 0.072, 0.028), vec3(0.115, 0.112, 0.055), smoothstep(0.3, 0.55, v));
      t = mix(t, vec3(0.195, 0.165, 0.105), smoothstep(0.58, 0.8, v) * 0.75);
      col = mix(col, t * (0.8 + 0.9 * min(l, 0.3)), site); tEmis *= 1.0 - site; eSite = max(eSite, site);
    }
  }
  if (q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) return col;
  vec4 m = texture(mk, q);
  if (m.r < 0.004 && m.g < 0.004) return col;
  // aerodrome grass: dry Marmara summer infield — straw / olive / green patches at several scales, mowing bands along
  // the main runway, darker damp hollows, worn dusty edges along the pavement
  vec2 ax = o.xy;
  float across = dot(P, vec2(-ax.y, ax.x)), along = dot(P, ax);
  float big = texture(uNoise, P / 620.0 + o.w).b, mid = texture(uNoise, P / 170.0 + 0.37).g;
  float dryN = big * 0.55 + mid * 0.3 + n3.r * 0.15;
  vec3 green = vec3(0.070, 0.098, 0.034), olive = vec3(0.135, 0.130, 0.060), straw = vec3(0.235, 0.200, 0.098);
  vec3 g = mix(green, olive, smoothstep(0.28, 0.55, dryN));
  g = mix(g, straw, smoothstep(0.52, 0.8, dryN) * 0.85);
  g *= 0.86 + 0.26 * n2.g;
  g = mix(g, g * vec3(0.72, 0.85, 0.7), smoothstep(0.62, 0.92, n4.b) * 0.45); // damp hollows / clover
  // mowing: alternating 7 m passes along the runway (blade direction flips the sheen), cut / uncut strips by the edges
  float pass = step(0.5, fract(across / 14.0));
  float far = 1.0 - smoothstep(1500.0, 3200.0, dist);
  g *= 1.0 + (pass - 0.5) * 0.13 * far;
  g *= 0.94 + 0.12 * texture(uNoise, vec2(along, across) / vec2(9.0, 2.2)).r * (1.0 - smoothstep(300.0, 1200.0, dist));
  // worn / dusty strip along the pavement edges (the blurred paved underlay ramps over ~8 m)
  float edge = smoothstep(0.08, 0.5, m.g) * (1.0 - smoothstep(0.75, 0.98, m.g));
  g = mix(g, vec3(0.20, 0.175, 0.12) * (0.85 + 0.3 * n3.g), edge * 0.55);
  // tie the tone to the surrounding photo (season / dryness), except where the photo is outdated (o.z = 1, LTFM)
  float pl = dot(col, vec3(0.3, 0.55, 0.15));
  g = mix(g, mix(col, vec3(pl), 0.3) * vec3(0.9, 1.0, 0.8), 0.1 * (1.0 - o.z));
  vec3 pav = vec3(0.20, 0.20, 0.19) * (0.85 + 0.3 * n2.r);
  vec3 c2 = mix(g, pav, smoothstep(0.85, 1.0, m.g));
  float wgt = clamp(m.r + m.g, 0.0, 1.0);
  agW = max(agW, wgt);
  tEmis += c2 * vec3(1.0, 0.9, 0.74) * m.b * uNight * mix(0.4, 1.1, smoothstep(0.5, 0.95, m.g)) * wgt; // flood-light pools (aptdecor.js paintPools)
  return mix(col, c2, wgt);
}
`;
export const AG_APPLY = /* glsl */ `
{
  float agW = 0.0;
  col = agGround(uAgMask0, uAgRect0, uAgOpt0, P, col, dist, n2, n3, n4, agW);
  col = agGround(uAgMask1, uAgRect1, uAgOpt1, P, col, dist, n2, n3, n4, agW);
  tRough = mix(tRough, 0.95, agW); tNrm *= 1.0 - agW;
  // close up: the terrain's grass detail (blades / clumps / bare patches) over the mown grass
  float nearG = (1.0 - smoothstep(250.0, 1400.0, dist)) * agW;
  vec3 detG = dGrass * (0.84 + 0.32 * n4.r) * (0.9 + 0.2 * n3.g);
  float dlG = dot(detG, vec3(0.3, 0.55, 0.15));
  col *= mix(vec3(1.0), mix(vec3(dlG), detG, 0.35), nearG * 0.85);
}
`;
