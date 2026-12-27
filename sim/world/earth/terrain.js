// Earth terrain: the island terrain shader (sim/world/terrain.js) re-targeted to real land cover, plus a quadtree
// LOD per 1°x1° tile whose finest level uses the tile's elevation samples 1:1 (so physics == drawn mesh).
import * as THREE from 'three';
import { extendStandard } from '../shaderlib.js';
import { SEA, GLSL_SEA } from '../sea.js';
import { TERRAIN_FRAG_PARS, TERRAIN_COLOR, TERRAIN_NORMAL } from '../terrain.js';
import { PHOTO_PARS } from './photo.js';
import { AERIAL_PARS } from './aerial.js';
import { AG_PARS, AG_APPLY } from './aptgen.js';

function patch(src, pairs) {
  for (const [a, b] of pairs) {
    if (typeof a === 'string') { if (!src.includes(a)) throw new Error('earth terrain shader patch: missing ' + a.slice(0, 60)); src = src.split(a).join(b); }
    else { if (!a.test(src)) throw new Error('earth terrain shader patch: missing ' + a); src = src.replace(a, b); }
  }
  return src;
}

const EARTH_PARS = /* glsl */ `
uniform vec4 uTile;          // world rect of this 1° tile: x0, z0, w, h
uniform sampler2D uLandW;    // r: water fraction, gb: relief normal x/z, a: 0 below a bridge over water (tiles.js buildNormalTex)
uniform float uDemOn;        // gb valid
float lw = 0.0;
vec2 eLq = vec2(0.0);
float eAng = 0.0;
float eSite = 0.0;           // building site in the 2017 photo (aptgen.js agGround)
`;

// procedural streets for built-up land cover (real street geometry = OSM, phase 2)
const EARTH_TOWNS = /* glsl */ `
  {
    vec2 Pw = P + fWarp(P, 3100.0, 700.0);
    vec2 dc = floor(Pw / 2300.0);
    float ang = hash12(dc + 3.7) * 1.5708;
    vec2 lq = rot2(ang) * (P - (dc + 0.5) * 2300.0);
    eLq = lq; eAng = ang;
    float blk = mix(65.0, 125.0, hash12(dc + 1.9));
    vec2 g = abs(fract(lq / blk + 0.5) - 0.5) * blk;
    float rd = min(g.x, g.y);
    vec2 db = abs(fract(Pw / 2300.0 + 0.5) - 0.5) * 2300.0;
    float ad = min(db.x, db.y);
    core = smoothstep(0.72, 0.97, lc.g + (n1.r - 0.5) * 0.2);
    float hw = clamp(blk * 0.034, 2.4, 4.0);
    float aa = max(pix, 0.4);
    road = clamp((hw - rd) / aa + 0.5, 0.0, 1.0) * min(1.0, 2.0 * hw / aa);
    road = max(road, clamp((6.0 - ad) / aa + 0.5, 0.0, 1.0) * min(1.0, 12.0 / aa) * step(0.35, hash12(floor(Pw / 1150.0) + 0.3)));
    // from altitude streets are mostly hidden by trees, buildings and their shadows: fade the painted grid
    road *= 1.0 - 0.65 * smoothstep(0.7, 3.0, pix);
    vec2 al = abs(fract(lq / 32.0 + 0.5) - 0.5) * 32.0;
    float spot = (g.x < g.y ? al.y : al.x);
    float pw = mix(40.0, 14.0, smoothstep(600.0, 3000.0, dist));
    glow += exp(-spot * spot / pw) * (1.0 - smoothstep(2.0, 9.0, rd)) * mix(0.25, 1.0, smoothstep(400.0, 2500.0, dist));
    glow += exp(-ad * ad / 30.0) * 0.8 * mix(0.25, 1.0, smoothstep(400.0, 2500.0, dist));
  }
`;

const lin = (r, g, b) => `vec3(${[r, g, b].map((c) => Math.pow(c, 2.2).toFixed(4)).join(',')})`;
const EARTH_LOTS = /* glsl */ `
  float pv = step(mix(0.93, 0.3, core), hash12(lot));
  vec3 uc = mix(garden, paved, pv);
  {
    float dens = smoothstep(0.35, 0.95, lc.g + (n2.g - 0.5) * 0.25);
    float pb = mix(0.25, 0.92, dens);
    float rh = hash12(lot + 5.1);
    vec2 lf = fract(eLq / 22.0) * 22.0;
    float m = mix(4.5, 1.5, dens) + hash12(lot + 2.3) * 2.0;
    float inB = step(m, lf.x) * step(lf.x, 22.0 - m) * step(m, lf.y) * step(lf.y, 22.0 - m);
    vec3 roof = rh < 0.3 ? ${lin(0.50, 0.34, 0.28)} : rh < 0.55 ? ${lin(0.52, 0.51, 0.50)} : rh < 0.8 ? ${lin(0.70, 0.68, 0.64)} : ${lin(0.36, 0.35, 0.36)};
    roof *= (0.85 + 0.3 * hash12(lot + 7.7)) * (lf.x < 11.0 ? 0.84 : 1.0); // gable: one roof half in shade
    // shadow cast on the lot beside the building (sun-away side), from the building height (taller in the core)
    vec2 sd = rot2(eAng) * normalize(uSunDir.xz + 1e-4);
    float bh = mix(6.0, 24.0, dens * hash12(lot + 3.3));
    vec2 sp = lf + sd * min(bh / max(uSunDir.y, 0.25), 9.0);
    float inS = step(m, sp.x) * step(sp.x, 22.0 - m) * step(m, sp.y) * step(sp.y, 22.0 - m) * (1.0 - inB);
    float isB = step(rh, pb);
    vec3 near = mix(uc, roof, inB * isB);
    near *= 1.0 - 0.55 * inS * isB;
    // from altitude (lots below a few pixels) the same mix as an average tone
    vec3 avgRoof = mix(${lin(0.50, 0.44, 0.40)}, ${lin(0.52, 0.52, 0.52)}, smoothstep(0.3, 0.7, n2.r));
    vec3 far = mix(mix(garden, paved, 0.5), avgRoof, pb * 0.75) * (0.7 + 0.5 * n3.r) * (0.85 + 0.3 * n4.g) * (1.0 - 0.3 * pb);
    uc = mix(near, far, smoothstep(0.6, 2.4, pix));
    tRough = mix(tRough, 0.7, inB * isB);
  }
`;

const EARTH_WATER = /* glsl */ `
// ---- photo base layer (Sentinel-2 cloudless): the satellite colour, with the procedural micro detail as a
// luminance modulation up close so low flying does not look blurry
if (uPhOn > 0.5) {
  vec3 ph = photoAt(tuv);
  float nearD = 1.0 - smoothstep(500.0, 2500.0, dist);
  vec3 det = mix(vec3(1.0), dGrass * (0.86 + 0.28 * n4.r) * (0.92 + 0.16 * n3.g), nearD * 0.7);
  float dl = dot(det, vec3(0.3, 0.55, 0.15));
  col = ph * mix(vec3(dl), det, 0.25);
#ifdef AE_LV
  // close-up aerial photo (aerial.js), matched to the mean brightness of the base layer; fine noise only right at the ground
  if (uAeRef.w > 0.0) {
    vec4 ae = aerialAt(P);
    vec3 ac = pow(ae.rgb, vec3(2.2)) * 1.08;
    float al = dot(ac, vec3(0.2126, 0.7152, 0.0722));
    ac = mix(vec3(al), ac, 0.92);
    ac *= mix(1.0, 0.8 + 0.4 * n4.r, 1.0 - smoothstep(20.0, 160.0, dist));
    col = mix(col, ac, ae.a);
  }
#endif
}

// ---- inland water (lakes / reservoirs above sea level; the sea is the water plane at 0 m)
{
  float lk = smoothstep(0.42, 0.58, lw + (n3.r - 0.5) * 0.08) * step(0.8, hgt);
  if (lk > 0.001) {
    vec3 wc = ${'vec3(0.012, 0.035, 0.05)'} * (0.85 + 0.3 * n2.b);
    col = mix(col, wc, lk);
    tRough = mix(tRough, 0.06, lk);
    tNrm = mix(tNrm, (vec2(texture(uNoise, P / 37.0 + uTime * 0.01).r, texture(uNoise, rot2(1.3) * P / 23.0 - uTime * 0.013).g) - 0.5) * 0.12, lk);
  }
}
// ---- detailed airports: generated aerodrome grounds instead of the photo / ponds (sim/world/earth/aptgen.js)
${AG_APPLY}
diffuseColor.rgb = col;
`;

