// The sea surface shared by every water shader (ocean plane, coast and lakes inside the terrain shader, island water).
//  - WaveField: three repeating layers of real waves (long 577 m, middle 61 m, short 7 m tiles), summed from a wind-sea spectrum
//    plus a little swell every frame into a small texture array: slope x / z, squared slope, height. A fourth layer holds the white
//    water of the middle waves: it is born where a crest gets too high and steep, stays behind and falls apart within seconds.
//  - GLSL_SEA: waves larger than a pixel tilt the surface, smaller ones come back from the mip levels as slope variance. That
//    variance spreads the sun's glitter and lowers the mirror near the horizon, so the sea looks the same from 10 m and from 10 km.
import * as THREE from 'three';

const TAU = Math.PI * 2, G = 9.81;
const TILE = [577, 61, 7.1], TURN = [0, 0.6, -0.9];

export const SEA = {
  uWave: { value: null },
  uWaveK: { value: new THREE.Vector4(1 / TILE[0], 1 / TILE[1], 1 / TILE[2], 1) }, // 1 / tile length (m); 1 / standard deviation of the height
  uSeaV: { value: new THREE.Vector4(0.003, 0.008, 0.008, 0.011) }, // slope variance of each layer and of the ripples below them
  uSeaF: { value: new THREE.Vector4(0, 0, 4, 0) }, // whitecaps: share of the surface; -; wind (m/s)
  uSeaD: { value: new THREE.Vector2(1, 0) },       // downwind
  uSeaDeep: { value: new THREE.Vector3(0.004, 0.020, 0.036) }, // reflectance of deep water
  uSeaL: { value: new THREE.Vector3(0, 1, 0) }, uSeaLc: { value: new THREE.Color(0, 0, 0) }, // sun, or the moon at night
};

const m2 = (a) => { const c = Math.cos(a).toFixed(5), s = Math.sin(a); return `mat2(${c}, ${(-s).toFixed(5)}, ${s.toFixed(5)}, ${c})`; };

