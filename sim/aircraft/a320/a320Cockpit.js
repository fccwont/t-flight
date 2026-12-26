// Airbus A320 flight deck: the FlightGear A320-family deck (GPL-2.0, github.com/legoboyvdlp/A320-family,
// Models/FlightDeck/a320.flightdeck.xml) converted by tools/gltf/pack_a320pit.mjs -> assets/models/a320_pit.glb.
// Pit frame = the exterior's frame (pit = (FG y, FG z, FG x), the FG interior offsets kept by the converter):
//   body = pit + (0, -CGZ, -CGX)  (real size: the FG deck sits in the FG nose exactly as in FlightGear).
// Eyes: FG view 0 (x -0.45, y 1.403, z -16.193), 2 cm forward (~0.84 m to the PFD).
//
// The cockpit machinery is the 777's (B779Cockpit -> B737FgCockpit -> B737Cockpit: hit zones, hover labels, guides,
// FG animation groups through fgProps.js + the Concorde pivot chains, autobrake / speedbrake arming, LNAV to the
// destination) with the Airbus parts on top:
// - FCU: SPD / HDG / ALT / V/S knobs (wheel = turn, click = PUSH -> managed / level off, Shift+click = PULL ->
//   selected), AP1 / AP2, A/THR, LOC, APPR, EXPED, SPD/MACH, FD on the shared autopilot (sys.ap); the LCD windows
//   are a live canvas (a320Displays.js)
// - A/THR with the Airbus thrust lever detents (IDLE / CL / FLX-MCT / TOGA, a320Deck): active between IDLE and CL in
//   flight (SPEED / MACH, THR CLB / THR IDLE in open climb / descent), MAN TOGA / MAN FLX on take-off
// - sidesticks (FG animation from our pitch / roll input), thrust levers, masters, mode selector, flap / speedbrake /
//   gear / park brake levers, autobrake LO / MED / MAX, overhead (a320Deck)
// - live displays (a320Displays.js): PFD x2, ND x2, E/WD, SD (ECAM pages), ISIS, MCDU x2, FCU windows
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { batchStatic } from '../../f22/lod.js';
import { B779Cockpit } from '../b779/b779Cockpit.js';
import { a320Lists } from '../../ui/checklist.js';
import { A320Look } from './a320Look.js';
import { A320Displays } from './a320Displays.js';
import { A320Deck, DETENT } from './a320Deck.js';

const PIT_URL = new URL('../../../assets/models/a320_pit.glb', import.meta.url).href;
export const A320PIT_CREDITS = '3D flight deck (GPL-2.0): Airbus A320 FlightGear cockpit — Josh Davidson (Octal450), Jonathan Redpath and the FlightGear A320-family authors, https://github.com/legoboyvdlp/A320-family';
export const EYE = { captain: [-0.45, 1.40, -16.215], fo: [0.45, 1.40, -16.215] }; // pit frame
const DEG = Math.PI / 180;
const KT = 1.943844;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const approach = (x, t, d) => (x < t ? Math.min(t, x + d) : Math.max(t, x - d));
const wrap360 = (a) => ((Math.round(a) % 360) + 360) % 360;

export class A320Cockpit extends B779Cockpit {
  constructor(opts) {
    super(opts);
    this.group.name = 'a320-pit';
    this.ndMode = [3, 3]; // ARC
    this.ndRange = [20, 20];
    this.fd = [true, true];
    this.toFlaps = 1;
    this.mcp.spd = 150;
    this.apN = 1;
    // FCU: values + managed (dot) / selected states, knob rotation / push-pull travel for the FG animation
    this.fcu = { spd: 150, mach: false, spdManaged: true, hdg: 0, hdgManaged: true, alt: 5000, altStep: 100, altManaged: false, vs: 0, appr: false, exped: false, trkFpa: false, knob: {}, press: {} };
    this.athr = { arm: false, active: false, mode: '', i: 0 };
    this.mcdu = [{ page: 'menu', sp: '' }, { page: 'menu', sp: '' }];
    this.at.arm = false; // (the Boeing A/T of B737Cockpit stays off: the A/THR below drives the thrust)
  }