// Tiles with satellite imagery (all of them today): the photo is the ground colour, so the procedural land cover above (fields,
// lanes, towns, forest crowns...) is not computed at all. What 10 m pixels cannot show is added on top of it close up: grass,
// stones and bare soil, rock faces, single shrubs with their shadows, paving under the 3D buildings. Sea, lakes and rivers are
// drawn here too, with the waves of sea.js: the mesh is lifted to sea level there, so shore and water are one surface.
// (16 texture units, the limit: with the aerial photo the ground normal maps have to go.)
const PHOTO_ONLY_PARS = /* glsl */ `
uniform sampler2DArray uDiff; uniform vec3 uAvgInv[7]; uniform sampler2D uNoise; uniform sampler2D uLand; uniform float uBuiltR;
#if defined( NORMALS ) && ! defined( AE_LV )
#define GROUND_NRM
uniform sampler2DArray uNorm;
#endif
varying float vSeaD; // how far the sea floor lies below sea level (a measure of the distance to the shore)
varying float vSeaB; // 1 at the points of the mesh in the sea and up to two points inland, 0 beyond
float tRough; vec2 tNrm; vec3 tEmis;
vec3 eSea = vec3(0.0); float eSeaK = 0.0; // water colour and its share of the pixel, mixed in before the haze
float eShade = 1.0;      // sunlight left by the painted shrubs
${GLSL_SEA}
// Shrubs and single trees on open ground, far too many for meshes: round bodies met by a ray from the surface point (nearest of
// four cells). Toward the eye = the shrub that is seen there, toward the sun = the one that shades it. x: share hit, yzw: normal;
// hit: place on the shrub (m from its middle), depth inside its outline (0 .. 1)
vec4 scrub(vec2 P, vec3 d, vec3 g, float dens, float soft, out float kind, out vec4 hit) {
  const float S = 5.2;
  vec2 sh = d.xz / max(d.y, 0.05) * 1.1, id0 = floor((P + sh * min(1.0, 3.6 / max(length(sh), 1e-3))) / S - 0.5);
  vec4 best = vec4(0.0); float bt = 0.0; kind = 0.0; hit = vec4(0.0);
  for (int i = 0; i < 4; i++) {
    vec2 id = id0 + vec2(float(i & 1), float(i >> 1));
    float q = hash12(id + 7.3) / dens;
    if (q > 1.0) continue;
    vec2 h = hash22(id + 31.7);
    float r = 0.7 + 1.5 * (1.0 - q) * (1.0 - q);
    vec2 e = (id + 0.5 + (h - 0.5) * (1.0 - 1.6 * r / S)) * S - P;
    vec3 k = vec3(1.0, 1.0 / 0.85, 1.0) / r, m = -vec3(e.x, r * 0.6 - (g.x * e.x + g.z * e.y) / g.y, e.y) * k, dd = d * k;
    float a = dot(dd, dd), b = dot(m, dd), D = b * b - a * (dot(m, m) - 1.0);
    if (D <= 0.0) continue;
    float t = (sqrt(D) - b) / a;
    if (t > 0.02 && t > bt) { bt = t; best = vec4(clamp(D / a * r / soft, 0.0, 1.0), normalize((m + dd * t) * k)); kind = h.y; hit = vec4((m + dd * t) / k, D / a); }
  }
  return best;
}
`;
const PHOTO_ONLY_COLOR = /* glsl */ `
vec3 Nw = normalize(vWNrm);
vec2 P = vWPos.xz, gPx = dFdx(P), gPy = dFdy(P);
float dist = length(vWPos - cameraPosition), hgt = vWPos.y, pix = max(length(gPx), length(gPy));
tRough = 0.95; tNrm = vec2(0.0); tEmis = vec3(0.0);
vec2 tuv = (P - uTile.xy) / uTile.zw;
vec4 lc = texture(uLand, tuv), wt = texture(uLandW, tuv);
lw = wt.r;
if (uDemOn > 0.5) { // beyond the leaf LOD: relief normals per pixel
  vec2 dn = wt.gb * 2.0 - 1.0;
  dn = mix(Nw.xz, dn, smoothstep(2500.0, 6000.0, dist));
  Nw = vec3(dn.x, sqrt(max(0.0, 1.0 - dot(dn, dn))), dn.y);
}
vec4 n2 = mix(texture(uNoise, rot2(1.9) * P / 410.0), texture(uNoise, rot2(0.4) * P / 663.0 + 0.37), 0.4), n3 = vec4(0.5), n4 = vec4(0.5);
if (dist < 14000.0) n3 = mix(vec4(0.5), mix(texture(uNoise, rot2(2.7) * P / 53.0), texture(uNoise, rot2(5.3) * P / 86.0 + 0.61), 0.5), 1.35 * (1.0 - smoothstep(10000.0, 14000.0, dist)));
if (dist < 7000.0) n4 = mix(vec4(0.5), mix(texture(uNoise, rot2(4.1) * P / 11.0), texture(uNoise, rot2(1.3) * P / 17.8 + 0.13), 0.5), 1.35 * (1.0 - smoothstep(4500.0, 7000.0, dist)));
vec3 col = photoAt(tuv);
// ---- detailed airports: generated aerodrome grounds instead of the photo / ponds (sim/world/earth/aptgen.js)
float agW = 0.0;
col = agGround(uAgMask0, uAgRect0, uAgOpt0, P, col, dist, n2, n3, n4, agW);
col = agGround(uAgMask1, uAgRect1, uAgOpt1, P, col, dist, n2, n3, n4, agW);
float lnd = 1.0 - agW, phLum = phL(phRaw), salt = 0.0, sand = 0.0, town = 0.0;

// ---- water. The land cover knows it to 50 m, the photo draws the shore line: water is bluer than anything on land. Where a cell
// is water all over (deep, green or muddy) the photo has no say; white salt and sand flats never count
{
  float emb = smoothstep(1.1, 1.45, lw + lc.a); // an embankment (EarthTile.bank): its foot follows the heights, not the maps
  float low = mix(1.0 - smoothstep(0.4, 1.6, hgt), 1.0 - smoothstep(-0.25, 0.35, -vSeaD), emb); // at sea level; above it no water where the maps know of none (pale rock is bluish too)
  if (wt.a < 0.995) { // below a bridge, beside a breakwater or pier: the water around it instead of its grey strip (in a harbour town the water of a harbour)
    vec3 bl = textureLod(uPhOv, tuv, 3.5).rgb; bl = mix(vec3(0.15, 0.26, 0.31), bl, smoothstep(-0.02, 0.03, bl.b - max(bl.r, 0.97 * bl.g))); phRaw = mix(bl, phRaw, smoothstep(0.35, 1.0, wt.a));
  }
  // shallow water over sand is turquoise, not blue; the pixels that hold both sand and water are a pale green no plant has
  float gr = phRaw.g - phRaw.r, bg = phRaw.b / max(phRaw.g, 0.05), nearW = hgt < 8.0 ? smoothstep(0.01, 0.12, textureLod(uLandW, tuv, 1.5).r) : 0.0;
  // a built-up shore without bright sand behind it is a quay, not a beach (share of built-up ground and brightness of the land around)
  if (nearW > 0.001 && vSeaD < 10.0) {
    float wf = textureLod(uLandW, tuv, 3.0).r, ld = max(1.0 - wf, 0.12);
    town = lnd * smoothstep(0.0, 0.5, nearW) * smoothstep(0.50, 0.68, textureLod(uLand, tuv, 3.0).g / ld) * (1.0 - smoothstep(0.54, 0.62, (phL(textureLod(uPhOv, tuv, 3.0).rgb) - 0.16 * wf) / ld));
  }
  float e = 0.12 * nearW * low * max(smoothstep(0.06, 0.13, gr) * smoothstep(0.74, 0.82, bg), smoothstep(0.10, 0.16, gr) * smoothstep(0.64, 0.70, bg)) * smoothstep(0.20, 0.27, phRaw.g) * (1.0 - smoothstep(0.5, 0.95, lw))
    + (lw - 0.5) * 0.34 + (phRaw.b - max(phRaw.r, 0.97 * phRaw.g) - max(phLum - 0.32, 0.0) * 0.6) * (1.0 - smoothstep(0.86, 0.99, lw)) * max(low, smoothstep(0.01, 0.12, lw)) - smoothstep(0.4, 0.56, phRaw.r) * 0.4;
  float aa = max(fwidth(e) * 0.75, 0.006);
  e = mix(e, 0.17, emb);
  float lvl = max(low, (1.0 - smoothstep(0.02, 0.1, 1.0 - Nw.y)) * (1.0 - emb)), la = max(fwidth(lvl) * 0.75, 0.02);
  lvl = smoothstep(0.5 - la, 0.5 + la, lvl); // one water line where a steep bank cuts the water off, no broad fade into the rock
  float wk = smoothstep(-aa, aa, e) * (1.0 - smoothstep(0.3, 0.6, agW)) * lvl;
  // a dry salt lake (Tuz Golu): a white crust, and on it here and there a film of brine that mirrors the sky
  salt = smoothstep(0.55, 0.7, phRaw.r) * smoothstep(0.86, 0.99, lw) * lnd;
  if (salt > 0.0) {
    col = mix(col, vec3(0.50, 0.49, 0.47) * (0.86 + 0.28 * n3.r) * (0.93 + 0.14 * n4.g), salt);
    wk = max(wk, salt * 0.9 * smoothstep(0.46, 0.58, texture(uNoise, rot2(0.8) * P / 5300.0).r * 0.7 + n2.r * 0.22 + n3.g * 0.08));
  }
  if (wk > 0.002) {
    float sd = mix(max(e, 0.0) * 250.0, max(vSeaD, 0.0) * 4.0, emb) + max(vSeaD - 5.0, 0.0) * 20.0; // metres from the shore, roughly
    // before a steep shore the last triangles of the mesh climb out of the sea, with the sea painted on them up to the shore line of
    // the photo: that is sea water too, not the dark, calm water of a lake up there (it showed as dark patches with straight edges)
    float seaT = smoothstep(0.0, 1.0, vSeaB), lo = max(low, seaT);
    // the water's own colour is in the photo (sand banks, river mouths, algae); far out one colour per sea
    vec3 b = pow(max(phRaw, 0.0), vec3(2.2));
    b = max(vec3(min(b.r, b.g * 0.45 + 0.001), b.g, min(b.b, b.g * 1.9 + 0.012)) * (0.85 + 0.5 * lo * (1.0 - smoothstep(60.0, 320.0, sd))) - 0.002, vec3(0.001, 0.007, 0.010));
    vec3 body = mix(mix(b, uSeaDeep, lo * smoothstep(6.0, 22.0, vSeaD)), vec3(0.66, 0.67, 0.65), salt);
    float surf = 0.0, sandy = 0.0;
    if (lo > 0.5 && sd < 420.0 && salt < 0.5) {
      // flat country behind the shore: a beach. It goes on under water: sand seen through one metre of sea more for every 45 m out
      sandy = (1.0 - smoothstep(0.055, 0.10, length(textureLod(uLandW, tuv, 3.5).gb * 2.0 - 1.0))) * (1.0 - 0.8 * smoothstep(0.15, 0.45, textureLod(uLand, tuv, 2.0).g)) * (1.0 - emb) * (1.0 - town);
      body = mix(body, vec3(0.165, 0.150, 0.100), exp(-sd * vec3(0.0245, 0.0093, 0.0112)) * sandy);
    }
    if (lo > 0.5 && sd < 55.0) { // breakers run in on the beach in lines, broken along the shore
      // (none in a river or a narrow inlet: there most of the ground within half a kilometre is land)
      float en = clamp(0.25 + uSeaF.z * 0.08, 0.0, 1.0) * mix(0.5, 1.0, sandy) * (1.0 - 0.8 * town) * smoothstep(0.16, 0.36, textureLod(uLandW, tuv, 4.0).r), far = smoothstep(0.8, 2.6, pix);
      float avg = en * (0.30 * (1.0 - smoothstep(3.0, 20.0, sd)) + 0.10 * (1.0 - smoothstep(15.0, 55.0, sd)));
      surf = avg;
      if (far < 1.0) {
        vec4 ns = textureLod(uNoise, P / 290.0, 3.0); // (smooth: no curls in the lines)
        float nl = textureGrad(uNoise, P / 8.7 - uTime * 0.01, gPx / 8.7, gPy / 8.7).r * 0.55 + textureGrad(uNoise, P / 3.1, gPx / 3.1, gPy / 3.1).g * 0.45;
        float ph = sd / 17.0 + uTime / 7.0 + ns.r * 2.0, f = fract(ph), seg = smoothstep(0.36, 0.60, hash12(vec2(floor(ph), 3.0)) * 0.4 + textureGrad(uNoise, P / 153.0, gPx / 153.0, gPy / 153.0).g * 0.7);
        float front = smoothstep(0.0, 0.05, f) * (1.0 - smoothstep(0.06, 0.17, f)), back = smoothstep(0.04, 0.12, f) * (1.0 - smoothstep(0.12, 0.8, f)); // breaking edge, torn foam behind it
        float line = (front * smoothstep(0.18, 0.42, nl) + back * smoothstep(0.47, 0.66, nl) * 0.75) * seg * (1.0 - smoothstep(18.0, 36.0, sd)) * smoothstep(0.0, 4.0, sd);
        float run = 2.0 + 3.5 * (0.5 + 0.5 * sin(uTime * 0.9 + ns.b * 14.0)); // the last wave runs up the sand and back
        float wash = (1.0 - smoothstep(run * 0.6, run * 1.3, sd)) * mix(0.5, 0.95, smoothstep(0.35, 0.6, nl));
        surf = mix(max(line, wash) * min(en * 1.25, 1.0), avg, far);
      }
    }
    eSea = seaLight(vec3(P.x, max(hgt, 0.0) * (1.0 - seaT), P.y), gPx, gPy, body, salt > 0.5 ? -1.0 : mix(0.12, 1.0, lo * smoothstep(0.0, 60.0, sd)), surf);
    eSeaK = wk;
    if (wk > 0.998) {
      gl_FragColor = vec4(dist > 8.0 ? applyHaze(eSea, vWPos) : eSea, 1.0);
      #if defined( TONE_MAPPING )
        gl_FragColor.rgb = toneMapping( gl_FragColor.rgb );
      #endif
      gl_FragColor = linearToOutputTexel( gl_FragColor );
      return;
    }
  }
  float bank = lnd * max(low * smoothstep(-0.10, -0.02, e), nearW * (1.0 - smoothstep(4.0, 8.0, hgt)) * max(smoothstep(-0.02, 0.03, gr) * smoothstep(0.715, 0.75, bg), smoothstep(0.05, 0.085, gr) * smoothstep(0.64, 0.68, bg)) * smoothstep(0.29, 0.35, phLum) * (1.0 - smoothstep(0.2, 0.5, lc.r + lc.b)) * (1.0 - smoothstep(0.0, 0.02, e)));
  sand = bank * (1.0 - town);
  if (bank > 0.004) { // the photo mixes land and water there: sand as light as the ground 90 m further in, no dark or green rim; wet where the waves reach
    const vec2 q = vec2(1.0 / 2048.0, 0.0);
    vec2 sw = vec2(textureLod(uLandW, tuv + q.xy, 1.0).r - textureLod(uLandW, tuv - q.xy, 1.0).r, textureLod(uLandW, tuv + q.yx, 1.0).r - textureLod(uLandW, tuv - q.yx, 1.0).r);
    float up = clamp(phL(textureLod(uPhOv, tuv - sw / max(length(sw), 1e-3) * q.x * 1.7, 0.0).rgb) / max(phLum, 0.05), 0.85, 2.0);
    col = mix(col, dot(col, vec3(0.2126, 0.7152, 0.0722)) * up * up * mix(vec3(1.12, 0.99, 0.78), vec3(1.0, 0.985, 0.94), town), 0.85 * bank) * (1.0 - 0.38 * low * smoothstep(-0.045, -0.004, e) * lnd * (1.0 - 0.7 * town));
  }
  // steep banks where the maps say water: sea cliffs, and the rubble slopes of runways built out into the sea
  col = mix(col, vec3(0.135, 0.125, 0.108) * (0.7 + 0.6 * n4.r), smoothstep(-0.01, 0.03, e) * (1.0 - lvl) * lnd);
}

float urban = max(smoothstep(0.3, 0.65, lc.g + (n2.g - 0.5) * 0.3) * lnd, town * (1.0 - smoothstep(0.0, 0.05, phRaw.g - phRaw.r))), forest = smoothstep(0.35, 0.65, lc.r + (n3.r - 0.5) * 0.3) * (1.0 - urban) * lnd;
float green = smoothstep(-0.03, 0.05, phRaw.g - phRaw.r) * (1.0 - sand), slope = 1.0 - Nw.y;
// gardens, lawns and waste ground between the houses: the greener the photo, the more (g - r: about -0.19 in old Istanbul, -0.04 in the
// garden districts of Trabzon)
float yard = urban * smoothstep(0.42, 0.58, smoothstep(-0.17, 0.02, phRaw.g - phRaw.r) * 0.42 + (n3.r - 0.5) * 0.55 + (n4.b - 0.5) * 0.6 + 0.22);
float rock = smoothstep(0.17, 0.36, slope + (n3.r - 0.5) * 0.12 + (n4.g - 0.5) * 0.06) * (1.0 - 0.85 * forest) * (1.0 - urban) * lnd * (1.0 - 0.5 * green);
// textures repeat; two copies are blended whose offsets change along a slow noise, so no pattern shows
vec4 tileOff; float tileK;
{ float t = texture(uNoise, P / 1730.0).g * 14.0, i = floor(t); tileOff = sin(vec4(3.0, 7.0, 3.0, 7.0) * (i + vec4(0.0, 0.0, 1.0, 1.0))) * 0.5; tileK = smoothstep(0.2, 0.8, t - i); }
// ---- right at the ground: grass, needles, sand, soil or stones, by the colour of the photo and broken up by noise
vec3 dGrass = vec3(1.0);
float nearK = 1.0 - smoothstep(250.0, 700.0, dist);
if (nearK > 0.0) {
  float ly = 0.0;
#ifdef HQ
  if (lnd > 0.5) {
    float br = phLum + (n4.r - 0.5) * 0.35, gn = green + (n4.b - 0.5) * 0.9 + (n3.g - 0.5) * 0.5;
    ly = rock > 0.5 ? 3.0 : forest > 0.5 ? 2.0 : sand > 0.4 ? 4.0 : gn > 0.35 ? 0.0 : ((br > 0.62 - (hgt < 10.0 ? 0.35 * smoothstep(0.06, 0.25, textureLod(uLandW, tuv, 3.0).r) * (1.0 - town) : 0.0) && hgt < 30.0) || salt > 0.5) ? 4.0 : 6.0; // (4: sand, on the beach also where it is darker)
  }
#endif
  mat2 r2 = rot2(0.73);
  vec3 q1 = vec3(P / 4.5, ly);
  dGrass = mix(textureGrad(uDiff, q1, gPx / 4.5, gPy / 4.5).rgb, textureGrad(uDiff, vec3(r2 * P / 6.1 + tileOff.xy, ly), r2 * gPx / 6.1, r2 * gPy / 6.1).rgb, smoothstep(0.3, 0.7, fract(n3.b * 3.0 + n2.a * 2.0) < 0.5 ? n3.r : 1.0 - n3.r)) * uAvgInv[int(ly)];
  dGrass = mix(vec3(1.0), dGrass, 0.8 * nearK);
#ifdef GROUND_NRM
  vec2 nd = textureGrad(uNorm, q1, gPx / 4.5, gPy / 4.5).rg * 2.0 - 1.0;
  tNrm += vec2(nd.x, -nd.y) * (ly > 2.5 ? 1.1 : 0.6) * nearK * (1.0 - urban);
#endif
}
if (lnd > 0.001) {
  vec3 c = col;
  // tufts, shrubs and soil from a ground texture (luminance only)
  float k = 1.0 - smoothstep(3000.0, 9000.0, dist);
  if (k > 0.0) {
    mat2 ra = rot2(0.5) / 61.0;
    vec2 ua = ra * P, ux = ra * gPx, uy = ra * gPy;
    float al = dot(mix(textureGrad(uDiff, vec3(ua + tileOff.xy, 1.0), ux, uy).rgb, textureGrad(uDiff, vec3(ua + tileOff.zw, 1.0), ux, uy).rgb, tileK) * uAvgInv[1], vec3(0.3, 0.55, 0.15));
    c *= 1.0 + (al - 1.0) * mix(0.7, 0.35, max(urban, rock)) * k * (1.0 - 0.8 * salt);
  }
#ifdef HQ
  if (rock > 0.01 && k > 0.0) { // rock faces: the texture hangs on the wall, on the side it faces most; two sizes, from boulders to buttresses
    vec3 X = dFdx(vWPos), Y = dFdy(vWPos), w = vWPos;
    bool wall = Nw.y < 0.8 + (n4.r - 0.5) * 0.2, xw = abs(Nw.x) + (n3.b - 0.5) * 0.3 > abs(Nw.z);
    vec2 q = wall ? (xw ? w.zy : w.xy) : w.xz, qx = wall ? (xw ? X.zy : X.xy) : X.xz, qy = wall ? (xw ? Y.zy : Y.xy) : Y.xz;
    vec3 r1 = textureGrad(uDiff, vec3(q / 19.0, 3.0), qx / 19.0, qy / 19.0).rgb * uAvgInv[3], r3 = textureGrad(uDiff, vec3(q.yx / 83.0 + 0.4, 3.0), qx.yx / 83.0, qy.yx / 83.0).rgb * uAvgInv[3];
    c *= mix(vec3(1.0), mix(vec3(1.0), r1, 0.9) * mix(vec3(1.0), r3, 0.8), rock * k);
  #ifdef GROUND_NRM
    vec2 a = textureGrad(uNorm, vec3(q / 19.0, 3.0), qx / 19.0, qy / 19.0).rg * 2.0 - 1.0, b = textureGrad(uNorm, vec3(q.yx / 83.0 + 0.4, 3.0), qx.yx / 83.0, qy.yx / 83.0).gr * 2.0 - 1.0;
    a = a * 1.1 + b * 1.3;
    tNrm += (wall ? (xw ? vec2(0.0, a.x) : vec2(a.x, 0.0)) : vec2(a.x, -a.y)) * rock * k;
  #endif
  }
#endif
  c *= mix(1.0, 0.82 + 0.36 * n3.g, 0.5 * (1.0 - smoothstep(6000.0, 14000.0, dist)));
  c = mix(c, max(dot(c, vec3(0.2126, 0.7152, 0.0722)), 0.036) * vec3(0.84, 1.14, 0.4), forest * 0.7); // leaf green under the blue of the air
  c *= max(1.0 + forest * ((n3.b - 0.5) * 1.1 + (n4.g - 0.5) * 1.3), 0.3); // crowns and the dark gaps between them
  vec3 det = dGrass * (0.86 + 0.28 * n4.r);
  c *= mix(vec3(1.0), mix(vec3(dot(det, vec3(0.3, 0.55, 0.15))), det, 0.35), (1.0 - smoothstep(500.0, 2500.0, dist)) * (1.0 - urban));
  tNrm += (n3.xy - 0.5) * 0.9 * forest + (n4.xy - 0.5) * (0.3 + 0.5 * forest) * (1.0 - urban);
  // between the 3D buildings the blurred roof colours of the photo are paving, yards and gardens
  if (urban > 0.0) {
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722)), nb = urban * (1.0 - smoothstep(0.55, 0.95, length(P - cameraPosition.xz) / max(uBuiltR, 1.0)));
    vec3 pav = mix(vec3(0.112, 0.110, 0.106), vec3(0.156, 0.149, 0.137), smoothstep(0.3, 0.7, n3.b + (n4.r - 0.5) * 0.4)) * (0.55 + 3.0 * min(l, 0.3)) * (0.9 + 0.2 * n4.g);
    vec3 gar = mix(vec3(0.062, 0.078, 0.030), vec3(0.150, 0.133, 0.078), smoothstep(0.3, 0.75, n3.g * 0.6 + n4.r * 0.5 - green * 0.25)) * (0.8 + 0.4 * n4.g) * mix(vec3(1.0), dGrass, 0.6);
    c = mix(c, mix(pav, gar, yard / max(urban, 0.01)), nb * 0.85);
    tEmis += vec3(1.0, 0.62, 0.32) * uNight * urban * (1.0 - eSite) * (0.012 + 0.05 * smoothstep(0.5, 0.85, n3.r * 0.6 + n4.g * 0.4));
  }
#ifdef HQ
  // ---- shrubs and single trees: dark green land is orchards, hedges and scrub; elsewhere more of them where the photo is darker than
  // its surroundings; hardly any on ploughed land
  float ps = sqrt(length(gPx) * length(gPy)), kB = 1.0 - smoothstep(1.0, 2.5, ps);
  if (kB > 0.0) {
    float wood = green * (1.0 - smoothstep(0.27, 0.42, phLum)) * (1.0 - smoothstep(0.15, 0.5, lc.b));
    float dens = clamp((clamp((1.03 - phRel) * 2.4, 0.0, 1.0) * 0.6 + green * 0.15 + 0.05) * (0.35 + 1.3 * n2.r) * (1.0 - 0.93 * smoothstep(0.2, 0.6, lc.b)) + wood * (0.55 + 0.8 * (n3.b - 0.3)), 0.0, 0.95)
      * (1.0 - urban) * (1.0 - forest) * lnd + yard * 0.45;
    dens *= (1.0 - smoothstep(1700.0, 2100.0, hgt)) * smoothstep(1.0, 4.0, hgt) * (1.0 - smoothstep(0.02, 0.2, lw));
    if (dens > 0.01) {
      c /= 1.0 - 0.24 * dens * kB; // the photo already holds their mean: the ground between them is that much lighter
      vec3 V = normalize(cameraPosition - vWPos); float kd, k2; vec4 hq, h2;
      vec4 hB = scrub(P, V, Nw, dens, max(2.4 * ps, 0.05), kd, hq);
      float sB = uSunDir.y > 0.05 ? scrub(P, uSunDir, Nw, dens, max(2.4 * ps, 0.4), k2, h2).x : 0.0;
      float a = hB.x * kB, kL = a > 0.0 ? 1.0 - smoothstep(0.35, 0.9, ps) : 0.0, leaf = 1.0; vec3 bn = hB.yzw;
      if (kL > 0.0) { // boughs, clumps, leaves (what is finer than a pixel goes with the mips), dark gaps and a ragged outline: no smooth balls
        vec3 w = abs(bn); vec2 q = w.y > max(w.x, w.z) ? hq.xz : w.x > w.z ? hq.zy : hq.xy, uv = q / 2.3 + kd * 7.0; float gr = ps / 2.3, gb = ps / 6.0;
        vec4 l = textureGrad(uNoise, uv, vec2(gr, 0.0), vec2(0.0, gr)), l2 = textureGrad(uNoise, uv * 3.1 + 0.4, vec2(gr * 3.1, 0.0), vec2(0.0, gr * 3.1)), l3 = textureGrad(uNoise, q / 6.0 + kd * 13.0, vec2(gb, 0.0), vec2(0.0, gb));
        float v = clamp((l3.b * 0.5 + l.r * 0.3 + l2.g * 0.2 - 0.5) * 3.2 + 0.5, 0.0, 1.0);
        a *= mix(1.0, smoothstep(0.0, 0.16, hq.w - 0.75 * (1.0 - v)), kL);
        bn = normalize(bn + (vec3(l3.r, l3.b, l3.g) - 0.5) * 2.6 * kL + (vec3(l.g, l2.b, l.b) - 0.5) * 1.5 * kL);
        leaf = mix(1.0, 0.35 + 1.5 * v, kL);
      }
      eShade = 1.0 - 0.75 * sB * kB * (1.0 - a);
      c *= 1.0 - 0.25 * sB * kB * (1.0 - a);
      vec3 bc = mix(vec3(0.036, 0.050, 0.021), vec3(0.082, 0.086, 0.036), kd) * (0.75 + 0.5 * n4.b) * (0.5 + 0.5 * max(hB.z, 0.0)) * leaf;
      c = mix(c, bc, a);
      Nw = normalize(mix(Nw, normalize(bn + vec3(0.0, 0.45, 0.0)), a * 0.75)); tNrm *= 1.0 - a; rock *= 1.0 - a;
    }
  }
#endif
  col = mix(c, col, agW);
}
tNrm *= lnd;
if (agW > 0.0) { // close up: the terrain's grass detail (blades / clumps / bare patches) over the mown grass
  vec3 dg = dGrass * (0.84 + 0.32 * n4.r) * (0.9 + 0.2 * n3.g);
  col *= mix(vec3(1.0), mix(vec3(dot(dg, vec3(0.3, 0.55, 0.15))), dg, 0.35), (1.0 - smoothstep(250.0, 1400.0, dist)) * agW * 0.85);
}
#ifdef AE_LV
// close-up aerial photo (aerial.js), matched to the mean brightness of the base layer; fine noise only right at the ground
if (uAeRef.w > 0.0) {
  vec4 ae = aerialAt(P);
  vec3 ac = pow(ae.rgb, vec3(2.2)) * 1.08;
  ac = mix(vec3(dot(ac, vec3(0.2126, 0.7152, 0.0722))), ac, 0.92) * mix(1.0, 0.8 + 0.4 * n4.r, 1.0 - smoothstep(20.0, 160.0, dist));
  col = mix(col, ac, ae.a * lnd); eShade = mix(eShade, 1.0, ae.a);
}
#endif
diffuseColor.rgb = col;
`;

