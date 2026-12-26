// Loader / renderer of the FlyByWire A380X flight deck (assets/models/a380x_pit.bin + a380x_tex.bin, packed by
// tools/gltf/pack_a380x.mjs from github.com/flybywiresim/aircraft-large-files, CC BY-NC 4.0, FlyByWire Simulations).
// - geometry: one mesh per material for everything that never moves, one per material for the moving parts
// - moving parts: every vertex carries a part number; the part matrices sit in a small float texture (one row per part)
//   and are evaluated from the source animation keys only when a control moves
// - pushbutton lamps: every legend quad has its own brightness in a second texture; an unlit pushbutton legend is the
//   button's dark cap, an unlit panel mark (green triangles) is not drawn
// - textures stay block compressed on the GPU (BC1 / BC3 / BC5 / BC7), as in the source
// Source frame: metres, x left, y up, z forward; the group turns it 180 deg about y (x right, z aft).
import * as THREE from 'three';
import { ZSTDDecoder } from 'three/addons/libs/zstddec.module.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const FMT = { 133: THREE.RGBA_S3TC_DXT1_Format, 137: THREE.RGBA_S3TC_DXT5_Format, 139: THREE.RED_RGTC1_Format, 145: THREE.RGBA_BPTC_Format, 142: THREE.RED_GREEN_RGTC2_Format };
const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _ri = new THREE.Quaternion(), _s = new THREE.Vector3(), _t = new THREE.Vector3();

export function a380xSupported(renderer) {
  const g = renderer?.getContext?.();
  return !!(g && g.getExtension('WEBGL_compressed_texture_s3tc') && g.getExtension('WEBGL_compressed_texture_s3tc_srgb') && g.getExtension('EXT_texture_compression_bptc') && g.getExtension('EXT_texture_compression_rgtc'));
}

// daylight that the cabin itself throws around: neutral, a little stronger from above; part of the indirect light, so the
// occlusion maps shade it. The environment map alone (blue sky) leaves the panels dark and blue.
export const fill = (sh, u) => {
  sh.uniforms.uFill = u.uFill;
  sh.fragmentShader = 'uniform vec3 uFill;\n' + sh.fragmentShader.replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n  irradiance += uFill * ( 0.72 + 0.28 * inverseTransformDirection( geometryNormal, viewMatrix ).y );');
};

// coated screens and panes: the surroundings mirror faintly; flood lamps and the sun (these faces take no shadow) do not
export function coated(m) {
  m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n  reflectedLight.directDiffuse = vec3( 0.0 ); reflectedLight.directSpecular = vec3( 0.0 );'); };
  m.customProgramCacheKey = () => 'a380xG';
  return m;
}

async function bytes(url, onProgress) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  const n = +r.headers.get('content-length') || 0;
  if (!r.body || !n || !onProgress) return new Uint8Array(await r.arrayBuffer());
  const out = new Uint8Array(n), rd = r.body.getReader();
  let o = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; if (o + value.length > n) return new Uint8Array(await (await fetch(url)).arrayBuffer()); out.set(value, o); o += value.length; onProgress(o / n); }
  return out.subarray(0, o);
}

// lets the page breathe (progress bar) when the last pause is more than 40 ms ago; not in a hidden tab (throttled timers)
let _pt = 0;
const pause = async () => { if (performance.now() - _pt > 40 && !globalThis.document?.hidden) { await new Promise((r) => setTimeout(r)); _pt = performance.now(); } };

export class A380XPit {
  // file: base name of the two packed files (the C-17 deck uses the same container, sim/f22/c17xpit.js)
  constructor({ world, renderer, hi = false, eye = [0, 3.158, 32.07], file = 'a380x' } = {}) {
    this.world = world; this.hi = hi; this.eye = eye; this.file = file;
    this.renderer = renderer;
    this.group = new THREE.Group();
    this.group.name = file === 'a380x' ? 'a380x-fbw' : file;
    this.group.rotation.y = Math.PI;
    this.u = { uInt: { value: 0 }, uLamp: { value: 1 }, uParts: { value: null }, uLegs: { value: null }, uFill: { value: new THREE.Color(0, 0, 0) } };
    this.mats = {};
    this.vars = new Map(); // base material -> { M, L, ML } variants
    this.meshes = [];
    this.stats = {};
  }