  async load(progress = () => {}) {
    progress(0.05, 'A320 kokpiti yükleniyor…');
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const gltf = await loader.loadAsync(PIT_URL, (e) => e.total && progress(0.05 + (0.7 * e.loaded) / e.total, 'A320 kokpiti yükleniyor…'));
    const ac = this.ac;
    this.PIT = { ox: 0, oy: -ac.CGZ, oz: -ac.CGX };
    const m = (this.model = gltf.scene);
    // meshopt-quantised positions / normals -> float (the batching bakes matrices into the vertices)
    m.traverse((o) => {
      const g = o.geometry;
      if (g) {
        for (const k of ['position', 'normal']) {
          const a = g.attributes[k];
          if (!a || (!a.isInterleavedBufferAttribute && a.array instanceof Float32Array && !a.normalized)) continue;
          const f = new Float32Array(a.count * a.itemSize);
          for (let i = 0; i < a.count; i++) { f[i * a.itemSize] = a.getX(i); f[i * a.itemSize + 1] = a.getY(i); if (a.itemSize > 2) f[i * a.itemSize + 2] = a.getZ(i); }
          g.setAttribute(k, new THREE.BufferAttribute(f, a.itemSize));
        }
      }
      // FG <knob> with a property + axis = also a rotate animation (thrust levers, selectors, park brake)
      const fg = o.userData?.fg;
      if (fg && !o.userData._knobRot) {
        o.userData._knobRot = true;
        for (const a of [...fg]) if (a.t === 'knob' && a.p && a.a && a.c && a.a.some((x) => x)) fg.splice(fg.indexOf(a), 0, { t: 'rotate', p: a.p, f: a.f, o: a.o, interp: a.interp, min: a.min, max: a.max, c: a.c, a: a.a });
      }
    });
    m.position.set(this.PIT.ox, this.PIT.oy, this.PIT.oz);
    this.group.add(m);
    ac.root.add(this.group);
    const e = this.toBody(EYE.captain), f = this.toBody(EYE.fo);
    ac.eye.set(...e);
    if (ac.seats) { ac.seats[0].eye.set(...e); ac.seats[1].eye.set(...f); }
    progress(0.8, 'Göstergeler bağlanıyor…');
    this.look = new A320Look({ world: this.world });
    this.look.restyle(m);
    this.deck = new A320Deck(this);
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
    const by = (re) => this.fgNodes.filter((n) => re.test(n.userData.obj));
    this.look.glassNodes(by(/^(WindowGlassCpt|WindowGlassFo|visor_glass_(cpt|fo))$/));
    this._skinPatch();
    this.keep = [];
    this.deck.bind();
    this._unblock();
    this._rig();
    m.updateMatrixWorld(true);
    this._displays();
    try { this.batch = batchStatic(m, new Set([...this.live.map((l) => l.root), ...this.batches, ...(this.keep || [])])); } catch (err) { console.warn('A320 pit batching skipped', err); }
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
    this.fcu.hdg = this.mcp.hdg = Math.round(this._r?.heading ?? st.ap?.hdgBug ?? 0);
    this.fcu.alt = this.mcp.alt = st.ap?.altTarget || 5000;
    this.deck.setAb(0);
    this.group.visible = false;
    progress(1, 'A320 kokpiti hazır');
    return this;
  }

  // the exterior skin around the flight deck, seen from inside (back faces, lining colour): closes the slits the FG
  // deck leaves between its walls and the windscreen frame / nose (the exterior is single-sided)
  _skinPatch() {
    const M = this.ac.model;
    if (!M) return;
    M.updateMatrixWorld(true);
    this.group.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(this.group.matrixWorld).invert();
    const box = new THREE.Box3(this.at3(-2.3, -0.4, -18.9), this.at3(2.3, 2.4, -14.6));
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
    const mat = new THREE.MeshStandardMaterial({ name: 'a320:skin-in', color: 0x7f8488, roughness: 0.9, metalness: 0, side: THREE.BackSide, emissive: 0x141516 });
    this.look?.bounce?.push(mat);
    this.world?.setupMaterial?.(mat);
    const me = new THREE.Mesh(g, mat);
    me.name = 'a320-skin-inside';
    me.receiveShadow = true;
    this.group.add(me);
    this.skinTris = out.length / 9;
  }

