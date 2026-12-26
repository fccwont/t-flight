// SR-71A front-cockpit instruments imported from FlightGear (FGAddon "Lockheed-SR71", Models/Interior/Panel —
// Emmanuel Baranger "helijah", GPL-2.0-or-later; converted by tools/gltf/ac2glb.mjs -> assets/models/sr71_pit.glb).
// The exterior Sketchfab model is helijah's own export of the same aircraft, so the FG frame lines up 1:1:
//   pit frame (converter) X = FG y, Y = FG z, Z = FG x   ->   body = pit + (0, 0.9, -5.25)  (FS.SR71.modelToBody)
// Only the instruments are taken (textured dials with their FG needles, drums, flags, attitude balls, gear lights
// and lever, mag compass, trim / spike indicators); the tub, panel shell and seat stay the helijah meshes of the
// exterior (identical geometry, already dressed by sr71cockpit.js).
// Every FG animation (rotate / translate / textranslate / select; the overlay scales are baked by the converter) is
// evaluated each frame from a property getter fed by our sim (SR71Cockpit._fgGet).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { batchStatic } from './lod.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { evalExpr, evalCond, interp, propsOf, norm } from '../aircraft/concorde/fgProps.js';

const URL_PIT = new URL('../../assets/models/sr71_pit.glb', import.meta.url).href;
export const SR71_PIT_OFFSET = [0, 0.9, -5.25];
export const SR71_PIT_LICENSE = 'SR-71 cockpit instruments: FlightGear FGAddon "Lockheed-SR71" by Emmanuel Baranger (helijah), GPL-2.0-or-later — https://sourceforge.net/p/flightgear/fgaddon/HEAD/tree/trunk/Aircraft/Lockheed-SR71/';
const DEG = Math.PI / 180;
const MOVE = new Set(['rotate', 'translate', 'spin']);
const _m = new THREE.Matrix4(), _t = new THREE.Matrix4(), _q = new THREE.Quaternion(), _a = new THREE.Vector3();

export class SR71FGPit {
  // drop: "inst|object" regex left out; inject: { "inst|object": (localBox(inst, obj)) => [extra FG animation records] }
  // other FG imports (C172) reuse this loader: url / offset / name of the glb, knob = FG "knob" animations also turn
  // the object (FG semantics), dialMat(material) -> bool picks the night-lit dial materials, dialGlow = their colour
  constructor({ parent, get, world, drop = null, inject = null, url = URL_PIT, offset = SR71_PIT_OFFSET, name = 'sr71-fg-instruments', knob = false, dialMat = null, dialGlow = [0.5, 0.07, 0.04], envIntensity = 0.35, castShadow = false, prep = null, decoder = null }) {
    Object.assign(this, { parent, get, world, drop, inject, url, offset, name, knob, dialMat, dialGlow, envIntensity, castShadow, prep, decoder });
    this.live = [];
    this.picks = [];
    this.dialMats = new Set();
  }