export function earthTerrainSources() {
  const pars = TERRAIN_FRAG_PARS + EARTH_PARS + PHOTO_PARS + '\n#ifdef AE_LV\n' + AERIAL_PARS + '\n#endif\n' + AG_PARS;
  const color = patch(TERRAIN_COLOR, [
    // relief normal: the vertex normals of the real DEM (no global normal map)
    // + beyond the leaf LOD (coarser chunks have smoothed vertex normals) the DEM relief normals per pixel (tiles.js
    // buildNormalTex): the slopes keep their sun / shade side at sub-vertex resolution, most visible at low sun
    [/vec2 gn = texture\(uGNorm, \(P \+ 40960\.0\) \/ 81920\.0\)\.rg \* 2\.0 - 1\.0;/, `vec2 gn = Nw.xz;
  if (uDemOn > 0.5) {
    vec2 dn = texture(uLandW, (P - uTile.xy) / uTile.zw).gb * 2.0 - 1.0;
    gn = mix(gn, dn, smoothstep(2500.0, 6000.0, dist));
  }`],
    ['Nw = normalize(mix(Nw, G, smoothstep(1500.0, 5000.0, dist) * 0.8));', 'Nw = G;'],
    ['vec4 lc = texture(uLand, (P + 40960.0) / 81920.0);', 'vec2 tuv = (P - uTile.xy) / uTile.zw;\nvec4 lc = texture(uLand, tuv);\nlw = texture(uLandW, tuv).r;\nlc.a = clamp(lc.a * 1.6 + (n0.b - 0.5) * 0.3, 0.0, 1.0);'],
    // enclosed pasture only on open grassland (Thrace / Anatolia: arable land comes from the crop class)
    ['* (1.0 - smoothstep(0.2, 0.5, lc.g));', '* (1.0 - smoothstep(0.2, 0.5, lc.g)) * 0.45 * (1.0 - lc.r) * (1.0 - smoothstep(0.3, 0.6, lw));'],
    // streets from the built-up class instead of the island's town list
    [/for \(int i = 0; i < 10; i\+\+\) \{\s*if \(i >= uTownN\) break;[\s\S]*?\n  \}\n  \/\/ lots:/, EARTH_TOWNS + '  // lots:'],
    // real mountains are higher than the island's: alpine / rock / snow lines
    ['smoothstep(750.0, 1150.0, hgt', 'smoothstep(1500.0, 1950.0, hgt'],
    ['float altK = smoothstep(500.0, 1100.0, hgt);', 'float altK = smoothstep(1400.0, 2200.0, hgt);'],
    ['smoothstep(1650.0, 1950.0, hgt + n1.r * 250.0)', 'smoothstep(2250.0, 2550.0, hgt + n1.r * 250.0)'],
    ['smoothstep(1280.0, 1400.0, hgt +', 'smoothstep(1950.0, 2100.0, hgt +'],
    // beaches only along real shorelines (water fraction nearby), not on every low-lying field
    [/float bs = \(1\.0 - smoothstep\(1\.4, 3\.2 \+ n2\.r \* 3\.0, hgt\)\) \* \(1\.0 - smoothstep\(0\.22, 0\.42, slope\)\) ;/,
      'float bs = smoothstep(0.12, 0.45, lw + (n3.r - 0.5) * 0.12) * (1.0 - smoothstep(2.5, 9.0, hgt)) * (1.0 - smoothstep(0.22, 0.42, slope)) * (1.0 - 0.85 * lc.g) * (1.0 - 0.7 * lc.r);'],
    ['vec2 lot = floor(P / 22.0);', 'vec2 lot = floor(eLq / 22.0);'],
    // city glow at night: the OSM street lights / windows carry most of it now
    ['tEmis += vec3(1.0, 0.55, 0.22) * glow * ub * uNight * 1.6;', 'tEmis += vec3(1.0, 0.55, 0.22) * glow * ub * uNight * 0.7;'],
    // airport grounds (often classed built-up) stay grass
    ['float ub = smoothstep(0.3, 0.65, lc.g + (n2.g - 0.5) * 0.3);', 'float ub = smoothstep(0.3, 0.65, lc.g + (n2.g - 0.5) * 0.3) * aptOk;'],
    // dense built-up land: lots carry buildings (roof colours + shadow side), averaged to a roofscape tone from altitude
    [/float pv = step\(mix\(0\.93, 0\.3, core\), hash12\(lot\)\);\s*vec3 uc = mix\(garden, paved, pv\);/, EARTH_LOTS],
    // the far terrain (sea floor seen through the water plane) stays dark
    [/diffuseColor\.rgb = col;\s*$/, EARTH_WATER],
  ]);
  const photo = { pars: PHOTO_ONLY_PARS + EARTH_PARS + PHOTO_PARS + '\n#ifdef AE_LV\n' + AERIAL_PARS + '\n#endif\n' + AG_PARS, color: PHOTO_ONLY_COLOR };
  return { pars, color, normal: TERRAIN_NORMAL, photo };
}