  _feed() {
    this.props.addRW('sim/model/lights/panel', () => this.panelLight);
    this.props.addRW('controls/lighting/(main-panel|overhead-panel|fcu-panel|fcu-digit)-knb', () => 0.6 + 0.4 * (this._nightK ?? 0));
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

  // ------------------------------------------------------------------------------------------- displays
  _faceOf(inst, obj, name, px, { inset = 0.003, lift = 0.0025 } = {}) {
    const n = this.fgNodes.find((k) => (!inst || k.userData.inst === inst) && k.userData.obj === obj);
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
      this._faceOf('PFD1', 'pfd1.screen', 'pfdL', 512),
      this._faceOf('ND1', 'ND.screen', 'ndL', 512),
      this._faceOf('UECAM', 'uecam.screen', 'ewd', 512),
      this._faceOf('ND2', 'ND_R.screen', 'ndR', 512),
      this._faceOf('PFD2', 'pfd2.screen', 'pfdR', 512),
      this._faceOf('LECAM', 'lecam.screen', 'sd', 512),
      this._faceOf('IESI', 'iesi.screen', 'isis', 256, { inset: 0.002, lift: 0.002 }),
      this._faceOf(null, 'mcdu1.screen', 'mcduL', 384, { inset: 0.001, lift: 0.0015 }),
      this._faceOf(null, 'mcdu2.screen', 'mcduR', 384, { inset: 0.001, lift: 0.0015 }),
    ].filter(Boolean);
    // FCU LCD digit row (between the FG mode labels and the dashes: X -0.115..0.125, Y 1.240, Z -16.85 front face)
    F.push(['fcu', this.at3(0.005, 1.2398, -16.8486).toArray(), [0.24, 0.0125], 0, 1024]);
    this.displays = new A320Displays({ parent: this.group, world: this.world, fm: this.fm, sys: this.sys, ctl: this, layout: { screens: F, mcp: false } });
    this.look.glass(this.group, this.displays.screens);
  }

  duOn(n) { return n === 'fcu' ? !!this._r?.powered : this.deck?.duOn(n) ?? true; }
  hudOn() { return false; }
  abName() { return this.deck?.abName(); }
  apuRunning() { return (this.deck?.s.apu ?? 0) >= 1; }
  // exterior light switches for A320Aircraft
  extLights() {
    const s = this.deck?.s;
    if (!s) return null;
    const pw = !!this._r?.powered;
    return { logo: pw && s.nav > 0, wing: pw && s.wing, turnoff: pw && s.turnoff, nose: pw ? s.nose : 0, land: s.land.some((x) => x >= 1) && pw };
  }

