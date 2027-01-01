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
import { B779Look } from '../b779/b779Look.js';
import { B744Displays } from './b744Displays.js';
import { B744Deck } from './b744Deck.js';

const PIT_URL = new URL('../../../assets/models/b744_pit.glb', import.meta.url).href;
const ROOM_URL = new URL('../../../assets/models/b744_shell.glb', import.meta.url).href;
export const B744PIT_CREDITS = '3D flight deck (GPL-2.0): Boeing 747-400 FlightGear cockpit — Gijs de Rooy and the FlightGear 747-400 authors, https://github.com/Gijsrooy/747-400; window frames, side consoles and seats — Franck VMD, https://github.com/franck-vmd/Boeing-777-Flightgear';
// The FG 747 has detailed panels in a bare room (247 faces, no window frames). The room of the FG 777 deck stands around them instead
// (tools/gltf/pack_b744shell.mjs): moved so that its glareshield edge meets that of the 747 (right, up, back in the pit frame).
const ROOM = [0, 2.93, 5.78];
const float = (m) => m.traverse((o) => { // meshopt-quantised positions / normals -> float (the batching bakes matrices into the vertices)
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
    const [gltf, room] = await Promise.all([loader.loadAsync(PIT_URL, (e) => e.total && progress(0.05 + (0.7 * e.loaded) / e.total, '747 kokpiti yükleniyor…')), loader.loadAsync(ROOM_URL)]);
    const ac = this.ac;
    this.PIT = { ox: 0, oy: -ac.CGZ, oz: -ac.CGX };
    const m = (this.model = gltf.scene);
    float(m);
    m.traverse((o) => {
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
    // the two box seats of the FG deck go as well: the room brings real ones
    const still = m.getObjectByName('static'), v = new THREE.Vector3();
    still?.traverse((o) => {
      const g = o.geometry, ix = g?.index, p = g?.attributes.position;
      if (!ix) return;
      const k = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld), keep = [], rear = (i) => v.fromBufferAttribute(p, ix.getX(i)).applyMatrix4(k).z - this.PIT.oz > -23.55;
      for (let i = 0; i < ix.count; i += 3) if (!(rear(i) && rear(i + 1) && rear(i + 2))) keep.push(ix.getX(i), ix.getX(i + 1), ix.getX(i + 2));
      if (keep.length < ix.count) g.setIndex(keep);
    });
    const by = (inst, re) => this.fgNodes.filter((n) => n.userData.inst === inst && re.test(n.userData.obj));
    for (const n of by('interior', /^(cockpitshell|cockpit\.windows|(captain|firstofficer)seat|.*wiper.*)$/)) { n.removeFromParent(); this.fgBoxes.delete(n); this.fgNodes.splice(this.fgNodes.indexOf(n), 1); }
    this._room(room.scene);
    this.look.yokeCards(by('interior', /_chart$/));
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

  // window frames, ceiling, side consoles, lockers, seats and floor: see ROOM
  _room(r) {
    float(r);
    const look = new B779Look({ world: this.world });
    look.u = this.look.u; // (its lettering glows with that of the panels)
    look.restyle(r);
    const parts = [...(r.getObjectByName('animated') || r).children].filter((n) => n.userData?.inst), by = (re) => parts.filter((n) => re.test(n.userData.obj));
    look.shell({ lining: by(/^cockpit_ORIGINAL$/), floor: by(/^cockpit_floor$/), glass: by(/^Glass.*int/), calm: by(/^(cockpit_Windows.*|Panel\.[LR]wall\.bottom)$/) });
    look.seats(by(/^(PseatG|PseatD|Pseat.armrest|Cseat.armrest)$/));
    for (const n of parts) n.userData = {}; // (nothing in the room moves or is switched: no records of the 777's panels)
    r.position.set(this.PIT.ox + ROOM[0], this.PIT.oy + ROOM[1], this.PIT.oz + ROOM[2]);
    this.group.add(r);
    r.updateMatrixWorld(true);
    try { batchStatic(r, new Set()); } catch (err) { console.warn('747 room batching skipped', err); }
    r.traverse((o) => {
      if (!o.isMesh) return;
      const role = o.material?.userData?.role;
      o.castShadow = !o.material.transparent && role !== 'glass' && role !== 'lamp';
      o.receiveShadow = true;
    });
    // a dark tub behind and below the panels (nothing of the ground is seen through the slits beside them) and a lining above the
    // overhead panel, which is narrower than the opening in this ceiling
    const mk = (name, color, sheets) => {
      const mat = new THREE.MeshStandardMaterial({ name: `b744:${name}`, color, roughness: 1, metalness: 0, side: THREE.DoubleSide, envMapIntensity: 0.3 });
      this.world?.setupMaterial?.(mat);
      const q = [], g = new THREE.BufferGeometry();
      for (const [a, b, c, d] of sheets) q.push(...a, ...b, ...c, ...a, ...c, ...d);
      g.setAttribute('position', new THREE.Float32BufferAttribute(q, 3));
      g.computeVertexNormals();
      const o = new THREE.Mesh(g, mat);
      o.name = `b744-${name}`;
      o.receiveShadow = true;
      o.position.set(this.PIT.ox, this.PIT.oy, this.PIT.oz);
      this.group.add(o);
    };
    const F = -25.12, B = -22.5, X = 1.68, I = 0.84, Y = 2.5, LOW = 3.1, TOP = 3.42;
    mk('tub', 0x1b1c1e, [[[-X, Y, F], [X, Y, F], [X, LOW, F], [-X, LOW, F]], [[-I, LOW, F], [I, LOW, F], [I, TOP, F], [-I, TOP, F]],
      [[-X, Y, F], [X, Y, F], [X, Y, B], [-X, Y, B]], ...[-X, X].map((s) => [[s, Y, F], [s, Y, B], [s, LOW, B], [s, LOW, F]])]);
    const over = (z) => 4.0 + 0.315 * (z + 24.44), W = 0.74; // 3 cm above the sheet of the overhead panel
    mk('ceiling', 0x505154, [[[-W, over(-24.6), -24.6], [W, over(-24.6), -24.6], [W, over(-22.8), -22.8], [-W, over(-22.8), -22.8]]]);
    this.room = r;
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
