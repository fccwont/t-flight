// Shared GLSL snippets and the helper that extends MeshStandardMaterial with world features:
// aerial perspective (haze from the sky texture), cloud shadows, log-depth bias for decals.
import * as THREE from 'three';

// Shared uniforms — the same objects are referenced by every world material (updated once per frame).
export const U = {
  uSkyTex: { value: null },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uSunColor: { value: new THREE.Color(1, 1, 1) },
  uFogDensity: { value: 1 / 30000 },
  // haze colour (sky.js): base + B cos(azimuth from the sun) + C (toward it); factor for rays pointing up; extinction per channel
  uHzA: { value: new THREE.Vector3(0.5, 0.6, 0.7) }, uHzB: { value: new THREE.Vector3() }, uHzC: { value: new THREE.Vector3() },
  uHzUp: { value: new THREE.Vector3(1, 1, 1) }, uHzExt: { value: new THREE.Vector3(1, 1, 1) },
  // shadow cascades (cascades.js): atlas texel, middle box as scale + offset of the far box
  uShTile: { value: new THREE.Vector4(1 / 4096, 1 / 2048, 0, 0) }, uShMidS: { value: new THREE.Vector3(1, 1, 1) }, uShMidO: { value: new THREE.Vector3(9, 9, 0) },
  uHazeFar: { value: 1 / 90000 }, // the haze closes completely around this distance (hides where the terrain tiles end)
  uHazeH: { value: 1500 },
  uHazeBase: { value: 0 }, // haze layer floor (m): the earth world lifts it onto high plateaus; 0 = sea level
  uNight: { value: 0 },
  uTime: { value: 0 },
  uWeather: { value: null },
  uNoise: { value: null },
  uCloudA: { value: new THREE.Vector4(1500, 3000, 0, 0) }, // base, top, coverage, threshold of the weather map (set by clouds.js)
  uCloudB: { value: new THREE.Vector4(0, 0, 0, 0) },       // wind offset xz, rain, overcast
  uCamPos: { value: new THREE.Vector3() },
  uBuiltR: { value: 0 }, // earth world: horizontal distance out to which the 3D buildings stand (osm.js)
};

export const GLSL_SKY = /* glsl */ `
uniform sampler2D uSkyTex;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uFogDensity;
uniform vec3 uHzA; uniform vec3 uHzB; uniform vec3 uHzC; uniform vec3 uHzUp; uniform vec3 uHzExt; uniform float uHazeFar;
uniform float uHazeH;
uniform float uHazeBase;
uniform float uNight;
uniform float uTime;
vec2 skyUv(vec3 d) {
  float u = atan(d.z, d.x) * 0.15915494 + 0.5;
  float e = asin(clamp(d.y, -1.0, 1.0)) / 1.5707963;
  float v = 0.5 + 0.5 * sign(e) * sqrt(abs(e));
  return vec2(u, v);
}
vec3 skyColor(vec3 d) { return textureLod(uSkyTex, skyUv(d), 0.0).rgb; }
// optical depth of the haze between the camera and wp (height-integrated exponential haze)
float hazeOd(vec3 wp, out vec3 dir) {
  vec3 dv = wp - cameraPosition;
  float dist = length(dv);
  dir = dv / max(dist, 1e-3);
  float y0 = max(cameraPosition.y - uHazeBase, 0.0), y1 = max(wp.y - uHazeBase, 0.0);
  float dy = y1 - y0;
  float H = uHazeH;
  float k = abs(dy) > 1.0 ? H * (exp(-y0 / H) - exp(-y1 / H)) / dy : exp(-y0 / H);
  float f = dist * uHazeFar; f *= f;
  return uFogDensity * dist * (k * 0.92 + 0.08) + f * f * 3.0;
}
float hazeT(vec3 wp, out vec3 dir) { return exp(-hazeOd(wp, dir)); }
// colour of the haze in a direction: the horizon sky as fitted in sky.js (no texture lookup)
vec3 hazeColor(vec3 dir) {
  float mu = dot(dir.xz, uSunDir.xz) * inversesqrt(max(dot(dir.xz, dir.xz) * dot(uSunDir.xz, uSunDir.xz), 1e-9));
  float m2 = max(mu, 0.0); m2 *= m2;
  return (uHzA + uHzB * mu + uHzC * m2 * m2 * m2) * mix(vec3(1.0), uHzUp, clamp(dir.y * 4.0, 0.0, 1.0));
}
vec3 applyHaze(vec3 col, vec3 wp) {
  vec3 dir;
  vec3 T = exp(-hazeOd(wp, dir) * uHzExt);
  return col * T + hazeColor(dir) * (1.0 - T);
}
`;