  // ------------------------------------------------------------------------------------------- FCU
  managedSpeed() {
    const r = this._r || {}, v = this.fm.spec.vSpeeds || {}, fi = this.flapIdx(), alt = r.altitude || 0;
    if (this.fm.onGround) return v.v2 + 10;
    if (fi >= 5) return v.vapp;
    if (fi >= 3) return v.vapp + 20;
    if (fi >= 1) return Math.max(v.vapp + 40, 180);
    if (alt < 10500) return 250;
    return (r.mach || 0) > 0.74 || alt > 29000 ? 0.78 * (r.ias || 280) / Math.max(0.3, r.mach || 0.78) : 300;
  }
  spdTarget() { return this.fcu.spdManaged ? this.managedSpeed() : this.fcu.spd; }
  fcuText(k) {
    const F = this.fcu;
    if (k === 'spd') return F.spdManaged ? `managed (${Math.round(this.spdTarget())} kt)` : `${Math.round(F.spd)} kt`;
    if (k === 'hdg') return F.hdgManaged ? `managed${this.lnav && this.dest ? ' → ' + this.dest.id : ''}` : String(F.hdg).padStart(3, '0');
    if (k === 'alt') return `${F.alt} ft (adım ${F.altStep})`;
    return this.vsMode ? `${this.mcp.vs} fpm` : '----';
  }
  fcuTurn(k, d) {
    const F = this.fcu, set = (p, v) => { try { this.sys.set(p, v); } catch (e) { void e; } };
    F.knob[k] = (F.knob[k] || 0) + d;
    if (k === 'spd') { if (F.spdManaged) { F.spdManaged = false; F.spd = Math.round(this.spdTarget()); } F.spd = clamp(F.spd + d, 100, 399); }
    else if (k === 'hdg') { F.hdg = wrap360(F.hdg + d); if (!F.hdgManaged) { this.mcp.hdg = F.hdg; set('ap.hdgBug', F.hdg); } }
    else if (k === 'alt') { F.alt = clamp(F.alt + Math.sign(d) * F.altStep * Math.max(1, Math.abs(d) / 10), 100, 39000); F.alt = Math.round(F.alt / 100) * 100; this.mcp.alt = F.alt; set('ap.altTarget', F.alt); }
    else if (k === 'vs') { if (!this.vsMode) this._vsMode(); this.mcp.vs = clamp(this.mcp.vs + Math.sign(d) * 100, -6000, 6000); set('ap.vsTarget', clamp(this.mcp.vs, -1500, 1500)); }
  }
  fcuPress(fn) {
    const F = this.fcu, ap = this.sys.ap, r = this._r || {};
    const press = (p) => { try { this.sys.press(p); } catch (e) { void e; } };
    const set = (p, v) => { try { this.sys.set(p, v); } catch (e) { void e; } };
    const anim = (k, v) => { F.press[k] = v; setTimeout(() => { F.press[k] = 0; }, 220); };
    const engage = () => { if (!ap.on) { press('ap.AP'); if (F.hdgManaged && this.dest) this._lnav(); else this._hdgSel(); } };
    switch (fn) {
      case 'AP1': case 'AP2': {
        const n = fn === 'AP1' ? 1 : 2;
        if (ap.on && this.apN === n) { press('ap.DISC'); break; }
        this.apN = n;
        if (!ap.on) {
          engage();
          if (Math.abs((r.altitude || 0) - F.alt) > 300 && !this.fm.onGround) this._flch(); else if (!this.fm.onGround) { set('ap.altTarget', F.alt); if (ap.vertical !== 'ALT') press('ap.ALT'); }
        }
        break;
      }
      case 'ATHR': this.athr.arm = !this.athr.arm; if (!this.athr.arm) this.athr.active = false; break;
      case 'ATDisc': this.athr.arm = false; this.athr.active = false; break;
      case 'LOCButton': F.appr = false; this.lnav = false; if (!ap.on && !this.fd[0]) break; press('ap.NAV'); break;
      case 'APPRButton': F.appr = !F.appr; this.lnav = false; if (F.appr) press('ap.APR'); break;
      case 'EXPED': F.exped = !F.exped; if (F.exped && ap.on) this._flch(); break;
      case 'SPDPush': anim('spd', -1); F.spdManaged = true; break;
      case 'SPDPull': anim('spd', 1); if (F.spdManaged) F.spd = Math.round(this.spdTarget()); F.spdManaged = false; break;
      case 'HDGPush': anim('hdg', -1); F.hdgManaged = true; if (ap.on) { if (this.dest) this._lnav(); } break;
      case 'HDGPull': anim('hdg', 1); F.hdgManaged = false; this.lnav = false; if (ap.on) this._hdgSel(); break;
      case 'ALTPush': anim('alt', -1); F.altManaged = true; set('ap.altTarget', F.alt); if (ap.on) this._flch(); break;
      case 'ALTPull': anim('alt', 1); F.altManaged = false; set('ap.altTarget', F.alt); if (ap.on) this._flch(); break;
      case 'VSPush': anim('vs', -1); if (ap.on) { this._vsMode(); this.mcp.vs = 0; set('ap.vsTarget', 0); } break;
      case 'VSPull': anim('vs', 1); if (ap.on) this._vsMode(); break;
      case 'IASMach': F.mach = !F.mach; break;
      case 'TRKFPA': F.trkFpa = !F.trkFpa; break;
      case 'FD1': this.fd[0] = !this.fd[0]; break;
      case 'FD2': this.fd[1] = !this.fd[1]; break;
      default: break;
    }
  }
  _hdgSel() {
    const ap = this.sys.ap;
    this.fcu.hdgManaged = false; this.lnav = false;
    if (!this._hdgTouched) { this.fcu.hdg = wrap360(this._r?.heading || 0); }
    this.mcp.hdg = this.fcu.hdg;
    try { this.sys.set('ap.hdgBug', this.fcu.hdg); } catch (e) { void e; }
    if (ap.on && ap.lateral !== 'HDG') this.sys.press('ap.HDG');
  }

