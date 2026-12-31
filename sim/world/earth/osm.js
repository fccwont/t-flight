// OpenStreetMap scenery for the earth world (docs/EARTH_WORLD.md "OSM layers"): per tile osm.bin.gz (baked by
// tools/earth/bake_osm.mjs) -> road / rail / river / taxiway ribbons draped on the terrain (major classes far,
// minor near), bridges with decks, piers and suspension towers, apron polygons, buildings as instanced oriented
// boxes with hipped / gabled / flat roofs and procedural facades (night windows), extruded footprints for large
// irregular buildings, mosque domes + minarets and towers from points of interest, street lights at night.
// Everything is streamed per cell by distance with a per-frame build budget. Data © OpenStreetMap contributors (ODbL).
import * as THREE from 'three';
import { extendStandard, U, GLSL_SKY } from '../shaderlib.js';
import { LightSet, MODE } from '../lights.js';
import { NearFacades } from './facades.js';
import { Moles } from './moles.js';
import { AERIAL_PARS } from './aerial.js';

export const RC = { motorway: 1, trunk: 2, primary: 3, secondary: 4, tertiary: 5, residential: 6, service: 7, track: 8, rail: 10, tram: 11, river: 12, canal: 13, taxiway: 14 };
const pipR = (r, x, z) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, zi] = r[i], [xj, zj] = r[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
// suspension bridges whose towers the maps do not hold: main span (m), tower tops above the sea, legs leaning together (A shape)
// cable-stayed ones (stays): places of the pylons in metres from the northern end, deck above the sea
const SPANS = [[/yavuz sultan selim/i, { span: 1408, top: 322, lean: 16, leg: 9 }], [/τρικούπης|trikoupis/i, { stays: [520, 1077, 1637, 2202], side: 286, top: 164, clear: 57 }]];
const POI = { minaret: 1, tower: 2, lighthouse: 3, mast: 4, chimney: 5, stand: 6, windturbine: 7 };

// ------------------------------------------------------------------ parsing
// height of a house on a slope (its foot stands on the lowest ground): one floor at least shows on the upper side
export const onSlope = (h, low, high) => Math.max(h, Math.min(high - low + 2.7, h + 8));

export function parseOsm(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let p = 0;
  const u8 = () => buf[p++], u16 = () => { const v = dv.getUint16(p, true); p += 2; return v; }, u32 = () => { const v = dv.getUint32(p, true); p += 4; return v; };
  const dec = new TextDecoder();
  const str = () => { const n = u8(); const s = n ? dec.decode(buf.subarray(p, p + n)) : ''; p += n; return s; };
  if (u32() !== 0x4d534f54) throw new Error('osm.bin: bad magic');
  u16();
  const nl = u32(), lines = new Array(nl);
  for (let i = 0; i < nl; i++) {
    const c = u8(), flags = u8(), w = u8() / 4, layer = u8() - 8, n = u16(), name = str();
    const uv = new Uint16Array(n * 2);
    for (let k = 0; k < n * 2; k++) uv[k] = u16();
    lines[i] = { c, flags, w, layer, n, name, uv };
  }
  const nb = u32();
  const off = new Uint32Array(64 * 64 + 1);
  for (let i = 0; i <= 64 * 64; i++) off[i] = u32();
  const rec = buf.slice(p, p + nb * 12); p += nb * 12;
  const np = u32(), polys = new Map();
  for (let i = 0; i < np; i++) { const bi = u32(), n = u16(), r = new Uint16Array(n * 2); for (let k = 0; k < n * 2; k++) r[k] = u16(); polys.set(bi, r); }
  const na = u32(), aprons = [];
  for (let i = 0; i < na; i++) { const n = u16(), r = new Uint16Array(n * 2); for (let k = 0; k < n * 2; k++) r[k] = u16(); aprons.push(r); }
  const npo = u32(), pois = [];
  for (let i = 0; i < npo; i++) { const type = u8(), u = u16(), v = u16(), h = u16() / 10, name = str(); pois.push({ type, u, v, h, name }); }
  return { lines, bld: { n: nb, off, rec }, polys, aprons, pois };
}

// ------------------------------------------------------------------ materials
const ROAD_PARS = /* glsl */ `
uniform sampler2D uNoise;
varying vec4 vR; varying float vHwE; varying float vA;
vec2 rRip = vec2(0.0); // ripples on rivers
float rmark(float x, float c, float hw, float aa) { return clamp((hw - abs(x - c)) / aa + 0.5, 0.0, 1.0); }
`;
const ROAD_COLOR = /* glsl */ `
  float xs = vR.x * vHwE, along = vR.y, hw = vR.w;
  int cls = int(vR.z + 0.5);
  float aa = max(fwidth(xs), 0.02);
  float cover = clamp((hw - abs(xs)) / aa + 0.5, 0.0, 1.0) * vA;
  vec3 n0 = texture(uNoise, vWPos.xz / 9.0).rgb, n1 = texture(uNoise, vWPos.xz / 61.0).rgb;
  vec3 asph = vec3(0.045, 0.046, 0.05) * (0.8 + 0.4 * n0.r) * (0.85 + 0.3 * n1.g);
  vec3 col = asph;
  float rr = 0.85;
  float pk = clamp(1.0 - fwidth(along) * 0.25, 0.0, 1.0); // markings fade when sub-pixel
  vec3 white = vec3(0.62, 0.62, 0.6);
  if (cls <= 2) {
    // one carriageway: edge lines, dashed lane lines every 3.6 m
    float m = rmark(xs, hw - 0.6, 0.11, aa) + rmark(xs, -hw + 0.6, 0.11, aa);
    float lanes = floor((2.0 * hw - 1.2) / 3.6);
    for (int k = 1; k < 5; k++) { if (float(k) >= lanes) break; m += rmark(xs, -hw + 0.6 + 3.6 * float(k), 0.08, aa) * step(fract(along / 12.0), 0.34); }
    col = mix(col, white, clamp(m, 0.0, 1.0) * pk);
  } else if (cls <= 6) {
    float m = rmark(xs, 0.0, 0.07, aa) * step(fract(along / 9.0), 0.45) * step(5.5, 2.0 * hw);
    m += (rmark(xs, hw - 0.35, 0.07, aa) + rmark(xs, -hw + 0.35, 0.07, aa)) * step(7.5, 2.0 * hw);
    col = mix(col * (cls >= 5 ? 1.15 : 1.0), white * 0.9, clamp(m, 0.0, 1.0) * pk);
  } else if (cls == 7) {
    col = asph * 1.25;
  } else if (cls == 8) {
    col = mix(vec3(0.16, 0.13, 0.09), vec3(0.11, 0.13, 0.06), smoothstep(0.2, 0.0, abs(xs) / hw) * 0.8) * (0.8 + 0.4 * n0.g);
    cover *= 0.85;
    rr = 0.95;
  } else if (cls == 10 || cls == 11) {
    vec3 bal = cls == 10 ? vec3(0.13, 0.115, 0.1) * (0.75 + 0.5 * n0.b) : vec3(0.1, 0.1, 0.1);
    float sl = step(fract(along / 0.62), 0.38) * step(abs(xs), 1.3) * pk;
    col = mix(bal, vec3(0.07, 0.055, 0.045), sl * 0.8);
    float rl = rmark(xs, 0.72, 0.05, aa) + rmark(xs, -0.72, 0.05, aa);
    col = mix(col, vec3(0.32, 0.31, 0.3), clamp(rl, 0.0, 1.0) * pk);
    rr = 0.9;
  } else if (cls == 12 || cls == 13) {
    // the banks wander (a canal's hardly do), gravel and mud lie along them; shallow water is lighter
    float ed = 1.0 - abs(xs) / max(hw, 0.5) + ((n1.r - 0.5) * 0.5 + (n0.g - 0.5) * 0.24) * (cls == 12 ? 1.0 : 0.25), sf = aa / max(hw, 0.5);
    float wet = smoothstep(0.12 - sf, 0.16 + sf, ed);
    col = mix(vec3(0.165, 0.15, 0.122) * (0.7 + 0.6 * n0.r), mix(vec3(0.058, 0.07, 0.048), vec3(0.017, 0.034, 0.030), smoothstep(0.12, 0.65, ed)) * (0.8 + 0.4 * n1.b), wet);
    cover *= smoothstep(-sf, 0.07 + sf, ed) * (1.0 - clamp((vR.z - float(cls)) * 2.5, 0.0, 1.0)); // (fraction of the class: how far the line runs through open water)
    rr = mix(0.95, 0.13, wet);
    vec2 fl = vec2(along - uTime * 0.9, xs);
    rRip = (vec2(texture(uNoise, fl / vec2(11.0, 6.0)).r, texture(uNoise, fl.yx / vec2(5.0, 9.0)).g) - 0.5) * 0.16 * wet * pk;
  } else if (cls == 14) {
    col = asph * 1.2;
    float m = rmark(xs, 0.0, 0.08, aa);
    float e = rmark(xs, hw - 0.9, 0.08, aa) + rmark(xs, -hw + 0.9, 0.08, aa) + rmark(xs, hw - 1.25, 0.08, aa) + rmark(xs, -hw + 1.25, 0.08, aa);
    col = mix(col, vec3(0.6, 0.42, 0.05), clamp(m + e, 0.0, 1.0) * pk);
  }
  diffuseColor = vec4(col, cover);
  float rRough = rr;
  // street lights: lamp pools every 34 m along lit roads (sodium / LED mix), a continuous line from far away
  vec3 rEmis = vec3(0.0);
  if (cls <= 7 || cls == 14) {
    float lit = cls <= 2 ? 1.0 : cls <= 4 ? 0.85 : cls <= 6 ? 0.6 : cls == 14 ? 0.25 : 0.35;
    float ph = fract(along / 34.0) - 0.5;
    float pool = mix(exp(-ph * ph * 30.0) * 1.4 + 0.12, 0.5, smoothstep(0.5, 6.0, fwidth(along)));
    vec3 lc = cls <= 2 ? vec3(1.0, 0.72, 0.42) : vec3(1.0, 0.6, 0.28);
    rEmis = lc * pool * lit * uNight * 0.22 * (0.7 + 0.6 * hash12(floor(vWPos.xz / 400.0)));
  }
`;
const ROAD_VPARS = /* glsl */ `
attribute vec4 aR; attribute vec2 aS;
uniform float uPixAng;
varying vec4 vR; varying float vHwE; varying float vA;
`;
// widen sub-pixel ribbons to ~1.3 px and fade them by coverage instead (no shimmer far away)
const ROAD_BEGIN = /* glsl */ `
  vec3 transformed = vec3(position);
  {
    vec3 wpc = (modelMatrix * vec4(position, 1.0)).xyz;
    float dist = length(wpc - cameraPosition);
    float hw = aR.w;
    float hwe = max(hw, dist * uPixAng * 0.65);
    transformed.xz += aS * aR.x * hwe;
    transformed.y += 0.25 + dist * 0.0004;
    vR = aR; vHwE = hwe; vA = hw / hwe;
  }
`;

function roadMaterial(noiseTex) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, transparent: true, depthWrite: false });
  m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -4;
  const uniforms = { uPixAng: { value: 0.001 } };
  extendStandard(m, {
    uniforms, vertexPars: ROAD_VPARS, fragPars: ROAD_PARS, color: ROAD_COLOR, rough: 'roughnessFactor = rRough;',
    normal: 'if (rRip.x != 0.0) normal = normalize(normal + (viewMatrix * vec4(rRip.x, 0.0, rRip.y, 0.0)).xyz);',
    emissive: 'totalEmissiveRadiance += rEmis;', depthBias: 0.998, depthBiasAbs: 0.05, key: 'earth-road',
    onShader: (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', ROAD_BEGIN); },
  });
  m.userData.uniforms = uniforms;
  return m;
}

