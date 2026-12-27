// Trees drawn as impostors: one camera-facing quad per tree, showing a scanned tree (Poly Haven, CC0) photographed from
// 8 x 8 directions of the upper hemisphere (tools/trees/bake.mjs -> assets/trees). The three nearest views are blended,
// the normals are baked too, so sun direction, night and haze work as for real geometry. Two triangles per tree.
import * as THREE from 'three';
import { extendStandard } from './shaderlib.js';

const DIR = new URL('../../assets/trees/', import.meta.url).href;
const SETS = { con: ['pine_a', 'pine_b', 'fir_a'], dec: ['broad_a', 'broad_b'] }, NAMES = [...SETS.con, ...SETS.dec], NL = NAMES.length;

// mean crown reflectance (linear) of each species in the picture; the scans differ a lot (pine needles nearly black)
const TONE = [[0.041, 0.052, 0.020], [0.045, 0.057, 0.022], [0.043, 0.058, 0.023], [0.056, 0.074, 0.023], [0.060, 0.078, 0.026]];

const VPARS = /* glsl */ `
#define TI_N 8.0
attribute float aSet;
uniform vec4 uTi[${NL}]; // R (bounding radius / height), colour gain
flat varying vec4 vTf0; flat varying vec2 vTf1; flat varying vec3 vTw; flat varying vec4 vTr; flat varying vec3 vTg; // frames, weights, yaw cos / sin + layer + tint, gain
varying vec4 vTa; varying vec2 vTb;
vec2 tiGrid(vec3 d) { d.y = max(d.y, 0.02); vec2 p = d.xz / (abs(d.x) + d.y + abs(d.z)); return (vec2(p.x + p.y, p.x - p.y) * 0.5 + 0.5) * (TI_N - 1.0); }
vec3 tiDir(vec2 f) { vec2 u = f / (TI_N - 1.0) * 2.0 - 1.0; vec3 d = vec3((u.x + u.y) * 0.5, 0.0, (u.x - u.y) * 0.5); d.y = 1.0 - abs(d.x) - abs(d.z); return normalize(d); }
vec3 tiRight(vec3 d) { return d.y > 0.999 ? vec3(1.0, 0.0, 0.0) : normalize(cross(vec3(0.0, 1.0, 0.0), d)); }
vec2 tiUv(vec3 o, vec3 rd, vec2 f, float R) { vec3 d = tiDir(f), r = tiRight(d), h = o + rd * (dot(-o, d) / dot(rd, d)); return vec2(dot(h, r), dot(h, cross(d, r))) / R * 0.5 + 0.5; }
`;
// after begin_vertex: 'transformed' = quad corner in the tree's own space (height 1, foot at 0)
const VMAIN = /* glsl */ `
{
  mat4 iM = instanceMatrix;
  vec3 sc = vec3(length(iM[0].xyz), length(iM[1].xyz), length(iM[2].xyz)), wo = (modelMatrix * vec4(iM[3].xyz, 1.0)).xyz;
  mat3 Rm = mat3(iM[0].xyz / sc.x, iM[1].xyz / sc.y, iM[2].xyz / sc.z);
  float h = fract(sin(dot(iM[3].xz, vec2(12.9898, 78.233))) * 43758.5453), n = aSet < 0.5 ? ${SETS.con.length}.0 : ${SETS.dec.length}.0;
  int L = int((aSet < 0.5 ? 0.0 : ${SETS.con.length}.0) + min(n - 1.0, floor(h * n)));
  vTg = uTi[L].yzw; float R = uTi[L].x; vec3 C = vec3(0.0, 0.5, 0.0);
  bool ortho = projectionMatrix[2][3] == 0.0;
  vec3 zv = vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]), eye = -(transpose(mat3(viewMatrix)) * viewMatrix[3].xyz);
  vec3 o = ortho ? normalize(transpose(Rm) * zv / sc) * 100.0 : transpose(Rm) * (eye - wo) / sc - C; // eye from the crown centre
  float dl = length(o); vec3 D = o / dl, r = tiRight(D), u = cross(D, r);
  float k = ortho ? 1.0 : clamp(dl / sqrt(max(dl * dl - R * R, 0.05)), 1.0, 2.5);
  vec3 P = (r * position.x + u * position.y) * R * k, rd = ortho ? -D : P - o, ro = ortho ? P : o; // (parallel light: every corner has its own ray)
  vec2 g = tiGrid(D), c = min(floor(g), vec2(TI_N - 2.0)), f = g - c; vec2 f0, f1, f2; vec3 w;
  if (f.x + f.y < 1.0) { f0 = c; f1 = c + vec2(1.0, 0.0); f2 = c + vec2(0.0, 1.0); w = vec3(1.0 - f.x - f.y, f.x, f.y); }
  else { f0 = c + 1.0; f1 = c + vec2(0.0, 1.0); f2 = c + vec2(1.0, 0.0); w = vec3(f.x + f.y - 1.0, 1.0 - f.x, 1.0 - f.y); }
  if (ortho || dl * sc.y > 1100.0) { if (w.y > w.x && w.y > w.z) f0 = f1; else if (w.z > w.x) f0 = f2; w = vec3(1.0, 0.0, 0.0); }
  vTa = vec4(tiUv(ro, rd, f0, R), tiUv(ro, rd, f1, R)); vTb = tiUv(ro, rd, f2, R); vTf0 = vec4(f0, f1); vTf1 = f2; vTw = w;
  vTr = vec4(Rm[0].x, -Rm[0].z, float(L), h);
  transformed = P + C;
}
`;
const FPARS = /* glsl */ `
precision highp sampler2DArray;
uniform sampler2DArray uTiC, uTiN;
flat varying vec4 vTf0; flat varying vec2 vTf1; flat varying vec3 vTw; flat varying vec4 vTr; flat varying vec3 vTg;
varying vec4 vTa; varying vec2 vTb;
vec3 tiAt(vec2 uv, vec2 f) { return vec3((f + clamp(uv, 0.004, 0.996)) / 8.0, vTr.z); }
vec4 tiCol() {
  vec2 px = max(fwidth(vTa.xy), vec2(1e-6)) * 192.0; float lod = max(0.0, log2(max(px.x, px.y)));
  vec4 a = texture(uTiC, tiAt(vTa.xy, vTf0.xy)) , s = vec4(a.rgb * a.a, a.a) * vTw.x;
  if (vTw.y > 0.004) { a = texture(uTiC, tiAt(vTa.zw, vTf0.zw)); s += vec4(a.rgb * a.a, a.a) * vTw.y; }
  if (vTw.z > 0.004) { a = texture(uTiC, tiAt(vTb, vTf1)); s += vec4(a.rgb * a.a, a.a) * vTw.z; }
  s.rgb /= max(s.a, 1e-3); s.a *= 1.0 + 0.3 * lod; return s; // smaller mips lose coverage: keep the crown closed
}
// for the shadow maps: one view is enough, and never a mip so small that the whole quad counts as covered (square shadows)
float tiShadow() { vec2 px = max(fwidth(vTa.xy), vec2(1e-6)) * 192.0; return textureLod(uTiC, tiAt(vTa.xy, vTf0.xy), clamp(log2(max(px.x, px.y)), 0.0, 3.0)).a; }
`;