  // FMA (5 columns): [thrust, vertical, lateral, approach capability, engagement] + armed modes (cyan)
  fmaA() {
    const ap = this.sys.ap, d = this.deck, r = this._r || {}, F = this.fcu, at = this.athr, lev = Math.max(...(d?.s.lever || [0]));
    let thr = '', thrBox = false;
    if (at.active) thr = at.mode;
    else if (lev > DETENT.MCT + 0.02) { thr = 'MAN TOGA'; thrBox = true; }
    else if (lev > DETENT.CL + 0.02) { thr = this.fm.onGround ? 'MAN FLX' : 'MAN MCT'; thrBox = true; }
    else if (at.arm && !this.fm.onGround && lev > DETENT.CL + 0.005) thr = 'LVR CLB';
    let vert = '', lat = '', armV = '', armL = '';
    const to = this.fm.onGround && lev > DETENT.CL + 0.02;
    if (to || (this._srs && !ap.on)) { vert = 'SRS'; lat = 'RWY'; }
    if (ap.on || this.fd[0]) {
      if (ap.vertical === 'GS') vert = 'G/S';
      else if (ap.vertical === 'ALT') vert = Math.abs((r.altitude || 0) - F.alt) > 150 ? 'ALT' : F.altManaged ? 'ALT CST' : 'ALT';
      else if (this.flch) { const up = F.alt > (r.altitude || 0); vert = F.altManaged ? (up ? 'CLB' : 'DES') : F.exped ? (up ? 'EXP CLB' : 'EXP DES') : (up ? 'OP CLB' : 'OP DES'); }
      else if (this.vsMode && ap.on) vert = `V/S ${this.mcp.vs >= 0 ? '+' : ''}${this.mcp.vs}`;
      if (ap.lateral === 'APR' || ap.lateral === 'NAV') lat = 'LOC';
      else if (this.lnav) lat = 'NAV';
      else if (ap.on && ap.lateral === 'HDG') lat = F.trkFpa ? 'TRACK' : 'HDG';
      if (ap.armGs) armV = 'G/S';
      else if (ap.armAlt && ap.vertical !== 'ALT' && vert) armV = 'ALT';
      if (ap.armLat) armL = 'LOC';
    }
    const app = F.appr && (ap.lateral === 'APR' || ap.armLat) ? 'CAT 1' : '';
    const eng = [ap.on ? `AP${this.apN}` : '', `${this.fd[0] ? 1 : '-'} FD ${this.fd[1] ? 2 : '-'}`, at.arm ? 'A/THR' : ''];
    return { thr, thrBox, vert, lat, armV, armL, app, eng, athrActive: at.active };
  }
  fma() { const f = this.fmaA(); return [f.thr, f.lat, f.vert, f.eng[0] || '', f.armL, f.armV]; }

  // electronic checklist (not on the A320 ECAM; kept for the shared machinery)
  ecl() {
    if (!this._ecl) { try { this._ecl = a320Lists(this.fm.spec.vSpeeds || {}); } catch (e) { this._ecl = []; } }
    const ctx = { s: this.sys.state, r: this._r || {}, fm: this.fm, sys: this.sys, mem: {} };
    for (const l of this._ecl) {
      const items = l.items.map((it) => { let ok = false; try { ok = !!it[2](ctx); } catch (e) { void e; } return [it[0], it[1], ok]; });
      if (items.some((i) => !i[2])) return { name: l.name, items };
    }
    return null;
  }

