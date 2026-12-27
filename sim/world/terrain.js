// Chunked quadtree terrain LOD with skirts + texture-splatting terrain material.
import * as THREE from 'three';
import { HALF, SIZE, FINE, COARSE, NC } from './gen.js';
import { extendStandard } from './shaderlib.js';
import { GLSL_FIELDS, WOOD_T, FARM_T0, FARM_T1 } from './fields.js';

const lin = (r, g, b) => `vec3(${[r, g, b].map((c) => Math.pow(c, 2.2).toFixed(4)).join(',')})`;

export const TERRAIN_FRAG_PARS = /* glsl */ `
uniform sampler2DArray uDiff;
#ifdef NORMALS
uniform sampler2DArray uNorm;
#endif
uniform vec3 uAvgInv[7];
uniform sampler2D uNoise;
uniform sampler2D uLand;
uniform sampler2D uGNorm;
uniform vec4 uTowns[10];
uniform float uTownBlk[10];
uniform int uTownN;
uniform float uTreeFar;
uniform vec3 uApts[8];
uniform int uAptN;
${GLSL_FIELDS}
float gBlend;
float tRough;
vec2 tNrm;
vec2 tGq;
vec3 tEmis;
const vec3 C_MEADOW = ${lin(0.31, 0.38, 0.17)};
const vec3 C_MEADOW_DRY = ${lin(0.43, 0.44, 0.28)};
const vec3 C_CANOPY = ${lin(0.19, 0.28, 0.11)};
const vec3 C_CONIFER = ${lin(0.12, 0.19, 0.10)};
const vec3 C_FFLOOR = ${lin(0.20, 0.21, 0.13)};
const vec3 C_ROCK = ${lin(0.45, 0.43, 0.40)};
const vec3 C_SNOW = ${lin(0.93, 0.95, 0.99)};
const vec3 C_SAND = ${lin(0.80, 0.73, 0.56)};
const vec3 C_URBAN = ${lin(0.47, 0.46, 0.44)};
const vec3 C_ROAD = ${lin(0.22, 0.22, 0.23)};
const vec3 C_HEDGE = ${lin(0.16, 0.24, 0.10)};
vec3 fieldColor(float t) {
  if (t < 1.0) return ${lin(0.31, 0.38, 0.18)};   // pasture
  if (t < 2.0) return ${lin(0.37, 0.43, 0.22)};   // pasture (lighter)
  if (t < 3.0) return ${lin(0.37, 0.30, 0.23)};   // ploughed
  if (t < 4.0) return ${lin(0.48, 0.42, 0.33)};   // harrowed / dry soil
  if (t < 5.0) return ${lin(0.63, 0.57, 0.39)};   // ripe cereal
  if (t < 6.0) return ${lin(0.58, 0.55, 0.43)};   // stubble
  if (t < 7.0) return ${lin(0.38, 0.46, 0.21)};   // young cereal
  if (t < 8.0) return ${lin(0.24, 0.32, 0.15)};   // maize / potatoes
  if (t < 9.0) return ${lin(0.46, 0.45, 0.29)};   // hay / fallow
  return ${lin(0.64, 0.61, 0.31)};                // rapeseed (rare)
}
vec3 tdiff(float layer, vec2 p, float scale) {
  vec3 a = texture(uDiff, vec3(p / scale, layer)).rgb;
#ifdef HQ
  vec3 b = texture(uDiff, vec3(rot2(0.73) * p / (scale * 2.37) + 0.5, layer)).rgb;
  a = mix(a, b, gBlend);
#endif
  return a * uAvgInv[int(layer)];
}
vec2 tnorm(float layer, vec2 p, float scale) {
#ifdef NORMALS
  vec2 a = texture(uNorm, vec3(p / scale, layer)).rg * 2.0 - 1.0;
  #ifdef HQ
  vec2 b = transpose(rot2(0.73)) * (texture(uNorm, vec3(rot2(0.73) * p / (scale * 2.37) + 0.5, layer)).rg * 2.0 - 1.0);
  a = mix(a, b, gBlend);
  #endif
  return vec2(a.x, -a.y);
#else
  return vec2(0.0);
#endif
}
`;