// needs uNoise, GLSL_SKY, GLSL_WEATHER and GLSL_UTIL before it
export const GLSL_SEA = /* glsl */ `
uniform highp sampler2DArray uWave;
uniform vec4 uWaveK; uniform vec4 uSeaV; uniform vec4 uSeaF; uniform vec2 uSeaD; uniform vec3 uSeaDeep; uniform vec3 uSeaL; uniform vec3 uSeaLc;
vec4 seaTap(vec2 p, vec2 gx, vec2 gy, mat2 m, float k, float l) { // xy mean slope, z mean squared slope, w height
  vec4 w = textureGrad(uWave, vec3((m * p) * k, l), (m * gx) * k, (m * gy) * k);
  return vec4(w.xy * m, w.zw);
}
vec4 seaNoise(vec2 p, vec2 gx, vec2 gy, float s, vec2 o) { return textureGrad(uNoise, p / s + o, gx / s, gy / s); }
// white water of the breaking crests (4th wave layer), 0 ... 1. crest: height of the long waves here (standard deviations)
float seaCaps(vec2 p, vec2 gx, vec2 gy, float pix, vec2 dr, float crest) {
  const mat2 m = ${m2(TURN[1])};
  float f = textureGrad(uWave, vec3((m * p) * uWaveK.y, 3.0), (m * gx) * uWaveK.y, (m * gy) * uWaveK.y).x;
#ifdef HQ
  const mat2 mb = ${m2(TURN[1] + 0.37)};
  float kb = uWaveK.y * 0.713;
  f = max(f, textureGrad(uWave, vec3((mb * p) * kb, 3.0), (mb * gx) * kb, (mb * gy) * kb).x);
#endif
  if (f < 0.02) return 0.0;
  // in groups, more of them on the backs of the long waves: this also hides that the layer repeats
  float g = seaNoise(p - dr * 0.6, gx, gy, 311.0, vec2(0.15)).r * 0.5 + seaNoise(p - dr * 0.8, gx, gy, 83.0, vec2(0.7, 0.3)).g * 0.5;
  f *= smoothstep(0.44, 0.60, g + 0.05 * clamp(crest, -1.5, 2.5));
  float fine = 1.0 - smoothstep(0.35, 1.5, pix), rough = f * 0.45; // from further away only the mean of it is left
  if (fine <= 0.0 || f < 0.02) return rough;
  float n = seaNoise(p - dr * 0.15, gx, gy, 9.0, vec2(0.6)).a * 0.6 + seaNoise(p - dr * 0.15, gx, gy, 2.9, vec2(0.2)).r * 0.4;
  float solid = smoothstep(0.55, 1.0, f + (n - 0.5) * 1.5), lace = smoothstep(1.0 - f, 1.35 - f, n + 0.05) * smoothstep(0.04, 0.35, f);
  return mix(rough, max(solid * 0.9, lace * 0.45), fine);
}
// light leaving the water at wp, before the haze. gx, gy = dFdx / dFdy of wp.xz; body = reflectance of the water itself;
// open = 1 open sea ... 0 sheltered (no long waves); surf = foam at the shore
vec3 seaLight(vec3 wp, vec2 gx, vec2 gy, vec3 body, float open, float surf) {
  vec2 p = wp.xz;
  vec3 V = cameraPosition - wp;
  float dist = length(V); V /= max(dist, 1e-3);
  float lx = length(gx), ly = length(gy), pix = max(lx, ly);
  // gusts and slicks: rougher and calmer water, hundreds of metres to kilometres across, drawn out along the wind
  vec2 dr = uSeaD * uTime;
  float g0 = smoothstep(0.3, 0.7, seaNoise(p - dr * 2.0, gx, gy, 5300.0, vec2(0.0)).r * 0.6 + seaNoise(p - dr * 1.3, gx, gy, 1270.0, vec2(0.37)).g * 0.4);
  vec2 ac = vec2(-uSeaD.y, uSeaD.x);
  mat2 st = mat2(uSeaD.x / 1100.0, ac.x / 90.0, uSeaD.y / 1100.0, ac.y / 90.0); // streaks
  float g1 = textureGrad(uNoise, st * p, st * gx, st * gy).b - 0.5;
  float gust = mix(0.55, 1.45, g0) * (1.0 + g1 * clamp(uSeaF.z * 0.08, 0.1, 0.7));
  // ---- waves
  vec4 a = seaTap(p, gx, gy, ${m2(TURN[0])}, uWaveK.x, 0.0);
#ifdef HQ
  vec4 a2 = seaTap(p, gx, gy, ${m2(TURN[0] + 0.26)}, uWaveK.x * 0.618, 0.0); // a second, larger copy: no visible repeat from the air
  vec2 s = a.xy * 0.75 + a2.xy * 0.66;
  float v = max(a.z - dot(a.xy, a.xy), 0.0) * 0.5625 + max(a2.z - dot(a2.xy, a2.xy), 0.0) * 0.4356, h = (a.w * 0.75 + a2.w * 1.068) * 0.766;
#else
  vec2 s = a.xy; float v = max(a.z - dot(a.xy, a.xy), 0.0), h = a.w;
#endif
  float op = max(open, 0.0); s *= op; v *= op * op;
  float sb = (open < 0.0 ? 0.1 : mix(0.55, 1.0, open)) * mix(0.8, 1.2, g0), kb = 1.0 - smoothstep(12.0, 26.0, pix), kc = 1.0 - smoothstep(1.0, 2.2, pix);
  float vb = uSeaV.y;
  if (kb > 0.0) {
    vec4 b = seaTap(p, gx, gy, ${m2(TURN[1])}, uWaveK.y, 1.0);
#ifdef HQ
    vec4 b2 = seaTap(p, gx, gy, ${m2(TURN[1] + 0.37)}, uWaveK.y * 0.713, 1.0);
    s += (b.xy * 0.75 + b2.xy * 0.66) * sb * kb;
    vb = mix(vb, max(b.z - dot(b.xy, b.xy), 0.0) * 0.5625 + max(b2.z - dot(b2.xy, b2.xy), 0.0) * 0.4356, kb);
#else
    s += b.xy * sb * kb; vb = mix(vb, max(b.z - dot(b.xy, b.xy), 0.0), kb);
#endif
  }
  float vc = uSeaV.z;
#ifdef HQ
  if (kc > 0.0) {
    vec4 c = seaTap(p, gx, gy, ${m2(TURN[2])}, uWaveK.z, 2.0);
    s += c.xy * sqrt(gust) * kc; vc = mix(vc, max(c.z - dot(c.xy, c.xy), 0.0), kc);
  }
#endif
  v += vb * sb * sb + (vc + uSeaV.w) * gust;
  // ---- mirror
  vec3 n = normalize(vec3(-s.x, 1.0, -s.y));
  float nv = dot(n, V);
  if (nv < 0.04) { n = normalize(n + V * (0.04 - nv)); nv = max(dot(n, V), 0.02); }
  float sg = sqrt(v * 0.5), g4 = 1.0 - nv; g4 *= g4; g4 *= g4;
  float fr = 0.02 + 0.98 * pow(max(1.0 - nv, 0.0), 5.0 * exp(-2.69 * sg)) / (1.0 + 22.7 * sg * sqrt(sg));
  // seen at a low angle, the visible sides of the unresolved waves are those tilted toward the eye
  vec3 R = reflect(-V, normalize(n + vec3(V.x, 0.0, V.z) * sg * 0.9 * g4));
  R.y = abs(R.y) + 0.008;
  R = normalize(R);
  vec3 up = skyColor(vec3(0.0, 1.0, 0.0)), refl = skyColor(R);
  if (uCloudA.z > 0.02 && uCloudB.w < 0.99) { // cumulus: where the mirrored ray meets the cloud layer (a closed deck is in the sky colour already)
    float tb = (mix(uCloudA.x, uCloudA.y, 0.25) - wp.y) / R.y;
    if (tb > 0.0 && tb < 60000.0) {
      float w = min(sg * tb / 2300.0, 0.6); // rough water smears their outline
      float cc = smoothstep(-0.14 - w, 0.24 + w, cloudPot(p + R.xz * tb)) * exp(-tb / 30000.0) * (1.0 - uCloudB.w);
      vec3 cl = up * 1.5 + uSunColor * (0.25 + 1.1 * max(uSunDir.y, 0.0)) * (0.6 - 0.45 * dot(normalize(R.xz + 1e-5), normalize(uSunDir.xz + 1e-5)));
      refl = mix(refl, cl, cc * 0.85);
    }
  }
  float cs = cloudShadow(wp);
  // ---- glitter of the sun (Cox and Munk): the share of facets tilted just so
  vec3 glit = vec3(0.0);
  if (uSeaL.y > 0.0) {
    vec3 H = normalize(V + uSeaL);
    vec2 ds = -H.xz / max(H.y, 0.05) - s;
    float h2 = H.y * H.y, vs = v + 3e-4, fh = 0.02 + 0.98 * pow(1.0 - clamp(dot(V, H), 0.0, 1.0), 5.0);
    glit = mix(uSeaLc, vec3(dot(uSeaLc, vec3(0.3333))), 0.45) * min(1.25 * fh * exp(-dot(ds, ds) / vs) / (3.14159 * vs * h2 * h2 * 4.0 * max(nv, 0.05 + 0.35 * sg)), 50.0) * cs * (1.0 - uCloudB.w) * smoothstep(0.0, 0.03, uSeaL.y);
  }
  // ---- the water itself, and foam
  vec3 light = up * 0.9 + uSunColor * max(uSunDir.y, 0.0) * 0.45 * cs;
  float hs = h * uWaveK.w;
  body += vec3(0.001, 0.007, 0.006) * max(hs, 0.0) * open * clamp(uSeaF.z * 0.1, 0.0, 1.2) * (1.0 - smoothstep(200.0, 1500.0, dist)); // light through the crests
  vec3 c = mix(body * light, refl, fr) + glit;
  float foam = surf;
  if (uSeaF.x > 0.0 && open > 0.5) {
    float far = smoothstep(4.0, 11.0, pix), cap = uSeaF.x * (0.4 + 1.2 * g0) * 0.7;
    if (far < 1.0) cap = mix(seaCaps(p, gx, gy, pix, dr, hs) * (0.6 + 0.6 * g0), cap, far);
    foam = max(foam, cap * smoothstep(0.5, 1.0, open));
  }
  return mix(c, light * 0.8, clamp(foam, 0.0, 1.0));
}
`;

