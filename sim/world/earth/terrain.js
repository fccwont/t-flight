// Earth terrain: the island terrain shader (sim/world/terrain.js) re-targeted to real land cover, plus a quadtree
// LOD per 1°x1° tile whose finest level uses the tile's elevation samples 1:1 (so physics == drawn mesh).
import * as THREE from 'three';
import { extendStandard } from '../shaderlib.js';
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
uniform sampler2D uLandW;    // r: water fraction, gb: relief normal x/z (tiles.js buildNormalTex)
uniform float uDemOn;        // gb valid
float lw = 0.0;
vec2 eLq = vec2(0.0);
float eAng = 0.0;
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
// lanes, towns, forest crowns...) is not computed at all, only fine structure close up, city paving under the 3D buildings and
// inland water. A fraction of the cost and of the compile time of the full shader, which stays for tiles without imagery.
const PHOTO_ONLY_PARS = /* glsl */ `
uniform sampler2DArray uDiff; uniform vec3 uAvgInv[7]; uniform sampler2D uNoise; uniform sampler2D uLand; uniform float uBuiltR;
float tRough; vec2 tNrm; vec3 tEmis;
`;
const PHOTO_ONLY_COLOR = /* glsl */ `
vec3 Nw = normalize(vWNrm);
vec2 P = vWPos.xz;
float dist = length(vWPos - cameraPosition), hgt = vWPos.y;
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
if (dist < 3000.0) n4 = mix(vec4(0.5), mix(texture(uNoise, rot2(4.1) * P / 11.0), texture(uNoise, rot2(1.3) * P / 17.8 + 0.13), 0.5), 1.35 * (1.0 - smoothstep(2000.0, 3000.0, dist)));
float urban = smoothstep(0.3, 0.65, lc.g + (n2.g - 0.5) * 0.3), forest = smoothstep(0.35, 0.65, lc.r + (n3.r - 0.5) * 0.3) * (1.0 - urban);
vec3 col = photoAt(tuv);
vec3 dGrass = vec3(1.0); // (also used on the aerodrome grass below)
if (dist < 700.0) dGrass = mix(vec3(1.0), mix(texture(uDiff, vec3(P / 4.5, 0.0)).rgb, texture(uDiff, vec3(rot2(0.73) * P / 10.7 + 0.5, 0.0)).rgb, smoothstep(0.3, 0.7, n2.a)) * uAvgInv[0], 0.8 * (1.0 - smoothstep(250.0, 700.0, dist)));
{
  // what 10 m pixels cannot show: tufts, shrubs and soil from a ground texture (luminance only)
  float k = 1.0 - smoothstep(3000.0, 9000.0, dist);
  if (k > 0.0) {
    float al = dot(texture(uDiff, vec3(rot2(0.5) * P / 47.0, 1.0)).rgb * uAvgInv[1], vec3(0.15, 0.275, 0.075)) + dot(texture(uDiff, vec3(rot2(2.1) * P / 113.0 + 0.3, 1.0)).rgb * uAvgInv[1], vec3(0.15, 0.275, 0.075));
    col *= 1.0 + (al - 1.0) * mix(0.85, 0.4, urban) * k;
  }
  col *= mix(1.0, 0.82 + 0.36 * n3.g, 0.5 * (1.0 - smoothstep(6000.0, 14000.0, dist)));
  col = mix(col, max(dot(col, vec3(0.2126, 0.7152, 0.0722)), 0.036) * vec3(0.84, 1.14, 0.4), forest * 0.7); // leaf green under the blue of the air
  col *= max(1.0 + forest * ((n3.b - 0.5) * 1.1 + (n4.g - 0.5) * 1.3), 0.3); // crowns and the dark gaps between them
  vec3 det = dGrass * (0.86 + 0.28 * n4.r);
  col *= mix(vec3(1.0), mix(vec3(dot(det, vec3(0.3, 0.55, 0.15))), det, 0.25), (1.0 - smoothstep(500.0, 2500.0, dist)) * (1.0 - urban));
}
// between the 3D buildings the blurred roof colours of the photo are paving, yards and dust
if (urban > 0.0) {
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722)), nb = urban * (1.0 - smoothstep(0.55, 0.95, length(P - cameraPosition.xz) / max(uBuiltR, 1.0)));
  col = mix(col, vec3(0.128, 0.124, 0.116) * (0.55 + 3.0 * min(l, 0.3)) * (0.86 + 0.28 * n3.b) * (0.9 + 0.2 * n4.g), nb * 0.8);
  tEmis += vec3(1.0, 0.62, 0.32) * uNight * urban * (0.012 + 0.05 * smoothstep(0.5, 0.85, n3.r * 0.6 + n4.g * 0.4));
}
tNrm += (n3.xy - 0.5) * 0.9 * forest + (n4.xy - 0.5) * (0.3 + 0.5 * forest) * (1.0 - urban);
#ifdef AE_LV
// close-up aerial photo (aerial.js), matched to the mean brightness of the base layer; fine noise only right at the ground
if (uAeRef.w > 0.0) {
  vec4 ae = aerialAt(P);
  vec3 ac = pow(ae.rgb, vec3(2.2)) * 1.08;
  ac = mix(vec3(dot(ac, vec3(0.2126, 0.7152, 0.0722))), ac, 0.92) * mix(1.0, 0.8 + 0.4 * n4.r, 1.0 - smoothstep(20.0, 160.0, dist));
  col = mix(col, ac, ae.a);
}
#endif
`;
const INLAND_WATER = /* glsl */ `
// ---- inland water (lakes / reservoirs above sea level; the sea is the water plane at 0 m)
{
  float lk = smoothstep(0.42, 0.58, lw + (n3.r - 0.5) * 0.08) * step(0.8, hgt);
  if (lk > 0.001) {
    vec3 wc = vec3(0.012, 0.035, 0.05) * (0.85 + 0.3 * n2.b);
    col = mix(col, wc, lk);
    tRough = mix(tRough, 0.06, lk);
    tNrm = mix(tNrm, (vec2(texture(uNoise, P / 37.0 + uTime * 0.01).r, texture(uNoise, rot2(1.3) * P / 23.0 - uTime * 0.013).g) - 0.5) * 0.12, lk);
  }
}
// ---- detailed airports: generated aerodrome grounds instead of the photo / ponds (sim/world/earth/aptgen.js)
${AG_APPLY}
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
  const photo = { pars: PHOTO_ONLY_PARS + EARTH_PARS + PHOTO_PARS + '\n#ifdef AE_LV\n' + AERIAL_PARS + '\n#endif\n' + AG_PARS, color: PHOTO_ONLY_COLOR + INLAND_WATER };
  return { pars, color, normal: TERRAIN_NORMAL, photo };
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
    uDiff: { value: tex.diff }, uNorm: { value: tex.norm }, uAvgInv: { value: avgInv },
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
  extendStandard(mat, { uniforms, fragPars: ph.pars, color: ph.color, rough: 'roughnessFactor = tRough;', normal: src.normal, emissive: 'totalEmissiveRadiance += tEmis;', key: 'earth-terrain-' + (ph === src ? opts.quality : 'photo') + (opts.aerial ? '-ae' : '') });
  mat.userData.uniforms = uniforms;
  return mat;
}

// ---------------------------------------------------------------------------------------------
// Quadtree LOD over the loaded tiles: one root per 1° tile, leaves = 64x64 elevation cells (1:1 samples).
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
    this.index = this._buildIndex(this.N);
    this.mats = new Map();
    for (const t of tiles) this.mats.set(t, makeMaterial(t));
  }

  _buildIndex(N) {
    const V = N + 1, idx = [];
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { const a = i * V + j, b = a + 1, c = a + V, d = c + 1; idx.push(a, c, b, b, c, d); }
    const s = V * V;
    const top = (j) => s + j, bot = (j) => s + V + j, left = (i) => s + 2 * V + i, right = (i) => s + 3 * V + i;
    for (let j = 0; j < N; j++) {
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
    if (L < this.maxLevel && d < size * this.K) {
      for (let c = 0; c < 4; c++) this._select(t, L + 1, ix * 2 + (c & 1), iz * 2 + (c >> 1), cam, focus, out);
    } else out.push({ t, L, ix, iz, d, key: `${t.name}:${L}:${ix}:${iz}` });
  }

  _build(n) {
    const { t, L, ix, iz } = n;
    const N = this.N, V = N + 1, GN = t.GN, h = t.h;
    const cells = (GN - 1) >> L, step = cells / N;
    const j0 = ix * cells, i0 = iz * cells;
    const sx = t.dx * step, sz = t.dz * step;
    const nv = V * V + 4 * V;
    const pos = new Float32Array(nv * 3), nrm = new Int8Array(nv * 3);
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
    const skirt = Math.max(sx, sz) * 0.5 + 4;
    const ring = (r, src) => {
      const k = V * V + r;
      pos[k * 3] = pos[src * 3]; pos[k * 3 + 1] = pos[src * 3 + 1] - skirt; pos[k * 3 + 2] = pos[src * 3 + 2];
      nrm[k * 3] = nrm[src * 3]; nrm[k * 3 + 1] = nrm[src * 3 + 1]; nrm[k * 3 + 2] = nrm[src * 3 + 2];
    };
    for (let j = 0; j < V; j++) { ring(j, j); ring(V + j, N * V + j); }
    for (let i = 0; i < V; i++) { ring(2 * V + i, i * V); ring(3 * V + i, i * V + N); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3, true));
    g.setIndex(this.index);
    g.boundingBox = new THREE.Box3(new THREE.Vector3(0, ymin - skirt, 0), new THREE.Vector3(N * sx, ymax, N * sz));
    g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere());
    const m = new THREE.Mesh(g, this.mats.get(t));
    const r = this._nodeRect(t, L, ix, iz);
    m.position.set(r.x0, 0, r.z0);
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    m.receiveShadow = true;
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
      if (e) e.used = this.frame; else missing.push(n);
    }
    const show = new Set();
    for (const n of want) { const e = this.cache.get(n.key); if (e) show.add(e); }
    if (missing.length) for (const e of this.shown) for (const m of missing) if (EarthTerrainLOD.covers(e.node, m) || EarthTerrainLOD.covers(m, e.node)) { show.add(e); e.used = this.frame; break; }
    for (const e of this.shown) if (!show.has(e)) e.mesh.visible = false;
    for (const e of show) e.mesh.visible = true;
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