const FCOLOR = /* glsl */ `
  vec4 tc = tiCol(); if (tc.a < 0.42) discard;
  tc.rgb *= vTg;
  float tl = dot(tc.rgb, vec3(0.2126, 0.7152, 0.0722));
  tc.rgb = mix(vec3(tl), tc.rgb, 0.95) * mix(vec3(1.08, 1.0, 0.86), vec3(0.92, 1.0, 1.05), fract(vTr.w * 7.13));
  diffuseColor.rgb = tc.rgb;
`;
const FNORMAL = /* glsl */ `
{
  vec4 nq = texture(uTiN, tiAt(vTa.xy, vTf0.xy)) * vTw.x; // (nothing outside the crown: alpha 0 there, see layers())
  if (vTw.y > 0.004) nq += texture(uTiN, tiAt(vTa.zw, vTf0.zw)) * vTw.y;
  if (vTw.z > 0.004) nq += texture(uTiN, tiAt(vTb, vTf1)) * vTw.z;
  vec3 tn = nq.a > 0.01 ? nq.xyz / nq.a * 2.0 - 1.0 : vec3(0.0, 1.0, 0.0); tn /= max(length(tn), 0.01); tn = vec3(vTr.x * tn.x + vTr.y * tn.z, tn.y, -vTr.y * tn.x + vTr.x * tn.z);
  // leaves let light through and pass it on among each other: the shading turns toward the sun, no side is pitch dark
  tn = normalize(tn + uSunDir * (0.45 * smoothstep(0.0, 0.2, uSunDir.y)) + vec3(0.0, 0.002, 0.0));
  normal = normalize((viewMatrix * vec4(tn, 0.0)).xyz);
}
`;

