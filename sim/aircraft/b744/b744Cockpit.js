// Boeing 747-400 flight deck: the FlightGear 747-400 deck (GPL-2.0, github.com/Gijsrooy/747-400, Models/Cockpit)
// converted by tools/gltf/pack_b744pit.mjs -> assets/models/b744_pit.glb.
// Pit frame = the exterior's frame (pit = (FG y, FG z, FG x), the FG cockpit offsets kept by the converter):
//   body = pit + (0, -CGZ, -CGX)  (real size: the FG deck sits on the upper deck of the FG nose as in FlightGear).
// Eyes: FG view 0 (x -24.05, y -0.55, z 3.80), 4 cm forward (~0.82 m to the PFD).
//
// The cockpit logic is the 777's (B779Cockpit -> B737FgCockpit -> B737Cockpit: MCP targets, A/T SPD / THR, FLCH /
// V/S / ALT / HDG / LNAV-to-destination / LOC / APP on the shared autopilot, autobrake, speedbrake arming) with the
// 747 systems / FG pick bindings of b744Deck.js. FG animation groups (switch bats, pushbutton legends, knobs, levers,
// covers, MCP digit windows, mode lamps, yokes, pedals, seats, standby ASI / ADI / altimeter, clocks, brake pressure)
// run through the Concorde FG machinery (fgProps.js + ConcordeCockpit pivot chains / batched live parts). Live
// canvases (b744Displays.js) on the FG display faces: 2 PFD, 2 ND, upper EICAS (4 engines), lower EICAS (ENG / STAT /
// ELEC / FUEL / ECS / HYD / DRS / GEAR / CHKL pages), 3 CDU. Own part: the parking brake lever (FG has none).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { batchStatic } from '../../f22/lod.js';
import { B779Cockpit } from '../b779/b779Cockpit.js';
import { b744Lists } from '../../ui/checklist.js';
import { B744Look } from './b744Look.js';
import { B744Displays } from './b744Displays.js';
import { B744Deck } from './b744Deck.js';