// Weather (cloud coverage) field shared by clouds and terrain cloud shadows.
export const GLSL_WEATHER = /* glsl */ `
uniform sampler2D uWeather;
uniform vec4 uCloudA; // base, top, coverage, threshold of the weather map (clouds.js)
uniform vec4 uCloudB; // wind offset x, z, rain, overcast
// > 0 where a cloud stands: the distance to its edge / 2800 m
float cloudNear(vec2 p) { return textureLod(uWeather, p / 48000.0, 0.0).r - uCloudA.w; }
float cloudWide(vec2 p) { return (textureLod(uWeather, vec2(p.y, -p.x) / 187000.0 + 0.31, 0.0).g - 0.5) * 0.3; } // regions with more and with less cloud
float cloudPot(vec2 xz) { vec2 p = xz + uCloudB.xy; return cloudNear(p) + cloudWide(p); }
float weatherCov(vec2 xz) { return smoothstep(-0.01, 0.13, cloudPot(xz)) * smoothstep(0.02, 0.08, uCloudA.z); }
float cloudShadow(vec3 wp) {
  if (uCloudA.z < 0.02 || uSunDir.y < 0.02) return 1.0;
  float mid = mix(uCloudA.x, uCloudA.y, 0.15);
  if (wp.y > mid) return 1.0;
  vec3 p = wp + uSunDir * ((mid - wp.y) / max(uSunDir.y, 0.08));
  float c = weatherCov(p.xz);
  float thick = clamp((uCloudA.y - uCloudA.x) / 1500.0, 0.3, 1.0);
  return 1.0 - smoothstep(0.12, 0.75, c) * mix(0.78, 0.85, uCloudB.w) * thick;
}
`;

export const GLSL_UTIL = /* glsl */ `
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
mat2 rot2(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
// anti-aliased band: 1 inside [a, b]
float band(float x, float a, float b) {
  float w = fwidth(x) * 0.75 + 1e-4;
  return smoothstep(a - w, a + w, x) * (1.0 - smoothstep(b - w, b + w, x));
}
// what a pane of glass mirrors: sky with the real clouds above the horizon, sunlit pavement below it. id = pane (each hangs a
// little differently, so neighbours mirror different parts of the sky)
vec3 glassSky(vec3 wp, vec3 rd, vec2 id) {
  rd = normalize(rd + (vec3(hash12(id + 0.7), hash12(id + 9.1), hash12(id + 5.3)) - 0.5) * vec3(0.03, 0.045, 0.03) * (1.0 - smoothstep(0.35, 1.2, length(fwidth(wp))))); // (panes narrower than a pixel: no speckle)
  vec3 zen = skyColor(vec3(0.0, 1.0, 0.0)), s = skyColor(normalize(vec3(rd.x, max(rd.y, 0.0) + 0.012, rd.z)));
  if (uCloudA.z > 0.02 && rd.y > 0.03 && uCloudB.w < 0.99) {
    float t = (mix(uCloudA.x, uCloudA.y, 0.25) - wp.y) / rd.y;
    if (t > 0.0 && t < 40000.0) s = mix(s, (zen * 1.2 + uSunColor * (0.2 + 1.0 * max(uSunDir.y, 0.0))), smoothstep(0.3, 0.65, weatherCov(wp.xz + rd.xz * t)) * exp(-t / 25000.0) * 0.85 * (1.0 - uCloudB.w));
  }
  return mix((uSunColor * max(uSunDir.y, 0.0) * 1.5 * (1.0 - 0.8 * uCloudB.w) + zen * 0.9) * 0.2, s, smoothstep(-0.03, 0.02, rd.y));
}
float boxAA(vec2 p, vec2 lo, vec2 hi) { return band(p.x, lo.x, hi.x) * band(p.y, lo.y, hi.y); }
`;

