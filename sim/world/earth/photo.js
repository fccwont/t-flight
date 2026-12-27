// Photo base layer (docs/EARTH_WORLD.md "Photo layer"): Sentinel-2 cloudless 2017 imagery baked per tile by
// tools/earth/bake_photo.py (CC-BY 4.0, "Sentinel-2 cloudless - https://s2maps.eu by EOX IT Services GmbH (Contains
// modified Copernicus Sentinel data 2017)"). Each tile has a 2048² overview texture (~54 m/px) and 16x16 detail
// sub-tiles (512² incl. a 1 px border, ~10-14 m/px). Detail sub-tiles near the camera are streamed into one shared
// texture array (a small virtual texture: per-tile 16x16 indirection texture -> array layer).
import * as THREE from 'three';

export const PHOTO_PARS = /* glsl */ `
uniform sampler2D uPhOv;
uniform uvec4 uPhInd[16];  // 16x16 array layers (one byte each; no texture unit: the terrain uses all 16)
uniform highp sampler2DArray uPhArr;
uniform float uPhOn;
uniform vec4 uPhGrade; // gain, saturation, contrast, warmth
uniform vec3 uPhWB;    // per-tile white balance (PhotoLayer._balance)
vec3 phRaw = vec3(0.35); // the photo as stored, before the grade: tells water from land
float phRel = 1.0;       // its brightness against the 50 m around it: shrubs, trees and damp hollows are darker
float phL(vec3 c) { return dot(c, vec3(0.3, 0.55, 0.15)); }
vec3 photoAt(vec2 tuv) {
  vec2 cc = clamp(tuv, 0.0, 0.99999) * 16.0;
  vec2 g = cc * (510.0 / 512.0);
  vec2 gx = dFdx(g), gy = dFdy(g);
  vec3 c = texture(uPhOv, tuv).rgb, o = c;
  ivec2 ci = ivec2(floor(cc));
  int k = ci.y * 16 + ci.x;
  float s = float((uPhInd[k >> 4][(k >> 2) & 3] >> uint((k & 3) * 8)) & 255u);
  if (s > 0.5) { // (the 54 m overview is a blurred copy of the detail: their difference sharpens fields, streets and roofs seen from afar)
    vec3 q = vec3((cc - vec2(ci)) * (510.0 / 512.0) + 1.0 / 512.0, s - 1.0), d;
    float m = max(length(gx), length(gy)) * 512.0; // photo pixels per screen pixel
#ifdef HQ
    // Enlarged, a 10 m pixel turns into a soft blob. Real borders (fields, roads, roofs, shores) are sharp: step away from the
    // nearest edge along the brightness gradient, which makes every edge about three times narrower and invents nothing.
    float sh = 1.0 - smoothstep(0.5, 0.85, m);
    if (sh > 0.0) {
      const float e = 0.5 / 512.0;
      float a = phL(textureLod(uPhArr, q + vec3(-e, -e, 0.0), 0.0).rgb), b = phL(textureLod(uPhArr, q + vec3(e, -e, 0.0), 0.0).rgb);
      float f = phL(textureLod(uPhArr, q + vec3(-e, e, 0.0), 0.0).rgb), h = phL(textureLod(uPhArr, q + vec3(e, e, 0.0), 0.0).rgb);
      vec2 gr = vec2(b + h - a - f, f + h - a - b) * 0.5;
      float gl = length(gr) + 1e-5;
      vec2 n = gr / gl, st = n / 512.0;
      float cv = phL(textureLod(uPhArr, q + vec3(st, 0.0), 0.0).rgb) + phL(textureLod(uPhArr, q - vec3(st, 0.0), 0.0).rgb) - (a + b + f + h) * 0.5;
      q.xy -= st * clamp(cv / (gl + 0.004) * 2.1, -0.9, 0.9) * smoothstep(0.006, 0.03, gl) * sh;
    }
#endif
    d = textureGrad(uPhArr, q, gx, gy).rgb;
    c = max(d + (d - o) * 0.8 * smoothstep(0.1, 0.6, m), 0.0);
    phRel = phL(d) / max(phL(o), 0.02);
    c.b = mix(c.b, min(c.b, max(c.r, c.g)), smoothstep(0.5, 0.66, phL(c))); // (the sharpening turned white rock blue)
  }
  phRaw = c;
  c = pow(c, vec3(2.2)) * uPhWB;
  // the mosaic is not corrected for the air above the ground: roofs and bare soil come out magenta. Clay and grey instead.
  float rg = max(c.r - c.g, 0.0), w = smoothstep(0.02, 0.3, rg / max(c.g, 0.01));
  c = vec3(c.r - rg * 0.62, c.g + rg * 0.05, mix(c.b, min(c.b, c.g * 0.84), w));
  // woods and scrub come out nearly black and bluish for the same reason: leaf green, a little lighter
  float vg = smoothstep(-0.02, 0.14, (c.g - c.r) / max(c.g, 0.004)) * (1.0 - smoothstep(1.05, 1.3, c.b / max(c.g, 0.004))) , pale = smoothstep(0.26, 0.42, c.g);
  c = mix(c, vec3(max(c.r * 1.12, c.g * 0.62), c.g * 1.12, min(c.b, c.g * 0.42)) * (1.0 + 0.9 * (1.0 - smoothstep(0.02, 0.1, c.g))), vg * (1.0 - pale)); // (meadows came out emerald)
  c = mix(c, c.g * vec3(0.98, 0.95, 0.78), vg * pale); // light and mint coloured: dry grass, chalk, salt
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, uPhGrade.y);
  c = pow(c / 0.12, vec3(uPhGrade.z)) * 0.12;
  c *= vec3(1.0 + uPhGrade.w, 1.0, 1.0 - uPhGrade.w);
  // soft ceiling: white roofs, quarries and stubble are bright next to lit 3D surfaces
  float l2 = dot(c, vec3(0.2126, 0.7152, 0.0722));
  return c * uPhGrade.x / (1.0 + max(l2 - 0.17, 0.0) * 2.4);
}
`;