const PIT_URL = new URL('../../../assets/models/b744_pit.glb', import.meta.url).href;
export const B744PIT_CREDITS = '3D flight deck (GPL-2.0): Boeing 747-400 FlightGear cockpit — Gijs de Rooy and the FlightGear 747-400 authors, https://github.com/Gijsrooy/747-400';
export const EYE = { captain: [-0.55, 3.8, -24.09], fo: [0.55, 3.8, -24.09] }; // pit frame
const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export class B744Cockpit extends B779Cockpit {
  constructor(opts) {
    super(opts);
    this.group.name = 'b744-pit';
    this.mfdPage = 'eng';
    this.ndMode = [2, 2];
    this.ndRange = [40, 40];
    this.mcp.spd = 170;
    this.toFlaps = 20;
  }

  async load(progress = () => {}) {
    progress(0.05, '747 kokpiti yükleniyor…');
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const gltf = await loader.loadAsync(PIT_URL, (e) => e.total && progress(0.05 + (0.7 * e.loaded) / e.total, '747 kokpiti yükleniyor…'));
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
      // FG <knob> with a property + axis = also a rotate animation (APU / pack / demand pump selectors, autobrake...)
      const fg = o.userData?.fg;
      if (fg && !o.userData._knobRot) {
        o.userData._knobRot = true;
        for (const a of [...fg]) if (a.t === 'knob' && a.p && a.a && a.c) fg.splice(fg.indexOf(a), 0, { t: 'rotate', p: a.p, f: a.f, o: a.o, interp: a.interp, min: a.min, max: a.max, c: a.c, a: a.a });
      }
    });
    m.position.set(this.PIT.ox, this.PIT.oy, this.PIT.oz);
    this.group.add(m);
    ac.root.add(this.group);
    const e = this.toBody(EYE.captain), f = this.toBody(EYE.fo);
    ac.eye.set(...e);
    if (ac.seats) { ac.seats[0].eye.set(...e); ac.seats[1].eye.set(...f); }
    progress(0.8, 'Göstergeler bağlanıyor…');
    this.look = new B744Look({ world: this.world });
    this.look.restyle(m);
    this.deck = new B744Deck(this);
    this.deck.feed();
    this._feed();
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
    const by = (inst, re) => this.fgNodes.filter((n) => n.userData.inst === inst && re.test(n.userData.obj));
    this.look.shell({
      lining: by('interior', /^cockpitshell$/),
      glass: by('interior', /^cockpit\.windows$/),
    });
    this.look.seats(by('interior', /seat/));
    // yoke checklist cards: paper, not a light source
    for (const n of by('interior', /_chart$/)) n.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); o.material.color.multiplyScalar(0.62); o.material.roughness = 0.9; } });
    this._carpet(by('interior', /^cockpitshell$/));
    this._skinPatch();
    this.keep = [];
    this._parkingBrake();
    this.deck.bind();
    this._unblock();
    this._rig();
    m.updateMatrixWorld(true);
    this._displays();
    try { this.batch = batchStatic(m, new Set([...this.live.map((l) => l.root), ...this.batches, ...(this.keep || [])])); } catch (err) { console.warn('747 pit batching skipped', err); }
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
    this.deck.setAb(-1);
    this.group.visible = false;
    progress(1, '747 kokpiti hazır');
    return this;
  }

  // the exterior skin around the upper-deck flight deck, seen from inside (back faces, lining colour): closes any slit
  // between the FG deck shell and the windscreen frame (the exterior is single-sided)
  _skinPatch() {
    const M = this.ac.model;
    if (!M) return;
    M.updateMatrixWorld(true);
    this.group.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(this.group.matrixWorld).invert();
    const box = new THREE.Box3(this.at3(-2.2, 2.45, -25.6), this.at3(2.2, 4.9, -22.4));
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
    // cabin lining (warm light grey, a little self-light: the walls sit in the fuselage's shadow most of the day)
    const mat = new THREE.MeshStandardMaterial({ name: 'b744:skin-in', color: 0x9c9a95, roughness: 0.92, metalness: 0, side: THREE.BackSide, emissive: 0x1a1918, envMapIntensity: 1.0 });
    this.look?.bounce?.push(mat);
    this.world?.setupMaterial?.(mat);
    const me = new THREE.Mesh(g, mat);
    me.name = 'b744-skin-inside';
    me.receiveShadow = true;
    this.group.add(me);
    this.skinTris = out.length / 9;
  }

  // the deck floor (shell triangles facing up, low): dark carpet instead of the lining
  _carpet(nodes) {
    const m = new THREE.MeshStandardMaterial({ name: 'b744:carpet', color: 0x2d2e30, roughness: 1, metalness: 0 });
    this.world?.setupMaterial?.(m);
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
    const yMax = 2.74 + this.PIT.oy;
    for (const node of nodes) node.traverse((o) => {
      if (!o.isMesh || o.userData.carpet) return;
      const g = o.geometry, pos = g.attributes.position, idx = g.index, mm = this.fgMats.get(o) || o.matrixWorld;
      const cnt = idx ? idx.count : pos.count, keep = [], floor = [];
      for (let i = 0; i < cnt; i += 3) {
        const i0 = idx ? idx.getX(i) : i, i1 = idx ? idx.getX(i + 1) : i + 1, i2 = idx ? idx.getX(i + 2) : i + 2;
        a.fromBufferAttribute(pos, i0).applyMatrix4(mm); b.fromBufferAttribute(pos, i1).applyMatrix4(mm); c.fromBufferAttribute(pos, i2).applyMatrix4(mm);
        n.copy(b).sub(a).cross(c.clone().sub(a)).normalize();
        (Math.abs(n.y) > 0.8 && Math.max(a.y, b.y, c.y) < yMax ? floor : keep).push(i0, i1, i2);
      }
      if (!floor.length) return;
      const fg = g.clone(); fg.setIndex(floor); 
      g.setIndex(keep);
      const fm = new THREE.Mesh(fg, m);
      fm.userData.carpet = true;
      fm.receiveShadow = true;
      o.parent.add(fm);
      fm.position.copy(o.position); fm.quaternion.copy(o.quaternion); fm.scale.copy(o.scale);
    });
  }

  // parking brake lever (left side of the control stand, as on the 747-400; the FG deck has none): a red-gripped
  // handle that lifts when set
  _parkingBrake() {
    const ped = this.fgNodes.filter((n) => n.userData.inst === 'interior' && /^throttle_eng\.1$/.test(n.userData.obj));
    const tb = ped.length ? this.fgBoxes.get(ped[0]) : null;
    const x = (tb ? tb.min.x : -0.1) - 0.1, y = (tb ? tb.min.y : 3.15) - 0.03, z = (tb ? tb.max.z : -24.35) + 0.04;
    const dark = new THREE.MeshStandardMaterial({ name: 'b744:pb-arm', color: 0x2a2b2d, roughness: 0.45, metalness: 0.6 });
    const red = new THREE.MeshStandardMaterial({ name: 'b744:pb-grip', color: 0x9a1712, roughness: 0.4, metalness: 0 });
    for (const mm of [dark, red]) this.world?.setupMaterial?.(mm);
    const piv = new THREE.Group();
    piv.position.set(x, y, z);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.01, 0.012), dark);
    arm.position.set(-0.03, 0, 0);
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.045, 12).rotateX(Math.PI / 2), red);
    grip.position.set(-0.064, 0, 0.004);
    piv.add(arm, grip);
    this.group.add(piv);
    this.pbLever = piv;
    this.keep.push(piv);
    const c = this.fm.controls;
    const hb = new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(x - 0.05, y + 0.01, z), new THREE.Vector3(0.06, 0.05, 0.06));
    this._hitBox(hb, { label: () => `Park freni: ${c.parkingBrake ? 'SET' : 'OFF'}`, guide: 'Parking brake', click: () => { c.parkingBrake = !c.parkingBrake; this._click(); } });
  }

  _unblock() {
    this.group.updateMatrixWorld(true);
    const rc = new THREE.Raycaster(), c = new THREE.Vector3();
    const eyes = [EYE.captain, EYE.fo].map((p) => new THREE.Vector3(...this.toBody(p)).applyMatrix4(this.group.matrixWorld));
    for (let it = 0; it < 8; it++) {
      let n = 0;
      for (const h of this.hits) {
        c.setFromMatrixPosition(h.matrixWorld);
        const eye = eyes[h.position.x > 0.15 && it % 2 ? 1 : 0];
        rc.set(eye, c.clone().sub(eye).normalize());
        const x = rc.intersectObjects(this.hits, false)[0];
        if (!x || x.object === h) continue;
        const o = x.object;
        o.scale.multiplyScalar(0.82);
        o.scale.set(Math.max(o.scale.x, 0.005), Math.max(o.scale.y, 0.005), Math.max(o.scale.z, 0.005));
        o.updateMatrix(); o.updateMatrixWorld(true);
        n++;
      }
      if (!n) break;
    }
  }

  // a display face from the FG screen object's triangles (optionally only one side: the FG PFD object carries both)
  _faceOf(inst, obj, name, px, { inset = 0.004, lift = 0.003, xSign = 0 } = {}) {
    const n = this.fgNodes.find((k) => k.userData.inst === inst && k.userData.obj === obj);
    if (!n) return null;
    const nrm = new THREE.Vector3(), b = new THREE.Box3();
    const a = new THREE.Vector3(), bb = new THREE.Vector3(), cc = new THREE.Vector3(), t = new THREE.Vector3();
    n.traverse((o) => {
      if (!o.isMesh) return;
      const g = o.geometry, pos = g.attributes.position, idx = g.index, mm = this.fgMats.get(o);
      const cnt = idx ? idx.count : pos.count;
      for (let i = 0; i < cnt; i += 3) {
        a.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(mm);
        bb.fromBufferAttribute(pos, idx ? idx.getX(i + 1) : i + 1).applyMatrix4(mm);
        cc.fromBufferAttribute(pos, idx ? idx.getX(i + 2) : i + 2).applyMatrix4(mm);
        if (xSign && Math.sign((a.x + bb.x + cc.x) / 3) !== xSign) continue;
        b.expandByPoint(a); b.expandByPoint(bb); b.expandByPoint(cc);
        t.copy(bb).sub(a).cross(cc.clone().sub(a));
        if (t.z < 0 || (Math.abs(t.z) < 1e-9 && t.y < 0)) t.negate();
        nrm.add(t);
      }
    });
    if (b.isEmpty()) return null;
    nrm.normalize();
    const s = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
    const tilt = -Math.atan2(nrm.y, nrm.z);
    c.addScaledVector(nrm, lift);
    return [name, c.toArray(), [s.x - inset * 2, Math.hypot(s.y, s.z) - inset * 2], tilt, px];
  }

  _displays() {
    const F = [
      this._faceOf('interior', 'pfdScreen', 'pfdL', 512, { xSign: -1 }),
      this._faceOf('interior', 'ndScreenL', 'ndL', 512),
      this._faceOf('interior', 'Upper-EICAS-Screen', 'eicas', 512),
      this._faceOf('interior', 'ndScreenR', 'ndR', 512),
      this._faceOf('interior', 'pfdScreen', 'pfdR', 512, { xSign: 1 }),
      this._faceOf('interior', 'Lower-EICAS-Screen', 'mfd', 512),
      this._faceOf('CDU', 'cdu1.screen', 'cduL', 384, { inset: 0.002, lift: 0.0015 }),
      this._faceOf('CDU2', 'cdu2.screen', 'cduR', 384, { inset: 0.002, lift: 0.0015 }),
      this._faceOf('CDU3', 'cdu3.screen', 'cduC', 384, { inset: 0.002, lift: 0.0015 }),
    ].filter(Boolean);
    this.displays = new B744Displays({ parent: this.group, world: this.world, fm: this.fm, sys: this.sys, ctl: this, layout: { screens: F, mcp: false } });
    this.look.glass(this.group, this.displays.screens);
  }

  duOn(n) { return this.deck?.duOn(n) ?? true; }
  hudOn() { return false; }

  thrRefMode() { return this.fm.onGround ? 'TO' : (this._r?.vsi || 0) > 500 ? 'CLB' : 'CRZ'; }
  thrRef() { return this.fm.onGround ? 97.5 : (this._r?.vsi || 0) > 500 ? 95.5 : 91.5; }

  // electronic checklist page (lower EICAS CHKL): the first incomplete 747 checklist, items evaluated live
  ecl() {
    if (!this._ecl) { try { this._ecl = b744Lists(this.fm.spec.vSpeeds || {}); } catch (e) { this._ecl = []; } }
    const ctx = { s: this.sys.state, r: this._r || {}, fm: this.fm, sys: this.sys, mem: {} };
    for (const l of this._ecl) {
      const items = l.items.map((it) => { let ok = false; try { ok = !!it[2](ctx); } catch (e) { void e; } return [it[0], it[1], ok]; });
      if (items.some((i) => !i[2])) return { name: l.name, items };
    }
    const l = this._ecl[this._ecl.length - 1];
    return l ? { name: l.name, items: l.items.map((it) => [it[0], it[1], true]) } : null;
  }

  update(dt, r, inside) {
    super.update(dt, r, inside);
    if (!inside || !this.model) return;
    if (this.pbLever) this.pbLever.rotation.z = this.fm.controls.parkingBrake ? -30 * DEG : 0; // pulled up = set
    // panel / flood light knobs follow into the look (night backlighting needs power)
    this.panelLight = r?.powered ? clamp((this._nightK ?? 0) * (0.4 + (this.deck?.s.li_panel ?? 0.6)), 0, 1) : 0;
  }
}