  async load(base, progress = () => {}) {
    const z = new ZSTDDecoder();
    let a = 0, b = 0;
    const up = () => progress(0.08 * a + 0.62 * b);
    const [geo, tex] = await Promise.all([bytes(base + this.file + '_pit.bin', (k) => { a = k; up(); }), bytes(base + this.file + '_tex.bin', (k) => { b = k; up(); }), z.init(), MeshoptDecoder.ready]);
    const D = new DataView(geo.buffer, geo.byteOffset), zl = D.getUint32(4, true), jl = D.getUint32(8, true);
    const J = (this.J = JSON.parse(new TextDecoder().decode(z.decode(geo.subarray(16, 16 + zl), jl))));
    const off = 16 + zl + ((4 - (zl & 3)) & 3);
    await this._textures(tex, z, (k) => progress(0.7 + 0.2 * k));
    this._parts(J);
    this._materials(J);
    const tris = { s: 0, m: 0 };
    for (const [mi, M] of J.meshes.entries()) {
      progress(0.9 + (0.1 * mi) / J.meshes.length); await pause();
      const vb = new Uint8Array(M.nv * 20), ib = new Uint8Array(M.ni * 4);
      MeshoptDecoder.decodeVertexBuffer(vb, M.nv, 20, geo.subarray(off + M.vb[0], off + M.vb[0] + M.vb[1]));
      MeshoptDecoder.decodeIndexBuffer(ib, M.ni, 4, geo.subarray(off + M.ib[0], off + M.ib[0] + M.ib[1]));
      const v = new Uint16Array(vb.buffer), n8 = new Int8Array(vb.buffer), n = M.nv, P = new Float32Array(n * 3), N = new Int8Array(n * 4), q = M.uq, U = q ? new Float32Array(n * 2) : new Uint16Array(n * 2), K = new Uint16Array(n * 2), T = J.lit ? new Uint8Array(n * 4) : null; // (T: baked daylight in the free bytes, sim/aircraft/cabinLight.js)
      let leg = false;
      for (let i = 0; i < n; i++) {
        const o = i * 10;
        P[i * 3] = M.o[0] + v[o] * M.s; P[i * 3 + 1] = M.o[1] + v[o + 1] * M.s; P[i * 3 + 2] = M.o[2] + v[o + 2] * M.s;
        N[i * 4] = n8[o * 2 + 8]; N[i * 4 + 1] = n8[o * 2 + 9]; N[i * 4 + 2] = n8[o * 2 + 10];
        if (q) { U[i * 2] = q[0] + v[o + 6] * q[2]; U[i * 2 + 1] = q[1] + v[o + 7] * q[3]; } else { U[i * 2] = v[o + 6]; U[i * 2 + 1] = v[o + 7]; }
        const l = T ? v[o + 8] & 255 : v[o + 8]; K[i * 2] = v[o + 3]; K[i * 2 + 1] = l; if (l) leg = true;
        if (T) { T[i * 4] = v[o + 5] >> 8; T[i * 4 + 1] = v[o + 8] >> 8; T[i * 4 + 2] = v[o + 9] & 255; T[i * 4 + 3] = v[o + 9] >> 8; }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(P, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(N, 4, true));
      g.setAttribute('uv', q ? new THREE.BufferAttribute(U, 2) : new THREE.Float16BufferAttribute(U, 2));
      if (M.mv || leg) g.setAttribute('aPart', new THREE.BufferAttribute(K, 2));
      if (T) g.setAttribute('_lit', new THREE.BufferAttribute(T, 4, true));
      const I = new Uint32Array(ib.buffer);
      g.setIndex(new THREE.BufferAttribute(n < 65536 ? new Uint16Array(I) : I, 1));
      g.computeBoundingSphere(); g.computeBoundingBox();
      const def = this.mats[M.mat], mat = M.mv || leg ? this._moving(def, !!M.mv, leg) : def, me = new THREE.Mesh(g, mat);
      me.name = this.file + ':' + M.mat; me.userData.noLOD = true;
      me.receiveShadow = !mat.transparent;
      // near parts first, so that they hide the rest early (all before the world outside); decals and panes after them
      let d = 0, c = 0; for (let i = 0; i < n; i += 5, c++) d += Math.hypot(P[i * 3] - this.eye[0], P[i * 3 + 1] - this.eye[1], P[i * 3 + 2] - this.eye[2]);
      me.renderOrder = mat.transparent ? mat.userData.order || 0 : -1 + Math.min(0.9, d / c / 5);
      tris[M.mv ? 'm' : 's'] += M.ni / 3;
      this.group.add(me); this.meshes.push(me);
    }
    this.stats = { tris: tris.s + tris.m, moving: tris.m, meshes: this.meshes.length, texMB: Math.round(this.texBytes / 1e6), parts: J.parts.length };
    this.flush();
    progress(1);
    return this;
  }

  // ------------------------------------------------------------------------------------------------ textures
  async _textures(buf, z, progress) {
    const D = new DataView(buf.buffer, buf.byteOffset), jl = D.getUint32(4, true), T = JSON.parse(new TextDecoder().decode(buf.subarray(16, 16 + jl))).tex, off = 16 + jl + ((4 - (jl & 3)) & 3);
    this.tex = new Map(); this.texBytes = 0;
    for (const [ti, t] of T.entries()) {
      progress(ti / T.length); await pause();
      const raw = z.decode(buf.subarray(off + t.o, off + t.o + t.z), t.r), mips = [], bb = t.f === 133 || t.f === 139 ? 8 : 16; // (BC1 and BC4: 8 bytes a block)
      let w = t.w, h = t.h, o = 0;
      for (let i = 0; i < t.l; i++) { const n = Math.max(1, (w + 3) >> 2) * Math.max(1, (h + 3) >> 2) * bb; mips.push({ data: raw.subarray(o, o + n), width: w, height: h }); o += n; w = Math.max(1, w >> 1); h = Math.max(1, h >> 1); } // biggest level first
      const x = new THREE.CompressedTexture(mips, t.w, t.h, FMT[t.f]);
      x.name = this.file + '/' + t.n;
      x.colorSpace = t.s ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      x.wrapS = x.wrapT = THREE.RepeatWrapping;
      x.minFilter = mips.length > 1 ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
      x.magFilter = THREE.LinearFilter;
      x.anisotropy = (t.s && t.w >= 1024 ? 8 : 4) / (this.hi ? 1 : 2);
      x.onUpdate = () => { for (const m of x.mipmaps) m.data = null; x.onUpdate = null; }; // the pixels live on the GPU only
      x.needsUpdate = true;
      this.renderer?.initTexture?.(x); // to the GPU now, behind the loading screen: no hitch at the first look aft
      this.texBytes += raw.length;
      this.tex.set(t.n, x);
    }
  }

  // ------------------------------------------------------------------------------------------------ materials
  _materials(J) {
    const tx = (n) => (n && this.tex.get(n)) || null;
    // neutral 1 x 1 maps where the source has none: fewer shader variants to compile
    const one = (f, ...v) => { const t = new THREE.DataTexture(new Uint8Array(v), 1, 1, f); t.needsUpdate = true; return t; }, W1 = one(THREE.RGBAFormat, 255, 255, 255, 255), N1 = one(THREE.RGFormat, 128, 128);
    for (const d of J.mats) {
      const decal = /DECAL|LOVIS/.test(d.n), glass = /GLASS|WINDSHIELD$/.test(d.n) && !d.map;
      const m = new THREE.MeshStandardMaterial({ name: 'a380x:' + d.n, map: tx(d.map) || W1, normalMap: tx(d.nrm) || N1, side: d.ds ? THREE.DoubleSide : THREE.FrontSide, envMapIntensity: 0.6 });
      const orm = tx(d.orm);
      m.roughnessMap = m.metalnessMap = m.aoMap = orm || W1;
      if (orm) m.roughness = m.metalness = 1; else { m.roughness = d.rm?.[0] ?? 0.7; m.metalness = Math.min(0.4, d.rm?.[1] ?? 0); }
      if (m.normalMap) m.normalScale.set(1, -1); // Direct3D normal maps
      if (d.col) m.color.setRGB(d.col[0], d.col[1], d.col[2]);
      if (d.alpha === 'MASK') m.alphaTest = 0.5;
      if (d.alpha === 'BLEND' || decal) { m.transparent = true; m.depthWrite = false; if (d.col?.[3] != null) m.opacity = d.col[3]; }
      if (decal) { m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -2; m.userData.order = 1; }
      if (glass || /DISPLAY_GLASS/.test(d.n)) {
        // panes over the instruments: only their reflection adds to what is behind
        Object.assign(m, { map: null, normalMap: null, roughnessMap: null, metalnessMap: null, aoMap: null, roughness: 0.08, metalness: 0, opacity: 1, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, envMapIntensity: 0.4 });
        m.color.setRGB(0, 0, 0); m.userData.order = 3; m.userData.role = 'glass';
      }
      const em = tx(d.em);
      if (em) { m.emissiveMap = em; m.emissive.setRGB(1, 1, 1); m.emissiveIntensity = 0; }
      m.userData.src = d.n; m.userData.noWorld = true; // (metres away: no haze or cloud shadow)
      if (m.userData.role !== 'glass') { m.onBeforeCompile = (sh) => fill(sh, this.u); m.customProgramCacheKey = () => 'a380xS'; }
      else coated(m);
      this.mats[d.n] = m;
    }
  }

  // variant whose vertices follow the part matrices and / or whose lamps are lit one by one
  _moving(def, mv, leg) {
    const key = (mv ? 'M' : '') + (leg ? 'L' : ''), V = this.vars.get(def) || this.vars.set(def, {}).get(def);
    if (V[key]) return V[key];
    const m = V[key] = def.clone(), u = this.u;
    Object.assign(m.userData, { leg, mv });
    m.name = def.name + '|' + key;
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uParts = u.uParts; sh.uniforms.uLegs = u.uLegs; sh.uniforms.uLamp = u.uLamp; sh.uniforms.uInt = u.uInt;
      sh.vertexShader = `attribute vec2 aPart;\nuniform highp sampler2D uParts;\nuniform highp sampler2D uLegs;\n${leg ? 'varying float vLeg;\n' : ''}` + sh.vertexShader
        .replace('#include <beginnormal_vertex>', mv ? `int pi = int(aPart.x + 0.5);
  vec4 pr0 = texelFetch(uParts, ivec2(0, pi), 0), pr1 = texelFetch(uParts, ivec2(1, pi), 0), pr2 = texelFetch(uParts, ivec2(2, pi), 0);
  vec3 objectNormal = vec3(dot(pr0.xyz, normal), dot(pr1.xyz, normal), dot(pr2.xyz, normal));` : '#include <beginnormal_vertex>')
        .replace('#include <begin_vertex>', (mv ? 'vec4 pp = vec4(position, 1.0); vec3 transformed = vec3(dot(pr0, pp), dot(pr1, pp), dot(pr2, pp));' : '#include <begin_vertex>') + (leg ? `
  { int li = int(aPart.y + 0.5); vec4 lv = texelFetch(uLegs, ivec2(li & 63, li >> 6), 0); vLeg = lv.r; if (lv.r + lv.g < 0.004) transformed = vec3(0.0); }` : ''));
      if (leg) sh.fragmentShader = 'varying float vLeg;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance *= vLeg;');
      fill(sh, u);
    };
    m.customProgramCacheKey = () => 'a380x' + key;
    return m;
  }

  // ------------------------------------------------------------------------------------------------ parts
  _parts(J) {
    this.parts = J.parts.map((p, i) => {
      if (!i) return null;
      const T = p.T, R = p.R, C = p.C, o = {
        i, n: p.n, p: p.p, pre: new THREE.Matrix4().fromArray(p.pre), T: new THREE.Vector3(...T), R: new THREE.Quaternion(...R), C: new THREE.Vector3(...C),
        rest: new THREE.Matrix4().fromArray(p.W), box: p.box, ch: new Map(), pose: {}, W: new THREE.Matrix4().fromArray(p.W), dirty: false,
      };
      o.inv = o.rest.clone().invert();
      for (const c of p.ch) { const a = c.a || p.n; if (!o.ch.has(a)) o.ch.set(a, []); o.ch.get(a).push(c); }
      return o;
    });
    this.byName = new Map(); this.byAnim = new Map();
    for (const p of this.parts) if (p) { if (!this.byName.has(p.n)) this.byName.set(p.n, p); for (const a of p.ch.keys()) { if (!this.byAnim.has(a)) this.byAnim.set(a, []); this.byAnim.get(a).push(p); } }
    const n = this.parts.length, d = (this.pd = new Float32Array(n * 12));
    for (let i = 0; i < n; i++) { d[i * 12] = d[i * 12 + 5] = d[i * 12 + 10] = 1; }
    const t = (this.pt = new THREE.DataTexture(d, 3, n, THREE.RGBAFormat, THREE.FloatType));
    t.needsUpdate = true; this.u.uParts.value = t;
    // lamps: r = brightness, g = drawn although dark (button caps, printed lettering in slot 0)
    this.legends = J.legends; this.legIx = new Map(J.legends.map((l, i) => [l.n, i]));
    const h = Math.ceil(J.legends.length / 64); this.ld = new Float32Array(64 * h * 4);
    const l = (this.lt = new THREE.DataTexture(this.ld, 64, h, THREE.RGBAFormat, THREE.FloatType));
    this.ld[0] = 1; J.legends.forEach((q, i) => { if (!i || q.k !== 'g') this.ld[i * 4 + 1] = 1; }); l.needsUpdate = true; this.u.uLegs.value = l;
    this._any = true;
  }

  // animation a (source name) to k = 0..1 of its key range; true when something moved
  pose(a, k) {
    const L = this.byAnim.get(a); if (!L) return false;
    let hit = false;
    for (const p of L) if (Math.abs((p.pose[a] ?? -9) - k) > 1e-4) { p.pose[a] = k; p.dirty = true; hit = true; }
    if (hit) this._any = true;
    return hit;
  }
  // rotate / shift a part by hand (levers without usable keys): local delta matrix after its rest pose
  delta(name, m) { const p = this.byName.get(name); if (!p) return; p.d = m; p.dirty = true; this._any = true; }

  lamp(name, v) { const i = this.legIx.get(name); if (i != null && Math.abs(this.ld[i * 4] - v) > 0.004) { this.ld[i * 4] = v; this.lt.needsUpdate = true; } }

  _local(p) {
    // several animations on one node (sidestick roll + pitch) add up as offsets from the rest pose
    _p.copy(p.T); _q.copy(p.R); _s.copy(p.C); _ri.copy(p.R).invert();
    for (const [a, L] of p.ch) {
      const k = p.pose[a]; if (k == null) continue;
      for (const c of L) {
        const t = c.t, n = t.length, x = t[0] + (t[n - 1] - t[0]) * Math.min(1, Math.max(0, k)); let i = 0;
        while (i < n - 2 && x > t[i + 1]) i++;
        const f = n > 1 ? Math.min(1, Math.max(0, (x - t[i]) / (t[i + 1] - t[i] || 1))) : 0, w = c.k === 'r' ? 4 : 3, A = i * w, B = Math.min(n - 1, i + 1) * w, v = c.v;
        if (w === 4) { _q1.set(v[A], v[A + 1], v[A + 2], v[A + 3]).slerp(_q2.set(v[B], v[B + 1], v[B + 2], v[B + 3]), f); _q.premultiply(_q1.multiply(_ri)); }
        else { _t.set(v[A] + (v[B] - v[A]) * f, v[A + 1] + (v[B + 1] - v[A + 1]) * f, v[A + 2] + (v[B + 2] - v[A + 2]) * f); if (c.k === 't') _p.add(_t).sub(p.T); else _s.copy(_t); }
      }
    }
    return _m.compose(_p, _q, _s);
  }

  // write the changed part matrices (parents come before their children)
  flush() {
    if (!this._any) return;
    this._any = false;
    for (const p of this.parts) {
      if (!p) continue;
      const up = p.p > 0 ? this.parts[p.p] : null;
      if (!p.dirty && !up?.moved) { p.moved = false; continue; }
      p.moved = true; p.dirty = false;
      const L = this._local(p);
      if (up) p.W.multiplyMatrices(up.W, p.pre).multiply(L); else p.W.multiplyMatrices(p.pre, L);
      if (p.d) p.W.multiply(p.d);
      _m.multiplyMatrices(p.W, p.inv);
      const e = _m.elements, d = this.pd, o = p.i * 12;
      d[o] = e[0]; d[o + 1] = e[4]; d[o + 2] = e[8]; d[o + 3] = e[12]; d[o + 4] = e[1]; d[o + 5] = e[5]; d[o + 6] = e[9]; d[o + 7] = e[13]; d[o + 8] = e[2]; d[o + 9] = e[6]; d[o + 10] = e[10]; d[o + 11] = e[14];
    }
    for (const p of this.parts) if (p) p.moved = false;
    this.pt.needsUpdate = true;
  }

  // oriented box of a part in the source frame -> { c, q, s } (click zones)
  box(name) {
    const p = this.byName.get(name); if (!p || !p.box) return null;
    const b = p.box, c = new THREE.Vector3((b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2).applyMatrix4(p.rest), q = new THREE.Quaternion(), s = new THREE.Vector3();
    p.rest.decompose(new THREE.Vector3(), q, s);
    return { c, q, s: new THREE.Vector3((b[3] - b[0]) * Math.abs(s.x), (b[4] - b[1]) * Math.abs(s.y), (b[5] - b[2]) * Math.abs(s.z)) };
  }

  dispose() { for (const t of this.tex?.values() || []) t.dispose(); this.pt?.dispose(); this.lt?.dispose(); }
}
