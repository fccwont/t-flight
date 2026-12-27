// Airport meshes: runways with procedural markings, taxiways/aprons with hold-short lines, buildings,
// parked aircraft, windsocks, PAPI boxes and all airport lighting (into a LightSet).
import * as THREE from 'three';
import { extendStandard } from './shaderlib.js';
import { frame, inRect } from './layout.js';
import { MeshBatch, GeoBuilder } from './facades.js';
import { MODE } from './lights.js';
import { canvasTexture } from './textures.js';
import { rng } from './noise.js';
import { buildGseGarage } from './gse.js';
import { mergeStatic } from './batch.js';

const DEG = Math.PI / 180;

// ---------------------------------------------------------------- designator atlas
const ATLAS_COLS = 12, ATLAS_ROWS = 2, CELL_W = 160, CELL_H = 384;
function makeDesignatorAtlas(designators) {
  const c = document.createElement('canvas');
  c.width = ATLAS_COLS * CELL_W; c.height = ATLAS_ROWS * CELL_H;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#fff';
  const pxm = CELL_W / 18; // px per meter
  const glyph = (ch, cx, top) => {
    // glyph box 6 m wide x 18 m tall, centered at cx (px), top y (px)
    g.save();
    g.font = 'bold 100px Arial, Helvetica, sans-serif';
    g.textBaseline = 'alphabetic';
    const m = g.measureText(ch);
    const asc = m.actualBoundingBoxAscent || 72, w = (m.actualBoundingBoxRight || 0) + (m.actualBoundingBoxLeft || 0) || m.width;
    const bw = 6 * pxm, bh = 18 * pxm;
    g.translate(cx - bw / 2, top);
    g.scale(bw / w, bh / asc);
    g.fillText(ch, m.actualBoundingBoxLeft || 0, asc);
    g.restore();
  };
  designators.forEach((d, i) => {
    const col = i % ATLAS_COLS, row = Math.floor(i / ATLAS_COLS);
    const x0 = col * CELL_W, y0 = row * CELL_H;
    const num = d.replace(/[LRC]/g, ''), letter = d.replace(/[0-9]/g, '');
    const digits = num.split('');
    const spacing = 4.5 * pxm + 6 * pxm;
    digits.forEach((ch, k) => glyph(ch, x0 + CELL_W / 2 + (k - (digits.length - 1) / 2) * spacing, y0));
    if (letter) glyph(letter, x0 + CELL_W / 2, y0 + 24 * pxm);
  });
  const t = canvasTexture(c, { clamp: true, srgb: false, anisotropy: 16 });
  return t;
}

// ---------------------------------------------------------------- shaders
const RW_PARS = /* glsl */ `
varying vec4 vRw; varying vec4 vRw2; varying vec4 vRw3; varying vec2 vDir;
uniform sampler2D uAsph; uniform sampler2D uAsphN; uniform sampler2D uDesig; uniform sampler2D uNoise; uniform sampler2D uGrass; uniform sampler2D uConc; uniform vec4 uRwTone;
float pPaint; vec2 pN; float pRough;
`;
const RW_VERT_PARS = 'attribute vec4 aRw; attribute vec4 aRw2; attribute vec4 aRw3; attribute vec2 aDir; varying vec4 vRw; varying vec4 vRw2; varying vec4 vRw3; varying vec2 vDir;';
const RW_VERT = 'vRw = aRw; vRw2 = aRw2; vRw3 = aRw3; vDir = aDir;';

