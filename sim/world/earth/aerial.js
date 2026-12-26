// Close-up aerial photo of the ground, streamed while flying (docs/EARTH_WORLD.md "Aerial layer"): slippy-map tiles from the
// user's own Cesium ion account (asset 3830182 Google satellite, 2 = Bing). Nothing is stored or shipped; without a key or
// without internet the baked Sentinel-2 layer (photo.js) stays. A clip map: LV levels of 8x8 tiles (2048²) around the
// camera, each one layer of a texture array, addressed toroidally (tile x mod 8, y mod 8); a packed uniform says which
// slots hold the tile the window asks for. The key comes from local/secrets.json (never in a build) or localStorage.
import * as THREE from 'three';

const N = 8, TS = 256, C0 = 40075016.686;
export const AERIAL_PARS = /* glsl */ `
uniform highp sampler2DArray uAeArr;
uniform uvec4 uAeMask[AE_LV * 2]; // fade 0..15 of the 64 slots of each level (4 bits each)
uniform vec4 uAeRef;    // world x, z of the reference point, level count (0 = off), global fade
uniform vec4 uAeK;      // finest-level tiles per metre in x and z, second-order z term, 0
uniform vec4 uAeLv[AE_LV]; // reference point in tiles modulo 8 (xy), window start relative to it (zw)
vec4 aerialAt(vec2 P) {
  vec2 d = P - uAeRef.xy;
  vec2 t = vec2(d.x * uAeK.x, d.y * uAeK.y + d.y * d.y * uAeK.z); // tiles of the finest level from the reference point
  vec2 px = t * 256.0;
  vec2 gx = dFdx(px), gy = dFdy(px);
  float a = dot(gx, gx), b = dot(gy, gy);
  float lod = 0.5 * log2(max(sqrt(a * b) * 0.6 + 0.4 * min(a, b), 1e-6)); // between isotropic and full anisotropic
  float l0 = clamp(lod, 0.0, uAeRef.z - 1.0);
  vec4 acc = vec4(0.0);
  for (int i = 0; i < AE_LV; i++) {
    float fi = float(i);
    if (fi >= uAeRef.z || acc.a > 0.995) break;
    if (fi + 1.0 <= l0) continue;
    vec2 q = t / exp2(fi), w = q - uAeLv[i].zw;                 // position in the window, 0..8
    if (any(lessThan(w, vec2(0.0))) || any(greaterThanEqual(w, vec2(8.0)))) continue;
    vec2 s = mod(q + uAeLv[i].xy, 8.0);
    int n = int(s.y) * 8 + int(s.x);
    float ok = float((uAeMask[i * 2 + (n >> 5)][(n >> 3) & 3] >> uint((n & 7) * 4)) & 15u) / 15.0;
    if (ok < 0.01) continue;
    vec2 e = min(w, 8.0 - w);
    float k = ok * smoothstep(0.0, 0.7, min(e.x, e.y));
    if (acc.a < 0.001 && fi < l0) k *= 1.0 - (l0 - fi);          // fractional level: blend with the next coarser one
    vec3 c = textureLod(uAeArr, vec3(s / 8.0, fi), 0.0).rgb;
    acc += vec4(c, 1.0) * k * (1.0 - acc.a);
  }
  return acc.a > 0.0 ? vec4(acc.rgb / acc.a, acc.a * uAeRef.w) : vec4(0.0);
}
`;

const mercY = (lat) => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2;

export class AerialLayer {
  constructor(renderer, geo, quality, gfx = {}) {
    this.renderer = renderer; this.geo = geo;
    this.zMax = quality === 'high' ? 19 : 18; this.lv = 6; this.tried = false; this.on = false;
    this.maskData = new Uint8Array(N * N * this.lv); this.mask = new Uint32Array(8 * this.lv);
    this.slots = new Array(N * N * this.lv).fill(null); // { x, y, z, st: 1 loading / 2 ready }
    this.dummy = new THREE.DataArrayTexture(new Uint8Array(4), 1, 1, 1); this.dummy.needsUpdate = true;
    this.uniforms = {
      uAeArr: { value: this.dummy }, uAeMask: { value: this.mask }, uAeRef: { value: new THREE.Vector4(0, 0, 0, 0) },
      uAeK: { value: new THREE.Vector4() }, uAeLv: { value: Array.from({ length: this.lv }, () => new THREE.Vector4()) },
    };
    this.busy = 0; this.bytes = 0; this.count = 0; this.fail = 0; this.frame = 0; this.queue = [];
  }