// with a reversed depth buffer three takes points beyond the far side of a shadow box for shaded
THREE.ShaderChunk.shadowmap_pars_fragment = THREE.ShaderChunk.shadowmap_pars_fragment.replaceAll('inFrustum && shadowCoord.z <= 1.0;', 'inFrustum && shadowCoord.z <= 1.0 && shadowCoord.z >= 0.0;');

const FAR_SHADOW_PARS = /* glsl */ `
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 1
  uniform vec4 uShTile; uniform vec3 uShMidS; uniform vec3 uShMidO;
  float worldShadow( vec3 c, float tile ) { // tile 0 = middle box, 1 = far box; four fixed taps (no noise)
    vec2 uv = vec2( ( clamp( c.x, uShTile.x * 4.0, 1.0 - uShTile.x * 4.0 ) + tile ) * 0.5, c.y ), o = uShTile.xy;
    float z = clamp( c.z, 0.0, 1.0 );
    return 0.25 * ( texture( directionalShadowMap[ 1 ], vec3( uv + o * vec2( -0.25, -0.7 ), z ) ) + texture( directionalShadowMap[ 1 ], vec3( uv + o * vec2( 0.7, -0.25 ), z ) )
      + texture( directionalShadowMap[ 1 ], vec3( uv + o * vec2( 0.25, 0.7 ), z ) ) + texture( directionalShadowMap[ 1 ], vec3( uv + o * vec2( -0.7, 0.25 ), z ) ) );
  }
#endif
`;
const FAR_SHADOW = /* glsl */ `
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 1
  if ( receiveShadow ) {
    vec2 nc = abs( vDirectionalShadowCoord[ 0 ].xy - 0.5 );
    #ifdef USE_REVERSED_DEPTH_BUFFER
      float below = step( vDirectionalShadowCoord[ 0 ].z, 0.0 );
    #else
      float below = step( 1.0, vDirectionalShadowCoord[ 0 ].z );
    #endif
    float fade = max( smoothstep( 0.42, 0.48, max( nc.x, nc.y ) ), below ) * directionalLightShadows[ 0 ].shadowIntensity; // (0 at night); beside or below the near box
    if ( fade > 0.0 ) {
      vec3 fcd = vDirectionalShadowCoord[ 1 ].xyz, mc = fcd * uShMidS + uShMidO;
      vec2 ma = abs( mc.xy - 0.5 ), fa = abs( fcd.xy - 0.5 );
      float mid = step( max( ma.x, ma.y ), 0.494 ); // the middle box where it reaches, else the far one
      fade *= max( mid, 1.0 - smoothstep( 0.42, 0.5, max( fa.x, fa.y ) ) );
      if ( fade > 0.0 ) wCloudShadow *= mix( 1.0, worldShadow( mix( fcd, mc, mid ), 1.0 - mid ), fade );
    }
  }
#endif
`;

/**
 * Extend a MeshStandardMaterial.
 * opts: { uniforms, vertexPars, vertexMain (after project_vertex; has vWPos), fragPars, color (replaces map_fragment),
 *         normal (code after normal_fragment_maps; may modify 'normal' in view space), rough, emissive,
 *         depthBias (multiplier <1 pulls fragments toward the camera), haze (default true), cloudShadow (default true), key }
 */