const RW_COLOR = /* glsl */ `
float u = vRw.x, v = vRw.y, L = vRw.z, W = vRw.w;
bool e1 = u > L * 0.5;
// displaced thresholds (aRw3.xy, m): markings are measured from the painted threshold; arrows + bar before it
float dsp = e1 ? vRw3.y : vRw3.x;
float s0e = e1 ? L - u : u;
float s = s0e - dsp;
float t = e1 ? -v : v;
float idx = e1 ? vRw2.y : vRw2.x;
float hasLetter = e1 ? floor(vRw2.w / 2.0) : mod(vRw2.w, 2.0);
float precRw = vRw2.z;
float dist = length(vWPos - cameraPosition);
vec4 nz = texture(uNoise, vec2(u, v) / vec2(260.0, 37.0));
vec4 nz2 = texture(uNoise, vec2(u, v) / vec2(31.0, 7.0));
vec2 auv = vec2(v, u) / 11.0;
vec3 asph = texture(uAsph, auv).rgb;
vec3 asph2 = texture(uAsph, auv.yx * 1.31 + 0.27).rgb; // (enlarged, its hairline cracks were a metre wide)
asph = mix(asph, asph2, smoothstep(0.35, 0.65, nz.a)) * 0.95;
// the cracks in the photo would be a foot wide at this scale: only the grain stays
float aL = dot(asph, vec3(0.333)) / max(dot(textureLod(uAsph, auv, 12.0).rgb, vec3(0.316)), 1e-3);
asph *= max(aL, 0.8) / max(aL, 0.05);
asph *= 0.85 + 0.3 * nz.r;
asph = mix(vec3(dot(asph, vec3(0.333))), asph, uRwTone.x) * uRwTone.y; // per-world tone (earth: greyer, darker)
pN = (texture(uAsphN, auv).rg * 2.0 - 1.0) * (1.0 - smoothstep(60.0, 400.0, dist)) * smoothstep(0.35, 0.7, aL);
// rubber deposits in the touchdown zone, tyre streaks along u
float rub = smoothstep(120.0, 250.0, s) * (1.0 - smoothstep(500.0, 900.0, s)) * (1.0 - smoothstep(W * 0.18, W * 0.32, abs(t)));
rub *= 0.6 + 0.4 * texture(uNoise, vec2(u / 90.0, v / 1.3)).g;
asph *= 1.0 - 0.6 * rub;
// center lane slightly darker (oil), edges lighter/older
asph *= 1.0 - 0.12 * (1.0 - smoothstep(1.0, 4.0, abs(v)));
if (vRw3.z > 0.5) {
  // concrete runway: lighter slabs (7.5 m x 5 m) with sealed joints, per-slab tone, rubber stays dark
  vec3 ct = texture(uConc, vec2(v, u) / 8.0).rgb, cm = textureLod(uConc, vec2(v, u) / 8.0, 12.0).rgb;
  vec3 conc = cm * mix(1.0, dot(ct, vec3(0.33)) / max(dot(cm, vec3(0.33)), 1e-3), mix(0.25 + 0.55 * uRwTone.x, 0.2, smoothstep(30.0, 300.0, dist)));
  conc *= (0.86 + 0.2 * nz.r) * (0.93 + 0.12 * hash12(floor(vec2(u / 7.5, v / 5.0)) + 0.5));
  vec2 jj = abs(fract(vec2(u / 7.5, v / 5.0) + 0.5) - 0.5) * vec2(7.5, 5.0);
  conc *= 1.0 - 0.18 * (1.0 - smoothstep(0.03, 0.09, min(jj.x, jj.y))) * (1.0 - smoothstep(80.0, 260.0, dist));
  conc = mix(vec3(dot(conc, vec3(0.333))), conc, mix(0.25, 1.0, step(1.0, uRwTone.x))) * uRwTone.z; // (the photo is brown: weathered concrete is grey)
  conc *= 1.0 - 0.55 * rub;
  conc *= 1.0 - 0.1 * (1.0 - smoothstep(1.0, 5.0, abs(v)));
  asph = conc;
}
float paint = 0.0;
// displaced threshold: white arrows along the centre line, arrowheads before a full-width threshold bar
if (s < 0.0 && s0e > 0.0) {
  float a = mod(-s, 40.0);
  paint += band(abs(t), 0.0, 0.45) * band(a, 12.0, 32.0) * step(30.0, -s);
  float hd = a - 4.0; // arrowhead 0..8 m along
  paint += step(0.0, hd) * step(hd, 8.0) * step(abs(t), (8.0 - hd) * 0.32 + 0.0) * step(30.0, -s + 4.0) * (1.0 - step(abs(t), (6.4 - hd) * 0.32 - 0.6));
  paint += band(s, -3.0, -0.6) * step(abs(t), W * 0.5 - 1.0);
}
// blast pad / stopway (beyond the runway end is not part of this mesh)
// edge lines
paint += band(abs(v), W * 0.5 - 1.0, W * 0.5 - 0.1);
// threshold piano keys
float nk = W >= 44.0 ? 6.0 : W >= 29.0 ? 4.0 : W >= 22.0 ? 3.0 : 2.0;
if (s > 6.0 && s < 36.0) {
  float at = abs(t) - 1.8;
  float kk = floor(at / 3.6);
  if (at > 0.0 && kk < nk) paint += band(at - kk * 3.6, 0.0, 1.8) * band(s, 6.0, 36.0);
}
// designators
float dH = hasLetter > 0.5 ? 42.0 : 18.0;
if (s > 41.0 && s < 42.0 + dH + 1.0 && abs(t) < 9.0) {
  float vv = hasLetter > 0.5 ? (s - 42.0) / 42.0 : (24.0 + s - 42.0) / 42.0;
  vec2 cell = vec2(mod(idx, ${ATLAS_COLS}.0), floor(idx / ${ATLAS_COLS}.0));
  vec2 uvD = vec2((cell.x + (t + 9.0) / 18.0) / ${ATLAS_COLS}.0, 1.0 - (cell.y + 1.0 - clamp(vv, 0.0, 1.0)) / ${ATLAS_ROWS}.0);
  paint += smoothstep(0.3, 0.7, texture(uDesig, uvD).r) * step(0.0, vv) * step(vv, 1.0);
}
// centerline: 36 m stripes, 24 m gaps
float cs0 = 42.0 + dH + 12.0;
float cw = W >= 29.0 ? 0.45 : 0.3;
if (u > cs0 + vRw3.x && u < L - cs0 - vRw3.y) paint += band(mod(u - cs0, 60.0), 0.0, 36.0) * band(v, -cw, cw);
// aiming point
if (L >= 1200.0) {
  float ain = W >= 44.0 ? 9.0 : 6.0, aw = W >= 44.0 ? 9.0 : 6.0;
  paint += boxAA(vec2(s, abs(t)), vec2(305.0, ain), vec2(350.0, ain + aw));
}
// touchdown zone markings (precision runways)
if (precRw > 0.5) {
  float ain = W >= 44.0 ? 9.0 : 6.0;
  for (int k = 0; k < 5; k++) {
    float s0 = k == 0 ? 150.0 : k == 1 ? 450.0 : k == 2 ? 600.0 : k == 3 ? 750.0 : 900.0;
    float nb = k == 0 ? 3.0 : k < 3 ? 2.0 : 1.0;
    if (s0 + 22.5 > L * 0.5 - 30.0) break;
    float at = abs(t) - ain;
    float kk = floor(at / 3.3);
    if (at > 0.0 && kk < nb) paint += band(at - kk * 3.3, 0.0, 1.8) * band(s, s0, s0 + 22.5);
  }
}
paint = clamp(paint, 0.0, 1.0) * (0.82 + 0.18 * nz2.b);
float asL = dot(asph, vec3(0.333)) * 6.0;
vec3 col = mix(asph, vec3(0.6, 0.6, 0.58) * clamp(0.8 + 0.2 * asL, 0.75, 1.1), paint);
pRough = mix(0.88, 0.6, paint);
// wet pavement in rain: darker, glossy (puddles in the rubber/texture lows)
float wet = clamp(uCloudB.z * 2.0, 0.0, 1.0);
float puddle = smoothstep(0.5, 0.85, texture(uNoise, vec2(u, v) / vec2(71.0, 19.0)).r) * wet; // (crowned and grooved: a sheen, hardly any pools)
col *= mix(1.0, 0.6, wet);
pRough = mix(pRough, 0.32, wet) * (1.0 - 0.45 * puddle);
pN *= 1.0 - paint * 0.8;
diffuseColor.rgb = col;
`;

