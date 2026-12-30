// FlightGear models as rigs: a glb from tools/gltf/ac2glb.mjs / pack_jet.mjs, where every part that FlightGear animates is a
// node of 'animated' with its animation records in userData.fg. Used for the outside and the office of the fighters
// (fighter.js, jetpit.js).
//  - parts that never move become one mesh per material, all moving parts one skinned mesh per material: each part is a "bone",
//    drums and tapes shift their picture through a small table read in the vertex shader. Two draw calls a material, however
//    many hundred needles there are
//  - records are worked out again only when a property they read has changed
//  - bind(name) is asked once for every FlightGear property: it returns a function, a constant, or undefined (= 0, listed in
//    rig.unknown)
//
//   const rig = await new FGRig({ name, bind }).load(url, { offset, drop, prep, onProgress });   parent.add(rig.group)
//   rig.update(dt)      every frame
//   rig.box(/inst\|obj/)  box of the parts at rest (rig frame)      rig.objs: Map "inst|obj" -> { part, box, acts, fg }
//   rig.mats            Map name -> material (hook(material, name) may change or replace it before the meshes are built)
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { evalExpr, evalCond, interp, propsOf, norm } from '../aircraft/concorde/fgProps.js';

const DEG = Math.PI / 180, MOVE = new Set(['rotate', 'translate', 'spin']);
const _m = new THREE.Matrix4(), _t = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

export class FGRig {
  constructor({ name = 'fgrig', bind = () => undefined, shadows = false, hook = null } = {}) {
    Object.assign(this, { name, bind, shadows, hook }); this.group = new THREE.Group(); this.group.name = name;
    this.parts = []; this.objs = new Map(); this.mats = new Map(); this.props = new Map(); this.unknown = new Set(); this.meshes = [];
    this.u = { uFg: { value: null }, uFgGlow: { value: new THREE.Color(0, 0, 0) }, uFgLamp: { value: 1 } };
  }