export class PhotoLayer {
  constructor(renderer, quality, gfx = {}) {
    this.renderer = renderer;
    this.size = 512;
    this.slots = gfx.photoSlots || (quality === 'low' ? 16 : gfx.auto === 'igpu' ? 36 : 56);
    this.range = gfx.photoRange || (quality === 'low' ? 6000 : 11000);
    this.arr = new THREE.DataArrayTexture(new Uint8Array(4 * 4 * 4 * this.slots), 4, 4, this.slots); // placeholder, resized on init
    this.ready = false;
    this.tiles = new Map(); // tile -> { ov, ind, indData, meta, base }
    this.slotOwner = new Array(this.slots).fill(null); // { tile, k }
    this.loading = 0;
    this.frame = 0;
    this.grade = { value: new THREE.Vector4(0.95, 0.8, 1.05, -0.015) };
    this.on = { value: 1 };
    this.dummyOv = new THREE.DataTexture(new Uint8Array([90, 100, 80, 255]), 1, 1);
    this.dummyOv.needsUpdate = true;
  }

  _initArray() {
    // allocate the GPU array (immutable storage with mips), then upload layers with raw texSubImage3D
    const S = this.size;
    const t = new THREE.DataArrayTexture(null, S, S, this.slots);
    t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true; t.anisotropy = 4;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.needsUpdate = true;
    this.arr = t;
    this.renderer.initTexture(t);
    this.glTex = this.renderer.properties.get(t).__webglTexture;
    this.ready = !!this.glTex;
    for (const u of this._uniforms || []) u.value = t;
  }