const TX_PARS = /* glsl */ `
varying vec4 vTx; varying vec4 vTx2; varying vec4 vHold; varying vec2 vDir;
uniform sampler2D uAsph; uniform sampler2D uAsphN; uniform sampler2D uConc; uniform sampler2D uConcN; uniform sampler2D uNoise;
vec2 pN; float pRough;
`;
const TX_VERT_PARS = 'attribute vec4 aTx; attribute vec4 aTx2; attribute vec4 aHold; attribute vec2 aDir; varying vec4 vTx; varying vec4 vTx2; varying vec4 vHold; varying vec2 vDir;';
const TX_VERT = 'vTx = aTx; vTx2 = aTx2; vHold = aHold; vDir = aDir;';
const TX_COLOR = /* glsl */ `
float u = vTx.x, v = vTx.y, hl = vTx.z, hw = vTx.w;
float kind = vTx2.x;
float dist = length(vWPos - cameraPosition);
vec4 nz = texture(uNoise, vWPos.xz / 173.0);
vec3 base; vec2 tuv = vec2(v, u) / 9.0;
float yellow = 0.0, white = 0.0;
if (kind < 0.5) {
  base = texture(uAsph, tuv).rgb * vec3(1.02, 1.02, 1.0) * (0.9 + 0.25 * nz.r);
  pN = texture(uAsphN, tuv).rg * 2.0 - 1.0;
  yellow += band(v, -0.25, 0.25) * step(abs(u), hl - 0.5);
  yellow += band(abs(v), hw - 0.6, hw - 0.3);
  for (int k = 0; k < 2; k++) {
    float uh = k == 0 ? vHold.x : vHold.z, dh = k == 0 ? vHold.y : vHold.w;
    if (abs(dh) < 0.5) continue;
    float x = (u - uh) * dh;
    float solid = band(x, 0.0, 0.3) + band(x, 0.6, 0.9);
    float dashed = (band(x, 1.2, 1.5) + band(x, 1.8, 2.1)) * band(mod(v + 50.0, 1.8), 0.0, 0.9);
    yellow += (solid + dashed) * step(abs(v), hw - 0.2);
  }
} else {
  vec2 cuv = vWPos.xz / 8.0;
  // concrete: texture detail only up close (its pattern tiles visibly from the air), per-slab tone variation
  vec3 ct = texture(uConc, cuv).rgb, cm = textureLod(uConc, cuv, 12.0).rgb;
  float cl = dot(ct, vec3(0.3, 0.55, 0.15)) / max(dot(cm, vec3(0.3, 0.55, 0.15)), 1e-3);
  base = cm * mix(1.0, cl, mix(0.9, 0.25, smoothstep(25.0, 250.0, dist))) * (0.85 + 0.25 * nz.g);
  base *= 0.92 + 0.16 * hash12(floor(vec2(u, v) / 5.0) + 0.5);
  pN = texture(uConcN, cuv).rg * 2.0 - 1.0;
  // slab joints every 5 m
  vec2 j = abs(fract(vec2(u, v) / 5.0 + 0.5) - 0.5) * 5.0;
  base *= 1.0 - 0.12 * (1.0 - smoothstep(0.02, 0.07, min(j.x, j.y))) * (1.0 - smoothstep(60.0, 150.0, dist));
  base *= 1.0 - 0.15 * texture(uNoise, vWPos.xz / 23.0).b;
  // weathering: large faint patches (repairs / sealant / dirt) so a big apron isn't one flat tone from the air
  base *= 1.0 - 0.1 * smoothstep(0.55, 0.8, texture(uNoise, vWPos.xz / 61.0).g) + 0.05 * smoothstep(0.6, 0.85, texture(uNoise, vWPos.xz / 97.0 + 0.3).r);
  if (kind < 1.5) {
    // taxilane along the apron + parking stands (lead-in lines with stop bars) near the buildings
    float lane = hw > 60.0 ? hw - 62.0 : -hw * 0.25;
    yellow += band(v, lane - 0.2, lane + 0.2) * step(abs(u), hl - 3.0);
    float su = mod(u + hl, 40.0) - 20.0;
    float inSt = step(lane, v) * step(v, hw - 9.0) * step(abs(u), hl - 15.0);
    yellow += band(su, -0.18, 0.18) * inSt;
    yellow += band(v, hw - 11.0, hw - 10.4) * band(su, -2.5, 2.5) * step(abs(u), hl - 15.0);
    white += band(su, 7.5, 7.7) * inSt * 0.6;
    // oil / tyre / exhaust staining where aircraft stand and taxi (darker streaks along the lead-in lines)
    float stn = (1.0 - smoothstep(1.0, 6.0, abs(su))) * inSt * (0.45 + 0.55 * texture(uNoise, vWPos.xz / 7.0).r);
    float lst = (1.0 - smoothstep(0.8, 4.0, abs(v - lane))) * step(abs(u), hl - 3.0);
    base *= 1.0 - 0.2 * stn - 0.12 * lst * texture(uNoise, vWPos.xz / 13.0).g;
    white += band(abs(v), hw - 0.5, hw - 0.2);
  } else {
    // car park lines
    float su = mod(u, 2.6);
    white += band(su, 0.0, 0.12) * (step(abs(abs(v) - hw * 0.5), 2.5));
  }
}
vec3 col = base;
col = mix(col, vec3(0.85, 0.62, 0.05), clamp(yellow, 0.0, 1.0) * 0.92);
col = mix(col, vec3(0.8), clamp(white, 0.0, 1.0) * 0.9);
pN *= (1.0 - smoothstep(60.0, 300.0, dist)) * (1.0 - clamp(yellow + white, 0.0, 1.0) * 0.8);
float wet = clamp(uCloudB.z * 2.0, 0.0, 1.0);
col *= mix(1.0, 0.62, wet);
pRough = mix(0.85, 0.35, wet);
diffuseColor.rgb = col;
`;

const GR_PARS = /* glsl */ `
varying vec4 vRw; varying vec2 vDir;
uniform sampler2DArray uDiff; uniform sampler2D uNoise; uniform vec3 uAvgInv0;
vec2 pN; float pRough;
`;
const GR_VERT_PARS = 'attribute vec4 aRw; attribute vec2 aDir; varying vec4 vRw; varying vec2 vDir;';
const GR_VERT = 'vRw = aRw; vDir = aDir;';
const GR_COLOR = /* glsl */ `
float u = vRw.x, v = vRw.y, L = vRw.z, W = vRw.w;
float dist = length(vWPos - cameraPosition);
vec3 g = texture(uDiff, vec3(vWPos.xz / 4.5, 0.0)).rgb * uAvgInv0;
g = mix(vec3(1.0), g, 1.0 - smoothstep(200.0, 900.0, dist));
vec3 c = pow(vec3(0.36, 0.47, 0.20), vec3(2.2)) * g;
float stripe = step(0.5, fract(v / 9.0 + 0.5));
c *= 0.9 + 0.14 * stripe;
c *= 0.92 + 0.12 * texture(uNoise, vWPos.xz / 60.0).r;
// worn tyre tracks along the centre
c = mix(c, c * vec3(1.15, 1.05, 0.85), (1.0 - smoothstep(1.0, 5.0, abs(abs(v) - 2.0))) * 0.35);
float edge = smoothstep(W * 0.5 - 3.0, W * 0.5, abs(v));
c = mix(c, c * 0.92, edge);
pN = vec2(0.0); pRough = 0.95;
diffuseColor.rgb = c;
`;

const PAVE_NORMAL = /* glsl */ `
{
  vec3 up = vec3(0.0, 1.0, 0.0);
  vec3 along = vec3(vDir.x, 0.0, vDir.y);
  vec3 across = vec3(-vDir.y, 0.0, vDir.x);
  vec3 pw = normalize(up + (across * pN.x + along * pN.y) * 0.35);
  normal = normalize((viewMatrix * vec4(pw, 0.0)).xyz);
}
`;