async function layers(files, S, mean) {
  const d = new Uint8Array(S * S * 4 * files.length);
  await Promise.all(files.map(async (f, k) => {
    const b = await createImageBitmap(await (await fetch(DIR + f)).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none', resizeWidth: S, resizeHeight: S, resizeQuality: 'high' });
    const g = new OffscreenCanvas(S, S).getContext('2d', { willReadFrequently: true }); g.drawImage(b, 0, 0); b.close(); const D = g.getImageData(0, 0, S, S).data;
    // normals: black beside the tree would be mixed in at the rim and in every smaller mip, as light from below
    if (!mean) for (let i = 0; i < D.length; i += 4) if (D[i] + D[i + 1] + D[i + 2] < 90) D[i] = D[i + 1] = D[i + 2] = D[i + 3] = 0;
    d.set(D, k * S * S * 4);
    if (mean) { let n = 0; const q = [0, 0, 0]; for (let i = 0; i < D.length; i += 28) if (D[i + 3] > 100) { n++; for (let j = 0; j < 3; j++) q[j] += (D[i + j] / 255) ** 2.2; } mean[k] = q.map((v) => v / Math.max(1, n)); }
  }));
  const t = new THREE.DataArrayTexture(d, S, S, files.length); t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 2; t.needsUpdate = true;
  t.onUpdate = () => { t.image = { width: S, height: S, depth: files.length, data: null }; t.onUpdate = null; }; // (the pixels live on the graphics card now)
  return t;
}

// quad for one set; the per-instance species comes from the position hash
function quad(set) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  g.setAttribute('aSet', new THREE.Float32BufferAttribute([set, set, set, set], 1)); g.setIndex([0, 1, 2, 0, 2, 3]); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.5, 0), 1);
  return g;
}

export function setupImpostorTrees(tr, quality) {
  const S = quality === 'low' ? 768 : 1536, empty = new THREE.DataArrayTexture(new Uint8Array(4), 1, 1, 1); empty.needsUpdate = true;
  const uni = { uTi: { value: NAMES.map(() => new THREE.Vector4(0.6, 0, 0, 0)) }, uTiC: { value: empty }, uTiN: { value: empty } };
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0, side: THREE.DoubleSide, envMapIntensity: 0.5 });
  const vs = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VMAIN); };
  extendStandard(mat, { uniforms: uni, vertexPars: VPARS, fragPars: FPARS, color: FCOLOR, normal: FNORMAL, onShader: vs, key: 'tree-impostor' });
  const depth = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  depth.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, uni); sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + VPARS); vs(sh); sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + FPARS).replace('#include <map_fragment>', 'if (tiShadow() < 0.4) discard;'); };
  depth.customProgramCacheKey = () => 'tree-impostor-depth';
  const con = quad(0), dec = quad(1);
  tr.geo = { conNear: con, conFar: con, decNear: dec, decFar: dec };
  tr.mat?.dispose?.(); tr.mat = mat; tr.depthMat = depth;
  const mean = [];
  tr.ready = Promise.all([fetch(DIR + 'trees.json').then((r) => r.json()), layers(NAMES.map((n) => n + '.webp'), S, mean), layers(NAMES.map((n) => n + '_n.webp'), S / 2)]).then(([J, c, n]) => {
    c.colorSpace = THREE.SRGBColorSpace; NAMES.forEach((k, i) => uni.uTi.value[i].set(J[k].R, ...TONE[i].map((v, j) => Math.min(8, v / Math.max(1e-4, mean[i][j]))))); uni.uTiC.value = c; uni.uTiN.value = n;
  }).catch((e) => console.warn('trees', e));
  return tr;
}