// buildings: unit geometry (walls y 0..1 at x,z = ±0.5; roof base y = 1; ridge vertices aF = 3) placed per instance.
// Facades are procedural (still one draw per cell): window grid per floor / bay with white PVC frames, balconies and
// shop fronts, box-filtered so the pattern fades to its average tone with distance instead of shimmering.
const sl = (r, g, b, k = 1) => `vec3(${[r, g, b].map((c) => (Math.pow(c, 2.2) * k).toFixed(4)).join(',')})`;
const BLD_VPARS = /* glsl */ `
attribute float aF;
attribute vec4 iA; attribute vec4 iB; attribute vec4 iC;
uniform float uFar;
varying vec4 vFac; varying vec3 vFN; varying vec3 vTg; varying float vDist; uniform float uNearB; varying vec3 vWall; varying vec3 vRoofC; varying float vSeed; varying float vH; varying vec4 vLoc; varying vec3 vTy;
// Turkish plaster / concrete tones: off-white, cream, light ochre, pale terracotta, grey concrete; 5 = office tower
// frame, 6/7 = industrial cladding
vec3 wallPal(float i) {
  if (i < -0.5) return ${sl(0.93, 0.92, 0.89)}; // whitewash (tools/earth/greek.mjs)
  return i < 0.5 ? ${sl(0.80, 0.78, 0.73)} : i < 1.5 ? ${sl(0.81, 0.74, 0.60)} : i < 2.5 ? ${sl(0.79, 0.67, 0.48)} : i < 3.5 ? ${sl(0.79, 0.63, 0.53)}
    : i < 4.5 ? ${sl(0.66, 0.65, 0.62)} : i < 5.5 ? ${sl(0.56, 0.58, 0.59)} : i < 6.5 ? ${sl(0.70, 0.71, 0.71)} : ${sl(0.74, 0.70, 0.62)};
}
// 0 terracotta tile, 1 grey-lead / dome, 2 flat light (concrete, gravel), 3 flat dark (bitumen membrane)
vec3 roofPal(float i, float s) {
  if (i < 0.5) return s < 0.3 ? ${sl(0.62, 0.36, 0.27)} : s < 0.6 ? ${sl(0.67, 0.41, 0.30)} : s < 0.85 ? ${sl(0.55, 0.33, 0.26)} : ${sl(0.50, 0.38, 0.32)};
  if (i < 1.5) return ${sl(0.47, 0.48, 0.49)};
  if (i < 2.5) return s < 0.5 ? ${sl(0.60, 0.58, 0.55)} : ${sl(0.64, 0.60, 0.54)};
  return ${sl(0.36, 0.36, 0.36)};
}
`;
const BLD_BEGIN = /* glsl */ `
  vec3 transformed;
  {
    vec3 cp = (modelMatrix * vec4(iA.xyz, 1.0)).xyz;
    float dist = length(cp - cameraPosition);
    float fade = smoothstep(uFar, uFar * 0.82, dist);
    float w = iB.x, d = iB.y, h = iB.z * fade, rt = iB.w;
    float rh = rt < 0.5 ? 0.0 : rt < 1.5 ? min(d * 0.26, 6.0) : rt < 2.5 ? min(d * 0.34, 6.5) : 0.0;
    rh *= fade;
    vec3 lp;
    if (aF > 2.5) {
      float hl = (rt > 1.5 && rt < 2.5) ? w * 0.5 : max(w * 0.5 - d * 0.5, 0.0);
      lp = vec3(sign(position.x) * hl, h + rh, 0.0);
    } else {
      lp = vec3(position.x * w, position.y < 0.5 ? -5.0 : h, position.z * d);
      if (aF > 1.5 && rh > 0.1) { float ov = 0.55 * (1.0 - smoothstep(900.0, 1300.0, dist)); lp += vec3(sign(position.x) * ov * (rt > 1.5 && rt < 2.5 ? 0.4 : 1.0), -ov * rh / (0.5 * d) + 0.03, sign(position.z) * ov); }
    }
    float c = cos(iA.w), s = sin(iA.w);
    transformed = iA.xyz + vec3(c * lp.x + s * lp.z, lp.y, -s * lp.x + c * lp.z);
    float wl = aF < 0.5 ? w : d;
    vFac = vec4((aF < 0.5 ? position.x : position.z) * wl + 0.5 * wl, lp.y, aF > 1.5 ? 1.0 : 0.0, aF < 0.5 ? wl : -wl);
    vec3 ln = aF < 0.5 ? vec3(0.0, 0.0, sign(position.z)) : vec3(sign(position.x), 0.0, 0.0), lt = aF < 0.5 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 0.0, 1.0);
    vFN = vec3(c * ln.x + s * ln.z, 0.0, -s * ln.x + c * ln.z); vTg = vec3(c * lt.x + s * lt.z, 0.0, -s * lt.x + c * lt.z); vDist = dist;
    vWall = wallPal(iC.x) * (0.9 + 0.2 * fract(iC.z * 7.31));
    vRoofC = (iC.x < -0.5 && iC.y > 1.5 ? ${sl(0.86, 0.85, 0.82)} : roofPal(iC.y, fract(iC.z * 5.13))) * (0.86 + 0.28 * fract(iC.z * 3.17));
    vSeed = iC.z; vH = h;
    vLoc = vec4(lp.x, lp.z, w, d);
    vTy = vec3(iC.x, iC.w, rt);
  }
`;
const BLD_PARS = /* glsl */ `
uniform sampler2D uNoise;
varying vec4 vFac; varying vec3 vFN; varying vec3 vTg; varying float vDist; uniform float uNearB; varying vec3 vWall; varying vec3 vRoofC; varying float vSeed; varying float vH; varying vec4 vLoc; varying vec3 vTy;
// fraction of the pixel footprint [x - w/2, x + w/2] inside the periodic interval [a, b] (period 1): an anti-aliased
// pulse train that converges to its duty cycle (b - a) once the period gets below a pixel
float fpulse(float x, float a, float b, float w) {
  float x0 = x - 0.5 * w, x1 = x + 0.5 * w, L = b - a;
  return ((floor(x1) * L + clamp(fract(x1) - a, 0.0, L)) - (floor(x0) * L + clamp(fract(x0) - a, 0.0, L))) / w;
}
`;
const BLD_COLOR = /* glsl */ `
  vec3 col; float bRough = 0.9; vec3 bEmis = vec3(0.0); float bSun = 1.0;
  float wid = vTy.x, kind = vTy.y;
  if (vFac.z < 0.5) {
    // bays fitted to the wall length; the same integer rules place the real balconies (sim/world/earth/facades.js)
    bool office = wid > 4.5 && wid < 5.5, indus = wid > 5.5, shed = kind > 5.5 && kind < 6.5, house = kind > 6.5 || (vH < 8.5 && !office), shortF = vFac.w < 0.0;
    float fh = office ? 3.6 : indus ? max(vH, 4.0) : 3.0, wl = abs(vFac.w);
    int nb = max(1, int(floor(wl / (office ? 1.7 : indus ? 6.5 : house ? 3.9 : 3.4) + 0.5))), si = int(vSeed * 1000.0 + 0.5);
    float bw = wl / float(nb);
    vec2 q = vec2(vFac.x / bw, vFac.y / fh);
    vec2 fwq = max(fwidth(q) * 1.25, vec2(1e-4));
    vec2 cell = floor(q);
    int ci = clamp(int(cell.x), 0, nb - 1), cs = min(ci, nb - 1 - ci);
    float hw = hash12(cell + vSeed * 31.0), px = max(fwidth(vFac.x), fwidth(vFac.y));
    float det = 1.0 - smoothstep(0.10, 0.30, px);
    float nF = floor((vH - 0.8) / fh);
    bool flat_ = !office && !indus && !house && kind < 2.5;
    bool shop = flat_ && kind < 1.5 && vH > 11.0 && cell.y < 0.5;
    bool balc = flat_ && !shortF && vH > 8.0 && nb > 1 && (cs + si) % 3 == 0 && cell.y > 0.5;
    bool blind = (flat_ || house) && shortF && (ci + si) % 2 == 1; // fire walls: every second bay closed
    bool small_ = flat_ && !balc && (cs * 7 + si) % 5 == 1;          // bathroom / kitchen windows
    vec4 wb = office ? vec4(0.03, 0.97, 0.12, 0.92) : indus ? vec4(0.06, 0.94, 0.78, 0.9) : house ? vec4(0.32, 0.68, 0.34, 0.80) : small_ ? vec4(0.40, 0.60, 0.46, 0.80) : vec4(0.27, 0.73, 0.31, 0.81);
    if (balc) wb = vec4(0.18, 0.82, 0.03, 0.80);
    if (shop) wb = vec4(0.05, 0.95, 0.04, 0.72);
    float on = step(0.0, q.y) * step(q.y, nF) * (shed || (blind && !shop) ? 0.0 : 1.0);
    float open = fpulse(q.x, wb.x, wb.y, fwq.x) * fpulse(q.y, wb.z, wb.w, fwq.y) * on;
    float fr = fpulse(q.x, wb.x - 0.03, wb.y + 0.03, fwq.x) * fpulse(q.y, wb.z - 0.035, wb.w + 0.03, fwq.y) * on;
    // view ray into the reveal: the glazing sits D metres behind the facade
    vec3 vd = normalize(vWPos - cameraPosition), fn = normalize(vFN);
    float vn = max(-dot(vd, fn), 0.12), D = (office ? 0.08 : shop ? 0.35 : indus ? 0.12 : 0.24) * det;
    vec2 cu = vec2(1.0 / bw, 1.0 / fh), q2 = q + vec2(dot(vd, vTg), vd.y) / vn * D * cu, f2 = q2 - cell;
    vec2 e2 = min(f2 - wb.xz, wb.yw - f2) / cu;            // metres inside the opening edge, at glazing depth
    float gl = mix(open, open * smoothstep(-px, px, min(e2.x, e2.y)), det), rev = open - gl;
    // sun patch: the head and one jamb of the reveal shade the pane
    float ln = dot(uSunDir, fn);
    if (det > 0.01 && ln > 0.02) { vec2 sh = f2 + vec2(dot(uSunDir, vTg), uSunDir.y) / ln * D * cu; vec2 es = min(sh - wb.xz, wb.yw - sh) / cu; bSun = mix(1.0, smoothstep(-0.02 - px, 0.02 + px, min(es.x, es.y)), gl); }
    bSun *= mix(1.0, ln > 0.0 && (f2.y > wb.w || (f2.x - 0.5) * dot(uSunDir, vTg) > 0.0) ? 0.15 : 1.0, rev);
    // sashes: PVC frame, middle mullion (shop fronts: slim metal, wide panes)
    float ww = (wb.y - wb.x) * bw, sash = 0.0;
    { float t = shop || office ? 0.05 : 0.075, mx = abs(f2.x - 0.5 * (wb.x + wb.y)) * bw, big = step(1.05, ww);
      if (ww > 2.4) mx = abs(mod((f2.x - wb.x) * bw, ww / 3.0) - 0.0);
      sash = max(1.0 - smoothstep(t - px, t + px, min(e2.x, e2.y)), big * (1.0 - smoothstep(0.5 * t - px, 0.5 * t + px, mx)));
      if (balc || shop) sash = max(sash, 1.0 - smoothstep(0.04 - px, 0.04 + px, abs((f2.y - wb.w) * fh + (shop ? 0.55 : 0.0)) )); }
    sash *= det * gl;
    vec3 frameC = office ? ${sl(0.42, 0.44, 0.45)} : indus ? vWall * 0.8 : shop ? ${sl(0.30, 0.31, 0.32)} : fract(vSeed * 17.3) < 0.22 ? ${sl(0.36, 0.24, 0.17)} : ${sl(0.86, 0.86, 0.84)};
    // glass: rooms behind it (curtains, half-closed blinds, dark interiors)
    vec3 glass = office ? mix(${sl(0.20, 0.25, 0.28)}, ${sl(0.22, 0.27, 0.25)}, step(0.5, fract(vSeed * 13.1))) : ${sl(0.17, 0.18, 0.19)};
    float near = 1.0 - smoothstep(0.25, 0.6, max(fwq.x, fwq.y));
    glass *= mix(1.0, 0.75 + 0.6 * hw, near);
    if (!office && !indus && !shop) {
      float cur = fract(hw * 7.7), gx = (f2.x - wb.x) / (wb.y - wb.x), gy = (f2.y - wb.z) / (wb.w - wb.z);
      float drape = cur < 0.45 ? step(gx, 0.28) + step(0.72, gx) : cur < 0.7 ? 1.0 : 0.0; if (cur > 0.88) drape = step(fract(hw * 23.0) * 0.8 + 0.1, gy);
      glass = mix(glass, mix(vec3(0.30, 0.28, 0.25), vec3(0.42, 0.40, 0.36), hw) * (0.8 + 0.2 * sin(gx * ww * 38.0) * det * (1.0 - smoothstep(0.03, 0.08, px))), clamp(drape, 0.0, 1.0) * 0.75 * near);
    } else if (shop) glass = mix(glass, mix(vec3(0.20, 0.13, 0.08), vec3(0.10, 0.13, 0.17), hw) * (0.5 + 1.2 * textureLod(uNoise, f2 * vec2(0.4, 0.25) + hw, 2.0).g), 0.8);
    vec3 wallC = vWall;
    // second colour on part of the renovated blocks: balcony strips or the storey bands
    if (flat_ && !shop) { float k = fract(vSeed * 9.7); vec3 c2 = k < 0.17 ? wallC * vec3(0.72, 0.60, 0.52) : k < 0.32 ? wallC * vec3(0.66, 0.70, 0.76) : wallC * 1.12; if (k < 0.45 && (cs + si) % 3 == 0 && !shortF) wallC = c2; else if (k > 0.8) wallC = mix(wallC, wallC * 0.80, fpulse(q.y, 0.0, 0.24, fwq.y)); }
    if (indus) wallC *= 1.0 - 0.12 * fpulse(vFac.x / 0.9, 0.0, 0.35, max(fwidth(vFac.x / 0.9) * 1.25, 1e-4));
    if (!indus && !shed) wallC *= 1.0 - 0.07 * fpulse(q.y, 0.0, 0.06, fwq.y) * step(1.0, q.y);
    if (shop) wallC = mix(wallC * 0.8, ${sl(0.55, 0.53, 0.50)}, 0.5);
    // render: soft stains, rain streaks under the sills, fine grain, darker damp foot
    wallC *= 0.9 + 0.2 * texture(uNoise, vec2(vFac.x / 23.0, vFac.y / 31.0) + vSeed * 7.0).r;
    if (det > 0.0 && !office) { vec2 st = q - cell; float under = smoothstep(wb.z, wb.z - 0.04, st.y) * step(wb.x - 0.02, st.x) * step(st.x, wb.y + 0.02) * on;
      wallC *= 1.0 - det * (0.16 * textureLod(uNoise, vec2(vFac.x / 1.3, vFac.y / 14.0) + vSeed, 1.0).g * (0.35 + under) + 0.07 * textureLod(uNoise, vFac.xy / 0.9, 1.0).r); }
    col = mix(wallC, mix(frameC, wallC * 1.1, det * 0.5), max(fr - open, 0.0) * (balc || shop ? 0.3 : 1.0));
    // window sill: a light marble strip with its shadow
    if (!balc && !shop && !office && !indus) { float sx = fpulse(q.x, wb.x - 0.05, wb.y + 0.05, fwq.x) * on * det; col = mix(col, ${sl(0.80, 0.78, 0.74)}, sx * fpulse(q.y, wb.z - 0.035, wb.z, fwq.y)); col *= 1.0 - 0.35 * sx * fpulse(q.y, wb.z - 0.065, wb.z - 0.035, fwq.y); }
    col = mix(col, mix(glass, frameC, sash), gl);
    col = mix(col, wallC * (q2.y < cell.y + wb.z ? 0.95 : 0.78), rev);
    // shop signs over the glazing: plain coloured boards with a lettering-like light strip
    if (shop) { float g = floor(float(ci) / 2.0), hs = hash12(vec2(g, vSeed * 77.0)); vec3 sg = hs < 0.2 ? vec3(0.42, 0.03, 0.03) : hs < 0.38 ? vec3(0.03, 0.09, 0.30) : hs < 0.5 ? vec3(0.02, 0.19, 0.09) : hs < 0.64 ? vec3(0.62, 0.40, 0.03) : hs < 0.8 ? vec3(0.05, 0.05, 0.055) : vec3(0.60, 0.59, 0.56);
      float gx = (float(ci) - g * 2.0 + q.x - cell.x) * 0.5, bd = fpulse(q.y, 0.75, 0.94, fwq.y) * step(0.03, gx) * step(gx, 0.97); 
float lg = step(0.06, gx) * step(gx, 0.06 + 0.5 * fh * 0.13 / bw), tx = max(lg * fpulse(q.y, 0.78, 0.91, fwq.y), step(0.2, gx) * step(gx, 0.35 + 0.5 * fract(hs * 37.0)) * fpulse(q.y, 0.815, 0.875, fwq.y));
      vec3 bc = mix(sg, hs < 0.8 ? vec3(0.75) : vec3(0.08), tx * 0.85); col = mix(col, bc, bd); bEmis += bc * bd * uNight * 0.7; }
    // balcony parapet painted on the wall where no real balcony stands in front
    if (balc) { float far = smoothstep(uNearB * 0.8, uNearB, vDist); float rail = fpulse(q.y, 0.0, 0.35, fwq.y) * fpulse(q.x, 0.06, 0.94, fwq.x) * on * far; col = mix(col, wallC * 0.92, rail); gl *= 1.0 - rail; col *= 1.0 - 0.25 * open * fpulse(q.y, 0.35, 0.98, fwq.y) * far; col *= 1.0 - 0.3 * (1.0 - far) * smoothstep(0.55, 1.0, q.y - cell.y); }
    col *= 0.7 + 0.3 * smoothstep(-1.0, 3.0, vFac.y);
    float win = gl * (1.0 - sash);
    bRough = mix(0.92, office ? 0.08 : 0.15, win);
    float lit = step(shop ? 0.25 : 0.62, hash12(cell * 1.37 + vSeed * 57.0));
    vec3 wlc = mix(vec3(1.0, 0.72, 0.4), vec3(0.9, 0.92, 1.0), step(0.8, hash12(cell + 3.1)));
    bEmis += wlc * win * mix(0.3, lit, near) * 0.8 * uNight * mix(vec3(1.0), clamp(glass * 3.0, 0.3, 1.2), det);
    // the panes mirror the sky (Fresnel), darker towards the horizon where other buildings stand
    if (win > 0.01) { vec3 rd = reflect(vd, fn); float F = 0.04 + 0.96 * pow(1.0 - clamp(-dot(vd, fn), 0.0, 1.0), 5.0);
    bEmis += win * skyColor(normalize(vec3(rd.x, max(rd.y, 0.04), rd.z))) * (0.06 + F) * (office ? 0.7 : 0.45); }
  } else {
    float rt = vTy.z;
    vec2 L = vLoc.xy;
    vec2 Lq = vLoc.z > 0.0 ? L : vWPos.xz;
    float tn = texture(uNoise, Lq / 7.0 + vSeed * 11.0).r;
    col = vRoofC * (0.86 + 0.28 * tn);
    float aeK = 0.0;
#ifdef AE_LV
    { vec4 ae = aerialAt(vWPos.xz); aeK = ae.a; col = mix(col, pow(ae.rgb, vec3(2.2)) * 1.08 * (0.93 + 0.14 * tn), aeK * 0.9); } // the real roof from the aerial photo
#endif
    if (rt > 0.5 && rt < 2.5) {
      // clay tiles: courses along the ridge + a faint pan / roll rhythm, fading out with distance
      float vz = abs(L.y) / 0.36, vx = L.x / 0.25;
      col *= 1.0 - 0.16 * fpulse(vz, 0.0, 0.22, max(fwidth(vz) * 1.25, 1e-4)) - 0.06 * fpulse(vx, 0.0, 0.5, max(fwidth(vx) * 1.25, 1e-4));
      bRough = 0.8;
    } else {
      // flat roof: parapet edge in the wall colour, slight shade inside it, rooftop solar water heaters + tanks
      float e = vLoc.z > 0.0 ? min(0.5 * vLoc.z - abs(L.x), 0.5 * vLoc.w - abs(L.y)) : 9.0;
      float pe = max(fwidth(e), 1e-3);
      float par = 1.0 - smoothstep(0.35 - pe, 0.35 + pe, e);
      col *= 1.0 - 0.18 * (1.0 - smoothstep(0.35, 1.6, e)) * (1.0 - par);
      col = mix(col, vWall * 0.95, par);
      vec2 g = Lq / vec2(2.6, 3.4);
      vec2 gc = floor(g);
      float hs = hash12(gc + vSeed * 17.0);
      vec2 fg = max(fwidth(g) * 1.25, vec2(1e-4));
      float inner = smoothstep(1.4, 2.2, e) * (wid > 4.5 || kind > 0.5 && kind < 6.5 || vLoc.z <= 0.0 || vLoc.z * vLoc.w > 1600.0 ? 0.0 : 1.0) * smoothstep(uNearB * 0.8, uNearB, vDist);
      float pan = fpulse(g.x, 0.12, 0.88, fg.x) * fpulse(g.y, 0.1, 0.62, fg.y) * step(hs, 0.13) * inner;
      float tank = fpulse(g.x, 0.25, 0.65, fg.x) * fpulse(g.y, 0.66, 0.86, fg.y) * step(hs, 0.13) * inner;
      // big flat roofs (commercial / industrial / public): sparse HVAC units with a shadow edge, darker patches
      vec2 gh = Lq / 7.0;
      vec2 fgh = max(fwidth(gh) * 1.25, vec2(1e-4));
      float hh = hash12(floor(gh) + vSeed * 23.0);
      float bigR = (1.0 - inner) * smoothstep(1.4, 2.6, e) * (1.0 - aeK);
      pan *= 1.0 - aeK; tank *= 1.0 - aeK;
      float unit = fpulse(gh.x, 0.2, 0.55, fgh.x) * fpulse(gh.y, 0.25, 0.5, fgh.y) * step(hh, 0.1) * bigR;
      float ush = fpulse(gh.x, 0.25, 0.6, fgh.x) * fpulse(gh.y, 0.5, 0.58, fgh.y) * step(hh, 0.1) * bigR;
      col *= 1.0 - 0.12 * smoothstep(0.55, 0.8, texture(uNoise, Lq / 31.0 + vSeed).g) * bigR;
      col = mix(col, col * 0.6, ush);
      col = mix(col, ${sl(0.72, 0.73, 0.74)}, unit);
      col = mix(col, ${sl(0.16, 0.18, 0.22)}, pan);
      col = mix(col, ${sl(0.78, 0.78, 0.76)}, tank);
      bRough = mix(0.88, 0.3, pan);
    }
  }
  diffuseColor.rgb = col;
`;

