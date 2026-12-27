// Volumetric clouds: raymarched through a spherical-shell layer at reduced resolution, lit by the sun (light march, several
// orders of scattering, dual-lobe phase) and by sky and ground, stopped by terrain and hazed with distance. Every frame takes
// other sample points; a second pass gathers the frames at twice the resolution (reprojected with the cloud distance), and a
// full-screen mesh composites the result into the scene with the mean cloud distance as depth.
import * as THREE from 'three';
import { U, GLSL_SKY, GLSL_WEATHER } from './shaderlib.js';
import { hash2, mix, rng } from './noise.js';

// --- tileable 3D noise: R = cloud body (Perlin-Worley), G = billows. Baked (tools/bake_clouds.py): 128 x 64 (height) x 128
let baked = null;
export const preloadCloudNoise = () => (baked ||= fetch(new URL('../../assets/textures/clouds3d.bin', import.meta.url)).then(async (r) => {
  const s = r.ok && new Uint8Array(await r.arrayBuffer());
  if (s && s.length === 128 * 64 * 128 * 2) baked.data = s;
}).catch(() => {}));
function cloudNoiseData(N) {
  const data = new Uint8Array(N * N * N * 4);
  const worleyPts = (cells, seed) => {
    const pts = new Float32Array(cells * cells * cells * 3);
    for (let i = 0; i < cells * cells * cells; i++) {
      pts[i * 3] = hash2(i, 1, seed); pts[i * 3 + 1] = hash2(i, 2, seed); pts[i * 3 + 2] = hash2(i, 3, seed);
    }
    return pts;
  };
  const worley = (x, y, z, cells, pts) => {
    const fx = x * cells, fy = y * cells, fz = z * cells;
    const ix = Math.floor(fx), iy = Math.floor(fy), iz = Math.floor(fz);
    let md = 9;
    for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const cx = ix + dx, cy = iy + dy, cz = iz + dz;
      const wx = ((cx % cells) + cells) % cells, wy = ((cy % cells) + cells) % cells, wz = ((cz % cells) + cells) % cells;
      const k = (wz * cells * cells + wy * cells + wx) * 3;
      const px = cx + pts[k] - fx, py = cy + pts[k + 1] - fy, pz = cz + pts[k + 2] - fz;
      const d = px * px + py * py + pz * pz;
      if (d < md) md = d;
    }
    return Math.min(1, Math.sqrt(md));
  };
  const vnoise = (x, y, z, P, seed) => {
    const fx = x * P, fy = y * P, fz = z * P;
    const ix = Math.floor(fx), iy = Math.floor(fy), iz = Math.floor(fz);
    const tx = fx - ix, ty = fy - iy, tz = fz - iz;
    const ux = tx * tx * (3 - 2 * tx), uy = ty * ty * (3 - 2 * ty), uz = tz * tz * (3 - 2 * tz);
    const h = (a, b, c) => hash2(((a % P) + P) % P + (((c % P) + P) % P) * 131, ((b % P) + P) % P, seed);
    const l0 = mix(mix(h(ix, iy, iz), h(ix + 1, iy, iz), ux), mix(h(ix, iy + 1, iz), h(ix + 1, iy + 1, iz), ux), uy);
    const l1 = mix(mix(h(ix, iy, iz + 1), h(ix + 1, iy, iz + 1), ux), mix(h(ix, iy + 1, iz + 1), h(ix + 1, iy + 1, iz + 1), ux), uy);
    return mix(l0, l1, uz);
  };
  const w1 = worleyPts(4, 11), w2 = worleyPts(8, 12), w3 = worleyPts(16, 13), w4 = worleyPts(32, 14);
  for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = (x + 0.5) / N, v = (y + 0.5) / N, w = (z + 0.5) / N;
    const per = vnoise(u, v, w, 4, 1) * 0.55 + vnoise(u, v, w, 8, 2) * 0.28 + vnoise(u, v, w, 16, 3) * 0.17;
    const wf = (1 - worley(u, v, w, 4, w1)) * 0.625 + (1 - worley(u, v, w, 8, w2)) * 0.25 + (1 - worley(u, v, w, 16, w3)) * 0.125;
    // Perlin-Worley: remap perlin by worley
    const pw = Math.max(0, Math.min(1, (per - (wf - 1)) / (1 - (wf - 1)) * 1.0));
    const shape = Math.max(0, Math.min(1, (pw - 0.45) * 1.6 + wf * 0.35));
    const det = (1 - worley(u, v, w, 8, w2)) * 0.5 + (1 - worley(u, v, w, 16, w3)) * 0.3 + (1 - worley(u, v, w, 32, w4)) * 0.2;
    const k = ((z * N + y) * N + x) * 4;
    data[k] = shape * 255; data[k + 1] = det * 255; data[k + 2] = wf * 255; data[k + 3] = 255;
  }
  return data;
}
function make3DNoise() {
  let d = baked?.data, N = [128, 64, 128];
  if (!d) { // file missing: a coarse set computed here
    const c = cloudNoiseData(32); N = [32, 32, 32]; d = new Uint8Array(32 ** 3 * 2);
    for (let i = 0; i < 32 ** 3; i++) { d[i * 2] = c[i * 4]; d[i * 2 + 1] = c[i * 4 + 1]; }
  }
  const t = new THREE.Data3DTexture(d, ...N);
  t.format = THREE.RGFormat;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

// --- tileable weather map (48 km): R = how far inside a cloud, G = wide slow variation. Clouds are round bodies of very different size.
function makeWeather(N) {
  const r = rng(4711), K = 48000 / N, pot = new Float32Array(N * N).fill(-1), W = (i) => ((i % N) + N) % N, C = [];
  // potential = how far inside the nearest body (1 per 2.8 km): a small cloud stays low, a wide one may tower
  for (const [n, r0, r1, gap] of [[70, 1000, 2400, 0.85], [360, 380, 1000, 0.55], [1200, 140, 380, 0.4]])
    for (let i = 0; i < n; i++) for (let k = 0; k < 24; k++) { // (a free place, not one inside another)
      const x = r() * 48000, y = r() * 48000, R = r0 + (r1 - r0) * r() ** 1.6;
      if (C.some((c) => { const dx = Math.abs(c.x - x), dy = Math.abs(c.y - y); return Math.hypot(Math.min(dx, 48000 - dx), Math.min(dy, 48000 - dy)) < (c.R + R) * gap; })) continue;
      C.push({ x, y, R, a: r() * 3.1416, e: 1 + 0.6 * r() }); break;
    }
  for (const { x: cx, y: cy, R, a, e } of C) {
    const c = Math.cos(a), s = Math.sin(a), o = R + 1100;
    for (let y = Math.floor((cy - o) / K); y <= (cy + o) / K; y++) for (let x = Math.floor((cx - o) / K); x <= (cx + o) / K; x++) {
      const dx = (x + 0.5) * K - cx, dy = (y + 0.5) * K - cy, j = W(y) * N + W(x), h = (R - Math.hypot(dx * c + dy * s, (dy * c - dx * s) * e)) / 2800;
      if (h > pot[j]) pot[j] = h;
    }
  }
  const vn = (u, v, P, seed) => {
    const fx = u * P, fy = v * P, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
    const ux = tx * tx * (3 - 2 * tx), uy = ty * ty * (3 - 2 * ty), h = (a, b) => hash2(((a % P) + P) % P, ((b % P) + P) % P, seed);
    return mix(mix(h(ix, iy), h(ix + 1, iy), ux), mix(h(ix, iy + 1), h(ix + 1, iy + 1), ux), uy);
  };
  const low = new Float32Array(N * N);
  for (let y = 0, i = 0; y < N; y++) for (let x = 0; x < N; x++, i++) {
    const u = (x + 0.5) / N, v = (y + 0.5) / N, a = vn(u, v, 20, 1), b = vn(u, v, 48, 2);
    low[i] = vn(u, v, 3, 5) * 0.6 + vn(u, v, 6, 6) * 0.28 + vn(u, v, 12, 7) * 0.12;
    pot[i] += (a * 0.45 + b * 0.35 + (N > 300 ? vn(u, v, 96, 3) * 0.2 : 0.1)) * 0.42;
  }
  const even = (f) => { // to an even distribution (by rank)
    const id = Uint32Array.from(f, (_, i) => i).sort((a, b) => f[a] - f[b]), o = new Float32Array(f.length);
    for (let i = 0; i < id.length; i++) o[id[i]] = i / (id.length - 1);
    return o;
  };
  const Q = Float32Array.from(pot).sort(), R = pot, G = even(low), data = new Uint16Array(N * N * 2), H = THREE.DataUtils.toHalfFloat;
  for (let i = 0; i < N * N; i++) { data[i * 2] = H(R[i]); data[i * 2 + 1] = H(G[i]); }
  const t = new THREE.DataTexture(data, N, N, THREE.RGFormat, THREE.HalfFloatType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  t.userData.thr = (share) => Q[Math.round(Math.min(Math.max(1 - share, 0), 1) * (N * N - 1))]; // threshold that leaves this share of the sky covered
  return t;
}

const SHELL_GLSL = /* glsl */ `
const float RE = 6371000.0;
vec2 rsph(vec3 ro, vec3 rd, vec3 c, float r) {
  vec3 oc = ro - c;
  float b = dot(oc, rd), cc = dot(oc, oc) - r * r, d = b * b - cc;
  if (d < 0.0) return vec2(-1.0);
  float s = sqrt(d);
  return vec2(-b - s, -b + s);
}
// returns (tEnter, tExit) of the cloud shell along the ray, tExit < 0 if none
vec2 shell(vec3 ro, vec3 rd, float base, float top) {
  vec3 C = vec3(ro.x, -RE, ro.z);
  float h = ro.y;
  vec2 b = rsph(ro, rd, C, RE + base), t = rsph(ro, rd, C, RE + top);
  if (h < base) {
    return vec2(b.y, t.y);
  } else if (h < top) {
    float ex = (b.x > 0.0) ? b.x : t.y;
    return vec2(0.0, ex);
  } else {
    if (t.x < 0.0) return vec2(-1.0);
    float ex = (b.x > 0.0) ? b.x : t.y;
    return vec2(t.x, ex);
  }
}
`;

export class Clouds {
  constructor(renderer, scene, quality, heightTex) {
    this.renderer = renderer;
    this.quality = quality;
    this.scale = quality === 'high' ? 0.42 : quality === 'medium' ? 0.33 : 0.25;
    this.steps = quality === 'high' ? 48 : quality === 'medium' ? 36 : 22;
    this.noise3 = make3DNoise();
    this.weather = makeWeather(quality === 'low' ? 256 : 512);
    U.uWeather.value = this.weather;
    const target = () => {
      const t = new THREE.WebGLRenderTarget(4, 4, { count: 2, type: THREE.HalfFloatType, depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter });
      t.textures[1].format = THREE.RedFormat; // opacity-weighted distance (km)
      return t;
    };
    this.rt = target(); this.hist = [target(), target()]; this.k = 0; this.n = 0; this.frame = 0;
    this.uniforms = Object.assign({}, U, {
      uNoise3: { value: this.noise3 },
      uHeightTex: { value: heightTex },
      uInvProj: { value: new THREE.Matrix4() },
      uInvView: { value: new THREE.Matrix4() },
      uCam: { value: new THREE.Vector3() },
      uAmbTop: { value: new THREE.Color() },
      uAmbBot: { value: new THREE.Color() },
      uSunL: { value: new THREE.Color() },
      uSteps: { value: this.steps },
      uJit: { value: new THREE.Vector4() }, // offset of the rays in the pixel, 1 / size of the target
      uFrame: { value: 0 }, uBlue: { value: new THREE.DataTexture(new Uint8Array(4).fill(128), 1, 1) },
      uPx: { value: 0.002 },                // angle of one pixel
    });
    this.uniforms.uBlue.value.needsUpdate = true;
    new THREE.TextureLoader().load(new URL('../../assets/textures/bluenoise64.png', import.meta.url).href, (t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; this.uniforms.uBlue.value = t; }, undefined, () => {});
    this.march = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: this.uniforms,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `
        precision highp float;
        precision highp sampler3D;
        layout(location = 0) out vec4 oCol; layout(location = 1) out vec4 oDist;
        varying vec2 vUv;
        uniform sampler3D uNoise3; uniform sampler2D uHeightTex; uniform sampler2D uBlue;
        uniform mat4 uInvProj; uniform mat4 uInvView; uniform vec3 uCam; uniform vec4 uJit; uniform float uFrame; uniform float uPx;
        uniform vec3 uAmbTop; uniform vec3 uAmbBot; uniform vec3 uSunL; uniform int uSteps;
        #define cameraPosition uCam // (this pass is drawn by a camera at the world origin: far from it every cloud was pure haze)
        ${GLSL_SKY}
        ${GLSL_WEATHER}
        ${SHELL_GLSL}
        float HG(float c, float g) { float g2 = g * g; return (1.0 - g2) / (4.0 * 3.14159 * pow(1.0 + g2 - 2.0 * g * c, 1.5)); }
        const vec3 BODY = vec3(4300.0, 2150.0, 4300.0), BILLOW = vec3(1080.0, 540.0, 1080.0);
        float gN; // body noise at the last point
        // Signed field of a cumulus: > 0 inside, about 1 per 2500 m. The weather map gives the footprint; what is needed grows with the
        // height, so sides stand up from a flat base and tops are domes, higher in the middle of large clouds; the body noise makes towers.
        float field(vec3 q, float hf, float pot) {
          gN = textureLod(uNoise3, q / BODY, 0.0).r - 0.5;
          float reach = (max(uCloudA.z, 0.3) - 0.02) * 1.5;
          return min(pot, reach * 0.7) - reach * hf * hf + gN * mix(0.16, 0.42, smoothstep(0.0, 0.35, hf));
        }
        float deck(vec3 q, float hf, float pot) { // stratus / overcast: a closed layer with a rolling top and a base of thick and thin regions
          vec2 s = textureLod(uNoise3, q / vec3(6100.0, 3050.0, 6100.0), 0.0).rg; float roll = textureLod(uNoise3, q / vec3(1700.0, 1000.0, 2100.0), 0.0).g;
          float b = (s.r - 0.5) * 0.18 + (roll - 0.5) * 0.1, top = 0.6 + (s.r - 0.5) * 0.62 + (roll - 0.5) * 0.24;
          float thin = mix(0.4, 1.0, smoothstep(0.12, 0.85, s.g * 0.6 + roll * 0.4));
          return clamp((top - hf) * 9.0, 0.0, 1.0) * smoothstep(b, b + 0.16, hf) * mix(thin, 1.0, smoothstep(0.15, 0.5, hf)) * smoothstep(-0.05, 0.1, pot);
        }
        float bump(vec3 q, float hf, float lod, float near) { // (near < 0: far away, weaker) // rounded billows above, torn shreds at the base; smaller ones on them close by
          float b = textureLod(uNoise3, q / BILLOW - vec3(0.0, uTime * 0.0011, 0.0), lod).g, f = smoothstep(0.02, 0.2, hf);
          float o = (mix(1.0 - b, b, f) - 0.5) * mix(0.09, 0.12, f) * (1.0 + min(near, 0.0));
          if (near > 0.0) { b = textureLod(uNoise3, q / (BILLOW * 0.23) - vec3(0.0, uTime * 0.004, 0.0), 0.0).g; o += (mix(1.0 - b, b, f) - 0.5) * 0.034 * near; }
          return o;
        }
        float dens(float e, float hf) { return clamp(e * mix(16.0, 46.0, smoothstep(-0.12, 0.12, gN)), 0.0, 1.0) * smoothstep(0.0, 0.05, hf); } // (some edges are crisp, some dissolve)
        void main() {
          oCol = vec4(0.0); oDist = vec4(0.0);
          vec4 ndc = vec4((vUv + uJit.xy * uJit.zw) * 2.0 - 1.0, 1.0, 1.0);
          vec4 vd = uInvProj * ndc; vd /= vd.w;
          vec3 rd = normalize((uInvView * vec4(vd.xyz, 0.0)).xyz);
          vec3 ro = uCam;
          float base = uCloudA.x, H = uCloudA.y - uCloudA.x, ov = uCloudB.w;
          vec2 tt = shell(ro, rd, uCloudA.x, uCloudA.y);
          float maxD = 70000.0;
          if (tt.y <= 0.0 || tt.x > maxD) return;
          float t0 = max(tt.x, 0.0), t1 = min(min(tt.y, t0 + 40000.0), maxD);
          // steps a ray may take. Only those that run along the layer towards the horizon need many (with fewer they ended on the way and the clouds there were missing)
          int N = ov > 0.5 ? uSteps * 2 : uSteps * 9 / 2;
          vec2 w0 = ro.xz + rd.xz * t0 + uCloudB.xy, w1 = ro.xz + rd.xz * t1 + uCloudB.xy, wm = 0.5 * (w0 + w1);
          float lo0 = cloudWide(w0), lo1 = cloudWide(wm), lo2 = cloudWide(w1); // (changes over tens of kilometres: read three times along the ray)
          float jit = fract(textureLod(uBlue, gl_FragCoord.xy / 64.0, 0.0).r + uFrame * 0.61803399);
          vec3 C = vec3(ro.x, -RE, ro.z);
          float Tr = 1.0, tw = 0.0, wsum = 0.0;
          vec3 acc = vec3(0.0);
          float cosT = dot(rd, uSunDir);
          float phase = mix(HG(cosT, 0.72), HG(cosT, -0.2), 0.4) * 4.0 * 3.14159;
          float sigma = 0.055 * (1.0 + uCloudB.z * 1.2 + 0.25 * smoothstep(0.5, 0.95, uCloudA.z));
          float even = (t1 - t0) / float(uSteps); // stride that crosses the whole layer
          float brief = max((t1 - t0) * 0.25, 10.0); // no step passes over more than a quarter of the way through the layer (just above its base that way is short)
          float t = t0 + jit * (tt.x > 0.0 ? min(even, 400.0) : min(ov > 0.5 ? 100.0 : 40.0, brief)); // (from within the layer every ray has to see what is close)
          vec3 sunC = mix(vec3(dot(uSunL, vec3(0.2126, 0.7152, 0.0722))) * vec3(0.98, 1.0, 1.03), uSunL, 0.75 * (1.0 - ov));
          for (int i = 0; i < 220; i++) {
            if (i >= N || t > t1 || Tr < 0.02) break;
            vec3 p = ro + rd * t;
            float alt = length(p - C) - RE;
            // terrain stops the ray
            float th = textureLod(uHeightTex, (p.xz + 40960.0) / 81920.0, 0.0).r;
            if (alt < th && abs(p.x) < 40900.0 && abs(p.z) < 40900.0) break;
            float hf = (alt - base) / H, kl = (t - t0) / max(t1 - t0, 1.0) * 2.0, wide = kl < 1.0 ? mix(lo0, lo1, kl) : mix(lo1, lo2, kl - 1.0), pot = cloudNear(p.xz + uCloudB.xy) + wide, left = (t1 - t) / float(N - i), foot = t * uPx;
            vec3 q = vec3(p.x + uCloudB.x, alt, p.z + uCloudB.y);
            float fine = max(foot * 1.3, mix(16.0, 9.0, 1.0 - smoothstep(300.0, 1500.0, t))), d = 0.0, e = 0.0, lod = log2(max(foot * 1.2, 8.0) / 8.0), near = t < 2600.0 ? 1.0 - smoothstep(900.0, 2600.0, t) : -0.45 * smoothstep(2600.0, 8000.0, t);
            if (ov > 0.5) { d = deck(q, hf, pot); fine = min(max(fine, 60.0), brief); if (d <= 0.001) { t += min(max(max(fine, 140.0), min(left, 100.0 + t * 0.12)), brief); continue; } }
            else {
              e = field(q, hf, pot);
              if (e < -0.07) { // clear air: as far as the field allows, faster only well away from any cloud
                t += clamp((-e - 0.045) * mix(1100.0, 2100.0, smoothstep(5000.0, 18000.0, t)), max(fine, min(left * 0.7, 40.0 + t * 0.07) * smoothstep(0.08, 0.28, -e)), 1500.0); continue;
              }
              d = dens(e + bump(q, hf, lod, near), hf);
            }
            if (d > 0.002) {
              float n0 = gN;
              // light: optical depth towards the sun (the first step sees the billows, the wide ones only the body)
              float od = 0.0, up = 0.0;
              if (ov > 0.5) {
                bool under = ro.y < base + 0.45 * H; vec3 lu = under ? vec3(0.0, 1.0, 0.0) : normalize(uSunDir + vec3(0.0, 0.2, 0.0)); // (from above the tops shade each other, below only the thickness counts)
                float us = under ? 70.0 : 45.0, y = 0.0; for (int k = 0; k < 3; k++) { y += us; up += deck(q + lu * y, hf + lu.y * y / H, pot) * us; us *= 2.4; }
                od = under ? up / max(uSunDir.y, 0.25) : up;
              } else {
                float ls = 34.0 * (0.75 + 0.5 * fract(jit * 5.0 + 0.3)), y = 0.0;
                for (int j = 0; j < 4; j++) {
                  y += ls; float h2 = hf + uSunDir.y * y / H;
                  if (h2 > 1.0) break;
                  vec3 lq = q + uSunDir * y; float le = field(lq, h2, j < 2 ? pot : cloudNear(lq.xz) + wide);
                  if (j < 2) le += bump(lq, h2, lod + 0.7, j < 1 ? near * 0.7 : min(near, 0.0));
                  od += clamp(le * mix(20.0, 9.0, float(j) * 0.33) + 0.25, 0.0, 1.0) * ls; ls *= 2.5;
                }
                gN = n0;
              }
              float h1 = clamp(hf, 0.0, 1.0);
              // several orders of scattering: each weaker, less directed, and reaching deeper
              float ms = exp(-sigma * od) * mix(1.0, phase, 0.85) + 0.45 * exp(-sigma * 0.22 * od) * mix(1.0, phase, 0.35) + 0.27 * exp(-sigma * 0.045 * od);
              float deep = clamp(e * 7.0, 0.0, 1.0); // hollows between the billows and the towers see less of the sky
              vec3 Ls = mix(sunC, uSunL, exp(-sigma * 0.3 * od)) * ms * (1.0 - 0.3 * exp(-d * 4.0)) * mix(1.0, 0.8, ov);
              vec3 La = mix(uAmbBot, uAmbTop, smoothstep(0.0, 0.55, h1)) * mix(1.0, 0.5, deep) * (0.62 + 0.38 * h1);
              if (ov > 0.5) {
                La *= mix(0.3, 1.0, exp(-0.05 * up * 0.035));
                Ls += sunC * exp(-up / (380.0 * (1.0 + uCloudB.z * 0.9))) * 1.6 * smoothstep(0.0, 0.2, uSunDir.y) * (1.0 - smoothstep(0.35, 0.8, h1)); // sunlight soaking through thin parts
              }
              float ds = fine * (1.0 + 2.0 * (1.0 - Tr)), a = exp(-sigma * d * ds);
              acc += Tr * (Ls + La) * (1.0 - 0.25 * uCloudB.z) * (1.0 - a);
              tw += t * Tr * (1.0 - a); wsum += Tr * (1.0 - a);
              Tr *= a; t += ds;
            } else t += max(fine, min(left, mix(16.0, 40.0, smoothstep(300.0, 1800.0, t)) + max(t - 3000.0, 0.0) * 0.006));
          }
          float alpha = 1.0 - Tr;
          if (alpha < 0.002) return;
          float tAvg = wsum > 0.0 ? tw / wsum : t0;
          vec3 hd;
          float T = hazeT(ro + rd * tAvg, hd);
          float k = (1.0 - smoothstep(mix(44000.0, 15000.0, ov), mix(68000.0, 34000.0, ov), tAvg)) * (1.0 - smoothstep(27000.0, 38500.0, tAvg - t0)); // (the layer thins out into the horizon haze instead of ending in a line)
          acc *= k / 1.0; alpha *= k;
          acc = acc * T + hazeColor(rd) * alpha * (1.0 - T);
          oCol = vec4(acc, alpha); oDist = vec4(alpha * tAvg * 0.001, 0.0, 0.0, 1.0);
        }`,
      depthTest: false, depthWrite: false,
    });
    const quad = (m) => { const s = new THREE.Scene(), q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m); q.frustumCulled = false; s.add(q); return s; };
    this.mScene = quad(this.march);
    this.mCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    // gathers the frames: the new samples are laid into the picture of the frames before, moved to where the clouds are now
    const blank = this.rt.textures;
    this.rUniforms = {
      uCur: { value: blank[0] }, uCurT: { value: blank[1] }, uHist: { value: null }, uHistT: { value: null },
      uInvProj: this.uniforms.uInvProj, uInvView: this.uniforms.uInvView, uPrev: { value: new THREE.Matrix4() }, uMove: { value: new THREE.Vector3() },
      uJit: this.uniforms.uJit, uCurRes: { value: new THREE.Vector2() }, uRes: { value: new THREE.Vector2() }, uHistRes: { value: new THREE.Vector2() }, uKeep: { value: 0 },
    };
    this.resolve = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, uniforms: this.rUniforms, vertexShader: this.march.vertexShader, depthTest: false, depthWrite: false,
      fragmentShader: /* glsl */ `
        precision highp float;
        layout(location = 0) out vec4 oCol; layout(location = 1) out vec4 oDist;
        varying vec2 vUv;
        uniform sampler2D uCur; uniform sampler2D uCurT; uniform sampler2D uHist; uniform sampler2D uHistT;
        uniform mat4 uInvProj; uniform mat4 uInvView; uniform mat4 uPrev; uniform vec3 uMove; uniform vec4 uJit; uniform vec2 uCurRes; uniform vec2 uRes; uniform vec2 uHistRes; uniform float uKeep;
        vec4 sharp(vec2 uv) { // Catmull-Rom in five taps: the picture stays crisp while it is moved again and again
          vec2 p = uv * uHistRes, c = floor(p - 0.5) + 0.5, f = p - c, f2 = f * f, f3 = f2 * f;
          vec2 w0 = f2 - 0.5 * (f3 + f), w1 = 1.5 * f3 - 2.5 * f2 + 1.0, w3 = 0.5 * (f3 - f2), w2 = 1.0 - w0 - w1 - w3, w12 = w1 + w2;
          vec2 a = (c - 1.0) / uHistRes, b = (c + w2 / w12) / uHistRes, d = (c + 2.0) / uHistRes;
          vec4 s = texture(uHist, vec2(b.x, a.y)) * (w12.x * w0.y) + texture(uHist, vec2(a.x, b.y)) * (w0.x * w12.y) + texture(uHist, b) * (w12.x * w12.y)
            + texture(uHist, vec2(d.x, b.y)) * (w3.x * w12.y) + texture(uHist, vec2(b.x, d.y)) * (w12.x * w3.y);
          return max(s / (w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y), 0.0);
        }
        void main() {
          vec2 g = vUv * uCurRes - uJit.xy; ivec2 ip = ivec2(floor(g)), hi = ivec2(uCurRes) - 1; vec2 off = g - vec2(ip) - 0.5;
          vec4 c = vec4(0.0), m = vec4(0.0), m2 = vec4(0.0); float best = 0.0; ivec2 bj = ip;
          for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
            ivec2 j = clamp(ip + ivec2(x, y), ivec2(0), hi); vec4 s = texelFetch(uCur, j, 0); if (!(dot(s, vec4(1.0)) < 1e5)) s = vec4(0.0);
            m += s; m2 += s * s; if (s.a > best) { best = s.a; bj = j; }
            if (x == 0 && y == 0) c = s;
          }
          vec2 suv = vUv - uJit.xy * uJit.zw;
          if (best < 0.002 && uKeep <= 0.0) { oCol = vec4(0.0); oDist = vec4(0.0); return; }
          float far = best > 0.002 ? texelFetch(uCurT, bj, 0).r / best : 20.0, dc = c.a > 0.01 ? texelFetch(uCurT, clamp(ip, ivec2(0), hi), 0).r / c.a : far; // distance of the cloud (km)
          m /= 9.0; m2 = sqrt(max(m2 / 9.0 - m * m, 0.0));
          // inside a cloud and right beside it (far: km) neighbours differ by chance only, and the frames before are of little use: too much moves.
          // A soft round mean of the samples around takes the grain out (a plain mean of 3 x 3 left square spots)
          float close = 1.0 - smoothstep(0.1, 0.45, far);
          if (close > 0.0) {
            vec4 sm = vec4(0.0); float sw = 0.0;
            for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
              vec2 dk = vec2(x, y) - off; float w = max(1.0 - dot(dk, dk) / 6.25, 0.0); if (w <= 0.0) continue;
              w *= w; vec4 s = texelFetch(uCur, clamp(ip + ivec2(x, y), ivec2(0), hi), 0); if (dot(s, vec4(1.0)) < 1e5) { sm += s * w; sw += w; }
            }
            sm /= max(sw, 1e-4); c = mix(c, sm, close); m = mix(m, sm, close); m2 *= 1.0 - 0.5 * close;
          }
          vec4 vd = uInvProj * vec4(vUv * 2.0 - 1.0, 1.0, 1.0); vd /= vd.w;
          vec3 rel = normalize((uInvView * vec4(vd.xyz, 0.0)).xyz) * far * 1000.0 + uMove;
          vec4 q = uPrev * vec4(rel, 1.0); vec2 h = q.xy / q.w * 0.5 + 0.5;
          float keep = q.w > 0.0 && all(greaterThan(h, vec2(0.0))) && all(lessThan(h, vec2(1.0))) ? uKeep : 0.0;
          if (keep <= 0.0) { oCol = texture(uCur, suv); oDist = vec4(texture(uCurT, suv).r, 0.0, 0.0, 1.0); return; }
          vec4 o = clamp(sharp(h), m - m2 * 1.5 - 0.004, m + m2 * 1.5 + 0.004);
          float ha = texture(uHist, h).a, dh = ha > 0.01 ? texture(uHistT, h).r / ha : dc; // (by itself: the opacity is corrected, and dividing by it later put small clouds behind the ground)
          vec2 e = off * uRes / uCurRes; // a sample counts most where it was taken
          float a = max((1.0 - keep) * (0.25 + 1.6 * exp(-1.4 * dot(e, e))), 0.02);
          a = min(a, 1.0); oCol = mix(o, c, a); oDist = vec4(mix(o.a * dh, c.a * dc, a), 0.0, 0.0, 1.0);
        }`,
    });
    this.rScene = quad(this.resolve);

    // composite in the main scene
    this.cUniforms = Object.assign({}, U, {
      uClouds: { value: null }, uCloudT: { value: null },
      uProj: { value: new THREE.Matrix4() }, uInvProj: this.uniforms.uInvProj,
    });
    this.composite = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: this.cUniforms,
      vertexShader: `varying vec2 vUv;
        #include <common>
        #include <logdepthbuf_pars_vertex>
        void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0);
        #include <logdepthbuf_vertex>
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        uniform sampler2D uClouds; uniform sampler2D uCloudT; uniform mat4 uProj; uniform mat4 uInvProj;
        #include <common>
        #include <logdepthbuf_pars_fragment>
        void main() {
          vec4 c = texture(uClouds, vUv);
          if (c.a < 0.003) discard;
          vec4 ndc = vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
          vec4 vd = uInvProj * ndc; vd /= vd.w;
          vec3 rdv = normalize(vd.xyz);
          // where the cloud really is (the layer entry is 0 when the camera flies at cloud height: far clouds then covered the aircraft)
          float te = max(texture(uCloudT, vUv).r / c.a * 1000.0, 40.0);
          float viewZ = te * (-rdv.z);
          #if defined( USE_LOGARITHMIC_DEPTH_BUFFER )
            gl_FragDepth = log2(1.0 + viewZ) * logDepthBufFC * 0.5;
          #elif defined( USE_REVERSED_DEPTH_BUFFER )
            vec4 clip = uProj * vec4(rdv * te, 1.0);
            gl_FragDepth = clamp(clip.z / clip.w, 1e-7, 1.0);
          #else
            vec4 clip = uProj * vec4(rdv * te, 1.0);
            gl_FragDepth = clamp(clip.z / clip.w * 0.5 + 0.5, 0.0, 0.99999);
          #endif
          // tone map / encode the un-premultiplied colour, then premultiply again
          gl_FragColor = vec4(c.rgb / max(c.a, 1e-4), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          gl_FragColor = vec4(gl_FragColor.rgb * c.a, c.a);
        }`,
      transparent: true, depthWrite: false, depthTest: true, premultipliedAlpha: true,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    }));
    this.composite.frustumCulled = false;
    this.composite.renderOrder = 900;
    this.composite.name = 'cloudComposite';
    scene.add(this.composite);
    this._size = new THREE.Vector2();
    this._cc = new THREE.Color(); this._cc2 = new THREE.Color();
    this._v = new THREE.Vector3(); this._last = { cam: new THREE.Vector3(), wx: 0, wz: 0, base: 0, key: '' };
  }

  reset() { this.n = 0; }

  update(camera, sky) {
    const cov = U.uCloudA.value.z;
    this.composite.visible = cov > 0.01;
    if (cov !== this._cov) { this._cov = cov; this._thr = cov > 0.9 ? -9 : this.weather.userData.thr((cov - 0.25) * 1.45); }
    U.uCloudA.value.w = this._thr;
    if (!this.composite.visible) { this.n = 0; return; }
    const r = this.renderer, u = this.uniforms, R = this.rUniforms, L = this._last;
    r.getDrawingBufferSize(this._size);
    const w = Math.max(16, Math.floor(this._size.x * this.scale)), h = Math.max(16, Math.floor(this._size.y * this.scale));
    if (this.rt.width !== w || this.rt.height !== h) this.rt.setSize(w, h);
    const old = this.hist[this.k], now = this.hist[1 - this.k], s2 = Math.min(1, Math.max(this.scale * 2, 0.5)), W = Math.max(16, Math.floor(this._size.x * s2)), H = Math.max(16, Math.floor(this._size.y * s2));
    if (now.width !== W || now.height !== H) now.setSize(W, H); // (the other one keeps its size: it is read by position)
    camera.updateMatrixWorld();
    u.uInvProj.value.copy(camera.projectionMatrixInverse);
    this.cUniforms.uProj.value.copy(camera.projectionMatrix);
    u.uInvView.value.copy(camera.matrixWorld);
    const cam = u.uCam.value.setFromMatrixPosition(camera.matrixWorld);
    u.uPx.value = 2 * Math.tan((camera.fov || 60) * Math.PI / 360) / (camera.zoom || 1) / h;
    // rays wander inside their pixel (Halton 2, 3) and along their way, so that the frames add up
    const f = this.frame = (this.frame + 1) % 1024, hal = (i, b) => { let q = 0, k = 1; while (i > 0) { k /= b; q += k * (i % b); i = Math.floor(i / b); } return q; };
    u.uJit.value.set(hal((f % 16) + 1, 2) - 0.5, hal((f % 16) + 1, 3) - 0.5, 1 / w, 1 / h); u.uFrame.value = f % 64;
    // light: sun colour from the sky model; ambient from zenith / horizon
    const s = sky.cloudSun;
    u.uSunL.value.setRGB(s.r, s.g, s.b).multiplyScalar(0.185); // (a sunlit top is about as bright as white paint)
    const zt = sky.zenith, hz = sky.horizon;
    const lum = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    u.uAmbTop.value.setRGB(zt.r * 0.8 + hz.r * 0.55, zt.g * 0.8 + hz.g * 0.55, zt.b * 0.8 + hz.b * 0.55);
    const lt = lum(u.uAmbTop.value);
    u.uAmbTop.value.lerp(this._cc.setRGB(lt, lt, lt), 0.4).multiplyScalar(0.46);
    const lb = lum(hz) * 0.42; // sunlit land and the sky around light the base
    u.uAmbBot.value.setRGB(lb * 0.93, lb * 0.98, lb * 1.06);
    // what the frames before are worth: nothing after a jump of the view or of the weather
    const B = U.uCloudB.value, A = U.uCloudA.value, key = `${A.z},${B.w}`, mv = R.uMove.value.copy(cam).sub(L.cam);
    if (mv.length() > 900 || key !== L.key || Math.hypot(B.x - L.wx, B.y - L.wz) > 200 || Math.abs(A.x - L.base) > 40) this.n = 0;
    mv.x += B.x - L.wx; mv.z += B.y - L.wz;
    L.cam.copy(cam); L.wx = B.x; L.wz = B.y; L.key = key; L.base = A.x;
    R.uCur.value = this.rt.textures[0]; R.uCurT.value = this.rt.textures[1]; R.uHist.value = old.textures[0]; R.uHistT.value = old.textures[1];
    R.uCurRes.value.set(w, h); R.uRes.value.set(W, H); R.uHistRes.value.set(old.width, old.height);
    R.uKeep.value = this.n ? Math.min(0.94, this.n / (this.n + 1)) : 0; this.n++;
    const prev = r.getRenderTarget();
    r.getClearColor(this._cc2);
    const ca = r.getClearAlpha();
    r.setClearColor(0x000000, 0);
    r.setRenderTarget(this.rt); r.render(this.mScene, this.mCam);
    r.setRenderTarget(now); r.render(this.rScene, this.mCam);
    r.setRenderTarget(prev);
    r.setClearColor(this._cc2, ca);
    this.cUniforms.uClouds.value = now.textures[0]; this.cUniforms.uCloudT.value = now.textures[1];
    this.k = 1 - this.k;
    // view of this frame for the next one (without the position: large coordinates cost precision)
    const V = this._view || (this._view = new THREE.Matrix4()); V.copy(camera.matrixWorldInverse).setPosition(0, 0, 0);
    R.uPrev.value.multiplyMatrices(camera.projectionMatrix, V);
  }
}