export const TERRAIN_COLOR = /* glsl */ `
vec3 Nw = normalize(vWNrm);
vec2 P = vWPos.xz;
float dist = length(vWPos - cameraPosition);
float hgt = vWPos.y;
// distant relief from the global normal map (coarse LODs have smooth vertex normals)
{
  vec2 gn = texture(uGNorm, (P + 40960.0) / 81920.0).rg * 2.0 - 1.0;
  tGq = gn;
  vec3 G = normalize(vec3(gn.x, sqrt(max(0.0, 1.0 - dot(gn, gn))), gn.y));
  Nw = normalize(mix(Nw, G, smoothstep(1500.0, 5000.0, dist) * 0.8));
}
float slope = 1.0 - Nw.y;
float pix = length(fwidth(P));
vec4 n0 = texture(uNoise, P / 9100.0);
vec4 n1 = texture(uNoise, rot2(0.7) * P / 2300.0);
vec4 n2 = mix(texture(uNoise, rot2(1.9) * P / 410.0), texture(uNoise, rot2(0.4) * P / 663.0 + 0.37), 0.4);
vec4 n3 = vec4(0.5), n4 = vec4(0.5);
if (dist < 14000.0) n3 = mix(vec4(0.5), mix(texture(uNoise, rot2(2.7) * P / 53.0), texture(uNoise, rot2(5.3) * P / 86.0 + 0.61), 0.5), 1.0 - smoothstep(10000.0, 14000.0, dist));
if (dist < 3000.0) n4 = mix(vec4(0.5), mix(texture(uNoise, rot2(4.1) * P / 11.0), texture(uNoise, rot2(1.3) * P / 17.8 + 0.13), 0.5), 1.0 - smoothstep(2000.0, 3000.0, dist));
// keep contrast of the averaged noise
n3 = clamp((n3 - 0.5) * 1.35 + 0.5, 0.0, 1.0);
n4 = clamp((n4 - 0.5) * 1.35 + 0.5, 0.0, 1.0);
vec4 lc = texture(uLand, (P + 40960.0) / 81920.0);
gBlend = smoothstep(0.3, 0.7, n2.a);
float near = 1.0 - smoothstep(250.0, 700.0, dist);
float mid = 1.0 - smoothstep(4000.0, 9000.0, dist);
tRough = 0.95; tNrm = vec2(0.0); tEmis = vec3(0.0);

// ---- meadow
vec3 grassT = mix(C_MEADOW, C_MEADOW_DRY, smoothstep(0.35, 0.8, lc.a + (n1.r - 0.5) * 0.5));
grassT *= 0.8 + 0.4 * n1.b;
grassT = mix(grassT, C_MEADOW_DRY * 0.9, smoothstep(0.55, 0.8, n2.r) * 0.55);
grassT = mix(grassT, C_HEDGE * 1.3, smoothstep(0.45, 0.95, n3.b) * 0.3);
grassT *= 0.85 + 0.3 * n2.a;
vec3 dGrass = vec3(1.0);
if (dist < 700.0) { dGrass = mix(vec3(1.0), tdiff(0.0, P, 4.5), near * 0.8); if (dist < 300.0) tNrm += tnorm(0.0, P, 4.5) * near * 0.6; }
vec3 dAer = vec3(1.0);
if (mid > 0.0) {
  // three incommensurate scales/rotations so the aerial texture never reads as a lattice
  vec3 a1 = texture(uDiff, vec3(rot2(0.5) * P / 47.0, 1.0)).rgb, a2 = texture(uDiff, vec3(rot2(2.1) * P / 113.0 + 0.3, 1.0)).rgb;
  vec3 a3 = texture(uDiff, vec3(rot2(4.0) * P / 29.0 + 0.7, 1.0)).rgb;
  float wb = smoothstep(0.25, 0.75, n2.b);
  vec3 ar = (a1 * (0.45 - 0.2 * wb) + a2 * (0.25 + 0.2 * wb) + a3 * 0.3) * uAvgInv[1];
  float al = dot(ar, vec3(0.3, 0.55, 0.15));
  al = 1.0 + (al - 1.0) * 1.6;
  dAer = mix(vec3(1.0), mix(vec3(al), ar, 0.15), mid * 0.75);
}
vec3 col = grassT * mix(dGrass, dAer, smoothstep(40.0, 400.0, dist)) * (0.9 + 0.2 * n3.g);
// near-field patchiness (clover, bare spots, longer grass) so meadows don't read as a flat carpet
col *= mix(1.0, 0.86 + 0.28 * n4.r, 1.0 - smoothstep(300.0, 1200.0, dist));
col = mix(col, col * vec3(1.12, 1.05, 0.8), smoothstep(0.6, 0.85, n4.g) * (1.0 - smoothstep(300.0, 1200.0, dist)) * 0.6);

// upland grass is darker / browner than lowland pasture
col *= mix(vec3(1.0), vec3(0.86, 0.85, 0.8), smoothstep(250.0, 800.0, hgt));
// rough grazing: scattered scrub / gorse / bracken patches on open unenclosed land
col = mix(col, C_HEDGE * (0.7 + 0.4 * n4.r), smoothstep(0.6, 0.7, n3.b * 0.6 + n2.a * 0.4) * 0.75);
col = mix(col, col * vec3(1.08, 1.0, 0.85), smoothstep(0.55, 0.7, n2.b * 0.5 + n3.r * 0.5) * 0.5);
// ---- farmland: warped Voronoi parcels (some split into strips), headlands, hedgerows, farm tracks
float aptOk = 1.0;
for (int i = 0; i < 8; i++) { if (i >= uAptN) break; aptOk *= smoothstep(uApts[i].z, uApts[i].z + 200.0, length(P - uApts[i].xy)); }
// enclosed pasture everywhere in the lowlands (not only on arable land)
float slopeG;
{
  vec2 gq = tGq;
  slopeG = 1.0 - sqrt(max(0.0, 1.0 - dot(gq, gq)));
}
float pastoral = 0.9 * aptOk * (1.0 - smoothstep(420.0, 620.0, hgt)) * (1.0 - smoothstep(0.05, 0.1, slopeG)) * smoothstep(2.0, 8.0, hgt) * (1.0 - smoothstep(0.2, 0.5, lc.g));
float farm = max(lc.b, pastoral);
float wood = 0.0;
float standH = n2.r;
if (farm > 0.01) {
  voroWide = dist < 2500.0;
  Field F = fieldAt(P);
  standH = hash12(F.cid + 9.7);
  float typ = floor(hash12(F.sub + 0.71) * 10.0);
  if (typ > 8.5 && hash12(F.sub + 2.2) > 0.3) typ = 0.0;
  // regional crop bias (whole districts lean to pasture or to arable)
  if (hash12(F.sub + 8.1) < (1.0 - lc.b) * 0.75 + max(n0.b - 0.62, 0.0) * 2.0) { float pt = hash12(F.sub + 4.4); typ = pt < 0.4 ? 0.0 : pt < 0.7 ? 1.0 : pt < 0.9 ? 8.0 : 6.0; }
  vec3 fc = fieldColor(typ) * (0.86 + 0.28 * hash12(F.sub + 1.3));
  float fl = dot(fc, vec3(0.3, 0.55, 0.15));
  fc = mix(vec3(fl), fc, 0.95);
  // soil moisture / growth variation inside the parcel (large blotches, low contrast)
  fc *= (0.86 + 0.28 * n2.b) * (0.86 + 0.28 * smoothstep(0.2, 0.8, n3.g));
  fc = mix(fc, fc * vec3(1.06, 1.02, 0.9), smoothstep(0.55, 0.75, n2.a) * 0.5);
  vec2 perp = vec2(-F.dir.y, F.dir.x);
  float along = dot(P - F.site, perp);
  bool crop = typ > 1.5 && typ != 8.0;
  float lay = (typ == 2.0 || typ == 3.0) ? 6.0 : (typ == 4.0 || typ == 5.0 || typ == 9.0) ? 1.0 : 0.0;
  if (dist < 1200.0) {
    vec3 dt = tdiff(lay, P, lay == 1.0 ? 12.0 : 6.0);
    float dl = dot(dt, vec3(0.3, 0.55, 0.15));
    fc *= mix(vec3(1.0), mix(vec3(dl), dt, 0.35), (1.0 - smoothstep(400.0, 1200.0, dist)) * (lay == 6.0 ? 0.45 : 0.8));
  }
  fc *= mix(1.0, dot(dAer, vec3(0.333)), 0.85);
  // patchy growth / soil moisture at 10-60 m (what makes a field read as a photo rather than paint)
  if (dist < 5000.0) {
    float pn = texture(uNoise, rot2(1.1) * P / 37.0 + hash22(F.sub)).g * 0.6 + texture(uNoise, rot2(2.3) * P / 13.0).a * 0.4;
    pn = smoothstep(0.28, 0.72, pn);
    fc *= mix(1.0, 0.8 + 0.4 * pn, (1.0 - smoothstep(1500.0, 5000.0, dist)) * (crop ? 0.7 : 1.0));
  }
  // mowing / harvest streaks along the working direction
  if ((typ == 8.0 || typ == 5.0) && pix < 5.0) {
    float streak = step(0.5, fract(F.s / 9.0)) * texture(uNoise, vec2(F.s / 31.0, along / 190.0)).r;
    fc *= mix(1.0, 0.92 + 0.14 * streak, 1.0 - smoothstep(2.0, 5.0, pix));
  }
  // crop rows / furrows
  float rw = 1.0 - smoothstep(0.08, 0.3, pix);
  float rows = sin(F.s * 6.2831 / (lay == 6.0 ? 1.4 : 0.75));
  fc *= 1.0 + (crop ? 0.12 : 0.0) * rows * rw;
  tNrm += F.dir * rows * rw * (crop ? 0.25 : 0.0); // rows catch the light
  // tramlines every 24 m (visible from altitude in arable fields)
  if (crop && lay != 6.0) {
    float tq = abs(fract(F.s / 24.0) - 0.5) * 24.0;
    float aa = max(pix, 0.3);
    float tl = clamp((0.9 - tq) / aa + 0.5, 0.0, 1.0) * min(1.0, 1.8 / aa);
    fc = mix(fc, fc * vec3(0.78, 0.76, 0.72), tl);
  }
  // headland (uncultivated border strip) and strip boundaries
  float be = min(F.edge, F.strip + 3.0);
  float hl = 1.0 - smoothstep(2.0, 6.0 + pix * 0.5, be);
  fc = mix(fc, mix(C_MEADOW, C_MEADOW_DRY, 0.4) * 0.92, hl * (crop ? 0.6 : 0.25));
  // farmstead yard
  if (F.cellH >= ${FARM_T0} && F.cellH < ${FARM_T1}) {
    float yd = length(P + fWarp(P, 1700.0, 55.0) - F.site);
    float yard = 1.0 - smoothstep(30.0, 38.0, yd + (n3.r - 0.5) * 12.0);
    fc = mix(fc, mix(${lin(0.42, 0.40, 0.36)}, ${lin(0.30, 0.38, 0.18)}, step(0.5, n3.a)) * (0.85 + 0.3 * n4.r), yard);
  }
  wood = F.cellH > ${WOOD_T} ? smoothstep(2.0, 6.0, F.edge) : 0.0;
  float aa = max(pix, 0.5);
  // hedgerows (with gaps)
  if (F.edgeH < 0.45) {
    float hw = (2.0 + 1.4 * n4.r) * step(0.28, n3.b);
    float cov = clamp((hw - F.edge) / aa + 0.5, 0.0, 1.0) * min(1.0, 4.0 * hw / aa);
    // from altitude a hedgerow with its trees reads as a dark line (crowns + their shadows)
    vec3 hc = C_HEDGE * (0.55 + 0.75 * n4.g) * (0.85 + 0.3 * n2.r) * mix(1.0, 0.55, smoothstep(1.0, 6.0, pix));
    fc = mix(fc, hc, cov);
    tNrm += (n4.xy - 0.5) * 1.4 * cov;
  } else if (F.edgeH < 0.58) {
    // farm track: two ruts with a grass strip in the middle
    float tw = 1.8;
    float cov = clamp((tw - F.edge) / aa + 0.5, 0.0, 1.0) * min(1.0, 2.0 * tw / aa);
    vec3 tc = ${lin(0.50, 0.46, 0.38)} * (0.85 + 0.3 * n4.b);
    tc = mix(tc, C_MEADOW * 0.9, (1.0 - smoothstep(0.25, 0.45, F.edge)) * rw);
    fc = mix(fc, tc, cov);
  }
  col = mix(col, fc, farm);
}

// ---- alpine meadows & scree
{
  float alp = smoothstep(750.0, 1150.0, hgt + (n1.b - 0.5) * 300.0 + (n3.g - 0.5) * 120.0);
  // alpine grassland: green-grey turf broken by scree and rock outcrops, not a uniform beige
  vec3 alpC = mix(${lin(0.33, 0.38, 0.22)}, ${lin(0.44, 0.44, 0.36)}, smoothstep(0.35, 0.75, n2.g + (n3.b - 0.5) * 0.4));
  alpC *= (0.75 + 0.5 * smoothstep(0.2, 0.8, n3.r * 0.6 + n4.g * 0.4)) * 0.85;
  col = mix(col, alpC * mix(vec3(1.0), dAer, 0.8), alp * 0.9);
}
// ---- forest (+ farmland woodlots)
// forest edge: the landcover texel is ~320 m, so the edge comes from noise; a narrow, pixel-width-aware ramp
// keeps it a crisp, ragged line from altitude instead of a soft blob (finer noise adds bays and tongues)
float foV = lc.r + (n2.r - 0.5) * 0.35 + (n3.r - 0.5) * 0.22 + (texture(uNoise, P / 170.0).r - 0.5) * 0.3 + (dist < 9000.0 ? (texture(uNoise, rot2(1.1) * P / 61.0).g - 0.5) * 0.09 * (1.0 - smoothstep(6000.0, 9000.0, dist)) : 0.0);
float foW = clamp(fwidth(foV) * 1.2, 0.006, 0.05);
float fo = smoothstep(0.51 - foW, 0.51 + foW, foV);
fo = max(fo, wood * farm);
if (fo > 0.001) {
  float clump = n3.g * 0.45 + n4.b * 0.55;
  vec3 can = mix(C_CANOPY, C_CONIFER, smoothstep(350.0, 900.0, hgt + (n1.a - 0.5) * 300.0));
  can *= (0.6 + 0.8 * clump) * (0.8 + 0.4 * n2.b) * (0.85 + 0.3 * n1.g);
  can = mix(can, can * vec3(1.2, 1.1, 0.85), smoothstep(0.55, 0.8, n2.g) * 0.5);
  if (dist < 6000.0) can *= mix(1.0, 0.8 + 0.4 * texture(uNoise, rot2(0.3) * P / 23.0).b, 1.0 - smoothstep(4000.0, 6000.0, dist));
  // stands of different age / species: distinct tones per parcel-sized patch
  can *= mix(vec3(0.78, 0.82, 0.86), vec3(1.15, 1.12, 1.0), standH);
  // stand mosaic where there are no parcels (uplands): deciduous / conifer / young plantation patches
  can *= mix(vec3(1.0), mix(vec3(0.72, 0.78, 0.8), vec3(1.25, 1.2, 1.0), smoothstep(0.35, 0.65, n2.b)), 1.0 - farm);
  // clearings and thin canopy
  can = mix(can, C_MEADOW_DRY * 0.7, smoothstep(0.7, 0.8, n3.a * 0.7 + n2.g * 0.3) * 0.6);
  // individual crowns: cellular domes, lit by the sun via the normal
#ifdef HQ
  float cf = 1.0 - smoothstep(1.2, 5.0, pix);
#else
  float cf = 0.0;
#endif
  if (cf > 0.0) {
    vec2 x = P / 6.5, cn = floor(x), cfr = x - cn, mr = vec2(0.0);
    float md = 8.0;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 r = g + hash22(cn + g) - cfr;
      float d = dot(r, r);
      if (d < md) { md = d; mr = r; }
    }
    float dome = 1.0 - smoothstep(0.15, 0.75, md);
    can *= mix(1.0, 0.45 + 0.75 * dome, cf);
    tNrm -= mr * 1.6 * cf * fo;
  }
  vec3 floorC = mix(C_FFLOOR, C_CANOPY * 0.75, 0.45) * (dist < 600.0 ? tdiff(2.0, P, 4.0) : vec3(1.0)) * (0.8 + 0.4 * n4.a);
  float farF = smoothstep(uTreeFar * 0.55, uTreeFar * 0.95, dist);
  // forest edge: slightly darker fringe (shadowed undergrowth)
  can *= mix(0.8, 1.0, smoothstep(0.3, 0.8, fo));
  col = mix(col, mix(floorC, can, farF), fo);
  tNrm += (n4.xy - 0.5) * 1.2 * fo * farF;
}

// ---- country lanes (coarse Voronoi network), kept off airports and steep ground
#ifdef HQ
if (hgt > 1.2 && hgt < 700.0 && dist < 16000.0) {
  float ok = (1.0 - smoothstep(0.22, 0.4, slope)) * (1.0 - smoothstep(11000.0, 16000.0, dist));
  ok *= aptOk;
  if (ok > 0.0) {
    voroWide = dist < 2500.0;
    float ld = laneDist(P);
    float aa = max(pix, 0.4);
    float lw = 2.7;
    float lm = clamp((lw - ld) / aa + 0.5, 0.0, 1.0) * min(1.0, 2.0 * lw / aa) * ok;
    float verge = clamp((lw + 1.6 - ld) / aa + 0.5, 0.0, 1.0) * ok * (1.0 - lm);
    col = mix(col, col * 0.8 + vec3(0.01, 0.008, 0.004), verge * 0.6);
    vec3 lc2 = ${lin(0.27, 0.27, 0.27)} * (0.85 + 0.3 * n4.r);
    col = mix(col, lc2, lm);
    tRough = mix(tRough, 0.8, lm);
    tNrm *= 1.0 - lm;
  }
}
#endif

// ---- towns
float ub = smoothstep(0.3, 0.65, lc.g + (n2.g - 0.5) * 0.3);
if (ub > 0.001) {
  float road = 0.0, glow = 0.0, core = 0.0;
  for (int i = 0; i < 10; i++) {
    if (i >= uTownN) break;
    vec4 t = uTowns[i];
    vec2 d = P - t.xy;
    float rr = length(d);
    if (rr > t.z * 1.2) continue;
    vec2 lq = rot2(t.w) * d;
    float blk = uTownBlk[i];
    vec2 g = abs(fract(lq / blk + 0.5) - 0.5) * blk;
    float rd = min(g.x, g.y);
    float inside = 1.0 - smoothstep(t.z * 0.95, t.z * 1.15, rr);
    core = max(core, (1.0 - smoothstep(0.1, 0.55, rr / t.z)) * smoothstep(1000.0, 2000.0, t.z) + (1.0 - smoothstep(0.05, 0.25, rr / t.z)) * 0.6);
    float hw = clamp(blk * 0.034, 2.4, 4.0);
    float aa = max(pix, 0.4);
    road = max(road, clamp((hw - rd) / aa + 0.5, 0.0, 1.0) * min(1.0, 2.0 * hw / aa) * inside);
    // street lights: spots every 32 m along the streets
    vec2 al = abs(fract(lq / 32.0 + 0.5) - 0.5) * 32.0;
    float spot = (g.x < g.y ? al.y : al.x);
    float pw = mix(40.0, 14.0, smoothstep(600.0, 3000.0, dist));
    glow += exp(-spot * spot / pw) * (1.0 - smoothstep(2.0, 9.0, rd)) * inside * mix(0.25, 1.0, smoothstep(400.0, 2500.0, dist));
  }
  // lots: paved yards / car parks in the centre, gardens with lawns and shrubs in the suburbs
  vec2 lot = floor(P / 22.0);
  vec3 paved = C_URBAN * (dist < 1500.0 ? tdiff(6.0, P, 9.0) : vec3(1.0)) * (0.8 + 0.4 * n3.r);
  vec3 garden = mix(C_MEADOW * 1.05, C_HEDGE * 0.9, smoothstep(0.45, 0.8, n4.g)) * (0.8 + 0.4 * n4.r);
  float pv = step(mix(0.93, 0.3, core), hash12(lot));
  vec3 uc = mix(garden, paved, pv);
  col = mix(col, mix(uc, C_ROAD * (0.9 + 0.2 * n4.r), road), ub);
  tRough = mix(tRough, 0.85, ub * road);
  tEmis += vec3(1.0, 0.55, 0.22) * glow * ub * uNight * 1.6;
}

// ---- mountain relief: erosion ridges and gullies down the fall line (the global normal map is ~320 m/texel,
// so distant ranges read as smooth domes without this)
float mtn = smoothstep(300.0, 750.0, hgt) * smoothstep(0.05, 0.18, slope);
float gR = 0.5;
if (mtn > 0.001) {
  // ridged noise in world space (stable on curved slopes): sharp crests and V-shaped valleys
  #define RIDGE(q) ((1.0 - abs(texture(uNoise, (q) / 540.0).g * 2.0 - 1.0)) * 0.6 + (1.0 - abs(texture(uNoise, rot2(0.9) * (q) / 230.0 + 0.4).b * 2.0 - 1.0)) * 0.4)
  float r0 = RIDGE(P), rx = RIDGE(P + vec2(30.0, 0.0)), rz = RIDGE(P + vec2(0.0, 30.0));
  tNrm -= vec2(rx - r0, rz - r0) * (70.0 / 30.0) * mtn;
  gR = r0;
  col *= 1.0 + (r0 - 0.55) * 0.3 * mtn;
}
// ---- rock (slope / altitude)
float altK = smoothstep(500.0, 1100.0, hgt);
float rk = smoothstep(mix(0.30, 0.12, altK), mix(0.48, 0.32, altK), slope + (n2.g - 0.5) * 0.22 + (n3.a - 0.5) * 0.1);
rk = max(rk, smoothstep(1650.0, 1950.0, hgt + n1.r * 250.0) * 0.85);
rk *= smoothstep(-2.0, 2.0, hgt + 4.0);
if (rk > 0.001) {
  vec3 rc = vec3(1.0);
  if (dist < 3500.0) {
    vec3 bw = pow(abs(Nw), vec3(4.0)); bw /= dot(bw, vec3(1.0));
    rc = (texture(uDiff, vec3(vWPos.zy / 23.0, 3.0)).rgb * bw.x + texture(uDiff, vec3(rot2(0.6) * P / 23.0, 3.0)).rgb * bw.y + texture(uDiff, vec3(vWPos.xy / 23.0, 3.0)).rgb * bw.z) * uAvgInv[3];
    rc = mix(rc, vec3(dot(rc, vec3(0.333))), 0.3) * (0.8 + 0.4 * n3.a);
    rc = mix(vec3(1.0), rc, 1.0 - smoothstep(1500.0, 3500.0, dist));
  }
  float strata = texture(uNoise, vec2(hgt / 55.0, P.x / 4000.0 + P.y / 5000.0)).r;
  // erosion gullies: noise stretched down the fall line
  vec2 fl = normalize(Nw.xz + 1e-4);
  float gully = texture(uNoise, vec2(dot(P, vec2(-fl.y, fl.x)) / 61.0, hgt / 330.0)).g;
  vec3 rockC = C_ROCK * (0.7 + 0.5 * n1.a) * (0.82 + 0.36 * strata) * (0.7 + 0.5 * gully) * rc * mix(vec3(1.0), vec3(1.08, 0.97, 0.86), n0.g);
  rockC = mix(rockC, rockC * vec3(0.8, 0.85, 0.75), smoothstep(0.6, 0.8, n2.r) * 0.5);
  col = mix(col, rockC, rk);
  tNrm += (n4.zw - 0.5) * 1.2 * rk;
  if (dist < 300.0) tNrm += tnorm(3.0, P, 17.0) * rk;
}

// ---- snow
float sn = smoothstep(1280.0, 1400.0, hgt + (n1.g - 0.5) * 420.0 + (n2.b - 0.5) * 120.0 + (0.5 - gR) * 260.0 * mtn) * (1.0 - smoothstep(0.48, 0.72, slope + (n3.b - 0.5) * 0.25));
if (sn > 0.001) {
  vec3 sc = C_SNOW * (dist < 2000.0 ? mix(vec3(1.0), tdiff(5.0, P, 8.0), 0.6) : vec3(1.0)) * (0.92 + 0.08 * n3.r);
  col = mix(col, sc, sn);
  tRough = mix(tRough, 0.6, sn);
  tNrm *= 1.0 - 0.7 * sn;
}

// ---- beaches & sea bed
float bs = (1.0 - smoothstep(1.4, 3.2 + n2.r * 3.0, hgt)) * (1.0 - smoothstep(0.22, 0.42, slope)) ;
if (bs > 0.001) {
  vec3 sd = C_SAND * (dist < 1500.0 ? tdiff(4.0, P, 6.0) : vec3(1.0)) * (0.9 + 0.2 * n3.r);
  float wet = 1.0 - smoothstep(0.0, 0.7, hgt);
  sd *= 1.0 - 0.35 * wet;
  col = mix(col, sd, bs);
  tRough = mix(tRough, 0.45, bs * wet);
  if (dist < 300.0) tNrm += tnorm(4.0, P, 6.0) * bs * 0.5;
}
if (hgt < 0.0) col *= mix(0.9, 0.35, smoothstep(0.0, -30.0, hgt));
diffuseColor.rgb = col;
`;