  async load() {
    const loader = new GLTFLoader(); if (this.decoder) loader.setMeshoptDecoder(this.decoder);
    const gltf = await loader.loadAsync(this.url);
    const m = (this.model = gltf.scene);
    m.name = this.name;
    m.position.set(...this.offset);
    this.parent.add(m);
    // prep(model): the importer's own edits before the batching (C-17: screen faces taken out, sticks cut)
    this.prep?.(m);
    const anim = m.getObjectByName('animated') || m;
    // our own animations on FG parts the FG model leaves static (the spike gauge needle...)
    const localBox = (inst, obj) => {
      const b = new THREE.Box3();
      for (const n of anim.children) if (n.userData?.inst === inst && n.userData?.obj === obj) n.traverse((o) => { if (o.isMesh) { o.geometry.computeBoundingBox(); b.union(o.geometry.boundingBox); } });
      return b;
    };
    if (this.inject) for (const node of anim.children) {
      const ud = node.userData || {}, f = this.inject[`${ud.inst}|${ud.obj}`];
      if (f) ud.fg = [...(ud.fg || []), ...f(localBox)];
    }
    // the static part of the import is only the instrument bodies (the tub / panel / seat were left out)
    for (const node of [...anim.children]) {
      const ud = node.userData || {};
      if (this.drop?.test(`${ud.inst}|${ud.obj}`)) { anim.remove(node); continue; }
      const fg = ud.fg || [];
      const recs = fg.filter((a) => MOVE.has(a.t) || (this.knob && (a.t === 'knob' || a.t === 'slider') && a.a) || a.t === 'select' || a.t === 'textranslate' || a.t === 'texrotate')
        .map((a) => this._compile(a.t === 'knob' ? { ...a, t: 'rotate' } : a.t === 'slider' ? { ...a, t: 'translate' } : a));
      for (const a of fg) if (a.t === 'pick' || a.t === 'knob') this.picks.push({ node, inst: ud.inst, obj: ud.obj, a });
      const isLive = recs.some((r) => r.live);
      // pivot chain: first FG animation = innermost
      const chain = recs.filter((r) => MOVE.has(r.a.t)).map((r) => { const g = new THREE.Group(); g.matrixAutoUpdate = false; return { g, r }; });
      const inner = chain[0]?.g || new THREE.Group();
      anim.remove(node);
      inner.add(node);
      let top = inner;
      for (const c of chain.slice(1)) { c.g.add(top); top = c.g; }
      anim.add(top);
      const L = { inst: ud.inst, obj: ud.obj, node, root: top, chain, recs, tex: null, spin: 0 };
      if (recs.some((r) => r.a.t === 'textranslate' || r.a.t === 'texrotate')) this._texClone(L);
      this._apply(L, 0);
      if (isLive) this.live.push(L);
    }
    // materials: FG "vitre" glass -> faint additive glass; dial faces get a red backlight at night (emissive = map)
    m.traverse((o) => {
      if (!o.isMesh) return;
      const mt = o.material;
      if (/glass/i.test(mt.name) || (mt.transparent && mt.opacity < 0.5 && !mt.map)) {
        o.material = this.glass ||= new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.06, metalness: 0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
        o.renderOrder = 4;
        o.castShadow = false;
        return;
      }
      mt.envMapIntensity = this.envIntensity;
      this.world?.setupMaterial?.(mt);
      if (mt.map && !mt.userData.night && (!this.dialMat || this.dialMat(mt))) {
        mt.userData.night = true;
        mt.emissiveMap = mt.map;
        mt.emissive = new THREE.Color(0, 0, 0);
        // only the white markings / needles glow (lit from behind like the real red-lit dials), not the grey
        // bezels, the ADI ball or the gear knob
        const prev = mt.onBeforeCompile, prevKey = mt.customProgramCacheKey?.bind(mt);
        mt.onBeforeCompile = (sh, r) => {
          prev?.call(mt, sh, r);
          sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', `#ifdef USE_EMISSIVEMAP
            vec4 emC = texture2D( emissiveMap, vEmissiveMapUv );
            totalEmissiveRadiance *= emC.rgb * smoothstep( 0.42, 0.8, dot( emC.rgb, vec3( 0.299, 0.587, 0.114 ) ) );
          #endif`);
        };
        mt.customProgramCacheKey = () => (prevKey ? prevKey() : '') + '|sr71dial';
        mt.needsUpdate = true;
        this.dialMats.add(mt);
      }
      o.receiveShadow = true;
      o.castShadow = this.castShadow; // SR-71: small parts on the panel face: shadows only from the big furniture
    });
    // per-object boxes (parent frame) for hit zones, before the static batching drops the names
    m.updateMatrixWorld(true);
    this.boxes = [];
    const inv = new THREE.Matrix4().copy(this.parent.matrixWorld).invert();
    anim.traverse((o) => {
      const ud = o.userData || {};
      if (ud.inst == null) return;
      const b = new THREE.Box3().setFromObject(o);
      if (!b.isEmpty()) this.boxes.push({ inst: ud.inst, obj: ud.obj, b: b.applyMatrix4(inv) });
    });
    // everything that never moves: merged per material
    try { batchStatic(m, new Set(this.live.map((l) => l.root))); } catch (e) { console.warn('SR-71 FG pit batching skipped', e); }
    // moving parts (needles, balls, flags...) -> one BatchedMesh per material, one instance per FG pivot chain
    try { this._batchLive(anim); } catch (e) { console.warn('SR-71 FG live batching skipped', e); }
    let n = 0;
    m.traverse((o) => { if ((o.isMesh || o.isBatchedMesh) && o.visible) n++; });
    this.stats = { live: this.live.length, meshes: n, picks: this.picks.length };
    return this;
  }

