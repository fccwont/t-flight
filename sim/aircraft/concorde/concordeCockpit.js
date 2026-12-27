// Concorde flight deck: the FlightGear Concorde 3D cockpit (GPL, FlightGear Concorde authors; converted from AC3D +
// FG model XML by tools/gltf/ac2glb.mjs -> assets/models/concorde_pit.glb), placed in the body frame of
// ConcordeAircraft. Pit frame (converter): X = FG y (right), Y = FG z (up), Z = FG x (aft), metres, concorde.ac origin.
//   body = PIT.s * pit + (PIT.ox, PIT.oy, PIT.oz)      (FG real-size model: s = 1)
// Fit: the FG windscreen (Front_1, Z -24.16..-23.55, Y 1.22..1.68) sits in the exterior model's windscreen
// (body z -28.76..-28.25, y 0.48..1.05); the pilot eye is ~0.75 m behind the main panel like the real aircraft.
//
// Instruments are driven generically: every FG animation of the import (node.userData.fg: rotate / translate /
// textranslate / spin / select) is evaluated from FGProps (fgProps.js maps FG properties to our readouts). Objects
// whose animations only read properties we don't feed are posed once and batched with the static deck.
// Same interface as the 737 cockpit: load(progress), update(dt, r, inside), pointer(type, ray, e), guide(prefix),
// setVisible(v). Hit zones come from the FG <pick> animations (hover labels = FG action names); stage 3 binds them.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { batchStatic } from '../../f22/lod.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FGProps, evalExpr, evalCond, interp, propsOf, norm } from './fgProps.js';
import { ConcordeLook } from './concordeLook.js';
import { ConcordePanels } from './concordePanels.js';
import { ConcordeDeck } from './concordeDeck.js';
import { dressDeck } from './concordeParts.js';

const PIT_URL = new URL('../../../assets/models/concorde_pit.glb', import.meta.url).href;
export const PIT = { s: 1, ox: 0, oy: -0.685, oz: -4.65 };
// seats in the pit frame (FG captain seat 23.109 m aft of the concorde.ac origin, y -0.446): eye where the FG crew
// figures' heads are (~0.8 m above the cushion)
export const PIT_EYE = { captain: [-0.446, 1.55, -22.98], fo: [0.458, 1.55, -22.98], engineer: [0.0, 1.5, -21.79] };
const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const GAUGE = /ASI|Altimeter|Horizon|HSI|Mach Meter|VSI|N1|N2|EGT|Fuel Flow|Nozzle|Compass$|Radio Altimeter|Chronometer|AoA|Cabin|KIAS|TCAS|Sideslip|Fuel Remaining|COG/;
const HIDE = /human|^Tablet$|Steward|Observer 2/i; // FG crew figures, the add-on EFB tablet
const MOVE = new Set(['rotate', 'translate', 'textranslate', 'spin', 'select', 'scale']);
const _m = new THREE.Matrix4(), _t = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3();

export const pitToBody = (p) => new THREE.Vector3(p[0] * PIT.s + PIT.ox, p[1] * PIT.s + PIT.oy, p[2] * PIT.s + PIT.oz);

export class ConcordeCockpit {
  constructor({ ac, sys, fm, world, renderer }) {
    Object.assign(this, { ac, sys, fm, world, renderer });
    this.group = new THREE.Group();
    this.group.name = 'concorde-pit';
    this.hits = [];
    this.inside = false;
    this.live = [];
    this.panelLight = 0;
    this.props = new FGProps({ ac, fm, sys, world, cockpit: this });
    // the systems behind the deck (FG property read / write bindings, 4 engines, fuel / CG, AFCS ...)
    this.deck = new ConcordeDeck({ ac, sys, fm, props: this.props, cockpit: this });
    this.props.ctx.deck = this.deck;
    this.stats = {};
  }

