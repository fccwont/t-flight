// Shared post effects for both pages. Sun shafts: a light screen-space radial blur of the brightest pixels
// around the sun (sky gaps between clouds, terrain/aircraft edges block it). Subtle; 'high' preset only.
import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

export function createSunShafts() {
  const pass = new ShaderPass({
    uniforms: {
      tDiffuse: { value: null },
      uSun: { value: new THREE.Vector2(0.5, 0.5) },
      uAspect: { value: 1 },
      uI: { value: 0 },
      uTint: { value: new THREE.Color(1, 0.95, 0.85) },
    },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse; uniform vec2 uSun; uniform float uAspect; uniform float uI; uniform vec3 uTint;
      varying vec2 vUv;
      float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
      void main() {
        vec4 c = texture2D(tDiffuse, vUv);
        if (uI > 0.001) {
          vec2 dv = uSun - vUv;
          float r = length(dv * vec2(uAspect, 1.0));
          float fall = 1.0 - smoothstep(0.0, 0.6, r);
          if (fall > 0.0) {
            const int N = 28;
            vec2 st = dv * 0.92 / float(N);
            vec2 uv = vUv + st * ign(gl_FragCoord.xy);
            float acc = 0.0, w = 1.0, ws = 0.0;
            for (int i = 0; i < N; i++) {
              vec3 s = texture2D(tDiffuse, uv).rgb;
              float l = dot(s, vec3(0.2126, 0.7152, 0.0722));
              acc += smoothstep(0.93, 1.0, l) * w;
              ws += w; w *= 0.95;
              uv += st;
            }
            acc /= ws;
            c.rgb += uTint * acc * fall * fall * uI;
          }
        }
        gl_FragColor = vec4(min(c.rgb, 1.0), c.a);
      }`,
  });
  const v = new THREE.Vector3(), fwd = new THREE.Vector3();
  // world: World instance (sky.sunDir, sky.overcast, U sun colour); call every frame before composer.render
  pass.updateSun = (camera, world) => {
    const sky = world.sky;
    if (!sky) { pass.uniforms.uI.value = 0; return; }
    const sd = sky.sunDir;
    camera.getWorldDirection(fwd);
    let I = 0;
    if (fwd.dot(sd) > 0.05) {
      v.setFromMatrixPosition(camera.matrixWorld).addScaledVector(sd, 1e4).project(camera);
      const sx = v.x * 0.5 + 0.5, sy = v.y * 0.5 + 0.5;
      pass.uniforms.uSun.value.set(sx, sy);
      const edge = Math.max(Math.abs(v.x), Math.abs(v.y));
      I = 0.12 * (1 - THREE.MathUtils.smoothstep(edge, 1.0, 1.6)) * THREE.MathUtils.smoothstep(sd.y, -0.01, 0.05) * (1 - (sky.overcast || 0));
    }
    pass.uniforms.uI.value = I;
    pass.uniforms.uAspect.value = camera.aspect || 1;
    const sc = sky.sunLight, m = Math.max(sc.r, sc.g, sc.b, 1e-4);
    pass.uniforms.uTint.value.setRGB(sc.r / m, sc.g / m, sc.b / m);
  };
  return pass;
}

// Heat haze behind jet engines: screen-space shimmer inside the projected exhaust cone of up to 4 nozzles.
// sources(): [{ obj: Object3D at the nozzle (exhaust along its world +z), len (m), radius (m), k (0..1) }]
// 'high' preset only; costs one full-screen texture fetch when no source is on screen.
export function createHeatHaze() {
  const N = 4;
  const pass = new ShaderPass({
    uniforms: {
      tDiffuse: { value: null },
      uA: { value: Array.from({ length: N }, () => new THREE.Vector4()) }, // nozzle xy (uv), radius (uv y), strength
      uB: { value: Array.from({ length: N }, () => new THREE.Vector4()) }, // plume end xy (uv), radius at end
      uN: { value: 0 },
      uT: { value: 0 },
      uAspect: { value: 1 },
    },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse; uniform vec4 uA[${N}]; uniform vec4 uB[${N}]; uniform int uN; uniform float uT; uniform float uAspect;
      varying vec2 vUv;
      float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        vec2 off = vec2(0.0);
        for (int i = 0; i < ${N}; i++) {
          if (i >= uN) break;
          vec2 a = uA[i].xy, b = uB[i].xy;
          vec2 pa = (vUv - a) * vec2(uAspect, 1.0), ba = (b - a) * vec2(uAspect, 1.0);
          float t = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-8), 0.0, 1.0);
          float r = mix(uA[i].z, uB[i].z, t);
          float d = length(pa - ba * t) / max(r, 1e-5);
          float w = (1.0 - smoothstep(0.35, 1.0, d)) * smoothstep(0.0, 0.08, t) * (1.0 - smoothstep(0.55, 1.0, t)) * uA[i].w;
          if (w > 0.0) {
            vec2 q = (vUv * vec2(uAspect, 1.0)) / max(uA[i].z, 0.004) * 1.6;
            vec2 n = vec2(vn(q * 2.0 - vec2(0.0, uT * 9.0)), vn(q * 2.0 + vec2(5.2, -uT * 11.0))) - 0.5;
            off += n * w * uA[i].z * 0.09;
          }
        }
        gl_FragColor = texture2D(tDiffuse, vUv + off);
      }`,
  });
  const p = new THREE.Vector3(), e = new THREE.Vector3(), dir = new THREE.Vector3(), q = new THREE.Quaternion(), cp = new THREE.Vector3();
  let time = 0;
  pass.update = (camera, sources, dt = 0.016) => {
    time += dt;
    pass.uniforms.uT.value = time;
    pass.uniforms.uAspect.value = camera.aspect || 1;
    let n = 0;
    cp.setFromMatrixPosition(camera.matrixWorld);
    const tanH = Math.tan(((camera.fov || 60) * Math.PI) / 360);
    for (const s of sources || []) {
      if (n >= N || !s || !s.obj || !(s.k > 0.01)) continue;
      s.obj.getWorldPosition(p);
      s.obj.getWorldQuaternion(q);
      dir.set(0, 0, 1).applyQuaternion(q);
      e.copy(p).addScaledVector(dir, s.len);
      const da = p.distanceTo(cp), db = e.distanceTo(cp);
      if (da > 900) continue;
      const A = p.clone().project(camera), B = e.clone().project(camera);
      if (A.z > 1 || B.z > 1) continue;
      if (Math.min(Math.abs(A.x), Math.abs(B.x)) > 1.3 || Math.min(Math.abs(A.y), Math.abs(B.y)) > 1.3) continue;
      const ra = s.radius / (da * tanH * 2), rb = (s.radius * 2.2) / (db * tanH * 2);
      pass.uniforms.uA.value[n].set(A.x * 0.5 + 0.5, A.y * 0.5 + 0.5, Math.min(ra, 0.3), s.k * (1 - Math.min(1, da / 900)));
      pass.uniforms.uB.value[n].set(B.x * 0.5 + 0.5, B.y * 0.5 + 0.5, Math.min(rb, 0.5), 0);
      n++;
    }
    pass.uniforms.uN.value = n;
    pass.enabled = n > 0;
  };
  return pass;
}