  // body-frame bounding box of an FG object (for hit zones): inst / obj regexes
  box(inst, obj) {
    const b = new THREE.Box3();
    for (const x of this.boxes) if (inst.test(x.inst) && obj.test(x.obj)) b.union(x.b);
    return b;
  }

  find(inst, obj) { return this.live.find((L) => inst.test(L.inst) && obj.test(L.obj)) || null; }

  hide(re) {
    for (const o of [...this.model.getObjectByName('animated')?.children || []]) {
      let hit = false;
      o.traverse((k) => { const ud = k.userData || {}; if (ud.inst && re.test(ud.inst + '|' + ud.obj)) hit = true; });
      if (hit) { o.visible = false; this.live = this.live.filter((L) => L.root !== o); }
    }
  }

  _batchLive(anim) {
    anim.updateMatrixWorld(true);
    const per = new Map();
    for (const L of this.live) {
      if (L.tex) continue;
      const inner = L.chain[0]?.g || L.node.parent;
      const inv = new THREE.Matrix4().copy(inner.matrixWorld).invert();
      const mine = new Map();
      L.node.traverse((o) => {
        if (!o.isMesh || !o.visible) return;
        const g = o.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
        for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color', '_lit'].includes(k)) g.deleteAttribute(k);
        (mine.get(o.material) || mine.set(o.material, []).get(o.material)).push(g);
      });
      if (!mine.size) continue;
      const parts = [];
      for (const [mat, geos] of mine) {
        let g = geos.length > 1 ? mergeGeometries(geos, false) : geos[0];
        if (!g) continue;
        if (!g.index) { const n = g.attributes.position.count, idx = new (n > 65535 ? Uint32Array : Uint16Array)(n); for (let i = 0; i < n; i++) idx[i] = i; g.setIndex(new THREE.BufferAttribute(idx, 1)); }
        parts.push({ mat, g });
      }
      inner.remove(L.node);
      L.parts = parts;
      for (const p of parts) (per.get(p.mat) || per.set(p.mat, []).get(p.mat)).push({ L, p });
    }
    this.batches = [];
    for (const [mat, list] of per) {
      // every geometry in a batch needs the same attribute set
      const keys = new Set(Object.keys(list[0].p.g.attributes));
      if (list.some(({ p }) => Object.keys(p.g.attributes).length !== keys.size || Object.keys(p.g.attributes).some((k) => !keys.has(k)))) {
        for (const { p } of list) for (const k of Object.keys(p.g.attributes)) if (!list.every(({ p: q }) => q.g.attributes[k])) p.g.deleteAttribute(k);
      }
      let nv = 0, ni = 0;
      for (const { p } of list) { nv += p.g.attributes.position.count; ni += p.g.index.count; }
      const bm = new THREE.BatchedMesh(list.length, nv, ni, mat);
      bm.name = 'sr71-fg-live';
      bm.frustumCulled = false;
      bm.receiveShadow = true;
      if (mat.transparent) bm.renderOrder = 4;
      for (const { L, p } of list) { const id = bm.addInstance(bm.addGeometry(p.g)); (L.bi ??= []).push({ bm, id }); }
      anim.add(bm);
      this.batches.push(bm);
    }
    for (const L of this.live) { delete L.parts; this._sync(L); }
  }

  _sync(L) {
    if (!L.bi) return;
    _m.identity();
    for (let i = L.chain.length - 1; i >= 0; i--) _m.multiply(L.chain[i].g.matrix);
    for (const { bm, id } of L.bi) { bm.setMatrixAt(id, _m); bm.setVisibleAt(id, L.root.visible); }
  }

  update(dt, night) {
    for (const L of this.live) { this._apply(L, dt); this._sync(L); }
    const k = night || 0;
    if (k !== this._night) {
      this._night = k;
      for (const mt of this.dialMats) mt.emissive.setRGB(this.dialGlow[0] * k, this.dialGlow[1] * k, this.dialGlow[2] * k);
    }
  }

