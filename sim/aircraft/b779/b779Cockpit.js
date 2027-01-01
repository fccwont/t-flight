// Boeing 777-9 flight deck: the FlightGear 777X deck by Franck VMD (GPL-2.0, github.com/franck-vmd/Boeing-777-Flightgear,
// Models/CockpitX/flightdeck-X9.xml) converted by tools/gltf/pack_b779pit.mjs -> assets/models/b779_pit.glb.
// Pit frame = the exterior's frame (pit = (FG y, FG z, FG x), the FG -28.8 m cockpit offset kept by the converter):
//   body = pit + (0, -CGZ, -CGX)  (real size: the FG deck sits in the FG nose exactly as in FlightGear).
// Eyes: FG view 0 (x -0.57, y 0.80, z -29.75), 7 cm forward (MSFS-like ~0.85 m to the PFD).
//
// The cockpit logic is the 737's (B737FgCockpit -> B737Cockpit: MCP targets, A/T SPD / THR REF, FLCH / V/S / ALT /
// HDG / LNAV-to-destination / LOC / APP on the shared autopilot, autobrake, speedbrake arming) plus the 777 systems of
// b779Deck.js; FG animation groups (switch bats, knobs, levers, covers, MCP / transponder LCD windows, yokes,
// pedals, standby instruments, HUD combiners) run through the Concorde FG machinery (fgProps.js + ConcordeCockpit
// pivot chains / batched live parts), every FG pick is a hit zone (b779Deck.bind). Live canvases (b779Displays.js)
// on the FG display faces: 2 PFD, 2 ND, upper EICAS, lower MFD, ISFD, 3 CDU, 2 HUD.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { batchStatic } from '../../f22/lod.js';
import { B737FgCockpit } from '../b737/b737FgCockpit.js';
import { ConcordeCockpit } from '../concorde/concordeCockpit.js';
import { b779Lists } from '../../ui/checklist.js';
import { B779Look } from './b779Look.js';
import { B779Displays } from './b779Displays.js';
import { B779Deck } from './b779Deck.js';

