// Point-sprite light system: runway / taxiway / approach / PAPI / beacons / obstruction lights.
// Size-attenuated sprites with a minimum pixel size so lights stay visible from far away; HDR colours for bloom.
import * as THREE from 'three';
import { U, GLSL_SKY } from './shaderlib.js';

export const MODE = { STEADY: 0, DIR: 1, PAPI: 2, FLASH: 3, BEACON: 4, BLINK: 5 };

export class LightSet {
  constructor() {
    this.pos = []; this.col = []; this.size = []; this.prm = []; this.dir = [];
  }
  // add(position[3], color[3], size m, intensity, mode, param, dayVisible, dir[3])
  add(p, c, size, intensity, mode = 0, param = 0, day = 0, dir = [0, 0, 0]) {
    this.pos.push(p[0], p[1], p[2]);
    this.col.push(c[0], c[1], c[2]);
    this.size.push(size);
    this.prm.push(intensity, mode, param, day);
    this.dir.push(dir[0], dir[1], dir[2]);
  }
  get count() { return this.size.length; }

  build(origin = [0, 0, 0]) {
    const g = new THREE.BufferGeometry();
    const P = new Float32Array(this.pos);
    for (let i = 0; i < P.length; i += 3) { P[i] -= origin[0]; P[i + 1] -= origin[1]; P[i + 2] -= origin[2]; }
    g.setAttribute('position', new THREE.BufferAttribute(P, 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.col), 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(this.size), 1));
    g.setAttribute('aPrm', new THREE.BufferAttribute(new Float32Array(this.prm), 4));
    g.setAttribute('aDir', new THREE.BufferAttribute(new Float32Array(this.dir), 3));
    g.computeBoundingSphere();
    const pts = new THREE.Points(g, lightMaterial());
    pts.position.set(origin[0], origin[1], origin[2]);
    pts.renderOrder = 10;
    pts.frustumCulled = true;
    return pts;
  }
}

export const lightUniforms = {
  uScale: { value: 600 },
  uPix: { value: 1 },
  uLightBoost: { value: 1 },
  uLightsOn: { value: 0 },
};

let sharedMat = null;
export function lightMaterial() {
  if (sharedMat) return sharedMat;
  sharedMat = new THREE.ShaderMaterial({
    uniforms: Object.assign({}, U, lightUniforms),
    vertexShader: /* glsl */ `
      attribute float aSize; attribute vec4 aPrm; attribute vec3 aDir;
      uniform float uScale; uniform float uPix; uniform float uLightBoost; uniform float uLightsOn;
      varying vec3 vCol; varying float vSharp;
      #include <common>
      ${GLSL_SKY}
      #include <logdepthbuf_pars_vertex>
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vec4 mv = viewMatrix * wp;
        gl_Position = projectionMatrix * mv;
        #ifdef USE_REVERSED_DEPTH_BUFFER
          gl_Position = projectionMatrix * vec4(mv.xyz * 0.985, 1.0); // pull toward the camera (no gl_FragDepth)
        #endif
        vec3 toCam = cameraPosition - wp.xyz;
        float d = length(toCam);
        vec3 tc = toCam / max(d, 1e-3);
        float I = aPrm.x;
        vec3 col = color;
        int mode = int(aPrm.y + 0.5);
        if (mode == 1) {
          I *= smoothstep(-0.15, 0.35, dot(tc, aDir));
        } else if (mode == 2) {
          float ang = degrees(asin(clamp(tc.y, -1.0, 1.0)));
          float w = smoothstep(aPrm.z - 0.06, aPrm.z + 0.06, ang);
          col = mix(vec3(1.0, 0.04, 0.02) * 1.3, vec3(1.0, 0.95, 0.85), w);
          vec3 th = normalize(vec3(tc.x, 0.0, tc.z));
          I *= smoothstep(0.55, 0.85, dot(th, aDir));
        } else if (mode == 3) {
          float ph = fract(uTime * 2.0 - aPrm.z);
          I *= step(ph, 0.07) * 1.0;
          I *= smoothstep(-0.2, 0.4, dot(tc, aDir));
        } else if (mode == 4) {
          float a = uTime * 6.2831853 * 0.33 + aPrm.z;
          vec3 b = vec3(cos(a), 0.0, sin(a));
          vec3 th = normalize(vec3(tc.x, 0.0, tc.z) + 1e-5);
          float c1 = dot(th, b), c2 = dot(th, -b);
          float p1 = pow(max(c1, 0.0), 24.0), p2 = pow(max(c2, 0.0), 24.0);
          col = color * p1 + aDir * p2;   // aDir carries the second colour
          I *= max(p1, p2) > 0.0 ? 1.0 : 0.0;
          I *= 1.2;
        } else if (mode == 5) {
          I *= step(fract(uTime * 0.75 + aPrm.z), 0.45);
        }
        float vis = mix(max(uNight, uLightsOn * 0.6), 1.0, aPrm.w);
        I *= vis * uLightBoost;
        vec3 hd;
        float T = hazeT(wp.xyz, hd);
        I *= pow(T, 0.55);
        float px = aSize * uScale / max(d, 0.1);
        float minPx = 3.0 * uPix;
        float sz = max(px * 4.0, minPx);
        // clamped to the minimum size: the light fades with distance (slower than 1 / d^2, about as the eye sees it), so a lit
        // city or airfield ends in fine points at the horizon and not in one white band
        float far = px * 4.0 / minPx;
        if (far < 1.0) I *= max(pow(far, 0.62), 0.05) * 1.15;
        vSharp = clamp(px * 4.0 / sz, 0.0, 1.0);
        // close lights are physical fixtures a few px wide, not giant glows (also keeps bloom sane)
        I *= mix(0.3, 1.0, smoothstep(4.0, 80.0, d));
        gl_PointSize = min(sz, 26.0 * uPix);
        vCol = col * I;
        if (I < 0.002) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vCol; varying float vSharp;
      #include <common>
      #include <logdepthbuf_pars_fragment>
      void main() {
        #if defined( USE_LOGARITHMIC_DEPTH_BUFFER )
          gl_FragDepth = vIsPerspective == 0.0 ? gl_FragCoord.z : log2( 1.0 + (vFragDepth - 1.0) * 0.985 ) * logDepthBufFC * 0.5;
        #endif
        vec2 c = gl_PointCoord - 0.5;
        float r2 = dot(c, c) * 4.0;
        float core = exp(-r2 * 18.0);
        float glow = exp(-r2 * 4.0) * 0.35;
        float a = core + glow;
        if (a < 0.01) discard;
        gl_FragColor = vec4(vCol * a, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  return sharedMat;
}
