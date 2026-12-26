// Boeing 737-800 flight deck, FlightGear edition (default; the old hakai315 Sketchfab deck stays on ?pit=hakai).
// Model: the FlightGear 737-800YV 3D cockpit (GPL-2.0-or-later, YV3399 and the 737-800YV / FlightGear 737 authors,
// https://github.com/YV3399/737-800YV), converted from AC3D + FG model XML by tools/gltf/ac2glb.mjs ->
// assets/models/b737_pit.glb (LICENSE: assets/models/b737_pit.LICENSE.txt).
// Pit frame (converter): X = FG y (right), Y = FG z (up), Z = FG x (aft), metres, origin = cockpit.xml origin
// (FG puts it 18.32 m aft of the 737-800.ac nose datum). body = pit + PIT (real size, s = 1).
// Fit: the FG main panel (DU faces, Z 0.41..0.46) sits where the 737 MAX exterior's instrument panel / windscreen
// are (old deck panel plane z -16.6); the FG design eye (x -0.51, y 1.28, z 1.34, FG view 0), 11 cm forward, is the captain eye.
//
// Everything the old deck did is kept: the MCP / A/T / LVL CHG / V/S / LNAV / autobrake / speedbrake logic and the
// per-frame update come from B737Cockpit (this class extends it); the overhead / EFIS / panel bindings are the
// b737Names.js entries, attached here to the FG switches by name; the live canvas displays (b737Displays.js) are laid
// onto the FG DU faces. FG gauges / needles / MCP digit drums / switch bats animate through the FG animation records
// (concorde/fgProps.js machinery, borrowed from ConcordeCockpit) fed from our systems.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { batchStatic } from '../../f22/lod.js';
import { B737Cockpit } from './b737Cockpit.js';
import { B737Displays } from './b737Displays.js';
import { NAMES } from './b737Names.js';
import { ConcordeCockpit } from '../concorde/concordeCockpit.js';
import { FGProps } from '../concorde/fgProps.js';
import { FG_BIND, fgScreens } from './b737FgMap.js';
import { B737FgLook } from './b737FgLook.js';

const PIT_URL = new URL('../../../assets/models/b737_pit.glb', import.meta.url).href;
export const PIT = { ox: 0, oy: -0.465, oz: -17.03 };
export const EYE = { captain: [-0.51, 1.26, 1.25], fo: [0.49, 1.26, 1.25] }; // pit frame (FG view 0, 11 cm forward: MSFS-like ~0.8 m to the DUs)
const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const toBody = (p) => [p[0] + PIT.ox, p[1] + PIT.oy, p[2] + PIT.oz];

export class B737FgCockpit extends B737Cockpit {
  constructor(opts) {
    super(opts);
    this.group.name = 'b737-fg-pit';
    this.live = [];
    this.panelLight = 0;
    this.props = new FGProps({ ac: this.ac, fm: this.fm, sys: this.sys, world: this.world, cockpit: this });
    this.yokes = [];
    this.stats = {};
  }