  async load(progress = () => {}) {
    progress(0.05, 'Concorde kokpiti yükleniyor…');
    const gltf = await new GLTFLoader().loadAsync(PIT_URL, (e) => e.total && progress(0.05 + (0.75 * e.loaded) / e.total, 'Concorde kokpiti yükleniyor…'));
    const m = (this.model = gltf.scene);
    m.scale.setScalar(PIT.s);
    m.position.set(PIT.ox, PIT.oy, PIT.oz);
    this.panels = m.userData?.panels || [];
    this.group.add(m);
    this.ac.root.add(this.group);
    progress(0.85, 'Göstergeler bağlanıyor…');
    this.look = new ConcordeLook({ world: this.world, renderer: this.renderer });
    this.look.restyle(m);
    this.dressed = dressDeck(m, { world: this.world, look: this.look });
    // the FG shell leaves the footwells open (the exterior hull closed them): a floor pan under the pedals / columns
    {
      const g = new THREE.PlaneGeometry(2.0, 1.5);
      g.rotateX(-Math.PI / 2);
      g.translate(0, 0.25, -23.35);
      const mat = new THREE.MeshStandardMaterial({ color: 0x2f3337, roughness: 0.92, metalness: 0 });
      mat.userData.noWorld = true;
      this.world?.setupMaterial?.(mat);
      const floor = new THREE.Mesh(g, mat);
      floor.name = 'footwell-floor';
      floor.receiveShadow = true;
      m.add(floor);
      // and the forward footwell wall behind the pedals (the white exterior nose skin showed through the pedal grilles)
      // (the exterior nose skin crosses the footwell just behind the pedal grilles: the wall sits right behind them)
      const wg = new THREE.PlaneGeometry(2.0, 0.62);
      wg.rotateX(-0.1); // leaning aft at the bottom like the nose skin
      wg.translate(0, 0.53, -23.872);
      const wall = new THREE.Mesh(wg, mat);
      wall.name = 'footwell-wall';
      wall.receiveShadow = true;
      m.add(wall);
    }
    // overhead MWS lamp lenses (FG textures are the lit legends): dark unless their warning is active
    const mwsKey = { 'concorde-red-ins': null, 'concorde-red-m-cg': 'red.cg', 'concorde-red-eng1': 'red.engine', 'concorde-amber-air': null, 'concorde-red-press': 'red.pressure', 'concorde-amber-elec': 'amber.electrical', 'concorde-amber-o-heat': null, 'concorde-red-doors': 'red.doors', 'concorde-red-mech-jam': null, 'concorde-blue-ice': 'ice', red_pastic: null };
    this.mwsMats = [];
    const seenM = new Set();
    m.traverse((o) => {
      const mt = o.material;
      if (!o.isMesh || !mt || seenM.has(mt) || !(mt.name in mwsKey)) return;
      seenM.add(mt);
      this.mwsMats.push({ m: mt, key: mwsKey[mt.name], base: mt.color.clone(), on: -1 });
      if (mt.emissive) mt.emissive.setRGB(0, 0, 0);
    });
    // plates behind the round TCAS / IVSI faces: black colour with full emission in the file, which made them white squares
    m.traverse((o) => { if (o.isMesh && o.material?.name === 'black') o.material.emissive?.setRGB(0, 0, 0); });
    // every property a control writes animates live (switch bats, knobs, levers)
    m.traverse((o) => { for (const a of o.userData?.fg || []) if (a.t === 'pick') for (const ac of a.act || []) for (const b of ac.b || []) if (b.p && b.cmd !== 'nasal') this.props.markLive(b.p); });
    for (const p of ['controls/flight/flaps', 'controls/gear/brake-pos-norm', 'controls/gear/gear-down', ...[0, 1, 2, 3].map((k) => `controls/engines/engine[${k}]/throttle-manual`)]) this.props.markLive(p);
    this._rig();
    this._screens();
    m.updateMatrixWorld(true);
    // everything that never moves: merged per material
    try { this.batch = batchStatic(m, new Set([...this.live.map((l) => l.root), ...this.batches])); } catch (e) { console.warn('Concorde pit batching skipped', e); }
    m.traverse((o) => {
      if (!o.isMesh) return;
      const mat = o.material;
      o.castShadow = !mat.transparent && mat.userData.role !== 'glass';
      o.receiveShadow = true;
    });
    this.look.glass(m.getObjectByName('animated') || m, this.discs);
    // FG 2D panels: the flight engineer station
    try {
      this.panels2d = await new ConcordePanels({ parent: m, props: this.props, world: this.world }).load(new THREE.Vector3(...PIT_EYE.engineer));
      this._panelHits(m);
    } catch (e) { console.warn('Concorde 2D panels unavailable', e); this.panels2d = null; }
    const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));
    this.highlight = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: 0x9fe3ff, transparent: true, opacity: 0.9, depthTest: false }));
    this.guideBox = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.9, depthTest: false }));
    for (const b of [this.highlight, this.guideBox]) { b.matrixAutoUpdate = false; b.visible = false; b.renderOrder = 10; this.group.add(b); }
    this.group.visible = false;
    progress(1, 'Concorde kokpiti hazır');
    return this;
  }

  setVisible(v) { this.group.visible = !!v; }

  // ------------------------------------------------------------------------------------------- FG animations
  _rig() {
    const anim = this.model.getObjectByName('animated') || this.model;
    const picks = new Map();
    let nHidden = 0;
    // objects with the same FG animation stack (needle parts, knob halves...) share one pivot chain + batch
    const groups = new Map();
    const gb = new Map(), bb = new THREE.Box3();
    this.model.updateMatrixWorld(true);
    const toPit = new THREE.Matrix4().copy(this.model.matrixWorld).invert();
    for (const node of [...anim.children]) {
      const ud = node.userData || {};
      if (HIDE.test(ud.inst || '')) { node.parent.remove(node); nHidden++; continue; }
      if (GAUGE.test(ud.inst || '') && !/flag|ff$|knob|button|switch|bug|pick/i.test(ud.obj || '')) {
        bb.setFromObject(node).applyMatrix4(toPit);
        (gb.get(ud.inst) || gb.set(ud.inst, new THREE.Box3()).get(ud.inst)).union(bb);
      }
      if (/Seat/.test(ud.inst || '')) node.traverse((o) => { const c = o.geometry?.attributes?.color; if (c) for (let i = 0; i < c.count; i++) c.setXYZ(i, c.getX(i) * 0.42, c.getY(i) * 0.47, c.getZ(i) * 0.45); });
      for (const a of ud.fg || []) if (a.t === 'pick') this._collectPick(picks, ud, node, a);
      const fg = (ud.fg || []).filter((a) => MOVE.has(a.t));
      const lamp = this._lampOf(ud);
      const key = ud.inst + '|' + JSON.stringify(fg) + (lamp ? '|' + lamp.key : '');
      let G = groups.get(key);
      if (!G) groups.set(key, (G = { fg, nodes: [], lamp }));
      G.nodes.push(node);
    }
    this._buildHits(picks);
    // gauge glass discs: dial plane tilted 10 deg back like the FG panel offsets
    const n = new THREE.Vector3(0, Math.sin(10 * DEG), Math.cos(10 * DEG));
    this.discs = [];
    for (const b of gb.values()) {
      const sz = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
      const r = Math.max(sz.x, sz.y) * 0.5;
      // main panel only, round dials whose moving parts span the face
      if (r < 0.025 || r > 0.06 || sz.x / Math.max(sz.y, 1e-3) < 0.6 || sz.x / Math.max(sz.y, 1e-3) > 1.6 || c.z > -23.3) continue;
      c.addScaledVector(n, sz.z * 0.5 + 0.004);
      this.discs.push({ c, r, n });
    }
    let nLive = 0, nStatic = 0;
    for (const G of groups.values()) {
      const recs = G.fg.map((a) => this._compile(a));
      const isLive = recs.some((r) => r.live) || !!G.lamp;
      // pivot chain: first FG animation = innermost
      const chain = recs.filter((r) => r.a.t !== 'select' && r.a.t !== 'textranslate').map((r) => {
        const g = new THREE.Group();
        g.matrixAutoUpdate = false;
        return { g, r };
      });
      const inner = chain[0]?.g || new THREE.Group();
      for (const n of G.nodes) { n.parent.remove(n); inner.add(n); }
      let top = inner;
      for (const c of chain.slice(1)) { c.g.add(top); top = c.g; }
      anim.add(top);
      const L = { nodes: G.nodes, inner, root: top, chain, recs, tex: null, spin: 0, lamp: G.lamp, lampOn: false };
      if (recs.some((r) => r.a.t === 'textranslate')) this._texClone(L);
      this._apply(L, 0);
      if (isLive) {
        this.live.push(L);
        nLive++;
        top.updateMatrixWorld(true);
        if (!L.tex) this._toBatch(L);
        else if (G.nodes.length > 1 || G.nodes[0].children.length > 1) { try { batchStatic(inner); } catch (e) { void e; } }
      } else {
        nStatic++;
        if (!top.visible) { anim.remove(top); continue; }
        if (L.tex) this._bakeUV(L);
      }
    }
    this._buildBatches(anim);
    this.stats = { live: nLive, posed: nStatic, hidden: nHidden, hits: this.hits.length, batches: this.batches.length };
  }

  // moving parts -> one THREE.BatchedMesh per material (one draw call each); every live group is an instance whose
  // matrix is its FG pivot chain
  _toBatch(L) {
    L.root.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(L.inner.matrixWorld).invert();
    const per = new Map();
    L.inner.traverse((o) => {
      if (!o.isMesh) return;
      const g = o.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
      (per.get(o.material) || per.set(o.material, []).get(o.material)).push(g);
    });
    for (const n of [...L.inner.children]) L.inner.remove(n);
    L.parts = [];
    for (const [mat, geos] of per) {
      const g = geos.length > 1 ? mergeGeometries(geos, false) : geos[0];
      if (!g) continue;
      L.parts.push({ mat, g });
      // annunciator / mode-button lamp: an additive copy of the lens that shows when the FG condition holds
      if (L.lamp) L.parts.push({ mat: this._lampMat(mat, L.lamp.em), g, lamp: true });
    }
    (this._toB ??= []).push(L);
  }

  // FG <material><emission> animation with a condition on a system state (not just the panel lighting) = a lamp
  _lampOf(ud) {
    // only coloured lamps (white emission = flood / screen lighting) whose condition reads states the sim feeds
    // (unfed FG properties would light half the overhead with their 0 defaults)
    const P0 = this.props;
    const sysProps = (c) => propsOf(c).filter((p) => !/^(controls\/lighting\/|systems\/electrical\/outputs\/|instrumentation\/generic\/)/.test(p));
    const a = (ud.fg || []).find((x) => x.t === 'material' && x.em && x.cond && Math.max(...x.em) >= 0.45 && Math.min(...x.em) < 0.45 && sysProps(x.cond).length && sysProps(x.cond).every((p) => /test/.test(p) || !!P0._find(norm(p))) && sysProps(x.cond).some((p) => !/test/.test(p)));
    if (!a) return null;
    // conversion losses: empty <not/> / <or/> (unresolved lamp-test aliases). AFCS buttons: not() = true; elsewhere
    // (gear lights, MWS lenses) the lost <or> is the "lamp armed" term = true and not() = false
    const gear = !/^Autopilot$/.test(ud.inst || '');
    const fix = (t) => {
      if (!t || typeof t !== 'object') return t;
      if (!t.k?.length && (t.t === 'not' || t.t === 'or')) return gear ? { t: t.t === 'or' ? 'and' : 'or', k: [] } : t.t === 'not' ? { t: 'and', k: [] } : t;
      return { ...t, k: t.k?.map(fix) };
    };
    const cond = fix(a.cond);
    const P = this.props;
    for (const p of propsOf(cond)) P.markLive(p);
    return { key: JSON.stringify(a.cond) + a.em.join(','), em: a.em, fn: () => evalCond(cond, P.get) };
  }

  _lampMat(src, em) {
    this._lampMats ??= new Map();
    const k = (src.map?.uuid || src.uuid) + em.join(',');
    let m = this._lampMats.get(k);
    if (m) return m;
    const mx = Math.max(...em, 1e-3);
    const col = new THREE.Color(em[0] / mx, em[1] / mx, em[2] / mx);
    // amber / red / green lens light: bright core of the legend + a soft lift of the whole lens
    m = new THREE.MeshBasicMaterial({ map: src.map || null, color: col.multiplyScalar(src.map ? 1.6 : 0.8), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: false });
    m.userData.noWorld = true;
    m.userData.role = 'lamp';
    this._lampMats.set(k, m);
    return m;
  }

  _buildBatches(anim) {
    this.batches = [];
    const byMat = new Map();
    for (const L of this._toB || []) for (const p of L.parts) (byMat.get(p.mat) || byMat.set(p.mat, []).get(p.mat)).push({ L, p });
    for (const [mat, list] of byMat) {
      let nv = 0, ni = 0;
      for (const { p } of list) { nv += p.g.attributes.position.count; ni += p.g.index ? p.g.index.count : p.g.attributes.position.count; }
      const bm = new THREE.BatchedMesh(list.length, nv, ni, mat);
      bm.name = 'pit-live';
      bm.castShadow = !mat.transparent && mat.userData.role !== 'lamp';
      if (mat.userData.role === 'lamp') { bm.renderOrder = 3; bm.receiveShadow = false; }
      bm.receiveShadow = true;
      for (const { L, p } of list) {
        const id = bm.addInstance(bm.addGeometry(p.g));
        (L.inst ??= []).push({ bm, id, lamp: !!p.lamp });
      }
      anim.add(bm);
      this.batches.push(bm);
    }
    for (const L of this._toB || []) { delete L.parts; this._sync(L); }
  }

  // live group -> its batch instances (chain matrices from the outermost group down)
  _sync(L) {
    if (!L.inst) return;
    _m.identity();
    for (let i = L.chain.length - 1; i >= 0; i--) _m.multiply(L.chain[i].g.matrix);
    for (const { bm, id, lamp } of L.inst) { bm.setMatrixAt(id, _m); bm.setVisibleAt(id, L.root.visible && (!lamp || L.lampOn)); }
  }

  _compile(a) {
    const P = this.props;
    const deps = [];
    if (a.p) deps.push(norm(a.p));
    propsOf(a.expr, deps);
    propsOf(a.cond, deps);
    const val = a.expr ? () => evalExpr(a.expr, P.get) : a.p ? P.getter(a.p) : () => 0;
    const getV = a.p && !a.expr ? () => P.get(a.p) : val;
    const r = { a, deps, live: deps.some((d) => P.live(d)), v: getV, cond: a.cond ? () => evalCond(a.cond, P.get) : null };
    if (a.c) r.c = new THREE.Vector3(...a.c);
    if (a.a && a.t !== 'textranslate') r.ax = new THREE.Vector3(...a.a).normalize();
    return r;
  }

  // value with FG factor / offset / interpolation / clamp (rotate & translate)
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
    if (L.lamp) L.lampOn = !!this._r?.powered && L.lamp.fn();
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
        const c = r.c || _v.set(0, 0, 0);
        _q.setFromAxisAngle(r.ax || _v.set(0, 0, 1), ang * DEG);
        g.matrix.makeTranslation(c.x, c.y, c.z).multiply(_m.makeRotationFromQuaternion(_q)).multiply(_t.makeTranslation(-c.x, -c.y, -c.z));
      } else if (a.t === 'translate') {
        let d = this._val(r);
        if (r.cond && !r.cond()) d = a.o ?? 0;
        const ax = r.ax || _v.set(0, 0, 1);
        g.matrix.makeTranslation(ax.x * d, ax.y * d, ax.z * d);
      } else if (a.t === 'scale') {
        g.matrix.identity();
      }
      g.matrixWorldNeedsUpdate = true;
    }
    if (L.tex) {
      let u = 0, w = 0;
      for (const r of L.recs) {
        if (r.a.t !== 'textranslate') continue;
        const d = this._texVal(r), ax = r.a.a || [0, 1];
        u += ax[0] * d; w += ax[1] * d;
      }
      // FG v runs up the texture; glTF uv v runs down
      for (const t of L.tex) t.offset.set(u, -w);
    }
  }

  // own material + texture per textranslated object (drums, tapes)
  _texClone(L) {
    L.tex = [];
    const cache = new Map();
    for (const n of L.nodes) n.traverse((o) => {
      if (!o.isMesh || !o.material.map) return;
      let m = cache.get(o.material);
      if (!m) {
        m = o.material.clone();
        m.userData.src = o.material;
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

  // posed static drum: fold the texture offset into the UVs, back to the shared material
  _bakeUV(L) {
    for (const n of L.nodes) n.traverse((o) => {
      if (!o.isMesh || !o.material.map) return;
      const off = o.material.map.offset, uv = o.geometry.attributes.uv;
      if (uv && (off.x || off.y)) { for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) + off.x, uv.getY(i) + off.y); uv.needsUpdate = true; }
      if (o.material.userData.src) o.material = o.material.userData.src;
    });
  }

  // ------------------------------------------------------------------------------------------- hit zones
  _collectPick(picks, ud, node, a) {
    const name = a.act?.find((x) => x.name)?.name || '';
    const key = `${ud.inst}|${ud.obj}|${name}`; // per object (FG reuses action names)
    let p = picks.get(key);
    if (!p) picks.set(key, (p = { inst: ud.inst, name, objs: [], acts: a.act || [] }));
    p.objs.push(node);
  }

  _buildHits(picks) {
    const box = new THREE.Box3(), b2 = new THREE.Box3();
    this.model.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(this.group.matrixWorld).invert();
    for (const p of picks.values()) {
      box.makeEmpty();
      for (const o of p.objs) if (o.parent) { b2.setFromObject(o); box.union(b2); }
      if (box.isEmpty()) continue;
      box.applyMatrix4(inv);
      const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
      const s = [Math.max(size.x, 0.012), Math.max(size.y, 0.012), Math.max(size.z, 0.012)];
      if (Math.max(...s) > 0.6) continue;
      const me = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ visible: false }));
      me.position.copy(c);
      me.scale.set(...s);
      me.updateMatrix();
      me.userData.ctl = this._fgCtl(p);
      this.group.add(me);
      this.hits.push(me);
    }
  }

  // FG canvas displays (TCAS / IVSI) came through as plain white emissive squares: drawn here as a real
  // TCAS-style IVSI (black face, vertical-speed scale, needle, TA/RA arcs off), updated at ~8 Hz
  _screens() {
    this.screens = [];
    // the TCAS bezel face lost its alpha in the texture atlas (an opaque white square over the display): dropped
    for (const n of [...(this.model.getObjectByName('animated') || this.model).children]) {
      const ud = n.userData || {};
      if (/TCAS/.test(ud.inst || '') && ud.obj === 'FF') n.visible = false;
    }
    this.model.traverse((o) => { const ud = o.userData || {}; if (/TCAS/.test(ud.inst || '') && ud.obj === 'FF') o.traverse((k) => { k.visible = false; }); });
    // the TCAS / IVSI face (static, material concorde-tcas) rendered as a bright blank square: its FG face is a canvas
    const faces = [];
    this.model.traverse((o) => { if (o.isMesh && /concorde-tcas/i.test(o.material?.name || o.material?.map?.name || '')) faces.push(o); });
    if (!faces.length) return;
    const cv = document.createElement('canvas');
    cv.width = cv.height = 256;
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: true });
    mat.userData.noWorld = true;
    for (const o of faces) {
      if (!o.geometry.attributes.uv) continue;
      o.material = mat;
    }
    this.screens.push({ cv, ctx: cv.getContext('2d'), tex, t: 1 });
  }

  _drawScreens(dt, r) {
    for (const s of this.screens || []) {
      if ((s.t += dt) < 0.12) continue;
      s.t = 0;
      const c = s.ctx, W = 256, R = 118;
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.fillStyle = '#0b0c0d';
      c.fillRect(0, 0, W, W);
      if (!r.powered) { s.tex.needsUpdate = true; continue; }
      c.translate(128, 128);
      // IVSI scale (x1000 fpm): 0 at 9 o'clock, +6 / -6 at ~ +-170 deg, non-linear like the real dial
      const ang = (v) => { const a = Math.sign(v) * Math.min(1, Math.sqrt(Math.min(Math.abs(v), 6000) / 6000)) * 170; return ((180 - a) * Math.PI) / 180; };
      c.strokeStyle = '#e8e8e8'; c.fillStyle = '#e8e8e8'; c.lineWidth = 3;
      c.font = 'bold 22px Arial'; c.textAlign = 'center'; c.textBaseline = 'middle';
      for (const v of [0, 500, 1000, 2000, 4000, 6000]) for (const sg of v ? [1, -1] : [1]) {
        const a = ang(v * sg), ca = Math.cos(a), sa = -Math.sin(a);
        c.beginPath(); c.moveTo(ca * (R - 16), sa * (R - 16)); c.lineTo(ca * R, sa * R); c.stroke();
        if (v && v !== 500) c.fillText(String(v / 1000), ca * (R - 34), sa * (R - 34));
      }
      c.font = '13px Arial'; c.fillText('VERT SPEED', 18, -28); c.fillText('1000 FPM', 18, 28);
      const a = ang(r.vsi || 0);
      c.strokeStyle = '#ffffff'; c.lineWidth = 6;
      c.beginPath(); c.moveTo(-Math.cos(a) * 18, Math.sin(a) * 18); c.lineTo(Math.cos(a) * (R - 8), -Math.sin(a) * (R - 8)); c.stroke();
      c.fillStyle = '#2a2c2e'; c.beginPath(); c.arc(0, 0, 12, 0, Math.PI * 2); c.fill();
      // own aircraft symbol (TCAS)
      c.strokeStyle = '#e8e8e8'; c.lineWidth = 2;
      c.beginPath(); c.moveTo(0, -12); c.lineTo(0, 12); c.moveTo(-9, -2); c.lineTo(9, -2); c.stroke();
      s.tex.needsUpdate = true;
    }
  }

  // engineer station 2D panels: one hit box per FG action rectangle (lying on the panel quad)
  _panelHits(m) {
    const zones = this.panels2d?.zones?.() || [];
    const mat = new THREE.MeshBasicMaterial({ visible: false }), geo = new THREE.BoxGeometry(1, 1, 1);
    const B = new THREE.Matrix4(), S = new THREE.Matrix4();
    for (const z of zones) {
      const me = new THREE.Mesh(geo, mat);
      B.makeBasis(z.u, z.v, z.n).setPosition(z.c.clone().add(m.position));
      S.makeScale(Math.max(z.w, 0.008), Math.max(z.h, 0.008), 0.012);
      me.matrixAutoUpdate = false;
      me.matrix.multiplyMatrices(B, S);
      me.matrix.decompose(me.position, me.quaternion, me.scale);
      const ctl = this._fgCtl({ inst: `Engineer ${z.panel}`, obj: z.name, name: z.acts.find((a) => a.name)?.name || z.name, acts: z.acts });
      const click = ctl.click;
      ctl.click = (pt, e) => { click(pt, e); this.panels2d.redraw(z.item); };
      const wheel = ctl.wheel;
      ctl.wheel = (d) => { wheel(d); this.panels2d.redraw(z.item); };
      me.userData.ctl = ctl;
      this.group.add(me);
      this.hits.push(me);
    }
    this.stats.panelHits = zones.length;
  }

  _click() { this.clicked = (this.clicked || 0) + 1; }

  // ------------------------------------------------------------------------------------------- FG actions
  // a 3D <pick> (or 2D panel action list) -> a cockpit control: left click = FG button 0, Shift+click = button 1,
  // wheel = buttons 3 / 4 (falls back to 0 / 1); levers drag
  _fgCtl(p) {
    const obj = p.objs?.[0]?.userData?.obj || p.obj || '';
    const inst = p.inst || '';
    const acts = (p.acts || []).map((a) => ({ ...a, btn: +a.btn || 0 }));
    const name = p.name || acts.find((a) => a.name)?.name || obj;
    const ctl = { fg: p, acts, inst, obj, guide: this._guideOf(inst, obj, acts) };
    const first = acts.find((a) => a.btn === 0) || acts[0];
    const prop = first?.b?.find((b) => b.p && !/generic\/click/.test(b.p));
    const nice = this._niceName(inst, obj, name, prop);
    ctl.label = () => {
      const v = this._valueText(inst, obj, prop);
      return `${nice}${v ? ': ' + v : ''}`;
    };
    const AP_MODES = /^(HH|TH|VL|IN|GL|LA|AH|AA|VS|PH|IP|MP|CL|TU|IA|IH|MH)$/;
    const lever = inst === 'Throttle Cylinder' && /^Throttle\d$/.test(obj) ? 'thr' : inst === 'Nose Visor' ? 'nose' : inst === 'Trim Cylinder' ? 'trim' : null;
    ctl.click = (pt, e = {}) => {
      if (lever) { this._leverDown = { moved: 0, shift: !!e.shiftKey }; return; }
      if (inst === 'Autopilot' && AP_MODES.test(obj)) { this.deck.mode(obj); this._click(); return; }
      this._run(acts, e.shiftKey ? 1 : 0);
    };
    ctl.up = () => { if (lever && this._leverDown && !this._leverDown.moved) this._run(acts, this._leverDown.shift ? 1 : 0); this._leverDown = null; };
    // thrust levers: drag one lever = that engine; Shift + drag or the wheel = all four together (ganged)
    const eng = lever === 'thr' ? +obj.slice(-1) - 1 : -1;
    const gang = (v) => { this.deck.at(false); this.deck.setAllLevers(clamp(v, 0, 1)); };
    ctl.wheel = (d) => {
      if (lever === 'thr') return gang((this.sys.state.engine?.throttle || 0) + d * 0.05);
      if (lever === 'nose') return this.deck.nasal(`controls.flapsDown(${d > 0 ? -1 : 1})`);
      this._run(acts, d > 0 ? 3 : 4, true);
    };
    if (lever) {
      ctl.cursor = 'ns-resize';
      ctl.drag = (dy) => {
        if (this._leverDown) this._leverDown.moved += Math.abs(dy);
        if (lever === 'thr') {
          if (this._leverDown?.shift) gang((this.sys.state.engine?.throttle || 0) - dy * 0.05);
          else this.props.set(`controls/engines/engine[${eng}]/throttle-manual`, clamp(this.deck.lever(eng) - dy * 0.05, 0, 1));
        }
        else if (lever === 'nose') this.deck.nasal(`controls.flapsDown(${dy > 0 ? 1 : -1})`);
        else this._run(acts, dy < 0 ? 0 : 1);
      };
    }
    return ctl;
  }

  // checklist guide ids for the main controls
  _guideOf(inst, obj, acts) {
    const p = acts.flatMap((a) => a.b || []).map((b) => b.p || '').join(' ');
    const m = (re) => p.match(re);
    let k;
    if (inst === 'Throttle Cylinder' && (k = /^Throttle(\d)$/.exec(obj))) return k[1] === '1' ? 'Thrust levers' : `Throttle ${k[1]}`;
    if (inst === 'Throttle Cylinder' && (k = /^ReheatSelector(\d)$/.exec(obj))) return `Reheat ${k[1]}`;
    if (inst === 'Nose Visor' && obj === 'LeverKnob') return 'Nose lever';
    if (inst === 'Landing Gear' && obj === 'GearStick') return 'Gear lever';
    if (inst === 'Brake Cylinder') return 'Parking brake';
    if (inst === 'Trim Cylinder' && obj === 'PitchTrimWheel') return 'Elevator trim';
    if (inst === 'Autopilot' && /^(AP1|AT1|FD1|HH|AH|AA|VL|GL|LA|IA|IH|MH|VS|MP|CL)$/.test(obj)) return 'AFCS ' + obj;
    if (inst === 'Autopilot' && obj === 'AltSelect') return 'Altitude select';
    if (inst === 'Autopilot' && obj === 'HDG1Select') return 'Heading select';
    if (inst === 'Autopilot' && obj === 'SpeedSelect') return 'Speed select';
    if (inst === 'Captain Altimeter' && obj === 'Adjust') return 'Altimeter setting';
    if ((k = m(/controls\/engines\/engine\[(\d)\]\/hp-valve/))) return `HP valve ${+k[1] + 1}`;
    if (m(/controls\/lighting\/external\/main-landing\[0\]\/on/)) return 'Landing lights';
    if (m(/controls\/lighting\/external\/main-landing\[0\]\/extend/)) return 'Landing light extend';
    if (m(/controls\/lighting\/external\/landing-taxi\[0\]\/on/)) return 'Taxi light';
    if (m(/controls\/lighting\/strobe/)) return 'Strobe';
    if (m(/controls\/lighting\/nav-lights/)) return 'Nav lights';
    if (m(/controls\/anti-ice\/mast\/heater\[0\]/)) return 'Pitot heat';
    if (m(/controls\/anti-ice\/windshield\/de-ice\[0\]/)) return 'Windshield anti-ice';
    if (m(/controls\/anti-ice\/engine\[0\]\/inlet-vane/)) return 'Engine anti-ice';
    if (m(/systems\/mws\/red\/engine\[0\]/)) return 'MWS';
    if ((k = m(/controls\/electric\/dc\/master-bat\[(\d)\]/))) return `Battery${+k[1] ? ' 2' : ''}`;
    if ((k = m(/controls\/engines\/engine\[(\d)\]\/csd(?!-)/))) return `CSD ${+k[1] + 1}`;
    if ((k = m(/controls\/engines\/engine\[(\d)\]\/starter/))) return `Engine start ${+k[1] + 1}`;
    if ((k = m(/controls\/fuel\/tank\[(\d)\]\/pump\[0\]/)) && +k[1] < 4) return `Fuel pump ${+k[1] + 1}`;
    if ((k = m(/controls\/fuel\/tank\[(\d)\]\/lp-valve(?!-)/)) && +k[1] < 4) return `LP valve ${+k[1] + 1}`;
    if (m(/controls\/fuel\/tank\[8\]\/pump-on/)) return 'Trim pumps 9';
    if (m(/controls\/fuel\/tank\[9\]\/pump-on/)) return 'Trim pumps 10';
    if (m(/controls\/fuel\/tank\[10\]\/pump-on/)) return 'Trim pumps 11';
    if (m(/controls\/fuel\/tank\[10\]\/inlet-main/)) return 'Tank 11 inlet';
    if (m(/controls\/fuel\/tank\[8\]\/inlet-main/)) return 'Tank 9 inlet';
    if (m(/controls\/electric\/ac\/ground/)) return 'Ground power';
    if ((k = m(/controls\/engines\/engine\[(\d)\]\/intake-auto/))) return `Intake auto ${+k[1] + 1}`;
    if ((k = m(/controls\/hydraulic\/ground\/pump\[0\]/))) return 'Hydraulic ground pump';
    if (inst === 'VHF 1' && obj === 'Selector') return 'VHF 1';
    if (inst === 'VHF 1' && obj === 'TransferSwitch') return 'VHF 1 transfer';
    return undefined;
  }

  _niceName(inst, obj, name, prop) {
    const P = prop?.p || '';
    let k;
    if (inst === 'Throttle Cylinder' && (k = /^Throttle(\d)$/.exec(obj))) return `Thrust lever ${k[1]}`;
    if (inst === 'Throttle Cylinder' && (k = /^ReheatSelector(\d)$/.exec(obj))) return `Reheat ${k[1]}`;
    if (inst === 'Nose Visor') return 'Nose / visor lever';
    if (inst === 'Landing Gear') return 'Landing gear lever';
    if (inst === 'Brake Cylinder') return 'Parking brake';
    if ((k = /engine\[(\d)\]\/hp-valve/.exec(P))) return `HP valve ${+k[1] + 1}`;
    if ((k = /engine\[(\d)\]\/autoignition/.exec(P))) return `Ignition ${+k[1] + 1}`;
    if ((k = /engine\[(\d)\]\/autothrottle/.exec(P))) return `Autothrottle ${+k[1] + 1}`;
    if ((k = /engine\[(\d)\]\/inlet-vane/.exec(P))) return `Engine anti-ice ${+k[1] + 1}`;
    if ((k = /throttles\/throttle\[(\d)\]\/master/.exec(P))) return `Throttle master ${+k[1] + 1}`;
    if ((k = /dc\/master-bat\[(\d)\]/.exec(P))) return `Battery ${+k[1] + 1} (${inst})`;
    if ((k = /engines\/engine\[(\d)\]\/csd$/.exec(P))) return `CSD ${+k[1] + 1} (generator drive)`;
    if ((k = /engines\/engine\[(\d)\]\/starter/.exec(P))) return `Engine ${+k[1] + 1} START`;
    if ((k = /fuel\/tank\[(\d+)\]\/(pump(?:-on)?|lp-valve|inlet-main|inlet-override|inlet-auto|inlet-off|trans-valve|cross-feed-valve|aft-trim)(?:\[(\d)\])?$/.exec(P))) return `Tank ${+k[1] + 1} ${k[2]}${k[3] != null ? ' ' + (+k[3] + 1) : ''}`;
    if ((k = /systems\/mws\/(red|amber)\/(\w+)(?:\[(\d)\])?/.exec(P))) return `MWS ${k[2].toUpperCase()}${k[3] != null ? ' ' + (+k[3] + 1) : ''} (${k[1] === 'red' ? 'warning' : 'caution'})`;
    if ((k = /main-landing\[(\d)\]\/(on|extend)/.exec(P))) return `${+k[1] ? 'Right' : 'Left'} landing light ${k[2] === 'on' ? 'ON' : 'extend'}`;
    if ((k = /landing-taxi\[(\d)\]\/(on|extend)/.exec(P))) return `${+k[1] ? 'Right' : 'Left'} taxi light${k[2] === 'extend' ? ' extend' : ''}`;
    if ((k = /taxi-turn\[(\d)\]/.exec(P))) return `${+k[1] ? 'Right' : 'Left'} runway turn-off light`;
    if (/lighting\/strobe/.test(P)) return 'Anti-collision / strobe lights';
    if (/lighting\/nav-lights/.test(P)) return 'Navigation lights';
    if ((k = /anti-ice\/(\w+)\/(?:de-ice|heater|demist)\[(\d)\]/.exec(P))) return `${k[1]} ${/heater/.test(P) ? 'heater' : /demist/.test(P) ? 'demist' : 'de-ice'} ${+k[2] + 1}`;
    const nm = name && !/^(Left|Right) landing light|^toggle throttle 1$|^HP valve$|^Toggle climb$|^Toggle electrical$|^Cancel$|^Up$|^Dwn$/.test(name) ? name : obj;
    return `${nm}${inst && !/^(interior|shell)$/.test(inst) ? ` (${inst})` : ''}`;
  }

  _valueText(inst, obj, prop) {
    const P = this.props, st = this.sys.state || {};
    if (inst === 'Throttle Cylinder' && /^Throttle\d$/.test(obj)) return `%${Math.round(this.deck.lever(+obj.slice(-1) - 1) * 100)} (sürükle: bu motor · Shift+sürükle / tekerlek: dördü)`;
    if (inst === 'Nose Visor') {
      const N = this.fm.spec.flapNotches, f = this.fm.controls.flaps || 0;
      const i = N.reduce((b, n, k) => (Math.abs(n - f) < Math.abs(N[b] - f) ? k : b), 0);
      return `${this.fm.spec.flapNames?.[i] ?? ''} (tık: aşağı · Shift+tık: yukarı)`;
    }
    if (inst === 'Landing Gear') return st.gear?.handle || '';
    if (inst === 'Brake Cylinder') return this.fm.controls.parkingBrake ? 'SET' : 'OFF';
    if (!prop?.p) return '';
    const v = P.get(prop.p);
    if (prop.cmd === 'property-toggle' || prop.cmd === 'property-assign') return typeof v === 'string' ? v : truthy(v) ? 'ON' : 'OFF';
    if (prop.cmd === 'property-adjust' || prop.cmd === 'property-cycle') return typeof v === 'number' ? (Math.abs(v) >= 100 || Number.isInteger(v) ? String(Math.round(v * 100) / 100) : v.toFixed(2)) : String(v ?? '');
    return '';
  }

  // run the FG action for a mouse button (first action of that button whose condition holds)
  _run(acts, btn, wheel = false) {
    const P = this.props;
    const ok = (a) => !a.cond || evalCond(a.cond, P.get);
    // an action only writing un-modelled no-op properties (ESS/MAIN split...) is skipped for a useful one
    const useful = (a) => (a.b || []).some((b) => b.cmd === 'nasal' || (b.p && !/generic\/click/.test(b.p) && !P.rwOf(b.p)?.e[3]?.noop));
    const order = btn === 3 ? [3, 0] : btn === 4 ? [4, 1] : [btn];
    let a = null;
    for (const b of order) { a = acts.find((x) => x.btn === b && ok(x) && useful(x)); if (a) break; }
    if (!a && !wheel) a = acts.find((x) => ok(x) && useful(x)) || acts.find((x) => x.btn === btn && useful(x)) || acts.find(useful);
    if (!a) return false;
    this._exec(a.b || []);
    this._click();
    return true;
  }

  _exec(binds) {
    const P = this.props, sys = this.sys;
    const comStby = binds.some((b) => /comm\[\d\]\/frequencies\/standby-mhz/.test(b.p || ''));
    for (const b of binds) {
      const p = b.p;
      if (b.cond && !evalCond(b.cond, P.get)) continue;
      if (p && /generic\/click/.test(p)) continue;
      try {
        switch (b.cmd) {
          case 'property-toggle': if (p) P.set(p, !truthy(P.get(p))); break;
          case 'property-assign': {
            if (!p) break;
            const v = parseV(b.v);
            P.set(p, v);
            // momentary push buttons / test switches (FG resets them on mouse-up): spring back
            if (v === true && !P.rwOf(p)) setTimeout(() => P.set(p, false), 350);
            break;
          }
          case 'property-adjust': {
            if (!p || (comStby && /comm\[\d\]\/frequencies\/selected-mhz/.test(p))) break; // VHF knobs tune the standby
            const rw = P.rwOf(p);
            let v = (+P.get(p) || 0) + (+b.step || 0);
            if (b.wrap && b.min != null && b.max != null) { const span = b.max - b.min; v = b.min + ((((v - b.min) % span) + span) % span); }
            else if (!rw?.e[3]?.free) { if (b.min != null) v = Math.max(b.min, v); if (b.max != null) v = Math.min(b.max, v); }
            if (/radials\/selected-deg|heading-select|heading-true-select/.test(p)) v = ((v % 360) + 360) % 360;
            P.set(p, Math.round(v * 1000) / 1000);
            break;
          }
          case 'property-cycle': {
            if (!p) break;
            const list = b.vs || (b.v != null ? [b.v] : []);
            if (!list.length) break;
            const i = list.findIndex((x) => String(x) === String(P.get(p)));
            P.set(p, parseV(list[(i + 1) % list.length]));
            break;
          }
          case 'property-swap': {
            const c = /comm\[(\d)\]\/frequencies/.exec(p || ''), n = /nav\[(\d)\]\/frequencies/.exec(p || '');
            if (c) sys.press(`com${+c[1] + 1}.swap`);
            else if (n) sys.press(`${+n[1] === 2 ? 'nav2' : 'nav1'}.swap`);
            else if (b.p2?.length === 2) { const x = P.get(b.p2[0]); P.set(b.p2[0], P.get(b.p2[1])); P.set(b.p2[1], x); }
            break;
          }
          case 'nasal': this.deck.nasal(b.script || ''); break;
          default: break;
        }
      } catch (e) { console.warn('Concorde binding', b, e); }
    }
  }

  // ------------------------------------------------------------------------------------------- frame
  update(dt, r, inside) {
    this.inside = inside;
    this._r = r;
    if (!r || !this.model) return;
    this.props.update(r);
    this.deck.update(dt, r);
    if (!inside) return;
    // the deck animates once per rendered frame (sim sub-steps / ?warp call update several times per frame)
    const now = performance.now();
    if (now - (this._animT || 0) < 4) return;
    this._animT = now;
    // night: panel flood + integral lighting with power
    this._nightK = (this._nightK ?? 0) + ((this.world?.isNight ? 1 : 0) - (this._nightK ?? 0)) * Math.min(1, dt * 0.5 + (this._nightK == null ? 1 : 0));
    this.panelLight = r.powered ? this._nightK : 0;
    this.look?.night(this._nightK, !!r.powered);
    for (const L of this.live) { this._apply(L, dt); this._sync(L); }
    this.panels2d?.update(dt, this.panelLight);
    this._drawScreens(dt, r);
    // MWS lenses: lit (with the lamp test) when their warning is active, otherwise dark plastic
    const W = this.deck.mws, test = !!this.props.vals.get('controls/lighting/crew/overhead/test');
    for (const x of this.mwsMats || []) {
      let on = false;
      if (r.powered) {
        if (test) on = true;
        else if (x.key === 'ice') on = !!r.pitotIce && r.pitotIce > 0.3;
        else if (x.key) { const [c, k] = x.key.split('.'); on = Object.keys(W[c] || {}).some((q) => q.startsWith(k) && W[c][q]); }
      }
      if (on === x.on) continue;
      x.on = on;
      x.m.color.copy(x.base).multiplyScalar(on ? 1 : 0.22);
      if (x.m.emissive) x.m.emissive.copy(x.base).multiplyScalar(on ? 0.7 : 0);
    }
  }

  // ------------------------------------------------------------------------------------------- pointer
  _pick(ray) {
    const h = ray.intersectObjects(this.hits, false)[0];
    if (!h) return null;
    return { mesh: h.object, ctl: h.object.userData.ctl, local: h.object.worldToLocal(h.point.clone()) };
  }

  pointer(type, raycaster, e = {}) {
    const none = { consumed: false, cursor: '', label: '' };
    if (!this.inside || !this.hits.length) return none;
    const lbl = (ctl) => (typeof ctl.label === 'function' ? ctl.label() : ctl.label || '');
    const res = (ctl) => ({ consumed: true, cursor: ctl.cursor || 'pointer', label: lbl(ctl) });
    if (type === 'move') {
      if (this.drag) {
        const dy = (e.clientY ?? 0) - this.drag.y;
        this.drag.y = e.clientY ?? 0;
        if (this.drag.ctl.drag) { this.drag.acc += dy; const st = Math.trunc(this.drag.acc / 8); if (st) { this.drag.ctl.drag(st); this.drag.acc = 0; } }
        return res(this.drag.ctl);
      }
      const h = this._pick(raycaster);
      this._box(this.highlight, h?.mesh);
      return h ? res(h.ctl) : none;
    }
    if (type === 'down') {
      const h = this._pick(raycaster);
      if (!h) return none;
      h.ctl.click?.({ x: h.local.x, y: h.local.y }, e);
      this.drag = { ctl: h.ctl, y: e.clientY ?? 0, acc: 0 };
      return res(h.ctl);
    }
    if (type === 'up') {
      const ctl = this.drag?.ctl;
      ctl?.up?.();
      this.drag = null;
      return ctl ? res(ctl) : none;
    }
    if (type === 'wheel') {
      const h = this._pick(raycaster);
      if (!h) return none;
      const d = e.deltaY || e.deltaX || 0;
      if (d) h.ctl.wheel?.(d < 0 ? 1 : -1, e);
      return res(h.ctl);
    }
    return none;
  }

  _box(box, mesh, k = 1.15) {
    if (!mesh) { box.visible = false; return; }
    box.visible = true;
    box.matrix.copy(mesh.matrix).multiply(new THREE.Matrix4().makeScale(k, k, k));
  }

  guide(prefix) {
    if (!this.guideBox) return null;
    if (!prefix || !this.inside) { this.guideBox.visible = false; return null; }
    const m = this.hits.find((h) => {
      const c = h.userData.ctl;
      return c.guide === prefix || (typeof c.label === 'function' ? c.label() : c.label || '').startsWith(prefix);
    });
    if (!m) { this.guideBox.visible = false; return null; }
    const t = performance.now() / 160;
    this._box(this.guideBox, m, 1.3 + 0.2 * Math.sin(t));
    this.guideBox.material.opacity = 0.65 + 0.35 * Math.sin(t);
    return new THREE.Vector3().setFromMatrixPosition(m.matrix).applyMatrix4(this.group.matrixWorld);
  }
}
function truthy(v) { return v === true || v === 'true' || (typeof v === 'number' && v !== 0) || v === '1'; }
function parseV(v) {
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (v != null && v !== '' && !isNaN(+v)) return +v;
  return v;
}