export function extendStandard(mat, opts = {}) {
  const uniforms = Object.assign({}, U, opts.uniforms || {});
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNrm;\n${opts.vertexPars || ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        {
          vec4 wp4 = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            wp4 = instanceMatrix * wp4;
          #endif
          vWPos = (modelMatrix * wp4).xyz;
          vec3 on = objectNormal;
          #ifdef USE_INSTANCING
            on = mat3(instanceMatrix) * on;
          #endif
          vWNrm = normalize(mat3(modelMatrix) * on);
        }
        ${opts.vertexMain || ''}
        ${opts.depthBias ? `#ifdef USE_REVERSED_DEPTH_BUFFER
        // reversed float depth: pull toward the camera in the vertex shader (keeps early-Z; same screen position)
        mvPosition.xyz *= max(0.0, ${opts.depthBias.toFixed(5)} - ${(opts.depthBiasAbs || 0).toFixed(3)} / max(length(mvPosition.xyz), 1e-3));
        gl_Position = projectionMatrix * mvPosition;
        #endif` : ''}`);
    let fs = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNrm;\n${GLSL_SKY}\n${GLSL_WEATHER}\n${GLSL_UTIL}\n${opts.fragPars || ''}\nfloat wCloudShadow = 1.0;`);
    if (opts.color) fs = fs.replace('#include <map_fragment>', opts.color);
    if (opts.rough) fs = fs.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + opts.rough);
    if (opts.normal) fs = fs.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + opts.normal);
    if (opts.emissive) fs = fs.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + opts.emissive);
    if (opts.cloudShadow !== false) {
      fs = fs.replace('#include <lights_fragment_begin>', '\nwCloudShadow = cloudShadow(vWPos);\n#include <lights_fragment_begin>');
    }
    const lfb = THREE.ShaderChunk.lights_fragment_begin.replace(
      'getDirectionalLightInfo( directionalLight, directLight );',
      'getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= wCloudShadow;');
    fs = fs.replace('#include <shadowmap_pars_fragment>', '#include <shadowmap_pars_fragment>\n' + FAR_SHADOW_PARS);
    // middle + far shadow boxes (World.sunFar = directional shadow #1): take over at the edge of the near box (#0)
    fs = fs.replace('#include <lights_fragment_begin>', FAR_SHADOW + lfb);
    if (opts.haze !== false) {
      fs = fs.replace('#include <tonemapping_fragment>', 'if (dot(vWPos - cameraPosition, vWPos - cameraPosition) > 64.0) gl_FragColor.rgb = applyHaze(gl_FragColor.rgb, vWPos); // < 1 % within 8 m (cockpit)\n#include <tonemapping_fragment>');
      fs = fs.replace('#include <fog_fragment>', '');
    }
    if (opts.depthBias) {
      fs = fs.replace('#include <logdepthbuf_fragment>', `#if defined( USE_LOGARITHMIC_DEPTH_BUFFER )
        gl_FragDepth = vIsPerspective == 0.0 ? gl_FragCoord.z : log2( 1.0 + (vFragDepth - 1.0) * ${opts.depthBias.toFixed(5)} - ${(opts.depthBiasAbs || 0).toFixed(3)} ) * logDepthBufFC * 0.5;
      #elif !defined( USE_REVERSED_DEPTH_BUFFER )
        gl_FragDepth = gl_FragCoord.z - ${(1 - opts.depthBias).toFixed(5)} * 0.02 * (1.0 - gl_FragCoord.z);
      #endif`);
    }
    if (opts.fragMainEnd) fs = fs.replace('#include <dithering_fragment>', '#include <dithering_fragment>\n' + opts.fragMainEnd);
    sh.fragmentShader = fs;
    if (opts.onShader) opts.onShader(sh);
  };
  mat.customProgramCacheKey = () => 'world-' + (opts.key || 'std');
  return mat;
}

// Tone-map (ACES fitted as in three) + sRGB-encode a linear color, so that scene.fog (which three mixes
// after tone mapping) matches our haze.
export function toneMappedSRGB(c, exposure = 1) {
  const f = (x) => {
    x *= exposure / 0.6;
    // three's ACESFilmic approximation (RRT+ODT fit) applied per channel (approximation)
    const a = (x * (x + 0.0245786) - 0.000090537) / (x * (0.983729 * x + 0.432951) + 0.238081);
    const v = Math.max(0, Math.min(1, a));
    return v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
  };
  return new THREE.Color(f(c.r), f(c.g), f(c.b));
}
