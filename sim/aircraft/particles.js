// One GPU particle system for all crash / landing effects: a ring buffer of instanced camera-facing quads.
// Motion is analytic in the vertex shader (initial velocity, linear drag toward the wind, gravity / buoyancy,
// ground clamp), so the CPU only writes a slot when a particle is born. Premultiplied-alpha blending lets
// normal (smoke, dust, spray) and additive (sparks, fire) particles share one draw call.
import * as THREE from 'three';

export const PT = { SMOKE: 0, DUST: 1, WATER: 2, SPARK: 3, FIRE: 4, DROPS: 5 };

const VS = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
#include <logdepthbuf_pars_vertex>
attribute vec4 aP0;   // xyz start (relative to mesh origin), birth time
attribute vec4 aV0;   // xyz start velocity, life
attribute vec4 aSz;   // size0, size1, drag k, gravity factor (+ falls, - rises)
attribute vec4 aCol;  // rgb, alpha
attribute vec4 aMisc; // type, seed, ground y (relative), wind factor
uniform float uTime;
uniform vec3 uWind;
varying vec2 vUv;
varying vec4 vCol;
varying float vType;
varying float vX;
varying float vSeed;
varying float vGnd;
void main() {
  vGnd = 1.0;
  float age = uTime - aP0.w;
  float life = aV0.w;
  float x = age / life;
  vUv = position.xy * 0.5 + 0.5;
  vType = aMisc.x;
  vSeed = aMisc.y;
  vX = x;
  if (x < 0.0 || x > 1.0 || life <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vCol = vec4(0.0); return; }
  float k = max(aSz.z, 0.02);
  vec3 vt = uWind * aMisc.w + vec3(0.0, -9.81 * aSz.w / k, 0.0);
  float ek = exp(-k * age);
  vec3 p = aP0.xyz + (aV0.xyz - vt) * (1.0 - ek) / k + vt * age;
  p.y = max(p.y, aMisc.z);
  float grow = 1.0 - (1.0 - x) * (1.0 - x);
  float size = mix(aSz.x, aSz.y, aMisc.x < 2.5 ? sqrt(grow) : grow);
  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  vec2 corner = position.xy;
  bool streak = abs(aMisc.x - 3.0) < 0.5 || aMisc.x > 4.5;
  if (streak) {
    // sparks / water drops: streak along the projected velocity (motion blur over ~1/30 s)
    vec3 v = vt + (aV0.xyz - vt) * ek;
    if (p.y <= aMisc.z + 0.001) v.y = 0.0;
    vec3 vv = mat3(modelViewMatrix) * v;
    vec2 d = vv.xy;
    float L = length(d);
    vec2 dir = L > 1e-4 ? d / L : vec2(1.0, 0.0);
    vec2 perp = vec2(-dir.y, dir.x);
    float len = max(size, L * (aMisc.x > 4.5 ? 0.045 : 0.035));
    mvPosition.xy += dir * corner.x * len + perp * corner.y * size;
  } else {
    float a = aMisc.y * 6.2831 + age * (fract(aMisc.y * 7.13) - 0.5) * 0.8;
    float c = cos(a), s = sin(a);
    vec2 off = vec2(c * corner.x - s * corner.y, s * corner.x + c * corner.y) * size;
    if (aMisc.x > 3.5) {
      // flames: tall tongues, only slightly tilted
      float t = (aMisc.y - 0.5) * 0.5;
      off = vec2(cos(t) * corner.x * 0.7 - sin(t) * corner.y * 1.35, sin(t) * corner.x * 0.7 + cos(t) * corner.y * 1.35 + 0.35) * size;
    }
    mvPosition.xy += off;
    // world height of this corner above the ground -> soft fade where the billboard cuts the ground
    float wy = p.y + off.x * viewMatrix[1][0] + off.y * viewMatrix[1][1];
    vGnd = (wy - aMisc.z) / max(size, 0.05);
  }
  // fade: quick fade-in, long fade-out
  float fade = smoothstep(0.0, streak ? 0.02 : 0.07, x) * pow(1.0 - x, streak ? 1.0 : 1.4);
  // fade out sprites that get very close to the camera (no screen-filling blobs)
  fade *= smoothstep(0.4, 1.0 + size * 1.5, -mvPosition.z);
  vCol = vec4(aCol.rgb, aCol.a * fade);
  gl_Position = projectionMatrix * mvPosition;
  #include <logdepthbuf_vertex>
  #include <fog_vertex>
}`;

const FS = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
uniform sampler2D uMap;
uniform vec3 uSunV;     // view-space direction toward the sun
uniform vec3 uSunCol;
uniform vec3 uAmb;
varying vec2 vUv;
varying vec4 vCol;
varying float vType;
varying float vX;
varying float vSeed;
varying float vGnd;
void main() {
  #include <logdepthbuf_fragment>
  vec2 c = vUv * 2.0 - 1.0;
  float r2 = dot(c, c);
  vec3 col;
  float a;
  bool additive = vType > 2.5 && vType < 4.5;
  if (abs(vType - 3.0) < 0.5 || vType > 4.5) {
    float w = 1.0 - abs(c.y);
    float l = 1.0 - c.x * c.x;
    if (vType < 4.5) {
      // spark streak: hot core
      a = w * w * l * vCol.a;
      col = vCol.rgb * (1.0 + 2.0 * w * w);
    } else {
      // water drop streak: lit, soft
      a = w * l * vCol.a;
      col = vCol.rgb * (uAmb + uSunCol * 0.75);
    }
  } else {
    // soft puff from the noise texture (4 variants in a 2x2 atlas)
    float v = floor(fract(vSeed * 3.7) * 4.0);
    vec2 uv = (vUv + vec2(mod(v, 2.0), floor(v / 2.0))) * 0.5;
    float d = texture2D(uMap, uv).r;
    float edge = 1.0 - smoothstep(0.55, 1.0, r2);
    a = d * edge * vCol.a * smoothstep(0.0, 0.6, vGnd);
    if (vType > 3.5) {
      // fire: white-yellow core -> orange -> deep red, additive
      float h = clamp(vX * 1.4 + (1.0 - d) * 0.5, 0.0, 1.0);
      vec3 fc = mix(vec3(1.0, 0.85, 0.45), vec3(1.0, 0.38, 0.06), smoothstep(0.0, 0.45, h));
      fc = mix(fc, vec3(0.45, 0.06, 0.01), smoothstep(0.45, 1.0, h));
      col = fc * vCol.rgb * (1.3 + 2.6 * d * (1.0 - h));
      a *= 1.0 - smoothstep(0.6, 1.0, h);
    } else {
      // lit puff: fake sphere normal, wrapped diffuse + ambient, thin edges glow a bit (forward scatter)
      vec3 n = normalize(vec3(c * 0.9, sqrt(max(0.05, 1.0 - r2))));
      float dif = clamp(dot(n, uSunV) * 0.6 + 0.4, 0.0, 1.0);
      float thin = (1.0 - d) * 0.25;
      col = vCol.rgb * (uAmb + uSunCol * (dif + thin));
      if (vType > 1.5) col += uSunCol * 0.15 * pow(max(0.0, dot(n, uSunV)), 8.0); // water glints
    }
  }
  if (a < 0.002) discard;
  #ifdef USE_FOG
    #ifdef FOG_EXP2
      float fogF = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
    #else
      float fogF = smoothstep(fogNear, fogFar, vFogDepth);
    #endif
    if (additive) a *= 1.0 - fogF; else col = mix(col, fogColor, fogF);
  #endif
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  // premultiplied output; additive particles leave the destination alpha untouched
  gl_FragColor = vec4(gl_FragColor.rgb * a, additive ? 0.0 : a);
}`;

