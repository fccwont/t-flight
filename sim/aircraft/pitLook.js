// Shared cockpit material helper: procedural micro-surface for untextured / flat cockpit materials, in object space
// (no UVs needed). microSurface(mat, roughNoise, bump, scale): breaks roughness up with smudges / handling marks
// (~5 cm), a faint colour variation and, if bump > 0, a fine grain (paint orange-peel, fabric, crinkle) that fades
// out beyond ~1.5 m so it never shimmers. scale = object units per metre (1 if the geometry is in metres).
// Used by the 737 restyle (b737/b737Look.js) and the military cockpits (sim/f22/*cockpit.js).
// NOTE: bump on smooth paint reads as sand / noise — keep bump 0 for painted panels, use it on fabric / crinkle / carpet.
import * as THREE from 'three';
import { PIT } from '../world/gfx.js';

const NOISE = /* glsl */ `
varying vec3 vObjP;
uniform vec3 uMicro; // roughness noise, bump strength, scale
float h3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vn(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
`;

export function microSurface(mat, rn, bump, scale = 1) {
  mat.userData.noWorld = true;
  const u = { value: new THREE.Vector3(rn, bump, scale) };
  mat.userData.micro = u;
  // cheaper presets: one noise octave for the smudges (shared with the tint), no grain bump
  const lite = PIT.screenScale < 1;
  mat.customProgramCacheKey = () => 'pitMicro' + (lite ? 'L' : '');
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uMicro = u;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObjP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObjP = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + NOISE)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        vec3 mp = vObjP * uMicro.z;
        ${lite ? `float wear = vn(mp * 13.0);
        roughnessFactor = clamp(roughnessFactor + uMicro.x * (wear - 0.5), 0.04, 1.0);
        diffuseColor.rgb *= 1.0 + 0.1 * uMicro.x * (wear - 0.5);` : `float wear = vn(mp * 9.0) * 0.6 + vn(mp * 31.0) * 0.4;           // smudges / handling marks (~5 cm)
        roughnessFactor = clamp(roughnessFactor + uMicro.x * (wear - 0.5), 0.04, 1.0);
        diffuseColor.rgb *= 1.0 + 0.05 * uMicro.x * (vn(mp * 4.0) - 0.5) * 4.0;`}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (${lite ? 'false' : 'uMicro.y > 0.0'}) {
          float hb = vn(mp * 150.0);                                      // paint orange-peel / fabric grain
          float fade = 1.0 - smoothstep(0.6, 1.6, length(vViewPosition)); // no grain shimmer further out
          vec2 dH = vec2(dFdx(hb), dFdy(hb)) * uMicro.y * 0.00025 * fade;
          vec3 sX = dFdx(-vViewPosition), sY = dFdy(-vViewPosition);
          vec3 R1 = cross(sY, normal), R2 = cross(normal, sX);
          float det = dot(sX, R1) * faceDirection;
          normal = normalize(abs(det) * normal - sign(det) * (dH.x * R1 + dH.y * R2));
        }`);
  };
  mat.needsUpdate = true;
}