// one wave train after the other, sharpened crests: exp(sin - 1) keeps the troughs flat
const FIELD_FRAG = (n) => /* glsl */ `
precision highp float;
uniform vec4 uW[${n}]; // wave vector (radians per tile), height, phase
uniform float uInv;
varying vec2 vUv;
void main() {
  vec3 a = vec3(0.0);
  for (int i = 0; i < ${n}; i++) {
    vec4 w = uW[i];
    float f = dot(w.xy, vUv) + w.w, e = exp(sin(f) - 1.0) * w.z;
    a.x += e - 0.46576 * w.z; a.yz += w.xy * (e * cos(f));
  }
  a.yz *= uInv;
  gl_FragColor = vec4(a.yz, dot(a.yz, a.yz), a.x);
}`;

// what is left of the white water (it spreads a little), and what breaks now: too high and too steep at the front
const FOAM_FRAG = /* glsl */ `
precision highp float; precision highp sampler2DArray;
uniform sampler2DArray uWave; uniform sampler2D uPrev;
uniform vec4 uB; // downwind in the frame of the layer / deviation of the slope; 1 / deviation of the height; threshold
uniform vec3 uT; // decay, spreading, 1 / size
uniform float uLod;
varying vec2 vUv;
void main() {
  vec4 w = textureLod(uWave, vec3(vUv, 1.0), uLod); // (without the ripples: crests of 2 m and more break, in one piece)
  float v = 0.75 * w.w * uB.z - 0.65 * dot(w.xy, uB.xy), e = uT.z;
  float o = mix(texture2D(uPrev, vUv).x, (texture2D(uPrev, vUv + vec2(e, 0.0)).x + texture2D(uPrev, vUv - vec2(e, 0.0)).x + texture2D(uPrev, vUv + vec2(0.0, e)).x + texture2D(uPrev, vUv - vec2(0.0, e)).x) * 0.25, uT.y);
  gl_FragColor = vec4(max(o * uT.x, clamp((v - uB.w) * 1.1, 0.0, 1.0)), 0.0, 0.0, 1.0);
}`;