  static async key() {
    if (/[?&]noaerial/.test(location.search)) return null;
    let k = null; try { k = localStorage.getItem('cesiumIonToken'); } catch (e) { /* storage blocked */ }
    if (k) return k;
    if (!/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return null;
    try { const r = await fetch('local/secrets.json', { cache: 'no-store' }); if (r.ok) return (await r.json()).cesiumIonToken || null; } catch (e) { /* no key: baked photo only */ }
    return null;
  }

  async start() {
    if (this.tried) return; this.tried = true;
    const key = await AerialLayer.key(); if (!key) return;
    const bing = /[?&]aerial=bing/.test(location.search);
    try {
      const r = await fetch(`https://api.cesium.com/v1/assets/${bing ? 2 : 3830182}/endpoint?access_token=${encodeURIComponent(key)}`);
      if (!r.ok) throw new Error('ion ' + r.status);
      const o = (await r.json()).options;
      if (bing) {
        const m = (await (await fetch(`${o.url}/REST/v1/Imagery/Metadata/${o.mapStyle || 'Aerial'}?incl=ImageryProviders&key=${o.key}&uriScheme=https`)).json()).resourceSets[0].resources[0];
        const sub = m.imageUrlSubdomains;
        this.url = (x, y, z) => { let s = ''; for (let i = z; i > 0; i--) { const b = 1 << (i - 1); s += (x & b ? 1 : 0) + (y & b ? 2 : 0); } return m.imageUrl.replace('{quadkey}', s).replace('{subdomain}', sub[(x + y) % sub.length]).replace('{culture}', 'tr-TR'); };
      } else this.url = (x, y, z) => `${o.url}/v1/2dtiles/${z}/${x}/${y}?session=${o.session}&key=${o.key}`;
      const S = N * TS, t = new THREE.DataArrayTexture(null, S, S, this.lv);
      t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.minFilter = t.magFilter = THREE.LinearFilter; t.generateMipmaps = false;
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true;
      this.renderer.initTexture(t); this.gl = this.renderer.properties.get(t).__webglTexture; if (!this.gl) throw new Error('texture');
      this.arr = t; this.uniforms.uAeArr.value = t; this.on = true;
      this._credit(bing ? 'Bing' : 'Google');
    } catch (e) { console.warn('aerial layer off:', e.message); }
  }

  _pack() { const m = this.mask, d = this.maskData; m.fill(0); for (let i = 0; i < d.length; i++) m[i >> 3] |= (d[i] >> 4) << ((i & 7) * 4); }

  _credit(who) { // the imagery providers ask for a visible credit
    const d = document.createElement('div'); d.id = 'aerial-credit'; d.textContent = `Imagery © ${who} · Cesium ion`;
    d.style.cssText = 'position:fixed;right:6px;bottom:3px;font:10px/1.2 system-ui,sans-serif;color:rgba(255,255,255,.6);text-shadow:0 0 3px #000;pointer-events:none;z-index:5'; document.body.appendChild(d);
  }

  // cam: world position, agl: height above ground
  update(cam, agl) {
    if (!this.on) return;
    const U = this.uniforms, [lat, lon] = this.geo.toLatLon(cam.x, cam.z), n0 = 2 ** this.zMax;
    const fx = (lon + 180) / 360 * n0, fy = mercY(lat) * n0;
    // second-order expansion of the Mercator row around the camera (error < 1 px within the windows)
    const e = 2e-3, h = (mercY(lat - e) - mercY(lat + e)) / (2 * e), h2 = (mercY(lat - e) - 2 * mercY(lat) + mercY(lat + e)) / (e * e);
    U.uAeRef.value.set(cam.x, cam.z, this.lv, Math.min(1, U.uAeRef.value.w + 0.02));
    U.uAeK.value.set(n0 / 360 / this.geo.mx, h * n0 / this.geo.mz, 0.5 * h2 * n0 / (this.geo.mz * this.geo.mz), 0);
    const step = ++this.frame % 2 === 0, want = []; let dirty = false;
    for (let i = 0; i < this.lv; i++) {
      const k = 2 ** i, qx = fx / k, qy = fy / k, wx = Math.round(qx) - N / 2, wy = Math.round(qy) - N / 2, z = this.zMax - i;
      U.uAeLv.value[i].set(qx - Math.floor(qx / N) * N, qy - Math.floor(qy / N) * N, wx - qx, wy - qy);
      // fine levels only when a texel is not far below a pixel from this height
      const use = 0.6 * k * 2 ** (18 - this.zMax) * 1300 > agl;
      for (let y = wy; y < wy + N; y++) for (let x = wx; x < wx + N; x++) {
        const s = (i * N + ((y % N) + N) % N) * N + ((x % N) + N) % N, o = this.slots[s];
        if (o && o.x === x && o.y === y) continue;
        if (o || this.maskData[s]) { this.slots[s] = null; if (this.maskData[s]) { this.maskData[s] = 0; dirty = true; } }
        if (use && step) want.push({ s, x, y, z, i, d: Math.hypot(x + 0.5 - qx, y + 0.5 - qy) - i * 1.6 });
      }
    }
    if (dirty) this._pack();
    if (step && want.length && this.busy < 24) { want.sort((a, b) => a.d - b.d); for (const w of want) { if (this.busy >= 24) break; this._load(w); } }
    // fade-in of new tiles
    let f = false; for (const o of this.slots) if (o && o.st === 2 && o.a < 255) { o.a = Math.min(255, o.a + 16); this.maskData[o.s] = o.a; f = true; }
    if (f) this._pack();
  }

  async _load(w) {
    const o = { x: w.x, y: w.y, s: w.s, st: 1, a: 0 }; this.slots[w.s] = o; this.busy++;
    try {
      const r = await fetch(this.url(w.x, w.y, w.z)); if (!r.ok) throw new Error(r.status);
      const blob = await r.blob(); this.bytes += blob.size; this.count++;
      const bmp = await createImageBitmap(blob, { imageOrientation: 'none', colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      if (this.slots[w.s] === o) {
        const gl = this.renderer.getContext(), sx = w.s % N, sy = (w.s / N | 0) % N;
        this.renderer.state.bindTexture(gl.TEXTURE_2D_ARRAY, this.gl);
        this.renderer.state.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); this.renderer.state.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        this.renderer.state.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); this.renderer.state.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
        gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, sx * TS, sy * TS, w.i, TS, TS, 1, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
        o.st = 2; this.fail = 0;
      }
      bmp.close?.();
    } catch (e) {
      // keep the slot reserved for a moment (missing tile / offline), then retry; give up when nothing works any more
      if (++this.fail > 60) { this.on = false; this.uniforms.uAeRef.value.z = 0; console.warn('aerial layer stopped:', String(e.message)); }
      setTimeout(() => { if (this.slots[w.s] === o) this.slots[w.s] = null; }, 8000);
    } finally { this.busy--; }
  }
}
export const aerialDefines = (l) => ({ AE_LV: l.lv });