  async addTile(tile) {
    const m = tile.meta.photo;
    if (!m) return null;
    const base = tile.base + m.dir;
    const indData = new Uint8Array(m.n * m.n);
    const ind = new Uint32Array(indData.buffer); // little endian: byte k = layer of sub-tile k
    const e = { tile, meta: m, base, ind, indData, ov: this.dummyOv, slots: new Map(), dead: false, wb: { value: new THREE.Vector3(1, 1, 1) } };
    this.tiles.set(tile, e);
    try {
      const r = await fetch(base + m.ov);
      const bmp = await createImageBitmap(await r.blob(), { imageOrientation: 'none', colorSpaceConversion: 'none' });
      if (e.dead) { bmp.close?.(); return e; }
      if (m.grade !== 'g1') e.wb.value.copy(this._balance(bmp)); // g1 = one global grade baked in (bake_photo.py): no per-tile balance, no seams
      const ov = new THREE.Texture(bmp);
      ov.flipY = false; ov.colorSpace = THREE.NoColorSpace;
      ov.minFilter = THREE.LinearMipmapLinearFilter; ov.magFilter = THREE.LinearFilter; ov.anisotropy = 8; ov.generateMipmaps = true;
      ov.wrapS = ov.wrapT = THREE.ClampToEdgeWrapping;
      ov.needsUpdate = true;
      e.ov = ov;
      for (const u of e.ovUniforms || []) u.value = ov;
    } catch (err) { console.warn('photo overview', tile.name, err); }
    return e;
  }

  removeTile(tile) {
    const e = this.tiles.get(tile);
    if (!e) return;
    e.dead = true;
    for (const [, s] of e.slots) this.slotOwner[s] = null;
    if (e.ov !== this.dummyOv) { e.ov.dispose(); e.ov.image?.close?.(); }
    this.tiles.delete(tile);
  }

  // per-tile terrain material uniforms
  uniformsFor(tile) {
    const e = this.tiles.get(tile);
    const ovU = { value: e ? e.ov : this.dummyOv };
    if (e) (e.ovUniforms || (e.ovUniforms = [])).push(ovU);
    const arrU = { value: this.arr };
    (this._uniforms || (this._uniforms = [])).push(arrU);
    return { uPhOv: ovU, uPhInd: { value: e ? e.ind : this._emptyInd() }, uPhArr: arrU, uPhOn: { value: e ? 1 : 0 }, uPhGrade: this.grade, uPhWB: e ? e.wb : { value: new THREE.Vector3(1, 1, 1) } };
  }
  // per-tile white balance: the 2017 mosaic has a strong orange / red cast over dry Anatolia; scale the land mean
  // (water / clouds excluded) towards a natural earth tone at the same luminance, 75 % strength, clamped
  _balance(bmp) {
    try {
      const N = 64, c = new OffscreenCanvas(N, N), g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(bmp, 0, 0, N, N);
      const d = g.getImageData(0, 0, N, N).data, lin = (v) => Math.pow(v / 255, 2.2);
      let r = 0, gg = 0, b = 0, n = 0;
      for (let k = 0; k < N * N; k++) {
        const R = d[k * 4], G = d[k * 4 + 1], B = d[k * 4 + 2];
        if (B > R && B > G * 0.95) continue; // water
        if (R + G + B > 700 || R + G + B < 40) continue; // cloud / no data
        r += lin(R); gg += lin(G); b += lin(B); n++;
      }
      if (n < 200) return new THREE.Vector3(1, 1, 1);
      r /= n; gg /= n; b /= n;
      const ref = [0.205, 0.200, 0.140], lum = 0.2126 * r + 0.7152 * gg + 0.0722 * b, lr = 0.2126 * ref[0] + 0.7152 * ref[1] + 0.0722 * ref[2];
      const k = (want, have) => Math.min(1.35, Math.max(0.72, 1 + ((want / lr * lum) / have - 1) * 0.75));
      return new THREE.Vector3(k(ref[0], r), k(ref[1], gg), k(ref[2], b));
    } catch (err) { return new THREE.Vector3(1, 1, 1); }
  }
  _emptyInd() {
    if (!this.emptyInd) this.emptyInd = new Uint32Array(64);
    return this.emptyInd;
  }