export const TERRAIN_NORMAL = /* glsl */ `
{
  vec3 Nw2 = Nw; // terrain colour ran first (map_fragment): same blended normal
  vec3 pw = normalize(Nw2 + vec3(tNrm.x, 0.0, tNrm.y) * 0.5);
  normal = normalize((viewMatrix * vec4(pw, 0.0)).xyz);
}
`;

export function createTerrainMaterial(tex, opts) {
  const { quality } = opts;
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
  mat.defines = mat.defines || {};
  if (quality !== 'low') mat.defines.HQ = '';
  if (tex.norm) mat.defines.NORMALS = '';
  const avgInv = tex.avg.map((c) => new THREE.Vector3(1 / Math.max(c.r, 0.01), 1 / Math.max(c.g, 0.01), 1 / Math.max(c.b, 0.01)));
  const uniforms = {
    uDiff: { value: tex.diff },
    uNorm: { value: tex.norm },
    uAvgInv: { value: avgInv },
    uLand: { value: opts.landTex },
    uGNorm: { value: opts.gnormTex },
    uTowns: { value: opts.towns.map((t) => new THREE.Vector4(t.x, t.z, t.r, t.angle)).concat(Array(10).fill(0).map(() => new THREE.Vector4())).slice(0, 10) },
    uTownBlk: { value: opts.towns.map((t) => t.block).concat(Array(10).fill(100)).slice(0, 10) },
    uTownN: { value: Math.min(opts.towns.length, 10) },
    uTreeFar: { value: opts.treeFar },
    uApts: { value: opts.airports.map((a) => new THREE.Vector3(a.x, a.z, a._radius)).concat(Array(8).fill(0).map(() => new THREE.Vector3(0, 0, -1e5))).slice(0, 8) },
    uAptN: { value: Math.min(opts.airports.length, 8) },
  };
  extendStandard(mat, {
    uniforms,
    fragPars: TERRAIN_FRAG_PARS,
    color: TERRAIN_COLOR,
    rough: 'roughnessFactor = tRough;',
    normal: TERRAIN_NORMAL,
    emissive: 'totalEmissiveRadiance += tEmis;',
    key: 'terrain-' + quality,
  });
  mat.userData.uniforms = uniforms;
  return mat;
}