const PIT_URL = new URL('../../../assets/models/b779_pit.glb', import.meta.url).href;
export const B779PIT_CREDITS = '3D flight deck (GPL-2.0): Boeing 777-X9 FlightGear cockpit — Franck VMD and the FlightGear 777 authors, https://github.com/franck-vmd/Boeing-777-Flightgear';
export const EYE = { captain: [-0.57, 0.8, -29.68], fo: [0.57, 0.8, -29.68] }; // pit frame
const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export class B779Cockpit extends B737FgCockpit {
  constructor(opts) {
    super(opts);
    this.group.name = 'b779-pit';
    this.THREE = THREE;
    this.mfdPage = 'eng';
    this.ndMode = [2, 2];
    this.mins = [200, 200];
    this.atArm = [false, false];
    this.mcp.spd = 160;
    this.toFlaps = 15;
  }

  toBody(p) { const P = this.PIT; return [p[0] + P.ox, p[1] + P.oy, p[2] + P.oz]; }
  at3(x, y, z) { const P = this.PIT; return new THREE.Vector3(x + P.ox, y + P.oy, z + P.oz); }

  async load(progress = () => {}) {
    progress(0.05, '777 kokpiti yükleniyor…');
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const gltf = await loader.loadAsync(PIT_URL, (e) => e.total && progress(0.05 + (0.7 * e.loaded) / e.total, '777 kokpiti yükleniyor…'));
    const ac = this.ac;
    this.PIT = { ox: 0, oy: -ac.CGZ, oz: (ac.pitDx || 0) - ac.CGX }; // (777F: the same deck 7.05 m further aft in the FG frame)
    const m = (this.model = gltf.scene);
    // meshopt-quantised positions / normals (int16, normalised) -> float: the batching below bakes matrices into the
    // vertices (a normalised attribute would clamp at +-1)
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
    this.look = new B779Look({ world: this.world });
    this.look.restyle(m);
    this.deck = new B779Deck(this);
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
      lining: by('interior', /^cockpit_ORIGINAL$/),
      glare: by('interior', /^(Shield|Shield_Bottom_Tray)$/),
      floor: by('interior', /^cockpit_floor$/),
      glass: by('interior', /^Glass.*int/), // (cockpit_Windows = the cladding around the windows, not panes)
      calm: by('interior', /^(cockpit_Windows.*|Panel\.[LR]wall\.bottom)$/),
    });
    this.look.seats(by('interior', /^(PseatG|PseatD|Pseat.armrest|Cseat.armrest)$/));
    this._skinPatch();
    this.keep = [];
    this.deck.bind();
    this._unblock();
    this._rig();
    m.updateMatrixWorld(true);
    this._displays();
    try { this.batch = batchStatic(m, new Set([...this.live.map((l) => l.root), ...this.batches, ...(this.keep || [])])); } catch (err) { console.warn('777 pit batching skipped', err); }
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
    progress(1, '777 kokpiti hazır');
    return this;
  }

  // the exterior skin around the flight deck, seen from inside (back faces, lining colour): closes the slits the FG
  // deck leaves between its lining and the windscreen frame / walls (the exterior is single-sided)
  _skinPatch() {
    const M = this.ac.model;
    if (!M) return;
    M.updateMatrixWorld(true);
    this.group.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(this.group.matrixWorld).invert();
    const box = new THREE.Box3(this.at3(-2.6, -0.7, -32.2), this.at3(2.6, 2.4, -27.9));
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
    const mat = new THREE.MeshStandardMaterial({ name: 'b779:skin-in', color: 0x8f8c86, roughness: 0.9, metalness: 0, side: THREE.BackSide });
    this.world?.setupMaterial?.(mat);
    const me = new THREE.Mesh(g, mat);
    me.name = 'b779-skin-inside';
    me.receiveShadow = true;
    this.group.add(me);
    this.skinTris = out.length / 9;
  }

  // (the 737's property feed is replaced by b779Deck.feed; only the panel light hook stays)
  _feed() {
    this.props.addRW('sim/model/lights/panel', () => this.panelLight);
  }

  flapIdx() {
    const N = this.fm.spec.flapNotches, f = this.fm.controls.flaps || 0;
    return N.reduce((b, n, i) => (Math.abs(n - f) < Math.abs(N[b] - f) ? i : b), 0);
  }

  // FG part boxes overlap: from both eyes, a zone hiding another zone's centre shrinks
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

  // ------------------------------------------------------------------------------------------- displays
  _face(inst, obj, name, px, inset = 0.003, lift = 0.0055) {
    const n = this.fgNodes.find((k) => k.userData.inst === inst && k.userData.obj === obj);
    const b = n && this.fgBoxes.get(n);
    if (!b) return null;
    const nrm = new THREE.Vector3();
    n.traverse((o) => {
      if (!o.isMesh) return;
      const g = o.geometry, pos = g.attributes.position, idx = g.index, mm = this.fgMats.get(o);
      const a = new THREE.Vector3(), bb = new THREE.Vector3(), cc = new THREE.Vector3();
      const cnt = idx ? idx.count : pos.count;
      for (let i = 0; i < cnt; i += 3) {
        const i0 = idx ? idx.getX(i) : i, i1 = idx ? idx.getX(i + 1) : i + 1, i2 = idx ? idx.getX(i + 2) : i + 2;
        a.fromBufferAttribute(pos, i0).applyMatrix4(mm); bb.fromBufferAttribute(pos, i1).applyMatrix4(mm); cc.fromBufferAttribute(pos, i2).applyMatrix4(mm);
        const t = bb.sub(a).cross(cc.sub(a));
        if (t.z < 0 || (Math.abs(t.z) < 1e-9 && t.y < 0)) t.negate();
        nrm.add(t);
      }
    });
    nrm.normalize();
    const s = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
    const tilt = -Math.atan2(nrm.y, nrm.z);
    c.addScaledVector(nrm, lift);
    const w = s.x - inset * 2, h = Math.hypot(s.y, s.z) - inset * 2;
    return [name, c.toArray(), [w, h], tilt, px];
  }

  _displays() {
    const F = [
      this._face('PFD1', 'EFIS.screenfond', 'pfdL', 512, 0.006),
      this._face('UEICAS', 'ND.screenL', 'ndL', 512, 0.006),
      this._face('UEICAS', 'EFIS.screen', 'eicas', 512, 0.006),
      this._face('UEICAS', 'ND.screenR', 'ndR', 512, 0.006),
      this._face('PFD2', 'EFIS.screenfond', 'pfdR', 512, 0.006),
      this._face('MFD', 'MFD.screen', 'mfd', 512, 0.008),
      this._face('STDBY AI', 'StbyAI.screenoff', 'isfd', 256, 0.006, 0.004),
      this._face('CDU1', 'CDuscreen', 'cduL', 384, 0.002, 0.002),
      this._face('CDU2', 'CDuscreen', 'cduR', 384, 0.002, 0.002),
      this._face('hud', 'vitreL', 'hudL', 512, 0.008, 0.001),
      this._face('hud1', 'vitreR', 'hudR', 512, 0.008, 0.001),
    ].filter(Boolean);
    // HUD: pixels per degree from the combiner distance (conformal symbology)
    const hl = F.find((x) => x[0] === 'hudL');
    if (hl) {
      const eye = this.toBody(EYE.captain);
      const d = Math.abs(hl[1][2] - eye[2]);
      this.hudPx = (d * Math.tan(DEG) / hl[2][0]) * 512;
    }
    this.displays = new B779Displays({ parent: this.group, world: this.world, fm: this.fm, sys: this.sys, ctl: this, layout: { screens: F, mcp: false } });
    this.look.glass(this.group, this.displays.screens);
  }

  hudOn(fo) {
    const P = this.props, T = (v) => v === true || +v > 0;
    return T(P.get(fo ? 'controls/switches/hudR' : 'controls/switches/hudL')) && !T(P.get(fo ? 'controls/switches/hud-flipR' : 'controls/switches/hud-flipL'));
  }

  thrRefMode() { return this.fm.onGround ? 'TO' : (this._r?.vsi || 0) > 500 ? 'CLB' : 'CRZ'; }
  thrRef() { return this.fm.onGround ? 98.5 : (this._r?.vsi || 0) > 500 ? 96 : 92; }
  abName() { return this.deck?.abName(); }

  // electronic checklist (MFD CHKL page): the first incomplete 777 checklist, items evaluated live
  ecl() {
    if (!this._ecl) { try { this._ecl = b779Lists(this.fm.spec.vSpeeds || {}); } catch (e) { this._ecl = []; } }
    const ctx = { s: this.sys.state, r: this._r || {}, fm: this.fm, sys: this.sys, mem: {} };
    for (const l of this._ecl) {
      const items = l.items.map((it) => { let ok = false; try { ok = !!it[2](ctx); } catch (e) { void e; } return [it[0], it[1], ok]; });
      if (items.some((i) => !i[2])) return { name: l.name, items };
    }
    const l = this._ecl[this._ecl.length - 1];
    return l ? { name: l.name, items: l.items.map((it) => [it[0], it[1], true]) } : null;
  }

  // FMA columns (777): [A/T, roll, pitch, AFDS status, roll armed, pitch armed]
  fma() {
    const ap = this.sys.ap, at = this.at;
    const atTxt = !at.arm ? '' : !at.on ? '' : at.mode === 'N1' ? 'THR REF' : at.mode === 'RETARD' ? 'IDLE' : 'SPD';
    let roll = '', pitch = '', armR = '', armP = '';
    if (ap.on || this.fd[0]) {
      roll = this.deck?.rollMode() || '';
      pitch = this.deck?.pitchMode() || '';
      if (pitch === 'FLCH SPD') pitch = 'FLCH SPD';
      if (ap.armLat) armR = 'LOC';
      if (ap.armGs) armP = 'G/S';
    }
    return [atTxt, roll, pitch, ap.on ? 'A/P' : this.fd[0] ? 'FLT DIR' : '', armR, armP];
  }

  update(dt, r, inside) {
    if (r && this.deck && this.model) this.deck.update(dt, r);
    // night factor on wall-clock time (the sim may be paused: dt 0), set at once the first time
    const now = performance.now(), rdt = Math.min(0.5, (now - (this._nT ?? now)) / 1000), tgt = this.world?.isNight ? 1 : 0;
    this._nT = now;
    this._nightK = this._nightK == null ? tgt : this._nightK + Math.sign(tgt - this._nightK) * Math.min(Math.abs(tgt - this._nightK), rdt * 0.5);
    super.update(dt, r, inside);
  }
}

// FG pick executor shared with the Concorde deck (property-toggle / assign / adjust / cycle, Nasal -> this.deck.nasal)
for (const k of ['_run', '_exec']) {
  Object.defineProperty(B779Cockpit.prototype, k, Object.getOwnPropertyDescriptor(ConcordeCockpit.prototype, k));
}
export { clamp };
