// Water surfaces outside the terrain shader (the waves and the light on them: sea.js).
//  - createWaterMaterial: island world: ocean, lakes and rivers over a modelled sea floor. Depth from the global height texture
//    gives the shallow tint, the transparency and the foam at the shore.
//  - createSeaMaterial: earth world: open sea, opaque; coast and lakes are shaded by the terrain (earth/terrain.js).
import * as THREE from 'three';
import { U, GLSL_SKY, GLSL_WEATHER, GLSL_UTIL } from './shaderlib.js';
import { SEA, GLSL_SEA } from './sea.js';

export function createWaterMaterial(heightTex, quality, river = false) {
  return new THREE.ShaderMaterial({
    uniforms: Object.assign({}, U, SEA, { uHeightTex: { value: heightTex } }),
    defines: Object.assign(quality === 'low' ? {} : { HQ: '' }, river ? { RIVER: '' } : {}),
    vertexShader: /* glsl */ `
      varying vec3 vWPos;
      #ifdef RIVER
      attribute float aLat; varying float vLat;
      #endif
      #include <common>
      #include <logdepthbuf_pars_vertex>
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWPos = wp.xyz;
        #ifdef RIVER
        vLat = aLat;
        #endif
        gl_Position = projectionMatrix * viewMatrix * wp;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vWPos;
      #ifdef RIVER
      varying float vLat;
      #endif
      uniform sampler2D uHeightTex; uniform sampler2D uNoise;
      #include <common>
      ${GLSL_SKY}
      ${GLSL_WEATHER}
      ${GLSL_UTIL}
      ${GLSL_SEA}
      #include <logdepthbuf_pars_fragment>
      void main() {
        #include <logdepthbuf_fragment>
        vec3 wp = vWPos;
        vec2 p = wp.xz, gx = dFdx(p), gy = dFdy(p);
        float th = texture(uHeightTex, (p + 40960.0) / 81920.0).r;
        th = mix(-200.0, th, step(abs(p.x), 40900.0) * step(abs(p.y), 40900.0));
        float depth = wp.y - th;
        #ifdef RIVER
        depth = (1.0 - abs(vLat)) * 4.0 - 0.6;
        #endif
        if (depth < -2.0) discard;
        // bright sand below shallow water: turquoise, then the deep colour within 15 m
        vec3 body = mix(vec3(0.040, 0.150, 0.135), uSeaDeep, 1.0 - exp(-max(depth, 0.0) / 4.5));
        // breakers run up the beach, broken along the shore
        vec4 nz = textureGrad(uNoise, p / 31.0 + uTime * 0.003, gx / 31.0, gy / 31.0);
        float shore = 1.0 - smoothstep(0.0, 1.4 + nz.r, depth), wave = 0.5 + 0.5 * sin(uTime * 1.3 - depth * 3.5 + nz.g * 6.0);
        float surf = shore * smoothstep(0.35, 0.9, wave * nz.b + shore * 0.5) * step(-0.5, depth) * clamp(0.35 + uSeaF.z * 0.07, 0.0, 1.0);
        #ifdef RIVER
        surf *= 0.12;
        float open = 0.0;
        #else
        float open = step(wp.y, 0.5) * smoothstep(1.0, 9.0, depth);
        #endif
        vec3 col = seaLight(wp, gx, gy, body, open, surf);
        float nv = max(normalize(cameraPosition - wp).y, 0.0), fr = 0.02 + 0.98 * pow(max(1.0 - nv, 0.0), 5.0);
        float alpha = max(mix(smoothstep(-0.2, 6.0, depth), 1.0, fr * 0.85), surf);
        gl_FragColor = vec4(applyHaze(col, wp), alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: true,
  });
}

// Open sea of the earth world. The plane lies a little below the coastal water of the terrain tiles (no flicker where both are
// drawn), so the point shaded is the one where the view ray crosses sea level: the waves run on without a step.
export const SEA_DROP = 0.3;
export function createSeaMaterial(quality) {
  return new THREE.ShaderMaterial({
    uniforms: Object.assign({}, U, SEA),
    defines: quality === 'low' ? {} : { HQ: '' },
    vertexShader: /* glsl */ `
      varying vec3 vWPos;
      #include <common>
      #include <logdepthbuf_pars_vertex>
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vWPos;
      uniform sampler2D uNoise;
      #include <common>
      ${GLSL_SKY}
      ${GLSL_WEATHER}
      ${GLSL_UTIL}
      ${GLSL_SEA}
      #include <logdepthbuf_pars_fragment>
      void main() {
        #include <logdepthbuf_fragment>
        float k = clamp(cameraPosition.y / max(cameraPosition.y - vWPos.y, 1e-3), 0.0, 1.0);
        vec2 p = mix(cameraPosition.xz, vWPos.xz, k);
        vec3 wp = vec3(p.x, 0.0, p.y);
        vec3 col = seaLight(wp, dFdx(p), dFdy(p), uSeaDeep, 1.0, 0.0);
        gl_FragColor = vec4(applyHaze(col, wp), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

export class Water {
  constructor(material, lakes, level = 0) {
    this.material = material;
    this.level = level;
    this.group = new THREE.Group();
    this.group.name = 'water';
    // ocean: big plane following the camera (snapped)
    const g = new THREE.PlaneGeometry(320000, 320000, 8, 8);
    g.rotateX(-Math.PI / 2);
    this.ocean = new THREE.Mesh(g, material);
    this.ocean.frustumCulled = false;
    this.ocean.renderOrder = 1;
    this.group.add(this.ocean);
    for (const L of lakes) {
      const lg = new THREE.CircleGeometry(L.r * 1.45, 64);
      lg.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(lg, material);
      m.position.set(L.x, L.level, L.z);
      m.renderOrder = 1;
      this.group.add(m);
    }
  }
  // river ribbons (one merged mesh) slightly wider than the carved channel; banks hide the edges
  addRivers(rivers, material) {
    const P = [], A = [], I = [];
    for (const R of rivers) {
      const n = R.pts.length, base0 = P.length / 3;
      for (let i = 0; i < n; i++) {
        const p = R.pts[i], q = R.pts[Math.min(i + 1, n - 1)], o = R.pts[Math.max(i - 1, 0)];
        let tx = q[0] - o[0], tz = q[1] - o[1];
        const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
        const hw = R.w[i] / 2 + 3;
        for (const s of [-1, 1]) { P.push(p[0] - tz * hw * s, R.lv[i], p[1] + tx * hw * s); A.push(s * (hw / (R.w[i] / 2 + 0.01))); }
        if (i < n - 1) { const a = base0 + i * 2; I.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
      }
    }
    if (!I.length) return;
    // up-facing winding
    for (let i = 0; i < I.length; i += 3) {
      const a = I[i], b = I[i + 1], c = I[i + 2];
      const ny = (P[c * 3 + 2] - P[a * 3 + 2]) * (P[b * 3] - P[a * 3]) - (P[c * 3] - P[a * 3]) * (P[b * 3 + 2] - P[a * 3 + 2]);
      if (ny > 0) { I[i + 1] = c; I[i + 2] = b; }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('aLat', new THREE.Float32BufferAttribute(A, 1));
    g.setIndex(I);
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, material);
    m.renderOrder = 1;
    m.name = 'rivers';
    this.group.add(m);
  }
  follow(camera) {
    this.ocean.position.set(Math.round(camera.position.x / 2000) * 2000, this.level, Math.round(camera.position.z / 2000) * 2000);
  }
}