  // ------------------------------------------------------------------------------------------- FG animations
  _compile(a) {
    const G = this.get;
    const deps = [];
    if (a.p) deps.push(norm(a.p));
    propsOf(a.expr, deps);
    propsOf(a.cond, deps);
    const v = a.expr ? () => evalExpr(a.expr, G) : a.p ? () => G(a.p) : () => 0;
    const r = { a, live: deps.length > 0 && !deps.every((d) => /^constants\//.test(d)), v, cond: a.cond ? () => evalCond(a.cond, G) : null };
    if (a.c) r.c = new THREE.Vector3(...a.c);
    if (a.a && a.t !== 'textranslate') r.ax = new THREE.Vector3(...a.a).normalize();
    return r;
  }

  _val(r) {
    const a = r.a;
    let v = r.v();
    if (a.interp) v = interp(a.interp, v);
    else v = v * (a.f ?? 1) + (a.o ?? 0);
    if (a.min != null) v = Math.max(a.min, v);
    if (a.max != null) v = Math.min(a.max, v);
    return v;
  }

  _texVal(r) {
    const a = r.a;
    let v = r.v();
    if (a.interp) v = interp(a.interp, v);
    // number drums as FlightGear counts them: whole steps, rolling over within the last 'scroll' units of the property; then (value + offset) x factor
    if (a.step) {
      const s = a.step, b = Math.floor(v / s + 1e-9) * s, left = b + s - v;
      v = b + (a.scroll && left < a.scroll ? ((a.scroll - left) / a.scroll) * s : 0);
    }
    if (a.interp) return v;
    v = (v + (a.o ?? 0)) * (a.f ?? 1);
    if (a.min != null) v = Math.max(a.min, v);
    if (a.max != null) v = Math.min(a.max, v);
    return v;
  }

  _apply(L, dt) {
    let vis = true;
    for (const r of L.recs) if (r.a.t === 'select' && r.cond && !r.cond()) vis = false;
    L.root.visible = vis;
    if (!vis) return;
    for (const { g, r } of L.chain) {
      const a = r.a;
      if (a.t === 'rotate' || a.t === 'spin') {
        let ang;
        if (a.t === 'spin') { L.spin = (L.spin + r.v() * (a.f ?? 1) * 6 * dt) % 360; ang = L.spin; }
        else ang = this._val(r);
        if (r.cond && !r.cond()) ang = a.o ?? 0;
        const c = r.c || _a.set(0, 0, 0);
        _q.setFromAxisAngle(r.ax || new THREE.Vector3(0, 0, 1), ang * DEG);
        g.matrix.makeTranslation(c.x, c.y, c.z).multiply(_m.makeRotationFromQuaternion(_q)).multiply(_t.makeTranslation(-c.x, -c.y, -c.z));
      } else if (a.t === 'translate') {
        let d = this._val(r);
        if (r.cond && !r.cond()) d = a.o ?? 0;
        const ax = r.ax || _a.set(0, 0, 1);
        g.matrix.makeTranslation(ax.x * d, ax.y * d, ax.z * d);
      }
      g.matrixWorldNeedsUpdate = true;
    }
    if (L.tex) {
      let u = 0, w = 0;
      for (const r of L.recs) {
        if (r.a.t !== 'textranslate' || (r.cond && !r.cond())) continue;
        const d = this._texVal(r), ax = r.a.a || [0, 1];
        u += ax[0] * d; w += ax[1] * d;
      }
      for (const t of L.tex) t.offset.set(u, -w); // FG v runs up the texture, glTF v down
      // FG texrotate (Kollsman windows...): about its texture-space centre; v flipped -> the turn flips too
      for (const r of L.recs) {
        if (r.a.t !== 'texrotate' || !r.a.tc || (r.cond && !r.cond())) continue; // (older glbs: no texture centre)
        const ang = this._val(r) * DEG * (r.a.az ?? 1);
        for (const t of L.tex) { t.center.set(r.a.tc[0], 1 - r.a.tc[1]); t.rotation = ang; }
      }
    }
  }

  _texClone(L) {
    L.tex = [];
    const cache = new Map();
    L.node.traverse((o) => {
      if (!o.isMesh || !o.material.map) return;
      let m = cache.get(o.material);
      if (!m) {
        m = o.material.clone();
        m.map = o.material.map.clone();
        m.map.wrapS = m.map.wrapT = THREE.RepeatWrapping;
        m.map.needsUpdate = true;
        cache.set(o.material, m);
        L.tex.push(m.map);
      }
      o.material = m;
    });
    if (!L.tex.length) L.tex = null;
  }
}