function buildingMaterial(noiseTex, instanced, aerial) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, flatShading: true });
  const uniforms = { uFar: { value: 5000 }, uNearB: { value: 0 }, ...(aerial ? aerial.uniforms : {}) };
  if (aerial) m.defines = { ...m.defines, AE_LV: aerial.lv };
  extendStandard(m, {
    uniforms, vertexPars: instanced ? BLD_VPARS : BLD_VPARS.replace('attribute vec4 iA; attribute vec4 iB; attribute vec4 iC;', 'attribute vec4 aFac; attribute vec4 aCol;'),
    fragPars: aerial ? BLD_PARS + AERIAL_PARS : BLD_PARS, color: BLD_COLOR, rough: 'roughnessFactor = bRough;', emissive: 'totalEmissiveRadiance += bEmis;', key: (instanced ? 'earth-bld' : 'earth-bldp') + (aerial ? '-ae' : ''),
    onShader: (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('wCloudShadow = cloudShadow(vWPos);', 'wCloudShadow = cloudShadow(vWPos) * bSun;');
      sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', instanced ? BLD_BEGIN : /* glsl */ `
        vec3 transformed = vec3(position);
        vFac = aFac; vFN = normal; vTg = vec3(normal.z, 0.0, -normal.x); vDist = length((modelMatrix * vec4(position, 1.0)).xyz - cameraPosition); vWall = wallPal(aCol.x) * (0.9 + 0.2 * fract(aCol.z * 7.31)); vRoofC = (aCol.x < -0.5 && aCol.y > 1.5 ? ${sl(0.86, 0.85, 0.82)} : roofPal(aCol.y, fract(aCol.z * 5.13))); vSeed = aCol.z; vH = aCol.w; vLoc = vec4(0.0); vTy = vec3(aCol.x, -1.0, 0.0);`);
    },
  });
  m.userData.uniforms = uniforms;
  return m;
}

function unitBuilding() {
  // walls: 4 quads (non-indexed), roof: 4 triangles/quads between the top rectangle and the 2 ridge points
  const P = [], F = [];
  const q = (a, b, c, d, f) => { for (const v of [a, b, c, a, c, d]) { P.push(...v); F.push(f); } };
  const B = [[-0.5, 0, 0.5], [0.5, 0, 0.5], [0.5, 0, -0.5], [-0.5, 0, -0.5]], T = B.map(([x, , z]) => [x, 1, z]);
  // walls (counter-clockwise seen from outside); aF 0 = face along x (±z normal), 1 = along z (±x normal)
  q(B[0], B[1], T[1], T[0], 0); q(B[2], B[3], T[3], T[2], 0);
  q(B[1], B[2], T[2], T[1], 1); q(B[3], B[0], T[0], T[3], 1);
  const r0 = [-0.5, 1, 0], r1 = [0.5, 1, 0]; // ridge (aF 3)
  const tri = (a, fa, b, fb, c, fc) => { P.push(...a, ...b, ...c); F.push(fa, fb, fc); };
  // front slope (+z side): T0 T1 r1 r0 ; back slope: T2 T3 r0 r1 ; hip ends: T1 T2 r1 ; T3 T0 r0
  tri(T[0], 2, T[1], 2, r1, 3); tri(T[0], 2, r1, 3, r0, 3);
  tri(T[2], 2, T[3], 2, r0, 3); tri(T[2], 2, r0, 3, r1, 3);
  tri(T[1], 2, T[2], 2, r1, 3); tri(T[3], 2, T[0], 2, r0, 3);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('aF', new THREE.Float32BufferAttribute(F, 1));
  return g;
}

function plainMat(color, rough = 0.8, metal = 0, key = 'plain') {
  const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
  extendStandard(m, { key });
  return m;
}

function minaretGeometry() {
  // unit height 1 (scaled per instance): shaft, two balconies, lead cone
  const parts = [];
  const add = (g, y) => { g.translate(0, y, 0); parts.push(g.toNonIndexed()); };
  add(new THREE.CylinderGeometry(0.028, 0.034, 0.8, 10, 1, true), 0.4);
  add(new THREE.CylinderGeometry(0.05, 0.03, 0.03, 10), 0.55);
  add(new THREE.CylinderGeometry(0.046, 0.03, 0.028, 10), 0.74);
  add(new THREE.CylinderGeometry(0.024, 0.026, 0.07, 10, 1, true), 0.835);
  add(new THREE.ConeGeometry(0.03, 0.17, 10), 0.955);
  const P = [], N = [], C = [];
  parts.forEach((g, i) => {
    P.push(...g.attributes.position.array); N.push(...g.attributes.normal.array);
    const c = i === 4 ? [0.3, 0.32, 0.34] : [0.78, 0.76, 0.72];
    for (let k = 0; k < g.attributes.position.count; k++) C.push(...c);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  return g;
}

// ------------------------------------------------------------------ scenery manager
export class EarthOsm {
  constructor(world) {
    this.world = world;
    this.q = world.quality;
    const gfx = world.gfx || {}, igpu = gfx.auto === 'igpu';
    this.group = new THREE.Group();
    this.group.name = 'earth-osm';
    world.root.add(this.group);
    // view ranges (m): major roads / minor roads / buildings
    this.rMajor = this.q === 'low' ? 10000 : igpu ? 16000 : 24000;
    this.rMinor = this.q === 'low' ? 2500 : igpu ? 3500 : 6000;
    this.rBld = gfx.bldRange || (this.q === 'low' ? 2200 : this.q === 'high' && !igpu ? 6500 : igpu ? 3600 : 4500);
    this.budget = this.q === 'low' ? 6 : 5;
    this.roadMat = roadMaterial(world.noiseTex);
    this.bldMat = buildingMaterial(world.noiseTex, true, world.aerial);
    this.polyMat = buildingMaterial(world.noiseTex, false, world.aerial);
    this.deckMat = plainMat(0x8a8a86, 0.9, 0, 'plain');
    this.steelMat = plainMat(0xb9473a, 0.55, 0.3, 'plain');
    // bridge cables: hairlines in the world's daylight and haze, fading where a cable is thinner than a pixel
    this.cableMat = new THREE.ShaderMaterial({ uniforms: { ...U }, transparent: true, depthWrite: false,
      vertexShader: `varying vec3 vP;
        #include <common>
        #include <logdepthbuf_pars_vertex>
        void main() { vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w;
        #include <logdepthbuf_vertex>
        }`,
      fragmentShader: `varying vec3 vP; uniform vec4 uCloudB;
        #include <common>
        ${GLSL_SKY}
        #include <logdepthbuf_pars_fragment>
        void main() {
          #include <logdepthbuf_fragment>
          vec3 c = 0.2 * (skyColor(vec3(0.0, 1.0, 0.0)) + uSunColor * (0.2 + max(uSunDir.y, 0.0)) * 1.3 * (1.0 - 0.9 * uCloudB.w));
          gl_FragColor = vec4(applyHaze(c, vP), clamp(1600.0 / length(vP - cameraPosition), 0.0, 0.7));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` });
    this.stoneMat = (() => { const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }); extendStandard(m, { key: 'plainvc' }); return m; })();
    this.domeMat = plainMat(0x5b6066, 0.5, 0.35, 'plain');
    this.apronMat = (() => {
      const m = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 });
      extendStandard(m, { uniforms: { uConcD: { value: world.tex.conc } }, fragPars: 'uniform sampler2D uConcD; uniform sampler2D uNoise;', color: 'diffuseColor.rgb = texture(uConcD, vWPos.xz / 24.0).rgb * vec3(0.55) * (0.85 + 0.3 * texture(uNoise, vWPos.xz / 140.0).r);', depthBias: 0.999, key: 'earth-apron' });
      m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -2;
      return m;
    })();
    this.near = new NearFacades(this, igpu);
    this.moles = new Moles(this); // breakwaters and piers
    this.unit = unitBuilding();
    this.minaretG = minaretGeometry();
    this.domeG = new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    this.tiles = new Map(); // tile name -> { tile, data, roads: Map(cell -> {major, minor, lights}), blds: Map(cell -> obj), static: Group }
    this.frame = 0;
    this.stats = { roadCells: 0, bldCells: 0, instances: 0 };
    this._v = new THREE.Vector3();
  }

  async addTile(tile) {
    const m = tile.meta.osm;
    if (!m || this.tiles.has(tile.name)) return;
    const entry = { tile, data: null, roads: new Map(), blds: new Map(), static: new THREE.Group(), dead: false };
    this.tiles.set(tile.name, entry);
    try {
      const buf = await fetchGz(tile.base + m.file);
      if (entry.dead) return;
      entry.data = parseOsm(buf);
      this._index(entry);
      this._buildStatic(entry);
      this.group.add(entry.static);
    } catch (e) { console.warn('osm layer', tile.name, e); }
  }

  removeTile(tile) {
    const e = this.tiles.get(tile.name);
    if (!e) return;
    e.dead = true;
    const kill = (o) => { if (!o) return; o.traverse?.((c) => { if (c.geometry && c.geometry !== this.unit && c.geometry !== this.minaretG && c.geometry !== this.domeG) c.geometry.dispose(); }); o.parent?.remove(o); };
    for (const r of e.roads.values()) { kill(r.major); kill(r.minor); kill(r.lights); }
    for (const b of e.blds.values()) kill(b.group);
    this.moles.drop(e);
    kill(e.static);
    this.tiles.delete(tile.name);
  }

  // tile units -> world
  _w(t, u, v) { const r = t.rect; return [r.x0 + u / 65536 * r.w, r.z0 + v / 65536 * r.h]; }

  _index(e) {
    const d = e.data, t = e.tile;
    e.cells = new Map(); // 16x16 road cells -> { major: [], minor: [] }
    e.bridges = [];
    e.poiCells = new Map();
    const ag = this.world.aptGen;
    for (const l of d.lines) {
      // detailed airports draw their own taxiways; airside service roads / tracks would sit on the aprons as streets
      // (OSM taxiways elsewhere belong to airports that are not shown: EARTH_AIRPORTS allow-list)
      if (l.c === RC.taxiway || ((l.c === RC.service || l.c === RC.track) && ag && ag.inside(...this._w(t, l.uv[0], l.uv[1])))) continue;
      if (l.flags & 1) { e.bridges.push(l); continue; }
      const k = Math.min(15, l.uv[1] >> 12) * 16 + Math.min(15, l.uv[0] >> 12);
      if (!e.cells.has(k)) e.cells.set(k, { major: [], minor: [] });
      const major = l.c <= 4 || l.c === RC.rail || l.c === RC.river || l.c === RC.taxiway || (l.c === RC.canal && l.w > 6);
      e.cells.get(k)[major ? 'major' : 'minor'].push(l);
    }
    // masts without a height in the maps: several close together carry the lamps of a quay, a car park or a sports field, they stay away
    const bare = d.pois.filter((p) => p.type === POI.mast && !(p.h > 10)), ux = t.rect.w / 65536, uz = t.rect.h / 65536;
    for (const p of d.pois) {
      if (p.type === POI.mast && !(p.h > 10) && bare.some((q) => q !== p && Math.hypot((q.u - p.u) * ux, (q.v - p.v) * uz) < 150)) continue;
      const k = Math.min(63, p.v >> 10) * 64 + Math.min(63, p.u >> 10);
      if (!e.poiCells.has(k)) e.poiCells.set(k, []);
      e.poiCells.get(k).push(p);
    }
    const r = t.rect;
    e.cw = r.w / 16; e.ch = r.h / 16; e.bw = r.w / 64; e.bh = r.h / 64;
    // towers of the long suspension bridges: the maps hold their legs and cross beams as "houses" 56 to 320 m high. The legs give
    // the towers their place and height (_bridges), and none of them is built as a house (_bldCell)
    e.pyl = new Set(); e.legs = [];
    const long = e.bridges.map((l) => this._path(t, l)).filter((q) => q.len > 900), rec = d.bld.rec;
    if (long.length) for (let i = 0; i < d.bld.n; i++) {
      const o = i * 12, hb = rec[o + 9];
      if (hb < 112) continue;
      const rd = (k) => rec[o + k] + rec[o + k + 1] * 256, w = rd(4) / 10, dd = rd(6) / 10;
      if (Math.min(w, dd) > 11 || Math.max(w, dd) > 60) continue;
      const [x, z] = this._w(t, rd(0), rd(2));
      if (!long.some((q) => q.at(x, z).d < 45)) continue;
      e.pyl.add(i);
      const h = hb <= 200 ? hb / 2 : 100 + (hb - 200) * 4;
      if (h >= 100 && Math.max(w, dd) < 14) e.legs.push({ x, z, h, w: (w + dd) / 2 });
    }
  }

  // a line of the maps in world metres: its length, the point at a share f of it, the nearest place on it to a point (s along, d off)
  _path(t, l) {
    const pts = [], acc = [0];
    for (let i = 0; i < l.n; i++) pts.push(this._w(t, l.uv[i * 2], l.uv[i * 2 + 1]));
    for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const len = acc[acc.length - 1];
    return { pts, acc, len,
      sample(f) { const d = f * len; let i = 1; while (i < acc.length - 1 && acc[i] < d) i++; const a = acc[i - 1], b = acc[i], s = (d - a) / Math.max(1e-6, b - a); return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * s, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * s]; },
      at(x, z) {
        let best = { d: Infinity, s: 0 };
        for (let i = 1; i < pts.length; i++) {
          const [ax, az] = pts[i - 1], dx = pts[i][0] - ax, dz = pts[i][1] - az, l2 = dx * dx + dz * dz || 1, f = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / l2)), dd = Math.hypot(x - ax - dx * f, z - az - dz * f);
          if (dd < best.d) best = { d: dd, s: acc[i - 1] + f * Math.sqrt(l2) };
        }
        return best;
      } };
  }

  // ---------------------------------------------------------------- roads
  // (typed arrays that grow and are used again: with ordinary lists one cell of a town took up to 90 ms, a visible jerk)
  _ribbons(e, lines, origin, opts = {}) {
    const t = e.tile, r = t.rect, mx = r.w / 65536, mz = r.h / 65536, lmk = opts.heightFor ? null : this.world.lmk;
    const step = opts.step || 30, W = (this._rw ||= { X: new Float64Array(4096), Z: new Float64Array(4096), P: new Float32Array(98304), R: new Float32Array(131072), S: new Float32Array(65536), I: new Uint32Array(196608) });
    const need = (k, n) => { if (W[k].length < n) { const a = new W[k].constructor(n * 2); a.set(W[k]); W[k] = a; } };
    let nv = 0, ni = 0;
    for (const l of lines) {
      const H = opts.heightFor ? opts.heightFor(l) : opts.height || ((x, z) => t.heightAt(x, z)), uv = l.uv;
      let n = 0;
      for (let i = 0; i < l.n; i++) {
        const x = r.x0 + uv[i * 2] * mx, z = r.z0 + uv[i * 2 + 1] * mz;
        if (n) {
          const px = W.X[n - 1], pz = W.Z[n - 1], L = Math.sqrt((x - px) * (x - px) + (z - pz) * (z - pz)); // (Math.hypot is ten times slower)
          if (L < 0.5) continue;
          const ns = Math.ceil(L / step); need('X', n + ns + 1); need('Z', n + ns + 1);
          for (let k = 1; k < ns; k++) { W.X[n] = px + (x - px) * k / ns; W.Z[n++] = pz + (z - pz) * k / ns; }
        }
        W.X[n] = x; W.Z[n++] = z;
      }
      if (n < 2) continue;
      need('P', (nv + n * 2) * 3); need('R', (nv + n * 2) * 4); need('S', (nv + n * 2) * 2); need('I', ni + n * 6);
      const { X, Z, P, R, S, I } = W, hw = l.w / 2, base = nv;
      // the maps carry a river on as a line through lakes, reservoirs and its own wide reaches, where the ground is water already
      const flows = l.c === RC.river || l.c === RC.canal;
      let along = 0, wet = 0;
      for (let i = 0; i < n; i++) {
        const x = X[i], z = Z[i], a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
        if (i) { const qx = x - X[i - 1], qz = z - Z[i - 1]; along += Math.sqrt(qx * qx + qz * qz); }
        let dx = X[b] - X[a], dz = Z[b] - Z[a];
        const dl = Math.sqrt(dx * dx + dz * dz) || 1; dx /= dl; dz /= dl;
        // miter: average of the adjacent segment normals, limited
        const nx = -dz, nz = dx; let k = 1;
        if (i > 0 && i < n - 1) {
          const ux = x - X[a], uz = z - Z[a], ul = Math.sqrt(ux * ux + uz * uz) || 1;
          k = 1 / Math.max(0.5, -uz / ul * nx + ux / ul * nz);
        }
        const y = H(x, z, i / (n - 1), along) - origin[1], wet0 = wet;
        if (flows) wet = Math.min(1, Math.max(0, (t.waterMix(x, z) - 0.45) * 4));
        for (let sd = -1; sd < 2; sd += 2, nv++) {
          const p = nv * 3, q = nv * 4;
          P[p] = x - origin[0]; P[p + 1] = y; P[p + 2] = z - origin[2]; R[q] = sd; R[q + 1] = along; R[q + 2] = l.c + wet * 0.4; R[q + 3] = hw; S[nv * 2] = nx * k; S[nv * 2 + 1] = nz * k;
        }
        if (i && !(wet === 1 && wet0 === 1) && !(lmk && lmk.noRoad((x + X[i - 1]) / 2, (z + Z[i - 1]) / 2))) { const q = base + (i - 1) * 2; I[ni] = q; I[ni + 1] = q + 1; I[ni + 2] = q + 2; I[ni + 3] = q + 1; I[ni + 4] = q + 3; I[ni + 5] = q + 2; ni += 6; } // counter-clockwise from above
      }
    }
    if (!ni) return null;
    const g = new THREE.BufferGeometry(), N = new Float32Array(nv * 3); for (let i = 1; i < N.length; i += 3) N[i] = 1;
    g.setAttribute('position', new THREE.BufferAttribute(W.P.slice(0, nv * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
    g.setAttribute('aR', new THREE.BufferAttribute(W.R.slice(0, nv * 4), 4));
    g.setAttribute('aS', new THREE.BufferAttribute(W.S.slice(0, nv * 2), 2));
    const ix = W.I.subarray(0, ni); g.setIndex(new THREE.BufferAttribute(nv > 65535 ? ix.slice() : new Uint16Array(ix), 1));
    g.computeBoundingSphere();
    g.boundingSphere.radius += 30;
    const m = new THREE.Mesh(g, this.roadMat);
    m.position.set(origin[0], origin[1], origin[2]);
    m.matrixAutoUpdate = false; m.updateMatrix();
    m.receiveShadow = true;
    m.renderOrder = 1;
    return m;
  }

  _streetLights(e, lines, origin, spacing) {
    const t = e.tile, ls = new LightSet();
    for (const l of lines) {
      if (!(l.c <= 6 || l.c === RC.taxiway)) continue;
      const sp = l.c <= 2 ? spacing : l.c <= 4 ? spacing * 1.1 : spacing * 1.5;
      let acc = sp * 0.5;
      const col = l.c <= 2 ? [1, 0.78, 0.5] : l.c === RC.taxiway ? [0.15, 0.3, 1] : [1, 0.62, 0.3];
      for (let i = 0; i + 1 < l.n; i++) {
        const [x0, z0] = this._w(t, l.uv[i * 2], l.uv[i * 2 + 1]), [x1, z1] = this._w(t, l.uv[i * 2 + 2], l.uv[i * 2 + 3]);
        const L = Math.hypot(x1 - x0, z1 - z0);
        while (acc < L) {
          const f = acc / L, x = x0 + (x1 - x0) * f, z = z0 + (z1 - z0) * f;
          const nx = -(z1 - z0) / L, nz = (x1 - x0) / L, side = l.c === RC.taxiway ? l.w / 2 + 1 : l.w / 2 + 0.5;
          const s = (Math.floor(acc / sp) & 1) ? 1 : -1;
          const px = x + nx * side * s, pz = z + nz * side * s;
          ls.add([px, t.heightAt(px, pz) + (l.c === RC.taxiway ? 0.4 : 9), pz], col, l.c === RC.taxiway ? 0.25 : 0.7, l.c <= 2 ? 1.6 : l.c === RC.taxiway ? 1.4 : 1.1, MODE.STEADY, 0, 0);
          acc += sp;
        }
        acc -= L;
      }
    }
    if (!ls.count) return null;
    const pts = ls.build(origin);
    return pts;
  }

  // the street lamps of a cell are made when it gets dark (by day they took a third of the time of the roads and were never seen)
  _cellLamps(e, k, kind, rc) {
    const lines = e.cells.get(k)[kind], p = (rc.lights = lines.length && this.q !== 'low' ? this._streetLights(e, lines, rc.origin, kind === 'major' ? 42 : 55) : null);
    if (p) { p.userData.night = true; this.group.add(p); }
  }
  _roadCell(e, k, kind) {
    const c = e.cells.get(k);
    const ix = k % 16, iz = (k / 16) | 0, r = e.tile.rect;
    const cx = r.x0 + (ix + 0.5) * e.cw, cz = r.z0 + (iz + 0.5) * e.ch;
    const origin = [cx, Math.max(0, e.tile.heightAt(cx, cz)), cz];
    const lines = c[kind];
    const mesh = lines.length ? this._ribbons(e, lines, origin, { step: kind === 'major' ? 60 : 36 }) : null;
    return { mesh, origin, lights: undefined }; // (lamps: _cellLamps)
  }

  // ---------------------------------------------------------------- bridges, aprons, landmarks (per tile, built once)
  _buildStatic(e) {
    const t = e.tile, g = e.static;
    // aprons
    const AP = [], AI = [];
    for (const r of e.data.aprons) {
      continue; // aprons: detailed airports draw their own, the others are not shown (EARTH_AIRPORTS)
      const pts = [];
      for (let i = 0; i < r.length; i += 2) pts.push(new THREE.Vector2(...this._w(t, r[i], r[i + 1])));
      if (pts.length < 3) continue;
      const tris = THREE.ShapeUtils.triangulateShape(pts, []);
      const base = AP.length / 3;
      for (const p of pts) AP.push(p.x, t.heightAt(p.x, p.y) + 0.12, p.y);
      for (const tr of tris) AI.push(base + tr[0], base + tr[2], base + tr[1]);
    }
    if (AI.length) {
      // densify draping: aprons sit on the flattened airport plane, so corner heights are enough
      const ag = new THREE.BufferGeometry();
      const o = [AP[0], 0, AP[2]];
      for (let i = 0; i < AP.length; i += 3) { AP[i] -= o[0]; AP[i + 2] -= o[2]; }
      ag.setAttribute('position', new THREE.Float32BufferAttribute(AP, 3));
      ag.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(AP.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
      ag.setIndex(AI);
      fixUp(ag);
      ag.computeBoundingSphere();
      const m = new THREE.Mesh(ag, this.apronMat);
      m.position.set(o[0], 0, o[2]); m.receiveShadow = true; m.renderOrder = 0;
      g.add(m);
    }
    this._bridges(e);
  }

  _bridges(e) {
    const t = e.tile, g = e.static;
    if (!e.bridges.length) return;
    const W = (u, v) => this._w(t, u, v);
    const decks = [], towers = [], P = [], N = [], I = [];
    const box = (x0, y0, z0, x1, y1, z1, w, hgt) => {
      // oriented slab from (x0,z0) to (x1,z1) top at y, w wide, hgt deep
      const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz) || 1, nx = -dz / L * w / 2, nz = dx / L * w / 2;
      const v = [[x0 + nx, y0, z0 + nz], [x0 - nx, y0, z0 - nz], [x1 - nx, y1, z1 - nz], [x1 + nx, y1, z1 + nz]];
      const b = v.map(([x, y, z]) => [x, y - hgt, z]);
      const quad = (a, bb, c, d) => { const k = P.length / 3; for (const q of [a, bb, c, d]) P.push(...q); const n = new THREE.Vector3().subVectors(new THREE.Vector3(...bb), new THREE.Vector3(...a)).cross(new THREE.Vector3().subVectors(new THREE.Vector3(...c), new THREE.Vector3(...a))).normalize(); for (let i = 0; i < 4; i++) N.push(n.x, n.y, n.z); I.push(k, k + 1, k + 2, k, k + 2, k + 3); };
      quad(v[0], v[3], v[2], v[1]); quad(b[1], b[2], b[3], b[0]); quad(v[1], v[2], b[2], b[1]); quad(v[3], v[0], b[0], b[3]);
    };
    const pier = (x, z, y0, y1, r) => box(x - r, y1, z, x + r, y1, z, r * 1.6, y1 - y0);
    for (const l of e.bridges) {
      const path = this._path(t, l), { pts, len, sample } = path;
      if (len < 8) continue;
      const hAt = (x, z) => this.world.terrainHeight(x, z);
      const h0 = Math.max(0, hAt(...pts[0])), h1 = Math.max(0, hAt(...pts[pts.length - 1]));
      // longest run over water (terrain below 0.5 m) -> clearance of the main span
      let run = 0, best = 0, bs = 0, be = 0, rs = 0;
      const NS = Math.max(8, Math.ceil(len / 15));
      for (let k = 0; k <= NS; k++) {
        const [x, z] = sample(k / NS), wet = hAt(x, z) < 0.5;
        if (wet) { if (!run) rs = k; run++; if (run > best) { best = run; bs = rs; be = k; } } else run = 0;
      }
      const wetLen = best / NS * len;
      const big = wetLen > 700;
      const own = big ? SPANS.find(([re]) => re.test(l.name))?.[1] : null;
      const clear = own?.clear ? own.clear : big ? (wetLen > 1300 ? 66 : 62) : wetLen > 150 ? (l.c <= RC.trunk ? 22 : l.c === RC.rail ? 13 : 9) : wetLen > 20 ? 9 : 6.5; // (town bridges are low)
      const f0 = bs / NS, f1 = be / NS;
      // suspension bridge: the towers stand where the maps show them, or by the known main span, else at the shore ends of the water
      let fa = Math.max(0.02, f0 + 0.02), fb = Math.min(0.98, f1 - 0.02), known = null, legs = [];
      if (own?.stays) { known = own; const north = pts[0][1] < pts[pts.length - 1][1], F = own.stays.map((s) => (north ? s : len - s) / len).sort((a, b) => a - b); fa = F[0]; fb = F[F.length - 1]; } else if (big) {
        legs = e.legs.map((g) => ({ ...g, ...path.at(g.x, g.z) })).filter((g) => g.d < 45).sort((a, b) => a.s - b.s);
        if (legs.length > 1 && legs[legs.length - 1].s - legs[0].s > 500) { fa = legs[0].s / len; fb = legs[legs.length - 1].s / len; }
        else { legs = []; known = SPANS.find(([re]) => re.test(l.name))?.[1]; if (known) { const m = (f0 + f1) / 2, q = known.span / 2 / len; fa = Math.max(0.02, m - q); fb = Math.min(0.98, m + q); } }
      }
      const profile = (f) => {
        if (big) { // level between the towers, a little higher in the middle; from there down to the roads on both shores
          const end = f < 0.5 ? h0 : h1, r = f < fa ? f / fa : f > fb ? (1 - f) / (1 - fb) : 1, s = Math.max(0, Math.min(1, r));
          const y = end + (clear - end) * s * s * (3 - 2 * s) + (r === 1 ? 3 * Math.sin(Math.PI * (f - fa) / (fb - fa)) : 0);
          return Math.max(y, hAt(...sample(Math.min(1, Math.max(0, f)))) + 5.5 * s);
        }
        const lin = h0 + (h1 - h0) * f;
        const hump = Math.sin(Math.PI * Math.min(1, Math.max(0, f))) * Math.min(clear, 0.12 * len);
        const ground = hAt(...sample(Math.min(1, Math.max(0, f))));
        let y = Math.max(lin, lin + hump * 0.35);
        if (best) { const s = Math.min(1, Math.max(0, Math.min((f - f0 + 0.08) / 0.12, (f1 + 0.08 - f) / 0.12))); y = Math.max(y, clear * s); }
        return Math.max(y, ground + (l.layer > 0 ? 5.5 : 1.2) * Math.sin(Math.PI * Math.min(1, Math.max(0.05, f))));
      };
      const deckY = (f) => profile(f);
      decks.push({ l, deckY, len });
      // slab under the deck, piers every ~45 m where the deck is high
      const NSd = Math.max(2, Math.ceil(len / 20));
      for (let k = 0; k < NSd; k++) {
        const fa = k / NSd, fb = (k + 1) / NSd, [xa, za] = sample(fa), [xb, zb] = sample(fb);
        box(xa, deckY(fa) + 0.2, za, xb, deckY(fb) + 0.2, zb, l.w + 1.6, big ? 4 : 1.6);
      }
      if (!big) {
        const np = Math.floor(len / 45);
        for (let k = 1; k <= np; k++) {
          const f = k / (np + 1), [x, z] = sample(f), y = deckY(f), gr = hAt(x, z);
          if (y - Math.max(gr, -15) > 3) pier(x, z, Math.max(gr, -20) - 2, y - 1.4, 1.3);
        }
      } else {
        if (known?.stays) for (const [u, v] of [[0, fa - known.side / len], [fb + known.side / len, 1]]) { const n = Math.max(1, Math.round((v - u) * len / 60)); for (let k = v < 0.5 ? 1 : 0; k < n + (v < 0.5 ? 1 : 0); k++) { const f = u + (v - u) * k / n, [x, z] = sample(f), y = deckY(f), gr = hAt(x, z); if (y - Math.max(gr, -15) > 4) pier(x, z, Math.max(gr, -20) - 2, y - 3.4, 2); } }
        const a = sample(fa), b = sample(fb);
        towers.push({ a, b, ya: deckY(fa), yb: deckY(fb), dir: [b[0] - a[0], b[1] - a[1]], w: l.w, span: (fb - fa) * len, l, sample, deckY, fa, fb, len, known, legs });
      }
    }
    // the road surfaces on the decks
    const lines = decks.map((d) => d.l);
    const byLine = new Map(decks.map((d) => [d.l, d]));
    const origin = [...W(e.bridges[0].uv[0], e.bridges[0].uv[1])];
    origin.splice(1, 0, 0);
    // all deck surfaces of the tile in one mesh (one draw call)
    const surf = this._ribbons(e, lines, origin, { step: 15, heightFor: (l) => { const d = byLine.get(l); return (x, z, f, along) => d.deckY(Math.min(1, along / d.len)) + 0.25; } });
    if (surf) g.add(surf);
    // towers: the carriageways of a bridge share them
    const clusters = [], TP = [], TN = [], TC = [], TI = [];
    for (const tw of towers) {
      const [mx, mz] = tw.sample((tw.fa + tw.fb) / 2), c = clusters.find((q) => Math.hypot(q.mx - mx, q.mz - mz) < 200);
      if (c) c.list.push(tw); else clusters.push({ mx, mz, list: [tw] });
    }
    // a beam from a to b (any direction), half widths ha at a and hb at b along the bridge direction (fx, fz) and across it
    const beam = (a, b, fx, fz, ha, hb, wa, wb, col) => {
      const d = new THREE.Vector3().subVectors(b, a).normalize(), u = new THREE.Vector3(fx, 0, fz), v = new THREE.Vector3().crossVectors(d, u).normalize();
      const ring = (p, h, w) => [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([i, j]) => p.clone().addScaledVector(u, i * h).addScaledVector(v, j * w));
      const A = ring(a, ha, wa), B = ring(b, hb, wb), mid = a.clone().add(b).multiplyScalar(0.5);
      for (const q of [[A[0], A[1], B[1], B[0]], [A[1], A[2], B[2], B[1]], [A[2], A[3], B[3], B[2]], [A[3], A[0], B[0], B[3]], [B[0], B[1], B[2], B[3]], [A[0], A[1], A[2], A[3]]]) {
        const n = new THREE.Vector3().subVectors(q[1], q[0]).cross(new THREE.Vector3().subVectors(q[2], q[0])).normalize();
        if (n.dot(q[0].clone().add(q[2]).multiplyScalar(0.5).sub(mid)) < 0) { q.reverse(); n.negate(); }
        const k = TP.length / 3; for (const p of q) { TP.push(p.x, p.y, p.z); TN.push(n.x, n.y, n.z); TC.push(...col); } TI.push(k, k + 1, k + 2, k, k + 2, k + 3);
      }
    };
    const lineP = [];
    for (const c of clusters) {
      const t0 = c.list[0], K = t0.known || {}, name = t0.l.name;
      const dx = t0.dir[0], dz = t0.dir[1], L = Math.hypot(dx, dz), fx = dx / L, fz = dz / L, nx = -fz, nz = fx;
      // total width across all carriageways of the cluster
      let wmin = -t0.w / 2 - 1, wmax = t0.w / 2 + 1;
      for (const tw of c.list.slice(1)) { const [px, pz] = tw.sample((tw.fa + tw.fb) / 2), o = (px - t0.a[0]) * nx + (pz - t0.a[1]) * nz; wmin = Math.min(wmin, o - tw.w / 2 - 1); wmax = Math.max(wmax, o + tw.w / 2 + 1); }
      const steel = [0.44, 0.455, 0.46], red = /anakkale/i.test(name), col = red ? [0.50, 0.045, 0.04] : K.lean ? [0.52, 0.51, 0.49] : steel, cross = red ? [0.62, 0.62, 0.61] : col;
      const V = (x, y, z) => new THREE.Vector3(x, y, z);
      c.lamps = []; c.led = /temmuz|fatih sultan/i.test(name) ? [0.5, 0.32, 1] : [0.85, 0.92, 1];
      const tops = c.tops = [];
      if (K.stays) { // pylons in the sea: round pier, widening head, four legs that meet in one mast; fans of stays to both edges of the deck
        const tube = (x, z, y0, r0, y1, r1, n, a0, cc) => { for (let i = 0; i < n; i++) { const P = (k, r, y) => { const a = a0 + k / n * 2 * Math.PI; return V(x + (fx * Math.cos(a) + nx * Math.sin(a)) * r, y, z + (fz * Math.cos(a) + nz * Math.sin(a)) * r); }, q = [P(i, r0, y0), P(i + 1, r0, y0), P(i + 1, r1, y1), P(i, r1, y1)], m = new THREE.Vector3().subVectors(q[1], q[0]).cross(new THREE.Vector3().subVectors(q[3], q[0])).normalize(); if (m.dot(V(q[0].x + q[2].x - 2 * x, 0, q[0].z + q[2].z - 2 * z)) < 0) { q.reverse(); m.negate(); } const k = TP.length / 3; for (const p of q) { TP.push(p.x, p.y, p.z); TN.push(m.x, m.y, m.z); TC.push(...cc); } TI.push(k, k + 1, k + 2, k, k + 2, k + 3); } };
        const con = [0.6, 0.595, 0.575], mid = (wmin + wmax) / 2, half = (wmax - wmin) / 2 + 0.6, north = t0.sample(0)[1] < t0.sample(1)[1], T = K.top; c.led = [0.62, 0.78, 1];
        for (const s of K.stays) {
          const f = (north ? s : t0.len - s) / t0.len, [px, pz] = t0.sample(f), x = px + nx * mid, z = pz + nz * mid, y = t0.deckY(f), h = y - 7, at = (u, v, yy) => V(x + fx * u + nx * v, yy, z + fz * u + nz * v);
          tube(x, z, -14, 19, 3, 13.5, 16, 0, con); tube(x, z, 3, 13.5, h - 18, 12.5, 16, 0, con); tube(x, z, h - 18, 13.5 * 1.1, h, 20.5 * Math.SQRT2, 4, Math.PI / 4, con); beam(at(0, 0, h - 0.5), at(0, 0, h + 1.5), fx, fz, 20.5, 20.5, 20.5, 20.5, con);
          for (const i of [-1, 1]) for (const j of [-1, 1]) beam(at(i * 18.4, j * 18.4, h), at(i * 2.2, j * 1.9, T - 35), fx, fz, 2.2, 2.0, 2.2, 2.0, con);
          beam(at(0, 0, T - 37), at(0, 0, T), fx, fz, 4.2, 4.0, 3.6, 3.4, con); tops.push({ x, z, top: T, o: [0, 0] });
          for (const sg of [-1, 1]) for (let k = 0; k < 23; k++) { const d = sg * (13 + 12 * k), g = f + d / t0.len, [ex, ez] = t0.sample(Math.min(1, Math.max(0, g))), yt = T - 32 + 29 * k / 22, yd = t0.deckY(g) + 1; for (const j of [-1, 1]) lineP.push(x + fx * sg * 3.6 + nx * j * 2.4, yt, z + fz * sg * 3.6 + nz * j * 2.4, ex + nx * (mid + j * half), yd, ez + nz * (mid + j * half)); }
          for (let k = 0; k <= 5; k++) for (const j of [-1, 1]) { const q = k / 5, p = at(0, j * (18.4 + (1.9 - 18.4) * q), h + (T - 35 - h) * q); c.lamps.push([p.x, p.y, p.z]); }
        }
        continue;
      }
      for (const [[x, z], y, f] of [[t0.a, t0.ya, t0.fa], [t0.b, t0.yb, t0.fb]]) {
        const own = t0.legs.filter((g) => Math.abs(g.s - f * t0.len) < 60), hw = K.leg ? K.leg / 2 : own.length ? Math.max(...own.map((g) => g.w)) / 2 : 3;
        const top = own.length ? Math.max(...own.map((g) => g.h)) : K.top || y + Math.max(60, t0.span * 0.1);
        // feet of the two legs, left and right of the deck
        let o = own.map((g) => (g.x - x) * nx + (g.z - z) * nz).sort((a, b) => a - b);
        o = o.length > 1 ? [o[0], o[o.length - 1]] : [wmin - 2, wmax + 2];
        if (K.lean) o = [o[0] - 6, o[1] + 6];
        const legAt = (i, yy) => o[i] + (K.lean ? (i ? -1 : 1) * K.lean * Math.max(0, (yy - y) / (top - y)) : 0);
        for (const i of [0, 1]) {
          const base = Math.max(-10, this.world.terrainHeight(x + nx * o[i], z + nz * o[i])) - 3, p = (yy) => V(x + nx * legAt(i, yy), yy, z + nz * legAt(i, yy));
          beam(p(base), p(y), fx, fz, hw * 1.15, hw * 1.05, hw * 1.05, hw, col); beam(p(y), p(top), fx, fz, hw * 1.05, hw * 0.85, hw, hw * 0.85, col);
        }
        const bars = K.lean ? [y - 7, top - 12] : top - y > 180 ? [y - 7, y + (top - y) * 0.36, y + (top - y) * 0.69, top - 4] : [y - 7, y + (top - y) * 0.52, top - 4];
        for (const yb of bars) beam(V(x + nx * legAt(0, yb), yb, z + nz * legAt(0, yb)), V(x + nx * legAt(1, yb), yb, z + nz * legAt(1, yb)), fx, fz, hw * 0.75, hw * 0.75, 2.5, 2.5, cross);
        tops.push({ x, z, top, o: [legAt(0, top), legAt(1, top)] });
      }
      // main cables: a parabola between the tower tops, lowest just above the deck, with hangers; behind the towers they run
      // down to the anchorages (long side spans hang from them too)
      const [A, B] = tops, low = t0.deckY((t0.fa + t0.fb) / 2) + 3, n = Math.max(24, Math.round(t0.span / 24));
      for (const i of [0, 1]) {
        let prev = null;
        for (let k = 0; k <= n; k++) {
          const f = k / n, oo = (A.o[i] + (B.o[i] - A.o[i]) * f), x = A.x + (B.x - A.x) * f + nx * oo, z = A.z + (B.z - A.z) * f + nz * oo;
          const y = A.top + (B.top - A.top) * f - ((A.top + B.top) / 2 - low) * 4 * f * (1 - f);
          if (prev) lineP.push(...prev, x, y, z);
          prev = [x, y, z]; c.lamps.push(prev);
          if (k > 0 && k < n) lineP.push(x, y, z, x, t0.deckY(t0.fa + (t0.fb - t0.fa) * f) + 1, z);
        }
        for (const [q, f, sg] of [[A, t0.fa, -1], [B, t0.fb, 1]]) {
          const side = Math.min((sg < 0 ? f : 1 - f) * t0.len, t0.span * 0.38), fend = f + sg * side / t0.len, sag = side > 400 ? 0.05 * side : 0, m = side > 400 ? Math.round(side / 24) : 1;
          const at = (s) => { const [ex, ez] = t0.sample(f + (fend - f) * s), [cx, cz] = t0.sample(f); return [q.x + (ex - cx) + nx * q.o[i], q.top + (t0.deckY(fend) + 1 - q.top) * s - sag * 4 * s * (1 - s), q.z + (ez - cz) + nz * q.o[i]]; };
          for (let k = 1; k <= m; k++) { const p = at(k / m); lineP.push(...at((k - 1) / m), ...p); if (k < m) lineP.push(...p, p[0], t0.deckY(f + (fend - f) * k / m) + 1, p[2]); }
        }
      }
    }
    if (TI.length) {
      for (let i = 0; i < TP.length; i += 3) { TP[i] -= origin[0]; TP[i + 2] -= origin[2]; }
      const tg = new THREE.BufferGeometry();
      tg.setAttribute('position', new THREE.Float32BufferAttribute(TP, 3));
      tg.setAttribute('normal', new THREE.Float32BufferAttribute(TN, 3));
      tg.setAttribute('color', new THREE.Float32BufferAttribute(TC, 3));
      tg.setIndex(TI);
      tg.computeBoundingSphere();
      const m = new THREE.Mesh(tg, this.stoneMat);
      m.position.set(origin[0], 0, origin[2]); m.castShadow = true; m.receiveShadow = true;
      g.add(m);
    }
    if (I.length) {
      for (let i = 0; i < P.length; i += 3) { P[i] -= origin[0]; P[i + 2] -= origin[2]; }
      const bg = new THREE.BufferGeometry();
      bg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      bg.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
      bg.setIndex(I);
      bg.computeBoundingSphere();
      const m = new THREE.Mesh(bg, this.deckMat);
      m.position.set(origin[0], 0, origin[2]); m.castShadow = true; m.receiveShadow = true;
      g.add(m);
    }
    if (lineP.length) {
      for (let i = 0; i < lineP.length; i += 3) { lineP[i] -= origin[0]; lineP[i + 2] -= origin[2]; }
      const lg = new THREE.BufferGeometry();
      lg.setAttribute('position', new THREE.Float32BufferAttribute(lineP, 3));
      lg.computeBoundingSphere();
      const ln = new THREE.LineSegments(lg, this.cableMat);
      ln.position.set(origin[0], 0, origin[2]);
      g.add(ln);
    }
    // bridge lights (deck lamps) + red aviation lights on the tower tops
    const ls = new LightSet();
    for (const d of decks) {
      if (d.len < 150) continue;
      const l = d.l;
      for (let s = 20; s < d.len; s += 40) {
        let acc = 0;
        for (let i = 0; i + 1 < l.n; i++) {
          const [x0, z0] = W(l.uv[i * 2], l.uv[i * 2 + 1]), [x1, z1] = W(l.uv[i * 2 + 2], l.uv[i * 2 + 3]), L = Math.hypot(x1 - x0, z1 - z0);
          if (acc + L >= s) { const f = (s - acc) / L; ls.add([x0 + (x1 - x0) * f, d.deckY(s / d.len) + 9, z0 + (z1 - z0) * f], [1, 0.85, 0.6], 0.9, 3, MODE.STEADY, 0, 0); break; }
          acc += L;
        }
      }
    }
    for (const c of clusters) {
      for (const q of c.tops) ls.add([q.x, q.top + 2, q.z], [1, 0.1, 0.05], 1.5, 4, MODE.BLINK, Math.random(), 0);
      for (const q of c.lamps) ls.add(q, c.led, 0.6, 2, MODE.STEADY, 0, 0); // the lit cables at night
    }
    if (ls.count) { const p = ls.build([origin[0], 0, origin[2]]); p.userData.night = true; g.add(p); }
  }

  // ---------------------------------------------------------------- buildings
  _bldCell(e, k) {
    const d = e.data.bld, t = e.tile, r = t.rect;
    const i0 = d.off[k], i1 = d.off[k + 1];
    const group = new THREE.Group();
    const ix = k % 64, iz = (k / 64) | 0;
    const cx = r.x0 + (ix + 0.5) * e.bw, cz = r.z0 + (iz + 0.5) * e.bh;
    const oy = Math.max(0, t.heightAt(cx, cz));
    group.position.set(cx, oy, cz);
    const mx = r.w / 65536, mz = r.h / 65536;
    const rec = d.rec, dv = new DataView(rec.buffer, rec.byteOffset, rec.byteLength);
    const n = i1 - i0 + 4; // (+ 4: towers on blocks, see below)
    const A = new Float32Array(n * 4), B = new Float32Array(n * 4), C = new Float32Array(n * 4), area = new Float32Array(n);
    let m = 0;
    const domes = [], polys = [];
    // airports, landmarks and terminal models are asked for every building: only those that reach into this cell
    const reach = Math.hypot(e.bw, e.bh) / 2 + 20, S = Math.max(e.bw, e.bh) + 20, ag = this.world.aptGen, apt = ag ? ag.near(cx - S / 2, cz - S / 2, S) : [];
    const aptm = this.world.aptm?.apt && [...this.world.aptm.apt.values()].some((q) => Math.hypot(q.it.x - cx, q.it.z - cz) < q.it.R + 60 + reach) ? this.world.aptm : null;
    const lmk = this.world.lmk && this.world.lmk.items.some((q) => Math.hypot(q.x - cx, q.z - cz) < q.R + reach) ? this.world.lmk : null;
    let ymin = Infinity, ymax = -Infinity;
    for (let i = i0; i < i1; i++) {
      const o = i * 12;
      const u = dv.getUint16(o, true), v = dv.getUint16(o + 2, true);
      let w = dv.getUint16(o + 4, true) / 10, dd = dv.getUint16(o + 6, true) / 10;
      let ang = rec[o + 8] / 256 * Math.PI;
      const hb = rec[o + 9], f1 = rec[o + 10], f2 = rec[o + 11];
      let h = hb <= 200 ? hb / 2 : 100 + (hb - 200) * 4;
      const roof = f1 & 3, rc = (f1 >> 2) & 3, poly = (f1 >> 5) & 1, kind = (f2 >> 3) & 7, sd = (u * 7919 + v * 104729) % 1000;
      let wall = f2 & 128 ? -1 : f2 & 7; // -1 = whitewashed, walls and terrace
      if (h > 60 && wall < 5) wall = h > 100 && sd % 10 < 6 ? 5 : sd & 1 ? 4 : 0; // high-rises: glass or pale concrete, no ochre and terracotta plaster
      if (e.pyl.has(i)) continue; // the towers of a suspension bridge (_bridges)
      const x = r.x0 + u * mx, z = r.z0 + v * mz;
      if (apt.length && ag.inside(x, z, apt)) continue; // detailed airport buildings (sim/world/earth/aptgen.js)
      if (lmk && lmk.cleared(x, z)) continue; // replaced by a landmark model (landmarks.js)
      if (aptm && aptm.inApt(x, z, w, dd, ang)) continue; // terminal / tower models of airports whose boundary leaves them outside
      // a whole block with the height of its tower (the maps give the outline of the complex the highest figure): a low block with a
      // slim tower on it. Cooling towers and tanks (industry) are that wide
      if (kind !== 2 && m < n - 2 && ((h > 90 && w * dd > 5500) || (h > 45 && w * dd > 9000))) {
        const s = Math.min(38, 0.8 * Math.min(w, dd)), y = Math.max(0.3, t.heightAt(x, z)), k = m++;
        A.set([x - cx, y - oy - 0.3, z - cz, ang], k * 4); B.set([s, s, h, 0], k * 4); C.set([wall, rc, sd / 1000, kind], k * 4);
        area[k] = s * s * (1 + h / 30); ymax = Math.max(ymax, y + h); ymin = Math.min(ymin, y);
        h = 18;
      }
      if (poly && e.data.polys.has(i)) { polys.push({ ring: e.data.polys.get(i), h, wall, kind, roof }); continue; }
      if (w < dd) { const tmp = w; w = dd; dd = tmp; ang += Math.PI / 2; }
      // base: lowest terrain under the footprint
      const ca = Math.cos(ang), sa = Math.sin(ang), ex = ca * w / 2, ez = -sa * w / 2, fx = sa * dd / 2, fz = ca * dd / 2;
      const gr = [t.heightAt(x, z), t.heightAt(x + ex + fx, z + ez + fz), t.heightAt(x - ex + fx, z - ez + fz), t.heightAt(x + ex - fx, z + ez - fz), t.heightAt(x - ex - fx, z - ez - fz)]; let y = Math.min(...gr);
      if (y < -1) { // in the sea: only small buildings on a pier (ferry terminals), they stand on its deck
        if (w * dd > 2500 || w > 90 || !t.mole?.has(Math.floor((z - r.z0) / r.h * t.LN) * t.LN + Math.floor((x - r.x0) / r.w * t.LN))) continue;
        y = 1.5; h = Math.min(h, 7);
      }
      y = Math.max(y, 0.3); h = onSlope(h, y, Math.max(...gr));
      A[m * 4] = x - cx; A[m * 4 + 1] = y - oy - 0.3; A[m * 4 + 2] = z - cz; A[m * 4 + 3] = ang;
      B[m * 4] = w; B[m * 4 + 1] = dd; B[m * 4 + 2] = h; B[m * 4 + 3] = roof === 3 ? 0 : roof;
      C[m * 4] = wall; C[m * 4 + 1] = rc; C[m * 4 + 2] = sd / 1000; C[m * 4 + 3] = kind;
      area[m] = w * dd * (1 + h / 30);
      if (y + h > ymax) ymax = y + h; if (y < ymin) ymin = y;
      if (roof === 3) domes.push([x - cx, y - oy + h, z - cz, Math.min(w, dd) * 0.42, kind === 3 ? 0.9 : 0.35, wall < 0]);
      m++;
    }
    // biggest first: far cells draw a prefix (instanceCount)
    const ord = [...Array(m).keys()].sort((a, b) => area[b] - area[a]);
    const pick = (S) => { const o = new Float32Array(m * 4); for (let i = 0; i < m; i++) { const j = ord[i] * 4, q = i * 4; o[q] = S[j]; o[q + 1] = S[j + 1]; o[q + 2] = S[j + 2]; o[q + 3] = S[j + 3]; } return o; };
    const res = { group, mesh: null, n: m, polys, o: [cx, oy, cz] };
    if (m) {
      const g = new THREE.InstancedBufferGeometry();
      g.index = null;
      g.attributes.position = this.unit.attributes.position;
      g.attributes.aF = this.unit.attributes.aF;
      g.setAttribute('iA', new THREE.InstancedBufferAttribute(pick(A), 4));
      g.setAttribute('iB', new THREE.InstancedBufferAttribute(pick(B), 4));
      g.setAttribute('iC', new THREE.InstancedBufferAttribute(pick(C), 4));
      g.instanceCount = m;
      const hs = Math.hypot(e.bw, e.bh) / 2 + 60;
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, (ymin + ymax) / 2 - oy, 0), hs + (ymax - ymin) / 2);
      const mesh = new THREE.Mesh(g, this.bldMat);
      mesh.castShadow = true; mesh.receiveShadow = true;
      mesh.frustumCulled = true;
      group.add(mesh);
      res.mesh = mesh;
    }
    if (polys.length) { const pm = this._polyMesh(t, polys, [cx, oy, cz]); if (pm) group.add(pm); }
    const pc = e.poiCells.get(k);
    if (domes.length || (pc && pc.length)) this._landmarks(t, group, domes, pc || [], [cx, oy, cz]);
    group.updateMatrixWorld(true);
    return res;
  }

  _polyMesh(t, polys, o) {
    const P = [], F = [], Cc = [], Nn = [];
    const r = t.rect, mx = r.w / 65536, mz = r.h / 65536;
    for (const b of polys) {
      const pts = [];
      for (let i = 0; i < b.ring.length; i += 2) pts.push(new THREE.Vector2(r.x0 + b.ring[i] * mx, r.z0 + b.ring[i + 1] * mz));
      if (pts.length < 3) continue;
      let y = Infinity, up = -Infinity;
      for (const p of pts) { const q = t.heightAt(p.x, p.y); y = Math.min(y, q); up = Math.max(up, q); }
      if (y < -1) continue;
      b.h = onSlope(b.h, Math.max(0.3, y), up);
      y = Math.max(0.3, y) - o[1];
      const top = y + b.h;
      // walls (ring orientation independent: flat shading derives the normal from the winding; make it CCW from above)
      let ar = 0;
      for (let i = 0; i < pts.length; i++) { const a = pts[i], c = pts[(i + 1) % pts.length]; ar += a.x * c.y - c.x * a.y; }
      if (ar > 0) pts.reverse(); // world z points south: CCW seen from above (y up) = negative area in (x, z)
      b.pts = pts; b.y = y + o[1];
      const seed = b.seed = ((pts[0].x * 13.7 + pts[0].y * 7.1) % 1 + 1) % 1;
      const col = [b.kind === 5 ? 5 : b.wall, b.kind === 5 ? 2 : 2, seed, b.h];
      const per = 0;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], c = pts[(i + 1) % pts.length], L = a.distanceTo(c);
        const v = [[a.x - o[0], y - 5, a.y - o[2], per, -5], [c.x - o[0], y - 5, c.y - o[2], per + L, -5], [c.x - o[0], top, c.y - o[2], per + L, b.h], [a.x - o[0], top, a.y - o[2], per, b.h]];
          const nx = -(c.y - a.y) / (L || 1), nz = (c.x - a.x) / (L || 1);
        for (const idx of [0, 1, 2, 0, 2, 3]) { const q = v[idx]; P.push(q[0], q[1], q[2]); F.push(q[3], q[4], 0, L); Nn.push(nx, 0, nz); Cc.push(...col); }
      }
      const tris = THREE.ShapeUtils.triangulateShape(pts, []);
      for (const tr of tris) for (const idx of [tr[0], tr[2], tr[1]]) { const p = pts[idx]; P.push(p.x - o[0], top, p.y - o[2]); F.push(0, b.h, 1, 1); Nn.push(0, 1, 0); Cc.push(...col); }
    }
    if (!P.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('aFac', new THREE.Float32BufferAttribute(F, 4));
    g.setAttribute('aCol', new THREE.Float32BufferAttribute(Cc, 4));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, this.polyMat);
    m.castShadow = true; m.receiveShadow = true;
    return m;
  }

  _landmarks(t, group, domes, pois, o) {
    const r = t.rect, mx = r.w / 65536, mz = r.h / 65536;
    const mats = [];
    const minar = [];
    const misc = [];
    for (const p of pois) {
      const x = r.x0 + p.u * mx, z = r.z0 + p.v * mz, y = t.heightAt(x, z);
      if (this.world.lmk && this.world.lmk.cleared(x, z)) continue;
      if (y < -0.5 && p.type !== POI.lighthouse) continue;
      const by = Math.max(y, 0) - o[1];
      // apron floodlight masts are mapped as man_made=tower / mast: inside a detailed airport those come from aptgen.js
      // (a generic 22 m concrete cylinder stood beside every light mast there)
      if ((p.type === POI.tower || p.type === POI.mast) && this.world.aptGen?.list.some((a) => a._bnd?.some((r) => pipR(r, x, z)))) continue;
      if (p.type === POI.minaret) minar.push([x - o[0], by - 1, z - o[2], p.h > 8 && p.h < 90 ? p.h : 32 + ((p.u * 31 + p.v) % 23)]);
      else if (p.type === POI.tower) {
        const galata = /galata/i.test(p.name);
        misc.push({ kind: galata ? 'galata' : 'tower', x: x - o[0], y: by, z: z - o[2], h: galata ? 63 : p.h > 5 ? p.h : 22 });
      } else if (p.type === POI.lighthouse) misc.push({ kind: 'light', x: x - o[0], y: by, z: z - o[2], h: p.h > 3 ? p.h : 14 });
      else if (p.type === POI.chimney) misc.push({ kind: 'chimney', x: x - o[0], y: by, z: z - o[2], h: p.h > 10 ? p.h : 45 });
      else if (p.type === POI.mast) misc.push({ kind: 'mast', x: x - o[0], y: by, z: z - o[2], h: p.h > 10 ? p.h : 24 });
    }
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), pv = new THREE.Vector3();
    if (minar.length) {
      const im = new THREE.InstancedMesh(this.minaretG, this.stoneMat, minar.length);
      minar.forEach(([x, y, z, h], i) => { im.setMatrixAt(i, mtx.compose(pv.set(x, y, z), q, s.set(h, h, h))); });
      im.castShadow = true; im.computeBoundingSphere();
      group.add(im);
    }
    for (const [x, y, z, rr, ky, blue] of domes) if (blue) misc.push({ kind: 'blue', x, y, z, r: rr, h: rr * ky }); // whitewashed chapels have a blue dome
    domes = domes.filter((q) => !q[5]);
    if (domes.length) {
      const im = new THREE.InstancedMesh(this.domeG, this.domeMat, domes.length);
      domes.forEach(([x, y, z, rr, ky], i) => { im.setMatrixAt(i, mtx.compose(pv.set(x, y - rr * 0.15 * ky, z), q, s.set(rr, rr * ky, rr))); });
      im.castShadow = true; im.computeBoundingSphere();
      group.add(im);
    }
    // all other landmarks of the cell: one merged vertex-coloured mesh
    const P = [], N = [], C = [];
    const put = (g, x, y, z, col) => { const q = g.toNonIndexed(); q.translate(x, y, z); P.push(...q.attributes.position.array); N.push(...q.attributes.normal.array); for (let i = 0; i < q.attributes.position.count; i++) C.push(...col); };
    for (const m of misc) {
      if (m.kind === 'galata') {
        put(new THREE.CylinderGeometry(8.5, 9, 51, 20).translate(0, 25.5, 0), m.x, m.y, m.z, [0.42, 0.37, 0.3]);
        put(new THREE.CylinderGeometry(9.6, 9.6, 1.2, 20).translate(0, 44, 0), m.x, m.y, m.z, [0.3, 0.28, 0.25]);
        put(new THREE.ConeGeometry(9.2, 15, 20).translate(0, 58.5, 0), m.x, m.y, m.z, [0.1, 0.11, 0.12]);
      } else if (m.kind === 'tower') put(new THREE.CylinderGeometry(2.2, 3, m.h, 8).translate(0, m.h / 2, 0), m.x, m.y, m.z, [0.45, 0.45, 0.44]);
      else if (m.kind === 'light') { put(new THREE.CylinderGeometry(1.6, 2.4, m.h, 10).translate(0, m.h / 2, 0), m.x, m.y, m.z, [0.8, 0.8, 0.78]); put(new THREE.CylinderGeometry(1.7, 1.7, 2.5, 10).translate(0, m.h + 1.2, 0), m.x, m.y, m.z, [0.5, 0.06, 0.04]); }
      else if (m.kind === 'chimney') put(new THREE.CylinderGeometry(1.6, 3.2, m.h, 10).translate(0, m.h / 2, 0), m.x, m.y, m.z, [0.38, 0.36, 0.34]);
      else if (m.kind === 'blue') {
        put(new THREE.CylinderGeometry(m.r, m.r, m.r * 0.35, 14, 1, true).translate(0, m.r * 0.17, 0), m.x, m.y, m.z, [0.78, 0.77, 0.72]);
        put(new THREE.SphereGeometry(1, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(m.r, m.h, m.r).translate(0, m.r * 0.35, 0), m.x, m.y, m.z, [0.028, 0.11, 0.36]);
        put(new THREE.BoxGeometry(0.08, m.r * 0.35, 0.08).translate(0, m.r * 0.5 + m.h, 0), m.x, m.y, m.z, [0.7, 0.7, 0.68]);
        put(new THREE.BoxGeometry(m.r * 0.22, 0.08, 0.08).translate(0, m.r * 0.55 + m.h, 0), m.x, m.y, m.z, [0.7, 0.7, 0.68]);
      } else { // a thin pole, a tall one red and white
        const n = m.h >= 45 ? 7 : 1, at = (f) => 0.3 + m.h * 0.009 - f * (0.12 + m.h * 0.006);
        for (let i = 0; i < n; i++) put(new THREE.CylinderGeometry(at((i + 1) / n), at(i / n), m.h / n, 5, 1, i < n - 1).translate(0, (i + 0.5) * m.h / n, 0), m.x, m.y, m.z, n === 1 ? [0.42, 0.43, 0.44] : i % 2 ? [0.72, 0.72, 0.7] : [0.5, 0.05, 0.035]);
      }
    }
    if (P.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
      g.computeBoundingSphere();
      const mm = new THREE.Mesh(g, this.stoneMat);
      mm.castShadow = true;
      group.add(mm);
    }
    void mats;
  }

  // ---------------------------------------------------------------- per frame
  update(cam) {
    this.frame++;
    const night = this.world.sky ? this.world.sky.night : 0;
    const size = this.world.renderer.getDrawingBufferSize(this._sz || (this._sz = new THREE.Vector2()));
    const fov = (this.world.camera.fov || 60) * Math.PI / 180;
    this.roadMat.userData.uniforms.uPixAng.value = 2 * Math.tan(fov / 2) / Math.max(1, size.y);
    this.bldMat.userData.uniforms.uFar.value = this.rBld;
    const t0 = performance.now();
    const alt = cam.y;
    const want = [];
    let gap = this.rBld; // nearest building cell that still has to be built
    for (const e of this.tiles.values()) {
      if (!e.data) continue;
      const r = e.tile.rect;
      const dTile = Math.hypot(Math.max(r.x0 - cam.x, 0, cam.x - r.x0 - r.w), Math.max(r.z0 - cam.z, 0, cam.z - r.z0 - r.h));
      if (dTile > this.rMajor + 2000) { this._hideAll(e); continue; }
      this.moles.update(e, cam, want);
      // road cells
      for (const [k, c] of e.cells) {
        const ix = k % 16, iz = (k / 16) | 0;
        const x0 = r.x0 + ix * e.cw, z0 = r.z0 + iz * e.ch;
        const d = Math.hypot(Math.max(x0 - cam.x, 0, cam.x - x0 - e.cw), Math.max(z0 - cam.z, 0, cam.z - z0 - e.ch), Math.max(0, alt - 300) * 0.5);
        let rc = e.roads.get(k);
        if (!rc) { rc = {}; e.roads.set(k, rc); }
        for (const kind of ['major', 'minor']) {
          const R = kind === 'major' ? this.rMajor : this.rMinor;
          const on = d < R && c[kind].length > 0;
          if (on && !rc[kind]) want.push({ d: d + (kind === 'minor' ? 0 : 500), fn: () => { const o = this._roadCell(e, k, kind); rc[kind] = o; if (o.mesh) this.group.add(o.mesh); } });
          if (rc[kind]) {
            if (rc[kind].mesh) rc[kind].mesh.visible = on || d < R * 1.15;
            if (rc[kind].lights) rc[kind].lights.visible = night > 0.02 && (on || d < R * 1.15);
            else if (rc[kind].lights === undefined && on && night > 0.005) { const o = rc[kind]; want.push({ d: d + 1000, fn: () => this._cellLamps(e, k, kind, o) }); }
            if (d > R * 1.5) { this._dispose(rc[kind].mesh); this._dispose(rc[kind].lights); rc[kind] = null; }
          }
        }
      }
      // building cells
      if (dTile > this.rBld + 500) { for (const [k, b] of e.blds) { this._dispose(b.group); e.blds.delete(k); } continue; }
      const kx0 = Math.max(0, Math.floor((cam.x - this.rBld - r.x0) / e.bw)), kx1 = Math.min(63, Math.floor((cam.x + this.rBld - r.x0) / e.bw));
      const kz0 = Math.max(0, Math.floor((cam.z - this.rBld - r.z0) / e.bh)), kz1 = Math.min(63, Math.floor((cam.z + this.rBld - r.z0) / e.bh));
      const keep = new Set();
      for (let iz = kz0; iz <= kz1; iz++) for (let ix = kx0; ix <= kx1; ix++) {
        const k = iz * 64 + ix;
        const bx = r.x0 + ix * e.bw, bz = r.z0 + iz * e.bh;
        const d = Math.hypot(Math.max(bx - cam.x, 0, cam.x - bx - e.bw), Math.max(bz - cam.z, 0, cam.z - bz - e.bh), Math.max(0, alt - 400) * 0.7);
        if (d > this.rBld) continue;
        const has = e.data.bld.off[k + 1] > e.data.bld.off[k] || e.poiCells.has(k);
        if (!has) continue;
        keep.add(k);
        const b = e.blds.get(k);
        if (!b) { gap = Math.min(gap, d); want.push({ d, fn: () => { const o = this._bldCell(e, k); e.blds.set(k, o); this.group.add(o.group); } }); continue; }
        // far cells: only the biggest buildings (small houses are sub-pixel there)
        if (b.mesh) b.mesh.geometry.instanceCount = Math.max(1, Math.round(b.n * (d < this.rBld * 0.45 ? 1 : d < this.rBld * 0.7 ? 0.55 : 0.3)));
        b.group.visible = true;
        // shadows only where the near shadow box can reach them (low and close): the cell meshes are large
        if (b.mesh) b.mesh.castShadow = d < 350 && alt - Math.max(0, b.group.position.y) < 320;
      }
      for (const [k, b] of e.blds) if (!keep.has(k)) { b.group.visible = false; if (!b.hiddenAt) b.hiddenAt = this.frame; } else b.hiddenAt = 0;
      for (const [k, b] of e.blds) if (b.hiddenAt && this.frame - b.hiddenAt > 240) { this._dispose(b.group); e.blds.delete(k); }
      for (const ch of e.static.children) if (ch.userData.night) ch.visible = night > 0.02;
    }
    this.near.update(cam, night, t0);
    want.sort((a, b) => a.d - b.d);
    for (const w of want) { if (performance.now() - t0 > this.budget) break; w.fn(); }
    this.pending = want.length;
    // the ground shader paves the city only where the buildings stand (terrain.js)
    const flat = Math.sqrt(Math.max(0, gap * gap - (Math.max(0, alt - 400) * 0.7) ** 2));
    U.uBuiltR.value += (flat - U.uBuiltR.value) * (flat < U.uBuiltR.value ? 0.3 : 0.06);
  }

  _hideAll(e) {
    this.moles.drop(e);
    for (const rc of e.roads.values()) for (const kind of ['major', 'minor']) if (rc[kind]) { this._dispose(rc[kind].mesh); this._dispose(rc[kind].lights); rc[kind] = null; }
    for (const [k, b] of e.blds) { this._dispose(b.group); e.blds.delete(k); }
  }

  _dispose(o) {
    if (!o) return;
    o.traverse?.((c) => { if (c.geometry && c.geometry !== this.unit && c.geometry !== this.minaretG && c.geometry !== this.domeG) { if (c.geometry.isInstancedBufferGeometry) { c.geometry.deleteAttribute('iA'); c.geometry.deleteAttribute('iB'); c.geometry.deleteAttribute('iC'); } c.geometry.dispose(); } if (c.isInstancedMesh) c.dispose(); });
    o.parent?.remove(o);
  }

  // distance test for trees: inside a road ribbon or building box (cheap local raster per 768 m tree tile)
  clearAt(x, z) {
    if (this.world.lmk && this.world.lmk.cleared(x, z, true)) return 0;
    const key = Math.floor(x / 256) * 100000 + Math.floor(z / 256);
    let m = this._clear?.get(key);
    if (!m) {
      if (!this._clear || this._clear.size > 400) this._clear = new Map();
      m = this._rasterClear(Math.floor(x / 256) * 256, Math.floor(z / 256) * 256);
      this._clear.set(key, m);
    }
    const ix = Math.floor((x - Math.floor(x / 256) * 256) / 4), iz = Math.floor((z - Math.floor(z / 256) * 256) / 4);
    return m[iz * 64 + ix] ? 0 : 10;
  }
  // pieces of road of a cell sorted into squares of 256 x 256 units (330 x 430 m), made once per cell for the raster below: a cell
  // of a town holds tens of thousands of them, and going through all for each square of 256 m was the most expensive thing in a
  // flight at low level
  _roadGrid(c) {
    if (c.grid) return c.grid; const G = (c.grid = new Map());
    for (const list of [c.major, c.minor]) for (const l of list) {
      if (l.c === RC.river || l.c === RC.canal) continue; const q = l.uv;
      for (let i = 0, j = 0; i + 1 < l.n; i++, j += 2) {
        const a0 = Math.min(q[j], q[j + 2]) >> 8, a1 = Math.max(q[j], q[j + 2]) >> 8, b0 = Math.min(q[j + 1], q[j + 3]) >> 8, b1 = Math.max(q[j + 1], q[j + 3]) >> 8;
        for (let a = a0; a <= a1; a++) for (let b = b0; b <= b1; b++) { const k = a * 256 + b; let s = G.get(k); if (!s) G.set(k, (s = [])); s.push(l, j); }
      }
    }
    return G;
  }
  _rasterClear(x0, z0) {
    const m = new Uint8Array(64 * 64);
    const t = this.world.tileSet.tileAt(x0 + 128, z0 + 128);
    const e = t && this.tiles.get(t.name);
    if (!e || !e.data) return m;
    const r = t.rect, mark = (x, z, rad) => {
      const a0 = Math.max(0, Math.floor((x - rad - x0) / 4)), a1 = Math.min(63, Math.floor((x + rad - x0) / 4)), b0 = Math.max(0, Math.floor((z - rad - z0) / 4)), b1 = Math.min(63, Math.floor((z + rad - z0) / 4));
      for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) m[b * 64 + a] = 1;
    };
    const ix = Math.floor((x0 + 128 - r.x0) / e.cw), iz = Math.floor((z0 + 128 - r.z0) / e.ch);
    const c = e.cells.get(Math.min(15, Math.max(0, iz)) * 16 + Math.min(15, Math.max(0, ix)));
    const U = 65536 / r.w, V = 65536 / r.h, u0 = (x0 - 20 - r.x0) * U, u1 = (x0 + 276 - r.x0) * U, v0 = (z0 - 20 - r.z0) * V, v1 = (z0 + 276 - r.z0) * V;
    if (c) {
      const G = this._roadGrid(c);
      for (let a = Math.floor(u0 / 256); a <= u1 / 256; a++) for (let b = Math.floor(v0 / 256); b <= v1 / 256; b++) {
        const s = G.get(a * 256 + b); if (!s) continue;
        for (let k = 0; k < s.length; k += 2) {
          const q = s[k].uv, j = s[k + 1], ua = q[j], va = q[j + 1], ub = q[j + 2], vb = q[j + 3];
          if ((ua < u0 && ub < u0) || (ua > u1 && ub > u1) || (va < v0 && vb < v0) || (va > v1 && vb > v1)) continue;
          const xa = r.x0 + ua / U, za = r.z0 + va / V, xb = r.x0 + ub / U, zb = r.z0 + vb / V, n = Math.ceil(Math.hypot(xb - xa, zb - za) / 3), rad = s[k].w / 2 + 2;
          for (let p = 0; p <= n; p++) mark(xa + (xb - xa) * p / n, za + (zb - za) * p / n, rad);
        }
      }
    }
    const d = e.data.bld, R = (this._u16 ||= new WeakMap()); let q = R.get(d.rec); if (!q) R.set(d.rec, (q = new Uint16Array(d.rec.buffer, d.rec.byteOffset, d.rec.byteLength >> 1)));
    const lo = (v, s) => Math.max(0, Math.floor(v / s)), hi = (v, s) => Math.min(63, Math.floor(v / s)), bu0 = u0 - 20 * U, bu1 = u1 + 20 * U, bv0 = v0 - 20 * V, bv1 = v1 + 20 * V;
    for (let bz = lo(v0, 1024); bz <= hi(v1, 1024); bz++) for (let bx = lo(u0, 1024); bx <= hi(u1, 1024); bx++) {
      const bk = bz * 64 + bx;
      for (let o = d.off[bk] * 6, end = d.off[bk + 1] * 6; o < end; o += 6) {
        const u = q[o], v = q[o + 1]; if (u < bu0 || u > bu1 || v < bv0 || v > bv1) continue;
        mark(r.x0 + u / U, r.z0 + v / V, Math.max(q[o + 2], q[o + 3]) / 20 + 2);
      }
    }
    return m;
  }
}

function fixUp(g) {
  const p = g.attributes.position.array, idx = g.index.array;
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
    const ny = (p[c + 2] - p[a + 2]) * (p[b] - p[a]) - (p[c] - p[a]) * (p[b + 2] - p[a + 2]);
    if (ny > 0) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
  }
}

async function fetchGz(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  const buf = new Uint8Array(await r.arrayBuffer());
  if (buf[0] !== 0x1f || buf[1] !== 0x8b) return buf;
  const ds = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(ds).arrayBuffer());
}
