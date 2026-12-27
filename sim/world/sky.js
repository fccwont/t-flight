// Physically based sky (atmo.js: Rayleigh + aerosol + ozone, multiple scattering) baked into a small equirect texture whenever the
// sun moves; drawn on a dome, used for haze color, water reflections and (via PMREM) image based lighting.
import * as THREE from 'three';
import { U } from './shaderlib.js';
import { rng } from './noise.js';
import { Atmosphere, ATMO_GLSL, TW, TH, MW, MH } from './atmo.js';

// Light levels (scene units). The sky is the model at a solar irradiance of S_SKY; the directional sun is a little below
// that (a perfectly clean atmosphere gives 11:1 sun to shade at noon; with ordinary air it is about 6-7:1).
const S_SUN = 5.9, S_SKY = 11;
const lumA = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

const LAT = 46 * Math.PI / 180, DEC = 12 * Math.PI / 180;
export function sunDirection(hours, out = new THREE.Vector3()) {
  const H = ((hours - 12.5) * 15 * Math.PI) / 180;
  const east = -Math.cos(DEC) * Math.sin(H);
  const north = Math.sin(DEC) * Math.cos(LAT) - Math.cos(DEC) * Math.sin(LAT) * Math.cos(H);
  const up = Math.sin(DEC) * Math.sin(LAT) + Math.cos(DEC) * Math.cos(LAT) * Math.cos(H);
  return out.set(east, up, -north).normalize();
}