  async load(progress = () => {}) {
    progress(0.05, '737 kokpiti yükleniyor…');
    const gltf = await new GLTFLoader().loadAsync(PIT_URL, (e) => e.total && progress(0.05 + (0.75 * e.loaded) / e.total, '737 kokpiti yükleniyor…'));
    const m = (this.model = gltf.scene);
    m.position.set(PIT.ox, PIT.oy, PIT.oz);
    this.group.add(m);
    this.ac.root.add(this.group);
    // pilot eyes (body frame) -> the aircraft's seats
    const e = toBody(EYE.captain), f = toBody(EYE.fo);
    this.ac.eye.set(...e);
    if (this.ac.seats) {
      this.ac.seats[0].eye.set(...e);
      this.ac.seats[1].eye.set(...f);
      this.ac.seats[2].eye.set(0.2, e[1] + 0.06, e[2] + 0.9);
    }
    progress(0.82, 'Göstergeler bağlanıyor…');
    this.look = new B737FgLook({ world: this.world });
    this.look.restyle(m);
    this._feed();
    // FG parts: boxes / mesh matrices in the group frame before the rig re-parents them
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
    this.look.shell(this.fgNodes.filter((n) => n.userData.inst === 'shell' || (n.userData.inst === 'flightdesk' && /^(sunshield|Tube)/.test(n.userData.obj))));
    this.PIT = PIT;
    this.NAMES = NAMES;
    this.keep = [];
    FG_BIND(this);
    this._unblock();
    this._rig();
    m.updateMatrixWorld(true);
    this._displays();
    try { this.batch = batchStatic(m, new Set([...this.live.map((l) => l.root), ...this.batches, ...(this.keep || [])])); } catch (err) { console.warn('737 FG pit batching skipped', err); }
    m.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = !o.material.transparent && o.material.userData.role !== 'glass' && o.material.userData.role !== 'lamp';
      o.receiveShadow = true;
    });
    this.look.floodLights(this.group);
    const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));
    this.highlight = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: 0x9fe3ff, transparent: true, opacity: 0.9, depthTest: false }));
    this.guideBox = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.9, depthTest: false }));
    for (const b of [this.highlight, this.guideBox]) { b.matrixAutoUpdate = false; b.visible = false; b.renderOrder = 10; this.group.add(b); }
    const st = this.sys.state;
    this.mcp.hdg = st.ap?.hdgBug ?? 0;
    this.mcp.alt = st.ap?.altTarget ?? 10000;
    this.group.visible = false;
    progress(1, '737 kokpiti hazır');
    return this;
  }

  // ------------------------------------------------------------------------------------------- FG properties
  // the FG 737-800YV properties its animations read, fed from our sim / this deck's state
  _feed() {
    const P = this.props, S = () => this.sys.state, ap = () => this.sys.ap, c = () => this.fm.controls || {};
    const r = () => this._r || {};
    const pw = () => (r().powered ? 28 : 0);
    const rw = (re, get, set) => P.addRW(re, get, set || null);
    rw('systems/electrical/outputs/efis', pw);
    rw('systems/electrical/bus/dc[LR]', pw);
    rw('systems/electrical/outputs/[a-z-]+', pw);
    rw('controls/electric/battery-switch', () => +!!S().electrical?.battery);
    rw('sim/yokes-visible', () => +!this.yokesHidden);
    rw('sim/current-view/internal', () => 1);
    rw('systems/hydraulic/elevator-manual', () => clamp(this.fm.surf?.elevator ?? c().pitch ?? 0, -1, 1));
    rw('systems/hydraulic/aileron-manual', () => clamp(this.fm.surf?.aileron ?? c().roll ?? 0, -1, 1));
    rw('controls/gear/autobrakes', () => [-1, 0, 1, 2, 3, 4][this.autobrake + 1] ?? 0);
    rw('b737/controls/gear/lever', () => ((c().gear ?? 1) >= 0.5 ? 0 : 1));
    rw('surface-positions/flap-pos-norm(?:\\[0\\])?', () => { const n = this.fm.spec.flapNotches; return clamp((this.fm.flap ?? c().flaps ?? 0) / (n[n.length - 1] || 1), 0, 1); });
    rw('it-autoflight/input/spd-kts', () => this.mcp.spd);
    rw('it-autoflight/input/spd-mach', () => +(this.mcp.spd / 600).toFixed(2));
    rw('it-autoflight/input/kts-mach', () => +!!this.mcp.mach);
    rw('it-autoflight/input/hdg', () => this.mcp.hdg);
    rw('it-autoflight/input/alt', () => this.mcp.alt);
    rw('it-autoflight/input/vs', () => this.mcp.vs);
    rw('it-autoflight/output/vert', () => (this.vsMode && ap().on ? 1 : 0));
    rw('it-autoflight/output/ap1', () => +(ap().on && this.cmd !== 'B'));
    rw('it-autoflight/output/ap2', () => +(ap().on && this.cmd === 'B'));
    rw('it-autoflight/output/athr', () => +(this.at.on && this.at.arm));
    rw('it-autoflight/output/thr-mode', () => (this.at.mode === 'N1' ? 2 : 0));
    rw('it-autoflight/custom/athr-armed', () => +!!this.at.arm);
    rw('it-autoflight/input/fd1', () => +!!this.fd[0]);
    rw('it-autoflight/input/fd2', () => +!!this.fd[1]);
    rw('controls/gear/brake-parking', () => +!!c().parkingBrake);
    rw('controls/flight/elevator-trim', () => clamp(c().trim ?? c().elevatorTrim ?? this.fm.trim ?? 0, -1, 1));
    rw('instrumentation/altimeter/setting-inhg', () => S().altimeter?.baro ?? 29.92);
    rw('instrumentation/altimeter/indicated-altitude-ft', () => r().altitude || 0);
    rw('instrumentation/airspeed-indicator/indicated-speed-kt', () => r().ias || 0);
    rw('instrumentation/nav(?:\\[0\\])?/radials/actual-deg', () => r().nav1?.radial ?? 0);
    rw('instrumentation/nav\\[1\\]/radials/actual-deg', () => r().nav2?.radial ?? 0);
    rw('sim/model/lights/panel', () => this.panelLight);
    for (const p of ['controls/gear/autobrakes', 'b737/controls/gear/lever', 'controls/flight/elevator-trim', 'controls/gear/brake-parking']) P.markLive(p);
  }

  // ------------------------------------------------------------------------------------------- controls
  // a static FG pedestal part (separated by the converter) on a pivot of our own: axis along body x through the
  // pit-frame (y, z) point, at the part's x centre
  _fgPivot(objs, yz) {
    const nodes = this.fgNodes.filter((n) => n.userData.inst === 'pedestal' && (objs instanceof RegExp ? objs.test(n.userData.obj) : n.userData.obj === objs));
    if (!nodes.length) return null;
    const b = new THREE.Box3();
    for (const n of nodes) b.union(this.fgBoxes.get(n));
    const x = b.getCenter(new THREE.Vector3()).x;
    const piv = this._pivot([x, yz[0] + PIT.oy, yz[1] + PIT.oz], nodes);
    this.keep.push(piv);
    return piv;
  }

  // FG part boxes overlap (bases, guards, concentric knobs): from both pilot eyes, a zone that hides another zone's
  // centre shrinks until every zone can be pointed at
  _unblock() {
    this.group.updateMatrixWorld(true);
    const rc = new THREE.Raycaster(), c = new THREE.Vector3(), eyes = [toBody(EYE.captain), toBody(EYE.fo)].map((e) => new THREE.Vector3(...e).applyMatrix4(this.group.matrixWorld));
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
        o.scale.set(Math.max(o.scale.x, 0.006), Math.max(o.scale.y, 0.006), Math.max(o.scale.z, 0.006));
        o.updateMatrix(); o.updateMatrixWorld(true);
        n++;
      }
      if (!n) break;
    }
  }

  // FG nodes (with userData inst / obj) are collected by _rig (borrowed from the Concorde deck) via _collectPick
  // and _buildHits: here the picks are only remembered, FG_BIND turns them into our controls
  _buildHits(picks) { this.fgPicks = picks; }

  _hitBox(box, ctl, { pad = 0.004, min = 0.012 } = {}) {
    const s = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    return this._hit(c.toArray(), [Math.max(s.x + pad, min), Math.max(s.y + pad, min), Math.max(s.z + pad, min)], ctl);
  }

  // ------------------------------------------------------------------------------------------- displays
  _displays() {
    const layout = fgScreens(this);
    this.displays = new B737Displays({ parent: this.group, world: this.world, fm: this.fm, sys: this.sys, ctl: this, layout });
    this.look.glass(this.group, this.displays.screens);
  }

  // checklist / lesson guides: a control may answer several guide ids (array)
  guide(prefix) {
    if (!this.guideBox) return null;
    if (!prefix || !this.inside) { this.guideBox.visible = false; return null; }
    const m = this.hits.find((h) => {
      const c = h.userData.ctl, g = c.guide;
      return (Array.isArray(g) ? g.includes(prefix) : g === prefix) || (typeof c.label === 'function' ? c.label() : c.label || '').startsWith(prefix);
    });
    if (!m) { this.guideBox.visible = false; return null; }
    const t = performance.now() / 160;
    this._box(this.guideBox, m, 1.3 + 0.2 * Math.sin(t));
    this.guideBox.material.opacity = 0.65 + 0.35 * Math.sin(t);
    return new THREE.Vector3().setFromMatrixPosition(m.matrix).applyMatrix4(this.group.matrixWorld);
  }

  // ------------------------------------------------------------------------------------------- per frame
  update(dt, r, inside) {
    this.props.update(r);
    super.update(dt, r, inside); // MCP / A/T / autobrake logic, B737Cockpit anims, displays
    if (!inside || !r || !this.model) return;
    const now = performance.now();
    if (now - (this._animT || 0) < 4) return;
    this._animT = now;
    this.panelLight = r.powered ? this._nightK ?? 0 : 0;
    for (const L of this.live) { this._apply(L, dt); this._sync(L); }
  }
}

// FG animation machinery shared with the Concorde deck (pivot chains, batched live parts, lamps, texture drums)
for (const k of ['_rig', '_toBatch', '_lampOf', '_lampMat', '_buildBatches', '_sync', '_compile', '_val', '_texVal', '_apply', '_texClone', '_bakeUV', '_collectPick']) {
  Object.defineProperty(B737FgCockpit.prototype, k, Object.getOwnPropertyDescriptor(ConcordeCockpit.prototype, k));
}
export { DEG };