  // keep: regex on "inst|object": also kept as plain geometry for rig.copy() (missiles that leave the rail)
  // own(key): objects with a name of their own here can be hidden although nothing moves them (same name = same part)
  async load(url, { offset = [0, 0, 0], drop = null, keep = null, own = null, prep = null, onProgress = null } = {}) {
    this.own = own; this.keepRe = keep; this.kept = [];
    await MeshoptDecoder.ready;
    // url: one file or several (parts under another licence keep a file of their own): the further ones join the first
    const ld = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), [gltf, ...more] = await Promise.all([].concat(url).map((u, i) => ld.loadAsync(u, onProgress && !i ? (e) => e.total && onProgress(e.loaded / e.total) : undefined))), m = gltf.scene;
    for (const x of more) { const a = m.getObjectByName('animated'), b = x.scene.getObjectByName('animated'); if (a && b) for (const c of [...b.children]) a.add(c); for (const c of [...x.scene.children]) m.add(c); }
    this.info = { ...gltf.userData, ...m.userData }; this.group.position.set(...offset); m.updateMatrixWorld(true); prep?.(m, this);
    this._build(m, drop); return this;
  }

  // ------------------------------------------------------------------------------------------------------ properties
  _prop(name) {
    const n = norm(name); let p = this.props.get(n);
    if (!p) { let f = this.bind(n); if (f === undefined) { this.unknown.add(n); f = 0; } p = { n, f: typeof f === 'function' ? f : null, v: typeof f === 'function' ? NaN : f, users: [] }; this.props.set(n, p); }
    return p;
  }
  // value of a property as the records see it
  val(name) { const p = this.props.get(norm(name)) || this._prop(name); return p.v; }
  // ask bind() again (a property got a new source)
  rebind(name) { const p = this.props.get(norm(name)); if (p) { const f = this.bind(p.n); p.f = typeof f === 'function' ? f : null; if (!p.f && f !== undefined) p.v = f; } }

  // ------------------------------------------------------------------------------------------------------ animation records
  _compile(a) {
    const names = []; if (a.p) names.push(norm(a.p)); propsOf(a.expr, names); propsOf(a.cond, names); const G = (p) => { const v = this.val(p); return Number.isNaN(v) ? 0 : v; }; // (NaN: not read yet)
    const r = { a, t: a.t, names: [...new Set(names)], v: a.expr ? () => evalExpr(a.expr, G) : a.p ? () => G(a.p) : () => 0, cond: a.cond ? () => evalCond(a.cond, G) : null };
    if (a.c) r.c = new THREE.Vector3(...a.c); if (a.a && a.t !== 'textranslate') r.ax = new THREE.Vector3(...a.a).normalize(); return r;
  }
  _num(r) { const a = r.a; let v = +r.v() || 0; v = a.interp ? interp(a.interp, v) : v * (a.f ?? 1) + (a.o ?? 0); if (a.min != null) v = Math.max(a.min, v); if (a.max != null) v = Math.min(a.max, v); return v; }
  // number drums as FlightGear counts them: whole steps, rolling over within the last 'scroll' units of the property; then (value + offset) x factor
  _tex(r) {
    const a = r.a; let v = +r.v() || 0; if (a.interp) v = interp(a.interp, v);
    if (a.step) { const s = a.step, b = Math.floor(v / s + 1e-9) * s, left = b + s - v; v = b + (a.scroll && left < a.scroll ? ((a.scroll - left) / a.scroll) * s : 0); }
    if (a.interp) return v; v = (v + (a.o || 0)) * (a.f ?? 1); if (a.min != null) v = Math.max(a.min, v); if (a.max != null) v = Math.min(a.max, v); return v;
  }

  // matrix, visibility, picture shift and lamp of a part
  _solve(P, dt) {
    let vis = !P.hidden; const M = P.M.identity(); P.lamp = 0;
    for (const r of P.recs) if (r.t === 'select' && r.cond && !r.cond()) vis = false;
    if (vis) for (const r of P.recs) {
      const a = r.a, off = r.cond && !r.cond();
      if (r.t === 'rotate' || r.t === 'spin') {
        let g; if (r.t === 'spin') { r.s = ((r.s || 0) + (+r.v() || 0) * (a.f ?? 1) * 6 * dt) % 360; g = r.s; } else g = off ? a.o ?? 0 : this._num(r);
        const c = r.c || _v.set(0, 0, 0); _q.setFromAxisAngle(r.ax || new THREE.Vector3(0, 0, 1), g * DEG); // document order: the first record is the innermost
        M.premultiply(_t.makeTranslation(-c.x, -c.y, -c.z)).premultiply(_m.makeRotationFromQuaternion(_q)).premultiply(_t.makeTranslation(c.x, c.y, c.z));
      } else if (r.t === 'translate') { const d = off ? a.o ?? 0 : this._num(r), x = r.ax || _v.set(0, 0, 1); M.premultiply(_t.makeTranslation(x.x * d, x.y * d, x.z * d)); }
      else if (r.t === 'material' && a.em && !r.night) { if (!off) P.lamp = Math.max(P.lamp, a.emp ? Math.max(0, Math.min(1, +r.f() || 0)) : 1); }
    }
    if (P.man) M.premultiply(P.man); // moved by hand (rig.pose)
    P.vis = vis; this.B.set((vis ? M : ZERO).elements, (P.i + 1) * 16);
    const T = this.T, o = (P.i + 1) * 12; T[o + 6] = P.back; T[o + 7] = P.hov ? 1 : 0; T[o + 8] = T[o + 9] = T[o + 10] = P.lamp;
    if (P.uv) {
      let u = 0, w = 0, c = 1, s = 0, cx = 0, cy = 0;
      for (const r of P.recs) { if (r.cond && !r.cond()) continue; if (r.t === 'textranslate') { const d = this._tex(r), x = r.a.a || [0, 1]; u += x[0] * d; w -= x[1] * d; } else if (r.t === 'texrotate' && r.a.tc) { const g = this._num(r) * DEG * (r.a.az ?? 1); c = Math.cos(g); s = Math.sin(g); cx = r.a.tc[0]; cy = 1 - r.a.tc[1]; } }
      T[o] = c; T[o + 1] = s; T[o + 2] = -s; T[o + 3] = c; T[o + 4] = -(c * cx + s * cy) + cx + u; T[o + 5] = -(-s * cx + c * cy) + cy + w;
    }
  }

  update(dt = 0) {
    let n = 0; for (const p of this.live) { const v = p.f(); if (v !== p.v && !(v !== v && p.v !== p.v)) { p.v = v; for (const P of p.users) P.dirty = true; } }
    for (const P of this.spinning) if (!P.dirty) for (const r of P.recs) if (r.t === 'spin' && Math.abs(+r.v() || 0) > 1e-4) P.dirty = true;
    for (const P of this.parts) if (P.dirty) { P.dirty = false; this._solve(P, dt); n++; }
    if (n && this.sk) { this.sk.boneTexture.needsUpdate = true; this.partTex.needsUpdate = true; } this.changed = n; return n;
  }

  // ---- by hand: hide a part, move it on top of its records
  find(re) { const out = []; for (const [k, o] of this.objs) if (re.test(k)) out.push(o); return out; }
  hide(re, on = true) { for (const o of this.find(re)) if (o.part && o.part.hidden !== on) { o.part.hidden = on; o.part.dirty = true; } }
  // the part under the mouse shines a little
  hover(part) { if (part === this._hov) return; for (const [P, on] of [[this._hov, false], [part, true]]) if (P) { P.hov = on; P.dirty = true; } this._hov = part; }
  pose(part, matrix) { (part.man ||= new THREE.Matrix4()).copy(matrix); part.dirty = true; }
  box(re) { const b = new THREE.Box3(); for (const o of this.find(re)) b.union(o.box); return b; }
  // a point given at rest, carried along by its part (rig frame)
  carry(part, v) { return part ? v.applyMatrix4(part.M) : v; }
  // the kept objects as a group of ordinary meshes, origin in the middle of their box
  copy(re, center = true) {
    const G = new THREE.Group(), L = this.kept.filter((k) => re.test(k.key)), b = new THREE.Box3(); for (const k of L) b.union(k.box); const c = center && L.length ? b.getCenter(new THREE.Vector3()) : new THREE.Vector3();
    for (const k of L) { if (!k.mat) continue; if (k.mat.vertexColors && !k.g.attributes.color) { const n = k.g.attributes.position.count, t = k.tint || [1, 1, 1], a = new Float32Array(n * 4).fill(1); for (let i = 0; i < n; i++) a.set(t, i * 4); k.g = k.g.clone(); k.g.setAttribute('color', new THREE.BufferAttribute(a, 4)); } const m = new THREE.Mesh(k.g, k.mat); m.matrixAutoUpdate = false; m.matrix.makeTranslation(-c.x, -c.y, -c.z).multiply(k.M); m.castShadow = true; G.add(m); } G.userData = { center: c, box: b }; return G;
  }

  // ------------------------------------------------------------------------------------------------------ building
  _build(m, drop) {
    const inv = new THREE.Matrix4().copy(m.matrixWorld).invert(), anim = m.getObjectByName('animated'), per = new Map(), byRec = new Map(), res = new Map(), WHITE = new THREE.Color(1, 1, 1); // per: material -> [static list, moving list]
    // hook(material, name, rig, object): another material (shared ones are merged, the colour of the source goes into the vertices), null = not drawn
    const use = (m0, key) => { const k = this.hookObj ? m0.uuid + this.hookObj(key) : m0; let r = res.get(k); if (!r) { const h = this.hook ? this.hook(m0, m0.name || 'mat', this, key) : m0, mat = h === null ? null : h || m0; r = { mat, tint: mat && mat !== m0 && m0.color && !m0.color.equals(WHITE) ? m0.color.toArray() : null }; res.set(k, r); } return r; };
    const add = (o, part, box, key = '') => { const { mat, tint } = use(o.material, key);
      const g = o.geometry, M = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld), b = new THREE.Box3(), P = g.attributes.position; for (let i = 0; i < P.count; i++) b.expandByPoint(_v.fromBufferAttribute(P, i).applyMatrix4(M)); box?.union(b);
      if (key && this.keepRe?.test(key)) this.kept.push({ key, g, M, box: b, mat: mat || o.material, tint }); if (!mat) return;
      if (!per.has(mat)) per.set(mat, [[], []]); per.get(mat)[part ? 1 : 0].push({ g, M, tint, id: part ? part.i + 1 : 0 });
    };
    m.traverse((o) => { if (!o.isMesh) return; for (let q = o; q && q !== m; q = q.parent) if (q.parent === anim) return; add(o, null, null); });
    for (const node of anim?.children || []) {
      const ud = node.userData || {}, key = `${ud.inst}|${ud.obj}`; if (drop?.test(key)) continue;
      const recs = (ud.fg || []).filter((a) => MOVE.has(a.t) || a.t === 'select' || a.t === 'textranslate' || a.t === 'texrotate' || ((a.t === 'knob' || a.t === 'slider') && a.a) || (a.t === 'material' && a.em)).map((a) => this._compile(a.t === 'knob' ? { ...a, t: 'rotate' } : a.t === 'slider' ? { ...a, t: 'translate' } : a));
      const acts = (ud.fg || []).filter((a) => a.act?.length); let back = 0;
      for (const r of recs) if (r.t === 'material') { const p = r.a.emp || ''; r.night = /lighting|panel-norm|instruments?-norm|brightness-norm/i.test(p) || !p && !r.cond; if (r.night) { back = 1; r.names = []; } else if (p) { r.names.push(norm(p)); r.f = () => { const v = this.val(p); return v === true ? 1 : v; }; } }
      const live = recs.filter((r) => r.names.some((n) => !!this._prop(n).f)), sig = JSON.stringify(recs.map((r) => [r.a.t, r.a.p, r.a.f, r.a.o, r.a.c, r.a.a, r.a.interp, r.a.cond, r.a.expr, r.a.em, r.a.emp, r.a.tc, r.a.step, r.a.min, r.a.max, r.a.scroll])) + back;
      for (const r of recs) for (const n of r.names) this._prop(n);
      const mine = this.own?.(key); let P = byRec.get(sig + (mine ? '#' + mine : '')); const always = !mine && (!recs.length || (!live.length && !recs.some((r) => r.t !== 'material')));
      if (!P && !always) { P = { i: this.parts.length, recs, M: new THREE.Matrix4(), vis: true, dirty: true, lamp: 0, back, uv: recs.some((r) => r.t === 'textranslate' || r.t === 'texrotate') }; this.parts.push(P); byRec.set(sig + (mine ? '#' + mine : ''), P); for (const n of new Set(recs.flatMap((r) => r.names))) this._prop(n).users.push(P); }
      let o = this.objs.get(key); if (!o) this.objs.set(key, (o = { key, inst: ud.inst, obj: ud.obj, part: P || null, box: new THREE.Box3(), acts: [], fg: [] })); o.acts.push(...acts); o.fg.push(...(ud.fg || []));
      node.traverse((q) => { if (q.isMesh) add(q, P || null, o.box, key); });
    }
    const n = this.parts.length + 1; let s = Math.max(4, Math.ceil(Math.sqrt(n * 4) / 4) * 4); // bone table as three.js reads it: 4 texels a matrix, square
    this.B = new Float32Array(s * s * 4); this.T = new Float32Array(n * 12); new THREE.Matrix4().toArray(this.B, 0); for (let i = 0; i < n; i++) { this.T[i * 12] = 1; this.T[i * 12 + 3] = 1; }
    const dt = (a, w, h) => { const t = new THREE.DataTexture(a, w, h, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; return t; };
    this.partTex = this.u.uFg.value = dt(this.T, n * 3, 1);
    const sk = (this.sk = new THREE.Skeleton([])); sk.boneMatrices = this.B; sk.boneTexture = dt(this.B, s, s); sk.update = () => {};
    this.live = [...this.props.values()].filter((p) => p.f); this.spinning = this.parts.filter((P) => P.recs.some((r) => r.t === 'spin'));
    for (const p of this.live) p.v = p.f(); this.update(0);

    for (const [mat, [stat, mov]] of per) {
      const name = mat.name || 'mat'; this.mats.set(this.mats.has(name) ? name + '#' + this.mats.size : name, mat);
      if (mat.map) { mat.map.wrapS = mat.map.wrapT = THREE.RepeatWrapping; mat.map.needsUpdate = true; } if (mat.isMeshStandardMaterial || mat.isMeshBasicMaterial) this._patch(mat);
      if (stat.length) this._mesh(stat, mat, name, false); if (mov.length) this._mesh(mov, mat, name, true);
    }
  }

  _mesh(list, mat, name, moving) {
    let nv = 0, ni = 0; const has = (k) => list.some((x) => x.g.attributes[k] || (k === 'color' && x.tint)); for (const { g } of list) { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
    const pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3), uv = has('uv') ? new Float32Array(nv * 2) : null, col = has('color') ? new Uint16Array(nv * 4).fill(65535) : null, lit = has('_lit') ? new Uint8Array(nv * 4) : null, id = moving ? new Uint16Array(nv * 4) : null, w = moving ? new Uint8Array(nv * 4) : null, idx = new (nv > 65535 ? Uint32Array : Uint16Array)(ni), N = new THREE.Matrix3(); let v0 = 0, i0 = 0;
    for (const { g, M, tint, id: k } of list) {
      const A = g.attributes, n = A.position.count; N.getNormalMatrix(M);
      for (let i = 0; i < n; i++) {
        const o = v0 + i; _v.fromBufferAttribute(A.position, i).applyMatrix4(M).toArray(pos, o * 3); if (A.normal) _v.fromBufferAttribute(A.normal, i).applyMatrix3(N).normalize().toArray(nrm, o * 3);
        if (uv && A.uv) { uv[o * 2] = A.uv.getX(i); uv[o * 2 + 1] = A.uv.getY(i); } if (col && (A.color || tint)) for (let c = 0; c < 3; c++) col[o * 4 + c] = Math.round(65535 * Math.min(1, (A.color ? A.color.getComponent(i, c) : 1) * (tint ? tint[c] : 1)));
        if (lit && A._lit) for (let c = 0; c < 4; c++) lit[o * 4 + c] = Math.round(255 * A._lit.getComponent(i, c)); if (id) { id[o * 4] = k; w[o * 4] = 255; }
      }
      if (g.index) for (let i = 0; i < g.index.count; i++) idx[i0++] = v0 + g.index.getX(i); else for (let i = 0; i < n; i++) idx[i0++] = v0 + i; v0 += n;
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3)); if (uv) g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); if (col) { g.setAttribute('color', new THREE.BufferAttribute(col, 4, true)); mat.vertexColors = true; }
    if (lit) g.setAttribute('_lit', new THREE.BufferAttribute(lit, 4, true)); g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeBoundingSphere(); let me;
    if (moving) {
      g.setAttribute('skinIndex', new THREE.BufferAttribute(id, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(w, 4, true)); me = new THREE.SkinnedMesh(g, mat); me.bindMode = THREE.DetachedBindMode; me.bind(this.sk, new THREE.Matrix4());
      me.boundingSphere = g.boundingSphere.clone(); me.boundingSphere.radius *= 1.5; me.boundingBox = new THREE.Box3().setFromCenterAndSize(me.boundingSphere.center, new THREE.Vector3().setScalar(me.boundingSphere.radius * 2)); me.frustumCulled = false;
    } else me = new THREE.Mesh(g, mat);
    me.name = `${this.name}:${name}${moving ? ':m' : ''}`; me.userData.noLOD = true; me.raycast = () => {}; const solid = !mat.transparent; me.castShadow = this.shadows && solid; me.receiveShadow = solid; if (mat.userData.order) me.renderOrder = mat.userData.order;
    this.group.add(me); this.meshes.push(me); return me;
  }

  // picture shift of drums, lamps that are lit, lettering lit from behind (uFgGlow x userData.back, or the part's own flag; userData.glowMask:
  // the letters are marked in the alpha of the picture, tools/gltf/jets/kit.mjs)
  _patch(mat) {
    if (mat.userData.fgrig) return; mat.userData.fgrig = true; const prev = mat.onBeforeCompile, base = prev === THREE.Material.prototype.onBeforeCompile ? null : prev, k0 = base ? mat.customProgramCacheKey.bind(mat) : () => '', u = this.u, back = (mat.userData.back ?? 0).toFixed(2), lo = (mat.userData.glowFrom ?? 0.1).toFixed(3), hi = (mat.userData.glowTo ?? 0.4).toFixed(3), basic = mat.isMeshBasicMaterial, mask = mat.userData.glowMask ? 1 : 0;
    mat.onBeforeCompile = (sh, r) => {
      base?.call(mat, sh, r); Object.assign(sh.uniforms, u);
      sh.vertexShader = '#ifdef USE_SKINNING\nuniform highp sampler2D uFg;\n#endif\nvarying vec3 vFg;\n' + sh.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
  vFg = vec3(0.0, ${back}, 0.0);
  #ifdef USE_SKINNING
  { int fi = int(skinIndex.x) * 3; vec4 fa = texelFetch(uFg, ivec2(fi, 0), 0), fb = texelFetch(uFg, ivec2(fi + 1, 0), 0), fc = texelFetch(uFg, ivec2(fi + 2, 0), 0); vFg = vec3(fc.x, max(vFg.y, fb.z), fb.w);
    #ifdef USE_MAP
    vMapUv = vec2(dot(fa.xy, vMapUv), dot(fa.zw, vMapUv)) + fb.xy;
    #endif
    #ifdef USE_EMISSIVEMAP
    vEmissiveMapUv = vec2(dot(fa.xy, vEmissiveMapUv), dot(fa.zw, vEmissiveMapUv)) + fb.xy;
    #endif
  }
  #endif`);
      sh.fragmentShader = 'varying vec3 vFg;\nuniform vec3 uFgGlow; uniform float uFgLamp;\n' + (basic ? sh.fragmentShader : sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  { vec3 fd = diffuseColor.rgb; float fl = dot(fd, vec3(0.2126, 0.7152, 0.0722)); totalEmissiveRadiance += (fd * 0.35 + 0.05) * vFg.z + fd * (vFg.x * uFgLamp) + ${mask ? 'uFgGlow * (vFg.y * clamp(2.12 - 2.2 * sampledDiffuseColor.a, 0.0, 1.0))' : `uFgGlow * fd * (vFg.y * smoothstep(${lo}, ${hi}, fl))`}; }`));
    };
    mat.customProgramCacheKey = () => k0() + '|fgrig' + back + lo + hi + (mask ? 'm' : ''); mat.needsUpdate = true;
  }
}