// ---------------------------------------------------------------------------------------------
// Quadtree LOD
export class TerrainLOD {
  constructor(gen, material, parent, quality, gfx = {}) {
    this.gen = gen;
    this.material = material;
    this.group = new THREE.Group();
    this.group.name = 'terrain';
    parent.add(this.group);
    this.N = gfx.terrainN || (quality === 'low' ? 32 : 64);
    this.leafSize = this.N * FINE;
    this.maxLevel = Math.round(Math.log2(SIZE / this.leafSize));
    // terrain casts only into the far shadow cascade (mountain / ridge shadows at distance); in the crisp near box
    // the low-sun self-shadowing would just add acne. The depth shader culls itself for small (near) shadow cameras.
    this.castFar = quality !== 'low';
    if (this.castFar) {
      this.depthMat = new THREE.MeshDepthMaterial();
      this.depthMat.onBeforeCompile = (sh) => {
        sh.vertexShader = sh.vertexShader.replace(/}\s*$/, '  if ( projectionMatrix[ 0 ][ 0 ] > 0.0035 ) gl_Position = vec4( 0.0, 0.0, -2.0, 1.0 );\n}');
      };
      this.depthMat.customProgramCacheKey = () => 'terrain-far-depth';
    }
    this.K = gfx.terrainK || (quality === 'high' ? 2.4 : quality === 'medium' ? 2.0 : 1.5);
    this.budgetMs = quality === 'low' ? 30 : 6;
    this.jobs = new Map(); // chunks being built across frames
    this.cache = new Map(); // key -> { mesh, used }
    this.maxCache = quality === 'low' ? 220 : 420;
    this.frame = 0;
    this.shown = new Set();
    this.index = this._buildIndex(this.N);
    this._buildMinMax();
    this.pending = [];
  }

  _buildIndex(N) {
    const V = N + 1, idx = [];
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const a = i * V + j, b = a + 1, c = a + V, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    // skirts: ring vertices start at V*V, order: top edge (i=0) j=0..N, bottom edge, left edge, right edge
    const s = V * V;
    const top = (j) => s + j, bot = (j) => s + V + j, left = (i) => s + 2 * V + i, right = (i) => s + 3 * V + i;
    for (let j = 0; j < N; j++) {
      // top edge (z min), visible from outside (north)
      idx.push(j, j + 1, top(j), j + 1, top(j + 1), top(j));
      const a = N * V + j;
      idx.push(a, bot(j), a + 1, a + 1, bot(j), bot(j + 1));
    }
    for (let i = 0; i < N; i++) {
      const a = i * V, c = (i + 1) * V;
      idx.push(a, left(i), c, c, left(i), left(i + 1));
      const b = i * V + N, d = (i + 1) * V + N;
      idx.push(b, d, right(i), d, right(i + 1), right(i));
    }
    return new THREE.BufferAttribute(new Uint32Array(idx), 1);
  }

  // max/min height pyramid over the coarse grid for LOD distance tests
  _buildMinMax() {
    const F = this.gen.F;
    this.levels = [];
    // level array for chunk grid at each LOD level: size 2^L x 2^L
    for (let L = 0; L <= this.maxLevel; L++) {
      const n = 1 << L, cells = SIZE / n / COARSE;
      const mn = new Float32Array(n * n), mx = new Float32Array(n * n);
      if (cells >= 1) {
        for (let iz = 0; iz < n; iz++) for (let ix = 0; ix < n; ix++) {
          let a = Infinity, b = -Infinity;
          const st = Math.max(1, Math.floor(cells / 16));
          for (let i = iz * cells; i <= (iz + 1) * cells; i += st) for (let j = ix * cells; j <= (ix + 1) * cells; j += st) {
            const h = F[i * NC + j];
            if (h < a) a = h; if (h > b) b = h;
          }
          mn[iz * n + ix] = a; mx[iz * n + ix] = b;
        }
      }
      this.levels.push({ mn, mx });
    }
  }

  _nodeDist(L, ix, iz, p) {
    const size = SIZE / (1 << L);
    const x0 = -HALF + ix * size, z0 = -HALF + iz * size;
    const dx = Math.max(x0 - p.x, 0, p.x - (x0 + size));
    const dz = Math.max(z0 - p.z, 0, p.z - (z0 + size));
    const lv = this.levels[L], k = iz * (1 << L) + ix;
    const ymin = Math.max(lv.mn[k], 0) - 20, ymax = lv.mx[k] + 20;
    const dy = Math.max(ymin - p.y, 0, p.y - ymax);
    return Math.hypot(dx, dy, dz);
  }

  _select(L, ix, iz, cam, focus, out) {
    const size = SIZE / (1 << L);
    const d = Math.min(this._nodeDist(L, ix, iz, cam), this._nodeDist(L, ix, iz, focus));
    if (L < this.maxLevel && d < size * this.K) {
      for (let c = 0; c < 4; c++) this._select(L + 1, ix * 2 + (c & 1), iz * 2 + (c >> 1), cam, focus, out);
    } else out.push({ L, ix, iz, d, key: L * 1e8 + iz * 1e4 + ix });
  }

  _build(L, ix, iz) { const it = this._buildIter(L, ix, iz); let v; do v = it.next(); while (!v.done); return v.value; }

  // chunk build, resumable row by row (a 129x129 chunk near the ground costs tens of ms of height sampling: done in
  // one go it blew the frame budget and showed as 50-600 ms hitches on descent)
  *_buildIter(L, ix, iz) {
    const N = this.N, V = N + 1, size = SIZE / (1 << L), s = size / N;
    const x0 = -HALF + ix * size, z0 = -HALF + iz * size;
    const gen = this.gen, F = gen.F;
    // height grid with 1-sample border for normals
    const W = V + 2, hg = new Float32Array(W * W);
    const onCoarse = s >= COARSE && s % COARSE === 0;
    const stepC = s / COARSE, j0 = (x0 + HALF) / COARSE, i0 = (z0 + HALF) / COARSE;
    for (let i = -1; i <= V; i++) for (let j = -1; j <= V; j++) {
      let h;
      if (onCoarse) {
        const ci = Math.min(Math.max(i0 + i * stepC, 0), NC - 1), cj = Math.min(Math.max(j0 + j * stepC, 0), NC - 1);
        h = F[ci * NC + cj];
      } else h = gen.height(x0 + j * s, z0 + i * s);
      hg[(i + 1) * W + (j + 1)] = h;
      if (j === V && !onCoarse) yield 0;
    }
    const nv = V * V + 4 * V;
    const pos = new Float32Array(nv * 3), nrm = new Int8Array(nv * 3);
    let ymin = Infinity, ymax = -Infinity;
    for (let i = 0; i < V; i++) for (let j = 0; j < V; j++) {
      const k = i * V + j, h = hg[(i + 1) * W + (j + 1)];
      pos[k * 3] = j * s; pos[k * 3 + 1] = h; pos[k * 3 + 2] = i * s;
      if (h < ymin) ymin = h; if (h > ymax) ymax = h;
      const hl = hg[(i + 1) * W + j], hr = hg[(i + 1) * W + j + 2], hu = hg[i * W + j + 1], hd = hg[(i + 2) * W + j + 1];
      let nx = hl - hr, ny = 2 * s, nz = hu - hd;
      const il = 127 / Math.hypot(nx, ny, nz);
      nrm[k * 3] = nx * il; nrm[k * 3 + 1] = ny * il; nrm[k * 3 + 2] = nz * il;
    }
    const skirt = s * 0.5 + 4;
    const ring = (r, srcK) => {
      const k = V * V + r;
      pos[k * 3] = pos[srcK * 3]; pos[k * 3 + 1] = pos[srcK * 3 + 1] - skirt; pos[k * 3 + 2] = pos[srcK * 3 + 2];
      nrm[k * 3] = nrm[srcK * 3]; nrm[k * 3 + 1] = nrm[srcK * 3 + 1]; nrm[k * 3 + 2] = nrm[srcK * 3 + 2];
    };
    for (let j = 0; j < V; j++) { ring(j, j); ring(V + j, N * V + j); }
    for (let i = 0; i < V; i++) { ring(2 * V + i, i * V); ring(3 * V + i, i * V + N); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3, true));
    g.setIndex(this.index);
    g.boundingBox = new THREE.Box3(new THREE.Vector3(0, ymin - skirt, 0), new THREE.Vector3(size, ymax, size));
    g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere());
    const m = new THREE.Mesh(g, this.material);
    m.position.set(x0, 0, z0);
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    m.receiveShadow = true;
    m.renderOrder = 0.5; // after aircraft, buildings and trees (see earth/terrain.js)
    m.castShadow = this.castFar;
    if (this.castFar) m.customDepthMaterial = this.depthMat;
    m.visible = false;
    m.layers.enable(5); // far shadow cascade layer (World.sunFar)
    this.group.add(m);
    return m;
  }

  // isAncestor(a, b): a covers b
  static covers(a, b) {
    if (a.L > b.L) return false;
    const sh = b.L - a.L;
    return (b.ix >> sh) === a.ix && (b.iz >> sh) === a.iz;
  }

  update(cam, focus, forceAll = false) {
    this.frame++;
    const want = [];
    this._select(0, 0, 0, cam, focus, want);
    want.sort((a, b) => a.d - b.d);
    const t0 = performance.now();
    const missing = [];
    for (const n of want) {
      let e = this.cache.get(n.key);
      if (!e && forceAll) {
        e = { mesh: this._build(n.L, n.ix, n.iz), node: n, used: 0 };
        this.cache.set(n.key, e);
      } else if (!e && performance.now() - t0 < this.budgetMs) {
        let job = this.jobs.get(n.key);
        if (!job) this.jobs.set(n.key, (job = this._buildIter(n.L, n.ix, n.iz)));
        let v;
        do v = job.next(); while (!v.done && performance.now() - t0 < this.budgetMs);
        if (v.done) {
          this.jobs.delete(n.key);
          e = { mesh: v.value, node: n, used: 0 };
          this.cache.set(n.key, e);
        }
      }
      if (e) e.used = this.frame;
      else missing.push(n);
    }
    if (this.jobs.size > 24) { const wk = new Set(want.map((n) => n.key)); for (const k of this.jobs.keys()) if (!wk.has(k)) this.jobs.delete(k); }
    const show = new Set();
    for (const n of want) { const e = this.cache.get(n.key); if (e) show.add(e); }
    if (missing.length) {
      // keep previously shown nodes that overlap missing areas
      for (const e of this.shown) {
        for (const m of missing) {
          if (TerrainLOD.covers(e.node, m) || TerrainLOD.covers(m, e.node)) { show.add(e); e.used = this.frame; break; }
        }
      }
    }
    for (const e of this.shown) if (!show.has(e)) e.mesh.visible = false;
    for (const e of show) e.mesh.visible = true;
    this.shown = show;
    // evict
    if (this.cache.size > this.maxCache) {
      const arr = [...this.cache.entries()].filter(([, e]) => e.used !== this.frame).sort((a, b) => a[1].used - b[1].used);
      for (let i = 0; i < arr.length && this.cache.size > this.maxCache * 0.85; i++) {
        const [k, e] = arr[i];
        this.group.remove(e.mesh);
        e.mesh.geometry.dispose();
        this.cache.delete(k);
      }
    }
    return missing.length;
  }
}