  update(cam) {
    if (!this.ready) { this._initArray(); if (!this.ready) return; }
    if (++this.frame % 6) return;
    // wanted detail sub-tiles: nearest first within range (ground distance + altitude above ground)
    const want = [];
    for (const e of this.tiles.values()) {
      const r = e.tile.rect, n = e.meta.n, w = r.w / n, h = r.h / n;
      if (Math.hypot(Math.max(r.x0 - cam.x, 0, cam.x - r.x0 - r.w), Math.max(r.z0 - cam.z, 0, cam.z - r.z0 - r.h)) > this.range + 2000) continue;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        const x0 = r.x0 + j * w, z0 = r.z0 + i * h;
        const d = Math.hypot(Math.max(x0 - cam.x, 0, cam.x - x0 - w), Math.max(z0 - cam.z, 0, cam.z - z0 - h), Math.max(0, cam.y - 200) * 0.8);
        if (d < this.range) want.push({ e, k: i * n + j, i, j, d });
      }
    }
    want.sort((a, b) => a.d - b.d);
    const keep = new Set(want.slice(0, this.slots).map((w) => w.e.tile.name + ':' + w.k));
    for (const w of want.slice(0, this.slots)) {
      if (w.e.slots.has(w.k) || this.loading >= 3) continue;
      // free slot or evict one that is no longer wanted
      let s = this.slotOwner.indexOf(null);
      if (s < 0) s = this.slotOwner.findIndex((o) => o && !o.busy && !keep.has(o.e.tile.name + ':' + o.k));
      if (s < 0) break;
      const old = this.slotOwner[s];
      if (old) { old.e.slots.delete(old.k); old.e.indData[old.k] = 0; }
      const own = { e: w.e, k: w.k, busy: true };
      this.slotOwner[s] = own;
      w.e.slots.set(w.k, s);
      this.loading++;
      this._load(w.e, w.i, w.j, s, own).finally(() => { this.loading--; own.busy = false; });
    }
  }

  async _load(e, i, j, s, own) {
    try {
      const r = await fetch(`${e.base}d_${i}_${j}.jpg`);
      if (!r.ok) throw new Error(r.status);
      const bmp = await createImageBitmap(await r.blob(), { imageOrientation: 'none', colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      if (e.dead || this.slotOwner[s] !== own) { bmp.close?.(); return; }
      const gl = this.renderer.getContext();
      this.renderer.state.bindTexture(gl.TEXTURE_2D_ARRAY, this.glTex);
      // through three's state cache: setting it behind its back left canvas textures (cockpit displays) upside down
      const unpack = () => { const S = this.renderer.state; S.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); S.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); S.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); S.pixelStorei(gl.UNPACK_ALIGNMENT, 4); };
      unpack();
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, s, this.size, this.size, 1, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
      // mip chain of this layer only (generateMipmap would rebuild every layer of the array)
      for (let lv = 1, sz = this.size >> 1; sz >= 1; lv++, sz >>= 1) {
        const mb = await createImageBitmap(bmp, { resizeWidth: sz, resizeHeight: sz, resizeQuality: 'medium' });
        if (e.dead || this.slotOwner[s] !== own) { mb.close?.(); break; }
        this.renderer.state.bindTexture(gl.TEXTURE_2D_ARRAY, this.glTex);
        unpack();
        gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, lv, 0, 0, s, sz, sz, 1, gl.RGBA, gl.UNSIGNED_BYTE, mb);
        mb.close?.();
      }
      bmp.close?.();
      e.indData[i * e.meta.n + j] = s + 1;
    } catch (err) {
      if (this.slotOwner[s] === own) { this.slotOwner[s] = null; e.slots.delete(i * e.meta.n + j); }
    }
  }
}