function puffAtlas(size = 256) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const g = cv.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, size, size);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const h = size / 2;
  for (let v = 0; v < 4; v++) {
    const ox = (v % 2) * h, oy = Math.floor(v / 2) * h;
    g.save();
    g.beginPath();
    g.rect(ox, oy, h, h);
    g.clip();
    g.globalCompositeOperation = 'lighter';
    // cluster of soft blobs -> billowy puff
    for (let i = 0; i < 26; i++) {
      const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * h * 0.24;
      const x = ox + h / 2 + Math.cos(a) * r, y = oy + h / 2 + Math.sin(a) * r;
      const R = h * (0.12 + rnd() * 0.16);
      const gr = g.createRadialGradient(x, y, 0, x, y, R);
      const k = 0.13 + rnd() * 0.1;
      gr.addColorStop(0, `rgba(255,255,255,${k})`);
      gr.addColorStop(0.6, `rgba(255,255,255,${k * 0.45})`);
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.fillRect(ox, oy, h, h);
    }
    g.restore();
  }
  // normalise + gentle fall-off toward the cell border
  const img = g.getImageData(0, 0, size, size), d = img.data;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const cx = (x % h) / h * 2 - 1, cy = (y % h) / h * 2 - 1;
    const f = Math.max(0, 1 - Math.hypot(cx, cy)) ** 0.6;
    const i = (y * size + x) * 4;
    const v = Math.min(255, d[i] * 1.25 * f);
    d[i] = d[i + 1] = d[i + 2] = v;
    d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