// photo variant: the sea floor of the mesh rises to sea level, water covering part of a pixel is mixed in before the haze, and
// the painted shrubs take their share of the sunlight
function seaHooks(sh) {
  sh.vertexShader = patch(sh.vertexShader, [['#include <begin_vertex>', '#include <begin_vertex>\nvSeaD = -transformed.y; vSeaB = aSea; transformed.y = max( transformed.y, 0.0 );']]);
  sh.fragmentShader = patch(sh.fragmentShader, [
    ['wCloudShadow = cloudShadow(vWPos);', 'wCloudShadow = cloudShadow(vWPos) * eShade;'],
    [/if \(dot\(vWPos - cameraPosition/, 'if (eSeaK > 0.0) gl_FragColor.rgb = mix(gl_FragColor.rgb, eSea, eSeaK);\nif (dot(vWPos - cameraPosition'],
  ]);
}

export function createEarthTerrainMaterial(tex, opts, tile) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
  mat.defines = {};
  if (opts.quality !== 'low') mat.defines.HQ = '';
  if (tex.norm) mat.defines.NORMALS = '';
  if (opts.aerial) mat.defines.AE_LV = opts.aerial.lv;
  const src = opts.src;
  const avgInv = tex.avg.map((c) => new THREE.Vector3(1 / Math.max(c.r, 0.01), 1 / Math.max(c.g, 0.01), 1 / Math.max(c.b, 0.01)));
  const uniforms = {
    uDiff: { value: tex.diff }, uNorm: { value: opts.aerial && opts.photo ? null : tex.norm }, uAvgInv: { value: avgInv },
    uLand: { value: tile.landTex }, uLandW: { value: tile.waterTex }, uGNorm: { value: null },
    uDemOn: { value: tile.hasRelief ? 1 : 0 },
    uTile: { value: new THREE.Vector4(tile.rect.x0, tile.rect.z0, tile.rect.w, tile.rect.h) },
    uTowns: { value: Array(10).fill(0).map(() => new THREE.Vector4()) }, uTownBlk: { value: Array(10).fill(100) }, uTownN: { value: 0 },
    uTreeFar: { value: opts.treeFar },
    uApts: opts.aptUniform, uAptN: opts.aptN,
    ...(opts.agUniforms || { uAgRect0: { value: new THREE.Vector4(0, 0, -1, -1) }, uAgRect1: { value: new THREE.Vector4(0, 0, -1, -1) }, uAgMask0: { value: null }, uAgMask1: { value: null }, uAgOpt0: { value: new THREE.Vector4() }, uAgOpt1: { value: new THREE.Vector4() } }),
  };
  if (opts.aerial) Object.assign(uniforms, opts.aerial.uniforms);
  if (opts.photo) Object.assign(uniforms, opts.photo.uniformsFor(tile));
  else Object.assign(uniforms, { uPhOv: { value: null }, uPhInd: { value: null }, uPhArr: { value: null }, uPhOn: { value: 0 }, uPhGrade: { value: new THREE.Vector4(1, 1, 1, 0) }, uPhWB: { value: new THREE.Vector3(1, 1, 1) } });
  const ph = uniforms.uPhOn.value > 0.5 ? src.photo : src;
  if (ph === src.photo) Object.assign(uniforms, SEA);
  extendStandard(mat, { uniforms, vertexPars: ph === src.photo ? 'attribute float aSea; varying float vSeaD; varying float vSeaB;' : '', fragPars: ph.pars, color: ph.color, rough: 'roughnessFactor = tRough;', normal: src.normal, emissive: 'totalEmissiveRadiance += tEmis;', onShader: ph === src.photo ? seaHooks : null, key: 'earth-terrain-' + (ph === src ? opts.quality : 'photo') + (opts.aerial ? '-ae' : '') });
  mat.userData.uniforms = uniforms;
  return mat;
}

// ---------------------------------------------------------------------------------------------
// Quadtree LOD over the loaded tiles: one root per 1° tile, leaves = 64x64 elevation cells (1:1 samples).
const SEA_FAR = -23; // (m; the sea floor sinks with the distance from the shore: this is about 450 m out, where the photo no longer colours the water)
export class EarthTerrainLOD {
  constructor(tiles, parent, quality, gfx, makeMaterial) {
    this.tiles = tiles; // EarthTile[] (loaded, pyramids built)
    this.group = new THREE.Group();
    this.group.name = 'earth-terrain';
    parent.add(this.group);
    this.N = gfx.earthChunk || 128; // 128x128-cell chunks: 4x fewer draw calls than 64 (the CPU, not the GPU, limits integrated GPUs)
    this.maxLevel = Math.round(Math.log2(2048 / this.N)); // leaf = elevation samples 1:1
    this.K = gfx.earthK || (gfx.auto === 'igpu' ? 1.45 : quality === 'high' ? 2.2 : quality === 'medium' ? 1.75 : 1.3);
    this.budgetMs = quality === 'low' ? 20 : 7;
    this.maxCache = quality === 'low' ? 260 : 480;
    this.castFar = quality !== 'low';
    if (this.castFar) {
      this.depthMat = new THREE.MeshDepthMaterial();
      this.depthMat.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace(/}\s*$/, '  if ( projectionMatrix[ 0 ][ 0 ] > 0.0035 ) gl_Position = vec4( 0.0, 0.0, -2.0, 1.0 );\n}'); };
      this.depthMat.customProgramCacheKey = () => 'terrain-far-depth';
    }
    this.cache = new Map();
    this.shown = new Set();
    this.frame = 0;
    // Three sets of triangles on the same vertices: all of them, every second, every fourth. A cell is two or three pixels wide and a
    // fraction of a pixel high, over a plain or the sea most of the million triangles showed nothing. The coarser ones are used while
    // no point of the ground is off by more than two or three pixels, the rest by far less (pxK = pixels per radian, set by the world); update() chooses
    this.idx = [1, 2, 4].map((s) => this._buildIndex(this.N, s)); this.index = this.idx[0]; this.pxK = 0;
    this.mats = new Map();
    for (const t of tiles) this.mats.set(t, makeMaterial(t));
  }

  _buildIndex(N, q = 1) {
    const V = N + 1, idx = [];
    for (let i = 0; i < N; i += q) for (let j = 0; j < N; j += q) { const a = i * V + j, b = a + q, c = a + V * q, d = c + q; idx.push(a, c, b, b, c, d); }
    const s = V * V;
    const top = (j) => s + j, bot = (j) => s + V + j, left = (i) => s + 2 * V + i, right = (i) => s + 3 * V + i;
    for (let j = 0; j < N; j += q) {
      idx.push(j, j + q, top(j), j + q, top(j + q), top(j));
      const a = N * V + j;
      idx.push(a, bot(j), a + q, a + q, bot(j), bot(j + q));
    }
    for (let i = 0; i < N; i += q) {
      const a = i * V, c = (i + q) * V;
      idx.push(a, left(i), c, c, left(i), left(i + q));
      const b = i * V + N, d = (i + q) * V + N;
      idx.push(b, d, right(i), d, right(i + q), right(i));
    }
    return new THREE.BufferAttribute(new Uint32Array(idx), 1);
  }
  // largest height difference between the ground and the triangles on every q-th vertex (diagonal b-c, as in the index)
  _err(y, V, q) {
    let e = 0; const h = q >> 1;
    for (let i = 0; i + q < V; i += q) for (let j = 0; j + q < V; j += q) {
      const a = y[(i * V + j) * 3 + 1], b = y[(i * V + j + q) * 3 + 1], c = y[((i + q) * V + j) * 3 + 1];
      const u = Math.abs(y[(i * V + j + h) * 3 + 1] - (a + b) / 2), v = Math.abs(y[((i + h) * V + j) * 3 + 1] - (a + c) / 2), w = Math.abs(y[((i + h) * V + j + h) * 3 + 1] - (b + c) / 2);
      if (u > e) e = u; if (v > e) e = v; if (w > e) e = w;
    }
    return e;
  }

  _nodeRect(t, L, ix, iz) { const n = 1 << L, w = t.rect.w / n, h = t.rect.h / n; return { x0: t.rect.x0 + ix * w, z0: t.rect.z0 + iz * h, w, h }; }
  _nodeDist(t, L, ix, iz, p) {
    const r = this._nodeRect(t, L, ix, iz);
    const dx = Math.max(r.x0 - p.x, 0, p.x - (r.x0 + r.w)), dz = Math.max(r.z0 - p.z, 0, p.z - (r.z0 + r.h));
    const lv = t.levels[L], k = iz * (1 << L) + ix;
    const dy = Math.max(Math.max(lv.mn[k], 0) - 20 - p.y, 0, p.y - lv.mx[k] - 20);
    return Math.hypot(dx, dy, dz);
  }
  _select(t, L, ix, iz, cam, focus, out) {
    const r = this._nodeRect(t, L, ix, iz), size = Math.max(r.w, r.h);
    const d = Math.min(this._nodeDist(t, L, ix, iz, cam), this._nodeDist(t, L, ix, iz, focus));
    if (t.levels[L].mx[iz * (1 << L) + ix] < SEA_FAR) { out.push({ t, L, ix, iz, d, sea: true, key: `${t.name}:${L}:${ix}:${iz}` }); return; }
    if (L < this.maxLevel && d < size * this.K) {
      for (let c = 0; c < 4; c++) this._select(t, L + 1, ix * 2 + (c & 1), iz * 2 + (c >> 1), cam, focus, out);
    } else out.push({ t, L, ix, iz, d, key: `${t.name}:${L}:${ix}:${iz}` });
  }

  _build(n) {
    if (n.sea) { const o = new THREE.Object3D(); o.geometry = { dispose() {} }; return o; }
    const { t, L, ix, iz } = n;
    const N = this.N, V = N + 1, GN = t.GN, h = t.h;
    const cells = (GN - 1) >> L, step = cells / N;
    const j0 = ix * cells, i0 = iz * cells;
    const sx = t.dx * step, sz = t.dz * step;
    const nv = V * V + 4 * V;
    const pos = new Float32Array(nv * 3), nrm = new Int8Array(nv * 3), sea = new Uint8Array(nv);
    let ymin = Infinity, ymax = -Infinity;
    const H = (i, j) => h[Math.min(GN - 1, Math.max(0, i)) * GN + Math.min(GN - 1, Math.max(0, j))];
    for (let i = 0; i < V; i++) for (let j = 0; j < V; j++) {
      const gi = i0 + i * step, gj = j0 + j * step, k = i * V + j, y = h[gi * GN + gj];
      pos[k * 3] = j * sx; pos[k * 3 + 1] = y; pos[k * 3 + 2] = i * sz;
      if (y < ymin) ymin = y; if (y > ymax) ymax = y;
      const nx = (H(gi, gj - step) - H(gi, gj + step)) * sz, ny = 2 * sx * sz, nz = (H(gi - step, gj) - H(gi + step, gj)) * sx;
      const il = 127 / Math.hypot(nx, ny, nz);
      nrm[k * 3] = nx * il; nrm[k * 3 + 1] = ny * il; nrm[k * 3 + 2] = nz * il;
    }
    // the mark "by the sea" (vSeaB): the points in the sea and everything up to two points away from them
    const M = V + 4, [s0, s1] = (this._sea ||= [new Uint8Array(M * M), new Uint8Array(M * M)]); let any = 0;
    for (let i = 0, k = 0; i < M; i++) for (let j = 0; j < M; j++, k++) any |= s0[k] = H(i0 + (i - 2) * step, j0 + (j - 2) * step) < 0 ? 1 : 0;
    if (any) {
      for (let i = 0; i < M; i++) for (let j = 2, k = i * M + 2; j < M - 2; j++, k++) s1[k] = s0[k - 2] | s0[k - 1] | s0[k] | s0[k + 1] | s0[k + 2];
      for (let i = 0; i < V; i++) for (let j = 0, k = (i + 2) * M + 2; j < V; j++, k++) if (s1[k - 2 * M] | s1[k - M] | s1[k] | s1[k + M] | s1[k + 2 * M]) sea[i * V + j] = 255;
    }
    const skirt = Math.max(sx, sz) * 0.5 + 4, e2 = this._err(pos, V, 2), e4 = e2 + this._err(pos, V, 4);
    const ring = (r, src) => {
      const k = V * V + r;
      pos[k * 3] = pos[src * 3]; pos[k * 3 + 1] = pos[src * 3 + 1] - skirt; pos[k * 3 + 2] = pos[src * 3 + 2];
      nrm[k * 3] = nrm[src * 3]; nrm[k * 3 + 1] = nrm[src * 3 + 1]; nrm[k * 3 + 2] = nrm[src * 3 + 2]; sea[k] = sea[src];
    };
    for (let j = 0; j < V; j++) { ring(j, j); ring(V + j, N * V + j); }
    for (let i = 0; i < V; i++) { ring(2 * V + i, i * V); ring(3 * V + i, i * V + N); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3, true));
    g.setAttribute('aSea', new THREE.BufferAttribute(sea, 1, true));
    g.setIndex(this.index);
    g.boundingBox = new THREE.Box3(new THREE.Vector3(0, ymin - skirt, 0), new THREE.Vector3(N * sx, ymax, N * sz));
    g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere());
    const m = new THREE.Mesh(g, this.mats.get(t));
    m.userData.err = [0, e2, e4]; m.userData.q = 0;
    const r = this._nodeRect(t, L, ix, iz);
    m.position.set(r.x0, 0, r.z0);
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    m.receiveShadow = true;
    m.renderOrder = 0.5; // after aircraft, buildings and trees: its pixels are the dearest, so none is shaded for nothing
    m.castShadow = this.castFar;
    if (this.castFar) m.customDepthMaterial = this.depthMat;
    m.visible = false;
    m.layers.enable(5);
    this.group.add(m);
    return m;
  }

  static covers(a, b) {
    if (a.t !== b.t || a.L > b.L) return false;
    const sh = b.L - a.L;
    return (b.ix >> sh) === a.ix && (b.iz >> sh) === a.iz;
  }

  update(cam, focus, forceAll = false) {
    this.frame++;
    const want = [];
    for (const t of this.tiles) this._select(t, 0, 0, 0, cam, focus, want);
    want.sort((a, b) => a.d - b.d);
    const t0 = performance.now(), missing = [];
    for (const n of want) {
      let e = this.cache.get(n.key);
      if (!e && (forceAll || performance.now() - t0 < this.budgetMs)) { e = { mesh: this._build(n), node: n, used: 0 }; this.cache.set(n.key, e); }
      if (e) { e.used = this.frame; e.d = n.d; } else missing.push(n);
    }
    const show = new Set();
    for (const n of want) { const e = this.cache.get(n.key); if (e) show.add(e); }
    if (missing.length) for (const e of this.shown) for (const m of missing) if (EarthTerrainLOD.covers(e.node, m) || EarthTerrainLOD.covers(m, e.node)) { show.add(e); e.used = this.frame; break; }
    for (const e of this.shown) if (!show.has(e)) e.mesh.visible = false;
    for (const e of show) {
      const m = e.mesh, E = m.userData.err; m.visible = true;
      if (!E || !this.pxK) continue;
      const k = this.pxK / Math.max(e.d, 1); let q = 0; // (near the aircraft always the full set: wheels, roads)
      if (e.d > 700) for (let i = 2; i > 0; i--) if (E[i] * k < (m.userData.q >= i ? 3 : 2.4)) { q = i; break; }
      if (q !== m.userData.q) { m.userData.q = q; m.geometry.setIndex(this.idx[q]); }
    }
    this.shown = show;
    if (this.cache.size > this.maxCache) {
      const arr = [...this.cache.entries()].filter(([, e]) => e.used !== this.frame).sort((a, b) => a[1].used - b[1].used);
      for (let i = 0; i < arr.length && this.cache.size > this.maxCache * 0.85; i++) {
        const [k, e] = arr[i];
        this.group.remove(e.mesh); e.mesh.geometry.dispose(); this.cache.delete(k);
      }
    }
    return missing.length;
  }

  // streaming: tiles join / leave the quadtree
  addTile(t, mat) { if (this.tiles.includes(t)) return; this.tiles.push(t); this.mats.set(t, mat); }
  removeTile(t) {
    const i = this.tiles.indexOf(t);
    if (i < 0) return;
    this.tiles.splice(i, 1);
    for (const [k, e] of this.cache) if (e.node.t === t) { this.group.remove(e.mesh); e.mesh.geometry.dispose(); this.cache.delete(k); this.shown.delete(e); }
    this.mats.get(t)?.dispose();
    this.mats.delete(t);
  }

  // drop cached chunks (after heights changed)
  invalidate() { for (const e of this.cache.values()) { this.group.remove(e.mesh); e.mesh.geometry.dispose(); } this.cache.clear(); this.shown = new Set(); }
}