function rng(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }

export class WaveField {
  constructor(renderer, quality = 'high') {
    this.renderer = renderer;
    const S = this.size = quality === 'low' ? 128 : 256;
    this.N = quality === 'low' ? 32 : 56;
    this.layers = quality === 'low' ? 2 : 3;
    this.rt = new THREE.WebGLArrayRenderTarget(S, S, 4, {
      type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, generateMipmaps: true, mipmapsAutoUpdate: false,
      minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping,
      anisotropy: quality === 'low' ? 1 : Math.min(4, renderer.capabilities.getMaxAnisotropy()),
    });
    this.rt.texture.name = 'waves';
    SEA.uWave.value = this.rt.texture;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uW: { value: Array.from({ length: this.N }, () => new THREE.Vector4()) }, uInv: { value: 1 } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: FIELD_FRAG(this.N), depthTest: false, depthWrite: false, toneMapped: false,
    });
    this.scene = new THREE.Scene();
    const q = (this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat)); q.frustumCulled = false;
    this.scene.add(q);
    const pass = (uniforms, fragmentShader) => new THREE.ShaderMaterial({ uniforms, vertexShader: this.mat.vertexShader, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false });
    this.foam = [0, 1].map(() => new THREE.WebGLRenderTarget(S, S, { type: THREE.HalfFloatType, format: THREE.RedFormat, depthBuffer: false, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping }));
    this.foamMat = pass({ uWave: SEA.uWave, uPrev: { value: null }, uB: { value: new THREE.Vector4() }, uT: { value: new THREE.Vector3(1, 0, 1 / S) }, uLod: { value: Math.log2(S / 64) } }, FOAM_FRAG);
    this.copyMat = pass({ uPrev: { value: null } }, 'uniform sampler2D uPrev; varying vec2 vUv; void main() { gl_FragColor = vec4(texture2D(uPrev, vUv).x, 0.0, 0.0, 1.0); }');
    this.last = 0;
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.key = '';
    this.sets = [];
    this.fresh = 0;
  }

  // wind sea for a wind of U m/s blowing toward (dx, dz), plus a weak swell from another direction
  _pick(dx, dz, U) {
    const nMax = this.size / 4, N = this.N, wind = Math.atan2(dz, dx);
    const total = 0.003 + 0.00512 * U, lp = Math.max(1.5, TAU * U * U / (0.77 * G)); // Cox and Munk; length of the dominant waves
    const dens = total / Math.log(Math.max(lp, 2) / 0.005); // slope variance per e-fold of the wave length
    const V = [0, 0, 0];
    let hv = 0;
    this.sets = [];
    for (let l = 0; l < 3; l++) {
      const L = TILE[l], lo = L / nMax, hi = l ? TILE[l - 1] / nMax : L / 2, r = rng(911 + l * 77), W = [];
      const add = (len, ang, slope2) => {
        const k0 = TAU / len, c = Math.cos(TURN[l]), s = Math.sin(TURN[l]);
        const kx = Math.cos(ang) * k0, kz = Math.sin(ang) * k0;
        // whole numbers of waves per tile, so that the layer repeats without a seam
        let nx = Math.round((c * kx + s * kz) * L / TAU), nz = Math.round((-s * kx + c * kz) * L / TAU);
        if (!nx && !nz) nx = 1;
        const k = Math.hypot(nx, nz) * TAU / L, a = Math.sqrt(2 * slope2) / k, A = a * 2.3367 * Math.sqrt(0.851); // (profile scaled to the same slope variance)
        W.push({ x: nx * TAU, z: nz * TAU, A, w: Math.sqrt(G * k * (1 + (k / 370) ** 2)), p: r() * TAU });
        V[l] += slope2; hv += a * a / 2;
      };
      if (l === 0) for (const [len, off, amp] of [[108, 0.75, 0.13], [84, 0.62, 0.10], [63, 0.9, 0.07]]) add(len, wind + off, (amp * TAU / len) ** 2 / 2);
      const n = N - W.length, share = dens * Math.log(hi / lo) / n;
      for (let i = 0; i < n; i++) {
        const len = hi * (lo / hi) ** ((i + r()) / n), x = len / lp; // (evenly spaced in the logarithm of the length)
        const spread = Math.min(1.05, 0.38 + 0.16 * Math.max(0, -Math.log(Math.max(x, 1e-4)))), g = (r() + r() + r() - 1.5) * 1.15;
        add(len, wind + g * spread * 1.4, Math.max(share * Math.exp(-1.25 * x * x), 1e-12));
      }
      this.sets.push(W);
    }
    if (this.layers < 3) V[2] += 0;
    SEA.uSeaV.value.set(V[0], V[1], V[2], dens * Math.log(TILE[2] / nMax / 0.005));
    SEA.uWaveK.value.w = 1 / Math.max(Math.sqrt(hv), 0.02);
    const cov = Math.min(0.06, 6e-6 * U ** 3.41); // Monahan, a little more: only the fresh white of it is drawn
    SEA.uSeaF.value.set(cov < 1e-4 ? 0 : cov, 0, U, 0);
    // breaking crests: threshold that whitens the wanted share of the layer (fitted to a run of it; the shader shows about a third of them)
    const x = 0.65 * Math.log(Math.max(cov, 1e-4)) + 4.56, c = Math.cos(TURN[1]), s = Math.sin(TURN[1]), si = (k) => (k ? Math.sin(k / 128) / (k / 128) : 1); // (si: what mip level 2 leaves of a wave)
    let dh = 0, ds = 0;
    for (const w of this.sets[1]) { const k = ((c * dx + s * dz) * w.x + (c * dz - s * dx) * w.z) / TILE[1], a = w.A * si(w.x) * si(w.z); dh += a * a * 0.0916; ds += (a * k) ** 2 * 0.1076; } // (variances of the profile)
    dh = Math.sqrt(dh); ds = Math.sqrt(ds);
    this.foamMat.uniforms.uB.value.set((c * dx + s * dz) / ds, (c * dz - s * dx) / ds, 1 / dh, 2.292 - 0.332 * x - 0.0274 * x * x);
    SEA.uSeaD.value.set(dx, dz);
    this.fresh = 0;
  }

  // dx, dz: where the wind blows to; U: m/s; alt: camera height (short waves are only redrawn where they can be seen)
  update(time, dx, dz, U, alt) {
    U = Math.min(Math.max(U, 0.6), 24);
    const key = `${Math.round(U * 2)}|${Math.round(Math.atan2(dz, dx) * 10)}`;
    if (key !== this.key) { this.key = key; this._pick(dx, dz, U); }
    const r = this.renderer, prev = r.getRenderTarget(), face = r.getActiveCubeFace(), lvl = r.getActiveMipmapLevel();
    const first = this.fresh < 1, todo = [], foam = SEA.uSeaF.value.x > 0 && alt < 6000;
    if (foam && !this.foamed) { // (white water of the seconds before the first picture)
      this.foamed = true;
      for (let k = 12; k > 0; k--) { this._field(1, time - k * 0.25, true); this._foam(0.25, false); }
    }
    for (let l = 0; l < this.layers; l++) if (first || l === 0 || (l === 1 ? alt < 6000 : alt < 900)) todo.push(l);
    this.fresh = 1;
    todo.forEach((l, i) => this._field(l, time, !foam && i === todo.length - 1)); // (three rebuilds the mips of all layers: once is enough)
    if (foam) this._foam(Math.min(Math.max(time - this.last, 0), 0.25), true);
    this.last = time;
    r.setRenderTarget(prev, face, lvl);
  }

  _draw(mat, target, layer) { const r = this.renderer; this.quad.material = mat; r.setRenderTarget(target, layer); r.render(this.scene, this.cam); }

  _field(l, time, mips = false) {
    const W = this.sets[l], u = this.mat.uniforms, v = u.uW.value;
    for (let k = 0; k < this.N; k++) v[k].set(W[k].x, W[k].z, W[k].A, (W[k].p - W[k].w * time) % TAU);
    u.uInv.value = 1 / TILE[l];
    this.rt.texture.mipmapsAutoUpdate = mips;
    this._draw(this.mat, this.rt, l);
  }

  _foam(dt, show) {
    const [a, b] = this.foam, u = this.foamMat.uniforms;
    if (dt > 0) {
      u.uPrev.value = a.texture; u.uT.value.x = Math.exp(-dt / 2.2); u.uT.value.y = 1 - Math.exp(-dt * 2);
      this._draw(this.foamMat, b, 0); this.foam = [b, a];
    }
    if (!show) return;
    this.copyMat.uniforms.uPrev.value = this.foam[0].texture;
    this.rt.texture.mipmapsAutoUpdate = true;
    this._draw(this.copyMat, this.rt, 3);
  }
}