  // ------------------------------------------------------------------------------------------- MCDU
  mcduKey(side, kind, key) {
    const M = this.mcdu[side];
    if (kind === 'pagebutton') { M.page = key === 'mcdu' ? 'menu' : key; return; }
    if (kind === 'button') {
      if (key === 'CLR') { M.sp = M.sp ? M.sp.slice(0, -1) : ''; return; }
      const ch = { SP: ' ', SLASH: '/', DOT: '.', PLUSMINUS: '-', OVFY: '' }[key] ?? key;
      if (M.sp.length < 22) M.sp += ch;
      return;
    }
    if (kind === 'lskbutton' || kind === 'rskbutton') {
      const k = +key, R = kind === 'rskbutton';
      if (M.page === 'init' && R && k === 1 && /^[A-Z0-9]{3,4}\/[A-Z0-9]{3,4}$/.test(M.sp)) {
        const to = M.sp.split('/')[1];
        const a = (this.world?.airports || []).find((x) => x.id === to);
        if (a) { this.dest = { id: a.id, x: a.x, z: a.z }; M.sp = ''; } else M.sp = 'NOT IN DATABASE';
        return;
      }
      if (M.page === 'init' && !R && k === 6 && /^\d{2,3}$/.test(M.sp)) { this.crzFl = +M.sp; M.sp = ''; return; }
      if (M.page === 'f-pln' && !R && k === 1) { this.deck?.nasal(''); return; }
      if (M.page === 'menu' && !R && k === 1) { M.page = 'init'; return; }
    }
  }

  // ------------------------------------------------------------------------------------------- per frame
  update(dt, r, inside) {
    const fm = this.fm, ap = this.sys.ap, F = this.fcu, d = this.deck;
    if (r && d) {
      if (!fm.onGround) this._airborne = true; else if ((r.gs || 0) < 5) this._airborne = false;
      // speed target for the shared logic + PFD
      this.mcp.spd = Math.round(this.spdTarget());
      if (!F.hdgManaged) this.mcp.hdg = F.hdg;
      // A/THR: active with the levers between IDLE and CL in flight (and the A/THR armed); TOGA / FLX on the ground arms it
      const lev = Math.max(...d.s.lever);
      if (fm.onGround && lev > DETENT.MCT - 0.02 && !this.athr.arm) this.athr.arm = true;
      const act = this.athr.arm && !fm.onGround && lev > 0.01 && lev <= DETENT.CL + 0.005;
      this.athr.active = act;
      if (act && dt > 0) {
        const st = this.sys.state, lim = d.leverThrottle(lev);
        let tgt, mode;
        const up = F.alt > (r.altitude || 0) + 50;
        if (this.flch && ap.on && ap.vertical !== 'ALT') {
          mode = up ? 'THR CLB' : 'THR IDLE';
          tgt = up ? lim : 0;
        } else {
          const err = this.spdTarget() - (r.ias || 0);
          this.athr.i = clamp(this.athr.i + err * dt * 0.004, -0.4, 0.4);
          const accel = this._lastIasA != null ? ((r.ias || 0) - this._lastIasA) / dt : 0;
          tgt = clamp(0.55 + err * 0.03 - accel * 0.12 + this.athr.i, 0, lim);
          mode = F.mach ? 'MACH' : 'SPEED';
        }
        this.athr.mode = mode;
        tgt = approach(st.engine?.throttle || 0, tgt, dt * 0.25);
        try { this.sys.set('engine.throttle', tgt); } catch (e) { void e; }
      } else this.athr.i = 0;
      this._lastIasA = r.ias || 0;
      // SRS after take-off until the AP / a lateral-vertical mode takes over
      if (fm.onGround && lev > DETENT.CL + 0.02) this._srs = true;
      if (this._srs && ((r.agl || 0) > 1500 || ap.on)) this._srs = false;
      // knob rotation decays to the detent (FG knob animation only shows motion)
      for (const k of ['spd', 'hdg', 'alt', 'vs']) F.knob[k] = ((F.knob[k] || 0) % 32);
    }
    super.update(dt, r, inside);
    this.at.on = false;
    if (!inside || !this.model) return;
    this.panelLight = r?.powered ? clamp((this._nightK ?? 0) * 0.9, 0, 1) : 0;
  }
}

export { clamp, KT };
