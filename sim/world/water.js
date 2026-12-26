// Ocean + lakes: one shader. Depth from the global height texture gives shallow tint, transparency and
// shoreline foam; sky-texture reflections with Fresnel, sun glints, wind-driven normal maps, whitecaps.
import * as THREE from 'three';
import { U, GLSL_SKY, GLSL_WEATHER, GLSL_UTIL } from './shaderlib.js';

export function createWaterMaterial(normals, heightTex, quality, river = false) {
  const uniforms = Object.assign({}, U, {
    uWN: { value: normals },
    uHeightTex: { value: heightTex },
    uWind: { value: new THREE.Vector2(1, 0) },
    uWindKt: { value: 8 },
  });
  return new THREE.ShaderMaterial({
    uniforms,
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
      uniform sampler2D uWN; uniform sampler2D uHeightTex; uniform vec2 uWind; uniform float uWindKt;
      uniform sampler2D uNoise;
      #include <common>
      ${GLSL_SKY}
      ${GLSL_WEATHER}
      ${GLSL_UTIL}
      #include <logdepthbuf_pars_fragment>
      vec3 wn(vec2 uv) { vec3 n = texture(uWN, uv).rgb * 2.0 - 1.0; return vec3(n.x, n.z, n.y); }
      vec3 wnr(vec2 p, mat2 m, vec2 o) { vec3 n = wn(m * p + o); n.xz = n.xz * m; return n; } // turned layers: no visible tiling from the air
      void main() {
        #include <logdepthbuf_fragment>
        vec3 wp = vWPos;
        float dist = length(wp - cameraPosition);
        float th = texture(uHeightTex, (wp.xz + 40960.0) / 81920.0).r;
        float inWorld = step(abs(wp.x), 40900.0) * step(abs(wp.z), 40900.0);
        th = mix(-200.0, th, inWorld);
        float depth = wp.y - th;
        #ifdef RIVER
        depth = (1.0 - abs(vLat)) * 4.0 - 0.6;
        #endif
        if (depth < -2.0) discard;
        float t = uTime;
        vec2 wdir = uWind;
        float ws = clamp(uWindKt / 20.0, 0.1, 1.5);
        vec2 p = wp.xz;
        // gusts and slicks: patches of rougher and calmer water, hundreds of metres to kilometres across
        float gust = mix(0.65, 1.4, smoothstep(0.32, 0.68, texture(uNoise, p / 5300.0 + wdir * t * 0.0004).r * 0.6 + texture(uNoise, p / 1270.0 - t * 0.0006).g * 0.4));
        vec3 n = wnr(p / 47.0, rot2(0.4), wdir * t * 0.013) + wnr(p / 19.0, rot2(-0.7), -vec2(wdir.y, -wdir.x) * t * 0.022);
        #ifdef HQ
        if (dist < 400.0) n += wn(p / 7.3 + wdir * t * 0.05) * 0.6 * (1.0 - smoothstep(50.0, 400.0, dist));
        n += wnr(p / 173.0, rot2(1.3), wdir * t * 0.005) * (1.2 - 0.9 * smoothstep(700.0, 5000.0, dist));
        #endif
        float k = mix(0.55, 0.1, smoothstep(100.0, 6000.0, dist)) * (0.5 + 0.5 * ws) * gust;
        // waves smaller than a pixel: their slope variance widens the sun's glitter and lowers the mirror at grazing angles
        float s2 = mix(0.0012, 0.010 + 0.016 * ws, smoothstep(20.0, 2500.0, dist)) * gust, sg = sqrt(s2);
        n = normalize(vec3(n.x * k, 1.0, n.z * k));
        vec3 V = normalize(cameraPosition - wp);
        float ndv = max(dot(n, V), 0.0);
        float fres = 0.02 + 0.98 * pow(1.0 - ndv, 5.0 * exp(-2.69 * sg)) / (1.0 + 22.7 * sg * sqrt(sg));
        vec3 R = reflect(-V, n);
        R.y = abs(R.y) + 0.01 + 0.35 * sg;
        vec3 refl = skyColor(normalize(R));
        // cumulus reflections: where the reflected ray meets the cloud layer, blend toward the cloud-base colour
        if (uCloudA.z > 0.02 && uCloudB.w < 0.99 && R.y > 0.015) { // (a closed deck is in the sky colour already)
          float tb = (mix(uCloudA.x, uCloudA.y, 0.25) - wp.y) / R.y;
          if (tb > 0.0 && tb < 60000.0) {
            float cc = smoothstep(-0.14, 0.24, cloudPot(wp.xz + R.xz * tb)) * exp(-tb / 30000.0) * (1.0 - uCloudB.w);
            // sunlit sides away from the sun, shaded ones toward it
            vec3 cloudC = skyColor(vec3(0.0, 1.0, 0.0)) * 1.5 + uSunColor * (0.25 + 1.1 * max(uSunDir.y, 0.0)) * (0.6 - 0.45 * dot(normalize(R.xz + 1e-5), normalize(uSunDir.xz + 1e-5)));
            refl = mix(refl, cloudC, cc * 0.85);
          }
        }
        float cs = cloudShadow(wp);
        vec3 Hh = normalize(V + uSunDir);
        float nh = max(dot(n, Hh), 0.0);
        float h2 = max(nh * nh, 1e-3);
        vec3 sunSpec = uSunColor * min(1.5 * (0.02 + 0.98 * pow(1.0 - max(dot(V, Hh), 0.0), 5.0)) * exp((1.0 - 1.0 / h2) / s2) / (3.14159 * s2 * h2 * h2 * max(ndv, 0.1)), 40.0)
          * cs * (1.0 - uCloudB.w) * smoothstep(0.0, 0.03, uSunDir.y);
        vec3 light = skyColor(vec3(0.0, 1.0, 0.0)) * 0.9 + uSunColor * max(uSunDir.y, 0.0) * 0.45 * cs;
        vec3 deep = vec3(0.012, 0.037, 0.060) * light;
        vec3 shallow = vec3(0.045, 0.17, 0.155) * light;
        vec3 body = mix(shallow, deep, smoothstep(0.5, 14.0, depth));
        vec3 col = mix(body, refl, fres) + sunSpec;
        float alpha = mix(smoothstep(-0.2, 5.0, depth), 1.0, fres * 0.8);
        // shoreline foam
        vec4 nz = texture(uNoise, p / 31.0 + t * 0.003);
        float shore = 1.0 - smoothstep(0.0, 1.4 + nz.r, depth);
        float wave = 0.5 + 0.5 * sin(t * 1.3 - depth * 3.5 + nz.g * 6.0);
        float foam = shore * smoothstep(0.35, 0.9, wave * nz.b + shore * 0.5) * step(-0.5, depth);
        #ifdef RIVER
        foam *= 0.12;
        #endif
        // whitecaps with stronger wind
        float caps = smoothstep(0.78, 0.92, texture(uNoise, p / 17.0 + wdir * t * 0.01).a * texture(uNoise, p / 71.0 - t * 0.002).r * 1.6) * smoothstep(12.0, 25.0, uWindKt) * smoothstep(3.0, 8.0, depth);
        foam = max(foam, caps * (1.0 - smoothstep(500.0, 3000.0, dist)));
        col = mix(col, light * 0.85, foam);
        alpha = max(alpha, foam);
        col = applyHaze(col, wp);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: true,
  });
}

export class Water {
  constructor(material, lakes) {
    this.material = material;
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
    this.ocean.position.set(Math.round(camera.position.x / 2000) * 2000, 0, Math.round(camera.position.z / 2000) * 2000);
  }
}