// ---------------------------------------------------------------- aircraft models (static)
function aircraftGeometry(kind, seed) {
  const r = rng(seed);
  const gb = { body: new GeoBuilder(), accent: new GeoBuilder(), dark: new GeoBuilder(), glass: new GeoBuilder() };
  const add = (b, geo, pos, rot = [0, 0, 0], scale = [1, 1, 1]) => {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(...scale));
    gb[b].addGeometry(geo, m);
  };
  const cyl = (r1, r2, h, seg = 12) => new THREE.CylinderGeometry(r1, r2, h, seg);
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const sph = new THREE.SphereGeometry(1, 12, 8);
  // nose points -Z
  if (kind === 'ga' || kind === 'twin') {
    const twin = kind === 'twin';
    const len = twin ? 9.5 : 8.2, rad = twin ? 0.75 : 0.62, span = twin ? 11.5 : 11, wy = twin ? 0.6 : 1.55;
    add('body', cyl(rad * 0.6, rad, len * 0.45), [0, 1.3, -len * 0.1], [Math.PI / 2, 0, 0]);
    add('body', cyl(rad, rad * 0.25, len * 0.55), [0, 1.35, len * 0.38], [-Math.PI / 2, 0, 0]);
    add('body', sph, [0, 1.3, -len * 0.33], [0, 0, 0], [rad * 0.6, rad * 0.6, rad * 0.9]);
    add('glass', box(rad * 1.7, rad * 0.8, 1.6), [0, 1.3 + rad * 0.55, -len * 0.08]);
    add('body', box(span, 0.14, 1.5), [0, wy, 0.1]);
    add('accent', box(span * 0.98, 0.15, 0.25), [0, wy, -0.55]);
    add('body', box(3.4, 0.1, 1.0), [0, 1.5, len * 0.62]);
    add('accent', box(0.1, 1.5, 1.3), [0, 2.1, len * 0.6], [0.3, 0, 0]);
    if (!twin) { add('dark', box(0.08, 1.3, 0.08), [1.0, 0.95, 0.1], [0, 0, 0.6]); add('dark', box(0.08, 1.3, 0.08), [-1.0, 0.95, 0.1], [0, 0, -0.6]); }
    if (twin) for (const sx of [-2.1, 2.1]) { add('body', cyl(0.35, 0.4, 2.4), [sx, wy, -0.5], [Math.PI / 2, 0, 0]); add('dark', box(1.9, 0.06, 0.1), [sx, wy, -1.75]); }
    else add('dark', box(1.9, 0.08, 0.06), [0, 1.3, -len * 0.39]);
    for (const p of [[0, 0.3, -len * 0.3], [1.2, 0.3, 0.4], [-1.2, 0.3, 0.4]]) add('dark', cyl(0.3, 0.3, 0.16, 10), p, [0, 0, Math.PI / 2]);
  } else {
    const big = kind === 'jet', tp = kind === 'turboprop', bj = kind === 'bizjet';
    const len = big ? 37 : tp ? 27 : 16, rad = big ? 2.0 : tp ? 1.4 : 0.95, span = big ? 34 : tp ? 27 : 15;
    const fy = big ? 3.6 : tp ? 2.6 : 1.9;
    add('body', cyl(rad, rad, len * 0.62, 16), [0, fy, -len * 0.02], [Math.PI / 2, 0, 0]);
    add('body', sph, [0, fy, -len * 0.33], [0, 0, 0], [rad, rad, rad * 2.2]);
    add('body', cyl(rad, rad * 0.25, len * 0.3, 16), [0, fy + rad * 0.3, len * 0.44], [-Math.PI / 2, 0, 0]);
    add('glass', box(rad * 1.2, rad * 0.35, rad * 0.6), [0, fy + rad * 0.45, -len * 0.4]);
    const wy = tp ? fy + rad * 0.9 : fy - rad * 0.55;
    add('body', box(span, rad * 0.18, rad * 2.6), [0, wy, len * 0.04], [0, 0, 0]);
    add('accent', box(rad * 0.15, rad * 3.2, rad * 2.8), [0, fy + rad * 2.2, len * 0.43], [0.45, 0, 0]);
    add('body', box(span * 0.36, rad * 0.12, rad * 1.5), [0, tp ? fy + rad * 3.6 : fy + rad * 0.3, len * 0.47]);
    if (big) for (const sx of [-span * 0.18, span * 0.18]) { add('body', cyl(rad * 0.55, rad * 0.5, rad * 2.0, 14), [sx, wy - rad * 0.65, -len * 0.04], [Math.PI / 2, 0, 0]); add('dark', cyl(rad * 0.45, rad * 0.45, 0.1, 14), [sx, wy - rad * 0.65, -len * 0.04 - rad], [Math.PI / 2, 0, 0]); }
    if (tp) for (const sx of [-span * 0.16, span * 0.16]) { add('body', cyl(rad * 0.35, rad * 0.3, rad * 3.2, 12), [sx, wy - rad * 0.2, -len * 0.06], [Math.PI / 2, 0, 0]); add('dark', box(rad * 2.6, 0.08, 0.15), [sx, wy - rad * 0.2, -len * 0.06 - rad * 1.65]); }
    if (bj) for (const sx of [-rad * 1.3, rad * 1.3]) add('body', cyl(rad * 0.4, rad * 0.35, rad * 2.4, 12), [sx, fy + rad * 0.3, len * 0.25], [Math.PI / 2, 0, 0]);
    add('accent', box(rad * 2.02, rad * 0.25, len * 0.6), [0, fy - rad * 0.1, 0]);
    for (const p of [[0, rad * 0.4, -len * 0.32], [rad * 1.3, rad * 0.4, len * 0.05], [-rad * 1.3, rad * 0.4, len * 0.05]]) {
      add('dark', cyl(rad * 0.28, rad * 0.28, rad * 0.3, 10), p, [0, 0, Math.PI / 2]);
      add('dark', box(0.15, fy - rad - p[1] + 0.2, 0.15), [p[0], (fy - rad + p[1]) / 2 + 0.1, p[2]]);
    }
  }
  return gb;
}

// ---------------------------------------------------------------- builder
export class AirportBuilder {
  constructor(ctx) {
    this.ctx = ctx; // { gen, quality, tex: { asph, asphN, conc, concN, terrain(diff arr, avg) }, materials, lights }
    this.group = new THREE.Group();
    this.group.name = 'airports';
    this.windsocks = [];
    this.details = [];
  }