// Screen-space ambient occlusion from the scene depth (no normal / extra scene pass): half-resolution SAO-style
// estimate (10 spiral taps, per-pixel rotated), then a depth-aware 3x3 upsample that multiplies the HDR colour.
// Contact darkening where the gear meets the pavement, in wing roots, between buildings. Fades out with distance
// (aerial scale) and in the sky. Needs the reversed float depth texture of the scene target (gfx.js).
// High / Ultra only (≈ 1–1.5 ms on an Iris Xe at 1080p).

export class SSAOPass extends Pass {
  constructor(camera, { radius = 2.6, intensity = 2.2, fade = 500 } = {}) {
    super();
    this.camera = camera;
    this.needsSwap = true;
    this.rt = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, depthBuffer: false });
    const common = /* glsl */ `
      uniform sampler2D tDepth; uniform vec4 uProj; // near, far, 1/P00, 1/P11
      float viewZ(float d) { return uProj.x * uProj.y / (d * (uProj.y - uProj.x) + uProj.x); } // reversed float depth
      vec3 viewPos(vec2 uv) { float z = viewZ(texture2D(tDepth, uv).r); return vec3((uv * 2.0 - 1.0) * vec2(uProj.z, uProj.w) * z, -z); }`;
    this.aoMat = new THREE.ShaderMaterial({
      uniforms: { tDepth: { value: null }, uProj: { value: new THREE.Vector4() }, uTexel: { value: new THREE.Vector2() }, uR: { value: radius }, uI: { value: intensity }, uFade: { value: fade }, uPx: { value: 500 } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `${common}
        uniform vec2 uTexel; uniform float uR, uI, uFade, uPx; varying vec2 vUv;
        void main() {
          float d = texture2D(tDepth, vUv).r;
          if (d <= 0.0) { gl_FragColor = vec4(1.0, 6e4, 0.0, 1.0); return; } // sky (6e4: the largest distance a half float holds safely)
          vec3 P = viewPos(vUv);
          float z = -P.z;
          // normal from the smaller of the two one-sided differences (keeps silhouettes clean)
          vec3 px1 = viewPos(vUv + vec2(uTexel.x, 0.0)) - P, px2 = P - viewPos(vUv - vec2(uTexel.x, 0.0));
          vec3 py1 = viewPos(vUv + vec2(0.0, uTexel.y)) - P, py2 = P - viewPos(vUv - vec2(0.0, uTexel.y));
          vec3 N = cross(abs(px1.z) < abs(px2.z) ? px1 : px2, abs(py1.z) < abs(py2.z) ? py1 : py2); N /= max(length(N), 1e-12);
          float rWorld = min(uR, 0.05 + 0.12 * z) * (1.0 + z / 60.0); // hand-sized inside a cockpit, a little wider far away (buildings, terrain folds)
          float rPx = min(rWorld * uPx / z, 60.0);
          if (!(rPx >= 1.0) || z > uFade) { gl_FragColor = vec4(1.0, min(z, 6e4), 0.0, 1.0); return; }
          float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          float ao = 0.0, r2 = rWorld * rWorld;
          for (int i = 0; i < 10; i++) {
            float t = (float(i) + 0.5) / 10.0;
            float a = (float(i) + ign) * 2.39996;
            vec2 o = vec2(cos(a), sin(a)) * t * rPx * uTexel;
            vec3 v = viewPos(vUv + o) - P;
            float vv = dot(v, v), vn = dot(v, N);
            ao += max(0.0, vn - 0.04 * rWorld - 0.001 * z) / (vv + 0.01 * r2) * max(0.0, 1.0 - vv / r2);
          }
          ao = max(0.0, 1.0 - uI * 2.0 * ao / 10.0 * rWorld * 0.5);
          ao = mix(ao, 1.0, smoothstep(uFade * 0.5, uFade, z));
          gl_FragColor = vec4(ao, z, 0.0, 1.0);
        }`,
      depthTest: false, depthWrite: false,
    });
    this.compMat = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, tAO: { value: null }, uProj: { value: new THREE.Vector4() }, uHalf: { value: new THREE.Vector2() } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `${common}
        uniform sampler2D tDiffuse; uniform sampler2D tAO; uniform vec2 uHalf; varying vec2 vUv;
        // a number that a material could not work out (0 / 0 at tiny triangles far away): some drivers leave a black square there
        bool broken(float x) { return (floatBitsToUint(x) & 0x7f800000u) == 0x7f800000u; }
        void main() {
          vec4 c = texture2D(tDiffuse, vUv);
          if (broken(c.r) || broken(c.g) || broken(c.b)) {
            vec4 m = vec4(0.0);
            for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
              vec4 q = texelFetch(tDiffuse, clamp(ivec2(gl_FragCoord.xy) + ivec2(i, j), ivec2(0), textureSize(tDiffuse, 0) - 1), 0);
              if (!(broken(q.r) || broken(q.g) || broken(q.b))) m += vec4(q.rgb, 1.0);
            }
            c = vec4(m.rgb / max(m.a, 1.0), 1.0);
          } // (the points beside it take its place)
          float d = texture2D(tDepth, vUv).r;
          if (d <= 0.0) { gl_FragColor = c; return; }
          float z = min(viewZ(d), 6e4), s = 1e-5, w = 1e-5;
          for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
            vec2 a = texture2D(tAO, vUv + vec2(float(i), float(j)) * uHalf).rg;
            float wi = 1.0 / (0.002 + abs(min(a.g, 6e4) - z) / z);
            s += a.r * wi; w += wi;
          }
          gl_FragColor = vec4(c.rgb * (s / w), c.a);
          #ifdef SSAO_DBG
          gl_FragColor = vec4(vec3(s / w), 1.0);
          #endif
        }`,
      depthTest: false, depthWrite: false,
      defines: /[?&]ssaodbg/.test(location.search) ? { SSAO_DBG: 1 } : {},
    });
    this.quad = new FullScreenQuad(this.aoMat);
  }
  setSize(w, h) {
    this.rt.setSize(Math.max(1, Math.round(w / 2)), Math.max(1, Math.round(h / 2)));
    this.aoMat.uniforms.uTexel.value.set(1 / this.rt.width, 1 / this.rt.height);
    this.compMat.uniforms.uHalf.value.set(1 / this.rt.width, 1 / this.rt.height);
  }
  render(renderer, writeBuffer, readBuffer) {
    const cam = this.camera, P = cam.projectionMatrix.elements, depth = readBuffer.depthTexture;
    if (!depth) { this.quad.material = this.compMat; return; }
    for (const m of [this.aoMat, this.compMat]) {
      m.uniforms.tDepth.value = depth;
      m.uniforms.uProj.value.set(cam.near, cam.far, 1 / P[0], 1 / P[5]);
    }
    this.aoMat.uniforms.uPx.value = P[5] * this.rt.height * 0.5;
    renderer.setRenderTarget(this.rt);
    this.quad.material = this.aoMat;
    this.quad.render(renderer);
    this.compMat.uniforms.tDiffuse.value = readBuffer.texture;
    this.compMat.uniforms.tAO.value = this.rt.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.material = this.compMat;
    this.quad.render(renderer);
  }
  dispose() { this.rt.dispose(); this.aoMat.dispose(); this.compMat.dispose(); this.quad.dispose(); }
}
