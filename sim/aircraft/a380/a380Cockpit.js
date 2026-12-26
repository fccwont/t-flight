// Airbus A380-800 flight deck: the FlightGear A380-omega deck (GPL-2.0, github.com/LincolnWorks-FlightGear/A380-omega,
// Models/FlightDeck) converted by tools/gltf/pack_a380pit.mjs -> assets/models/a380_pit.glb.
// Pit frame = the exterior's frame (pit = (FG y, FG z, FG x), the FG flight-deck offsets of A380.xml baked by the
// converter): body = pit + (0, -CGZ, -CGX). The A380 flight deck sits on the main-deck level, between the two
// passenger decks (eye FG x -19.53, z -1.60).
//
// Cockpit logic: the 777 / 747 machinery (B779Cockpit -> B737FgCockpit -> B737Cockpit: FCU targets on the shared
// autopilot, A/T law, autobrake, speedbrake arming; Concorde FG machinery for the animation groups: pushbutton
// legends, guards, knobs, sidesticks, pedals, thrust levers, flap / speedbrake / parking brake levers) with the
// Airbus systems / FG pick bindings of a380Deck.js (FCU push / pull, A/THR with thrust-lever detents, ECAM control
// panel, overhead: batteries, APU, 4 generators, fuel, hydraulics, bleed / packs, anti-ice, lights).
// Live canvases (a380Displays.js) on the FG display faces: 2 PFD, 2 ND, EWD, SD, 2 MFD (KCCU), ISIS; FCU windows.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { batchStatic } from '../../f22/lod.js';
import { B779Cockpit } from '../b779/b779Cockpit.js';
import { a380Lists } from '../../ui/checklist.js';
import { A380Look } from './a380Look.js';
import { A380Displays } from './a380Displays.js';
import { A380Deck } from './a380Deck.js';