  build(airports) {
    const designators = [];
    for (const a of airports) for (const r of a._rw) if (r.surface !== 'grass') { r._d0 = designators.push(r.ends[0]) - 1; r._d1 = designators.push(r.ends[1]) - 1; }
    this.atlas = makeDesignatorAtlas(designators);
    const { tex } = this.ctx;
    const common = { uAsph: { value: tex.asph }, uAsphN: { value: tex.asphN }, uNoise: { value: tex.noise } };
    const rwMat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0 });
    this.rwUniforms = Object.assign({ uDesig: { value: this.atlas }, uConc: { value: tex.conc }, uRwTone: { value: new THREE.Vector4(1, 1, 1, 0) } }, common);
    extendStandard(rwMat, { uniforms: this.rwUniforms, vertexPars: RW_VERT_PARS, vertexMain: RW_VERT, fragPars: RW_PARS, color: RW_COLOR, rough: 'roughnessFactor = pRough;', normal: PAVE_NORMAL, depthBias: 0.996, key: 'runway' });
    const txMat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0 });
    extendStandard(txMat, { uniforms: Object.assign({ uConc: { value: tex.conc }, uConcN: { value: tex.concN } }, common), vertexPars: TX_VERT_PARS, vertexMain: TX_VERT, fragPars: TX_PARS, color: TX_COLOR, rough: 'roughnessFactor = pRough;', normal: PAVE_NORMAL, depthBias: 0.9975, key: 'taxi' });
    const grMat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
    extendStandard(grMat, { uniforms: { uDiff: { value: tex.terrain.diff }, uNoise: { value: tex.noise }, uAvgInv0: { value: new THREE.Vector3(1 / tex.terrain.avg[0].r, 1 / tex.terrain.avg[0].g, 1 / tex.terrain.avg[0].b) } }, vertexPars: GR_VERT_PARS, vertexMain: GR_VERT, fragPars: GR_PARS, color: GR_COLOR, rough: 'roughnessFactor = pRough;', normal: PAVE_NORMAL, depthBias: 0.9985, key: 'grassrw' });
    this.mats = { rwMat, txMat, grMat };
    const acMats = this._aircraftMaterials();
    this.acGeo = {};
    for (const a of airports) this._buildAirport(a, acMats);
    return this.group;
  }

  _aircraftMaterials() {
    const mk = (c, r = 0.4, m = 0.1) => { const x = new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m }); extendStandard(x, { key: 'plain' }); return x; };
    return { body: mk(0xf1f1ef, 0.35, 0.1), dark: mk(0x2a2c2e, 0.6, 0.2), glass: mk(0x1c2a36, 0.1, 0.6), accents: [mk(0x1d4f9c), mk(0xb5281e), mk(0x1f7a3f), mk(0xd7a10b), mk(0x5a2a7a)] };
  }

  _buildAirport(a, acMats) {
    const { gen, lights } = this.ctx;
    const ag = new THREE.Group();
    ag.position.set(a.x, 0, a.z);
    ag.name = a.id;
    this.group.add(ag);
    const ox = a.x, oz = a.z, elev = a.elev;
    const rw = { p: [], n: [], rw: [], rw2: [], rw3: [], dir: [], idx: [] };
    const gr = { p: [], n: [], rw: [], dir: [], idx: [] };
    const tx = { p: [], n: [], tx: [], tx2: [], hold: [], dir: [], idx: [] };
    // oriented quad helper (cx, cz world), heading, length, width, y; attr(u,v) callback per corner
    const quad = (B, p, y, attrs, segU = 1) => {
      const f = frame(p.heading);
      const base = B.p.length / 3;
      const hl = p.length / 2, hw = p.width / 2;
      for (let i = 0; i <= segU; i++) {
        const uu = -hl + (2 * hl * i) / segU;
        for (const vv of [-hw, hw]) {
          B.p.push(p.cx - ox + f.dx * uu + f.rx * vv, y, p.cz - oz + f.dz * uu + f.rz * vv);
          B.n.push(0, 1, 0);
          B.dir.push(f.dx, f.dz);
          attrs(uu, vv);
        }
      }
      for (let i = 0; i < segU; i++) {
        const k = base + i * 2;
        // vertices: k (u_i,-hw) k+1 (u_i,+hw) k+2 (u_i+1,-hw) k+3 (u_i+1,+hw)
        B.idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    };
    const fixWinding = (B) => {
      // ensure faces point up
      for (let i = 0; i < B.idx.length; i += 3) {
        const [a0, b0, c0] = [B.idx[i], B.idx[i + 1], B.idx[i + 2]];
        const ax = B.p[a0 * 3], az = B.p[a0 * 3 + 2], bx = B.p[b0 * 3], bz = B.p[b0 * 3 + 2], cx = B.p[c0 * 3], cz = B.p[c0 * 3 + 2];
        const ny = (cz - az) * (bx - ax) - (cx - ax) * (bz - az);
        if (ny > 0) { B.idx[i + 1] = c0; B.idx[i + 2] = b0; }
      }
    };
    const runwaysPaved = a._paved.filter((p) => p.kind === 'runway');
    for (const p of a._paved) {
      if (p.kind === 'runway') {
        const r = p.rw, L = r.length, W = r.width;
        if (r.surface === 'grass') {
          quad(gr, p, p.top, (uu, vv) => gr.rw.push(uu + L / 2, vv, L, W), 8);
          continue;
        }
        const letters = r.ends.map((e) => (/[LRC]/.test(e) ? 1 : 0));
        const precision = r.spec.ils && (r.spec.ils[0] || r.spec.ils[1]) ? 1 : 0;
        const dsp = r.disp || [0, 0], conc = r.surface === 'concrete' && r.disp ? 1 : 0; // (earth runways carry disp; island runways keep their look)
        quad(rw, p, p.top, (uu, vv) => { rw.rw.push(uu + L / 2, vv, L, W); rw.rw2.push(r._d0, r._d1, precision, letters[0] + 2 * letters[1]); rw.rw3.push(dsp[0], dsp[1], conc, 0); }, Math.ceil(L / 100));
      } else {
        const f = frame(p.heading);
        const holds = [];
        if (p.kind === 'taxiway') {
          let inside = null;
          for (let u = -p.length / 2; u <= p.length / 2; u += 1) {
            const x = p.cx + f.dx * u, z = p.cz + f.dz * u;
            let z0 = false;
            for (const q of runwaysPaved) {
              const hd = q.rw.width >= 40 ? 75 : 45;
              if (inRect({ ...q, length: q.length + 60, width: q.width + 2 * hd }, x, z)) { z0 = true; break; }
            }
            if (inside !== null && z0 !== inside) holds.push(z0 ? [u - 1, 1] : [u, -1]);
            inside = z0;
          }
        }
        const h = [0, 0, 0, 0];
        holds.slice(0, 2).forEach((hh, i) => { h[i * 2] = hh[0]; h[i * 2 + 1] = hh[1]; });
        const kind = p.kind === 'apron' ? 1 : p.kind === 'carpark' ? 2 : 0;
        quad(tx, p, p.top, (uu, vv) => { tx.tx.push(uu, vv, p.length / 2, p.width / 2); tx.tx2.push(kind, 0, 0, 0); tx.hold.push(...h); }, Math.max(1, Math.ceil(p.length / 150)));
      }
    }
    // car parks (decals) from building specs
    const s = a._spec, toW = a._toW;
    for (const b of s.buildings) if (b.type === 'carpark') {
      const [cx, cz] = toW(b.u, b.v);
      const p = { cx, cz, heading: s.heading, length: b.w, width: b.d, top: elev + 0.03 };
      quad(tx, p, p.top, (uu, vv) => { tx.tx.push(uu, vv, p.length / 2, p.width / 2); tx.tx2.push(2, 0, 0, 0); tx.hold.push(0, 0, 0, 0); });
    }
    const mkGeo = (B, attrs) => {
      fixWinding(B);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(B.p, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(B.n, 3));
      g.setAttribute('aDir', new THREE.Float32BufferAttribute(B.dir, 2));
      for (const [name, key, n] of attrs) g.setAttribute(name, new THREE.Float32BufferAttribute(B[key], n));
      g.setIndex(B.idx);
      g.computeBoundingSphere();
      return g;
    };
    if (rw.idx.length) { const m = new THREE.Mesh(mkGeo(rw, [['aRw', 'rw', 4], ['aRw2', 'rw2', 4], ['aRw3', 'rw3', 4]]), this.mats.rwMat); m.receiveShadow = true; ag.add(m); }
    if (gr.idx.length) { const m = new THREE.Mesh(mkGeo(gr, [['aRw', 'rw', 4]]), this.mats.grMat); m.receiveShadow = true; ag.add(m); }
    if (tx.idx.length) { const m = new THREE.Mesh(mkGeo(tx, [['aTx', 'tx', 4], ['aTx2', 'tx2', 4], ['aHold', 'hold', 4]]), this.mats.txMat); m.receiveShadow = true; ag.add(m); }

    // ---- buildings & objects
    const batch = new MeshBatch(this.ctx.materials);
    const L = (u, v) => { const [x, z] = toW(u, v); return [x - ox, z - oz]; };
    const yawBase = -s.heading * DEG; // local box x axis = runway-perpendicular? we align box width (x) with u
    const yawU = (Math.PI / 2) - s.heading * DEG; // rotate so local x points along u (heading)
    const r = rng(a.id.charCodeAt(1) * 31 + a.id.charCodeAt(2));
    for (const b of s.buildings) {
      const [x, z] = L(b.u, b.v);
      if (b.type === 'terminal') {
        const mat = b.big ? 'glass' : 'office';
        batch.get(mat).walls(x, z, elev, b.w, b.d, b.h, yawU, r(), 0, 12, 2);
        batch.get('roofFlat').flatRoof(x, z, elev + b.h, b.w, b.d, yawU);
        // canopy along the airside
        const [cx2, cz2] = L(b.u, b.v - b.d / 2 - 4);
        batch.get('concrete').walls(cx2, cz2, elev + b.h * 0.55, b.w * 0.9, 8, 0.6, yawU);
        batch.get('roofFlat').flatRoof(cx2, cz2, elev + b.h * 0.55 + 0.6, b.w * 0.9, 8, yawU);
        // rooftop units
        for (let k = 0; k < (b.big ? 8 : 3); k++) {
          const [rx, rz] = L(b.u + (r() - 0.5) * b.w * 0.8, b.v + (r() - 0.5) * b.d * 0.6);
          batch.get('concrete').walls(rx, rz, elev + b.h, 4 + r() * 6, 3 + r() * 4, 2 + r() * 2, yawU);
          batch.get('roofFlat').flatRoof(rx, rz, elev + b.h + 3, 0.1, 0.1, yawU);
        }
        if (b.big) {
          // jet bridges
          for (let k = 0; k < 5; k++) {
            const [jx, jz] = L(b.u - 230 + k * 110 + 20, b.v - b.d / 2 - 14);
            batch.get('metalGrey').walls(jx, jz, elev + 4, 3.2, 22, 3, yawU);
            batch.get('metalGrey').flatRoof(jx, jz, elev + 7, 3.2, 22, yawU);
          }
          // second floor block / control centre
          const [px, pz] = L(b.u, b.v + 10);
          batch.get('office').walls(px, pz, elev + b.h, b.w * 0.4, b.d * 0.5, 8, yawU, r());
          batch.get('roofFlat').flatRoof(px, pz, elev + b.h + 8, b.w * 0.4, b.d * 0.5, yawU);
        }
      } else if (b.type === 'office') {
        batch.get('office').walls(x, z, elev, b.w, b.d, b.h, yawU, r(), 0, 12, 2);
        batch.get('roofFlat').flatRoof(x, z, elev + b.h, b.w, b.d, yawU);
      } else if (b.type === 'tower') {
        const shaft = new THREE.CylinderGeometry(2.4, 3.2, b.h - 5, 16, 1, true);
        batch.get('concrete').addGeometry(shaft, new THREE.Matrix4().makeTranslation(x, elev + (b.h - 5) / 2, z));
        const base = new THREE.BoxGeometry(14, 6, 10);
        batch.get('office').walls(x + 6, z, elev, 14, 10, 6, yawU, 0.3);
        batch.get('roofFlat').flatRoof(x + 6, z, elev + 6, 14, 10, yawU);
        base.dispose();
        const cab = new THREE.CylinderGeometry(5.2, 4.2, 4, 8, 1, true);
        batch.get('towerGlass').addGeometry(cab, new THREE.Matrix4().makeTranslation(x, elev + b.h - 3, z));
        const floor = new THREE.CylinderGeometry(4.6, 3.6, 1.2, 8);
        batch.get('concrete').addGeometry(floor, new THREE.Matrix4().makeTranslation(x, elev + b.h - 5.6, z));
        const cap = new THREE.CylinderGeometry(5.8, 5.6, 0.8, 8);
        batch.get('dark').addGeometry(cap, new THREE.Matrix4().makeTranslation(x, elev + b.h - 0.6, z));
        const ant = new THREE.CylinderGeometry(0.08, 0.12, 6, 5);
        batch.get('metalGrey').addGeometry(ant, new THREE.Matrix4().makeTranslation(x + 1.5, elev + b.h + 3, z));
        lights.add([x + ox + 1.5, elev + b.h + 6.2, z + oz], [1, 0.05, 0.02], 0.5, 3, MODE.STEADY, 0, 0);
      } else if (b.type === 'hangar') {
        batch.get('hangar').walls(x, z, elev, b.w, b.d, b.h * 0.65, yawU, 0, 0, 12, 1);
        // arched roof: half cylinder along local z (depth)
        const arch = new THREE.CylinderGeometry(1, 1, 1, 18, 1, true, -Math.PI / 2, Math.PI);
        const m = new THREE.Matrix4().compose(new THREE.Vector3(x, elev + b.h * 0.65, z),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, yawU, 0, 'YXZ')), new THREE.Vector3(b.w / 2, b.d, b.h * 0.35));
        batch.get('hangar').addGeometry(arch, m);
        // big door on the airside (towards -v)
        const [dx, dz] = L(b.u, b.v - b.d / 2 - 0.15);
        batch.get('hangarDoor').walls(dx, dz, elev, b.w * 0.8, 0.3, b.h * 0.6, yawU, 0, 0, 12);
        lights.add([dx + ox, elev + b.h * 0.62, dz + oz], [1, 0.8, 0.55], 0.6, 2.5, MODE.STEADY, 0, 0);
      } else if (b.type === 'shelter') {
        // hardened aircraft shelter: low concrete barrel vault over the whole depth, blast door on the airside (-v)
        const arch = new THREE.CylinderGeometry(1, 1, 1, 20, 1, true, -Math.PI / 2, Math.PI);
        const m = new THREE.Matrix4().compose(new THREE.Vector3(x, elev, z),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, yawU, 0, 'YXZ')), new THREE.Vector3(b.w / 2, b.d, b.h));
        batch.get('concrete').addGeometry(arch, m);
        const [bx, bz] = L(b.u, b.v + b.d / 2 + 0.5); // closed back wall
        batch.get('concrete').walls(bx, bz, elev, b.w, 1, b.h * 0.9, yawU);
        const [dx, dz] = L(b.u, b.v - b.d / 2 - 0.4);
        batch.get('hangarDoor').walls(dx, dz, elev, b.w * 0.82, 0.8, b.h * 0.78, yawU, 0, 0, 12);
        batch.get('concrete').walls(dx, dz, elev + b.h * 0.78, b.w * 0.86, 1.2, b.h * 0.12, yawU);
      } else if (b.type === 'gse') {
        const c = Math.cos(yawU), sn = Math.sin(yawU);
        const toWorld = (lx, ly, lz) => [x + lx * c + lz * sn + ox, elev + ly, z - lx * sn + lz * c + oz];
        const gg = buildGseGarage(b, a.id, lights, toWorld);
        gg.position.set(x, elev, z);
        gg.rotation.y = yawU;
        ag.add(gg);
      } else if (b.type === 'shed') {
        batch.get('industrial').walls(x, z, elev, b.w, b.d, b.h, yawU, r(), 0, 12, 1);
        batch.get('roofTile3').gableRoof(x, z, elev + b.h, b.w, b.d, 2.5, yawU);
        batch.get('industrial').gableEnds(x, z, elev + b.h, b.w, b.d, 2.5, yawU);
      } else if (b.type === 'fuel') {
        for (const k of [-1, 1]) {
          const tank = new THREE.CylinderGeometry(1.6, 1.6, 9, 16);
          const [tx2, tz2] = L(b.u + k * 2.2, b.v);
          const m = new THREE.Matrix4().compose(new THREE.Vector3(tx2, elev + 1.9, tz2), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yawU, Math.PI / 2, 'YXZ')), new THREE.Vector3(1, 1, 1));
          batch.get('white').addGeometry(tank, m);
        }
        batch.get('red').walls(x, z + 0.01, elev, 2, 2, 2.2, yawU);
      }
    }
    // PAPI housings, windsocks, beacon poles
    const papiGeo = new THREE.BoxGeometry(1.2, 0.7, 0.9);
    for (const R of a._rw) {
      const f = frame(R.heading), L2 = R.length, W2 = R.width;
      const th = [[R.cx - f.dx * L2 / 2, R.cz - f.dz * L2 / 2], [R.cx + f.dx * L2 / 2, R.cz + f.dz * L2 / 2]];
      const spec = R.spec;
      const grass = R.surface === 'grass';
      for (let e = 0; e < 2; e++) {
        const sg = e === 0 ? 1 : -1;
        const dx = f.dx * sg, dz = f.dz * sg, rx = f.rx * sg, rz = f.rz * sg; // landing direction & right
        const [tx0, tz0] = th[e];
        const P = (sAlong, tLat, y) => [tx0 + dx * sAlong + rx * tLat, y, tz0 + dz * sAlong + rz * tLat];
        const toApp = [-dx, 0, -dz];
        if (grass) {
          // white markers along the edges and at the threshold
          for (let k = -2; k <= 2; k++) {
            const q = P(1, k * W2 / 5, elev);
            batch.get('white').addGeometry(new THREE.BoxGeometry(1.4, 0.35, 0.9), new THREE.Matrix4().makeTranslation(q[0] - ox, elev + 0.17, q[2] - oz));
          }
          continue;
        }
        // threshold (green to approach) and runway end lights (red to departing traffic of the other end)
        const nTh = Math.max(4, Math.round(W2 / 3));
        for (let k = 0; k <= nTh; k++) {
          const tl = -W2 / 2 + (W2 * k) / nTh;
          lights.add(P(-1.5, tl, elev + 0.25), [0.15, 1, 0.3], 0.35, 3, MODE.DIR, 0, 0, toApp);
          lights.add(P(-1.5, tl, elev + 0.25), [1, 0.08, 0.03], 0.35, 2.5, MODE.DIR, 0, 0, [dx, 0, dz]);
        }
        // PAPI on the left side
        if (spec.papi && spec.papi[e]) {
          const ang = [3.5, 3.1667, 2.8333, 2.5];
          for (let k = 0; k < 4; k++) {
            const q = P(Math.min(300, L2 * 0.25), -(W2 / 2 + 15 + k * 9), elev + 0.75);
            lights.add(q, [1, 1, 1], 0.55, 5, MODE.PAPI, ang[k], 1, toApp);
            batch.get('dark').addGeometry(papiGeo, new THREE.Matrix4().makeRotationY(-R.heading * DEG).setPosition(q[0] - ox, elev + 0.35, q[2] - oz));
          }
        }
        // approach lighting system (MALSR-like)
        if (spec.als && spec.als[e]) {
          for (let d = 60; d <= 720; d += 60) {
            const gy = (x, z) => Math.max(gen.surface(x, z), 0, elev - 0.02 * d) + 1.2; // (falling ground, sea: on masts, near the level of the runway)
            if (d <= 420) {
              for (let k = -2; k <= 2; k++) { const q = P(-d, k * 1.0, 0); q[1] = gy(q[0], q[2]); lights.add(q, [1, 0.95, 0.85], 0.45, 4, MODE.DIR, 0, 0.25, toApp); }
              if (d === 300) for (let k = 3; k <= 10; k++) for (const sgn of [-1, 1]) { const q = P(-d, sgn * k * 1.5, 0); q[1] = gy(q[0], q[2]); lights.add(q, [1, 0.95, 0.85], 0.45, 4, MODE.DIR, 0, 0.25, toApp); }
            } else {
              const q = P(-d, 0, 0); q[1] = gy(q[0], q[2]) + 0.3;
              lights.add(q, [1, 1, 1], 0.6, 12, MODE.FLASH, (720 - d) / 60 * 0.08, 0.6, toApp);
            }
            // light bars on posts
            const q = P(-d, 0, 0), y0 = Math.max(gen.surface(q[0], q[2]), 0) - 0.2, y1 = gy(q[0], q[2]), wide = y1 - y0 > 3 ? 0.4 : 0.15;
            batch.get('metalGrey').addGeometry(new THREE.BoxGeometry(wide, y1 - y0, wide), new THREE.Matrix4().makeTranslation(q[0] - ox, (y0 + y1) / 2, q[2] - oz));
          }
        }
      }
      // edge lights
      if (!grass) {
        const n = Math.round(L2 / 60);
        for (let k = 0; k <= n; k++) for (const sv of [-1, 1]) {
          const along = -L2 / 2 + (L2 * k) / n;
          const yel = spec.ils && (spec.ils[0] || spec.ils[1]) && (along > L2 / 2 - 600);
          lights.add([R.cx + f.dx * along + f.rx * sv * (W2 / 2 + 1.5), elev + 0.35, R.cz + f.dz * along + f.rz * sv * (W2 / 2 + 1.5)],
            yel ? [1, 0.75, 0.3] : [1, 0.92, 0.75], 0.32, 2.2, MODE.STEADY, 0, 0);
        }
        if (W2 >= 44) for (let along = -L2 / 2 + 15; along < L2 / 2; along += 15) lights.add([R.cx + f.dx * along, elev + 0.12, R.cz + f.dz * along], [1, 0.95, 0.85], 0.2, 1.2, MODE.STEADY, 0, 0);
      }
    }
    // taxiway edge lights (blue)
    for (const p of a._paved) {
      if (p.kind !== 'taxiway') continue;
      const f = frame(p.heading);
      const n = Math.max(1, Math.round(p.length / 30));
      for (let k = 0; k <= n; k++) for (const sv of [-1, 1]) {
        const along = -p.length / 2 + (p.length * k) / n;
        const x = p.cx + f.dx * along + f.rx * sv * (p.width / 2 + 1), z = p.cz + f.dz * along + f.rz * sv * (p.width / 2 + 1);
        if (a._paved.some((q) => q !== p && inRect(q, x, z, 0.5))) continue;
        lights.add([x, elev + 0.3, z], [0.1, 0.25, 1.0], 0.22, 1.6, MODE.STEADY, 0, 0);
      }
    }
    // apron floodlight masts
    for (const p of a._paved) {
      if (p.kind !== 'apron') continue;
      const f = frame(p.heading);
      const n = Math.max(1, Math.round(p.length / 120));
      for (let k = 0; k <= n; k++) {
        const along = -p.length / 2 + (p.length * k) / n;
        const x = p.cx + f.dx * along + f.rx * (p.width / 2 + 3), z = p.cz + f.dz * along + f.rz * (p.width / 2 + 3);
        batch.get('metalGrey').addGeometry(new THREE.CylinderGeometry(0.2, 0.3, 22, 6), new THREE.Matrix4().makeTranslation(x - ox, elev + 11, z - oz));
        lights.add([x, elev + 22.3, z], [1, 0.82, 0.6], 2.0, 6, MODE.STEADY, 0, 0);
      }
    }
    if (s.beacon) {
      const [bx, bz] = L(s.beacon[0], s.beacon[1]);
      batch.get('metalGrey').addGeometry(new THREE.CylinderGeometry(0.25, 0.35, 14, 6), new THREE.Matrix4().makeTranslation(bx, elev + 7, bz));
      lights.add([bx + ox, elev + 14.5, bz + oz], [1, 1, 1], 1.2, 10, MODE.BEACON, 0, 0, [0.1, 1.0, 0.3]);
    }
    for (const ws of s.windsocks || []) {
      const [wx, wz] = L(ws[0], ws[1]);
      batch.get('white').addGeometry(new THREE.CylinderGeometry(0.06, 0.08, 6, 6), new THREE.Matrix4().makeTranslation(wx, elev + 3, wz));
      this.windsocks.push(this._windsock(ag, wx, elev + 5.9, wz));
      lights.add([wx + ox, elev + 6.4, wz + oz], [1, 0.9, 0.7], 0.4, 1.2, MODE.STEADY, 0, 0);
    }
    for (const m of batch.meshes()) ag.add(m);

    // parked aircraft
    const accents = acMats.accents;
    s.parked.forEach((pk, i) => {
      const key = pk.kind;
      if (!this.acGeo[key]) {
        const gb = aircraftGeometry(key, 7);
        this.acGeo[key] = { body: gb.body.build(), accent: gb.accent.build(), dark: gb.dark.build(), glass: gb.glass.build() };
      }
      const G = this.acGeo[key];
      const grp = new THREE.Group();
      const [px, pz] = L(pk.u, pk.v);
      grp.position.set(px, elev, pz);
      grp.rotation.y = -(s.heading + pk.rot - 90) * DEG;
      for (const [part, mat] of [['body', acMats.body], ['accent', accents[(i + a.id.length) % accents.length]], ['dark', acMats.dark], ['glass', acMats.glass]]) {
        if (!G[part]) continue;
        const m = new THREE.Mesh(G[part], mat);
        m.castShadow = true; m.receiveShadow = true;
        grp.add(m);
      }
      ag.add(grp);
    });
    // batch the static props (GSE garage, parked aircraft, …) by material: ~400 → ~60 draw calls per airport
    mergeStatic(ag);
    // distance LOD: small props (GSE, parked aircraft, PAPI boxes, windsocks…) are hidden when the camera is far away
    const det = [];
    for (const c of ag.children) {
      if (c.material === this.mats.rwMat || c.material === this.mats.txMat || c.material === this.mats.grMat) continue;
      let r = 0;
      if (c.isMesh) { if (!c.geometry.boundingSphere) c.geometry.computeBoundingSphere(); r = c.geometry.boundingSphere.radius; }
      if (r < 150) det.push(c);
    }
    this.details.push({ x: a.x, z: a.z, list: det, on: true });
  }

  _windsock(parent, x, y, z) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    const sock = this._sock ? this._sock.clone() : (this._sock = this._sockMesh()), pivot = new THREE.Group(); // (all of one material: 194 of them in Türkiye)
    pivot.add(sock);
    g.add(pivot);
    parent.add(g);
    return { g, pivot, flutter: Math.random() * 10 };
  }
  _sockMesh() {
    const c = document.createElement('canvas'); c.width = 64; c.height = 8;
    const ctx = c.getContext('2d');
    for (let i = 0; i < 5; i++) { ctx.fillStyle = i % 2 ? '#f4f4f4' : '#ff5a12'; ctx.fillRect(i * 64 / 5, 0, 64 / 5 + 1, 8); }
    const mat = new THREE.MeshStandardMaterial({ map: canvasTexture(c, { clamp: true }), roughness: 0.8, side: THREE.DoubleSide });
    extendStandard(mat, { key: 'sock' });
    const geo = new THREE.CylinderGeometry(0.18, 0.45, 3.6, 10, 1, true);
    geo.rotateZ(Math.PI / 2); // along +x, wide end at -x? (cylinder top radius at +y -> after rotZ top at -x)
    geo.translate(1.8, 0, 0);
    // fix uv so stripes run along the sock
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, 1 - uv.getY(i), uv.getX(i));
    const sock = new THREE.Mesh(geo, mat);
    sock.castShadow = true;
    sock.userData.noMerge = true; // animated
    return sock;
  }

  update(dt, time, windDir, windKt, cam = null, detailDist = 0) {
    if (cam && detailDist) for (const d of this.details) {
      const dist = Math.hypot(cam.x - d.x, cam.z - d.z) + Math.max(0, cam.y) * 0.5;
      const on = d.on ? dist < detailDist * 1.1 : dist < detailDist;
      if (on !== d.on) { d.on = on; for (const c of d.list) c.visible = on; }
    }
    // sock points downwind: wind FROM windDir -> towards windDir+180
    const to = (windDir + 180) * DEG;
    const droop = Math.max(0, 1 - windKt / 15) * 1.25;
    for (const w of this.windsocks) {
      if (!w.g.visible) continue; // (194 of them in Türkiye)
      const fl = Math.sin(time * 7 + w.flutter) * 0.05 * Math.min(1, windKt / 5);
      // local +x of sock -> direction (sin(to), -cos(to)) in world xz
      w.g.rotation.y = Math.atan2(Math.cos(to), Math.sin(to)) + fl;
      w.pivot.rotation.z = -droop + fl * 0.5;
    }
  }
}