export class Sky {
  constructor(renderer, quality) {
    this.renderer = renderer;
    this.quality = quality;
    const w = quality === 'low' ? 128 : 256, h = w / 2;
    this.rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping });
    this.rt.texture.wrapS = THREE.RepeatWrapping;
    U.uSkyTex.value = this.rt.texture;
    this.air = new Atmosphere();
    const table = (w2, h2) => {
      const t = new THREE.DataTexture(new Uint16Array(w2 * h2 * 4), w2, h2, THREE.RGBAFormat, THREE.HalfFloatType);
      t.magFilter = t.minFilter = THREE.LinearFilter;
      return t;
    };
    this.genUniforms = {
      uSunDir2: { value: new THREE.Vector3(0, 1, 0) },
      uTransT: { value: table(TW, TH) }, uMsT: { value: table(MW, MH) },
      uBm: { value: 0 },
      uAlt: { value: 300 },
      uOvercast: { value: 0 },
      uOvercastCol: { value: new THREE.Color() },
      uNightCol: { value: new THREE.Color() }, uGlowCol: { value: new THREE.Color() },
      uGroundCol: { value: new THREE.Color() },
    };
    this.genMat = new THREE.ShaderMaterial({
      uniforms: this.genUniforms,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `precision highp float; precision highp sampler2D;
        ${ATMO_GLSL}
        uniform vec3 uSunDir2; uniform float uOvercast; uniform vec3 uOvercastCol; uniform vec3 uNightCol; uniform vec3 uGlowCol; uniform vec3 uGroundCol;
        varying vec2 vUv;
        void main() {
          float az = (vUv.x - 0.5) * 6.2831853;
          float v = vUv.y * 2.0 - 1.0;
          float el = sign(v) * v * v * 1.5707963;
          vec3 rd = vec3(cos(el) * cos(az), sin(el), cos(el) * sin(az));
          vec3 c = atmo(rd, uSunDir2) * ${S_SKY.toFixed(1)};
          c = mix(c, uOvercastCol * (0.85 + 0.25 * max(rd.y, 0.0)), uOvercast);
          c += uNightCol * (0.6 + 0.4 * (1.0 - max(rd.y, 0.0))) + uGlowCol * exp(-6.0 * max(rd.y, 0.0));
          if (rd.y < 0.0) c = mix(c, uGroundCol, smoothstep(0.06, 0.3, -rd.y));
          gl_FragColor = vec4(c, 1.0);
        }`,
      depthTest: false, depthWrite: false,
    });
    this.genScene = new THREE.Scene();
    const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.genMat);
    q.frustumCulled = false;
    this.genScene.add(q);
    this.genCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    // visible dome
    this.domeUniforms = {
      uSkyTex: U.uSkyTex, uSunDir: U.uSunDir, uSunColor: U.uSunColor, uNight: U.uNight,
      uMoonDir: { value: new THREE.Vector3(0, 1, 0) },
      uSunVis: { value: 1 }, uGrey: { value: 0 }, uHzA: U.uHzA, uHzB: U.uHzB, uHzC: U.uHzC,
      uNoise: U.uNoise, uTime: U.uTime, uCloudB: U.uCloudB,
      uCirrus: { value: 0.5 }, uCiTex: { value: new THREE.DataTexture(new Uint8Array(4), 1, 1) }, // (empty until the picture is loaded)
      uAmbSky: { value: new THREE.Color() },
      uCiSun: { value: new THREE.Color() },
      uCl: { value: new THREE.Vector4(0, 0, 0, 0) }, // separate clouds as a light source: colour, share of the sky (environment light only)
    };
    this.domeUniforms.uCiTex.value.needsUpdate = true;
    new THREE.TextureLoader().load(new URL('../../assets/textures/cirrus.webp', import.meta.url).href, (t) => { // R fibres, G ripples, B patches (tools/bake_clouds.py)
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = quality === 'low' ? 1 : 4; this.domeUniforms.uCiTex.value = t;
    }, undefined, () => {});
    const domeMat = new THREE.ShaderMaterial({
      uniforms: this.domeUniforms,
      vertexShader: `varying vec3 vDir;
        #include <common>
        #include <logdepthbuf_pars_vertex>
        void main() { vDir = position; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv;
        #include <logdepthbuf_vertex>
        #ifdef LAST
          gl_Position.z = 0.0;
        #endif
        }`,
      fragmentShader: `uniform sampler2D uSkyTex; uniform vec3 uSunDir; uniform vec3 uSunColor; uniform vec3 uMoonDir; uniform float uNight; uniform float uSunVis;
        uniform float uGrey; uniform float uCirrus; uniform vec3 uAmbSky; uniform vec3 uCiSun; uniform sampler2D uCiTex; uniform sampler2D uNoise; uniform float uTime; uniform vec4 uCloudB; uniform vec4 uCl;
        varying vec3 vDir;
        #ifdef VIEW
        uniform vec3 uHzA; uniform vec3 uHzB; uniform vec3 uHzC;
        #endif
        #include <common>
        #include <logdepthbuf_pars_fragment>
        vec2 skyUv(vec3 d) { float u = atan(d.z, d.x) * 0.15915494 + 0.5; float e = asin(clamp(d.y, -1.0, 1.0)) / 1.5707963; return vec2(u, 0.5 + 0.5 * sign(e) * sqrt(abs(e))); }
        void main() {
          #include <logdepthbuf_fragment>
          vec3 d = normalize(vDir);
          vec3 c = textureLod(uSkyTex, skyUv(d), 0.0).rgb;
          float mu = dot(d, uSunDir);
          float disk = smoothstep(0.999955, 0.99997, mu);
          float hor = smoothstep(-0.01, 0.01, d.y);
          c += uSunColor * disk * 60.0 * hor * uSunVis;
          c += uSunColor * pow(max(mu, 0.0), 900.0) * 1.5 * hor * uSunVis;
          float mm = dot(d, uMoonDir);
          c += vec3(0.75, 0.78, 0.85) * smoothstep(0.99993, 0.99996, mm) * 1.2 * uNight * hor * uSunVis;
          c += vec3(0.05, 0.06, 0.08) * pow(max(mm, 0.0), 300.0) * uNight * hor * uSunVis;
          // high ice clouds (~9 km) in wide patches of wind-drawn fibres, and rippled fields at 6.2 km; both thin: they brighten the sky
          if (uSunVis > 0.0 && uCirrus > 0.0 && d.y > 0.008) {
            float hi = 9000.0 - cameraPosition.y, lo = 6200.0 - cameraPosition.y, edge = smoothstep(0.02, 0.2, d.y), fwd = 1.0 + 1.6 * pow(max(mu, 0.0), 8.0);
            vec3 cc = uCiSun * 0.95 * fwd + uAmbSky; float ci = 0.0;
            if (hi > 800.0) {
              vec2 p = cameraPosition.xz + d.xz * (hi / d.y) + uCloudB.xy * 1.6, q = vec2(p.x * 0.8 + p.y * 0.6, -p.x * 0.6 + p.y * 0.8);
              float m = smoothstep(0.62 - 0.4 * uCirrus, 1.0 - 0.3 * uCirrus, texture(uCiTex, q / 230000.0).b);
              ci = m * texture(uCiTex, q / vec2(64000.0, 46000.0)).r * (0.35 + 1.3 * texture(uCiTex, q / vec2(21000.0, 15000.0) + 0.37).r) * smoothstep(800.0, 3200.0, hi) * 0.8;
            }
            if (lo > 1500.0) { // (from close by the picture would be a blur)
              vec2 p = cameraPosition.xz + d.xz * (lo / d.y) + uCloudB.xy * 1.2;
              float m = smoothstep(0.74, 0.96, texture(uCiTex, p / 120000.0 + 0.55).b) * smoothstep(0.4, 0.6, uCirrus);
              ci = max(ci, m * texture(uCiTex, p / 17000.0).g * (0.4 + 0.6 * texture(uCiTex, p / 41000.0 + 0.2).b) * smoothstep(1500.0, 4000.0, lo) * 0.75);
            }
            c = mix(c, max(cc, c * 1.04), clamp(ci * edge, 0.0, 0.85)); // never darker than the sky behind
          }
          if (uCl.a > 0.0 && d.y > 0.0) {
            float T = 0.69 - 0.4 * uCl.a, n = textureLod(uNoise, d.xz / (d.y + 0.25) * 0.13 + 0.62, 2.0).r;
            c = mix(c, uCl.rgb, smoothstep(T - 0.05, T + 0.05, n) * smoothstep(0.02, 0.2, d.y));
          }
          c = mix(c, vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), uGrey);
          #ifdef VIEW
          // from high up the drawn ground ends below the horizon: from there to the horizon the haze over it (hazeColor in shaderlib) passes into the sky, without a line
          if (d.y < 0.0) {
            float mh = dot(d.xz, uSunDir.xz) * inversesqrt(max(dot(d.xz, d.xz) * dot(uSunDir.xz, uSunDir.xz), 1e-9)), m2 = max(mh, 0.0); m2 *= m2;
            c = mix(uHzA + uHzB * mh + uHzC * m2 * m2 * m2, c, smoothstep(-max(cameraPosition.y, 30.0) / 160000.0, 0.0, d.y));
          }
          #endif
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      side: THREE.BackSide, depthWrite: false, depthTest: true,
    });
    // drawn after everything solid, at the far plane (0 in the reversed depth buffer): only where sky is left over
    const last = renderer.capabilities.reversedDepthBuffer === true;
    domeMat.defines = last ? { LAST: '', VIEW: '' } : { VIEW: '' };
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(90000, 48, 24), domeMat);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = last ? 800 : -1000;
    this.dome.name = 'skyDome';

    // stars
    const r = rng(4242), n = quality === 'low' ? 1500 : 4000;
    const pos = new Float32Array(n * 3), mag = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const u = r() * 2 - 1, a = r() * Math.PI * 2, s = Math.sqrt(1 - u * u);
      pos.set([s * Math.cos(a) * 85000, Math.abs(u) * 85000 * (u < -0.2 ? -1 : 1), s * Math.sin(a) * 85000], i * 3);
      mag[i] = Math.pow(r(), 6);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    sg.setAttribute('mag', new THREE.BufferAttribute(mag, 1));
    this.starUniforms = { uStar: { value: 0 }, uTime: U.uTime, uPix: { value: 1 } };
    this.stars = new THREE.Points(sg, new THREE.ShaderMaterial({
      uniforms: this.starUniforms,
      vertexShader: `attribute float mag; uniform float uStar; uniform float uTime; uniform float uPix; varying float vB;
        #include <common>
        #include <logdepthbuf_pars_vertex>
        void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv;
          float tw = 0.75 + 0.25 * sin(uTime * (2.0 + mag * 7.0) + position.x);
          vB = uStar * (0.15 + 2.5 * mag) * tw * smoothstep(-0.02, 0.15, normalize(position).y);
          gl_PointSize = (1.2 + 2.2 * mag) * uPix;
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: `varying float vB;
        #include <logdepthbuf_pars_fragment>
        void main() {
          #include <logdepthbuf_fragment>
          vec2 c = gl_PointCoord - 0.5; float a = smoothstep(0.5, 0.0, length(c));
          gl_FragColor = vec4(vec3(0.85, 0.9, 1.0) * vB * a, 1.0);
        }`,
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    }));
    this.stars.frustumCulled = false;
    this.stars.renderOrder = -999;

    this.envScene = new THREE.Scene();
    // (as light the sky is less blue than it looks: eyes and cameras adapt to the shade, and lit surroundings warm it)
    const envMat = new THREE.ShaderMaterial({ uniforms: Object.assign({}, this.domeUniforms, { uSunVis: { value: 0 }, uGrey: { value: 0.35 }, uCl: { value: this.cl = new THREE.Vector4(0, 0, 0, 0) } }), vertexShader: domeMat.vertexShader, fragmentShader: domeMat.fragmentShader, side: THREE.BackSide, depthWrite: false });
    this.envDome = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), envMat);
    this.envScene.add(this.envDome);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envRT = null;

    this.sunDir = new THREE.Vector3(0, 1, 0);
    this.moonDir = new THREE.Vector3(0.3, 0.6, 0.5).normalize();
    this.sunLight = new THREE.Color(1, 1, 1);  // linear color * intensity for the directional light
    this.ambient = new THREE.Color();
    this.horizon = new THREE.Color();
    this.zenith = new THREE.Color();
    this.cloudSun = new THREE.Color();
    this._tmpC = new THREE.Color();  // sun light reaching the cloud layer (still lit a little after sunset)
    this.alt = 300;                     // observer altitude the sky texture is baked for
    this.exposure = 1;                  // suggested exposure gain (eye adaptation: twilight / night / overcast)
    this._lastKey = '';
    this._lastEnvKey = '';
  }

  setState(hours, overcast, hazeM) {
    sunDirection(hours, this.sunDir);
    const H = ((hours - 12.5 + 12) * 15 * Math.PI) / 180;
    this.moonDir.set(-Math.sin(H) * 0.85, 0.35 + 0.45 * Math.cos(H), 0.35).normalize();
    this.overcast = overcast;
    this.hazeM = hazeM;
  }

  // Recomputes sky texture / light colours when the state changed noticeably.
  update(force) {
    const sd = this.sunDir;
    const key = `${sd.x.toFixed(3)},${sd.y.toFixed(3)},${sd.z.toFixed(3)},${this.overcast.toFixed(2)},${this.hazeM.toFixed(2)},${this.alt},${U.uCloudA.value.z.toFixed(2)},${Math.round(U.uCloudA.value.y / 100)}`;
    if (key === this._lastKey && !force) return false;
    this._lastKey = key;
    const s = [sd.x, sd.y, sd.z];
    const A = this.air, gu = this.genUniforms;
    if (A.setHaze(this.hazeM)) {
      for (const [t, src] of [[gu.uTransT.value, A.trans], [gu.uMsT.value, A.ms]]) { for (let i = 0; i < src.length; i++) t.image.data[i] = THREE.DataUtils.toHalfFloat(src[i]); t.needsUpdate = true; }
    }
    const T = A.sunT(s);
    const elev = Math.asin(sd.y) * 180 / Math.PI;
    const day = THREE.MathUtils.smoothstep(elev, -4, 6);
    const night = 1 - THREE.MathUtils.smoothstep(elev, -14, -3);
    this.night = night;
    this.day = day;
    // directional sun light colour (linear) * intensity
    const sunVis = THREE.MathUtils.smoothstep(elev, -1.5, 1.0);
    const ov = this.overcast;
    // (a little stays under a closed deck: the soft shade below things; less from a low sun, and as grey as the deck)
    const sunK = S_SUN * sunVis * (1 - THREE.MathUtils.lerp(0.98, 0.87, THREE.MathUtils.smoothstep(sd.y, 0.15, 0.6)) * ov), Tl = lumA(T) * 0.8 * ov, Tk = 1 - 0.8 * ov;
    this.sunLight.setRGB((T[0] * Tk + Tl) * sunK, (T[1] * Tk + Tl) * sunK, (T[2] * Tk + Tl) * sunK);
    // clouds sit 1-3 km up: they still catch the (reddened) sun a few degrees after it set at the ground
    {
      const ce = Math.min(elev + 2.2, 90) * Math.PI / 180, hz = Math.hypot(sd.x, sd.z) || 1;
      const cd = [sd.x / hz * Math.cos(ce), Math.sin(ce), sd.z / hz * Math.cos(ce)];
      const Tc = A.sunT(cd);
      const ck = S_SUN * THREE.MathUtils.smoothstep(elev, -4.5, 0.5) * (1 - 0.75 * ov);
      this.cloudSun.setRGB(Tc[0] * ck, Tc[1] * ck, Tc[2] * ck);
      // cirrus (~9 km) keeps the sunset colours even longer
      const ce2 = Math.min(elev + 3.5, 90) * Math.PI / 180;
      const T2 = A.sunT([sd.x / hz * Math.cos(ce2), Math.sin(ce2), sd.z / hz * Math.cos(ce2)]);
      const k2 = THREE.MathUtils.smoothstep(elev, -6, 0) * (1 - 0.9 * ov);
      this.domeUniforms.uCiSun.value.setRGB(T2[0] * k2, T2[1] * k2, T2[2] * k2);
    }
    const sky1 = (x, y, z) => { const q = Math.hypot(x, y, z) || 1; return A.radiance([x / q, y / q, z / q], s, this.alt).map((v) => v * S_SKY); };
    const zen = sky1(0, 1, 0);
    // the horizon band toward the sun, across it and away from it: the colour of distance haze.
    // The sun's aureole is bounded: at full strength it paints a milky column over the ground below a low sun.
    const hl = Math.hypot(sd.x, sd.z) || 1, ax = sd.x / hl, az = sd.z / hl;
    const eh = 0.006 - 0.6 * Math.sqrt((2 * Math.max(this.alt, 0)) / 6360e3), hz0 = sky1(ax, eh, az), hz9 = sky1(-az, eh, ax), hz18 = sky1(-ax, eh, -az), hzU = sky1(-az, 0.25, ax);
    {
      const l0 = lumA(hz0), lim = lumA(hz9) * 1.7;
      if (l0 > lim) { const k = (lim + (l0 - lim) * 0.08) / l0; for (let i = 0; i < 3; i++) hz0[i] *= k; }
    }
    // night base
    // night sky: airglow + scattered moon/star light -> deep navy rather than pure black; town light in the haze low down
    const nightCol = new THREE.Color(0.0034, 0.0050, 0.0100).multiplyScalar(night), glow = new THREE.Color(0.0074, 0.0063, 0.0052).multiplyScalar(night * (1 + 0.5 * ov));
    // overcast: a bright, nearly neutral dome carrying about a third of the clear-day light (less under rain cloud)
    const Esky = A.irradiance(s, 300).map((v) => v * S_SKY), Eall = lumA(T) * S_SUN * sunVis * Math.max(sd.y, 0) + lumA(Esky);
    const ovCol = new THREE.Color(0.97, 0.99, 1.03).multiplyScalar((Eall * 0.3 / Math.PI) * (1 - 0.35 * U.uCloudB.value.z) + 0.002 * night);
    this.zenith.setRGB(zen[0] * (1 - ov) + ovCol.r * ov + nightCol.r, zen[1] * (1 - ov) + ovCol.g * ov + nightCol.g, zen[2] * (1 - ov) + ovCol.b * ov + nightCol.b);
    this.horizon.setRGB(...[0, 1, 2].map((k) => hz0[k] * 0.25 + hz9[k] * 0.5 + hz18[k] * 0.25)).lerp(ovCol, ov).add(nightCol).add(glow);
    // haze colour as a function of the azimuth from the sun (see hazeColor in shaderlib): exact at 0, 90 and 180 degrees
    {
      const o = [ovCol.r, ovCol.g, ovCol.b], n = [nightCol.r + glow.r * 0.9, nightCol.g + glow.g * 0.9, nightCol.b + glow.b * 0.9], q = 1 - ov;
      const a = hz9.map((v, k) => v * q + o[k] * 0.86 * ov + n[k]), b = hz9.map((v, k) => (v - hz18[k]) * q);
      U.uHzA.value.fromArray(a); U.uHzB.value.fromArray(b);
      U.uHzC.value.fromArray(hz0.map((v, k) => Math.max(0, (v * q + o[k] * 0.86 * ov + n[k]) - a[k] - b[k])));
      U.uHzUp.value.fromArray(hzU.map((v, k) => THREE.MathUtils.lerp(Math.min(1, v / Math.max(hz9[k], 1e-5)), 1, Math.max(ov, night))));
      // clean air dims blue most (far hills turn blue and pale), mist and fog are neutral
      const mist = THREE.MathUtils.smoothstep(this.hazeM, 0.5, 2.5);
      U.uHzExt.value.set(THREE.MathUtils.lerp(0.84, 0.97, mist), 1, THREE.MathUtils.lerp(1.34, 1.04, mist));
    }
    // ground bounce colour for env below the horizon
    const gE = [this.sunLight.r, this.sunLight.g, this.sunLight.b].map((v, k) => (v * Math.max(sd.y, 0) * (1 - 0.6 * ov) + Esky[k] * (1 - ov) + [ovCol.r, ovCol.g, ovCol.b][k] * Math.PI * ov) / Math.PI);
    const A2 = U.uCloudA.value, wt = this.under = A2.z * THREE.MathUtils.smoothstep(this.alt, A2.y - 200, A2.y + 400); // (above the clouds their white tops light from below)
    gu.uGroundCol.value.setRGB((0.17 + 0.43 * wt) * gE[0] + nightCol.r * 0.3, (0.165 + 0.435 * wt) * gE[1] + nightCol.g * 0.3, (0.125 + 0.475 * wt) * gE[2] + nightCol.b * 0.3);
    gu.uSunDir2.value.copy(sd);
    gu.uAlt.value = this.alt;
    // eye adaptation: scene illuminance proxy (sun on a level surface + sky) relative to a clear midday
    {
      const L = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
      const E = 0.63 * L(this.sunLight) * Math.max(sd.y, 0) * (1 - 0.8 * ov) + 2.0 * L(this.zenith) + L(this.horizon);
      this.exposure = THREE.MathUtils.clamp(Math.pow(3.1 / Math.max(E, 1e-4), 0.5), 1, 2.4);
    }
    this.domeUniforms.uAmbSky.value.copy(this.zenith).multiplyScalar(0.6).add(this._tmpC.copy(this.horizon).multiplyScalar(0.5));
    gu.uBm.value = A.bm;
    gu.uOvercast.value = ov;
    gu.uOvercastCol.value.copy(ovCol);
    gu.uNightCol.value.copy(nightCol); gu.uGlowCol.value.copy(glow);
    U.uSunDir.value.copy(sd);
    U.uSunColor.value.setRGB(T[0], T[1], T[2]).multiplyScalar(sunVis);
    U.uNight.value = night;
    this.domeUniforms.uMoonDir.value.copy(this.moonDir);
    this.domeUniforms.uSunVis.value = Math.max(0.001, 1 - 0.95 * ov);
    this.starUniforms.uStar.value = night * (1 - ov);
    const r = this.renderer, prev = r.getRenderTarget();
    r.setRenderTarget(this.rt);
    r.render(this.genScene, this.genCam);
    r.setRenderTarget(prev);
    return true;
  }

  updateEnv(scene, force) {
    const sd = this.sunDir;
    // cumulus over the observer: sunlit sides and grey bases, about three times as bright as the blue between them
    const A = U.uCloudA.value, share = 0.5 * Math.min(A.z, 0.65) * (1 - this.overcast) * (1 - THREE.MathUtils.smoothstep(this.alt, A.x, A.y)), am = this.domeUniforms.uAmbSky.value, cs = this.cloudSun;
    const key = `${sd.x.toFixed(2)},${sd.y.toFixed(2)},${sd.z.toFixed(2)},${this.overcast.toFixed(1)},${share.toFixed(2)},${(this.under || 0).toFixed(1)}`;
    if (key === this._lastEnvKey && !force) return;
    this.cl.set(cs.r * 0.1 + am.r * 0.5, cs.g * 0.1 + am.g * 0.5, cs.b * 0.1 + am.b * 0.5, share < 0.01 ? 0 : share);
    this._lastEnvKey = key;
    const old = this.envRT;
    this.envRT = this.pmrem.fromScene(this.envScene, 0.02, 1, 200, { size: this.quality === 'low' ? 64 : 128 });
    scene.environment = this.envRT.texture;
    if (old) old.dispose();
  }

  follow(camera) {
    this.dome.position.copy(camera.position);
    this.stars.position.copy(camera.position);
  }
}