const PIT_URL = new URL('../../../assets/models/a380_pit.glb', import.meta.url).href;
export const A380PIT_CREDITS = '3D flight deck (GPL-2.0): Airbus A380 FlightGear cockpit (A380-omega) — N. Muraleedharan, Tapaninen, Toryx and the A380-omega authors, https://github.com/LincolnWorks-FlightGear/A380-omega';
export const EYE = { captain: [-0.54, -1.58, -19.5], fo: [0.54, -1.58, -19.5] }; // pit frame (FG view 0, 3 cm forward)
const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export class A380Cockpit extends B779Cockpit {
  constructor(opts) {
    super(opts);
    this.group.name = 'a380-pit';
    this.sdPage = 'eng';
    this.mfdPage = 'fpln';
    this.ndMode = [2, 2];
    this.ndRange = [40, 40];
    this.mcp.spd = 160;
    this.toFlaps = 2;
  }

  async load(progress = () => {}) {
    progress(0.05, 'A380 kokpiti yükleniyor…');
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const gltf = await loader.loadAsync(PIT_URL, (e) => e.total && progress(0.05 + (0.7 * e.loaded) / e.total, 'A380 kokpiti yükleniyor…'));
    const ac = this.ac;
    this.PIT = { ox: 0, oy: -ac.CGZ, oz: -ac.CGX };
    const m = (this.model = gltf.scene);
    // meshopt-quantised positions / normals -> float (the batching bakes matrices into the vertices)
    m.traverse((o) => {
      const g = o.geometry;
      if (!g) return;
      for (const k of ['position', 'normal']) {
        const a = g.attributes[k];
        if (!a || (!a.isInterleavedBufferAttribute && a.array instanceof Float32Array && !a.normalized)) continue;
        const f = new Float32Array(a.count * a.itemSize);
        for (let i = 0; i < a.count; i++) { f[i * a.itemSize] = a.getX(i); f[i * a.itemSize + 1] = a.getY(i); if (a.itemSize > 2) f[i * a.itemSize + 2] = a.getZ(i); }
        g.setAttribute(k, new THREE.BufferAttribute(f, a.itemSize));
      }
    });
    m.position.set(this.PIT.ox, this.PIT.oy, this.PIT.oz);
    this.group.add(m);
    ac.root.add(this.group);
    const e = this.toBody(EYE.captain), f = this.toBody(EYE.fo);
    ac.eye.set(...e);
    if (ac.seats) { ac.seats[0].eye.set(...e); ac.seats[1].eye.set(...f); }
    progress(0.8, 'Göstergeler bağlanıyor…');
    this.look = new A380Look({ world: this.world });
    this.look.restyle(m);
    this.deck = new A380Deck(this);
    this.deck.feed();
    this.group.updateMatrixWorld(true);
    const anim = m.getObjectByName('animated') || m;
    const inv = new THREE.Matrix4().copy(this.group.matrixWorld).invert();
    this.fgNodes = [...anim.children].filter((n) => n.userData?.inst);
    this.fgBoxes = new Map();
    this.fgMats = new Map();
    for (const n of this.fgNodes) {
      const b = new THREE.Box3().setFromObject(n).applyMatrix4(inv);
      if (!b.isEmpty()) this.fgBoxes.set(n, b);
      n.traverse((o) => { if (o.isMesh) this.fgMats.set(o, new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)); });
    }
    this._skinPatch();
    // crew seats (FG seat art reads as striped fabric): dark charcoal like the real deck
    this.look.seats(this.fgNodes.filter((n) => n.userData.inst === 'flightdeck' && /^Cube\.(009|010|011|012|022|023|412|413|415|416|417|418|421|424|425|426|427)$/.test(n.userData.obj)));
    this.keep = [];
    this.deck.bind();
    this._unblock();
    this._rig();
    m.updateMatrixWorld(true);
    this._displays();
    try { this.batch = batchStatic(m, new Set([...this.live.map((l) => l.root), ...this.batches, ...(this.keep || [])])); } catch (err) { console.warn('A380 pit batching skipped', err); }
    m.traverse((o) => {
      if (!o.isMesh) return;
      const role = o.material?.userData?.role;
      o.castShadow = !o.material.transparent && role !== 'glass' && role !== 'lamp';
      o.receiveShadow = true;
    });
    this.look.floodLights(this.group, (x, y, z) => this.at3(x, y, z));
    const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));
    this.highlight = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: 0x9fe3ff, transparent: true, opacity: 0.9, depthTest: false }));
    this.guideBox = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.9, depthTest: false }));
    for (const b of [this.highlight, this.guideBox]) { b.matrixAutoUpdate = false; b.visible = false; b.renderOrder = 10; this.group.add(b); }
    const st = this.sys.state;
    this.mcp.hdg = st.ap?.hdgBug ?? 0;
    this.mcp.alt = st.ap?.altTarget ?? 10000;
    this.deck.setAb(0);
    this.group.visible = false;
    progress(1, 'A380 kokpiti hazır');
    return this;
  }

  // the exterior skin around the flight deck, seen from inside (back faces, lining colour): closes any slit between
  // the FG deck shell and the windscreen frame (the exterior is single-sided)
  _skinPatch() {
    const M = this.ac.model;
    if (!M) return;
    M.updateMatrixWorld(true);
    this.group.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(this.group.matrixWorld).invert();
    const box = new THREE.Box3(this.at3(-2.5, -3.0, -21.6), this.at3(2.5, -0.5, -17.6));
    const out = [], a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), mm = new THREE.Matrix4(), ctr = new THREE.Vector3(), bb = new THREE.Box3();
    M.traverse((o) => {
      if (!o.isMesh || o.isSkinnedMesh || !o.material?.visible || o.material.transparent) return;
      const g = o.geometry, p = g.attributes.position, idx = g.index;
      mm.multiplyMatrices(inv, o.matrixWorld);
      if (!g.boundingBox) g.computeBoundingBox();
      bb.copy(g.boundingBox).applyMatrix4(mm);
      if (!bb.intersectsBox(box)) return;
      const n = idx ? idx.count : p.count;
      for (let i = 0; i < n; i += 3) {
        a.fromBufferAttribute(p, idx ? idx.getX(i) : i).applyMatrix4(mm);
        b.fromBufferAttribute(p, idx ? idx.getX(i + 1) : i + 1).applyMatrix4(mm);
        c.fromBufferAttribute(p, idx ? idx.getX(i + 2) : i + 2).applyMatrix4(mm);
        ctr.copy(a).add(b).add(c).multiplyScalar(1 / 3);
        if (box.containsPoint(ctr)) out.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
      }
    });
    if (!out.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
    g.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ name: 'a380:skin-in', color: 0x8e9196, roughness: 0.92, metalness: 0, side: THREE.BackSide, emissive: 0x161718 });
    this.look?.bounce?.push(mat);
    this.world?.setupMaterial?.(mat);
    const me = new THREE.Mesh(g, mat);
    me.name = 'a380-skin-inside';
    me.receiveShadow = true;
    this.group.add(me);
    this.skinTris = out.length / 9;
  }

  // a display face from the FG screen object's triangles: the plane facing the pilots
  _faceOf(inst, obj, name, px, { inset = 0.003, lift = 0.0025 } = {}) {
    const objs = [].concat(obj), nodes = this.fgNodes.filter((k) => k.userData.inst === inst && objs.includes(k.userData.obj));
    if (!nodes.length) return null;
    // triangles with their (unflipped) normals: the face looking at the pilots (n.z > 0.5); single-sided quads wound
    // the other way: the n.z < -0.5 ones
    const tris = [];
    const a = new THREE.Vector3(), bb = new THREE.Vector3(), cc = new THREE.Vector3();
    for (const n of nodes) n.traverse((o) => {
      if (!o.isMesh) return;
      const g = o.geometry, pos = g.attributes.position, idx = g.index, mm = this.fgMats.get(o);
      const cnt = idx ? idx.count : pos.count;
      for (let i = 0; i < cnt; i += 3) {
        a.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(mm);
        bb.fromBufferAttribute(pos, idx ? idx.getX(i + 1) : i + 1).applyMatrix4(mm);
        cc.fromBufferAttribute(pos, idx ? idx.getX(i + 2) : i + 2).applyMatrix4(mm);
        const t = bb.clone().sub(a).cross(cc.clone().sub(a));
        const l = t.length();
        if (l < 1e-10) continue;
        tris.push({ p: [a.clone(), bb.clone(), cc.clone()], t, nz: t.z / l });
      }
    });
    let sel = tris.filter((x) => x.nz > 0.5);
    if (!sel.length) sel = tris.filter((x) => x.nz < -0.5).map((x) => ({ ...x, t: x.t.clone().negate() }));
    if (!sel.length) return null;
    const nrm = new THREE.Vector3(), b = new THREE.Box3();
    for (const x of sel) { nrm.add(x.t); for (const p of x.p) b.expandByPoint(p); }
    nrm.normalize();
    const s = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
    const tilt = -Math.atan2(nrm.y, nrm.z);
    c.addScaledVector(nrm, lift);
    return [name, c.toArray(), [s.x - inset * 2, Math.hypot(s.y, s.z) - inset * 2], tilt, px];
  }

  // a fixed face (pit frame box) for parts without their own screen object
  _boxFace(name, x0, x1, y0, y1, z, tilt, px) {
    const c = this.at3((x0 + x1) / 2, (y0 + y1) / 2, z);
    return [name, c.toArray(), [x1 - x0, (y1 - y0) / Math.cos(tilt)], tilt, px];
  }

  _displays() {
    const S = (inst, obj, name, px, o) => this._faceOf(inst, obj, name, px, o);
    const F = [
      S('panel', 'Cube.237', 'pfdL', 384), S('panel', ['nd.l', 'vsd.l'], 'ndL', 384), S('panel', 'ewd', 'ewd', 384), S('panel', ['nd.r', 'vsd.r'], 'ndR', 384), S('panel', 'Cube.233', 'pfdR', 384),
      S('pedestal', 'sd', 'sd', 384), S('pedestal', 'mfd.l', 'mfdL', 384), S('pedestal', 'mfd.r', 'mfdR', 384),
      S('panel', 'Plane.013', 'isis', 192, { inset: 0.001, lift: 0.0015 }), S('panel', 'Plane.014', 'clock', 128, { inset: 0.001, lift: 0.0015 }),
    ].filter(Boolean);
    // FCU LCD windows (SPD / HDG / ALT / V/S above the knobs; the FCU face is vertical at FG-pit z -20.24)
    for (const [n, x0, x1] of [['fcuSpd', -0.112, -0.068], ['fcuHdg', -0.054, -0.016], ['fcuAlt', 0.034, 0.086], ['fcuVs', 0.088, 0.128]]) F.push(this._boxFace(n, x0, x1, -1.8015, -1.7885, -20.2365, 0, 192));
    this.displays = new A380Displays({ parent: this.group, world: this.world, fm: this.fm, sys: this.sys, ctl: this, layout: { screens: F, mcp: false } });
    this.look.glass(this.group, Object.fromEntries(Object.entries(this.displays.screens).filter(([k]) => !k.startsWith('fcu'))));
  }

  duOn(n) { return n.startsWith('fcu') ? !!this._r?.powered && (this.deck?.bat() ?? true) : this.deck?.duOn(n) ?? true; }
  hudOn() { return false; }
  thrRefMode() { return this.deck?.thrLimit() ?? 'CL'; }
  thrRef() { const l = this.deck?.thrLimit(); return l === 'TOGA' ? 100 : l === 'FLX' || l === 'MCT' ? 96 : 92; }
  fmaA() { return this.deck?.fma(); }
  abName() { return this.deck?.abName(); }

  // electronic checklist (MFD C/L page): the first incomplete A380 checklist, items evaluated live
  ecl() {
    if (!this._ecl) { try { this._ecl = a380Lists(this.fm.spec.vSpeeds || {}); } catch (e) { this._ecl = []; } }
    const ctx = { s: this.sys.state, r: this._r || {}, fm: this.fm, sys: this.sys, mem: {} };
    for (const l of this._ecl) {
      const items = l.items.map((it) => { let ok = false; try { ok = !!it[2](ctx); } catch (e) { void e; } return [it[0], it[1], ok]; });
      if (items.some((i) => !i[2])) return { name: l.name, items };
    }
    const l = this._ecl[this._ecl.length - 1];
    return l ? { name: l.name, items: l.items.map((it) => [it[0], it[1], true]) } : null;
  }

  update(dt, r, inside) {
    super.update(dt, r, inside); // deck.update, FG props, A/T law, displays
    if (r && this.deck && this.model) this.deck.post(); // Airbus thrust levers / A/THR -> thrust command
    if (!inside || !this.model) return;
    this.panelLight = r?.powered ? clamp((this._nightK ?? 0) * 0.9, 0, 1) : 0;
    void DEG;
  }
}
