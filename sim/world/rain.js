// Rain streaks around the camera (line segments animated in the vertex shader; no per-frame allocation).
import * as THREE from 'three';

export class Rain {
  constructor(quality) {
    const n = quality === 'high' ? 9000 : quality === 'medium' ? 5000 : 2000;
    const seed = new Float32Array(n * 2 * 4);
    for (let i = 0; i < n; i++) {
      const a = Math.random(), b = Math.random(), c = Math.random(), d = Math.random();
      seed.set([a, b, c, d, a, b, c, d], i * 8);
    }
    const end = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) end[i * 2 + 1] = 1;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 2 * 3), 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    this.uniforms = {
      uTime: { value: 0 }, uRain: { value: 0 }, uCam: { value: new THREE.Vector3() },
      uWind: { value: new THREE.Vector3() }, uCamVel: { value: new THREE.Vector3() }, uLight: { value: new THREE.Color(1, 1, 1) },
    };
    this.mesh = new THREE.LineSegments(g, new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        attribute vec4 aSeed; attribute float aEnd;
        uniform float uTime; uniform vec3 uCam; uniform vec3 uWind; uniform vec3 uCamVel; uniform float uRain;
        varying float vA;
        #include <common>
        #include <logdepthbuf_pars_vertex>
        void main() {
          const float B = 60.0;
          vec3 fall = vec3(uWind.x, -9.0, uWind.z);
          vec3 p0 = aSeed.xyz * B;
          vec3 p = p0 + fall * (uTime * (0.8 + 0.4 * aSeed.w));
          p = mod(p - uCam + B * 0.5, B) - B * 0.5;   // wrap into a box around the camera
          vec3 rel = fall - uCamVel;                    // streak direction relative to the moving camera
          p -= normalize(rel) * aEnd * clamp(length(rel) * 0.035, 0.3, 2.5);
          vec3 wp = uCam + p;
          vA = (aEnd < 0.5 ? 0.0 : 1.0) * step(aSeed.w, uRain) * smoothstep(B * 0.5, 2.0, length(p));
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uLight; varying float vA;
        #include <logdepthbuf_pars_fragment>
        void main() {
          #include <logdepthbuf_fragment>
          gl_FragColor = vec4(uLight * 0.35, 0.28 * vA);
        }`,
      transparent: true, depthWrite: false,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 950;
    this.mesh.visible = false;
    this._last = new THREE.Vector3();
  }
  update(dt, time, camera, rain, windDir, windKt, light) {
    this.mesh.visible = rain > 0.02;
    if (!this.mesh.visible) return;
    const u = this.uniforms;
    u.uTime.value = time; u.uRain.value = rain;
    u.uCam.value.copy(camera.position);
    if (dt > 0) u.uCamVel.value.copy(camera.position).sub(this._last).divideScalar(dt);
    if (u.uCamVel.value.length() > 200) u.uCamVel.value.set(0, 0, 0);
    this._last.copy(camera.position);
    const wd = windDir * Math.PI / 180, ws = windKt * 0.514;
    u.uWind.value.set(-Math.sin(wd) * ws, 0, Math.cos(wd) * ws);
    u.uLight.value.copy(light);
  }
}