export class Particles {
  constructor({ capacity = 3000 } = {}) {
    this.cap = capacity;
    this.time = 0;
    this.head = 0;
    this.live = 0;
    const quad = new THREE.InstancedBufferGeometry();
    quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    quad.setIndex([0, 1, 2, 0, 2, 3]);
    const mk = (name) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
      a.setUsage(THREE.DynamicDrawUsage);
      quad.setAttribute(name, a);
      return a;
    };
    this.A = { p0: mk('aP0'), v0: mk('aV0'), sz: mk('aSz'), col: mk('aCol'), misc: mk('aMisc') };
    this._attrs = Object.values(this.A);
    quad.instanceCount = capacity;
    this.uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uTime: { value: 0 }, uWind: { value: new THREE.Vector3() }, uMap: { value: null },
      uSunV: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(1.6, 1.5, 1.35) }, uAmb: { value: new THREE.Color(0.55, 0.6, 0.7) },
    }]);
    this.uniforms.uMap.value = puffAtlas();
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: VS, fragmentShader: FS, fog: true,
      transparent: true, depthWrite: false, depthTest: true,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    this.mesh = new THREE.Mesh(quad, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20;
    this.mesh.name = 'fxParticles';
    this._lo = capacity;
    this._hi = -1;
    this.lastBirth = -1e9;
    this.clear();
  }

  // world position -> stored relative to mesh.position (the effects origin)
  emit(type, x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a, drag, grav, groundY = -1e6, wind = 1) {
    const i = this.head;
    this.head = (i + 1) % this.cap;
    const o = this.mesh.position, k = i * 4;
    const P0 = this.A.p0.array, V0 = this.A.v0.array, SZ = this.A.sz.array, C = this.A.col.array, MI = this.A.misc.array;
    P0[k] = x - o.x; P0[k + 1] = y - o.y; P0[k + 2] = z - o.z; P0[k + 3] = this.time;
    V0[k] = vx; V0[k + 1] = vy; V0[k + 2] = vz; V0[k + 3] = life;
    SZ[k] = s0; SZ[k + 1] = s1; SZ[k + 2] = drag; SZ[k + 3] = grav;
    C[k] = r; C[k + 1] = g; C[k + 2] = b; C[k + 3] = a;
    MI[k] = type; MI[k + 1] = Math.random(); MI[k + 2] = groundY - o.y; MI[k + 3] = wind;
    if (i < this._lo) this._lo = i;
    if (i > this._hi) this._hi = i;
    const end = this.time + life;
    if (end > this.lastBirth) this.lastBirth = end;
  }

  update(dt, camera, sunDir, night, wind) {
    this.time += dt;
    this.uniforms.uTime.value = this.time;
    if (wind) this.uniforms.uWind.value.copy(wind);
    if (camera && sunDir) {
      this.uniforms.uSunV.value.copy(sunDir).transformDirection(camera.matrixWorldInverse);
      const day = THREE.MathUtils.clamp(sunDir.y * 4 + 0.3, 0, 1) * (night ? 0.05 : 1);
      this.uniforms.uSunCol.value.setRGB(1.7 * day, 1.55 * day, 1.35 * day);
      this.uniforms.uAmb.value.setRGB(0.04 + 0.5 * day, 0.045 + 0.55 * day, 0.06 + 0.62 * day);
    }
    if (this._hi >= this._lo) {
      for (const at of this._attrs) {
        at.clearUpdateRanges();
        at.addUpdateRange(this._lo * 4, (this._hi - this._lo + 1) * 4);
        at.needsUpdate = true;
      }
      this._lo = this.cap;
      this._hi = -1;
    }
    this.mesh.visible = this.time < this.lastBirth;
  }

  // shift stored positions when the effects origin moves (aircraft far from the old origin)
  rebase(dx, dy, dz) {
    const P0 = this.A.p0.array, MI = this.A.misc.array;
    for (let i = 0; i < this.cap; i++) { const k = i * 4; P0[k] -= dx; P0[k + 1] -= dy; P0[k + 2] -= dz; MI[k + 2] -= dy; }
    this._lo = 0;
    this._hi = this.cap - 1;
  }

  clear() {
    const V0 = this.A.v0.array;
    for (let i = 0; i < this.cap; i++) V0[i * 4 + 3] = 0;
    this._lo = 0;
    this._hi = this.cap - 1;
    this.lastBirth = -1e9;
  }
}
