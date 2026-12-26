// Earth-world look of the shared tree system (sim/world/scenery.js Trees): Anatolian pines (Pinus nigra / brutia:
// bare trunk, irregular rounded crown in the upper half) instead of the island's spruce cones, and a tree shader with
// two-tone crowns (lighter sunlit top, darker underside), per-instance hue / brightness variety and base occlusion.
import * as THREE from 'three';
import { extendStandard } from '../shaderlib.js';

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

function colorize(g, f) {
  const p = g.attributes.position, c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { const v = f(p.getX(i), p.getY(i), p.getZ(i)); c[i * 3] = v[0]; c[i * 3 + 1] = v[1]; c[i * 3 + 2] = v[2]; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}
function merge(list) {
  const P = [], N = [], C = [];
  for (const g0 of list) {
    const g = g0.index ? g0.toNonIndexed() : g0;
    P.push(...g.attributes.position.array); N.push(...g.attributes.normal.array); C.push(...g.attributes.color.array);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.computeBoundingSphere();
  return g;
}
// bend the facet normals toward the crown centre: soft, volumetric shading instead of faceted blobs
function roundNormals(g, cx, cy, cz, k) {
  const p = g.attributes.position, n = g.attributes.normal, v = new THREE.Vector3(), o = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.set(p.getX(i) - cx, (p.getY(i) - cy) * 1.4, p.getZ(i) - cz).normalize();
    o.set(n.getX(i), n.getY(i), n.getZ(i)).lerp(v, k).normalize();
    n.setXYZ(i, o.x, o.y, o.z);
  }
  return g;
}

// unit height 1 (instances scale to 13-26 m)
function pineGeometries() {
  const r = rng(11);
  const bark = (x, y) => (y > 0.45 ? [0.13, 0.065, 0.035] : [0.07, 0.05, 0.04]);
  const needles = (x, y) => { const t = Math.min(1, Math.max(0, (y - 0.5) / 0.48)); return [0.030 + 0.030 * t, 0.052 + 0.045 * t, 0.026 + 0.018 * t]; };
  const trunk = colorize(new THREE.CylinderGeometry(0.014, 0.026, 0.78, 3, 1, true).translate(0, 0.39, 0), bark);
  const lobes = [[0.03, 0.84, 0.02, 0.21], [-0.09, 0.75, 0.07, 0.18], [0.02, 0.73, -0.11, 0.18]];
  const parts = [trunk];
  for (const [x, y, z, s] of lobes) {
    const g = new THREE.IcosahedronGeometry(s, 0);
    const p = g.attributes.position;
    const j = r() * 100; // (non-indexed: the jitter is a function of the corner, so shared corners stay closed)
    for (let i = 0; i < p.count; i++) { const hv = Math.sin(p.getX(i) * 127.1 + p.getY(i) * 311.7 + p.getZ(i) * 74.7 + j) * 43758.5453, k = 0.8 + (hv - Math.floor(hv)) * 0.4; p.setXYZ(i, p.getX(i) * k * 1.1 + x, p.getY(i) * k * 0.62 + y, p.getZ(i) * k * 1.1 + z); }
    g.computeVertexNormals();
    roundNormals(g, 0, 0.78, 0, 0.92);
    parts.push(colorize(g, needles));
  }
  const near = merge(parts);
  // far: one crown, the trunk is sub-pixel there
  // (flat-topped square bipyramid, 8 triangles, umbrella-like silhouette)
  const fg = new THREE.CylinderGeometry(0, 0.25, 0.1, 4, 1, true).translate(0, 0.05, 0);
  const fb = new THREE.CylinderGeometry(0.25, 0, 0.26, 4, 1, true).translate(0, -0.13, 0);
  const fgm = merge([colorize(fg, () => [0, 0, 0]), colorize(fb, () => [0, 0, 0])]).translate(0, 0.74, 0);
  roundNormals(fgm, 0, 0.74, 0, 1);
  fgm.deleteAttribute('color');
  const fg2 = colorize(fgm, needles);
  const far = merge([fg2]);
  return { near, far };
}

const TREE_VPARS = 'varying float vLy; varying float vIh;';
const TREE_VMAIN = /* glsl */ `
  vLy = position.y;
  #ifdef USE_INSTANCING
    vIh = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
  #else
    vIh = 0.5;
  #endif
`;
// (color_fragment multiplies the vertex / instance colour in afterwards)
const TREE_COLOR = /* glsl */ `
  {
    float n = texture(uNoiseT, vWPos.xz / 2.7 + vWPos.y / 3.1).r;
    vec3 hue = mix(vec3(1.10, 1.03, 0.80), vec3(0.90, 1.0, 1.06), smoothstep(0.15, 0.85, vIh));
    float br = 0.86 + 0.28 * fract(vIh * 7.13);
    float top = smoothstep(0.45, 1.0, vLy);
    float ao = mix(0.62, 1.0, smoothstep(0.1, 0.55, vLy));
    diffuseColor.rgb *= hue * br * mix(0.95, 1.3, top) * ao * (0.8 + 0.4 * n) * 1.2;
    diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb * vColor.rgb, vec3(0.2126, 0.7152, 0.0722))) / max(vColor.rgb, vec3(1e-3)), diffuseColor.rgb, 0.8); // a little less saturated (olive, not lawn green)
  }
`;

export function setupEarthTrees(tr, noiseTex) {
  const pine = pineGeometries();
  tr.geo = { ...tr.geo, conNear: pine.near, conFar: pine.far };
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
  extendStandard(mat, {
    uniforms: { uNoiseT: { value: noiseTex } },
    vertexPars: TREE_VPARS, vertexMain: TREE_VMAIN,
    fragPars: 'uniform sampler2D uNoiseT;\n' + TREE_VPARS,
    color: TREE_COLOR,
    key: 'earth-tree',
  });
  tr.mat?.dispose?.();
  tr.mat = mat;
  return tr;
}
